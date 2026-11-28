import type { Facing } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  groundOf,
  hallAt,
  routeHome,
  wayAlong,
  wayIn,
  wayToDoor,
  type Ground,
  type Hall,
  type Plot,
  type Spot,
} from './homecoming.ts';

const FOOTPRINT = { w: 3, h: 3 };
const FACINGS: readonly Facing[] = [0, 1, 2, 3];

/** Every twentieth of a tile along a route, from where the troop starts. */
function along(route: readonly Spot[], fromX: number, fromZ: number): Spot[] {
  const path: Spot[] = [{ x: fromX, z: fromZ }];
  let x = fromX;
  let z = fromZ;
  for (const next of route) {
    const apart = Math.hypot(next.x - x, next.z - z);
    const steps = Math.max(1, Math.ceil(apart / 0.05));
    for (let step = 1; step <= steps; step++) {
      const share = step / steps;
      path.push({ x: x + (next.x - x) * share, z: z + (next.z - z) * share });
    }
    x = next.x;
    z = next.z;
  }
  return path;
}

/** Every twentieth of a tile along a troop's plain walk home. */
function walk(hall: Hall, fromX: number, fromZ: number): Spot[] {
  return along(routeHome(hall, fromX, fromZ), fromX, fromZ);
}

/** Whether a spot is within the hall's walls. */
function within(hall: Hall, x: number, z: number): boolean {
  // The hall here is square, so its walls are the same whichever way it faces.
  return Math.abs(x - hall.x) < hall.halfDepth && Math.abs(z - hall.z) < hall.halfWidth;
}

describe('where a Garrison Hall stands', () => {
  it('has its middle over the middle of its tiles', () => {
    const hall = hallAt(7, { tx: 10, ty: 20 }, 0, { w: 4, h: 2 });
    expect(hall).toMatchObject({ id: 7, x: 12, z: 21, halfDepth: 2, halfWidth: 1 });
  });

  it('is turned a quarter when it faces north or south', () => {
    const hall = hallAt(7, { tx: 10, ty: 20 }, 1, { w: 4, h: 2 });
    expect(hall).toMatchObject({ x: 11, z: 22, frontX: 0, frontZ: 1, halfDepth: 2, halfWidth: 1 });
  });

  it('faces east, north, west and south in turn', () => {
    const fronts = FACINGS.map((facing) => {
      const hall = hallAt(1, { tx: 0, ty: 0 }, facing, FOOTPRINT);
      return [hall.frontX, hall.frontZ];
    });
    expect(fronts).toEqual([
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]);
  });
});

describe('a garrison troop’s way home', () => {
  it('goes to the doorstep from in front, and in from there', () => {
    const hall = hallAt(1, { tx: 10, ty: 10 }, 0, FOOTPRINT);
    const route = routeHome(hall, 18, 13);
    expect(route).toHaveLength(2);
    expect(route[0]?.x).toBeCloseTo(13.45, 6);
    expect(route[0]?.z).toBeCloseTo(11.5, 6);
    // The last spot is inside, on the line from the door to the middle.
    expect(route[1]?.x).toBeGreaterThan(11.5);
    expect(route[1]?.x).toBeLessThan(13);
    expect(route[1]?.z).toBeCloseTo(11.5, 6);
  });

  it('rounds one corner from beside the hall, and two from behind it', () => {
    const hall = hallAt(1, { tx: 10, ty: 10 }, 0, FOOTPRINT);
    expect(routeHome(hall, 11.5, 16)).toHaveLength(3);
    expect(routeHome(hall, 5, 12)).toHaveLength(4);
    // It takes the nearer side.
    expect(routeHome(hall, 5, 12)[0]?.z).toBeGreaterThan(13);
    expect(routeHome(hall, 5, 11)[0]?.z).toBeLessThan(10);
  });

  it('comes in through the front from every side, whichever way the hall faces', () => {
    for (const facing of FACINGS) {
      const hall = hallAt(1, { tx: 10, ty: 10 }, facing, FOOTPRINT);
      for (let turn = 0; turn < 48; turn++) {
        const angle = (turn / 48) * Math.PI * 2;
        for (const reach of [2.2, 2.6, 5, 11]) {
          const fromX = hall.x + Math.cos(angle) * reach;
          const fromZ = hall.z + Math.sin(angle) * reach;
          const path = walk(hall, fromX, fromZ);
          // It crosses into the hall once, and that is over the middle of the front edge.
          const entry = path.findIndex((at) => within(hall, at.x, at.z));
          expect(entry).toBeGreaterThan(0);
          const before = path[entry - 1];
          if (before === undefined) throw new Error('No step before the door.');
          const ahead = (before.x - hall.x) * hall.frontX + (before.z - hall.z) * hall.frontZ;
          const across = (before.z - hall.z) * hall.frontX - (before.x - hall.x) * hall.frontZ;
          expect(ahead).toBeGreaterThanOrEqual(hall.halfDepth - 1e-9);
          expect(Math.abs(across)).toBeLessThan(1e-6);
          for (const at of path.slice(entry)) expect(within(hall, at.x, at.z)).toBe(true);
          // Its last step is where it is gone.
          const last = path[path.length - 1];
          if (last === undefined) throw new Error('No path.');
          expect(wayIn(hall, last.x, last.z)).toBeCloseTo(1, 6);
        }
      }
    }
  });

  it('is a longer walk from behind the hall than from the same distance in front', () => {
    const hall = hallAt(1, { tx: 10, ty: 10 }, 0, FOOTPRINT);
    const front = wayAlong(routeHome(hall, hall.x + 6, hall.z), hall.x + 6, hall.z);
    const behind = wayAlong(routeHome(hall, hall.x - 6, hall.z), hall.x - 6, hall.z);
    expect(front).toBeCloseTo(6 - 0.45, 6);
    expect(behind).toBeGreaterThan(front + 4);
  });

  it('is gone once it is deep inside, and not before', () => {
    const hall = hallAt(1, { tx: 10, ty: 10 }, 0, FOOTPRINT);
    expect(wayIn(hall, hall.x + 3, hall.z)).toBe(0);
    expect(wayIn(hall, hall.x + 1.2, hall.z)).toBeGreaterThan(0);
    expect(wayIn(hall, hall.x + 1.2, hall.z)).toBeLessThan(1);
    expect(wayIn(hall, hall.x, hall.z)).toBe(1);
  });
});

describe('the way home round what is built', () => {
  // An island 40 tiles across, with the hall in the middle facing east.
  const SIZE = 40;
  const HALL_PLOT: Plot = { x: 18, z: 18, width: 3, depth: 3 };
  const hall = hallAt(1, { tx: 18, ty: 18 }, 0, FOOTPRINT);
  const ground = (plots: Plot[]): Ground => groundOf(SIZE, 20, 20, 19, [HALL_PLOT, ...plots]);
  /** A run of wall, one tile thick. */
  const wall = (x: number, z: number, width: number, depth: number): Plot => {
    return { x, z, width, depth };
  };
  const onShut = (land: Ground, at: Spot): boolean => {
    const tx = Math.floor(at.x);
    const tz = Math.floor(at.z);
    return land.shut[tz * land.size + tx] === 1;
  };

  it('shuts the tiles that are built on and the tiles past the rim', () => {
    const land = ground([wall(30, 10, 1, 4)]);
    expect(onShut(land, { x: 30.5, z: 12.5 })).toBe(true);
    expect(onShut(land, { x: 19.5, z: 19.5 })).toBe(true);
    expect(onShut(land, { x: 25.5, z: 19.5 })).toBe(false);
    // The corner of the grid is far past the rim. A tile the rim crosses is open.
    expect(onShut(land, { x: 0.5, z: 0.5 })).toBe(true);
    expect(onShut(land, { x: 1.5, z: 19.5 })).toBe(false);
  });

  it('walks straight to the doorstep over open ground', () => {
    const land = ground([]);
    const way = wayToDoor(land, hall);
    const route = routeHome(hall, 30.3, 24.6, way);
    expect(route).toHaveLength(2);
    expect(route[0]?.x).toBeCloseTo(21.45, 6);
    expect(route[0]?.z).toBeCloseTo(19.5, 6);
  });

  it('goes round a wall that stands between the troop and the door', () => {
    // A wall across the front of the hall, four tiles out, with the troop beyond it.
    const land = ground([wall(25, 14, 1, 11)]);
    const way = wayToDoor(land, hall);
    const route = routeHome(hall, 31.5, 19.5, way);
    expect(route.length).toBeGreaterThan(2);
    const path = along(route.slice(0, -1), 31.5, 19.5);
    for (const at of path) expect(onShut(land, at)).toBe(false);
    // It is a longer walk than the straight one, and ends on the doorstep.
    expect(wayAlong(route, 31.5, 19.5)).toBeGreaterThan(
      wayAlong(routeHome(hall, 31.5, 19.5), 31.5, 19.5) + 2,
    );
    const doorstep = route[route.length - 2];
    expect(doorstep?.x).toBeCloseTo(21.45, 6);
    expect(doorstep?.z).toBeCloseTo(19.5, 6);
  });

  it('never steps on a built tile, from anywhere among scattered buildings', () => {
    const land = ground([
      wall(24, 16, 2, 2),
      wall(23, 21, 3, 3),
      wall(14, 14, 2, 2),
      wall(12, 20, 3, 2),
      wall(18, 24, 4, 1),
      wall(18, 13, 1, 3),
      wall(27, 19, 1, 1),
    ]);
    const way = wayToDoor(land, hall);
    let walks = 0;
    for (let tz = 2; tz < SIZE - 2; tz += 1) {
      for (let tx = 2; tx < SIZE - 2; tx += 1) {
        const fromX = tx + 0.37;
        const fromZ = tz + 0.61;
        if (onShut(land, { x: fromX, z: fromZ })) continue;
        const route = routeHome(hall, fromX, fromZ, way);
        for (const at of along(route.slice(0, -1), fromX, fromZ)) {
          expect(onShut(land, at)).toBe(false);
        }
        walks += 1;
      }
    }
    expect(walks).toBeGreaterThan(800);
  });

  it('takes the plain way when the door is built in', () => {
    const land = ground([wall(21, 19, 1, 1)]);
    expect(wayToDoor(land, hall)).toBeNull();
    expect(routeHome(hall, 30, 19.5, wayToDoor(land, hall))).toEqual(routeHome(hall, 30, 19.5));
  });

  it('takes the plain way from a spot that is walled off from the door', () => {
    // A ring of wall round the hall, two tiles out, with no gap.
    const ring = [wall(15, 15, 9, 1), wall(15, 23, 9, 1), wall(15, 16, 1, 7), wall(23, 16, 1, 7)];
    const land = ground(ring);
    const way = wayToDoor(land, hall);
    expect(way).not.toBeNull();
    expect(routeHome(hall, 30, 19.5, way)).toEqual(routeHome(hall, 30, 19.5));
    // Inside the ring there is a way.
    const inside = routeHome(hall, 16.5, 19.5, way);
    for (const at of along(inside.slice(0, -1), 16.5, 19.5)) expect(onShut(land, at)).toBe(false);
  });
});
