/**
 * The way home for a garrison troop when a raid ends.
 *
 * The simulation takes a defender off the island the moment the raid is over.
 * What is drawn walks back to the Garrison Hall it came out of: round the
 * buildings and walls that stand in its way, to the doorstep, and in through
 * the door. Raiders are different. They are plucked into the sky.
 *
 * The way is found on the island's tiles, the way the simulation finds one:
 * a standing structure fills the tiles it covers, and the troop goes round.
 * Where there is no way round, because the hall is walled in, it takes the
 * plain way and only goes round the hall itself.
 *
 * In the hall's own directions, `ahead` is how far a spot is out of the front
 * of the hall from its middle, and `across` is how far it is to the side.
 */
import type { Facing } from '@shattersky/protocol';

/** A Garrison Hall as a troop on its way home sees it. */
export interface Hall {
  /** The structure it is. */
  readonly id: number;
  /** Its middle on the ground. */
  readonly x: number;
  readonly z: number;
  /** The level direction its door faces. */
  readonly frontX: number;
  readonly frontZ: number;
  /** Half its size from back to front, and from side to side. */
  readonly halfDepth: number;
  readonly halfWidth: number;
}

/** A spot on the ground. */
export interface Spot {
  readonly x: number;
  readonly z: number;
}

/** How far from the walls a troop keeps as it goes round the hall, in tiles. */
const BERTH = 0.6;
/** How far outside the door it lines up before it goes in. */
const DOORSTEP = 0.45;
/** How deep into the hall it is drawn before it is gone, as a share of the way to the middle. */
const DEEP = 0.7;
/** Half the width of the doorway, in tiles. */
const DOOR_HALF = 0.3;

/** The way out of each side a structure can face: east, north, west, south. */
const FRONTS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

/**
 * The hall that stands on a tile. `tile` is its south-west corner, and
 * `footprint` its size in the game data, before it is turned to face north or
 * south.
 */
export function hallAt(
  id: number,
  tile: { readonly tx: number; readonly ty: number },
  facing: Facing,
  footprint: { readonly w: number; readonly h: number },
): Hall {
  const turned = facing === 1 || facing === 3;
  const width = turned ? footprint.h : footprint.w;
  const depth = turned ? footprint.w : footprint.h;
  const [frontX, frontZ] = FRONTS[facing];
  return {
    id,
    x: tile.tx + width / 2,
    z: tile.ty + depth / 2,
    frontX,
    frontZ,
    // The data's width runs from back to front, whichever way the hall is turned.
    halfDepth: footprint.w / 2,
    halfWidth: footprint.h / 2,
  };
}

/** How far a spot is out of the front of the hall, and how far to the side. */
function seenFrom(hall: Hall, x: number, z: number): { ahead: number; across: number } {
  const dx = x - hall.x;
  const dz = z - hall.z;
  return {
    ahead: dx * hall.frontX + dz * hall.frontZ,
    across: dz * hall.frontX - dx * hall.frontZ,
  };
}

/** A spot given in the hall's own directions, on the ground. */
function spot(hall: Hall, ahead: number, across: number): Spot {
  return {
    x: hall.x + ahead * hall.frontX - across * hall.frontZ,
    z: hall.z + ahead * hall.frontZ + across * hall.frontX,
  };
}

/**
 * The doorstep, and the spot inside the hall where a troop is gone. `lane`
 * runs from -1 to 1: how far to one side of the doorway a troop goes in, so
 * that a squad does not walk in on one line.
 */
function doorOf(hall: Hall, lane: number): { doorstep: Spot; gone: Spot } {
  return {
    doorstep: spot(hall, hall.halfDepth + DOORSTEP, lane * DOOR_HALF),
    gone: spot(hall, hall.halfDepth * (1 - DEEP), lane * DOOR_HALF * 0.5),
  };
}

/**
 * The plain way in, which minds nothing but the hall itself: from behind it
 * rounds a back corner and then a front one, from the side a front corner,
 * and from the front it goes straight to the doorstep.
 */
function plainRoute(hall: Hall, x: number, z: number, lane: number): Spot[] {
  const { ahead, across } = seenFrom(hall, x, z);
  const side = across < 0 ? -1 : 1;
  const beside = Math.abs(across) > hall.halfWidth;
  const { doorstep, gone } = doorOf(hall, lane);
  const frontCorner = spot(hall, hall.halfDepth + BERTH, side * (hall.halfWidth + BERTH));
  // In front of the hall, and not so close beside its front corner as to brush it.
  if (ahead > hall.halfDepth && (!beside || ahead >= hall.halfDepth + DOORSTEP)) {
    return [doorstep, gone];
  }
  if (beside) return [frontCorner, doorstep, gone];
  if (ahead < -hall.halfDepth) {
    const backCorner = spot(hall, -hall.halfDepth - BERTH, side * (hall.halfWidth + BERTH));
    return [backCorner, frontCorner, doorstep, gone];
  }
  // Already within its walls, which a troop should never be. It is as good as home.
  return [gone];
}

// ---------------------------------------------------------------------------
// Round what is built
// ---------------------------------------------------------------------------

/** A piece of ground that is built on: its south-west corner and its size, in tiles. */
export interface Plot {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

/** The island's ground as tiles. Tile (tx, tz) is at index `tz * size + tx`. */
export interface Ground {
  /** The island is `size` by `size` tiles. */
  readonly size: number;
  /** For each tile, 1 when a troop cannot walk on it: it is built on, or past the rim. */
  readonly shut: Uint8Array;
}

/** The way to a hall's door from anywhere on the island. */
export interface WayToDoor {
  readonly ground: Ground;
  /**
   * For each tile, the tile to step to next on the shortest way to the
   * doorstep. The doorstep's own tile holds itself, and a tile with no way
   * holds -1.
   */
  readonly next: Int32Array;
}

/** How far from what is built a troop keeps when it cuts a corner, in tiles. */
const ELBOW = 0.3;
/** How many tiles ahead along its way a troop looks for a spot it can walk straight to. */
const LOOK_AHEAD = 16;
/** The eight tiles round a tile. */
const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * The island's ground with everything that stands on it. `plots` are the
 * footprints a troop of the island's own side must go round. A tile wholly
 * past the rim is shut too, so that no troop walks home across the sky.
 */
export function groundOf(
  size: number,
  centreX: number,
  centreZ: number,
  rimRadius: number,
  plots: Iterable<Plot>,
): Ground {
  const shut = new Uint8Array(size * size);
  for (let tz = 0; tz < size; tz++) {
    for (let tx = 0; tx < size; tx++) {
      // The point of the tile nearest the middle of the island.
      const nearX = Math.min(tx + 1, Math.max(tx, centreX));
      const nearZ = Math.min(tz + 1, Math.max(tz, centreZ));
      if (Math.hypot(nearX - centreX, nearZ - centreZ) > rimRadius) shut[tz * size + tx] = 1;
    }
  }
  for (const plot of plots) {
    for (let tz = plot.z; tz < plot.z + plot.depth; tz++) {
      for (let tx = plot.x; tx < plot.x + plot.width; tx++) {
        if (tx >= 0 && tz >= 0 && tx < size && tz < size) shut[tz * size + tx] = 1;
      }
    }
  }
  return { size, shut };
}

/** Whether a spot is on a tile no troop can walk on. Off the grid counts as shut. */
function shutAt(ground: Ground, x: number, z: number): boolean {
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (tx < 0 || tz < 0 || tx >= ground.size || tz >= ground.size) return true;
  return ground.shut[tz * ground.size + tx] === 1;
}

/**
 * Works out the way to a hall's door from every tile of the island. Null
 * when the doorstep itself is built on, so that there is no way in at all.
 */
export function wayToDoor(ground: Ground, hall: Hall): WayToDoor | null {
  const { size, shut } = ground;
  const { doorstep } = doorOf(hall, 0);
  if (shutAt(ground, doorstep.x, doorstep.z)) return null;
  const door = Math.floor(doorstep.z) * size + Math.floor(doorstep.x);
  const FAR = 0x7fffffff;
  const cost = new Int32Array(size * size).fill(FAR);
  const next = new Int32Array(size * size).fill(-1);
  cost[door] = 0;
  next[door] = door;
  // Spreads out from the door, tile by tile. A step to the side costs 10 and
  // a step cornerwise 14, so that the way found is short as the crow flies.
  // The list grows as it is walked: each tile reached is looked at in its turn.
  const queue = [door];
  for (const tile of queue) {
    const tx = tile % size;
    const tz = (tile - tx) / size;
    const here = cost[tile] ?? FAR;
    for (const [dx, dz] of AROUND) {
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const neighbour = nz * size + nx;
      if (shut[neighbour] === 1) continue;
      const cornerwise = dx !== 0 && dz !== 0;
      // No squeezing between two buildings that touch at their corners.
      if (cornerwise && (shut[tz * size + nx] === 1 || shut[nz * size + tx] === 1)) continue;
      const reach = here + (cornerwise ? 14 : 10);
      if (reach >= (cost[neighbour] ?? FAR)) continue;
      cost[neighbour] = reach;
      next[neighbour] = tile;
      queue.push(neighbour);
    }
  }
  return { ground, next };
}

/** Whether a troop can walk straight from one spot to another with elbow room on both sides. */
function clearBetween(ground: Ground, ax: number, az: number, bx: number, bz: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
  for (let step = 1; step <= steps; step++) {
    const x = ax + ((bx - ax) * step) / steps;
    const z = az + ((bz - az) * step) / steps;
    if (
      shutAt(ground, x - ELBOW, z - ELBOW) ||
      shutAt(ground, x + ELBOW, z - ELBOW) ||
      shutAt(ground, x - ELBOW, z + ELBOW) ||
      shutAt(ground, x + ELBOW, z + ELBOW)
    ) {
      return false;
    }
  }
  return true;
}

/** The way round what is built, or null when there is none from this spot. */
function routeRound(hall: Hall, x: number, z: number, way: WayToDoor, lane: number): Spot[] | null {
  const { ground, next } = way;
  const size = ground.size;
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (tx < 0 || tz < 0 || tx >= size || tz >= size) return null;
  let tile = tz * size + tx;
  if ((next[tile] ?? -1) < 0) return null;
  const { doorstep, gone } = doorOf(hall, lane);

  // The middle of each tile along the way, with the doorstep in place of the last.
  const stops: Spot[] = [];
  for (let guard = 0; guard < size * size; guard++) {
    const ahead = next[tile] ?? -1;
    if (ahead < 0 || ahead === tile) break;
    tile = ahead;
    const stopX = tile % size;
    stops.push({ x: stopX + 0.5, z: (tile - stopX) / size + 0.5 });
  }
  stops.pop();
  stops.push(doorstep);

  // It walks straight to the furthest stop it can see, and so cuts across
  // open ground and swings round corners, where the tiles alone would zigzag.
  const route: Spot[] = [];
  let fromX = x;
  let fromZ = z;
  let at = 0;
  while (at < stops.length) {
    let reach = at;
    for (let far = Math.min(stops.length - 1, at + LOOK_AHEAD); far > at; far--) {
      const stop = stops[far];
      if (stop !== undefined && clearBetween(ground, fromX, fromZ, stop.x, stop.z)) {
        reach = far;
        break;
      }
    }
    const stop = stops[reach];
    if (stop === undefined) break;
    route.push(stop);
    fromX = stop.x;
    fromZ = stop.z;
    at = reach + 1;
  }
  route.push(gone);
  return route;
}

/**
 * The spots a troop walks through, in order, on its way into the hall. The
 * last is inside the hall, where it is gone, and the one before it is the
 * doorstep. With `way` it goes round everything that is built. Without, or
 * where there is no way round, it goes round the hall alone. `lane` runs from
 * -1 to 1 and says which side of the doorway it goes in by.
 */
export function routeHome(
  hall: Hall,
  x: number,
  z: number,
  way: WayToDoor | null = null,
  lane = 0,
): Spot[] {
  const round = way === null ? null : routeRound(hall, x, z, way, lane);
  return round ?? plainRoute(hall, x, z, lane);
}

/** How long a walk is from a spot through every spot of a route, in tiles. */
export function wayAlong(route: readonly Spot[], x: number, z: number): number {
  let way = 0;
  let fromX = x;
  let fromZ = z;
  for (const next of route) {
    way += Math.hypot(next.x - fromX, next.z - fromZ);
    fromX = next.x;
    fromZ = next.z;
  }
  return way;
}

/**
 * How far in through the door a troop is: 0 on the doorstep or outside, 1
 * where it is deep enough in the hall to be gone.
 */
export function wayIn(hall: Hall, x: number, z: number): number {
  const { ahead } = seenFrom(hall, x, z);
  const from = hall.halfDepth + DOORSTEP;
  const to = hall.halfDepth * (1 - DEEP);
  return Math.min(1, Math.max(0, (from - ahead) / (from - to)));
}
