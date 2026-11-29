import { describe, expect, it } from 'vitest';
import { GAME_DATA } from './content/index.ts';
import type {
  AttackDef,
  GameData,
  InvocationDef,
  StructureDef,
  StructureLevel,
  UnitDef,
  UnitTrait,
} from './format.ts';
import { indexGameData } from './lookup.ts';
import { assertValidGameData, validateGameData } from './validate.ts';

/** A copy of the real data with one unit replaced. */
function withUnit(change: (unit: UnitDef) => UnitDef): GameData {
  const [first, ...rest] = GAME_DATA.units;
  if (first === undefined) throw new Error('no units');
  return { ...GAME_DATA, units: [change(first), ...rest] };
}

describe('the shipped game data', () => {
  it('is valid', () => {
    expect(validateGameData(GAME_DATA)).toEqual([]);
    expect(() => {
      assertValidGameData(GAME_DATA);
    }).not.toThrow();
  });

  it('holds the milestone 1 set', () => {
    const index = indexGameData(GAME_DATA);
    expect(index.core.id).toBe('starheart');
    for (const id of ['kindling', 'glintshot', 'cragback']) {
      expect(index.unit(id), id).toBeDefined();
    }
    for (const id of ['wall', 'gate', 'boltTurret', 'watchspire', 'quarry', 'stoneVault']) {
      expect(index.structure(id), id).toBeDefined();
    }
    expect(index.structure('warHall')).toBeDefined();
    // A gate is a wall piece that lets its own side through.
    expect(index.structure('gate')).toMatchObject({ category: 'wall', passableByOwner: true });
    expect(index.structure('wall')?.passableByOwner).toBeUndefined();
    expect(index.paragon('orrinVale')?.powers.map((power) => power.id)).toEqual([
      'boulderHurl',
      'groundSlam',
      'titanform',
    ]);
    expect(index.tier(1)?.armyCapacity).toBe(20);
    expect(index.tier(5)?.armyCapacity).toBe(130);
  });

  it('has a three minute truce, and the open war and Starfall of the design', () => {
    const { standard, quick } = GAME_DATA.rules.match;
    // Austin chose a three minute Founding for every match. The design's 20
    // and 12 minutes are 21 and 14 with it.
    expect(standard.foundingMs).toBe(3 * 60_000);
    expect(quick.foundingMs).toBe(3 * 60_000);
    expect(standard.openWarMs + standard.starfallMs).toBe(18 * 60_000);
    expect(quick.openWarMs + quick.starfallMs).toBe(11 * 60_000);
  });
});

describe('validateGameData', () => {
  it('rejects fractions', () => {
    const issues = validateGameData(withUnit((unit) => ({ ...unit, mass: 40.5 })));
    expect(issues).toContainEqual({
      path: 'units[0].mass',
      message: 'must be a whole number, found 40.5',
    });
  });

  it('rejects durations that do not fall on a tick', () => {
    const issues = validateGameData(withUnit((unit) => ({ ...unit, trainMs: 5010 })));
    expect(issues.map((issue) => issue.path)).toContain('units[0].trainMs');
  });

  it('rejects negative numbers', () => {
    const issues = validateGameData(withUnit((unit) => ({ ...unit, capacity: -1 })));
    expect(issues.map((issue) => issue.path)).toContain('units[0].capacity');
  });

  it('rejects an identifier used twice, even across lists', () => {
    const issues = validateGameData(withUnit((unit) => ({ ...unit, id: 'starheart' })));
    expect(issues.map((issue) => issue.message)).toContain('"starheart" is used more than once');
  });

  it('rejects identifiers that are not lower camel case', () => {
    const issues = validateGameData(withUnit((unit) => ({ ...unit, id: 'Kindling' })));
    expect(issues.map((issue) => issue.path)).toContain('units[0].id');
  });

  it('rejects damage on a unit with no attack', () => {
    const issues = validateGameData(
      withUnit((unit) => {
        const { attack: _attack, ...rest } = unit;
        return rest;
      }),
    );
    expect(issues.map((issue) => issue.path)).toContain('units[0].levels[0].damage');
  });

  it('rejects a defense with no damage', () => {
    const structures = GAME_DATA.structures.map((structure) =>
      structure.id === 'boltTurret'
        ? { ...structure, levels: [{ hp: 500, cost: {}, buildMs: 0 }] }
        : structure,
    );
    const issues = validateGameData({ ...GAME_DATA, structures });
    expect(issues.map((issue) => issue.message)).toContain(
      'is required because the structure has a weapon',
    );
  });

  it('rejects data with no Starheart', () => {
    const structures = GAME_DATA.structures.filter((structure) => structure.category !== 'core');
    const issues = validateGameData({ ...GAME_DATA, structures });
    expect(issues.map((issue) => issue.path)).toContain('structures');
  });

  it('rejects a build area that leaves no landing ring', () => {
    const rules = {
      ...GAME_DATA.rules,
      island: { ...GAME_DATA.rules.island, buildRadiusMilli: 22_000 },
    };
    const issues = validateGameData({ ...GAME_DATA, rules });
    expect(issues.map((issue) => issue.path)).toContain('rules.island.buildRadiusMilli');
  });

  it('rejects a gate that is not a wall piece', () => {
    const structures = GAME_DATA.structures.map((structure) =>
      structure.id === 'quarry' ? { ...structure, passableByOwner: true } : structure,
    );
    const issues = validateGameData({ ...GAME_DATA, structures });
    expect(issues.map((issue) => issue.message)).toContain('only a wall piece can be a gate');
  });

  it('rejects physics that would leave thrown units hanging in the air', () => {
    const physics = { ...GAME_DATA.rules.physics, gravityMilliPerSec2: 0, rimFallMs: 0 };
    const issues = validateGameData({ ...GAME_DATA, rules: { ...GAME_DATA.rules, physics } });
    expect(issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['rules.physics.gravityMilliPerSec2', 'rules.physics.rimFallMs']),
    );
  });

  it('wants a shot to have a mass for the wind to push', () => {
    for (const shotMass of [0, -5, 1.5]) {
      const physics = { ...GAME_DATA.rules.physics, shotMass };
      const issues = validateGameData({ ...GAME_DATA, rules: { ...GAME_DATA.rules, physics } });
      expect(issues).toContainEqual({
        path: 'rules.physics.shotMass',
        message: 'must be a whole number, at least 1',
      });
      expect(new Set(issues.map((issue) => issue.path))).toEqual(
        new Set(['rules.physics.shotMass']),
      );
    }
  });

  it('rejects a raid in which guards never engage and Paragons never heal', () => {
    const raid = { ...GAME_DATA.rules.raid, engageMilli: 0, survivorHealMs: 0 };
    const issues = validateGameData({ ...GAME_DATA, rules: { ...GAME_DATA.rules, raid } });
    expect(issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['rules.raid.engageMilli', 'rules.raid.survivorHealMs']),
    );
  });

  it('rejects a Starfall that stops the clocks, and a rebuild that takes no time', () => {
    const rules = {
      ...GAME_DATA.rules,
      starfall: { timersPermille: 0 },
      rebuild: { minMs: 0, maxMs: 40_000 },
    };
    const issues = validateGameData({ ...GAME_DATA, rules });
    expect(issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['rules.starfall.timersPermille', 'rules.rebuild.minMs']),
    );
  });

  it('rejects a structure role that no rule knows', () => {
    const structures = GAME_DATA.structures.map((def) =>
      def.id === 'warHall' ? { ...def, role: 'bakesBread' as 'trainsSquads' } : def,
    );
    const issues = validateGameData({ ...GAME_DATA, structures });
    const at = GAME_DATA.structures.findIndex((def) => def.id === 'warHall');
    expect(issues.map((issue) => issue.path)).toEqual([`structures[${String(at)}].role`]);
  });

  it('gives the Starheart a level for every tier, and a War Hall to train at', () => {
    const index = indexGameData(GAME_DATA);
    expect(index.core.levels).toHaveLength(GAME_DATA.ascension.length);
    expect(index.core.produces).toBe('starshards');
    expect(index.structure('warHall')?.role).toBe('trainsSquads');
  });

  it('lists every problem when asked to assert', () => {
    const broken = withUnit((unit) => ({ ...unit, mass: 0.5, squadSize: 0 }));
    expect(() => {
      assertValidGameData(broken);
    }).toThrow(/units\[0\]\.mass[\s\S]*units\[0\]\.squadSize/);
  });
});

describe('traps and the Invocation Forge', () => {
  /** A copy of the real data with one structure changed, and where that structure is in the list. */
  function withStructure(id: string, change: Partial<StructureDef>): [GameData, string] {
    const at = GAME_DATA.structures.findIndex((def) => def.id === id);
    const structures = GAME_DATA.structures.map((def) =>
      def.id === id ? { ...def, ...change } : def,
    );
    return [{ ...GAME_DATA, structures }, `structures[${at}]`];
  }
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);

  it('ships the Snapmine, the Launch Plate and a Forge that carries 2 to 5', () => {
    const index = indexGameData(GAME_DATA);
    expect(index.structure('snapmine')?.trap).toMatchObject({
      hits: 'ground',
      effect: { kind: 'blast' },
    });
    expect(index.structure('launchPlate')?.trap?.effect.kind).toBe('launch');
    const forge = index.structure('invocationForge');
    expect(forge).toMatchObject({
      role: 'preparesInvocations',
      unlockTier: 2,
      footprint: { w: 3, h: 3 },
    });
    expect(forge?.levels.map((level) => level.invocationSlots)).toEqual([2, 2, 3, 4, 5]);
  });

  it('wants trap rules on a trap, and on nothing else', () => {
    const plate = GAME_DATA.structures.find((def) => def.id === 'launchPlate')!;
    const [bare, mine] = withStructure('snapmine', { trap: undefined });
    expect(paths(bare)).toEqual([`${mine}.trap`]);
    const [armed, quarry] = withStructure('quarry', { trap: plate.trap });
    expect(paths(armed)).toEqual([`${quarry}.trap`]);
  });

  it('keeps a trap hidden, out of the destruction count and flat', () => {
    const [data, mine] = withStructure('snapmine', {
      hiddenFromRaiders: false,
      countsForDestruction: true,
      topples: true,
    });
    expect(paths(data)).toEqual([
      `${mine}.hiddenFromRaiders`,
      `${mine}.countsForDestruction`,
      `${mine}.topples`,
    ]);
  });

  it('rejects a trap that hears nothing, reaches nothing or pushes nothing', () => {
    const plate = GAME_DATA.structures.find((def) => def.id === 'launchPlate')!;
    const [data, at] = withStructure('launchPlate', {
      trap: {
        ...plate.trap!,
        triggerRadiusMilli: 0,
        radiusMilli: 0,
        effect: { kind: 'launch', push: 0 },
      },
    });
    expect(paths(data)).toEqual([
      `${at}.trap.triggerRadiusMilli`,
      `${at}.trap.radiusMilli`,
      `${at}.trap.effect.push`,
    ]);
    const [late, same] = withStructure('launchPlate', { trap: { ...plate.trap!, fuseMs: 120 } });
    expect(paths(late)).toEqual([`${same}.trap.fuseMs`]);
  });

  it('wants a vortex to hold for a tick at least, and on a tick', () => {
    const snare = GAME_DATA.structures.find((def) => def.id === 'whirlwindSnare')!;
    const vortex = (holdMs: number) => ({
      trap: { ...snare.trap!, effect: { kind: 'vortex' as const, holdMs, pullMilliPerSec: 2000 } },
    });
    const [none, at] = withStructure('whirlwindSnare', vortex(0));
    expect(paths(none)).toEqual([`${at}.trap.effect.holdMs`]);
    const [off, same] = withStructure('whirlwindSnare', vortex(3010));
    expect(paths(off)).toEqual([`${same}.trap.effect.holdMs`]);
    const [still] = withStructure('whirlwindSnare', {
      trap: { ...snare.trap!, effect: { kind: 'vortex', holdMs: 3000, pullMilliPerSec: 0 } },
    });
    // A vortex that holds and draws nobody in is a choice for the balance runs.
    expect(paths(still)).toEqual([]);
  });

  it('wants a cage to release fighters of the army that are there, and for a tick at least', () => {
    const cage = GAME_DATA.structures.find((def) => def.id === 'phantomCage')!;
    const phantoms = (unitType: string, count = 3, lifeMs = 12_000) => ({
      trap: { ...cage.trap!, effect: { kind: 'phantoms' as const, unitType, count, lifeMs } },
    });
    const [good] = withStructure('phantomCage', phantoms('cragback'));
    expect(paths(good)).toEqual([]);
    // Nobody, a healer with no attack, and a siege unit cannot guard an island.
    for (const unitType of ['nobody', 'mendwing', 'siegeTortoise']) {
      const [bad, at] = withStructure('phantomCage', phantoms(unitType));
      expect(paths(bad)).toEqual([`${at}.trap.effect.unitType`]);
    }
    const [none, at] = withStructure('phantomCage', phantoms('phasewalker', 0, 0));
    expect(paths(none)).toEqual([`${at}.trap.effect.count`, `${at}.trap.effect.lifeMs`]);
    const [off, same] = withStructure('phantomCage', phantoms('phasewalker', 3, 12_010));
    expect(paths(off)).toEqual([`${same}.trap.effect.lifeMs`]);
  });

  it('wants modes on a defense only, two at least, each with an id of its own and the weapon it fights with', () => {
    const repeater = GAME_DATA.structures.find((def) => def.id === 'aetherRepeater')!;
    const [first, second] = repeater.modes!;
    const [good] = withStructure('aetherRepeater', {});
    expect(paths(good)).toEqual([]);
    const [one, at] = withStructure('aetherRepeater', { modes: [first!] });
    expect(paths(one)).toEqual([`${at}.modes`]);
    // The first fights with the structure's own weapon, and every other with one of its own.
    const [swapped] = withStructure('aetherRepeater', { modes: [second!, first!] });
    expect(paths(swapped)).toEqual([`${at}.modes[0].weapon`, `${at}.modes[1].weapon`]);
    const [twice] = withStructure('aetherRepeater', {
      modes: [first!, { ...second!, id: first!.id }],
    });
    expect(paths(twice)).toEqual([`${at}.modes[1].id`]);
    const [badId] = withStructure('aetherRepeater', {
      modes: [first!, { ...second!, id: 'Wide' }],
    });
    expect(paths(badId)).toEqual([`${at}.modes[1].id`]);
    const [badWeapon] = withStructure('aetherRepeater', {
      modes: [first!, { ...second!, weapon: { ...second!.weapon!, rangeMilli: 0 } }],
    });
    expect(paths(badWeapon)).toEqual([`${at}.modes[1].weapon.rangeMilli`]);
    // A building with no weapon has no way to fight, nor a cost for a shot.
    const [quarry, q] = withStructure('quarry', {
      modes: repeater.modes!,
      shotCost: { aether: 1 },
    });
    expect(paths(quarry)).toEqual([`${q}.modes`, `${q}.shotCost`]);
    const [stones] = withStructure('aetherRepeater', {
      shotCost: { aether: 1, gold: 1 } as unknown as StructureDef['shotCost'],
    });
    expect(paths(stones)).toEqual([`${at}.shotCost.gold`]);
    // One that watches for a mass landing aims at the thick of it, with its one weapon.
    const orrery = GAME_DATA.structures.find((def) => def.id === 'starOrrery')!;
    const [watching, o] = withStructure('starOrrery', {
      modes: [
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two', weapon: orrery.weapon! },
      ],
    });
    expect(paths(watching)).toEqual([`${o}.modes`]);
  });

  it('wants a beam that grows on one raider to aim, and to grow', () => {
    const sunlance = GAME_DATA.structures.find((def) => def.id === 'sunlance')!;
    const beam = sunlance.weapon!;
    const [, at] = withStructure('sunlance', {});
    const growing = (focus: object, weapon: object = {}): GameData =>
      withStructure('sunlance', { weapon: { ...beam, ...weapon, focus } as AttackDef })[0];
    expect(paths(growing({ stepPermille: 1, maxPermille: 1001 }))).toEqual([]);
    expect(paths(growing({ stepPermille: 0, maxPermille: 1000 }))).toEqual([
      `${at}.weapon.focus.stepPermille`,
      `${at}.weapon.focus.maxPermille`,
    ]);
    // A shockwave and a cone fixed to the way it faces aim at nobody.
    const focus = { stepPermille: 500, maxPermille: 2000 };
    expect(paths(growing(focus, { delivery: { kind: 'pulse', visual: 'testWave' } }))).toEqual([
      `${at}.weapon.focus`,
    ]);
    const fixed = { kind: 'cone', widthMilli: 2000, fixed: true, visual: 'testBreath' };
    expect(paths(growing(focus, { delivery: fixed }))).toEqual([`${at}.weapon.focus`]);
    // A mode's weapon is checked as any other.
    const [, split] = sunlance.modes!;
    const [badMode] = withStructure('sunlance', {
      modes: [
        sunlance.modes![0]!,
        { ...split!, weapon: { ...split!.weapon!, focus: { ...focus, maxPermille: 900 } } },
      ],
    });
    expect(paths(badMode)).toEqual([`${at}.modes[1].weapon.focus.maxPermille`]);
    // A unit or a Paragon may turn on a structure, so its attack has no such beam.
    const unit = withUnit((def) => ({ ...def, attack: { ...def.attack!, focus } }));
    expect(paths(unit)).toEqual(['units[0].attack.focus']);
  });

  it('rejects a trap that blasts with no damage, and a Forge level with no slots', () => {
    const snapmine = GAME_DATA.structures.find((def) => def.id === 'snapmine')!;
    const [quiet, mine] = withStructure('snapmine', {
      levels: snapmine.levels.map(({ damage: _, ...level }) => level),
    });
    // Every level is checked, and the mine has one for each tier.
    expect(paths(quiet)).toEqual(snapmine.levels.map((_, l) => `${mine}.levels[${l}].damage`));

    const forge = GAME_DATA.structures.find((def) => def.id === 'invocationForge')!;
    const [empty, at] = withStructure('invocationForge', {
      levels: forge.levels.map((level, i) => (i === 2 ? { ...level, invocationSlots: 0 } : level)),
    });
    expect(paths(empty)).toEqual([`${at}.levels[2].invocationSlots`]);
  });
});

describe('the Muster Field, the Sky Dock, the Paragon Sanctum and the Wisp Lodge', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const dockAt = GAME_DATA.structures.findIndex((def) => def.id === 'skyDock');
  /** A copy of the real data with every level of the Sky Dock changed. */
  const withDock = (change: (level: StructureLevel) => StructureLevel): GameData => ({
    ...GAME_DATA,
    structures: GAME_DATA.structures.map((def) =>
      def.id === 'skyDock' ? { ...def, levels: def.levels.map(change) } : def,
    ),
  });

  it('ships all four from tier I, one of each, at the sizes their models have', () => {
    const index = indexGameData(GAME_DATA);
    const sizes = [
      ['musterField', 'mustersArmy', 4, 2380],
      ['skyDock', 'launchesRaids', 4, 3580],
      ['paragonSanctum', 'homesParagon', 3, 3220],
      ['wispLodge', undefined, 2, 2250],
    ] as const;
    for (const [id, role, side, heightMilli] of sizes) {
      const def = index.structure(id);
      expect(def, id).toMatchObject({
        category: 'army',
        unlockTier: 1,
        footprint: { w: side, h: side },
        heightMilli,
        maxCount: [1, 1, 1, 1, 1],
        countsForDestruction: true,
      });
      expect(def?.role, id).toBe(role);
    }
    // The first dock rests its skyship as long as the match rules have until now.
    expect(index.structure('skyDock')?.levels[0]?.skyshipRechargeMs).toBe(
      GAME_DATA.rules.raid.skyshipRechargeMs,
    );
  });

  it('wants a recharge time of whole ticks on every level of a Sky Dock', () => {
    // One complaint for every level the dock has.
    const at = GAME_DATA.structures[dockAt]!.levels.map(
      (_, l) => `structures[${dockAt}].levels[${l}].skyshipRechargeMs`,
    );
    const none = withDock(({ skyshipRechargeMs: _, ...level }) => level);
    expect(paths(none)).toEqual(at);
    expect(paths(withDock((level) => ({ ...level, skyshipRechargeMs: 0 })))).toEqual(at);
    expect(paths(withDock((level) => ({ ...level, skyshipRechargeMs: 1020 })))).toEqual(at);
    expect(paths(withDock((level) => ({ ...level, skyshipRechargeMs: 50 })))).toEqual([]);
  });
});

describe('the units with their own way with walls', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  /** A copy of the real data in which the first unit has these traits. */
  const withTraits = (traits: readonly UnitTrait[]): GameData =>
    withUnit((unit) => ({ ...unit, traits }));

  it('ships the Tuskram, the Vaulter and the Phasewalker as the design has them', () => {
    const index = indexGameData(GAME_DATA);
    const units = [
      ['tuskram', 2, 3, 'walls', 'chargesBlows'],
      ['vaulter', 3, 5, 'defenses', 'leapsWalls'],
      ['phasewalker', 4, 6, 'nearest', 'blinksThroughWalls'],
    ] as const;
    for (const [id, unlockTier, capacity, seeks, trait] of units) {
      const def = index.unit(id);
      expect(def, id).toMatchObject({ unlockTier, capacity, seeks, squadSize: 1, layer: 'ground' });
      expect(
        def?.traits.map((entry) => entry.kind),
        id,
      ).toEqual([trait]);
    }
  });

  it('wants a leap and a blink to take one tick at least, in whole ticks', () => {
    expect(paths(withTraits([{ kind: 'leapsWalls', leapMs: 50 }]))).toEqual([]);
    expect(paths(withTraits([{ kind: 'leapsWalls', leapMs: 0 }]))).toEqual([
      'units[0].traits[0].leapMs',
    ]);
    expect(paths(withTraits([{ kind: 'leapsWalls', leapMs: 620 }]))).toEqual([
      'units[0].traits[0].leapMs',
    ]);
    expect(paths(withTraits([{ kind: 'blinksThroughWalls', blinkMs: 50 }]))).toEqual([]);
    expect(paths(withTraits([{ kind: 'blinksThroughWalls', blinkMs: 0 }]))).toEqual([
      'units[0].traits[0].blinkMs',
    ]);
    // A trait written the old way, with no time at all.
    const bare = [{ kind: 'leapsWalls' }, { kind: 'knockbackResist', permille: 500 }];
    expect(paths(withTraits(bare as UnitTrait[]))).toEqual(['units[0].traits[0].leapMs']);
  });

  it('wants a charge that adds something for each tile, up to something', () => {
    const charge = (perTilePermille: number, maxPermille: number): UnitTrait[] => [
      { kind: 'chargesBlows', perTilePermille, maxPermille },
    ];
    expect(paths(withTraits(charge(1, 1)))).toEqual([]);
    expect(paths(withTraits(charge(0, 2000)))).toEqual(['units[0].traits[0].perTilePermille']);
    expect(paths(withTraits(charge(250, 0)))).toEqual(['units[0].traits[0].maxPermille']);
    expect(paths(withTraits(charge(250.5, 2000)))).toEqual(['units[0].traits[0].perTilePermille']);
  });

  it('refuses a unit with more than one way past a wall', () => {
    const leap: UnitTrait = { kind: 'leapsWalls', leapMs: 600 };
    const blink: UnitTrait = { kind: 'blinksThroughWalls', blinkMs: 400 };
    const crush: UnitTrait = { kind: 'walksThroughWalls' };
    const charge: UnitTrait = { kind: 'chargesBlows', perTilePermille: 250, maxPermille: 2000 };
    for (const pair of [
      [leap, blink],
      [leap, crush],
      [blink, crush],
    ]) {
      const issues = validateGameData(withTraits(pair));
      expect(issues.map((issue) => issue.path)).toEqual(['units[0].traits']);
      expect(issues[0]?.message).toMatch(/more than one way past a wall/);
    }
    // A charge goes with any of them.
    expect(paths(withTraits([leap, charge]))).toEqual([]);
    expect(paths(withTraits([charge, crush]))).toEqual([]);
  });
});

describe('siege units', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const carries = (capacity: number): UnitTrait => ({ kind: 'carriesSquad', capacity });

  it('ships the Siege Tortoise as the design has it', () => {
    const tortoise = indexGameData(GAME_DATA).unit('siegeTortoise');
    expect(tortoise).toMatchObject({
      unlockTier: 5,
      squadSize: 1,
      slot: 'siege',
      capacity: 0,
      seeks: 'core',
      layer: 'ground',
    });
    expect(tortoise?.traits).toEqual([{ kind: 'walksThroughWalls' }, carries(10)]);
    expect(GAME_DATA.rules.raid.siegeSlots).toBe(1);
  });

  it('wants room for a squad of some size in a unit that carries one', () => {
    // The first unit is a squad of several, so the tests make it one alone.
    const alone = (traits: readonly UnitTrait[]): GameData =>
      withUnit((unit) => ({ ...unit, squadSize: 1, traits }));
    expect(paths(alone([carries(1)]))).toEqual([]);
    expect(paths(alone([carries(0)]))).toEqual(['units[0].traits[0].capacity']);
    expect(paths(alone([{ kind: 'carriesSquad' } as UnitTrait]))).toEqual([
      'units[0].traits[0].capacity',
    ]);
    expect(paths(alone([{ kind: 'walksThroughWalls' }, carries(2.5)]))).toEqual([
      'units[0].traits[1].capacity',
    ]);
  });

  it('lets only a unit that is alone in its squad carry one, and no Paragon', () => {
    const issues = validateGameData(
      withUnit((unit) => ({ ...unit, squadSize: 2, traits: [carries(5)] })),
    );
    expect(issues).toEqual([
      { path: 'units[0].squadSize', message: 'must be 1 for a unit that carries a squad' },
    ]);

    const [first, ...rest] = GAME_DATA.paragons;
    const paragons = [{ ...first!, traits: [...first!.traits, carries(5)] }, ...rest];
    expect(validateGameData({ ...GAME_DATA, paragons })).toEqual([
      { path: 'paragons[0].traits', message: 'a Paragon cannot carry a squad' },
    ]);
  });

  it('wants a number of siege slots that is not negative', () => {
    const slots = (siegeSlots: number): GameData => ({
      ...GAME_DATA,
      rules: { ...GAME_DATA.rules, raid: { ...GAME_DATA.rules.raid, siegeSlots } },
    });
    expect(paths(slots(0))).toEqual([]);
    expect(paths(slots(3))).toEqual([]);
    expect(paths(slots(-1))).toEqual(['rules.raid.siegeSlots']);
    expect(paths(slots(1.5))).toEqual(['rules.raid.siegeSlots']);
  });
});

describe('units that fly', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const at = 'units[0].flyHeightMilli';
  /** A copy of the real data in which the first unit flies, at this height or at none. */
  const flying = (flyHeightMilli?: number): GameData =>
    withUnit((unit) => ({
      ...unit,
      layer: 'air',
      ...(flyHeightMilli === undefined ? {} : { flyHeightMilli }),
    }));

  it('ships the Thunder Manta as the design has it', () => {
    const manta = indexGameData(GAME_DATA).unit('thunderManta');
    expect(manta).toMatchObject({
      unlockTier: 3,
      squadSize: 1,
      capacity: 5,
      slot: 'army',
      layer: 'air',
      seeks: 'defenses',
    });
    // It drops its eggs on what stands on the ground, and cannot fight in the air.
    expect(manta?.attack).toMatchObject({ hits: 'ground' });
    expect(manta?.attack?.splashRadiusMilli).toBeGreaterThan(0);
    // Slow: nothing else in an army but the two heavies, the Cragback and the
    // Colossus, is slower.
    const heavies = ['cragback', 'colossus'];
    for (const unit of GAME_DATA.units) {
      if (unit.slot !== 'army' || unit.id === 'thunderManta' || heavies.includes(unit.id)) continue;
      expect(unit.speedMilliPerSec, unit.id).toBeGreaterThan(manta!.speedMilliPerSec);
    }
    // It flies higher than any wall piece is tall.
    for (const structure of GAME_DATA.structures) {
      if (structure.category !== 'wall') continue;
      expect(manta!.flyHeightMilli, structure.id).toBeGreaterThan(structure.heightMilli);
    }
  });

  it('gives a height to fly at to everything in the air, and to nothing on the ground', () => {
    for (const body of [...GAME_DATA.units, ...GAME_DATA.paragons]) {
      expect(body.flyHeightMilli !== undefined, body.id).toBe(body.layer === 'air');
    }
  });

  it('wants a unit in the air to have a height to fly at', () => {
    expect(validateGameData(flying(1))).toEqual([]);
    expect(validateGameData(flying())).toEqual([
      { path: at, message: 'must be at least 1 for a unit that flies' },
    ]);
    expect(paths(flying(0))).toEqual([at]);
    // A negative number is refused twice over: as a number, and as a height.
    expect([...new Set(paths(flying(-3000)))]).toEqual([at]);
    expect(paths(flying(2500.5))).toEqual([at]);
  });

  it('wants a unit on the ground to have none', () => {
    const walker = withUnit((unit) => ({ ...unit, layer: 'ground', flyHeightMilli: 3000 }));
    expect(validateGameData(walker)).toEqual([
      { path: at, message: 'is only for a unit whose layer is air' },
    ]);
  });

  it('wants the same of a Paragon', () => {
    const [first, ...rest] = GAME_DATA.paragons;
    const paragon = (change: object): GameData => ({
      ...GAME_DATA,
      paragons: [{ ...first!, ...change }, ...rest],
    });
    expect(paths(paragon({ layer: 'air', flyHeightMilli: 2500 }))).toEqual([]);
    expect(paths(paragon({ layer: 'air' }))).toEqual(['paragons[0].flyHeightMilli']);
    expect(paths(paragon({ layer: 'ground', flyHeightMilli: 2500 }))).toEqual([
      'paragons[0].flyHeightMilli',
    ]);
  });
});

describe('units that mend', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const mends = (change: object = {}): UnitTrait => ({
    kind: 'mendsAllies',
    rangeMilli: 3000,
    radiusMilli: 1500,
    cooldownMs: 1500,
    windupMs: 600,
    ...change,
  });
  /** A copy of the real data in which the first unit is a healer, with one thing changed. */
  const healer = (change: (unit: UnitDef) => UnitDef = (unit) => unit): GameData =>
    withUnit((unit) => {
      const { attack: _attack, ...rest } = unit;
      return change({
        ...rest,
        seeks: 'woundedAllies',
        traits: [mends()],
        levels: unit.levels.map((level) => ({ ...level, damage: 0, heal: 30 })),
      });
    });

  it('ships the Mendwing as the design has it', () => {
    const mendwing = indexGameData(GAME_DATA).unit('mendwing');
    expect(mendwing).toMatchObject({
      unlockTier: 4,
      squadSize: 1,
      capacity: 10,
      slot: 'army',
      layer: 'air',
      seeks: 'woundedAllies',
    });
    // It heals and cannot fight.
    expect(mendwing?.attack).toBeUndefined();
    expect(mendwing?.traits.map((trait) => trait.kind)).toEqual(['mendsAllies']);
    for (const level of mendwing!.levels) {
      expect(level.heal).toBeGreaterThan(0);
      expect(level.damage).toBe(0);
    }
    // It flies over every wall piece, and under the Thunder Manta.
    for (const structure of GAME_DATA.structures) {
      if (structure.category !== 'wall') continue;
      expect(mendwing!.flyHeightMilli, structure.id).toBeGreaterThan(structure.heightMilli);
    }
    const manta = indexGameData(GAME_DATA).unit('thunderManta');
    expect(mendwing!.flyHeightMilli).toBeLessThan(manta!.flyHeightMilli!);
  });

  it('is the only unit that looks for the wounded, or heals', () => {
    for (const unit of GAME_DATA.units) {
      const mender = unit.traits.some((trait) => trait.kind === 'mendsAllies');
      expect(unit.seeks === 'woundedAllies', unit.id).toBe(mender);
      expect(unit.attack === undefined, unit.id).toBe(mender);
      for (const level of unit.levels) expect(level.heal !== undefined, unit.id).toBe(mender);
    }
  });

  it('takes a unit with no weapon that looks for the wounded and heals at every level', () => {
    expect(validateGameData(healer())).toEqual([]);
  });

  it('refuses a weapon on a unit that mends', () => {
    const [first] = GAME_DATA.units;
    const armed = healer((unit) => ({ ...unit, attack: first!.attack! }));
    expect(validateGameData(armed)).toEqual([
      { path: 'units[0].attack', message: 'must be absent for a unit that mends its allies' },
    ]);
  });

  it('wants a healer to look for the wounded, and nobody else to', () => {
    const message = 'must be woundedAllies for a unit that mends, and for no other';
    expect(validateGameData(healer((unit) => ({ ...unit, seeks: 'nearest' })))).toEqual([
      { path: 'units[0].seeks', message },
    ]);
    expect(validateGameData(withUnit((unit) => ({ ...unit, seeks: 'woundedAllies' })))).toEqual([
      { path: 'units[0].seeks', message },
    ]);
  });

  it('wants a heal on every level of a healer', () => {
    const heals = (heal: number | undefined): GameData =>
      healer((unit) => ({
        ...unit,
        levels: unit.levels.map((level, l) => {
          const { heal: _heal, ...rest } = level;
          return l === 0 && heal !== undefined ? { ...rest, heal } : l === 0 ? rest : level;
        }),
      }));
    expect(validateGameData(heals(1))).toEqual([]);
    expect(validateGameData(heals(undefined))).toEqual([
      {
        path: 'units[0].levels[0].heal',
        message: 'must be at least 1 for a unit that mends its allies',
      },
    ]);
    expect(paths(heals(0))).toEqual(['units[0].levels[0].heal']);
    expect(paths(heals(12.5))).toEqual(['units[0].levels[0].heal']);
  });

  it('wants no heal on a level of a unit that fights', () => {
    const fighter = withUnit((unit) => ({
      ...unit,
      levels: unit.levels.map((level, l) => (l === 0 ? { ...level, heal: 30 } : level)),
    }));
    expect(validateGameData(fighter)).toEqual([
      { path: 'units[0].levels[0].heal', message: 'is only for a unit that mends its allies' },
    ]);
  });

  it('wants a reach, a spread and a rhythm of whole ticks', () => {
    const withMend = (change: object): GameData =>
      healer((unit) => ({ ...unit, traits: [mends(change)] }));
    const at = 'units[0].traits[0]';
    expect(
      paths(withMend({ rangeMilli: 1, radiusMilli: 1, cooldownMs: 50, windupMs: 50 })),
    ).toEqual([]);
    expect(paths(withMend({ windupMs: 0 }))).toEqual([]);
    expect(paths(withMend({ rangeMilli: 0 }))).toEqual([`${at}.rangeMilli`]);
    expect(paths(withMend({ radiusMilli: 0 }))).toEqual([`${at}.radiusMilli`]);
    expect(paths(withMend({ cooldownMs: 0, windupMs: 0 }))).toEqual([`${at}.cooldownMs`]);
    expect(paths(withMend({ cooldownMs: 1520 }))).toEqual([`${at}.cooldownMs`]);
    expect(paths(withMend({ cooldownMs: 500, windupMs: 550 }))).toEqual([`${at}.windupMs`]);
    // A trait with its numbers left out.
    expect(
      paths(healer((unit) => ({ ...unit, traits: [{ kind: 'mendsAllies' } as UnitTrait] }))),
    ).toEqual([`${at}.rangeMilli`, `${at}.radiusMilli`, `${at}.cooldownMs`, `${at}.windupMs`]);
  });

  it('lets no Paragon mend', () => {
    const [first, ...rest] = GAME_DATA.paragons;
    const paragons = [{ ...first!, traits: [...first!.traits, mends()] }, ...rest];
    expect(validateGameData({ ...GAME_DATA, paragons })).toEqual([
      { path: 'paragons[0].traits', message: 'a Paragon cannot mend its allies' },
    ]);
  });
});

describe('attacks that are a cone', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  /** A copy of the real data in which the first unit's attack is a cone, with one thing changed. */
  const breathing = (delivery: object = {}, attack: object = {}): GameData =>
    withUnit((unit) => ({
      ...unit,
      attack: {
        hits: 'ground',
        rangeMilli: 2000,
        cooldownMs: 2000,
        windupMs: 500,
        delivery: { kind: 'cone', widthMilli: 3000, visual: 'testBreath', ...delivery },
        ...attack,
      },
    }));

  it('ships the Skywhale as the design has it', () => {
    const whale = indexGameData(GAME_DATA).unit('skywhale');
    expect(whale).toMatchObject({
      unlockTier: 4,
      squadSize: 1,
      capacity: 20,
      slot: 'army',
      layer: 'air',
      seeks: 'nearest',
    });
    // Its breath is a cone over the ground. It cannot fight in the air.
    expect(whale?.attack).toMatchObject({ hits: 'ground', delivery: { kind: 'cone' } });
    // A heavy flyer: the heaviest thing in the air, with the most hit points of any flyer.
    for (const unit of GAME_DATA.units) {
      if (unit.layer !== 'air' || unit.id === 'skywhale') continue;
      expect(unit.mass, unit.id).toBeLessThan(whale!.mass);
      expect(unit.levels[0]!.hp, unit.id).toBeLessThan(whale!.levels[0]!.hp);
    }
    // It flies over every wall piece, and above the other flyers.
    for (const structure of GAME_DATA.structures) {
      if (structure.category !== 'wall') continue;
      expect(whale!.flyHeightMilli, structure.id).toBeGreaterThan(structure.heightMilli);
    }
    for (const unit of GAME_DATA.units) {
      if (unit.layer !== 'air' || unit.id === 'skywhale') continue;
      expect(unit.flyHeightMilli, unit.id).toBeLessThan(whale!.flyHeightMilli!);
    }
  });

  it('takes a cone with a width and a visual', () => {
    expect(validateGameData(breathing())).toEqual([]);
    expect(validateGameData(breathing({ widthMilli: 1 }))).toEqual([]);
  });

  it('wants a cone to have a width', () => {
    const at = 'units[0].attack.delivery.widthMilli';
    expect(validateGameData(breathing({ widthMilli: 0 }))).toEqual([
      { path: at, message: 'must be at least 1' },
    ]);
    expect([...new Set(paths(breathing({ widthMilli: -3000 })))]).toEqual([at]);
    expect(paths(breathing({ widthMilli: 1500.5 }))).toEqual([at]);
    expect(paths(breathing({ widthMilli: undefined }))).toEqual([at]);
  });

  it('wants a cone to name its visual', () => {
    expect(paths(breathing({ visual: '' }))).toEqual(['units[0].attack.delivery.visual']);
  });

  it('lets no cone have a blast as well', () => {
    expect(validateGameData(breathing({}, { splashRadiusMilli: 1500 }))).toEqual([
      {
        path: 'units[0].attack.splashRadiusMilli',
        message: 'must be absent for an attack that is a cone',
      },
    ]);
  });

  it('wants a wind to push', () => {
    expect(validateGameData(breathing({ wind: true }, { knockback: 1000 }))).toEqual([]);
    for (const attack of [{}, { knockback: 0 }]) {
      expect(validateGameData(breathing({ wind: true }, attack))).toEqual([
        { path: 'units[0].attack.knockback', message: 'must be more than 0 for a wind' },
      ]);
    }
  });

  it("checks the cone of a Paragon as it does a unit's", () => {
    const [first, ...rest] = GAME_DATA.paragons;
    const paragon = (delivery: object): GameData => ({
      ...GAME_DATA,
      paragons: [{ ...first!, attack: { ...first!.attack, delivery } as AttackDef }, ...rest],
    });
    expect(paths(paragon({ kind: 'cone', widthMilli: 2500, visual: 'testBreath' }))).toEqual([]);
    expect(paths(paragon({ kind: 'cone', widthMilli: 0, visual: 'testBreath' }))).toEqual([
      'paragons[0].attack.delivery.widthMilli',
    ]);
  });

  /** A copy of the real data in which the first defense's weapon is this cone. */
  const defended = (delivery: object): GameData => {
    const defense = GAME_DATA.structures.findIndex((def) => def.weapon !== undefined);
    const structures = GAME_DATA.structures.map((def, i) => {
      if (i !== defense) return def;
      const { splashRadiusMilli: _splash, ...weapon } = def.weapon!;
      return { ...def, weapon: { ...weapon, delivery } as AttackDef };
    });
    return { ...GAME_DATA, structures };
  };

  it("takes a cone as a structure's weapon, turning or fixed to the way it faces", () => {
    const cone = { kind: 'cone', widthMilli: 2500, visual: 'testBreath' };
    expect(validateGameData(defended(cone))).toEqual([]);
    expect(validateGameData(defended({ ...cone, fixed: true }))).toEqual([]);
    expect(paths(defended({ ...cone, widthMilli: 0 }))).toEqual([
      expect.stringMatching(/^structures\[\d+\]\.weapon\.delivery\.widthMilli$/),
    ]);
  });

  it('lets no unit and no Paragon have a cone that is fixed', () => {
    expect(validateGameData(breathing({ fixed: true }))).toEqual([
      { path: 'units[0].attack.delivery.fixed', message: "is only for a structure's weapon" },
    ]);
    // Said to be off is still said: the field has no meaning for a unit.
    expect(paths(breathing({ fixed: false }))).toEqual(['units[0].attack.delivery.fixed']);
    const [first, ...rest] = GAME_DATA.paragons;
    const delivery = { kind: 'cone', widthMilli: 2500, fixed: true, visual: 'testBreath' };
    const paragons = [{ ...first!, attack: { ...first!.attack, delivery } as AttackDef }, ...rest];
    expect(paths({ ...GAME_DATA, paragons })).toEqual(['paragons[0].attack.delivery.fixed']);
  });

  it('ships the Gale Horn and the Shard Scatterer as the design has them', () => {
    const index = indexGameData(GAME_DATA);
    const horn = index.structure('galeHorn');
    expect(horn).toMatchObject({ category: 'defense', unlockTier: 3, footprint: { w: 2, h: 2 } });
    // A wind cone aimed when it is built, for the air and the ground.
    expect(horn?.weapon).toMatchObject({ hits: 'both', delivery: { kind: 'cone', fixed: true } });
    // It shoves and does no harm. What is light flies, and what is heavy stays.
    const push = horn!.weapon!.knockback!;
    const least = GAME_DATA.rules.physics.knockbackMinMilliPerSec;
    const thrown = (id: string): boolean => {
      const unit = index.unit(id)!;
      const resist = unit.traits.find((trait) => trait.kind === 'knockbackResist');
      const kept = 1000 - (resist?.kind === 'knockbackResist' ? resist.permille : 0);
      const speed = Math.trunc((push * kept) / (unit.mass * 1000));
      return speed > 0 && speed >= least;
    };
    for (const level of horn!.levels) expect(level.damage).toBe(0);
    expect(['kindling', 'glintshot', 'thunderManta', 'mendwing'].filter(thrown)).toHaveLength(4);
    expect(['cragback', 'colossus', 'skywhale', 'siegeTortoise'].filter(thrown)).toEqual([]);

    const scatterer = index.structure('shardScatterer');
    expect(scatterer).toMatchObject({
      category: 'defense',
      unlockTier: 5,
      footprint: { w: 2, h: 2 },
    });
    // A cone burst at a target, for the ground and the air.
    expect(scatterer?.weapon).toMatchObject({ hits: 'both', delivery: { kind: 'cone' } });
    expect(scatterer?.weapon?.delivery).not.toHaveProperty('fixed');
    for (const level of scatterer!.levels) expect(level.damage).toBeGreaterThan(0);
  });
});

describe('weapons that are a pulse', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const PULSE = { kind: 'pulse', visual: 'testWave' };

  const DEFENSE = GAME_DATA.structures.findIndex((def) => def.weapon !== undefined);
  /** A copy of the real data in which the first defense's weapon is a pulse, with one thing changed. */
  const pulsing = (delivery: object = {}, weapon: object = {}): GameData => {
    const structures = GAME_DATA.structures.map((def, i) => {
      if (i !== DEFENSE) return def;
      const { splashRadiusMilli: _splash, minRangeMilli: _near, ...rest } = def.weapon!;
      return {
        ...def,
        weapon: { ...rest, delivery: { ...PULSE, ...delivery }, ...weapon } as AttackDef,
      };
    });
    return { ...GAME_DATA, structures };
  };
  const at = (field: string): string => `structures[${DEFENSE}].weapon.${field}`;

  it("takes a pulse as a structure's weapon", () => {
    expect(validateGameData(pulsing())).toEqual([]);
  });

  it('wants a pulse to name its visual', () => {
    expect(paths(pulsing({ visual: '' }))).toEqual([at('delivery.visual')]);
  });

  it('lets no pulse have a blast or a blind spot as well', () => {
    expect(validateGameData(pulsing({}, { splashRadiusMilli: 1500 }))).toEqual([
      { path: at('splashRadiusMilli'), message: 'must be absent for an attack that is a pulse' },
    ]);
    expect(validateGameData(pulsing({}, { minRangeMilli: 500 }))).toEqual([
      { path: at('minRangeMilli'), message: 'must be absent for an attack that is a pulse' },
    ]);
  });

  it('lets no unit and no Paragon have a pulse', () => {
    const unit = withUnit((def) => ({
      ...def,
      attack: {
        hits: 'ground',
        rangeMilli: 2000,
        cooldownMs: 2000,
        windupMs: 500,
        delivery: PULSE,
      } as AttackDef,
    }));
    expect(validateGameData(unit)).toEqual([
      {
        path: 'units[0].attack.delivery',
        message: "cannot be a pulse: only a structure's weapon has one",
      },
    ]);
    const [first, ...rest] = GAME_DATA.paragons;
    const { splashRadiusMilli: _splash, minRangeMilli: _near, ...attack } = first!.attack;
    const paragons = [{ ...first!, attack: { ...attack, delivery: PULSE } as AttackDef }, ...rest];
    expect(paths({ ...GAME_DATA, paragons })).toEqual(['paragons[0].attack.delivery']);
  });

  it('ships the Repulsor Pylon as the design has it', () => {
    const index = indexGameData(GAME_DATA);
    const pylon = index.structure('repulsorPylon');
    expect(pylon).toMatchObject({ category: 'defense', unlockTier: 4, footprint: { w: 2, h: 2 } });
    // A shockwave for the ground. A flyer passes over it.
    expect(pylon?.weapon).toMatchObject({ hits: 'ground', delivery: { kind: 'pulse' } });
    // It throws troops outward. What is light flies, and a Colossus stands.
    const push = pylon!.weapon!.knockback!;
    const least = GAME_DATA.rules.physics.knockbackMinMilliPerSec;
    const thrown = (id: string): boolean => {
      const unit = index.unit(id)!;
      const resist = unit.traits.find((trait) => trait.kind === 'knockbackResist');
      const kept = 1000 - (resist?.kind === 'knockbackResist' ? resist.permille : 0);
      const speed = Math.trunc((push * kept) / (unit.mass * 1000));
      return speed > 0 && speed >= least;
    };
    expect(['kindling', 'glintshot', 'vaulter', 'tuskram'].filter(thrown)).toHaveLength(4);
    expect(['colossus', 'cragback', 'siegeTortoise'].filter(thrown)).toEqual([]);
    // Every few seconds.
    expect(pylon!.weapon!.cooldownMs).toBeGreaterThanOrEqual(2000);
    expect(pylon!.weapon!.cooldownMs).toBeLessThanOrEqual(8000);
  });
});

describe('weapons that are a chain, and defenses that lie in wait', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);
  const CHAIN = { kind: 'chain', jumps: 2, jumpRangeMilli: 2000, visual: 'testLightning' };

  const COIL = GAME_DATA.structures.findIndex((def) => def.id === 'ambushCoil');
  const TURRET = GAME_DATA.structures.findIndex((def) => def.id === 'boltTurret');
  const TRAP = GAME_DATA.structures.findIndex((def) => def.category === 'trap');
  const QUARRY = GAME_DATA.structures.findIndex((def) => def.id === 'quarry');
  /** A copy of the real data with one structure changed. */
  const changed = (i: number, change: (def: StructureDef) => StructureDef): GameData => ({
    ...GAME_DATA,
    structures: GAME_DATA.structures.map((def, at) => (at === i ? change(def) : def)),
  });
  /** The same, with something about the Ambush Coil's lightning changed. */
  const leaping = (delivery: object = {}, weapon: object = {}): GameData =>
    changed(COIL, (def) => ({
      ...def,
      weapon: { ...def.weapon!, delivery: { ...CHAIN, ...delivery }, ...weapon } as AttackDef,
    }));
  const coil = (field: string): string => `structures[${COIL}].${field}`;

  it("takes a chain as a structure's weapon", () => {
    expect(validateGameData(leaping())).toEqual([]);
  });

  it('wants a chain to leap at least once, some way, and to name its visual', () => {
    expect(validateGameData(leaping({ jumps: 0 }))).toEqual([
      { path: coil('weapon.delivery.jumps'), message: 'must be at least 1' },
    ]);
    expect(validateGameData(leaping({ jumpRangeMilli: 0 }))).toEqual([
      { path: coil('weapon.delivery.jumpRangeMilli'), message: 'must be at least 1' },
    ]);
    expect(paths(leaping({ visual: '' }))).toEqual([coil('weapon.delivery.visual')]);
  });

  it('lets no chain have a blast as well', () => {
    expect(validateGameData(leaping({}, { splashRadiusMilli: 1500 }))).toEqual([
      {
        path: coil('weapon.splashRadiusMilli'),
        message: 'must be absent for an attack that is a chain',
      },
    ]);
  });

  it('lets no unit and no Paragon have a chain', () => {
    const unit = withUnit((def) => ({
      ...def,
      attack: {
        hits: 'ground',
        rangeMilli: 2000,
        cooldownMs: 2000,
        windupMs: 500,
        delivery: CHAIN,
      } as AttackDef,
    }));
    expect(validateGameData(unit)).toEqual([
      {
        path: 'units[0].attack.delivery',
        message: "cannot be a chain: only a structure's weapon has one",
      },
    ]);
    const [first, ...rest] = GAME_DATA.paragons;
    const { splashRadiusMilli: _splash, ...attack } = first!.attack;
    const paragons = [{ ...first!, attack: { ...attack, delivery: CHAIN } as AttackDef }, ...rest];
    expect(paths({ ...GAME_DATA, paragons })).toEqual(['paragons[0].attack.delivery']);
  });

  it('wants a hidden structure that is no trap to say how it lies in wait', () => {
    const { ambush: _ambush, ...bare } = GAME_DATA.structures[COIL]!;
    expect(validateGameData(changed(COIL, () => bare))).toEqual([
      { path: coil('ambush'), message: 'is required for a hidden structure that is no trap' },
    ]);
    // A trap hides without it, as it always has.
    expect(GAME_DATA.structures[TRAP]).toMatchObject({ hiddenFromRaiders: true });
    expect(GAME_DATA.structures[TRAP]).not.toHaveProperty('ambush');
  });

  it('lets only a hidden structure with a weapon lie in wait, and no trap', () => {
    const ambush = { wakeRangeMilli: 2000, riseMs: 500 };
    expect(validateGameData(changed(TURRET, (def) => ({ ...def, ambush })))).toEqual([
      {
        path: `structures[${TURRET}].hiddenFromRaiders`,
        message: 'must be true for a structure that lies in wait',
      },
    ]);
    expect(
      validateGameData(changed(QUARRY, (def) => ({ ...def, hiddenFromRaiders: true, ambush }))),
    ).toEqual([
      { path: `structures[${QUARRY}].ambush`, message: 'is only for a structure with a weapon' },
    ]);
    expect(validateGameData(changed(TRAP, (def) => ({ ...def, ambush })))).toEqual([
      { path: `structures[${TRAP}].ambush`, message: 'must be absent for a trap' },
      { path: `structures[${TRAP}].ambush`, message: 'is only for a structure with a weapon' },
    ]);
  });

  it('wants a wake range, and a rise that falls on a tick', () => {
    const waking = (ambush: object): GameData =>
      changed(COIL, (def) => ({ ...def, ambush: { ...def.ambush!, ...ambush } }));
    expect(validateGameData(waking({ wakeRangeMilli: 0 }))).toEqual([
      { path: coil('ambush.wakeRangeMilli'), message: 'must be at least 1' },
    ]);
    expect(paths(waking({ riseMs: 120 }))).toEqual([coil('ambush.riseMs')]);
    // It may rise in no time at all.
    expect(validateGameData(waking({ riseMs: 0 }))).toEqual([]);
  });

  it('lets only a weapon with a blast watch for a mass landing, and none that lies in wait', () => {
    const massWatch = { wakeCapacity: 40 };
    // A Bolt Turret's bolts have no blast.
    expect(validateGameData(changed(TURRET, (def) => ({ ...def, massWatch })))).toEqual([
      {
        path: `structures[${TURRET}].massWatch`,
        message: 'is only for a structure whose weapon has a blast',
      },
    ]);
    expect(validateGameData(changed(QUARRY, (def) => ({ ...def, massWatch })))).toEqual([
      {
        path: `structures[${QUARRY}].massWatch`,
        message: 'is only for a structure whose weapon has a blast',
      },
    ]);
    expect(validateGameData(changed(COIL, (def) => ({ ...def, massWatch })))).toEqual([
      { path: coil('massWatch'), message: 'is only for a structure whose weapon has a blast' },
      { path: coil('massWatch'), message: 'must be absent for a structure that lies in wait' },
    ]);
    // A Cometcaster's boulders burst, so it could.
    const COMET = GAME_DATA.structures.findIndex((def) => def.id === 'cometcaster');
    expect(validateGameData(changed(COMET, (def) => ({ ...def, massWatch })))).toEqual([]);
  });

  it('wants an army capacity to wake at, of one at least', () => {
    const ORRERY = GAME_DATA.structures.findIndex((def) => def.id === 'starOrrery');
    const waking = (wakeCapacity: number): GameData =>
      changed(ORRERY, (def) => ({ ...def, massWatch: { wakeCapacity } }));
    expect(validateGameData(waking(0))).toEqual([
      { path: `structures[${ORRERY}].massWatch.wakeCapacity`, message: 'must be at least 1' },
    ]);
    expect(validateGameData(waking(1))).toEqual([]);
  });

  it('lets a weapon work from a later level, with damage from that level on and none before', () => {
    const HEART = GAME_DATA.structures.findIndex((def) => def.id === 'starheart');
    const heart = (key: string) => `structures[${HEART}].${key}`;
    const from = (weaponFromLevel: number): GameData =>
      changed(HEART, (def) => ({ ...def, weaponFromLevel }));
    // The Starheart has five levels, and damage on the fourth and fifth.
    expect(validateGameData(from(4))).toEqual([]);
    expect(validateGameData(from(5))).toEqual([
      {
        path: heart('levels[3].damage'),
        message: 'must be absent below the level the weapon works from',
      },
    ]);
    expect(validateGameData(from(3))).toEqual([
      {
        path: heart('levels[2].damage'),
        message: 'is required because the structure has a weapon',
      },
    ]);
    // From the first level is no later level, and there is no sixth.
    const outside = "must be one of the structure's levels after the first";
    expect(validateGameData(from(1))).toEqual([
      { path: heart('weaponFromLevel'), message: outside },
      {
        path: heart('levels[0].damage'),
        message: 'is required because the structure has a weapon',
      },
      {
        path: heart('levels[1].damage'),
        message: 'is required because the structure has a weapon',
      },
      {
        path: heart('levels[2].damage'),
        message: 'is required because the structure has a weapon',
      },
    ]);
    expect(validateGameData(from(6))).toEqual([
      { path: heart('weaponFromLevel'), message: outside },
      {
        path: heart('levels[3].damage'),
        message: 'must be absent below the level the weapon works from',
      },
      {
        path: heart('levels[4].damage'),
        message: 'must be absent below the level the weapon works from',
      },
    ]);
    // A structure with no weapon has nothing to work.
    expect(validateGameData(changed(QUARRY, (def) => ({ ...def, weaponFromLevel: 2 })))).toEqual([
      {
        path: `structures[${QUARRY}].weaponFromLevel`,
        message: 'is only for a structure with a weapon',
      },
    ]);
  });

  it('ships the Starheart with its pulse from Ascension IV, as the design has it', () => {
    const def = indexGameData(GAME_DATA).structure('starheart');
    expect(def?.weaponFromLevel).toBe(4);
    expect(def?.weapon).toMatchObject({ hits: 'ground', delivery: { kind: 'pulse' } });
    expect(def!.levels.map((level) => level.damage !== undefined)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it('ships the Star Orrery as the design has it', () => {
    const def = indexGameData(GAME_DATA).structure('starOrrery');
    expect(def).toMatchObject({
      category: 'defense',
      unlockTier: 5,
      footprint: { w: 3, h: 3 },
      hiddenFromRaiders: false,
      countsForDestruction: true,
      // Wakes after 40 army capacity has landed.
      massWatch: { wakeCapacity: 40 },
    });
    // Star-rain, for the ground only.
    expect(def?.weapon).toMatchObject({ hits: 'ground', delivery: { kind: 'projectile' } });
    expect(def?.weapon?.splashRadiusMilli).toBeGreaterThan(0);
    for (const level of def!.levels) expect(level.damage).toBeGreaterThan(0);
  });

  it('ships the Ambush Coil as the design has it', () => {
    const def = indexGameData(GAME_DATA).structure('ambushCoil');
    expect(def).toMatchObject({
      category: 'defense',
      unlockTier: 3,
      footprint: { w: 2, h: 2 },
      // Hidden until raiders come close.
      hiddenFromRaiders: true,
      countsForDestruction: true,
    });
    // Chain lightning, for the ground and the air.
    expect(def?.weapon).toMatchObject({ hits: 'both', delivery: { kind: 'chain' } });
    for (const level of def!.levels) expect(level.damage).toBeGreaterThan(0);
    // It wakes inside the reach of its lightning, so whoever wakes it is in it.
    expect(def!.ambush!.wakeRangeMilli).toBeGreaterThan(0);
    expect(def!.ambush!.wakeRangeMilli).toBeLessThan(def!.weapon!.rangeMilli);
  });

  it('ships the Prism Tower as the design has it', () => {
    const index = indexGameData(GAME_DATA);
    const def = index.structure('prismTower');
    expect(def).toMatchObject({
      category: 'defense',
      unlockTier: 3,
      footprint: { w: 2, h: 2 },
      topples: true,
      hiddenFromRaiders: false,
    });
    // A beam that splits across a group, for the ground and the air.
    expect(def?.weapon).toMatchObject({ hits: 'both', delivery: { kind: 'chain', fork: true } });
    for (const level of def!.levels) expect(level.damage).toBeGreaterThan(0);
    // Short range: the troops that shoot from far off outreach it.
    for (const id of ['glintshot', 'flarecaster']) {
      expect(index.unit(id)!.attack!.rangeMilli, id).toBeGreaterThan(def!.weapon!.rangeMilli);
    }
    expect(def!.weapon!.rangeMilli).toBeLessThan(index.structure('boltTurret')!.weapon!.rangeMilli);
  });
});

describe('the Garrison Hall and research', () => {
  const paths = (data: GameData): string[] => validateGameData(data).map((issue) => issue.path);

  /** A copy of the real data with its first Invocation changed. */
  function withInvocation(change: (invocation: InvocationDef) => InvocationDef): GameData {
    const [first, ...rest] = GAME_DATA.invocations;
    if (first === undefined) throw new Error('no Invocations');
    return { ...GAME_DATA, invocations: [change(first), ...rest] };
  }

  it('ships a Garrison Hall that holds squads and a Research Spire that topples', () => {
    const index = indexGameData(GAME_DATA);
    const hall = index.structure('garrisonHall');
    expect(hall).toMatchObject({ role: 'holdsGarrison', unlockTier: 3, footprint: { w: 3, h: 3 } });
    expect(hall?.levels[0]?.garrisonCapacity).toBeGreaterThan(0);
    expect(index.structure('researchSpire')).toMatchObject({
      role: 'researches',
      unlockTier: 2,
      topples: true,
    });
    expect(GAME_DATA.rules.raid.sallyMilli).toBeGreaterThan(0);
  });

  it('wants a research cost and time on every unit level but the first', () => {
    const second = withUnit((unit) => ({ ...unit, levels: [unit.levels[0]!, unit.levels[0]!] }));
    expect(paths(second)).toEqual(['units[0].levels[1].researchCost']);

    const first = withUnit((unit) => ({
      ...unit,
      levels: [{ ...unit.levels[0]!, researchCost: { aether: 50 }, researchMs: 5000 }],
    }));
    expect(paths(first)).toEqual(['units[0].levels[0].researchCost']);

    const good = withUnit((unit) => ({
      ...unit,
      levels: [
        unit.levels[0]!,
        { ...unit.levels[0]!, researchCost: { aether: 50 }, researchMs: 5000 },
      ],
    }));
    expect(paths(good)).toEqual([]);

    const odd = withUnit((unit) => ({
      ...unit,
      levels: [
        unit.levels[0]!,
        { ...unit.levels[0]!, researchCost: { aether: 0.5 }, researchMs: 5020 },
      ],
    }));
    expect(paths(odd)).toEqual(
      expect.arrayContaining([
        'units[0].levels[1].researchCost.aether',
        'units[0].levels[1].researchMs',
      ]),
    );
  });

  it('rejects a Garrison Hall level that holds nothing', () => {
    const at = GAME_DATA.structures.findIndex((def) => def.id === 'garrisonHall');
    const structures = GAME_DATA.structures.map((def) =>
      def.id === 'garrisonHall'
        ? { ...def, levels: def.levels.map(({ garrisonCapacity: _, ...level }) => level) }
        : def,
    );
    expect(paths({ ...GAME_DATA, structures })).toEqual(
      GAME_DATA.structures[at]!.levels.map(
        (_, l) => `structures[${at}].levels[${l}].garrisonCapacity`,
      ),
    );
  });

  it('keeps an Invocation to four upgrades, each of numbers it already has', () => {
    const upgrade = { params: {}, researchCost: { aether: 100 }, researchMs: 10_000 };
    const fine = withInvocation((invocation) => ({
      ...invocation,
      upgrades: [upgrade, upgrade, upgrade, upgrade],
    }));
    expect(paths(fine)).toEqual([]);

    const many = withInvocation((invocation) => ({
      ...invocation,
      upgrades: [upgrade, upgrade, upgrade, upgrade, upgrade],
    }));
    expect(paths(many)).toEqual(['invocations[0].upgrades']);

    const strange = withInvocation((invocation) => ({
      ...invocation,
      upgrades: [{ ...upgrade, params: { sparkle: 3 } }],
    }));
    expect(paths(strange)).toEqual(['invocations[0].upgrades[0].params.sparkle']);
  });

  it('rejects a garrison that never comes out', () => {
    const rules = { ...GAME_DATA.rules, raid: { ...GAME_DATA.rules.raid, sallyMilli: 0 } };
    expect(paths({ ...GAME_DATA, rules })).toEqual(['rules.raid.sallyMilli']);
  });
});
