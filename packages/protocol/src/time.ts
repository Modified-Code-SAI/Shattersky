/**
 * Time. The simulation advances in fixed steps called ticks, 20 a second.
 * Every moment in the game is a tick number, counted from 0.
 */

/** Ticks per second. */
export const TICK_RATE = 20;

/** Length of one tick in milliseconds. */
export const TICK_MS = 50;

/** Converts milliseconds from game data to ticks. The value must fall on a tick. */
export function ticksFromMs(ms: number): number {
  const ticks = ms / TICK_MS;
  if (!Number.isInteger(ticks) || ticks < 0) {
    throw new RangeError(`${ms} ms is not a whole number of ${TICK_MS} ms ticks`);
  }
  return ticks;
}

/** Converts ticks to milliseconds. */
export function msFromTicks(ticks: number): number {
  return ticks * TICK_MS;
}
