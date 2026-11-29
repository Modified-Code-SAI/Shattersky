import { describe, expect, it } from 'vitest';
import { seededRandom } from '../noise.ts';
import type { Particles, Spawn } from './particles.ts';
import {
  DAWN,
  GRAVITY,
  HARDLIGHT,
  STORM,
  ZONE_LOOKS,
  startWeather,
  weatherDue,
  type Weather,
} from './zone-looks.ts';

/** Particles that are only written down, with seeded random numbers. */
function written() {
  const lights: Spawn[] = [];
  const dust: Spawn[] = [];
  const particles = {
    count: 0,
    random: seededRandom(7),
    light: (spawn: Spawn) => lights.push(spawn),
    dust: (spawn: Spawn) => dust.push(spawn),
  } as unknown as Particles;
  return { particles, lights, dust };
}

describe('how each zone looks', () => {
  it('gives the five Invocations that lie on the ground a colour and a weather of their own', () => {
    const five = ['battleHymn', 'stasis', 'lightstep', 'veil', 'gust'];
    const colours = new Set<number>();
    const weathers = new Set<Weather>();
    for (const id of five) {
      const look = ZONE_LOOKS[id];
      expect(look, id).toBeDefined();
      colours.add(look?.colour ?? 0);
      weathers.add(look?.weather ?? 'none');
    }
    expect(colours.size).toBe(5);
    expect(weathers.size).toBe(5);
    expect(weathers.has('none')).toBe(false);
  });

  it('gives a Phantom Cage that has let its phantoms out a colour no other zone wears', () => {
    const cage = ZONE_LOOKS.phantomCage;
    expect(cage?.weather).toBe('float');
    for (const [id, look] of Object.entries(ZONE_LOOKS)) {
      if (id !== 'phantomCage') expect(look.colour, id).not.toBe(cage?.colour);
    }
  });

  it('keeps the mending powers as they were: their shows already send motes up', () => {
    expect(ZONE_LOOKS.mendingLight?.weather).toBe('none');
    expect(ZONE_LOOKS.ward?.colour).toBe(0x9fd0ff);
  });
});

describe('how much weather a zone has', () => {
  it('meets a slow rate over many short frames, by carrying what is left over', () => {
    let share = 0;
    let started = 0;
    for (let frame = 0; frame < 600; frame++) {
      const due = weatherDue('mist', 3, 1 / 60, 1, share);
      share = due.share;
      started += due.count;
    }
    // Ten seconds of a mist three tiles across: five a second.
    expect(started).toBeGreaterThanOrEqual(49);
    expect(started).toBeLessThanOrEqual(50);
  });

  it('grows with the zone’s area, fades with it, and has none for no weather', () => {
    const per = (weather: Weather, radius: number, shown: number): number =>
      weatherDue(weather, radius, 1, shown, 0).count;
    expect(per('sparks', 3, 1)).toBe(9);
    expect(per('frost', 3, 0)).toBe(0);
    expect(per('none', 3, 1)).toBe(0);
    expect(weatherDue('sparks', 6, 0.25, 1, 0).count).toBeGreaterThan(
      weatherDue('sparks', 3, 0.25, 1, 0).count,
    );
  });

  it('never starts more than a few at once, however long the frame', () => {
    expect(weatherDue('wind', 10, 5, 1, 0).count).toBe(10);
  });
});

describe('the weather itself', () => {
  it('starts inside the zone, for every kind but the wind', () => {
    for (const id of ['battleHymn', 'stasis', 'lightstep', 'veil']) {
      const look = ZONE_LOOKS[id];
      if (look === undefined) throw new Error(id);
      const { particles, lights, dust } = written();
      startWeather(particles, look, 10, 20, 3, 0, 20);
      const all = [...lights, ...dust];
      expect(all, id).toHaveLength(20);
      for (const spawn of all) expect(Math.hypot(spawn.x - 10, spawn.z - 20)).toBeLessThan(3);
    }
  });

  it('sends sparks and floating motes up, and lets frost hang', () => {
    const rising = (id: string): number[] => {
      const look = ZONE_LOOKS[id];
      if (look === undefined) throw new Error(id);
      const { particles, lights } = written();
      startWeather(particles, look, 10, 20, 3, 0, 10);
      return lights.map((light) => light.vy ?? 0);
    };
    for (const vy of rising('battleHymn')) expect(vy).toBeGreaterThan(1);
    for (const vy of rising('lightstep')) expect(vy).toBeGreaterThan(0);
    for (const vy of rising('stasis')) expect(Math.abs(vy)).toBeLessThan(0.2);
  });

  it('blows a wind the way the Gust was aimed, from its upwind side', () => {
    const look = ZONE_LOOKS.gust;
    if (look === undefined) throw new Error('gust');
    for (const heading of [0, Math.PI / 2, -Math.PI / 4]) {
      const { particles, lights, dust } = written();
      startWeather(particles, look, 10, 20, 3, heading, 40);
      const way = { x: Math.cos(heading), z: Math.sin(heading) };
      for (const spawn of [...lights, ...dust]) {
        expect((spawn.vx ?? 0) * way.x + (spawn.vz ?? 0) * way.z).toBeGreaterThan(2);
      }
      // On the whole they set off behind the middle, so they cross it.
      const behind = lights.reduce(
        (sum, light) => sum + (light.x - 10) * way.x + (light.z - 20) * way.z,
        0,
      );
      expect(behind).toBeLessThan(0);
    }
  });

  it('turns a whirlwind round its middle, drawing in, all inside the snare', () => {
    const look = ZONE_LOOKS.whirlwindSnare;
    if (look === undefined) throw new Error('whirlwindSnare');
    expect(look.weather).toBe('swirl');
    const { particles, lights, dust } = written();
    startWeather(particles, look, 10, 20, 2.5, 0, 40);
    const all = [...lights, ...dust];
    expect(all.length).toBeGreaterThan(20);
    for (const spawn of all) {
      const ox = spawn.x - 10;
      const oz = spawn.z - 20;
      expect(Math.hypot(ox, oz)).toBeLessThan(2.5 + 0.5);
      const vx = spawn.vx ?? 0;
      const vz = spawn.vz ?? 0;
      // Every one turns the same way round the middle.
      expect(ox * vz - oz * vx).toBeLessThan(0);
      // And in toward the middle, never out.
      expect(ox * vx + oz * vz).toBeLessThan(0);
    }
  });

  it('crackles in a Static Field: short sparks in Vessa Kirin’s blue-white, inside the field', () => {
    const look = ZONE_LOOKS.staticField;
    if (look === undefined) throw new Error('staticField');
    expect(look.weather).toBe('crackle');
    expect(look.colour).toBe(STORM);
    const { particles, lights, dust } = written();
    startWeather(particles, look, 10, 20, 4, 0, 10);
    expect(dust).toEqual([]);
    expect(lights.length).toBeGreaterThanOrEqual(20);
    for (const light of lights) {
      expect(light.life).toBeLessThan(0.3);
      expect(Math.hypot(light.x - 10, light.z - 20)).toBeLessThan(4);
      expect([STORM, 0xffffff]).toContain(light.colour);
    }
  });

  it('draws everything in a Gravity Well in to its middle, with ripples that close on it', () => {
    const look = ZONE_LOOKS.gravityWell;
    if (look === undefined) throw new Error('gravityWell');
    expect(look.weather).toBe('pull');
    expect(look.colour).toBe(GRAVITY);
    const { particles, lights } = written();
    startWeather(particles, look, 10, 20, 3, 0, 24);
    const ripples = lights.filter((light) => light.ring === true);
    const motes = lights.filter((light) => light.ring !== true);
    expect(ripples.length).toBeGreaterThan(0);
    for (const ripple of ripples) {
      expect([ripple.x, ripple.z]).toEqual([10, 20]);
      expect(ripple.grow ?? 0).toBeLessThan(ripple.size);
    }
    expect(motes.length).toBeGreaterThan(10);
    for (const mote of motes) {
      const ox = mote.x - 10;
      const oz = mote.z - 20;
      expect(Math.hypot(ox, oz)).toBeLessThan(3);
      if (Math.hypot(ox, oz) > 0.2)
        expect(ox * (mote.vx ?? 0) + oz * (mote.vz ?? 0)).toBeLessThan(0);
    }
  });

  it('stands Sol Maren’s Hardlight Wall as a wall, with nothing drifting inside, and lies her Dawnbreak on the ground', () => {
    const wall = ZONE_LOOKS.hardlightWall;
    expect(wall?.colour).toBe(HARDLIGHT);
    expect(wall?.weather).toBe('none');
    expect(wall?.wall ?? 0).toBeGreaterThan(2);
    // Every other zone only lies on the ground.
    for (const [id, look] of Object.entries(ZONE_LOOKS)) {
      if (id !== 'hardlightWall') expect(look.wall, id).toBeUndefined();
    }
    expect(ZONE_LOOKS.dawnbreak?.colour).toBe(DAWN);
    expect(ZONE_LOOKS.dawnbreak?.wall).toBeUndefined();
  });

  it('lifts warm motes in a Dawnbreak, with glints of sun among them, all inside it', () => {
    const look = ZONE_LOOKS.dawnbreak;
    if (look === undefined) throw new Error('dawnbreak');
    expect(look.weather).toBe('dawn');
    const { particles, lights, dust } = written();
    startWeather(particles, look, 10, 20, 5, 0, 24);
    expect(dust).toEqual([]);
    expect(lights).toHaveLength(24);
    const glints = lights.filter((light) => light.life < 0.4);
    const motes = lights.filter((light) => light.life >= 0.4);
    expect(glints.length).toBeGreaterThan(0);
    for (const glint of glints) expect(glint.grow ?? 0).toBeGreaterThan(glint.size);
    for (const mote of motes) expect(mote.vy ?? 0).toBeGreaterThan(0.4);
    for (const light of lights) expect(Math.hypot(light.x - 10, light.z - 20)).toBeLessThan(5);
  });
});
