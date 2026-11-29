/**
 * Where the controls' marks go: the plain arithmetic of placing and turning
 * them, kept apart from the drawing so that it can be tested.
 *
 * In three.js space a tile `(tx, ty)` covers x from `tx` to `tx + 1` and z
 * from `ty` to `ty + 1`. Facing 0 is east (+x), and each step of facing is a
 * quarter turn toward north (+z).
 */

/** The turn about the vertical that points a mark's own +x along a facing. */
export function facingTurn(facing: number): number {
  return (-facing * Math.PI) / 2;
}

/** The turn about the vertical that points a mark's own +x from one spot toward another. */
export function turnToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toZ - fromZ), toX - fromX);
}

/** The direction a facing points, one tile long. */
export function facingStep(facing: number): { x: number; z: number } {
  const turn = (facing * Math.PI) / 2;
  return { x: Math.round(Math.cos(turn)), z: Math.round(Math.sin(turn)) };
}

/**
 * Where a building in hand stands and how it is turned, as a building that
 * stands is (see entities/structures.ts): its middle over the middle of its
 * plot, and its model, which faces +z, turned to its facing. A piece of wall
 * is not turned, as its posts are not.
 */
export function ghostPlace(
  tile: { readonly tx: number; readonly ty: number },
  size: { readonly w: number; readonly h: number },
  facing: number,
  wall: boolean,
): { x: number; z: number; turn: number } {
  return {
    x: tile.tx + size.w / 2,
    z: tile.ty + size.h / 2,
    turn: wall ? 0 : Math.PI / 2 - (facing * Math.PI) / 2,
  };
}

/** How wide a power's ring is drawn: a share of a wide ring, but never too thin to see or too thick. */
export function ringLine(radius: number): number {
  return Math.min(0.2, Math.max(0.1, radius * 0.02));
}

/** How many dashes go round a line `distance` out from a `w` by `h` plot, about one every 0.7 tiles. */
export function dashesAround(w: number, h: number, distance: number): number {
  const length = 2 * (w + h) + 2 * Math.PI * distance;
  return Math.max(6, Math.round(length / 0.7));
}
