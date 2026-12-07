import { describe, expect, it } from 'vitest';
import { GAME_DATA } from './index.ts';
import { grown, researched, tenthMore } from './levels.ts';

describe('levels 2 to 5', () => {
  it('adds a tenth of the first level for every level, in whole numbers', () => {
    expect([1, 2, 3, 4, 5].map((level) => tenthMore(750, level))).toEqual([
      750, 825, 900, 975, 1050,
    ]);
    expect([1, 2, 3, 4, 5].map((level) => tenthMore(15, level))).toEqual([15, 17, 18, 20, 21]);
    // A trap has one hit point at every level, and a horn never does harm.
    expect(tenthMore(1, 5)).toBe(1);
    expect(tenthMore(0, 5)).toBe(0);
  });

  it('grows a structure: level 2 at the first price, then half as much again each time', () => {
    const levels = grown({ hp: 580, cost: { skystone: 120 }, buildMs: 10_000, damage: 18 }, [
      {},
      { producedPerMinute: 7 },
    ]);
    expect(levels.map((level) => level.hp)).toEqual([580, 638, 696, 754, 812]);
    expect(levels.map((level) => level.damage)).toEqual([18, 20, 22, 23, 25]);
    expect(levels.map((level) => level.cost.skystone)).toEqual([120, 120, 180, 240, 300]);
    expect(levels.map((level) => level.buildMs)).toEqual([10_000, 15_000, 20_000, 25_000, 30_000]);
    // What else a level changes is taken as it is given, for that level only.
    expect(levels.map((level) => level.producedPerMinute)).toEqual([
      undefined,
      undefined,
      7,
      undefined,
      undefined,
    ]);
  });

  it('researches a unit: the same price to train, and fifteen points of army room a step', () => {
    const levels = researched({ hp: 80, damage: 15, cost: { aether: 40 } }, 5);
    expect(levels.map((level) => level.cost)).toEqual(Array(5).fill({ aether: 40 }));
    expect(levels.map((level) => level.researchCost)).toEqual([
      undefined,
      { aether: 120 },
      { aether: 240 },
      { aether: 360 },
      { aether: 480 },
    ]);
    expect(levels.map((level) => level.researchMs)).toEqual([
      undefined,
      30_000,
      45_000,
      60_000,
      75_000,
    ]);
    // A healer mends more with every level, and a siege unit costs one of itself a step.
    expect(
      researched({ hp: 480, damage: 0, heal: 60, cost: { aether: 250 } }, 10)[4],
    ).toMatchObject({
      heal: 84,
      damage: 0,
    });
    expect(
      researched({ hp: 1, damage: 1, cost: { skystone: 300, aether: 300 } }, 0)[2],
    ).toMatchObject({ researchCost: { skystone: 600, aether: 600 } });
  });

  it('gives every unit, Paragon, and upgradeable structure five levels', () => {
    const singleLevelTraps = new Set(['launchPlate', 'whirlwindSnare', 'phantomCage']);
    for (const unit of GAME_DATA.units) expect(unit.levels, unit.id).toHaveLength(5);
    for (const paragon of GAME_DATA.paragons) expect(paragon.levels, paragon.id).toHaveLength(5);
    for (const def of GAME_DATA.structures) {
      expect(def.levels, def.id).toHaveLength(singleLevelTraps.has(def.id) ? 1 : 5);
    }
  });
});
