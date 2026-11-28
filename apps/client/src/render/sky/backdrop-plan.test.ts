import { describe, expect, it } from 'vitest';
import { CLEAR_OF_RIM, NEIGHBOURS, planBackdrop, type Home } from './backdrop-plan.ts';

const HOME: Home = { centreX: 22, centreZ: 22, rimRadius: 22, seed: 8928 };
/** A good many islands, to try the layout on more than one. */
const SEEDS = Array.from({ length: 40 }, (_, i) => 1009 + i * 7919);

describe('the far view', () => {
  it('is the same for the same island, and differs from island to island', () => {
    expect(planBackdrop(HOME)).toEqual(planBackdrop(HOME));
    expect(planBackdrop({ ...HOME, seed: 99 })).not.toEqual(planBackdrop(HOME));
  });

  it('gives every island three neighbours and a scatter of islets', () => {
    for (const seed of SEEDS) {
      const all = planBackdrop({ ...HOME, seed });
      expect(all.filter((each) => each.kind === 'island')).toHaveLength(NEIGHBOURS);
      expect(all.filter((each) => each.kind === 'islet').length).toBeGreaterThanOrEqual(12);
    }
  });

  it('keeps everything well clear of the island you play on', () => {
    for (const seed of SEEDS) {
      for (const each of planBackdrop({ ...HOME, seed })) {
        const edge = Math.hypot(each.x - HOME.centreX, each.z - HOME.centreZ) - each.radius;
        expect(edge).toBeGreaterThanOrEqual(HOME.rimRadius + CLEAR_OF_RIM - 1e-6);
      }
    }
  });

  it('keeps every islet below your ground, so that none hides it', () => {
    for (const seed of SEEDS) {
      for (const each of planBackdrop({ ...HOME, seed })) {
        if (each.kind === 'islet') expect(each.y + each.bob).toBeLessThan(-2);
      }
    }
  });

  it('lets nothing touch anything else', () => {
    for (const seed of SEEDS) {
      const all = planBackdrop({ ...HOME, seed });
      for (const [i, a] of all.entries()) {
        for (const b of all.slice(i + 1)) {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.radius + b.radius);
        }
      }
    }
  });

  it('spreads the neighbours round the compass', () => {
    for (const seed of SEEDS) {
      const bearings = planBackdrop({ ...HOME, seed })
        .filter((each) => each.kind === 'island')
        .map((each) => Math.atan2(each.z - HOME.centreZ, each.x - HOME.centreX))
        .sort((a, b) => a - b);
      for (const [i, bearing] of bearings.entries()) {
        const next = bearings[(i + 1) % bearings.length] ?? 0;
        const gap = (next - bearing + Math.PI * 2) % (Math.PI * 2);
        // A third of a turn each, give or take.
        expect(gap).toBeGreaterThan(1.3);
        expect(gap).toBeLessThan(2.9);
      }
    }
  });

  it('gives each thing a shape of its own', () => {
    const seeds = planBackdrop(HOME).map((each) => each.seed);
    expect(new Set(seeds).size).toBe(seeds.length);
    expect(seeds.every((seed) => Number.isInteger(seed) && seed > 0)).toBe(true);
  });
});
