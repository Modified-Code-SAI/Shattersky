/**
 * Turning simulation positions into three.js positions.
 *
 * The simulation uses (x east, y north, height up) in tiles, as whole numbers
 * of 1/65536. three.js uses (x, y up, z). So simulation (x, y, height) becomes
 * three.js (x, height, y), and a simulation angle becomes a turn about the
 * vertical axis the other way round.
 */
import { angleToRadians, fixedToFloat, type Angle, type Fixed } from '@shattersky/protocol';

export function toFloat(value: Fixed): number {
  return fixedToFloat(value);
}

/** The three.js rotation about the vertical axis for a simulation angle. */
export function toYaw(angle: Angle): number {
  return -angleToRadians(angle);
}

/** Blends from `from` to `to`. `amount` runs from 0 to 1. */
export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}
