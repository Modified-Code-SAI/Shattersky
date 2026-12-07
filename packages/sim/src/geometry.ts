/**
 * Shapes on the island grid: footprints, distances to them, and the rings.
 */
import type { StructureDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromInt,
  type Angle,
  type Facing,
  type Fixed,
  type TilePos,
  type Vec2,
} from '@shattersky/protocol';
import * as fx from './fx.ts';
import type { SimIsland } from './state.ts';

/** A rectangle on the ground, in tiles as `Fixed`. */
export interface Rect {
  readonly x0: Fixed;
  readonly y0: Fixed;
  readonly x1: Fixed;
  readonly y1: Fixed;
}

/** The way a structure faces, as an angle: a quarter turn for each step of its facing. */
export function angleOfFacing(facing: Facing): Angle {
  return facing * (ANGLE_TURN / 4);
}

/** A structure's size on the grid. Facing north or south turns it a quarter turn. */
export function footprintOf(def: StructureDef, facing: Facing): { w: number; h: number } {
  const { w, h } = def.footprint;
  return facing === 1 || facing === 3 ? { w: h, h: w } : { w, h };
}

/** The ground a structure covers. */
export function rectOf(def: StructureDef, tile: TilePos, facing: Facing): Rect {
  const { w, h } = footprintOf(def, facing);
  return {
    x0: fixedFromInt(tile.tx),
    y0: fixedFromInt(tile.ty),
    x1: fixedFromInt(tile.tx + w),
    y1: fixedFromInt(tile.ty + h),
  };
}

export function rectCentre(rect: Rect): { x: Fixed; y: Fixed } {
  return {
    x: fx.scale(fx.add(rect.x0, rect.x1), 1, 2),
    y: fx.scale(fx.add(rect.y0, rect.y1), 1, 2),
  };
}

/**
 * The front of a structure: the middle of the side it faces, where its door
 * is, and the way out of that door.
 */
export function frontOf(rect: Rect, facing: Facing): { x: Fixed; y: Fixed; angle: Angle } {
  const centre = rectCentre(rect);
  const angle = facing * (ANGLE_TURN / 4);
  if (facing === 0) return { x: rect.x1, y: centre.y, angle };
  if (facing === 1) return { x: centre.x, y: rect.y1, angle };
  if (facing === 2) return { x: rect.x0, y: centre.y, angle };
  return { x: centre.x, y: rect.y0, angle };
}

/** The point of a rectangle closest to `point`. Inside the rectangle, that is `point` itself. */
export function closestPointOnRect(rect: Rect, point: Vec2): { x: Fixed; y: Fixed } {
  return {
    x: fx.clamp(point.x, rect.x0, rect.x1),
    y: fx.clamp(point.y, rect.y0, rect.y1),
  };
}

/** Squared distance from a point to a rectangle. Zero inside it. */
export function distanceSqToRect(rect: Rect, point: Vec2): number {
  const closest = closestPointOnRect(rect, point);
  return fx.lengthSq(fx.sub(point.x, closest.x), fx.sub(point.y, closest.y));
}

/**
 * A cone on the ground: a triangle that starts at a point, runs `length` the
 * way it points, and is twice `half` wide at its far end.
 */
export interface Cone {
  readonly x: Fixed;
  readonly y: Fixed;
  /** The way it points, as a vector one tile long. */
  readonly ax: Fixed;
  readonly ay: Fixed;
  readonly length: Fixed;
  readonly half: Fixed;
}

/** The cone from a point, the way `direction` points, `width` wide at its far end. */
export function coneFrom(at: Vec2, direction: Angle, length: Fixed, width: Fixed): Cone {
  return {
    x: at.x,
    y: at.y,
    ax: fx.cos(direction),
    ay: fx.sin(direction),
    length,
    half: fx.scale(width, 1, 2),
  };
}

/**
 * True when a round body at `point` reaches into the cone. The body is caught
 * when it is level with the cone, and no further to the side than the cone
 * is wide at that point plus the body's own radius.
 */
export function coneReachesPoint(cone: Cone, point: Vec2, radius: Fixed): boolean {
  const dx = fx.sub(point.x, cone.x);
  const dy = fx.sub(point.y, cone.y);
  const along = fx.add(fx.mul(dx, cone.ax), fx.mul(dy, cone.ay));
  if (along < fx.neg(radius) || along > fx.add(cone.length, radius)) return false;
  const aside = Math.abs(fx.sub(fx.mul(dy, cone.ax), fx.mul(dx, cone.ay)));
  const level = fx.clamp(along, fx.ZERO, cone.length);
  const halfThere = cone.length <= 0 ? fx.ZERO : fx.div(fx.mul(cone.half, level), cone.length);
  return aside <= fx.add(halfThere, radius);
}

/**
 * True when the cone and the rectangle touch. Two shapes with no dent in them
 * are apart exactly when a line along one of their sides keeps them apart, so
 * the five sides are tried in turn: two of the rectangle's, three of the cone's.
 */
export function coneReachesRect(cone: Cone, rect: Rect): boolean {
  const farX = fx.add(cone.x, fx.mul(cone.ax, cone.length));
  const farY = fx.add(cone.y, fx.mul(cone.ay, cone.length));
  const sideX = fx.neg(fx.mul(cone.ay, cone.half));
  const sideY = fx.mul(cone.ax, cone.half);
  const x0 = cone.x;
  const y0 = cone.y;
  const x1 = fx.add(farX, sideX);
  const y1 = fx.add(farY, sideY);
  const x2 = fx.sub(farX, sideX);
  const y2 = fx.sub(farY, sideY);

  const minX = x0 < x1 ? (x0 < x2 ? x0 : x2) : x1 < x2 ? x1 : x2;
  const maxX = x0 > x1 ? (x0 > x2 ? x0 : x2) : x1 > x2 ? x1 : x2;
  if (maxX < rect.x0 || minX > rect.x1) return false;
  const minY = y0 < y1 ? (y0 < y2 ? y0 : y2) : y1 < y2 ? y1 : y2;
  const maxY = y0 > y1 ? (y0 > y2 ? y0 : y2) : y1 > y2 ? y1 : y2;
  if (maxY < rect.y0 || minY > rect.y1) return false;

  const separated = (ax: Fixed, ay: Fixed, bx: Fixed, by: Fixed, cx: Fixed, cy: Fixed): boolean => {
    const nx = fx.sub(ay, by);
    const ny = fx.sub(bx, ax);
    const inside = fx.mul(nx, fx.sub(cx, ax)) + fx.mul(ny, fx.sub(cy, ay));
    const s00 = fx.mul(nx, fx.sub(rect.x0, ax)) + fx.mul(ny, fx.sub(rect.y0, ay));
    const s10 = fx.mul(nx, fx.sub(rect.x1, ax)) + fx.mul(ny, fx.sub(rect.y0, ay));
    const s11 = fx.mul(nx, fx.sub(rect.x1, ax)) + fx.mul(ny, fx.sub(rect.y1, ay));
    const s01 = fx.mul(nx, fx.sub(rect.x0, ax)) + fx.mul(ny, fx.sub(rect.y1, ay));
    return inside >= 0
      ? s00 < 0 && s10 < 0 && s11 < 0 && s01 < 0
      : s00 > 0 && s10 > 0 && s11 > 0 && s01 > 0;
  };
  if (separated(x0, y0, x1, y1, x2, y2)) return false;
  if (separated(x1, y1, x2, y2, x0, y0)) return false;
  if (separated(x2, y2, x0, y0, x1, y1)) return false;
  return true;
}

/** True when two footprints share any ground. Touching edges do not count. */
export function tilesOverlap(
  a: TilePos,
  aSize: { w: number; h: number },
  b: TilePos,
  bSize: { w: number; h: number },
): boolean {
  return (
    a.tx < b.tx + bSize.w && b.tx < a.tx + aSize.w && a.ty < b.ty + bSize.h && b.ty < a.ty + aSize.h
  );
}

/** Squared distance from a point to the centre of an island. */
export function distanceSqToCentre(island: SimIsland, point: Vec2): number {
  return fx.lengthSq(fx.sub(point.x, island.centre.x), fx.sub(point.y, island.centre.y));
}

/** Pulls a point inside `edge` of the island's centre when it lies past it. */
export function clampInsideRim(
  island: SimIsland,
  point: Vec2,
  edge: Fixed,
): { x: Fixed; y: Fixed } {
  const dx = fx.sub(point.x, island.centre.x);
  const dy = fx.sub(point.y, island.centre.y);
  if (fx.lengthSq(dx, dy) <= edge * edge) return { x: point.x, y: point.y };
  const distance = fx.length(dx, dy);
  return {
    x: fx.add(island.centre.x, fx.scale(dx, edge, distance)),
    y: fx.add(island.centre.y, fx.scale(dy, edge, distance)),
  };
}

/** True when a point lies in the landing ring: outside the build area, inside the rim. */
export function inLandingRing(island: SimIsland, point: Vec2): boolean {
  const distanceSq = distanceSqToCentre(island, point);
  return (
    distanceSq >= island.buildRadius * island.buildRadius &&
    distanceSq <= island.rimRadius * island.rimRadius
  );
}

/** True when a whole footprint lies on the grid and inside the build area. */
export function inBuildArea(
  island: SimIsland,
  tile: TilePos,
  size: { w: number; h: number },
): boolean {
  if (tile.tx < 0 || tile.ty < 0) return false;
  if (tile.tx + size.w > island.sizeTiles || tile.ty + size.h > island.sizeTiles) return false;
  const limit = island.buildRadius * island.buildRadius;
  for (const tx of [tile.tx, tile.tx + size.w]) {
    for (const ty of [tile.ty, tile.ty + size.h]) {
      const corner = { x: fixedFromInt(tx), y: fixedFromInt(ty) };
      if (distanceSqToCentre(island, corner) > limit) return false;
    }
  }
  return true;
}
