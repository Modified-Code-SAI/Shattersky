/**
 * Finding the way across an island.
 *
 * The island is a grid of tiles. A standing structure blocks the tiles it
 * covers. There is one routing rule for every unit: take the route that costs
 * the least time, where a structure in the way can be crossed at the cost of
 * the time it takes to break it. That one rule gives the behaviour the genre
 * is known for. Troops walk around a short wall and break through a long one.
 *
 * A route map (a "field") holds, for every tile, how long it takes to get
 * within reach of one goal and which tile to step to next. Units of the same
 * kind heading for the same goal share one map, so hundreds of units find
 * their way at almost no cost.
 *
 * Nothing here is part of the state. A map depends only on the island's
 * layout and on the unit type, and the island's `navRevision` goes up whenever
 * the layout changes in a way that matters. So a map can be thrown away and
 * worked out again at any moment with the same result, which keeps a restored
 * snapshot in step with the original.
 */
import { STRUCTURE_CATEGORIES, type AttackDef } from '@shattersky/data';
import { FIXED_ONE, fixedFromMilli, type Fixed } from '@shattersky/protocol';
import type { Ctx } from './context.ts';
import * as fx from './fx.ts';
import { footprintOf, type Rect } from './geometry.ts';
import type { SimStructure } from './state.ts';
import { isTileWalkableInTopology } from './topologies.ts';

const ONE: number = FIXED_ONE;
const HALF = ONE / 2;

/** The cost of a tile from which the goal cannot be reached. */
const NO_WAY = 0x7fffffff;
/** Costs are capped so that a sum of them always fits in a whole number of 32 bits. */
const COST_CAP = 50_000_000;

/** How many steps along a route a unit looks ahead for a spot it can walk straight to. */
const LOOK_AHEAD = 12;
/** Route maps kept per island before the lot is dropped. */
const MAX_FIELDS = 512;

/**
 * No unit pushes against structures with a body wider than this, so that even
 * the biggest fits through a gap one tile wide.
 */
export const MAX_BODY = fixedFromMilli(450);

/** Raiders are stopped by gates. The island's own side walks through them. */
export type Side = 'raider' | 'defender';

/** The island as tiles, as of one `navRevision`. */
export interface NavGrid {
  /** The island is `size` by `size` tiles. Tile (tx, ty) is at index `ty * size + tx`. */
  readonly size: number;
  /** The `navRevision` this was built for. */
  revision: number;
  /** For each tile, 1 when any of it lies within the rim. */
  readonly inside: Uint8Array;
  /** For each tile, the id of the standing structure that covers it, or 0. */
  readonly blocker: Int32Array;
  /** For each tile, 1 when its blocker lets the island's own side through. */
  readonly gate: Uint8Array;
  /** For each blocked tile, the hit points to get through, rounded up to a quarter. */
  readonly toughness: Int32Array;
  /** For each blocked tile, where its structure's category is in `STRUCTURE_CATEGORIES`. */
  readonly category: Uint8Array;
  readonly fields: Map<string, Field>;
  /** Recycled field buffers to avoid per-rebuild Int32Array allocations during heavy combat. */
  readonly fieldPool: Field[];
  /** Working space for building a field. */
  readonly heapCost: Int32Array;
  readonly heapTile: Int32Array;
}

/** A route map for one goal and one kind of mover. */
export interface Field {
  /** For each tile, the milliseconds it takes to get within reach of the goal. */
  readonly cost: Int32Array;
  /** For each tile, the tile to step to next. -1 where the goal is in reach or there is no way. */
  readonly next: Int32Array;
}

/** Everything about a unit type that a route depends on. */
export interface Mover {
  /** Names the mover. Two movers with the same key share their route maps. */
  readonly key: string;
  readonly side: Side;
  /** Milliseconds to walk one tile. */
  readonly tileMs: number;
  /** What it breaks things with. Undefined when it cannot break anything. */
  readonly attack: AttackDef | undefined;
  readonly damage: number;
  /** How many of its kind land together and share the work of breaking through. */
  readonly squadSize: number;
  /** How close its centre has to come to a target's edge to attack: its radius plus its range. */
  readonly reach: Fixed;
  /** Half the room it needs to walk past a structure: its radius, or `MAX_BODY` if that is less. */
  readonly width: Fixed;
  /** True when walls fall as it walks into them, so that a wall costs it no time. */
  readonly crushesWalls: boolean;
  /**
   * The milliseconds a leap or a blink takes it to get past a wall that stays
   * standing. 0 when it has no such way.
   */
  readonly crossWallMs: number;
}

/** Where a route leads: within reach of a structure, or to a spot. */
export type Goal =
  | {
      readonly kind: 'structure';
      /** Names the goal. */
      readonly key: string;
      readonly rect: Rect;
      /** The structure itself, whose own tiles are no place to stand. */
      readonly id: number;
    }
  | { readonly kind: 'spot'; readonly key: string; readonly x: Fixed; readonly y: Fixed };

/** The answer to "where do I go from here?". */
export interface Route {
  /**
   * `walk`: head for (x, y). `break`: the structure `obstacle` stands in the
   * way, and (x, y) is where to stand to deal with it. `arrived`: the unit is
   * as close as the map can bring it. `lost`: there is no way.
   */
  kind: 'walk' | 'break' | 'arrived' | 'lost';
  x: Fixed;
  y: Fixed;
  obstacle: number;
}

// ---------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------

/** How many hit points stand between a mover and the other side, rounded up to a quarter. */
export function toughnessOf(structure: { hp: number; maxHp: number }): number {
  return Math.ceil((quarterOf(structure) * structure.maxHp) / 4);
}

/**
 * Which quarter of its hit points a structure is in, from 1 to 4. Routes only
 * ever look at this, so they need working out again only when it changes.
 */
export function quarterOf(structure: { hp: number; maxHp: number }): number {
  if (structure.maxHp <= 0) return 1;
  return Math.max(1, Math.min(4, Math.ceil((structure.hp * 4) / structure.maxHp)));
}

/**
 * True when a structure takes up room on the ground. Rubble and traps do not,
 * and neither does a defense that lies in wait, for as long as it is hidden.
 */
function blocks(ctx: Ctx, structure: SimStructure): boolean {
  if (structure.state === 'destroyed' || structure.hidden) return false;
  return ctx.index.structure(structure.type)?.category !== 'trap';
}

function newGrid(ctx: Ctx, islandId: number): NavGrid | undefined {
  const island = ctx.state.islands[islandId];
  if (island === undefined) return undefined;
  const size = island.sizeTiles;
  const inside = new Uint8Array(size * size);
  const rimSq = island.rimRadius * island.rimRadius;
  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      // The point of the tile nearest the middle of the island.
      const nearX = fx.clamp(island.centre.x, (tx * ONE) as Fixed, ((tx + 1) * ONE) as Fixed);
      const nearY = fx.clamp(island.centre.y, (ty * ONE) as Fixed, ((ty + 1) * ONE) as Fixed);
      const dx = nearX - island.centre.x;
      const dy = nearY - island.centre.y;
      if (dx * dx + dy * dy <= rimSq && isTileWalkableInTopology(island.topology, size, tx, ty)) {
        inside[ty * size + tx] = 1;
      }
    }
  }
  return {
    size,
    revision: -1,
    inside,
    blocker: new Int32Array(size * size),
    gate: new Uint8Array(size * size),
    toughness: new Int32Array(size * size),
    category: new Uint8Array(size * size),
    fields: new Map(),
    fieldPool: [],
    heapCost: new Int32Array(size * size * 8 + 8),
    heapTile: new Int32Array(size * size * 8 + 8),
  };
}

/** The grid of an island, brought up to date with its layout. */
export function gridOf(ctx: Ctx, islandId: number): NavGrid | undefined {
  const island = ctx.state.islands[islandId];
  if (island === undefined) return undefined;
  let grid = ctx.cache.grids[islandId];
  if (grid === undefined) {
    grid = newGrid(ctx, islandId);
    if (grid === undefined) return undefined;
    ctx.cache.grids[islandId] = grid;
  }
  if (grid.revision === island.navRevision && ctx.cache.keepRoutes) return grid;

  grid.revision = island.navRevision;
  for (const field of grid.fields.values()) {
    if (grid.fieldPool.length < MAX_FIELDS) grid.fieldPool.push(field);
  }
  grid.fields.clear();
  grid.blocker.fill(0);
  grid.gate.fill(0);
  grid.toughness.fill(0);
  grid.category.fill(0);
  const size = grid.size;
  for (const structure of ctx.state.structures) {
    if (structure.island !== islandId || !blocks(ctx, structure)) continue;
    const def = ctx.index.structure(structure.type);
    if (def === undefined) continue;
    const { w, h } = footprintOf(def, structure.facing);
    const toughness = toughnessOf(structure);
    const category = Math.max(0, STRUCTURE_CATEGORIES.indexOf(def.category));
    for (let ty = structure.tile.ty; ty < structure.tile.ty + h; ty++) {
      for (let tx = structure.tile.tx; tx < structure.tile.tx + w; tx++) {
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
        const tile = ty * size + tx;
        grid.blocker[tile] = structure.id;
        grid.gate[tile] = def.passableByOwner === true ? 1 : 0;
        grid.toughness[tile] = toughness;
        grid.category[tile] = category;
      }
    }
  }
  return grid;
}

/** The tile a point is on, kept within the grid. */
export function tileAt(grid: NavGrid, x: Fixed, y: Fixed): number {
  const last = grid.size - 1;
  const tx = Math.max(0, Math.min(last, Math.floor(x / ONE)));
  const ty = Math.max(0, Math.min(last, Math.floor(y / ONE)));
  return ty * grid.size + tx;
}

/** True when a mover of this side can walk onto a tile as it stands. */
function open(grid: NavGrid, side: Side, tile: number): boolean {
  if (grid.inside[tile] !== 1) return false;
  return grid.blocker[tile] === 0 || (side === 'defender' && grid.gate[tile] === 1);
}

function openAt(grid: NavGrid, side: Side, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.size || ty >= grid.size) return false;
  return open(grid, side, ty * grid.size + tx);
}

/**
 * The milliseconds a mover needs before it can stand on a tile: nothing for
 * open ground, the time to break what is there otherwise. -1 when it never can.
 */
function entryMs(grid: NavGrid, mover: Mover, tile: number): number {
  if (grid.inside[tile] !== 1) return -1;
  if (open(grid, mover.side, tile)) return 0;
  // A leap or a blink takes it past a wall, on whichever side it fights.
  if (crossable(grid, mover, tile)) return mover.crossWallMs;
  return breakMs(grid, mover, tile);
}

/** True for a blocked tile that this mover gets past by a leap or a blink. */
function crossable(grid: NavGrid, mover: Mover, tile: number): boolean {
  return mover.crossWallMs > 0 && STRUCTURE_CATEGORIES[grid.category[tile]!] === 'wall';
}

/** The milliseconds a mover needs to break what stands on a blocked tile. -1 when it cannot. */
function breakMs(grid: NavGrid, mover: Mover, tile: number): number {
  // The island's own side does not break its own walls.
  if (mover.side === 'defender' || mover.attack === undefined || mover.damage <= 0) return -1;
  const category = STRUCTURE_CATEGORIES[grid.category[tile]!];
  if (mover.crushesWalls && category === 'wall') return 1;
  const bonus = mover.attack.bonusAgainst?.find((entry) => entry.category === category);
  const perBlow = mover.damage * mover.squadSize * (bonus?.permille ?? 1000);
  if (perBlow <= 0) return -1;
  const ms = Math.ceil((grid.toughness[tile]! * mover.attack.cooldownMs * 1000) / perBlow);
  return Math.max(1, Math.min(COST_CAP, ms));
}

/**
 * What it costs a mover to end its route on a tile. Nothing as a rule. But
 * nobody stands on a wall, so one that leaps or blinks would have to break
 * the wall after all: that is its last resort, when there is no open ground
 * to come down on within reach of the goal. -1 when the route cannot end here.
 */
function standMs(grid: NavGrid, mover: Mover, tile: number): number {
  if (entryMs(grid, mover, tile) < 0) return -1;
  if (open(grid, mover.side, tile) || !crossable(grid, mover, tile)) return 0;
  return breakMs(grid, mover, tile);
}

// ---------------------------------------------------------------------------
// Route maps
// ---------------------------------------------------------------------------

const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function heapPush(grid: NavGrid, count: number, cost: number, tile: number): number {
  const { heapCost, heapTile } = grid;
  let i = count;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heapCost[parent]! <= cost) break;
    heapCost[i] = heapCost[parent]!;
    heapTile[i] = heapTile[parent]!;
    i = parent;
  }
  heapCost[i] = cost;
  heapTile[i] = tile;
  return count + 1;
}

/** Takes the root off the heap. The caller has already read it. Returns the new count. */
function heapPop(grid: NavGrid, count: number): number {
  const { heapCost, heapTile } = grid;
  const last = count - 1;
  const cost = heapCost[last]!;
  const tile = heapTile[last]!;
  let i = 0;
  for (;;) {
    let child = i * 2 + 1;
    if (child >= last) break;
    if (child + 1 < last && heapCost[child + 1]! < heapCost[child]!) child += 1;
    if (heapCost[child]! >= cost) break;
    heapCost[i] = heapCost[child]!;
    heapTile[i] = heapTile[child]!;
    i = child;
  }
  heapCost[i] = cost;
  heapTile[i] = tile;
  return last;
}

/** Squared distance from the middle of a tile to a rectangle. */
function tileToRectSq(tx: number, ty: number, rect: Rect): number {
  const x = tx * ONE + HALF;
  const y = ty * ONE + HALF;
  const dx = x - Math.max(rect.x0, Math.min(rect.x1, x));
  const dy = y - Math.max(rect.y0, Math.min(rect.y1, y));
  return dx * dx + dy * dy;
}

function buildField(grid: NavGrid, mover: Mover, goal: Goal): Field {
  const size = grid.size;
  const pooled = grid.fieldPool.pop();
  const cost = pooled !== undefined ? pooled.cost : new Int32Array(size * size);
  const next = pooled !== undefined ? pooled.next : new Int32Array(size * size);
  cost.fill(NO_WAY);
  next.fill(-1);
  let count = 0;

  // Where the route ends: every tile from which the goal is within reach.
  if (goal.kind === 'structure') {
    // A unit must be able to stand on some tile, however short its reach.
    const reach = Math.max(mover.reach, (ONE * 3) / 4);
    const margin = Math.ceil(reach / ONE);
    const x0 = Math.max(0, Math.floor(goal.rect.x0 / ONE) - margin);
    const x1 = Math.min(size - 1, Math.floor(goal.rect.x1 / ONE) + margin);
    const y0 = Math.max(0, Math.floor(goal.rect.y0 / ONE) - margin);
    const y1 = Math.min(size - 1, Math.floor(goal.rect.y1 / ONE) + margin);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const tile = ty * size + tx;
        if (grid.blocker[tile] === goal.id) continue;
        if (tileToRectSq(tx, ty, goal.rect) > reach * reach) continue;
        const stand = standMs(grid, mover, tile);
        if (stand < 0) continue;
        cost[tile] = stand;
        count = heapPush(grid, count, stand, tile);
      }
    }
  } else {
    const tile = tileAt(grid, goal.x, goal.y);
    const stand = standMs(grid, mover, tile);
    if (stand >= 0) {
      cost[tile] = stand;
      count = heapPush(grid, count, stand, tile);
    }
  }

  const straight = Math.max(1, Math.min(COST_CAP, mover.tileMs));
  const diagonal = Math.trunc((straight * 1414) / 1000);

  // Spread outward from the goal, cheapest tile first.
  while (count > 0) {
    const here = grid.heapTile[0]!;
    const hereCost = grid.heapCost[0]!;
    count = heapPop(grid, count);
    if (hereCost > cost[here]!) continue;
    // A unit coming here first has to be able to stand here.
    const entry = entryMs(grid, mover, here);
    if (entry < 0) continue;
    const hx = here % size;
    const hy = (here - hx) / size;
    const hereOpen = entry === 0;

    for (const step of STEPS) {
      const fx0 = hx + step[0];
      const fy0 = hy + step[1];
      if (fx0 < 0 || fy0 < 0 || fx0 >= size || fy0 >= size) continue;
      const from = fy0 * size + fx0;
      if (grid.inside[from] !== 1) continue;
      let walk = straight;
      if (step[0] !== 0 && step[1] !== 0) {
        // No cutting corners, and nothing is broken into from the side.
        if (!hereOpen) continue;
        if (!openAt(grid, mover.side, fx0, hy) || !openAt(grid, mover.side, hx, fy0)) continue;
        walk = diagonal;
      }
      const total = Math.min(NO_WAY - 1, hereCost + walk + entry);
      if (total >= cost[from]!) continue;
      cost[from] = total;
      next[from] = here;
      count = heapPush(grid, count, total, from);
    }
  }
  return pooled ?? { cost, next };
}

function fieldFor(ctx: Ctx, grid: NavGrid, mover: Mover, goal: Goal): Field {
  const key = `${goal.key}|${mover.key}`;
  let field = grid.fields.get(key);
  if (field !== undefined) {
    // Move to the newest slot so frequently used routes stay cached.
    grid.fields.delete(key);
    grid.fields.set(key, field);
    return field;
  }
  if (grid.fields.size >= MAX_FIELDS) {
    const oldest = grid.fields.keys().next().value;
    if (oldest !== undefined) {
      const evicted = grid.fields.get(oldest);
      grid.fields.delete(oldest);
      if (evicted !== undefined && grid.fieldPool.length < MAX_FIELDS) {
        grid.fieldPool.push(evicted);
      }
    }
  }
  field = buildField(grid, mover, goal);
  if (ctx.cache.keepRoutes) grid.fields.set(key, field);
  return field;
}

// ---------------------------------------------------------------------------
// Asking the way
// ---------------------------------------------------------------------------

/**
 * True when nothing blocks the straight line between two points. The tile the
 * line starts on is not looked at, since the unit already stands there.
 */
export function clearLine(
  grid: NavGrid,
  side: Side,
  x0: Fixed,
  y0: Fixed,
  x1: Fixed,
  y1: Fixed,
): boolean {
  return lineOver(grid, side, x0, y0, x1, y1, false);
}

/**
 * True when a unit that leaps walls can fly the straight line between two
 * points: there is nothing under it but open ground and walls. A taller
 * structure would stop it in the air.
 */
export function clearLeap(
  grid: NavGrid,
  side: Side,
  x0: Fixed,
  y0: Fixed,
  x1: Fixed,
  y1: Fixed,
): boolean {
  return lineOver(grid, side, x0, y0, x1, y1, true);
}

/** True for a tile a line may pass over: open ground, and a wall when `walls` says so. */
function passable(grid: NavGrid, side: Side, tx: number, ty: number, walls: boolean): boolean {
  if (openAt(grid, side, tx, ty)) return true;
  if (!walls || tx < 0 || ty < 0 || tx >= grid.size || ty >= grid.size) return false;
  const tile = ty * grid.size + tx;
  return grid.inside[tile] === 1 && STRUCTURE_CATEGORIES[grid.category[tile]!] === 'wall';
}

function lineOver(
  grid: NavGrid,
  side: Side,
  x0: Fixed,
  y0: Fixed,
  x1: Fixed,
  y1: Fixed,
  walls: boolean,
): boolean {
  let tx = Math.floor(x0 / ONE);
  let ty = Math.floor(y0 / ONE);
  const endX = Math.floor(x1 / ONE);
  const endY = Math.floor(y1 / ONE);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  // How far along each axis the line still has to go to leave the tile it is on.
  let toEdgeX = stepX > 0 ? (tx + 1) * ONE - x0 : x0 - tx * ONE;
  let toEdgeY = stepY > 0 ? (ty + 1) * ONE - y0 : y0 - ty * ONE;

  for (let guard = grid.size * 2 + 2; guard > 0 && (tx !== endX || ty !== endY); guard--) {
    let crossX: boolean;
    let crossY: boolean;
    if (stepX === 0) {
      crossX = false;
      crossY = true;
    } else if (stepY === 0) {
      crossX = true;
      crossY = false;
    } else {
      // Compares toEdgeX / ax with toEdgeY / ay without dividing.
      const a = toEdgeX * ay;
      const b = toEdgeY * ax;
      crossX = a <= b;
      crossY = b <= a;
    }
    if (crossX && crossY) {
      // Straight through a corner: the tiles on both sides of it must be open.
      if (
        !passable(grid, side, tx + stepX, ty, walls) ||
        !passable(grid, side, tx, ty + stepY, walls)
      ) {
        return false;
      }
    }
    if (crossX) {
      tx += stepX;
      toEdgeX += ONE;
    }
    if (crossY) {
      ty += stepY;
      toEdgeY += ONE;
    }
    if (!passable(grid, side, tx, ty, walls)) return false;
  }
  return tx === endX && ty === endY;
}

/**
 * True when a body of half-width `width` can walk the straight line between
 * two points without brushing a structure: the line itself and one on either
 * side of it must all be clear.
 */
export function clearPath(
  grid: NavGrid,
  side: Side,
  x0: Fixed,
  y0: Fixed,
  x1: Fixed,
  y1: Fixed,
  width: Fixed,
): boolean {
  if (!clearLine(grid, side, x0, y0, x1, y1)) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = fx.length(dx as Fixed, dy as Fixed);
  if (width <= 0 || length === 0) return true;
  // A little less than the full width, so that a unit walking along a wall
  // it is pressed against still sees its way as clear.
  const half = Math.trunc((width * 7) / 8);
  const ox = (Math.trunc((-dy * half) / length) + 0) as Fixed;
  const oy = (Math.trunc((dx * half) / length) + 0) as Fixed;
  return (
    clearLine(grid, side, fx.add(x0, ox), fx.add(y0, oy), fx.add(x1, ox), fx.add(y1, oy)) &&
    clearLine(grid, side, fx.sub(x0, ox), fx.sub(y0, oy), fx.sub(x1, ox), fx.sub(y1, oy))
  );
}

/** The one `Route` object, filled in afresh by each call to `findRoute`. */
const route: Route = { kind: 'lost', x: fx.ZERO, y: fx.ZERO, obstacle: 0 };

/**
 * Says where a unit at `pos` should head to reach a goal. The answer is only
 * good until the next call: read it at once and do not keep it.
 */
export function findRoute(
  ctx: Ctx,
  grid: NavGrid,
  mover: Mover,
  goal: Goal,
  pos: { readonly x: Fixed; readonly y: Fixed },
): Readonly<Route> {
  const field = fieldFor(ctx, grid, mover, goal);
  const size = grid.size;
  let here = tileAt(grid, pos.x, pos.y);
  route.kind = 'lost';
  route.x = pos.x;
  route.y = pos.y;
  route.obstacle = 0;
  if (field.cost[here] === NO_WAY) return route;
  if (field.next[here]! < 0) {
    route.kind = 'arrived';
    return route;
  }

  // Follow the map and aim for the furthest tile that can be walked to in a
  // straight line, so units cut across open ground instead of zigzagging.
  // The line has to be wide enough for the unit's body, so that it swings
  // round a corner instead of grinding along it.
  for (let i = 0; i < LOOK_AHEAD; i++) {
    const ahead = field.next[here]!;
    if (ahead < 0) break;
    const tx = ahead % size;
    const ty = (ahead - tx) / size;
    if (!open(grid, mover.side, ahead)) {
      // The cheapest way is through this structure.
      route.kind = 'break';
      route.obstacle = grid.blocker[ahead]!;
      return route;
    }
    const x = (tx * ONE + HALF) as Fixed;
    const y = (ty * ONE + HALF) as Fixed;
    // The first step is always safe: the map never cuts a corner.
    if (i > 0 && !clearPath(grid, mover.side, pos.x, pos.y, x, y, mover.width)) break;
    route.kind = 'walk';
    route.x = x;
    route.y = y;
    here = ahead;
  }
  return route;
}

/** Where a leap or a blink sets off, and where it comes down. */
export interface Crossing {
  fromX: Fixed;
  fromY: Fixed;
  toX: Fixed;
  toY: Fixed;
}

/** The one `Crossing` object, filled in afresh by each call to `findCrossing`. */
const crossing: Crossing = { fromX: fx.ZERO, fromY: fx.ZERO, toX: fx.ZERO, toY: fx.ZERO };

/**
 * For a mover that gets past walls without breaking them, when its route
 * runs into one: the middle of the last open tile before the walls, and the
 * middle of the first open tile beyond them. Undefined when something other
 * than a wall is in the way, or when there is no open ground beyond. A leap
 * (`flies`) goes in a straight line, so for one there must be nothing but
 * walls and open ground under that line either. The answer is only good until
 * the next call.
 */
export function findCrossing(
  ctx: Ctx,
  grid: NavGrid,
  mover: Mover,
  goal: Goal,
  pos: { readonly x: Fixed; readonly y: Fixed },
  flies: boolean,
): Readonly<Crossing> | undefined {
  const field = fieldFor(ctx, grid, mover, goal);
  const size = grid.size;
  let here = tileAt(grid, pos.x, pos.y);
  if (!open(grid, mover.side, here)) return undefined;
  // Along the route as far as the last open tile.
  let over = field.next[here]!;
  for (let i = 0; over >= 0 && open(grid, mover.side, over); i++) {
    if (i >= LOOK_AHEAD) return undefined;
    here = over;
    over = field.next[here]!;
  }
  // Then over every wall in a row, to the first open tile beyond.
  for (let guard = size; guard > 0 && over >= 0; guard--) {
    if (open(grid, mover.side, over)) {
      const fromX = here % size;
      const toX = over % size;
      crossing.fromX = (fromX * ONE + HALF) as Fixed;
      crossing.fromY = (((here - fromX) / size) * ONE + HALF) as Fixed;
      crossing.toX = (toX * ONE + HALF) as Fixed;
      crossing.toY = (((over - toX) / size) * ONE + HALF) as Fixed;
      const { fromX: x0, fromY: y0, toX: x1, toY: y1 } = crossing;
      if (flies && !clearLeap(grid, mover.side, x0, y0, x1, y1)) return undefined;
      return crossing;
    }
    if (STRUCTURE_CATEGORIES[grid.category[over]!] !== 'wall') return undefined;
    over = field.next[over]!;
  }
  return undefined;
}

/** How long the map says it takes to get within reach of a goal from `pos`, in milliseconds. */
export function travelMs(
  ctx: Ctx,
  grid: NavGrid,
  mover: Mover,
  goal: Goal,
  pos: { readonly x: Fixed; readonly y: Fixed },
): number | null {
  const cost = fieldFor(ctx, grid, mover, goal).cost[tileAt(grid, pos.x, pos.y)]!;
  return cost === NO_WAY ? null : cost;
}

/**
 * True when `tile` can reach an open tile on the outer rim of the island
 * without being permanently sealed inside non-wall buildings. Walls are
 * treated as crossable for defenders since defenders vault friendly walls.
 */
export function isReachableFromRim(grid: NavGrid, side: Side, startTile: number): boolean {
  const size = grid.size;
  if (startTile < 0 || startTile >= size * size || !open(grid, side, startTile)) return false;
  const wallCat = STRUCTURE_CATEGORIES.indexOf('wall');
  const visited = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  visited[startTile] = 1;
  queue[tail++] = startTile;

  while (head < tail) {
    const cur = queue[head++]!;
    const cx = cur % size;
    const cy = (cur - cx) / size;
    // A tile adjacent to the outside of the island rim is on the outer ring.
    if (
      cx === 0 ||
      cy === 0 ||
      cx === size - 1 ||
      cy === size - 1 ||
      grid.inside[cur - 1] !== 1 ||
      grid.inside[cur + 1] !== 1 ||
      grid.inside[cur - size] !== 1 ||
      grid.inside[cur + size] !== 1
    ) {
      return true;
    }
    for (let d = 0; d < 4; d++) {
      const step = STEPS[d]!;
      const nx = cx + step[0];
      const ny = cy + step[1];
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (visited[next] === 1 || grid.inside[next] !== 1) continue;
      const canPass =
        open(grid, side, next) || (side === 'defender' && grid.category[next] === wallCat);
      if (!canPass) continue;
      visited[next] = 1;
      queue[tail++] = next;
    }
  }
  return false;
}

const pocketCrossing: Crossing = { fromX: fx.ZERO, fromY: fx.ZERO, toX: fx.ZERO, toY: fx.ZERO };

/**
 * Emergency escape for a defender completely boxed inside non-wall buildings
 * (where `findRoute` returned `'lost'`). Flood-fills the defender's current
 * open pocket and picks a short vault over the enclosing barrier onto an open
 * tile outside the pocket that moves closest to `goal`.
 */
export function findPocketEscape(
  grid: NavGrid,
  goal: Goal,
  pos: { readonly x: Fixed; readonly y: Fixed },
): Readonly<Crossing> | undefined {
  const size = grid.size;
  const start = tileAt(grid, pos.x, pos.y);
  if (grid.inside[start] !== 1) return undefined;

  const targetX = goal.kind === 'spot' ? goal.x : Math.trunc((goal.rect.x0 + goal.rect.x1) / 2);
  const targetY = goal.kind === 'spot' ? goal.y : Math.trunc((goal.rect.y0 + goal.rect.y1) / 2);

  // Flood-fill the defender's current open pocket (4-connected open tiles).
  const inPocket = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  inPocket[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++]!;
    const cx = cur % size;
    const cy = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const step = STEPS[d]!;
      const nx = cx + step[0];
      const ny = cy + step[1];
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (inPocket[next] === 1 || !open(grid, 'defender', next)) continue;
      inPocket[next] = 1;
      queue[tail++] = next;
    }
  }

  let bestFrom = -1;
  let bestTo = -1;
  let bestScore = Infinity;

  // Scan straight rays out from every pocket tile across blocking structures to find the best landing tile outside.
  for (let i = 0; i < tail; i++) {
    const from = queue[i]!;
    if (!open(grid, 'defender', from) && from !== start) continue;
    const fx0 = from % size;
    const fy0 = (from - fx0) / size;
    for (let d = 0; d < 4; d++) {
      const step = STEPS[d]!;
      const nx = fx0 + step[0];
      const ny = fy0 + step[1];
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const first = ny * size + nx;
      if (inPocket[first] === 1 || grid.inside[first] !== 1) continue;
      // Walk across up to 6 tiles of blocking buildings to find the first open tile beyond.
      for (let dist = 1; dist <= 6; dist++) {
        const tx = fx0 + step[0] * dist;
        const ty = fy0 + step[1] * dist;
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) break;
        const candidate = ty * size + tx;
        if (grid.inside[candidate] !== 1) break;
        if (!open(grid, 'defender', candidate)) continue;
        if (inPocket[candidate] === 1) break;
        const cx = tx * ONE + HALF;
        const cy = ty * ONE + HALF;
        const dx = (cx - targetX) / ONE;
        const dy = (cy - targetY) / ONE;
        const score = dx * dx + dy * dy + dist * 2;
        if (score < bestScore) {
          bestScore = score;
          bestFrom = from;
          bestTo = candidate;
        }
        break;
      }
    }
  }

  if (bestFrom < 0 || bestTo < 0) return undefined;
  const fromX = bestFrom % size;
  const toX = bestTo % size;
  pocketCrossing.fromX = (fromX * ONE + HALF) as Fixed;
  pocketCrossing.fromY = (((bestFrom - fromX) / size) * ONE + HALF) as Fixed;
  pocketCrossing.toX = (toX * ONE + HALF) as Fixed;
  pocketCrossing.toY = (((bestTo - toX) / size) * ONE + HALF) as Fixed;
  return pocketCrossing;
}

// ---------------------------------------------------------------------------
// Bumping into structures
// ---------------------------------------------------------------------------

/** Finds the nearest open tile to `(startTx, startTy)` using bounded BFS. */
function nearestOpenTile(grid: NavGrid, side: Side, startTx: number, startTy: number): number {
  const size = grid.size;
  const sx = Math.max(0, Math.min(size - 1, startTx));
  const sy = Math.max(0, Math.min(size - 1, startTy));
  const start = sy * size + sx;
  if (open(grid, side, start)) return start;

  const visited = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  visited[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++]!;
    const cx = cur % size;
    const cy = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const step = STEPS[d]!;
      const nx = cx + step[0];
      const ny = cy + step[1];
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (visited[next] === 1) continue;
      if (open(grid, side, next)) return next;
      visited[next] = 1;
      queue[tail++] = next;
    }
  }
  return -1;
}

/**
 * Moves a point so that a disc of `radius` around it overlaps no blocking
 * tile. Units slide along walls and around corners this way, and can never
 * remain trapped inside a multi-tile footprint.
 */
export function pushOut(
  grid: NavGrid,
  side: Side,
  pos: { x: Fixed; y: Fixed },
  radius: Fixed,
): void {
  const r = Math.min(radius, MAX_BODY);
  for (let pass = 0; pass < 4; pass++) {
    const x0 = Math.floor((pos.x - r) / ONE);
    const x1 = Math.floor((pos.x + r) / ONE);
    const y0 = Math.floor((pos.y - r) / ONE);
    const y1 = Math.floor((pos.y + r) / ONE);
    let moved = false;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (tx < 0 || ty < 0 || tx >= grid.size || ty >= grid.size) continue;
        const tile = ty * grid.size + tx;
        if (grid.blocker[tile] === 0) continue;
        if (side === 'defender' && grid.gate[tile] === 1) continue;
        const left = tx * ONE;
        const bottom = ty * ONE;
        const nearX = Math.max(left, Math.min(left + ONE, pos.x));
        const nearY = Math.max(bottom, Math.min(bottom + ONE, pos.y));
        const dx = pos.x - nearX;
        const dy = pos.y - nearY;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq >= r * r) continue;
        moved = true;
        if (distanceSq > 0) {
          const distance = fx.isqrt(distanceSq);
          if (distance === 0) continue;
          pos.x = (pos.x + Math.trunc((dx * (r - distance)) / distance)) as Fixed;
          pos.y = (pos.y + Math.trunc((dy * (r - distance)) / distance)) as Fixed;
          continue;
        }
        // The point itself is inside the tile: leave by the nearest side that
        // leads onto open ground.
        const exits: readonly (readonly [number, number, number])[] = [
          [pos.x - left, -1, 0],
          [left + ONE - pos.x, 1, 0],
          [pos.y - bottom, 0, -1],
          [bottom + ONE - pos.y, 0, 1],
        ];
        let best = -1;
        let bestDepth = 0;
        let bestOpen = false;
        for (let e = 0; e < exits.length; e++) {
          const exit = exits[e]!;
          const isOpen = openAt(grid, side, tx + exit[1], ty + exit[2]);
          if (best >= 0 && bestOpen && !isOpen) continue;
          if (best < 0 || (isOpen && !bestOpen) || exit[0] < bestDepth) {
            best = e;
            bestDepth = exit[0];
            bestOpen = isOpen;
          }
        }
        const exit = exits[best]!;
        pos.x = (pos.x + exit[1] * (bestDepth + r)) as Fixed;
        pos.y = (pos.y + exit[2] * (bestDepth + r)) as Fixed;
      }
    }
    if (!moved) break;
  }

  // Final safety net: if still inside a blocked tile (e.g., center of a 3x3 building),
  // move cleanly to the centre of the nearest open tile.
  const finalTile = tileAt(grid, pos.x, pos.y);
  if (!open(grid, side, finalTile) && grid.blocker[finalTile] !== 0) {
    const tx = finalTile % grid.size;
    const ty = (finalTile - tx) / grid.size;
    const openTile = nearestOpenTile(grid, side, tx, ty);
    if (openTile >= 0) {
      const ox = openTile % grid.size;
      const oy = (openTile - ox) / grid.size;
      pos.x = (ox * ONE + HALF) as Fixed;
      pos.y = (oy * ONE + HALF) as Fixed;
    }
  }
}
