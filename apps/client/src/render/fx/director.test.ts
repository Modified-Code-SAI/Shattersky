import { fixedFromFloat, type SimEvent } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import type { Debris } from './debris.ts';
import { EffectDirector, type EffectLookup } from './director.ts';
import type { Particles, Spawn } from './particles.ts';

/** A director whose particles are only written down, so a test can read where they were put. */
function director() {
  const lights: Spawn[] = [];
  const dust: Spawn[] = [];
  const particles = {
    count: 0,
    random: () => 0.5,
    light: (spawn: Spawn) => lights.push(spawn),
    dust: (spawn: Spawn) => dust.push(spawn),
  } as unknown as Particles;
  const lookup: EffectLookup = {
    structure: () => null,
    unit: () => null,
    walksHome: () => false,
  };
  return { effects: new EffectDirector(particles, {} as Debris, lookup, 1), lights, dust };
}

function crossing(way: 'leap' | 'blink', island = 1): SimEvent {
  return {
    tick: 100,
    type: 'unitCrossedWall',
    unit: 7,
    unitType: way === 'leap' ? 'vaulter' : 'phasewalker',
    island,
    way,
    from: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
    to: { x: fixedFromFloat(13), y: fixedFromFloat(20) },
    landTick: way === 'leap' ? 119 : 100,
  };
}

const near = (spawn: Spawn, x: number): boolean => Math.abs(spawn.x - x) < 0.6;

describe('a troop going past a wall', () => {
  it('raises dust where a leap sets off, and where it lands only when it lands', () => {
    const { effects, dust } = director();
    effects.onEvent(crossing('leap'));
    expect(dust.length).toBeGreaterThan(0);
    expect(dust.every((puff) => near(puff, 10))).toBe(true);

    // Nineteen steps in the air are 0.95 seconds.
    const before = dust.length;
    effects.update(0.9);
    expect(dust.length).toBe(before);
    effects.update(0.1);
    const landing = dust.slice(before);
    expect(landing.length).toBeGreaterThan(0);
    expect(landing.every((puff) => near(puff, 13))).toBe(true);

    // And only once.
    effects.update(5);
    expect(dust.length).toBe(before + landing.length);
  });

  it('lights both ends of a blink at once', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(crossing('blink'));
    expect(lights.some((light) => near(light, 10))).toBe(true);
    expect(lights.some((light) => near(light, 13))).toBe(true);
    expect(dust).toEqual([]);
  });

  it('shows nothing for a crossing on another island', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(crossing('leap', 2));
    effects.onEvent(crossing('blink', 2));
    effects.update(2);
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('a squad climbing out of a fallen Siege Tortoise', () => {
  const released = (island: number): SimEvent => ({
    tick: 200,
    type: 'squadReleased',
    carrier: 9,
    carrierType: 'siegeTortoise',
    squad: 12,
    unitType: 'kindling',
    owner: 2,
    island,
    at: { x: fixedFromFloat(15), y: fixedFromFloat(18) },
    units: [13, 14, 15],
  });

  it('raises dust and a ring of light where the Tortoise fell', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(released(1));
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => near(light, 15))).toBe(true);
    expect(dust.length).toBeGreaterThan(0);
    expect(dust.every((puff) => near(puff, 15))).toBe(true);
  });

  it('shows nothing for one on another island', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(released(2));
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});
