import { beforeAll, describe, expect, it } from 'vitest';
import { seededRandom } from '../noise.ts';
import { planFall, type Fall, type Piece } from './debris-plan.ts';
import { DebrisWorld, loadPhysics } from './debris-world.ts';

const HOUSE: Fall = { x: 30, z: 30, width: 3, depth: 3, height: 3, topple: null, wall: false };

/** A stone let go a little above a spot, with no speed of its own. */
function stone(x: number, y: number, z: number): Piece {
  const still = { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, yaw: 0 };
  return { kind: 'stone', after: 0, x, y, z, sx: 0.3, sy: 0.3, sz: 0.3, ...still };
}

/** Runs the physics for some seconds, a sixtieth at a time. */
function run(world: DebrisWorld, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) world.step(1 / 60);
}

describe('the physics that tumbles rubble', () => {
  let rapier: Awaited<ReturnType<typeof loadPhysics>>;
  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const newWorld = (most = 64): DebrisWorld => {
    const world = new DebrisWorld(rapier, most);
    world.setGround(30, 30, 26);
    return world;
  };

  it('brings a building’s rubble to rest on the ground', () => {
    const world = newWorld();
    for (const piece of planFall(HOUSE, seededRandom(3), 64)) world.add(piece);
    const thrown = world.count;
    expect(thrown).toBeGreaterThan(10);
    run(world, 2.4);
    expect(world.count).toBe(thrown);
    for (let slot = 0; slot < world.most; slot++) {
      if (!world.alive(slot)) continue;
      const y = world.pose[slot * 7 + 1] ?? 0;
      // Lying on the ground: no lower than half its thinnest side, and not in the air.
      expect(y).toBeGreaterThan(0.01);
      expect(y).toBeLessThan(0.7);
      // And not far from where the building stood.
      const x = world.pose[slot * 7] ?? 0;
      const z = world.pose[slot * 7 + 2] ?? 0;
      expect(Math.hypot(x - HOUSE.x, z - HOUSE.z)).toBeLessThan(9);
    }
    world.dispose();
  });

  it('lets the rubble lie a while, then sinks it away', () => {
    const world = newWorld();
    world.add(stone(30, 1, 30));
    run(world, 2);
    expect(world.count).toBe(1);
    expect(world.shows[0]).toBe(1);
    run(world, 5);
    // By now it has sunk, or is nearly gone.
    run(world, 2);
    expect(world.count).toBe(0);
    expect(world.alive(0)).toBe(false);
    world.dispose();
  });

  it('drops a piece that goes over the rim into the clouds', () => {
    const world = newWorld();
    world.add(stone(30 + 27, 1, 30));
    run(world, 1);
    expect(world.pose[1]).toBeLessThan(-3);
    run(world, 3);
    expect(world.count).toBe(0);
    world.dispose();
  });

  it('bounces rubble off a building that still stands', () => {
    const world = newWorld();
    world.setObstacles([{ x: 33, z: 30, width: 2, depth: 2, height: 3 }]);
    // Thrown east, straight at the building two tiles away.
    world.add({ ...stone(30, 0.6, 30), vx: 7, vy: 2 });
    run(world, 2);
    const x = world.pose[0] ?? 0;
    // It never got through to the far side. The near wall is at about 32.1.
    expect(x).toBeLessThan(32.2);
    world.dispose();
  });

  it('makes room for new rubble by letting the oldest go', () => {
    const world = newWorld(4);
    for (let i = 0; i < 4; i++) {
      world.add(stone(28 + i, 1, 30));
      run(world, 0.2);
    }
    expect(world.count).toBe(4);
    world.add(stone(30, 1, 33));
    expect(world.count).toBe(4);
    // The first one thrown, in the first slot, was the one that made way.
    expect(world.pose[2]).toBeCloseTo(33, 5);
    world.dispose();
  });

  it('keeps to a lower limit without clearing anything away', () => {
    const world = newWorld(8);
    for (let i = 0; i < 6; i++) {
      world.add(stone(27 + i, 1, 30));
      run(world, 0.1);
    }
    world.limit = 3;
    expect(world.count).toBe(6);
    // The next piece sends the oldest away until there is room under the limit.
    world.add(stone(30, 1, 33));
    expect(world.count).toBe(3);
    world.limit = 100;
    expect(world.limit).toBe(8);
    world.dispose();
  });

  it('costs nothing while there is no rubble', () => {
    const world = newWorld();
    run(world, 1);
    expect(world.count).toBe(0);
    world.clear();
    world.dispose();
  });
});
