import { describe, expect, it } from 'vitest';
import { feltFrom, Shake, type Turn } from './shake.ts';

const turn = (): Turn => ({ pitch: 0, yaw: 0, roll: 0, fov: 0 });
/** How far the camera is turned in all, in radians. */
const size = (t: Turn): number => Math.hypot(t.pitch, t.yaw, t.roll);

/** The widest the camera is turned over the next `seconds`, a sixtieth of a second at a time. */
function widest(shake: Shake, seconds: number): number {
  const out = turn();
  let most = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    if (shake.update(1 / 60, out)) most = Math.max(most, size(out));
  }
  return most;
}

describe('the camera’s shudder', () => {
  it('leaves the camera alone until something heavy happens', () => {
    const shake = new Shake();
    const out = turn();
    expect(shake.update(1 / 60, out)).toBe(false);
    expect(out).toEqual(turn());
  });

  it('turns the camera after a jolt, and never by as much as a degree', () => {
    const shake = new Shake();
    shake.jolt(1);
    const most = widest(shake, 0.3);
    expect(most).toBeGreaterThan(0.003);
    expect(most).toBeLessThan(Math.PI / 180);
  });

  it('adds a subtle field-of-view impact kick on heavy jolts that obeys strength', () => {
    const heavy = new Shake();
    heavy.jolt(1);
    const out = turn();
    expect(heavy.update(1 / 60, out)).toBe(true);
    expect(out.fov).toBeGreaterThan(0.2);
    expect(out.fov).toBeLessThanOrEqual(0.5);

    const still = new Shake();
    still.strength = 0;
    still.jolt(1);
    const stillOut = turn();
    expect(still.update(1 / 60, stillOut)).toBe(false);
    expect(stillOut.fov).toBe(0);
  });

  it('is over within a second of the heaviest jolt', () => {
    const shake = new Shake();
    shake.jolt(1);
    widest(shake, 1);
    expect(shake.level).toBe(0);
    expect(shake.update(1 / 60, turn())).toBe(false);
  });

  it('barely moves for a small jolt: a wall is a thud, not a quake', () => {
    const heavy = new Shake();
    heavy.jolt(0.9);
    const light = new Shake();
    light.jolt(0.2);
    expect(widest(light, 0.3)).toBeLessThan(widest(heavy, 0.3) * 0.1);
  });

  it('adds jolts with diminishing returns, to a full shake at most', () => {
    const shake = new Shake();
    shake.jolt(0.4);
    shake.jolt(0.4);
    expect(shake.level).toBeGreaterThan(0.4);
    expect(shake.level).toBeLessThan(0.8);
    shake.jolt(0.9);
    shake.jolt(0.9);
    expect(shake.level).toBeLessThanOrEqual(1);
    expect(shake.level).toBeGreaterThan(0.8);
    const beforeBad = shake.level;
    shake.jolt(-3);
    shake.jolt(Number.NaN);
    expect(shake.level).toBe(beforeBad);
  });

  it('shows nothing to a player who turned it off, and still runs down', () => {
    const shake = new Shake();
    shake.strength = 0;
    shake.jolt(1);
    expect(widest(shake, 0.2)).toBe(0);
    expect(shake.level).toBeLessThan(1);
  });

  it('shakes the same way every time, so a replay looks the same', () => {
    const run = (): Turn[] => {
      const shake = new Shake();
      shake.jolt(0.8);
      const seen: Turn[] = [];
      for (let i = 0; i < 20; i++) {
        const out = turn();
        shake.update(1 / 60, out);
        seen.push(out);
      }
      return seen;
    };
    expect(run()).toEqual(run());
  });

  it('does not run on while time stands still', () => {
    const shake = new Shake();
    shake.jolt(0.5);
    shake.update(0, turn());
    shake.update(0, turn());
    expect(shake.level).toBeCloseTo(0.5, 5);
  });
});

describe('how much of a jolt reaches the camera', () => {
  it('is all of it up close and fades with distance', () => {
    expect(feltFrom(0)).toBe(1);
    // From anywhere a player watches a raid, nearly all of it.
    expect(feltFrom(50)).toBeGreaterThan(0.8);
    expect(feltFrom(120)).toBeCloseTo(0.5, 5);
    expect(feltFrom(600)).toBeLessThan(0.05);
    expect(feltFrom(-5)).toBe(1);
  });
});
