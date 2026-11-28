import { describe, expect, it } from 'vitest';
import { GAME_DATA } from './content/index.ts';
import type { GameData, UnitDef } from './format.ts';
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
    expect(index.tier(5)?.armyCapacity).toBe(90);
  });

  it('matches the match lengths in the design: 20 and 12 minutes', () => {
    const { standard, quick } = GAME_DATA.rules.match;
    expect(standard.foundingMs + standard.openWarMs + standard.starfallMs).toBe(20 * 60_000);
    expect(quick.foundingMs + quick.openWarMs + quick.starfallMs).toBe(12 * 60_000);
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
