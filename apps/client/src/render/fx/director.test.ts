import { GAME_DATA } from '@shattersky/data';
import { angleFromRadians, fixedFromFloat, type SimEvent } from '@shattersky/protocol';
import type { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ARC_LOOKS, type ArcLook, type Arcs } from './arcs.ts';
import type { Debris } from './debris.ts';
import { EffectDirector, type EffectLookup } from './director.ts';
import { FAN_LOOKS } from './fans.ts';
import type { Particles, Spawn } from './particles.ts';
import { mendReaches, powerFacts, pulseReaches, trapReaches } from './powers.ts';
import { PHANTOM } from './zone-looks.ts';

const MENDS = mendReaches(GAME_DATA);
const PULSES = pulseReaches(GAME_DATA);
const TRAPS = trapReaches(GAME_DATA);

/** A director whose particles are only written down, so a test can read where they were put. */
function director(
  structure: EffectLookup['structure'] = () => null,
  debris: Debris = {} as Debris,
  unit: EffectLookup['unit'] = () => null,
  ship: EffectLookup['ship'] = () => null,
  focus: EffectLookup['focus'] = () => 0,
  telegraph?: EffectLookup['telegraph'],
) {
  const lights: Spawn[] = [];
  const dust: Spawn[] = [];
  const particles = {
    count: 0,
    random: () => 0.5,
    light: (spawn: Spawn) => lights.push(spawn),
    dust: (spawn: Spawn) => dust.push(spawn),
  } as unknown as Particles;
  const lookup: EffectLookup = {
    structure,
    unit,
    walksHome: () => false,
    steady: () => true,
    mendReach: (type) => MENDS.get(type) ?? null,
    ship,
    pulseReach: (type) => PULSES.get(type) ?? null,
    trapReach: (type) => TRAPS.get(type) ?? null,
    focus,
    telegraph,
  };
  const jolts: { x: number; z: number; amount: number }[] = [];
  const tick = (seconds: number): void => effects.update(seconds);
  // Strokes of light are written down too: where each ran, and in what colour.
  const strokes: { from: number[]; to: number[]; look: ArcLook; colour: number }[] = [];
  const arcs = {
    strike: (
      fromX: number,
      fromY: number,
      fromZ: number,
      toX: number,
      toY: number,
      toZ: number,
      look: ArcLook,
      colour: number,
    ) => strokes.push({ from: [fromX, fromY, fromZ], to: [toX, toY, toZ], look, colour }),
  } as unknown as Arcs;
  const effects = new EffectDirector(
    particles,
    debris,
    lookup,
    1,
    powerFacts(GAME_DATA),
    (x, z, amount) => jolts.push({ x, z, amount }),
    arcs,
  );
  return { effects, lights, dust, jolts, tick, strokes };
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

describe('a power being used', () => {
  const slam = (power: string): SimEvent => ({
    tick: 300,
    type: 'paragonPowerUsed',
    player: 1,
    paragon: 'orrinVale',
    unit: 5,
    power,
    slot: 1,
    island: 1,
    from: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
    at: null,
  });

  it('gets its own show, timed by the game data', () => {
    const { effects, dust } = director();
    effects.onEvent(slam('groundSlam'));
    // Ground Slam winds up for three quarters of a second before the ground is struck.
    effects.update(0.7);
    expect(dust).toEqual([]);
    effects.update(0.1);
    expect(dust.length).toBeGreaterThan(0);
    expect(dust.every((puff) => Math.abs(puff.x - 10) < 1)).toBe(true);
  });

  it('gets a plain ring where it was used if it is one the renderer has not met', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(slam('somethingNew'));
    effects.update(5);
    expect(lights).toHaveLength(1);
    expect(lights.every((light) => light.ring === true && near(light, 10))).toBe(true);
    expect(dust).toEqual([]);
  });

  it('shows the thrown boulder landing, and leaves an ordinary shot its sparks', () => {
    const landed = (visual: string): SimEvent => ({
      tick: 320,
      type: 'projectileLanded',
      projectile: 44,
      visual,
      island: 1,
      at: { x: fixedFromFloat(13), y: fixedFromFloat(20), z: fixedFromFloat(0) },
    });
    const boulder = director();
    boulder.effects.onEvent(landed('boulderHurl'));
    expect(boulder.dust.length).toBeGreaterThan(5);

    const bolt = director();
    bolt.effects.onEvent(landed('bolt'));
    expect(bolt.dust).toEqual([]);
    expect(bolt.lights.length).toBeGreaterThan(0);
  });
});

describe('the camera’s shudder', () => {
  const fell = (structure: number): SimEvent => ({
    tick: 400,
    type: 'structureDestroyed',
    structure,
    structureType: 'watchspire',
    owner: 0,
    island: 1,
    tile: { tx: 12, ty: 20 },
    toppleDirection: null,
  });
  /** A stage where structure 1 is a piece of wall and structure 2 a tall tower, both at (12, 20). */
  const standing = () =>
    director(
      (id, out) => {
        out.set(12, 0, 20);
        return id === 1
          ? { width: 1, depth: 1, height: 1.2, wall: true }
          : { width: 2, depth: 2, height: 5, wall: false };
      },
      { fall: () => undefined } as unknown as Debris,
    );

  it('is felt where a squad’s comet lands', () => {
    const { effects, jolts } = director();
    effects.onEvent({
      tick: 60,
      type: 'squadLanded',
      squad: 3,
      unitType: 'kindling',
      owner: 1,
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      units: [],
    });
    expect(jolts).toHaveLength(1);
    expect(jolts[0]).toMatchObject({ x: 10, z: 20 });
  });

  it('is a thud for a piece of wall and much more for a tower', () => {
    const wall = standing();
    wall.effects.onEvent(fell(1));
    const tower = standing();
    tower.effects.onEvent(fell(2));
    const amount = (jolts: { amount: number }[]): number => jolts[0]?.amount ?? 0;
    expect(amount(wall.jolts)).toBeGreaterThan(0);
    expect(amount(tower.jolts)).toBeGreaterThan(amount(wall.jolts) * 2);
    expect(amount(tower.jolts)).toBeLessThanOrEqual(0.85);
    expect(tower.jolts[0]).toMatchObject({ x: 12, z: 20 });
  });

  it('is not stirred by blows, shots or anything on another island', () => {
    const { effects, jolts } = director();
    effects.onEvent({
      tick: 61,
      type: 'projectileLanded',
      projectile: 9,
      visual: 'bolt',
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20), z: fixedFromFloat(0) },
    });
    effects.onEvent({
      tick: 62,
      type: 'squadLanded',
      squad: 4,
      unitType: 'kindling',
      owner: 1,
      island: 2,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      units: [],
    });
    expect(jolts).toEqual([]);
  });
});

describe('a shot that bursts where it lands', () => {
  const landed = (visual: string, height = 0): SimEvent => ({
    tick: 500,
    type: 'projectileLanded',
    projectile: 51,
    visual,
    island: 1,
    at: { x: fixedFromFloat(13), y: fixedFromFloat(20), z: fixedFromFloat(height) },
  });

  it('shows a ring out to the edge of what a blast egg or a flare hits', () => {
    for (const visual of ['blastEgg', 'flareShot']) {
      const { effects, lights, dust, jolts } = director();
      effects.onEvent(landed(visual));
      const rings = lights.filter((light) => light.ring === true);
      expect(rings).toHaveLength(1);
      // Both burst on everything within 1.2 tiles, and a ring's line is at nine tenths of its size.
      expect((rings[0]?.grow ?? 0) * 0.9).toBeCloseTo(1.2, 5);
      expect(dust.length).toBeGreaterThan(0);
      expect(jolts).toHaveLength(1);
    }
  });

  it('leaves the ground alone when it bursts on a flyer, high in the air', () => {
    const { effects, lights, dust, jolts } = director();
    effects.onEvent(landed('flareShot', 3));
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => light.y >= 3)).toBe(true);
    expect(lights.some((light) => light.ring === true)).toBe(false);
    expect(dust).toEqual([]);
    expect(jolts).toEqual([]);
  });
});

describe('a Mendwing’s mend', () => {
  const mended = (units: number[], island = 1): SimEvent => ({
    tick: 600,
    type: 'unitMended',
    unit: 40,
    unitType: 'mendwing',
    island,
    target: 7,
    at: { x: fixedFromFloat(13), y: fixedFromFloat(20) },
    units,
  });
  /** The Mendwing flies over the spot, the troops 7 and 8 stand by it, and 9 is not drawn. */
  const stands: EffectLookup['unit'] = (id, out) => {
    if (id === 40) return out.set(13, 3, 20);
    if (id === 7) return out.set(13, 0.5, 20);
    if (id === 8) return out.set(14, 0.5, 20.5);
    return null;
  };

  it('knows from the game data how far the mend reaches', () => {
    expect(MENDS.get('mendwing')).toBe(1.5);
    expect(MENDS.has('kindling')).toBe(false);
  });

  it('lays a ring on the ground as wide as the mend, where the tended ally stands', () => {
    const { effects, lights } = director(undefined, undefined, stands);
    effects.onEvent(mended([7, 8]));
    const rings = lights.filter((light) => light.ring === true);
    expect(rings).toHaveLength(1);
    expect(rings[0]?.x).toBeCloseTo(13, 5);
    expect(rings[0]?.z).toBeCloseTo(20, 5);
    // A ring's line is at nine tenths of its size.
    expect((rings[0]?.grow ?? 0) * 0.9).toBeCloseTo(1.5, 5);
  });

  it('glows at the Mendwing and raises motes from each ally it put right', () => {
    const { effects, lights, jolts } = director(undefined, undefined, stands);
    effects.onEvent(mended([7, 8, 9]));
    const loose = lights.filter((light) => light.ring !== true);
    // The glow is up where the Mendwing flies.
    expect(loose.some((light) => light.y === 3 && near(light, 13))).toBe(true);
    // Motes rise by 7 and by 8. Nothing is shown for 9, which is not drawn.
    const rising = loose.filter((light) => (light.vy ?? 0) > 0);
    expect(rising.some((mote) => Math.hypot(mote.x - 13, mote.z - 20) < 0.4)).toBe(true);
    expect(rising.some((mote) => Math.hypot(mote.x - 14, mote.z - 20.5) < 0.4)).toBe(true);
    expect(rising.every((mote) => Math.hypot(mote.x - 13.5, mote.z - 20.25) < 1.2)).toBe(true);
    // A mend is gentle: the camera is left alone.
    expect(jolts).toEqual([]);
  });

  it('shows nothing for a mend on another island', () => {
    const { effects, lights, dust } = director(undefined, undefined, stands);
    effects.onEvent(mended([7, 8], 2));
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('an attack that is a cone', () => {
  /** A Skywhale 4.5 tiles up at (10, 20) breathes east: 3.3 tiles long, 3 wide at its far end. */
  const breath = (visual: string, island = 1): SimEvent => ({
    tick: 700,
    type: 'coneStruck',
    visual,
    island,
    source: 40,
    from: { x: fixedFromFloat(10), y: fixedFromFloat(20), z: fixedFromFloat(4.5) },
    direction: 0,
    length: fixedFromFloat(3.3),
    width: fixedFromFloat(3),
  });
  /** Where something that sets off with this speed and is slowed by its drag is when it fades. */
  const rests = (spawn: Spawn): { x: number; y: number; z: number } => {
    const drag = spawn.drag ?? 0;
    const far = (1 - Math.exp(-drag * spawn.life)) / drag;
    return {
      x: spawn.x + (spawn.vx ?? 0) * far,
      y: spawn.y + (spawn.vy ?? 0) * far,
      z: spawn.z + (spawn.vz ?? 0) * far,
    };
  };

  it('rolls its breath from the mouth down over the ground it struck, and nowhere else', () => {
    const { effects, dust } = director();
    effects.onEvent(breath('whaleBreath'));
    expect(dust).toHaveLength(FAN_LOOKS.whaleBreath?.puffs ?? 0);
    for (const puff of dust) {
      // Every puff leaves the mouth, up in the air.
      expect([puff.x, puff.y, puff.z]).toEqual([10, 4.5, 20]);
      const end = rests(puff);
      // And fades low over the ground, inside the triangle: east of the
      // point under the whale, no further than the breath reaches, and no
      // further to a side than the fan is wide there.
      expect(end.y).toBeCloseTo(0.3, 5);
      const along = end.x - 10;
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThanOrEqual(3.3 + 1e-6);
      expect(Math.abs(end.z - 20)).toBeLessThanOrEqual((along / 3.3) * 1.5 + 1e-6);
    }
  });

  it('lights the struck ground and carries bright flecks, unless the screen is full', () => {
    const { effects, lights } = director();
    effects.onEvent(breath('whaleBreath'));
    const wash = lights.filter((light) => light.flat === true);
    expect(wash.length).toBeGreaterThan(0);
    expect(wash.every((light) => light.x > 10 && light.x < 13.3 && light.z === 20)).toBe(true);
    expect(lights.filter((light) => light.flat !== true)).toHaveLength(
      FAN_LOOKS.whaleBreath?.flecks ?? 0,
    );
  });

  it('blows the Gale Horn’s wind as dust alone, since it harms nobody', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(breath('galeWind'));
    expect(dust.length).toBeGreaterThan(0);
    expect(lights).toEqual([]);
  });

  it('still shows a cone whose name it does not know', () => {
    const { effects, dust } = director();
    effects.onEvent(breath('somethingNew'));
    expect(dust.length).toBeGreaterThan(0);
  });

  it('shows nothing for a cone on another island', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(breath('whaleBreath', 2));
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('the smaller moments of a match', () => {
  /** A building four tiles wide and six high, standing at (10, 20). */
  const hall: EffectLookup['structure'] = (_, out) => {
    out.set(10, 3, 20);
    return { width: 4, depth: 4, height: 6, wall: false };
  };
  /** A skyship waiting at (40, 15, 20). */
  const ship: EffectLookup['ship'] = (out) => out.set(40, 15, 20);
  const completed = (structureType: string): SimEvent => ({
    tick: 100,
    type: 'structureCompleted',
    structure: 5,
    structureType,
    island: 1,
    level: 2,
  });

  it('makes more of a Starheart that is finished than of any other building', () => {
    const plain = director(hall);
    plain.effects.onEvent(completed('warHall'));
    const risen = director(hall);
    risen.effects.onEvent(completed('starheart'));
    expect(risen.lights.length).toBeGreaterThan(plain.lights.length);
    expect(plain.jolts).toEqual([]);
    expect(risen.jolts).toHaveLength(1);
    // A second ring follows the first.
    const before = risen.lights.length;
    risen.tick(0.35);
    expect(risen.lights.length).toBeGreaterThan(before);
  });

  it('drags dust the way a unit is thrown', () => {
    const { effects, dust } = director();
    effects.onEvent({
      tick: 100,
      type: 'unitKnockedBack',
      unit: 7,
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      direction: 0,
      speed: fixedFromFloat(6),
    });
    expect(dust.length).toBeGreaterThan(0);
    for (const puff of dust) {
      expect([puff.x, puff.z]).toEqual([10, 20]);
      expect(puff.vx).toBeGreaterThan(0);
      expect(puff.vz).toBeCloseTo(0, 6);
    }
  });

  it("gathers light where a Paragon comes back, then rings it in its seat's colour", () => {
    const { effects, lights, tick } = director();
    effects.onEvent({
      tick: 100,
      type: 'paragonRevived',
      player: 2,
      paragon: 'orrinVale',
      unit: 9,
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
    });
    const first = lights.length;
    expect(first).toBeGreaterThan(0);
    tick(0.45);
    expect(lights.length).toBeGreaterThan(first);
    expect(lights.every((light) => Math.abs(light.x - 10) < 1.5)).toBe(true);
  });

  const loot = (): SimEvent => ({
    tick: 100,
    type: 'lootTaken',
    raid: 1,
    island: 1,
    structure: 5,
    resource: 'aether',
    amount: 300,
  });

  it("sends a store's loot to the raiders' ship", () => {
    const { effects, lights } = director(hall, undefined, undefined, ship);
    effects.onEvent(loot());
    expect(lights.length).toBeGreaterThan(0);
    for (const light of lights) {
      // Each mote ends its life at the ship.
      expect(light.x + (light.vx ?? 0) * light.life).toBeCloseTo(40, 4);
      expect(light.y + (light.vy ?? 0) * light.life).toBeCloseTo(15, 4);
      expect(light.z + (light.vz ?? 0) * light.life).toBeCloseTo(20, 4);
    }
  });

  it('sends it straight up when no ship is there', () => {
    const { effects, lights } = director(hall);
    effects.onEvent(loot());
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => (light.vx ?? 0) === 0 && (light.vy ?? 0) > 0)).toBe(true);
  });

  const sigil = (): SimEvent => ({
    tick: 100,
    type: 'sigilEarned',
    raid: 1,
    island: 1,
    sigil: 'breach',
  });

  it('marks a Sigil with a flare above the ship, and with nothing when no ship is there', () => {
    const over = director(hall, undefined, undefined, ship);
    over.effects.onEvent(sigil());
    expect(over.lights.length).toBeGreaterThan(0);
    expect(over.lights.every((light) => light.y > 15 && Math.abs(light.x - 40) < 1)).toBe(true);
    const none = director(hall);
    none.effects.onEvent(sigil());
    expect(none.lights).toEqual([]);
  });
});

describe('a defense whose weapon is a wave', () => {
  /** A pylon two tiles wide standing at (10, 20). */
  const pylon: EffectLookup['structure'] = (_, out) => {
    out.set(10, 1.7, 20);
    return { width: 2, depth: 2, height: 3.4, wall: false };
  };
  const windup = (structureType: string): SimEvent => ({
    tick: 100,
    type: 'structureWindup',
    structure: 5,
    structureType,
    island: 1,
    target: 7,
    strikeTick: 108,
  });

  it('knows how far the Repulsor Pylon reaches from its middle', () => {
    expect(PULSES.get('repulsorPylon')).toBe(3.5);
    expect(PULSES.has('boltTurret')).toBe(false);
  });

  it('gathers light toward the pylon for as long as its ring takes to fall', () => {
    const { effects, lights } = director(pylon);
    effects.onEvent(windup('repulsorPylon'));
    expect(lights).toHaveLength(1);
    expect(lights[0]?.life).toBeCloseTo(0.4, 6);
    expect([lights[0]?.x, lights[0]?.z]).toEqual([10, 20]);
  });

  it('shows nothing for the wind-up of a defense that shoots', () => {
    const { effects, lights, dust } = director(pylon);
    effects.onEvent(windup('boltTurret'));
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });

  it('sends a ring and a crown of dust out to the edge of the wave, and is felt', () => {
    const { effects, lights, dust, jolts } = director(pylon);
    effects.onEvent({
      tick: 108,
      type: 'pulseStruck',
      visual: 'repulsorWave',
      island: 1,
      source: 5,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      radius: fixedFromFloat(3.5),
    });
    expect(lights.length).toBeGreaterThan(0);
    expect(dust.length).toBeGreaterThan(0);
    // The dust is driven straight away from the pylon.
    for (const puff of dust) {
      const outX = puff.x - 10;
      const outZ = puff.z - 20;
      expect(outX * (puff.vx ?? 0) + outZ * (puff.vz ?? 0)).toBeGreaterThan(0);
    }
    expect(jolts).toHaveLength(1);
  });
});

describe('the Starheart’s own wave', () => {
  /** A Starheart four tiles wide standing at (10, 20). */
  const heart: EffectLookup['structure'] = (_, out) => {
    out.set(10, 0, 20);
    return { width: 4, depth: 4, height: 4, wall: false };
  };
  const GOLD = 0xffe2a8;

  it('brings its ring down to the edge of its reach in star gold, and gathers light at its crystal', () => {
    const { effects, lights, tick } = director(heart);
    effects.onEvent({
      tick: 200,
      type: 'structureWindup',
      structure: 3,
      structureType: 'starheart',
      island: 1,
      target: 7,
      strikeTick: 212,
    });
    tick(0.01);
    const reach = PULSES.get('starheart') ?? 5;
    const fallen = lights.find((light) => light.ring === true);
    expect(fallen?.colour).toBe(GOLD);
    expect(fallen?.size).toBeCloseTo(reach / 0.9, 6);
    expect(fallen?.life).toBeCloseTo(0.6, 6);
    // Motes close on the crystal, above the plinth.
    const closing = lights.filter((light) => light.ring !== true && (light.vx ?? 0) !== 0);
    expect(closing.length).toBeGreaterThan(0);
    for (const light of closing) {
      expect((10 - light.x) * (light.vx ?? 0) + (20 - light.z) * (light.vz ?? 0)).toBeGreaterThan(
        0,
      );
    }
    tick(0.7);
    expect(lights.some((light) => Math.abs(light.y - 2.4) < 0.01 && (light.bright ?? 0) >= 4)).toBe(
      true,
    );
  });

  it('sends its wave out in gold, a white ring on its heels and sparks rising', () => {
    const { effects, lights, tick, jolts } = director(heart);
    effects.onEvent({
      tick: 212,
      type: 'pulseStruck',
      visual: 'starheartPulse',
      island: 1,
      source: 3,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      radius: fixedFromFloat(5),
    });
    expect(lights.some((light) => light.ring === true && light.colour === GOLD)).toBe(true);
    expect(lights.some((light) => (light.vy ?? 0) > 0 && light.colour === GOLD)).toBe(true);
    expect(lights.some((light) => light.ring === true && light.colour === 0xffffff)).toBe(false);
    tick(0.15);
    expect(lights.some((light) => light.ring === true && light.colour === 0xffffff)).toBe(true);
    expect(jolts).toHaveLength(1);
  });
});

describe('a trap going off', () => {
  const sprung = (structureType: string): SimEvent => ({
    tick: 300,
    type: 'trapSprung',
    structure: 9,
    structureType,
    island: 1,
    at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
  });

  it('knows how far each trap reaches from the game data', () => {
    expect(TRAPS.get('greatCharge')).toBe(2.5);
    expect(TRAPS.get('whirlwindSnare')).toBe(2.5);
    expect(TRAPS.has('boltTurret')).toBe(false);
  });

  it('gives the Great Charge a heavy blast out to its reach, and shakes the ground', () => {
    const { effects, lights, dust, jolts, tick } = director();
    effects.onEvent(sprung('greatCharge'));
    // A ring grows by its full size over its life.
    const ring = lights.find((light) => light.ring === true);
    expect(ring?.grow).toBeCloseTo(2.5 / 0.9, 6);
    expect(dust.length).toBeGreaterThan(0);
    expect(jolts).toHaveLength(1);
    const before = lights.length;
    tick(0.1);
    expect(lights.length).toBeGreaterThan(before);
  });

  it('pulls dust in toward the Whirlwind Snare’s middle, and does not shake the ground', () => {
    const { effects, lights, dust, jolts } = director();
    effects.onEvent(sprung('whirlwindSnare'));
    expect(lights.some((light) => light.ring === true && light.colour === 0xdfeed8)).toBe(true);
    expect(dust.length).toBeGreaterThan(0);
    for (const puff of dust) {
      expect((puff.x - 10) * (puff.vx ?? 0) + (puff.z - 20) * (puff.vz ?? 0)).toBeLessThan(0);
    }
    expect(jolts).toHaveLength(0);
  });

  it('opens the Phantom Cage in spectral light out to its reach, and does not shake the ground', () => {
    expect(TRAPS.get('phantomCage')).toBe(1.5);
    const { effects, lights, dust, jolts, tick } = director();
    effects.onEvent(sprung('phantomCage'));
    const ring = lights.find((light) => light.ring === true);
    expect(ring?.grow).toBeCloseTo(1.5 / 0.9, 6);
    expect(ring?.colour).toBe(PHANTOM);
    // Motes rise from the bars, and no earth is thrown up.
    expect(lights.some((light) => light.ring !== true && (light.vy ?? 0) > 0)).toBe(true);
    expect(dust).toHaveLength(0);
    expect(jolts).toHaveLength(0);
    // A second, smaller ring follows.
    const rings = lights.filter((light) => light.ring === true).length;
    tick(0.2);
    expect(lights.filter((light) => light.ring === true).length).toBeGreaterThan(rings);
  });

  it('lets a phantom whose time is up thin into pale motes, with no dust', () => {
    const { effects, lights, dust } = director();
    effects.onEvent({
      tick: 500,
      type: 'unitDied',
      unit: 40,
      unitType: 'phasewalker',
      owner: 1,
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      cause: 'faded',
    });
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => light.colour === PHANTOM && (light.vy ?? 0) > 0)).toBe(true);
    expect(dust).toHaveLength(0);
  });

  it('keeps the small blast for the Snapmine', () => {
    const { effects, lights, jolts } = director();
    effects.onEvent(sprung('snapmine'));
    expect(lights.find((light) => light.ring === true)?.grow).toBe(1.8);
    expect(jolts).toHaveLength(0);
  });
});

describe('lightning that leaps and a beam that splits', () => {
  const point = (x: number, z: number, height: number) => ({
    x: fixedFromFloat(x),
    y: fixedFromFloat(z),
    z: fixedFromFloat(height),
  });
  const muzzle = point(10, 20, 1.5);
  const raiders = [point(13, 20, 0.5), point(14, 22, 0.5), point(12, 23, 2.5)];

  /** The Ambush Coil's stroke: each leap starts where the one before landed. */
  function lightning(island = 1): SimEvent {
    return {
      tick: 200,
      type: 'chainStruck',
      visual: 'coilLightning',
      island,
      source: 5,
      links: raiders.map((at, i) => ({ unit: 30 + i, from: raiders[i - 1] ?? muzzle, at })),
    };
  }

  /** The Prism Tower's stroke: every leap after the first starts at the first raider. */
  function beam(): SimEvent {
    return {
      tick: 200,
      type: 'chainStruck',
      visual: 'prismBeam',
      island: 1,
      source: 6,
      links: raiders.map((at, i) => ({ unit: 30 + i, from: i === 0 ? muzzle : raiders[0]!, at })),
    };
  }

  it('draws one stroke for every raider struck, from where each leap began to where it landed', () => {
    const { effects, strokes } = director();
    effects.onEvent(lightning());
    expect(strokes).toHaveLength(3);
    // From the coil, with its height, to the first raider.
    expect(strokes[0]?.from).toEqual([10, 1.5, 20]);
    expect(strokes[0]?.to).toEqual([13, 0.5, 20]);
    // Then on from raider to raider, up to the flyer.
    expect(strokes[1]?.from).toEqual([13, 0.5, 20]);
    expect(strokes[2]?.from).toEqual([14, 0.5, 22]);
    expect(strokes[2]?.to).toEqual([12, 2.5, 23]);
    for (const stroke of strokes) expect(stroke.look).toBe(ARC_LOOKS.coilLightning);
  });

  it('lights a glow where every stroke lands', () => {
    const { effects, lights } = director();
    effects.onEvent(lightning());
    for (const raider of [
      [13, 0.5, 20],
      [14, 0.5, 22],
      [12, 2.5, 23],
    ]) {
      expect(lights.some((l) => l.x === raider[0] && l.y === raider[1] && l.z === raider[2])).toBe(
        true,
      );
    }
    // And one where it leaves the coil.
    expect(lights.some((l) => l.x === 10 && l.y === 1.5 && l.z === 20)).toBe(true);
  });

  it('strikes a second time a moment later, as lightning does', () => {
    const { effects, strokes, tick } = director();
    effects.onEvent(lightning());
    tick(0.03);
    expect(strokes).toHaveLength(3);
    tick(0.06);
    expect(strokes).toHaveLength(6);
    // And not a third time.
    tick(1);
    expect(strokes).toHaveLength(6);
  });

  it('splits a beam into its colours at the first raider, and strikes once', () => {
    const { effects, strokes, tick } = director();
    effects.onEvent(beam());
    tick(1);
    expect(strokes).toHaveLength(3);
    const look = ARC_LOOKS.prismBeam;
    expect(strokes[0]?.colour).toBe(look?.colour);
    // Both forks leave from the first raider, each in a colour of its own.
    expect(strokes[1]?.from).toEqual([13, 0.5, 20]);
    expect(strokes[2]?.from).toEqual([13, 0.5, 20]);
    expect(strokes[1]?.colour).not.toBe(look?.colour);
    expect(strokes[2]?.colour).not.toBe(strokes[1]?.colour);
  });

  it('still draws a chain whose look nobody has named', () => {
    const { effects, strokes } = director();
    const event = lightning();
    effects.onEvent({ ...event, visual: 'somethingNew' } as SimEvent);
    expect(strokes).toHaveLength(3);
  });

  it('leaves out a chain on another island', () => {
    const { effects, strokes, lights } = director();
    effects.onEvent(lightning(2));
    expect(strokes).toHaveLength(0);
    expect(lights).toHaveLength(0);
  });
});

describe('a defense that lay in wait', () => {
  const coil: EffectLookup['structure'] = (_id, out) => {
    out.set(10, 1.2, 20);
    return { width: 2, depth: 2, height: 2.34, wall: false };
  };
  const woke: SimEvent = {
    tick: 300,
    type: 'structureWoke',
    structure: 5,
    structureType: 'ambushCoil',
    island: 1,
    readyTick: 310,
  };

  it('throws up earth round its foot and a ring of light as it breaks out', () => {
    const { effects, lights, dust, jolts } = director(coil);
    effects.onEvent(woke);
    expect(dust.length).toBeGreaterThan(0);
    // The earth is thrown outward from the coil.
    for (const puff of dust) {
      expect((puff.x - 10) * (puff.vx ?? 0) + (puff.z - 20) * (puff.vz ?? 0)).toBeGreaterThan(0);
    }
    expect(lights.some((l) => l.ring === true && l.x === 10 && l.z === 20)).toBe(true);
    expect(jolts).toHaveLength(1);
  });

  it('shows nothing for one that is not drawn', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(woke);
    expect(lights).toHaveLength(0);
    expect(dust).toHaveLength(0);
  });
});

describe('a defense that gathers light before it fires', () => {
  const orrery: EffectLookup['structure'] = (_id, out) => {
    out.set(10, 0, 20);
    return { width: 3, depth: 3, height: 5, wall: false };
  };
  const windup = (structureType: string): SimEvent => ({
    tick: 400,
    type: 'structureWindup',
    structure: 5,
    structureType,
    island: 1,
    target: 30,
    strikeTick: 420,
  });

  it('draws light in to the Star Orrery’s rings over its wind-up, and flashes as it fires', () => {
    const { effects, lights, tick } = director(orrery);
    effects.onEvent(windup('starOrrery'));
    tick(0.5);
    const early = lights.length;
    expect(early).toBeGreaterThan(0);
    // Every mote heads in toward the point among the rings.
    for (const light of lights) {
      const toX = 10 - light.x;
      const toZ = 20 - light.z;
      expect(toX * (light.vx ?? 0) + toZ * (light.vz ?? 0)).toBeGreaterThanOrEqual(0);
    }
    tick(0.6);
    expect(lights.length).toBeGreaterThan(early);
    // The flash is at the height of its rings.
    expect(
      lights.some((light) => Math.abs(light.y - 3.65) < 0.01 && (light.bright ?? 0) >= 4),
    ).toBe(true);
  });

  it('shows nothing for a defense whose wind-up is too short to be seen', () => {
    const { effects, lights, tick } = director(orrery);
    effects.onEvent(windup('boltTurret'));
    tick(1);
    expect(lights).toHaveLength(0);
  });
});

describe('the Aether Repeater', () => {
  const point = (x: number, z: number, height: number) => ({
    x: fixedFromFloat(x),
    y: fixedFromFloat(z),
    z: fixedFromFloat(height),
  });
  const fired = (visual: string, island = 1): SimEvent => ({
    tick: 400,
    type: 'projectileFired',
    projectile: 31,
    visual,
    island,
    source: 12,
    from: point(10, 20, 2.45),
    to: point(16, 20, 0.5),
    landTick: 405,
  });

  it('flashes at the end of its barrel, out along the way of each bolt', () => {
    const { effects, lights } = director();
    effects.onEvent(fired('repeaterBolt'));
    expect(lights.length).toBeGreaterThan(0);
    const first = lights[0];
    expect(first?.x).toBeCloseTo(11.39, 6);
    expect(first?.y).toBeCloseTo(2.45, 3);
    expect(first?.z).toBeCloseTo(20, 6);
    expect(first?.life).toBeLessThan(0.15);
  });

  it('leaves other shots to leave without a flash', () => {
    const { effects, lights } = director();
    effects.onEvent(fired('bolt'));
    effects.onEvent(fired('repeaterBolt', 2));
    expect(lights).toHaveLength(0);
  });

  it('shows its mode being switched, with light rising higher when it turns to watch the sky', () => {
    const stood = (_id: number, out: Vector3) => {
      out.set(10, 0, 20);
      return { width: 3, depth: 3, height: 3.06, wall: false };
    };
    const switched = (mode: string) => {
      const { effects, lights } = director(stood);
      effects.onEvent({
        tick: 50,
        type: 'structureModeSet',
        structure: 12,
        structureType: 'aetherRepeater',
        owner: 0,
        island: 1,
        mode,
      });
      return lights;
    };
    const sky = switched('skyAndGround');
    const long = switched('longReach');
    expect(sky.some((light) => light.ring === true)).toBe(true);
    expect(long.some((light) => light.ring === true)).toBe(true);
    const highest = (lights: Spawn[]) => Math.max(...lights.map((light) => light.y));
    expect(highest(sky)).toBeGreaterThan(highest(long));
    expect(sky.find((light) => light.ring === true)?.colour).not.toBe(
      long.find((light) => light.ring === true)?.colour,
    );
  });
});

describe('the Sunlance', () => {
  const point = (x: number, z: number, height: number) => ({
    x: fixedFromFloat(x),
    y: fixedFromFloat(z),
    z: fixedFromFloat(height),
  });
  const beam = (): SimEvent[] => [
    {
      tick: 600,
      type: 'projectileFired',
      projectile: 77,
      visual: 'sunlanceBeam',
      island: 1,
      source: 14,
      from: point(10, 20, 4.89),
      to: point(15, 20, 0.6),
      landTick: 600,
    },
    {
      tick: 600,
      type: 'projectileLanded',
      projectile: 77,
      visual: 'sunlanceBeam',
      island: 1,
      at: point(15, 20, 0.6),
    },
  ];
  const strike = (rise: number) => {
    const asked: number[] = [];
    const made = director(undefined, undefined, undefined, undefined, (id) => {
      asked.push(id);
      return rise;
    });
    for (const event of beam()) made.effects.onEvent(event);
    return { ...made, asked };
  };

  it('draws its beam from its lens a frame after the strike, once the world that counts it is seen', () => {
    const { strokes, lights, asked, tick } = strike(0);
    expect(strokes).toHaveLength(0);
    // The landing draws no sparks of its own: the beam brings its glow.
    expect(lights).toHaveLength(0);
    tick(0);
    expect(strokes).toHaveLength(1);
    expect(asked).toEqual([14]);
    const stroke = strokes[0];
    expect(stroke?.from[1]).toBeCloseTo(4.89 + (ARC_LOOKS.sunlanceBeam?.lift ?? 0), 3);
    expect(stroke?.to[0]).toBeCloseTo(15, 3);
    expect(stroke?.to[1]).toBeCloseTo(0.6, 3);
    expect(stroke?.to[2]).toBeCloseTo(20, 3);
    expect(lights.length).toBeGreaterThan(0);
  });

  it('grows thicker and brighter the longer it stays on one raider', () => {
    const first = strike(0);
    const strongest = strike(1);
    first.tick(0);
    strongest.tick(0);
    const thin = first.strokes[0]?.look;
    const thick = strongest.strokes[0]?.look;
    expect(thick?.width).toBeGreaterThan((thin?.width ?? 0) * 2);
    expect(thick?.bright).toBeGreaterThan(thin?.bright ?? 0);
  });

  it('splits its beam at the first raider into warmer colours, leaving from its lens', () => {
    const { effects, strokes } = director();
    const at = [point(14, 20, 0.6), point(15, 22, 0.6), point(16, 19, 0.6)];
    effects.onEvent({
      tick: 700,
      type: 'chainStruck',
      visual: 'sunlanceSplit',
      island: 1,
      source: 14,
      links: at.map((one, i) => ({
        unit: 50 + i,
        from: i === 0 ? point(10, 20, 4.89) : at[0]!,
        at: one,
      })),
    });
    expect(strokes).toHaveLength(3);
    expect(strokes[0]?.from[1]).toBeCloseTo(4.89 + 0.41, 3);
    // The later strokes leave from the raider, not lifted.
    expect(strokes[1]?.from[1]).toBeCloseTo(0.6, 3);
    expect(strokes[1]?.colour).not.toBe(strokes[0]?.colour);
  });
});

describe('Vessa Kirin’s dash', () => {
  const dashed = (power: string, struck: number[] = [], island = 1): SimEvent => ({
    tick: 400,
    type: 'paragonDashed',
    player: 2,
    paragon: 'vessaKirin',
    unit: 30,
    power,
    island,
    from: { x: fixedFromFloat(4), y: fixedFromFloat(10) },
    to: { x: fixedFromFloat(12), y: fixedFromFloat(10) },
    struck,
  });
  /** She stands at (4, 10) with her middle half a tile up; a raider stands beside her line at (8, 11.5). */
  const where: EffectLookup['unit'] = (id: number, out: Vector3) => {
    if (id === 30) return out.set(4, 0.5, 10);
    if (id === 31) return out.set(8, 0.5, 11.5);
    return null;
  };

  it('streaks lightning from where she was to where she is, and flickers once more', () => {
    const { effects, strokes, lights, jolts } = director(undefined, undefined, where);
    effects.onEvent(dashed('lightningDash'));
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.from).toEqual([4, 0.5, 10]);
    expect(strokes[0]?.to).toEqual([12, 0.5, 10]);
    // A flash where she vanished and where she stands again, and an afterglow between.
    expect(lights.some((light) => near(light, 4))).toBe(true);
    expect(lights.some((light) => near(light, 12))).toBe(true);
    expect(lights.filter((light) => light.x > 5 && light.x < 11).length).toBeGreaterThan(5);
    expect(jolts).toHaveLength(1);
    effects.update(0.1);
    expect(strokes).toHaveLength(2);
  });

  it('streaks each leap of a Tempest Run thinner, and does not shake the camera for it', () => {
    const dash = director(undefined, undefined, where);
    dash.effects.onEvent(dashed('lightningDash'));
    const leap = director(undefined, undefined, where);
    leap.effects.onEvent(dashed('tempestRun'));
    expect(leap.strokes).toHaveLength(1);
    expect(leap.strokes[0]?.look.width).toBeLessThan(dash.strokes[0]?.look.width ?? 0);
    expect(leap.jolts).toEqual([]);
  });

  it('jumps a small arc off her line to each one she struck', () => {
    const { effects, strokes } = director(undefined, undefined, where);
    effects.onEvent(dashed('lightningDash', [31]));
    const arc = strokes.find((stroke) => stroke.to[0] === 8);
    // From the point of her line nearest to it, to it.
    expect(arc?.from[0]).toBeCloseTo(8, 6);
    expect(arc?.from[2]).toBeCloseTo(10, 6);
    expect(arc?.to[2]).toBeCloseTo(11.5, 6);
  });

  it('shows nothing for a dash on another island', () => {
    const { effects, strokes, lights, dust } = director(undefined, undefined, where);
    effects.onEvent(dashed('lightningDash', [31], 2));
    effects.update(1);
    expect(strokes).toEqual([]);
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('Isolde Wren’s Hurl', () => {
  const fired = (visual: string): SimEvent => ({
    tick: 500,
    type: 'projectileFired',
    projectile: 60,
    visual,
    island: 1,
    source: 40,
    from: { x: fixedFromFloat(6), y: fixedFromFloat(9), z: fixedFromFloat(3) },
    to: { x: fixedFromFloat(14), y: fixedFromFloat(9), z: fixedFromFloat(0) },
    landTick: 520,
  });

  it('shows the wreckage tearing free where it leaves, high over its ruin', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(fired('wreckageHurl'));
    expect(lights.some((light) => near(light, 6) && light.y === 3)).toBe(true);
    expect(dust.length).toBeGreaterThan(0);
  });

  it('shows nothing as Orrin Vale’s boulder leaves his hands, as before', () => {
    const { effects, lights, dust } = director();
    effects.onEvent(fired('boulderHurl'));
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('Sol Maren', () => {
  const point = (x: number, z: number, height: number) => ({
    x: fixedFromFloat(x),
    y: fixedFromFloat(z),
    z: fixedFromFloat(height),
  });

  it('draws her ray as a gold beam to what it strikes', () => {
    const { effects, strokes, tick } = director();
    effects.onEvent({
      tick: 300,
      type: 'projectileFired',
      projectile: 41,
      visual: 'dawnRay',
      island: 1,
      source: 9,
      from: point(10, 20, 1),
      to: point(13, 20, 1.5),
      landTick: 300,
    });
    tick(0);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.colour).toBe(ARC_LOOKS.dawnRay?.colour);
    expect(strokes[0]?.to[0]).toBeCloseTo(13, 3);
  });

  it('breaks a shot on her Hardlight Wall: a flare where it struck, and a seam down the wall', () => {
    const { effects, lights, strokes } = director();
    effects.onEvent({
      tick: 400,
      type: 'shotBlocked',
      projectile: 50,
      visual: 'bolt',
      island: 1,
      zone: 60,
      at: point(12, 15, 2.5),
    });
    expect(lights.some((light) => near(light, 12) && Math.abs(light.y - 2.5) < 0.01)).toBe(true);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.from[1]).toBeCloseTo(2.5, 3);
    // The seam runs straight down to the foot of the wall.
    expect(strokes[0]?.to[0]).toBeCloseTo(12, 3);
    expect(strokes[0]?.to[2]).toBeCloseTo(15, 3);
    expect(strokes[0]?.to[1]).toBeLessThan(0.2);
  });

  it('ends a beam her wall stops at the wall, not at what it was aimed at', () => {
    const { effects, strokes, tick } = director();
    const events: SimEvent[] = [
      {
        tick: 500,
        type: 'projectileFired',
        projectile: 77,
        visual: 'sunlanceBeam',
        island: 1,
        source: 14,
        from: point(10, 20, 4),
        to: point(18, 20, 0.6),
        landTick: 500,
      },
      {
        tick: 500,
        type: 'projectileLanded',
        projectile: 77,
        visual: 'sunlanceBeam',
        island: 1,
        at: point(14, 20, 2.5),
      },
      {
        tick: 500,
        type: 'shotBlocked',
        projectile: 77,
        visual: 'sunlanceBeam',
        island: 1,
        zone: 60,
        at: point(14, 20, 2.5),
      },
    ];
    for (const event of events) effects.onEvent(event);
    tick(0);
    // The beam leaves the Sunlance's lens, ten tiles along. The seam is on the wall.
    const beam = strokes.find((stroke) => Math.abs((stroke.from[0] ?? 0) - 10) < 0.01);
    expect(beam?.to[0]).toBeCloseTo(14, 3);
    expect(beam?.to[1]).toBeCloseTo(2.5, 3);
  });

  it('leaves her Radiance’s pulse to its power’s show, and lifts motes from all it healed', () => {
    const units = new Map([
      [9, [10, 0.7, 20]],
      [31, [12, 0.5, 21]],
      [32, [8, 0.5, 19]],
    ]);
    const { effects, lights } = director(undefined, undefined, (id, out) => {
      const at = units.get(id);
      return at === undefined ? null : out.set(at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
    });
    effects.onEvent({
      tick: 700,
      type: 'unitMended',
      unit: 9,
      unitType: 'solMaren',
      island: 1,
      target: 9,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20) },
      units: [31, 32],
    });
    // No ring of its own: the pulse is drawn by Radiance's show.
    expect(lights.filter((light) => light.ring === true)).toEqual([]);
    expect(lights.some((light) => near(light, 12))).toBe(true);
    expect(lights.some((light) => near(light, 8))).toBe(true);
  });
});

describe('a wind bending a shot', () => {
  it('blows streaks of wind past the shot the way the wind goes', () => {
    const { effects, lights } = director();
    effects.onEvent({
      tick: 800,
      type: 'shotBent',
      projectile: 90,
      visual: 'bolt',
      island: 1,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20), z: fixedFromFloat(1.5) },
      to: { x: fixedFromFloat(14), y: fixedFromFloat(22), z: fixedFromFloat(0) },
      // North, as the simulation writes directions: the world's +z.
      direction: angleFromRadians(Math.PI / 2),
    });
    expect(lights.length).toBeGreaterThan(5);
    for (const light of lights) {
      expect(Math.hypot(light.x - 10, light.z - 20)).toBeLessThan(1.5);
      expect(Math.abs(light.y - 1.5)).toBeLessThan(0.3);
      expect(light.vz ?? 0).toBeGreaterThan(4);
      expect(Math.abs(light.vx ?? 0)).toBeLessThan(0.01);
    }
  });

  it('shows nothing for a shot bent on another island', () => {
    const { effects, lights, dust } = director();
    effects.onEvent({
      tick: 800,
      type: 'shotBent',
      projectile: 90,
      visual: 'bolt',
      island: 2,
      at: { x: fixedFromFloat(10), y: fixedFromFloat(20), z: fixedFromFloat(1.5) },
      to: { x: fixedFromFloat(14), y: fixedFromFloat(22), z: fixedFromFloat(0) },
      direction: angleFromRadians(0),
    });
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('ground impact telegraphs and directional impact sparks', () => {
  it('triggers telegraphs for incoming comets, windups, invocations, paragon slams, and traps', () => {
    const telegraphs: {
      x: number;
      z: number;
      radius: number;
      duration: number;
      colour: number;
      kind?: string;
    }[] = [];
    const { effects } = director(
      (id, out) => {
        if (id !== 5) return null;
        out.set(12, 0, 14);
        return { width: 2, depth: 2, height: 3, wall: false };
      },
      undefined,
      undefined,
      undefined,
      undefined,
      (x, z, radius, duration, colour, kind) => {
        telegraphs.push({ x, z, radius, duration, colour, kind });
      },
    );

    effects.onEvent({
      tick: 100,
      type: 'projectileFired',
      projectile: 401,
      visual: 'cometShot',
      island: 1,
      source: 10,
      from: { x: fixedFromFloat(4), y: fixedFromFloat(6), z: fixedFromFloat(2) },
      to: { x: fixedFromFloat(16), y: fixedFromFloat(12), z: fixedFromFloat(0) },
      landTick: 120,
    });
    expect(telegraphs).toHaveLength(1);
    expect(telegraphs[0]).toMatchObject({ x: 16, z: 12, radius: 1.5, duration: 1, kind: 'hazard' });

    effects.onEvent({
      tick: 110,
      type: 'structureWindup',
      structure: 5,
      structureType: 'repulsorPylon',
      island: 1,
      strikeTick: 130,
      target: 99,
    });
    expect(telegraphs).toHaveLength(2);
    expect(telegraphs[1]).toMatchObject({ radius: 3.5, duration: 1, kind: 'pulse' });

    effects.onEvent({
      tick: 120,
      type: 'invocationCast',
      player: 0,
      invocation: 'starstrike',
      island: 1,
      at: { x: fixedFromFloat(18), y: fixedFromFloat(20) },
      direction: null,
    });
    expect(telegraphs).toHaveLength(3);
    expect(telegraphs[2]).toMatchObject({ x: 18, z: 20, radius: 2.5, kind: 'invocation' });

    effects.onEvent({
      tick: 130,
      type: 'paragonPowerUsed',
      player: 0,
      paragon: 'isoldeWren',
      unit: 12,
      power: 'skyfall',
      slot: 2,
      island: 1,
      from: { x: fixedFromFloat(8), y: fixedFromFloat(8) },
      at: { x: fixedFromFloat(22), y: fixedFromFloat(14) },
    });
    expect(telegraphs).toHaveLength(4);
    expect(telegraphs[3]).toMatchObject({ x: 22, z: 14, radius: 3.5, kind: 'invocation' });

    effects.onEvent({
      tick: 140,
      type: 'trapSprung',
      structure: 9,
      structureType: 'greatCharge',
      island: 1,
      at: { x: fixedFromFloat(11), y: fixedFromFloat(9) },
    });
    expect(telegraphs).toHaveLength(5);
    expect(telegraphs[4]).toMatchObject({ x: 11, z: 9, radius: 2.5, kind: 'pulse' });
  });

  it('emits directional impact sparks along the incoming projectile velocity vector', () => {
    const { effects, lights } = director();
    effects.onEvent({
      tick: 200,
      type: 'projectileFired',
      projectile: 501,
      visual: 'cometShot',
      island: 1,
      source: 10,
      from: { x: fixedFromFloat(2), y: fixedFromFloat(10), z: fixedFromFloat(2) },
      to: { x: fixedFromFloat(14), y: fixedFromFloat(10), z: fixedFromFloat(0) },
      landTick: 220,
    });
    lights.length = 0;

    effects.onEvent({
      tick: 220,
      type: 'projectileLanded',
      projectile: 501,
      visual: 'cometShot',
      island: 1,
      at: { x: fixedFromFloat(14), y: fixedFromFloat(10), z: fixedFromFloat(0) },
    });
    const sparks = lights.filter((l) => (l.gravity ?? 0) >= 10);
    expect(sparks.length).toBeGreaterThanOrEqual(6);
    expect(sparks.every((l) => (l.vx ?? 0) > 0 && (l.vy ?? 0) > 0)).toBe(true);
  });

  it('triggers refractive waves and particles for all 9 Shattersky 2.0 SimEvent types and respects reducedMotion', async () => {
    const { RefractionWaves } = await import('./refraction.ts');
    const refraction = new RefractionWaves();
    const lights: Spawn[] = [];
    const dust: Spawn[] = [];
    const jolts: { x: number; z: number; amount: number }[] = [];
    const flashLights: { intensity: number }[] = [];
    const debrisFalls: { structureType?: string }[] = [];
    const particles = {
      count: 0,
      capacity: 1408,
      random: () => 0.5,
      light: (spawn: Spawn) => lights.push(spawn),
      dust: (spawn: Spawn) => dust.push(spawn),
    } as unknown as Particles;
    const debris = {
      fall: (entry: { structureType?: string }) => debrisFalls.push(entry),
    } as unknown as Debris;
    const strokes: number[] = [];
    const arcs = {
      strike: () => strokes.push(1),
    } as unknown as Arcs;
    const lookup: EffectLookup = {
      structure: () => null,
      unit: (id, out) => out.set(10 + id, 0.8, 12),
      walksHome: () => false,
      steady: () => true,
      mendReach: () => null,
      islandCentre: (out) => out.set(22, 0, 22),
      flashLight: (_x, _y, _z, _c, intensity) => flashLights.push({ intensity }),
    };

    const fx = new EffectDirector(
      particles,
      debris,
      lookup,
      1,
      powerFacts(GAME_DATA),
      (x, z, amount) => jolts.push({ x, z, amount }),
      arcs,
      refraction,
    );

    const events: SimEvent[] = [
      {
        tick: 10,
        type: 'comboTriggered',
        kind: 'singularity',
        owner: 0,
        island: 1,
        at: { x: fixedFromFloat(10), y: fixedFromFloat(12) },
        radius: fixedFromFloat(4),
        affected: [1, 2],
      },
      {
        tick: 11,
        type: 'comboTriggered',
        kind: 'arcOverload',
        owner: 0,
        island: 1,
        at: { x: fixedFromFloat(14), y: fixedFromFloat(12) },
        radius: fixedFromFloat(4),
        affected: [1, 2],
      },
      {
        tick: 12,
        type: 'comboTriggered',
        kind: 'firestormSweep',
        owner: 0,
        island: 1,
        at: { x: fixedFromFloat(18), y: fixedFromFloat(12) },
        radius: fixedFromFloat(4),
        affected: [3],
      },
      {
        tick: 13,
        type: 'perfectWard',
        defender: 1,
        island: 1,
        structure: 5,
        at: { x: fixedFromFloat(20), y: fixedFromFloat(20) },
        refundedAether: 35,
        knockedBack: [1],
      },
      {
        tick: 14,
        type: 'bossPhaseShift',
        boss: 99,
        bossId: 'solarWyrm',
        island: 1,
        phase: 2,
        weakPointExposed: false,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
      },
      {
        tick: 15,
        type: 'chainTopple',
        fromStructure: 7,
        toStructure: 8,
        island: 1,
        at: { x: fixedFromFloat(16), y: fixedFromFloat(16) },
        direction: angleFromRadians(0.5),
      },
      {
        tick: 16,
        type: 'rimCrumble',
        crumble: 201,
        island: 1,
        at: { x: fixedFromFloat(4), y: fixedFromFloat(22) },
        radius: fixedFromFloat(2.5),
      },
      {
        tick: 17,
        type: 'rallyFlareUsed',
        player: 0,
        raid: 1,
        island: 1,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(25) },
        target: null,
      },
      {
        tick: 18,
        type: 'biomeHazardPulse',
        hazard: 301,
        kind: 'lightningConduit',
        island: 1,
        at: { x: fixedFromFloat(18), y: fixedFromFloat(18) },
        radius: fixedFromFloat(3.5),
        direction: null,
      },
      {
        tick: 19,
        type: 'worldEventTriggered',
        eventId: 401,
        kind: 'starheartMeteor',
        island: 1,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(18) },
        claimedBy: null,
        renownReward: 2,
      },
      {
        tick: 20,
        type: 'relicDrafted',
        player: 0,
        relicId: 'skywindSails',
        stage: 2,
      },
    ];

    for (const ev of events) fx.onEvent(ev);
    fx.update(0.3);

    expect(refraction.ringCount).toBeGreaterThanOrEqual(10);
    expect(refraction.domeCount).toBeGreaterThanOrEqual(7);
    expect(strokes.length).toBeGreaterThanOrEqual(3);
    expect(debrisFalls.some((d) => d.structureType === 'rimCrumble')).toBe(true);
    expect(jolts.length).toBeGreaterThan(0);

    // Reduced Motion suppresses camera jolts and softens flashLight intensity.
    jolts.length = 0;
    flashLights.length = 0;
    fx.setReducedMotion(true);
    expect(fx.reducedMotion).toBe(true);
    fx.onEvent({
      tick: 25,
      type: 'perfectWard',
      defender: 1,
      island: 1,
      structure: 5,
      at: { x: fixedFromFloat(20), y: fixedFromFloat(20) },
      refundedAether: 35,
      knockedBack: [1],
    });
    expect(jolts).toHaveLength(0);
    expect(flashLights).toHaveLength(1);
    expect(flashLights[0]?.intensity ?? 99).toBeLessThan(15);

    refraction.dispose();
  });
});
