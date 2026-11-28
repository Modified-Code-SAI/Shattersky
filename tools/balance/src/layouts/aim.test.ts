import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { aimFixedWeapons, worthOfFacing } from './aim.ts';
import { PATTERN_IDS, buildStronghold } from './patterns.ts';
import { createPlot } from './plot.ts';

const index = indexGameData(GAME_DATA);
const HORN = index.structure('galeHorn')!;
const EAST = 0;
const NORTH = 1;
const WEST = 2;
const SOUTH = 3;
/** The horn's cone, in tiles: from its middle, and across its far end. */
const LENGTH = HORN.footprint.w / 2 + HORN.weapon!.rangeMilli / 1000;
const WIDTH = HORN.weapon!.delivery.kind === 'cone' ? HORN.weapon!.delivery.widthMilli / 1000 : 0;

describe('aiming a weapon that does not turn', () => {
  it('ships a Gale Horn whose wind goes the way it faces', () => {
    expect(HORN.weapon!.delivery).toMatchObject({ kind: 'cone', fixed: true });
    expect(HORN.footprint.w).toBe(HORN.footprint.h);
  });

  it('turns a horn outward, over the defense in front of it', () => {
    const plot = createPlot(GAME_DATA, 3);
    plot.place('starheart', 20, 20);
    // East of the middle, with a turret further east and a quarry to the north.
    plot.place('galeHorn', 27, 21);
    plot.place('boltTurret', 30, 21);
    plot.place('quarry', 27, 25);
    aimFixedWeapons(plot);
    const horn = plot.entries.find((entry) => entry.type === 'galeHorn')!;
    expect(horn.facing).toBe(EAST);
    // The turret is worth more than the quarry, and the Starheart behind it is worth nothing.
    expect(worthOfFacing(plot, horn, EAST, LENGTH, WIDTH)).toBeGreaterThan(
      worthOfFacing(plot, horn, NORTH, LENGTH, WIDTH),
    );
    expect(worthOfFacing(plot, horn, WEST, LENGTH, WIDTH)).toBeLessThan(0);
  });

  it('never blows toward the middle of the island, whatever stands there', () => {
    const plot = createPlot(GAME_DATA, 3);
    plot.place('starheart', 20, 20);
    // South of the middle. Every other building is north of it, toward the middle.
    plot.place('galeHorn', 21, 10);
    plot.place('boltTurret', 21, 13);
    plot.place('watchspire', 21, 16);
    aimFixedWeapons(plot);
    expect(plot.entries.find((entry) => entry.type === 'galeHorn')!.facing).toBe(SOUTH);
  });

  it('leaves everything else facing the way it was built', () => {
    const plot = createPlot(GAME_DATA, 3);
    plot.place('starheart', 20, 20);
    plot.place('boltTurret', 27, 21, 0, NORTH);
    plot.place('galeHorn', 30, 21);
    const before = plot.entries.filter((entry) => entry.type !== 'galeHorn');
    aimFixedWeapons(plot);
    expect(plot.entries.filter((entry) => entry.type !== 'galeHorn')).toEqual(before);
  });

  it('aims the horns of every stronghold away from its middle', () => {
    const middle = GAME_DATA.rules.island.sizeTiles / 2;
    const steps = [
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: -1 },
    ];
    let horns = 0;
    const ways = new Set<number>();
    for (const pattern of PATTERN_IDS) {
      for (const tier of [3, 4, 5]) {
        for (let seed = 1; seed <= 4; seed++) {
          for (const entry of buildStronghold({ pattern, tier, seed })) {
            if (entry.type !== 'galeHorn') continue;
            horns += 1;
            ways.add(entry.facing);
            const step = steps[entry.facing]!;
            const x = entry.tile.tx + HORN.footprint.w / 2 - middle;
            const y = entry.tile.ty + HORN.footprint.h / 2 - middle;
            expect(
              step.dx * x + step.dy * y,
              `${pattern}, tier ${tier}, seed ${seed}`,
            ).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
    expect(horns).toBeGreaterThan(50);
    // Not all one way, as they were before anyone aimed them.
    expect(ways.size).toBe(4);
  });
});
