import { GAME_DATA, indexGameData } from '@shattersky/data';
import { seedRng } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { checkLayout, countByType } from './layout.ts';
import { PATTERN_IDS, buildStronghold } from './patterns.ts';
import { createPlot } from './plot.ts';
import { layTraps, throwDistances, throwOf } from './traps.ts';

const index = indexGameData(GAME_DATA);
const TIERS = [1, 2, 3, 4, 5];
const MIDDLE = GAME_DATA.rules.island.sizeTiles / 2;
const RIM = GAME_DATA.rules.island.rimRadiusMilli / 1000;

/** The way each facing points on the grid: east, north, west, south. */
const STEPS = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];

function isTrap(type: string): boolean {
  return index.structure(type)?.category === 'trap';
}

describe('laying traps', () => {
  it('lays every trap the tier allows, in every pattern', () => {
    for (const pattern of PATTERN_IDS) {
      for (const tier of TIERS) {
        for (let seed = 1; seed <= 6; seed++) {
          const layout = buildStronghold({ pattern, tier, seed });
          const counts = countByType(layout);
          for (const def of GAME_DATA.structures) {
            if (def.category !== 'trap') continue;
            const wanted = def.unlockTier > tier ? 0 : (def.maxCount[tier - 1] ?? 0);
            expect(counts[def.id] ?? 0, `${def.id}, ${pattern}, tier ${tier}, seed ${seed}`).toBe(
              wanted,
            );
          }
          expect(checkLayout(layout, tier), `${pattern}, tier ${tier}, seed ${seed}`).toEqual([]);
        }
      }
    }
  });

  it('moves no building: without traps the stronghold is otherwise the same', () => {
    for (const pattern of PATTERN_IDS) {
      const armed = buildStronghold({ pattern, tier: 2, seed: 7 });
      const bare = buildStronghold({ pattern, tier: 2, seed: 7, traps: false });
      expect(bare.some((entry) => isTrap(entry.type))).toBe(false);
      expect(armed.filter((entry) => !isTrap(entry.type))).toEqual(bare);
      expect(armed.length).toBeGreaterThan(bare.length);
    }
  });

  it('hides a Snapmine right beside a building, on ground raiders can walk to', () => {
    const plot = createPlot(GAME_DATA, 1);
    plot.place('starheart', 20, 20);
    plot.wallRing(plot.boxOf(plot.entries[0]!), 0, 1);
    plot.place('boltTurret', 30, 21);
    plot.place('quarry', 10, 21);
    layTraps(plot, seedRng(1));
    const mines = plot.entries.filter((entry) => entry.type === 'snapmine');
    expect(mines).toHaveLength(2);
    // One by each of the two buildings outside the wall, on its far side from
    // the middle. None by the Starheart: its sides are walled off.
    const tiles = mines.map((mine) => mine.tile.tx).sort((a, b) => a - b);
    expect(tiles).toEqual([9, 32]);
    for (const mine of mines) expect(mine.tile.ty).toBeGreaterThanOrEqual(21);
  });

  it('hides a trap against flyers beside a defense, behind a wall or not', () => {
    for (const pattern of PATTERN_IDS) {
      for (const tier of [3, 4, 5] as const) {
        const plot = createPlot(GAME_DATA, tier);
        const layout = buildStronghold({ pattern, tier, seed: 3 });
        const defenses = layout.filter(
          (entry) => index.structure(entry.type)?.category === 'defense',
        );
        const mines = layout.filter((entry) => entry.type === 'skyburstMine');
        expect(mines.length, `${pattern}, tier ${tier}`).toBeGreaterThan(0);
        for (const mine of mines) {
          const beside = defenses.some((defense) => {
            const box = plot.boxOf(defense);
            return (
              mine.tile.tx >= box.x0 - 1 &&
              mine.tile.tx <= box.x1 + 1 &&
              mine.tile.ty >= box.y0 - 1 &&
              mine.tile.ty <= box.y1 + 1
            );
          });
          expect(beside, `${pattern}, tier ${tier}, mine at ${mine.tile.tx},${mine.tile.ty}`).toBe(
            true,
          );
        }
      }
    }
  });

  it('keeps traps apart', () => {
    for (const pattern of PATTERN_IDS) {
      const traps = buildStronghold({ pattern, tier: 5, seed: 2 }).filter((entry) =>
        isTrap(entry.type),
      );
      traps.forEach((a, i) => {
        for (const b of traps.slice(i + 1)) {
          const apart = Math.max(Math.abs(a.tile.tx - b.tile.tx), Math.abs(a.tile.ty - b.tile.ty));
          expect(apart, pattern).toBeGreaterThanOrEqual(3);
        }
      });
    }
  });

  it('works out how far a Launch Plate throws each kind of troop', () => {
    const kindling = index.unit('kindling')!;
    const light = { ...kindling, mass: 40, traits: [] };
    // Mass 40 leaves at 12.5 tiles a second and is in the air for 0.625 seconds.
    expect(throwOf(GAME_DATA, 500_000, light)).toBeCloseTo(7.8125);
    // Too weak a push moves nobody, and neither does any push on a flyer or
    // on a unit that cannot be launched.
    expect(throwOf(GAME_DATA, 10_000, light)).toBe(0);
    expect(throwOf(GAME_DATA, 500_000, { ...light, layer: 'air' })).toBe(0);
    expect(throwOf(GAME_DATA, 500_000, { ...light, traits: [{ kind: 'immuneToLaunch' }] })).toBe(0);
    // Every troop it can move, the farthest first.
    const reaches = throwDistances(GAME_DATA, 500_000);
    expect(reaches.length).toBeGreaterThan(0);
    expect(reaches).toEqual([...reaches].sort((a, b) => b - a));
    expect(reaches).toContain(throwOf(GAME_DATA, 500_000, kindling));
    expect(throwDistances(GAME_DATA, 10_000)).toEqual([]);
  });

  it('faces every Launch Plate so that its throw carries Kindlings over the rim', () => {
    const plate = index.structure('launchPlate')!;
    const effect = plate.trap!.effect;
    const reach =
      effect.kind === 'launch' ? throwOf(GAME_DATA, effect.push, index.unit('kindling')!) : 0;
    expect(reach).toBeGreaterThan(0);
    let plates = 0;
    for (const pattern of PATTERN_IDS) {
      for (let seed = 1; seed <= 6; seed++) {
        // Built, then turned and mirrored by the seed: the facing must have turned with it.
        for (const entry of buildStronghold({ pattern, tier: 2, seed })) {
          if (entry.type !== 'launchPlate') continue;
          plates += 1;
          const step = STEPS[entry.facing]!;
          const x = entry.tile.tx + 0.5 + step.dx * reach - MIDDLE;
          const y = entry.tile.ty + 0.5 + step.dy * reach - MIDDLE;
          expect(Math.sqrt(x * x + y * y), `${pattern}, seed ${seed}`).toBeGreaterThan(RIM);
        }
      }
    }
    expect(plates).toBe(PATTERN_IDS.length * 6 * (plate.maxCount[1] ?? 0));
  });
});
