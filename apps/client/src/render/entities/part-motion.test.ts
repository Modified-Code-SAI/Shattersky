import { describe, expect, it } from 'vitest';
import {
  CLIMB_SECONDS,
  DROP_SECONDS,
  SPIN_SPEED,
  WAKE_SECONDS,
  dropDepth,
  fireParts,
  windParts,
  restingParts,
  riseDepth,
  spinAngle,
  stepParts,
} from './part-motion.ts';

/** Runs the parts on for a while, a sixtieth of a second at a time. */
function run(state: ReturnType<typeof restingParts>, hidden: boolean, seconds: number): void {
  for (let passed = 0; passed < seconds - 1e-9; passed += 1 / 60) stepParts(state, hidden, 1 / 60);
}

describe('a part that rises when a hidden building wakes', () => {
  it('stays down for as long as the building is hidden', () => {
    const state = restingParts();
    run(state, true, 3);
    expect(riseDepth(1.4, state.woken)).toBeCloseTo(1.4, 6);
  });

  it('comes all the way up in about half a second, and no further', () => {
    const state = restingParts();
    run(state, false, WAKE_SECONDS / 2);
    const halfway = riseDepth(1.4, state.woken);
    expect(halfway).toBeGreaterThan(0.2);
    expect(halfway).toBeLessThan(1.2);
    run(state, false, WAKE_SECONDS / 2 + 0.05);
    expect(riseDepth(1.4, state.woken)).toBeCloseTo(0, 6);
    run(state, false, 5);
    expect(riseDepth(1.4, state.woken)).toBeCloseTo(0, 6);
  });

  it('goes back down when the building is hidden again', () => {
    const state = restingParts();
    run(state, false, 1);
    run(state, true, WAKE_SECONDS + 0.05);
    expect(riseDepth(1.4, state.woken)).toBeCloseTo(1.4, 6);
  });

  it('only ever moves one way while it rises', () => {
    const state = restingParts();
    let last = riseDepth(2, state.woken);
    for (let frame = 0; frame < 40; frame++) {
      stepParts(state, false, 1 / 60);
      const now = riseDepth(2, state.woken);
      expect(now).toBeLessThanOrEqual(last + 1e-9);
      last = now;
    }
  });
});

describe('a part that drops when its building fires', () => {
  it('rests in its place until then', () => {
    const state = restingParts();
    run(state, false, 2);
    expect(dropDepth(0.6, state.dropped)).toBe(0);
  });

  it('falls its whole travel fast, and climbs back slowly', () => {
    const state = restingParts();
    fireParts(state);
    run(state, false, DROP_SECONDS + 0.02);
    expect(dropDepth(0.6, state.dropped)).toBeGreaterThan(0.55);
    run(state, false, CLIMB_SECONDS / 2);
    const climbing = dropDepth(0.6, state.dropped);
    expect(climbing).toBeGreaterThan(0.05);
    expect(climbing).toBeLessThan(0.55);
    run(state, false, CLIMB_SECONDS / 2 + 0.1);
    expect(dropDepth(0.6, state.dropped)).toBe(0);
  });

  it('falls again from wherever it is when the building fires again', () => {
    const state = restingParts();
    fireParts(state);
    run(state, false, DROP_SECONDS + CLIMB_SECONDS / 2);
    const before = state.dropped;
    fireParts(state);
    run(state, false, DROP_SECONDS);
    expect(state.dropped).toBeGreaterThan(before);
    expect(state.dropped).toBeLessThanOrEqual(1);
  });

  it('survives a long frame', () => {
    const state = restingParts();
    fireParts(state);
    stepParts(state, false, 5);
    expect(state.dropped).toBe(1);
    stepParts(state, false, 5);
    expect(state.dropped).toBe(0);
    expect(state.woken).toBe(1);
  });
});

describe('a part that drops ahead of an attack', () => {
  it('reaches the bottom as the attack lands, however long the wind-up', () => {
    for (const windup of [0.1, 0.4, 0.5]) {
      const state = restingParts();
      windParts(state, windup);
      run(state, false, windup / 2);
      expect(state.dropped).toBeGreaterThan(0.4);
      expect(state.dropped).toBeLessThan(0.6);
      expect(state.falling).toBe(true);
      run(state, false, windup / 2 + 0.02);
      expect(state.falling).toBe(false);
      expect(dropDepth(1.6, state.dropped)).toBeGreaterThan(1.5);
    }
  });

  it('still lands on time when it had not climbed all the way back', () => {
    const state = restingParts();
    windParts(state, 0.4);
    run(state, false, 0.4 + CLIMB_SECONDS / 2);
    expect(state.dropped).toBeGreaterThan(0.3);
    windParts(state, 0.4);
    run(state, false, 0.38);
    expect(state.falling).toBe(true);
    run(state, false, 0.04);
    expect(state.falling).toBe(false);
  });

  it('keeps its own time when the building also fires on the way down', () => {
    const state = restingParts();
    windParts(state, 0.4);
    fireParts(state);
    run(state, false, DROP_SECONDS + 0.02);
    expect(state.falling).toBe(true);
  });

  it('falls fast again for a plain shot afterwards', () => {
    const state = restingParts();
    windParts(state, 0.4);
    run(state, false, 0.45 + CLIMB_SECONDS + 0.1);
    fireParts(state);
    run(state, false, DROP_SECONDS + 0.02);
    expect(state.falling).toBe(false);
  });
});

describe('a part that spins', () => {
  it('turns at the usual speed unless the model list gives another', () => {
    expect(spinAngle(2, undefined)).toBeCloseTo(2 * SPIN_SPEED, 9);
    expect(spinAngle(2, 0.5)).toBeCloseTo(1, 9);
  });

  it('turns the other way for a speed below nothing', () => {
    expect(spinAngle(3, -0.4)).toBeCloseTo(-1.2, 9);
  });
});
