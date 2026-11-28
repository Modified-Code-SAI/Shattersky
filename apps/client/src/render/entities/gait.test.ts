import { describe, expect, it } from 'vitest';
import { gaitFor, leapRate, paceOf } from './gait.ts';
import type { Clip } from './rig.ts';

function clip(name: string, seconds: number, more: Partial<Clip> = {}): Clip {
  return { name, start: 0, frames: 2, seconds, loop: true, hit: 0, ...more };
}

// The Tuskram's two gaits, as the model list gives them.
const WALK = clip('walk', 0.667, { stride: 0.68 });
const CHARGE = clip('charge', 0.5, { stride: 1.68 });

describe('the pace of a movement', () => {
  it('is its stride over its length, when the model list gives a stride', () => {
    expect(paceOf(CHARGE, 0.9)).toBeCloseTo(3.36, 2);
  });

  it('is guessed from the troop’s height when it does not', () => {
    expect(paceOf(clip('walk', 1), 1.2)).toBeCloseTo(2.0, 1);
    expect(paceOf(clip('walk', 1, { stride: 0 }), 1.2)).toBeCloseTo(2.0, 1);
  });
});

describe('choosing a gait', () => {
  it('gallops a Tuskram at full tilt, with its feet keeping the ground', () => {
    const gait = gaitFor([WALK, CHARGE], 0.9, 3.4);
    expect(gait?.clip).toBe(CHARGE);
    expect(gait?.rate).toBeCloseTo(1.01, 2);
  });

  it('walks it when something has slowed it to a walk', () => {
    const gait = gaitFor([WALK, CHARGE], 0.9, 1.1);
    expect(gait?.clip).toBe(WALK);
    expect(gait?.rate).toBeCloseTo(1.08, 2);
  });

  it('never plays a movement absurdly fast or slow', () => {
    // A Kindling's walk covers 0.66 tiles a second, and it moves at 3.
    const kindling = clip('walk', 0.5, { stride: 0.33 });
    expect(gaitFor([kindling], 0.52, 3)?.rate).toBe(2.2);
    expect(gaitFor([kindling], 0.52, 0.05)?.rate).toBe(0.6);
    expect(gaitFor([kindling], 0.52, 0)?.rate).toBe(0.6);
  });

  it('has nothing to choose from when a troop has no such movement', () => {
    expect(gaitFor([], 1, 2)).toBeNull();
  });
});

describe('a leap', () => {
  // The Vaulter's: 1,208 ms long, with its feet down at 955 ms.
  const leap = clip('leap', 1.208, { loop: false, hit: 0.955 });

  it('lands in the clip when the simulation lands it', () => {
    // Nineteen steps in the air.
    const rate = leapRate(leap, 19 / 20);
    expect(rate * (19 / 20)).toBeCloseTo(0.955, 5);
    // A shorter hop is played faster, to land in time all the same.
    expect(leapRate(leap, 0.6) * 0.6).toBeCloseTo(0.955, 5);
  });

  it('is spread over the whole flight when the clip names no landing', () => {
    expect(leapRate(clip('leap', 1.2, { loop: false }), 0.6)).toBeCloseTo(2, 5);
  });
});
