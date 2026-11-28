/**
 * How much of a building is drawn while it is being built or upgraded.
 *
 * A building going up is drawn only as high as it has been built so far, with
 * a line of light at that height where the Builder Wisp is weaving it. One
 * being upgraded stands whole, and the line sweeps up it again and again.
 *
 * This is kept apart from the drawing so that it can be checked on its own.
 */
import type { StructureDef } from '@shattersky/data';
import { TICK_MS, type StructureView } from '@shattersky/protocol';

/**
 * The height a finished building is "built up to": far above any model. A
 * building's `userData.built` holds this unless it is still going up.
 */
export const WHOLE = 1e6;

/** A building that has only just been started already shows this much, in tiles. */
const FIRST_COURSE = 0.12;
/** How many times a second the line climbs an upgrading building. */
const SWEEPS_A_SECOND = 0.45;

export interface Work {
  /** The height the building is drawn up to. `WHOLE` when all of it stands. */
  readonly built: number;
  /** The height of the line of light. */
  readonly weave: number;
}

/** How many ticks the work on this level of a building takes. Never less than one. */
export function workTicks(def: StructureDef, level: number): number {
  const entry = def.levels[Math.min(def.levels.length, Math.max(1, level)) - 1];
  return Math.max(1, (entry?.buildMs ?? 5000) / TICK_MS);
}

/**
 * What to draw of a building at this tick, or null when nobody is working on
 * it. `reach` is the height of its top, and `time` the seconds the picture has
 * been running, which moves the line on an upgrade.
 */
export function workShown(
  structure: StructureView,
  def: StructureDef,
  tick: number,
  reach: number,
  time: number,
): Work | null {
  if (structure.stateEndsTick === null) return null;
  if (structure.state === 'building') {
    const left = Math.max(0, structure.stateEndsTick - tick);
    const done = 1 - Math.min(1, left / workTicks(def, structure.level));
    const built = FIRST_COURSE + done * Math.max(0, reach - FIRST_COURSE);
    return { built, weave: built };
  }
  if (structure.state === 'upgrading') {
    // Each building starts its line at a different height, so that two side by
    // side do not move as one.
    const sweep = (time * SWEEPS_A_SECOND + structure.id * 0.37) % 1;
    return { built: WHOLE, weave: sweep * reach };
  }
  return null;
}
