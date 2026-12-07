/**
 * How a troop's legs keep time with the simulation: which of its walking or
 * running movements to play at a given speed, and how fast to play a leap so
 * that it lands when the simulation says.
 */
import type { Clip } from './rig.ts';

/** The slowest and fastest a walking or running movement is played. */
const SLOWEST = 0.6;
const FASTEST = 2.2;

/**
 * The ground a movement covers in a second when played as it was made, in
 * tiles. The model list gives the stride of the art pipeline's clips. Where it
 * does not, a stride is guessed from how tall the troop is.
 */
export function paceOf(clip: Clip, height: number): number {
  return clip.stride !== undefined && clip.stride > 0 ? clip.stride / clip.seconds : height * 1.67;
}

/**
 * The movement to play for a troop going at `speed` tiles a second, and how
 * fast to play it. Of the movements it has, the one whose own pace is nearest
 * is chosen, so a Tuskram at full tilt gallops and a slowed one walks.
 */
export interface GaitChoice {
  clip: Clip;
  rate: number;
}

export function gaitFor(
  gaits: readonly Clip[],
  height: number,
  speed: number,
  out?: GaitChoice,
): GaitChoice | null {
  let bestClip: Clip | null = null;
  let bestRate = 1;
  let bestOff = Infinity;
  for (const clip of gaits) {
    const exact = speed / paceOf(clip, height);
    // How far from its own pace it would have to be played, faster or slower alike.
    const off = exact > 0 ? Math.abs(Math.log(exact)) : Infinity;
    if (bestClip !== null && off >= bestOff) continue;
    bestClip = clip;
    bestRate = Math.min(FASTEST, Math.max(SLOWEST, exact));
    bestOff = off;
  }
  if (bestClip === null) return null;
  if (out !== undefined) {
    out.clip = bestClip;
    out.rate = bestRate;
    return out;
  }
  return { clip: bestClip, rate: bestRate };
}

/**
 * How fast to play a leap that the simulation says lasts `flight` seconds, so
 * that the feet in the clip touch down as the unit does. `hit` is the clip's
 * moment of landing. A clip that names none is spread over the whole flight.
 */
export function leapRate(clip: Clip, flight: number): number {
  const air = Math.max(0.05, flight);
  return (clip.hit > 0 ? clip.hit : clip.seconds) / air;
}
