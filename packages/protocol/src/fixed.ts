/**
 * Fixed-point numbers: how the simulation stores every position and distance.
 *
 * A `Fixed` is a whole number that counts 1/65536ths, so 65536 means 1.0 and
 * 98304 means 1.5. It is held in an ordinary JavaScript number, which keeps
 * whole numbers exact up to 2^53. Because only whole numbers are ever stored,
 * every machine computes exactly the same values.
 *
 * This file holds the type and the conversions that code outside the
 * simulation needs. The arithmetic lives in `@shattersky/sim`.
 */

declare const fixedBrand: unique symbol;

/** A fixed-point number: a whole count of 1/65536ths. One tile is `FIXED_ONE`. */
export type Fixed = number & { readonly [fixedBrand]: true };

/** How many fractional bits a `Fixed` has. */
export const FIXED_BITS = 16;

/** The value 1.0 as a `Fixed`. */
export const FIXED_ONE = 65536 as Fixed;

/** Converts a whole number, such as a tile count, to `Fixed`. Exact. */
export function fixedFromInt(value: number): Fixed {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Expected a whole number, got ${value}`);
  }
  return (value * 65536) as Fixed;
}

/**
 * Converts thousandths, such as the millitile distances in game data, to
 * `Fixed`. Rounds toward zero. The same on every machine.
 */
export function fixedFromMilli(milli: number): Fixed {
  return Math.trunc((milli * 65536) / 1000) as Fixed;
}

/**
 * Converts an ordinary number to `Fixed`. For player input only, such as the
 * spot a click landed on. Never use it inside the simulation.
 */
export function fixedFromFloat(value: number): Fixed {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Expected a finite number, got ${value}`);
  }
  return Math.round(value * 65536) as Fixed;
}

/** Converts a `Fixed` to an ordinary number. For drawing and display only. */
export function fixedToFloat(value: Fixed): number {
  return value / 65536;
}
