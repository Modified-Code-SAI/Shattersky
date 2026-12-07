/**
 * Where things are: the coordinate conventions every package shares.
 *
 * Each stronghold has its own island, and every position is local to one
 * island. The island fits in a square of `sizeTiles` by `sizeTiles` tiles with
 * its corner at (0, 0), so the centre of a 44-tile island is at (22, 22). One
 * tile is one metre.
 *
 * - `x` runs east and `y` runs north across the ground. `height` is up.
 * - The renderer maps simulation (x, y, height) to three.js (x, height, y).
 * - Tile (tx, ty) covers the ground from (tx, ty) to (tx + 1, ty + 1).
 */
import type { Fixed } from './fixed.ts';

/** A point on the ground of an island, in tiles. */
export interface Vec2 {
  readonly x: Fixed;
  readonly y: Fixed;
}

/** A point in the air above an island. `z` is the height above the ground. */
export interface Vec3 {
  readonly x: Fixed;
  readonly y: Fixed;
  readonly z: Fixed;
}

/** A tile of the island grid, by whole-number column and row. */
export interface TilePos {
  readonly tx: number;
  readonly ty: number;
}

/**
 * A direction as a whole number from 0 to 65535, where 65536 would be a full
 * turn. 0 points east (+x), 16384 points north (+y).
 */
export type Angle = number;

/** One full turn in `Angle` units. */
export const ANGLE_TURN = 65536;

/**
 * Which way a structure faces, in quarter turns: 0 east, 1 north, 2 west,
 * 3 south. Matters for aimed structures such as the Gale Horn.
 */
export type Facing = 0 | 1 | 2 | 3;

/** Converts an `Angle` to radians. For drawing only. */
export function angleToRadians(angle: Angle): number {
  return (angle * Math.PI * 2) / ANGLE_TURN;
}

/** Converts radians to an `Angle`. For player input only. */
export function angleFromRadians(radians: number): Angle {
  if (!Number.isFinite(radians)) {
    throw new RangeError(`Expected a finite angle in radians, got ${radians}`);
  }
  const turns = radians / (Math.PI * 2);
  return Math.round((turns - Math.floor(turns)) * ANGLE_TURN) % ANGLE_TURN;
}
