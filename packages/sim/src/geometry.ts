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
