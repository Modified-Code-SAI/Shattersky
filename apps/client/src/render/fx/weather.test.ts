import { describe, expect, it } from 'vitest';
import type { Particles } from './particles.ts';
import { WeatherSystem } from './weather.ts';

function fakeParticles(initialCount = 0, capacity = 1408) {
  const lights: { colour?: number; bright?: number }[] = [];
  const dusts: { colour?: number; alpha?: number }[] = [];
  let state = 1337;
  const particles = {
    count: initialCount,
    capacity,
    random: () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    },
    light: (spec: { colour?: number; bright?: number }) => {
      lights.push(spec);
      particles.count += 1;
    },
    dust: (spec: { colour?: number; alpha?: number }) => {
      dusts.push(spec);
      particles.count += 1;
    },
  };
  return { particles: particles as unknown as Particles, lights, dusts };
}

describe('WeatherSystem', () => {
  it('emits Frostspire diamond-ice crystal glints alongside snowflakes', () => {
    const weather = new WeatherSystem();
    weather.setBiome({ kind: 'snow', rate: 18, stormFlash: false });
    const { particles, lights } = fakeParticles();
    for (let i = 0; i < 6; i++) weather.update(0.25, particles, 0.3);
    expect(lights.length).toBeGreaterThan(8);
    expect(lights.some((l) => (l.bright ?? 0) >= 1.5)).toBe(true);
    expect(lights.some((l) => (l.bright ?? 0) < 1.1)).toBe(true);
  });

  it('emits Stormpeak dark volcanic ash plumes alongside glowing embers', () => {
    const weather = new WeatherSystem();
    weather.setBiome({ kind: 'embers', rate: 18, stormFlash: true });
    const { particles, lights, dusts } = fakeParticles();
    for (let i = 0; i < 6; i++) weather.update(0.25, particles, 0.4);
    expect(lights.length).toBeGreaterThan(4);
    expect(dusts.length).toBeGreaterThan(2);
    expect(dusts.some((d) => d.colour === 0x2d272a)).toBe(true);
  });

  it('spawns Starfall meteors at dusk/starfall and respects particle pool headroom', () => {
    const weather = new WeatherSystem();
    weather.setBiome({ kind: 'clear', rate: 0, stormFlash: false });
    const { particles, lights } = fakeParticles(0, 1408);
    weather.update(1.5, particles, 0.96);
    expect(lights.some((l) => (l.bright ?? 0) >= 5)).toBe(true);

    const saturated = fakeParticles(1200, 1408);
    weather.setBiome({ kind: 'dust', rate: 25, stormFlash: false });
    weather.update(1.0, saturated.particles, 0.2);
    expect(saturated.lights).toHaveLength(0);
    expect(saturated.dusts).toHaveLength(0);
  });
});
