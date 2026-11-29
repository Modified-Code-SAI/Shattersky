import { GAME_DATA, type AttackDef, type StructureDef, type TrapEffect } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { neverTurns, reachNote, strikeLine, trapLine, weaponLine } from './weapons.ts';

function structure(id: string): StructureDef {
  const found = GAME_DATA.structures.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`The game data has no ${id}.`);
  return found;
}

/**
 * A defense of the game with numbers of the test's own, so that a change to
 * the game's balance does not break what is checked here: the words.
 */
function armed(id: string, weapon: Partial<AttackDef>, damage: readonly number[]): StructureDef {
  const def = structure(id);
  if (def.weapon === undefined) throw new Error(`The ${id} has no weapon.`);
  const first = def.levels[0];
  if (first === undefined) throw new Error(`The ${id} has no levels.`);
  return {
    ...def,
    weapon: { ...def.weapon, ...weapon },
    levels: damage.map((amount) => ({ ...first, damage: amount })),
  };
}

describe('what a defense’s weapon does, in words', () => {
  it('says how far it reaches, whom it hits and how hard', () => {
    const turret = armed(
      'boltTurret',
      { hits: 'ground', rangeMilli: 6000, cooldownMs: 600 },
      [18, 24],
    );
    expect(weaponLine(turret, 1)).toBe('Reach 6 tiles · ground only · 18 damage every 0.6s');
    // The damage is that of the level it stands at.
    expect(weaponLine(turret, 2)).toBe('Reach 6 tiles · ground only · 24 damage every 0.6s');
    const spire = armed('watchspire', { hits: 'both', rangeMilli: 9000, cooldownMs: 1400 }, [54]);
    expect(weaponLine(spire, 1)).toBe('Reach 9 tiles · ground and air · 54 damage every 1.4s');
    expect(weaponLine({ ...spire, weapon: { ...spire.weapon!, hits: 'air' } }, 1)).toContain(
      ' · air only · ',
    );
  });

  it('names a blind spot and a burst', () => {
    const caster = armed(
      'cometcaster',
      { rangeMilli: 8000, minRangeMilli: 3000, cooldownMs: 3500, splashRadiusMilli: 1500 },
      [35],
    );
    expect(weaponLine(caster, 1)).toBe(
      'Reach 3 to 8 tiles · ground only · 35 damage every 3.5s, to all within 1.5 tiles',
    );
  });

  it('says that a cone hits all in it, and that a fixed one goes the way it faces', () => {
    const scatterer = armed('shardScatterer', { rangeMilli: 4500, cooldownMs: 2200 }, [55]);
    expect(weaponLine(scatterer, 1)).toBe(
      'Reach 4.5 tiles · ground and air · 55 damage every 2.2s, to all in its cone',
    );
    // The Gale Horn does no damage: what it does is throw raiders back.
    const horn = armed('galeHorn', { rangeMilli: 5000, cooldownMs: 4000 }, [0]);
    expect(weaponLine(horn, 1)).toBe(
      'Reach 5 tiles, the way it faces · ground and air · throws raiders back every 4s',
    );
  });

  it('says how many more raiders a chain reaches, leaping on or splitting', () => {
    const coil = armed(
      'ambushCoil',
      {
        rangeMilli: 5000,
        cooldownMs: 1500,
        delivery: { kind: 'chain', jumps: 3, jumpRangeMilli: 2500, visual: 'coilLightning' },
      },
      [40],
    );
    expect(weaponLine({ ...coil, ambush: { wakeRangeMilli: 3000, riseMs: 500 } }, 1)).toBe(
      'Reach 5 tiles · ground and air · 40 damage every 1.5s, and leaps to 3 more · hidden until a raider comes within 3 tiles',
    );
    const prism = armed(
      'prismTower',
      {
        rangeMilli: 3500,
        cooldownMs: 1000,
        delivery: { kind: 'chain', jumps: 4, jumpRangeMilli: 2000, fork: true, visual: 'prism' },
      },
      [25],
    );
    expect(weaponLine(prism, 1)).toMatch(/25 damage every 1s, and splits to 4 more$/);
  });

  it('says when a defense that watches the whole raid wakes', () => {
    const orrery = armed(
      'starOrrery',
      { rangeMilli: 64_000, cooldownMs: 5000, splashRadiusMilli: 2500 },
      [70],
    );
    expect(weaponLine({ ...orrery, massWatch: { wakeCapacity: 40 } }, 1)).toBe(
      'Reach the whole island · ground only · 70 damage every 5s, to all within 2.5 tiles · wakes when raiders worth 40 army capacity stand on its island',
    );
    expect(reachNote(orrery)).toBe('It reaches anywhere on its island.');
  });

  it('has a line for every defense in the game, and none for the rest', () => {
    for (const def of GAME_DATA.structures) {
      // The Starheart's wave comes with Ascension IV, and has no line before.
      const from = def.weaponFromLevel ?? 1;
      for (let level = 1; level < from; level++) expect(weaponLine(def, level), def.id).toBeNull();
      const line = weaponLine(def, from);
      if (def.weapon === undefined) {
        expect(line, def.id).toBeNull();
        continue;
      }
      // Whatever the weapon, the line is whole: three parts, one more for one that
      // is not always on guard and one for what a shot costs, and no number gone wrong.
      const watches = def.massWatch !== undefined || def.ambush !== undefined;
      const paid = def.shotCost !== undefined;
      expect(line?.split(' · '), def.id).toHaveLength(3 + Number(watches) + Number(paid));
      expect(line, def.id).not.toMatch(/NaN|undefined|null/);
      expect(weaponLine(def, def.levels.length), def.id).not.toMatch(/NaN|undefined|null/);
      // Each mode of a defense with modes has a whole line of its own.
      for (const mode of def.modes ?? []) {
        expect(weaponLine(def, from, mode.id), `${def.id} ${mode.id}`).not.toMatch(
          /NaN|undefined|null/,
        );
      }
    }
  });
});

describe('the weapon of a defense with modes', () => {
  /** The Aether Repeater with numbers of the test's own. */
  function repeater(): StructureDef {
    const def = armed(
      'aetherRepeater',
      { hits: 'ground', rangeMilli: 11_000, cooldownMs: 400 },
      [16],
    );
    const near = def.modes?.[1];
    if (near?.weapon === undefined) throw new Error('The Aether Repeater has no second mode.');
    const weapon = { ...near.weapon, hits: 'both' as const, rangeMilli: 7000, cooldownMs: 400 };
    return {
      ...def,
      modes: [def.modes?.[0] ?? near, { ...near, weapon }],
      shotCost: { aether: 2 },
    };
  }

  it('reads the weapon of the mode it is in, and says what a shot costs', () => {
    const def = repeater();
    const far = 'Reach 11 tiles · ground only · 16 damage every 0.4s · 2 Aether a shot';
    expect(weaponLine(def, 1)).toBe(far);
    expect(weaponLine(def, 1, 'longReach')).toBe(far);
    expect(weaponLine(def, 1, 'skyAndGround')).toBe(
      'Reach 7 tiles · ground and air · 16 damage every 0.4s · 2 Aether a shot',
    );
    // A mode it does not have is its first.
    expect(weaponLine(def, 1, 'nothing')).toBe(far);
  });
});

describe('what a trap does, in words', () => {
  /** A trap of the game with an effect of the test's own, which the balance cannot move. */
  function rigged(id: string, effect: TrapEffect, damage = 0): StructureDef {
    const def = structure(id);
    const first = def.levels[0];
    if (def.trap === undefined || first === undefined) throw new Error(`The ${id} is no trap.`);
    return {
      ...def,
      trap: { ...def.trap, triggerRadiusMilli: 1000, radiusMilli: 1500, effect },
      levels: [{ ...first, damage }],
    };
  }

  it('says what sets it off, whom it reaches and what it does to them', () => {
    expect(trapLine(rigged('snapmine', { kind: 'blast', knockback: 100_000 }, 60), 1)).toBe(
      'Hidden until a raider comes within 1 tile · ground only · 60 damage to all within 1.5 tiles, and throws them back',
    );
    expect(trapLine(rigged('skyburstMine', { kind: 'blast' }, 150), 1)).toBe(
      'Hidden until a raider comes within 1 tile · air only · 150 damage to all within 1.5 tiles',
    );
    expect(trapLine(rigged('launchPlate', { kind: 'launch', push: 500_000 }), 1)).toBe(
      'Hidden until a raider comes within 1 tile · ground only · flings all within 1.5 tiles the way it faces',
    );
    const vortex = { kind: 'vortex', holdMs: 3000, pullMilliPerSec: 2000 } as const;
    expect(trapLine(rigged('whirlwindSnare', vortex), 1)).toBe(
      'Hidden until a raider comes within 1 tile · ground only · holds all within 1.5 tiles for 3s and draws them together',
    );
  });

  it('says how many phantoms a cage lets out, and for how long', () => {
    const phantoms = (count: number): TrapEffect => ({
      kind: 'phantoms',
      unitType: 'phasewalker',
      count,
      lifeMs: 12_000,
    });
    expect(trapLine(rigged('phantomCage', phantoms(3)), 1)).toBe(
      'Hidden until a raider comes within 1 tile · ground only · lets out 3 phantoms that fight raiders for 12s, then fade',
    );
    expect(trapLine(rigged('phantomCage', phantoms(1)), 1)).toContain(
      'lets out 1 phantom that fights raiders for 12s, then fades',
    );
  });

  it('has a line for every trap in the game, and none for the rest', () => {
    for (const def of GAME_DATA.structures) {
      const line = trapLine(def, 1);
      if (def.trap === undefined) {
        expect(line, def.id).toBeNull();
        continue;
      }
      expect(line?.split(' · '), def.id).toHaveLength(3);
      expect(line, def.id).not.toMatch(/NaN|undefined|null/);
    }
  });

  it('is what a card says for a defense or a trap, and nothing for the rest', () => {
    expect(strikeLine(structure('boltTurret'), 1)).toBe(weaponLine(structure('boltTurret'), 1));
    expect(strikeLine(structure('snapmine'), 1)).toBe(trapLine(structure('snapmine'), 1));
    expect(strikeLine(structure('wall'), 1)).toBeNull();
  });
});

describe('what the line on the ground means', () => {
  it('is a sentence for a weapon that turns to its target', () => {
    expect(reachNote(structure('boltTurret'))).toBe('The line around it is how far it reaches.');
    expect(reachNote(structure('cometcaster'))).toBe(
      'The outer line is how far it reaches, and it cannot hit inside the inner line.',
    );
  });

  it('is nothing for a weapon that never turns, and for a piece with no weapon', () => {
    const horn = structure('galeHorn');
    expect(horn.weapon === undefined ? false : neverTurns(horn.weapon)).toBe(true);
    expect(reachNote(horn)).toBeNull();
    expect(reachNote(structure('starheart'))).toBeNull();
  });
});
