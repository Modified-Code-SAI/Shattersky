/**
 * The camera's shudder when something heavy happens: a star lands, a tower
 * comes down, a Paragon slams the ground.
 *
 * A jolt adds to a level between 0 and 1 that drains away in about half a
 * second. The camera is turned by a tiny angle that follows the square of the
 * level, so a small jolt is barely felt and only the heaviest moments move
 * the picture. It is turned and not moved, so the shudder looks the same
 * from near and from far.
 *
 * Nothing here is random: the wobble is a few sine waves, so a replay shakes
 * the same way every time.
 */

/** How far the camera is turned this frame, in radians, plus subtle impact FOV punch in degrees. */
export interface Turn {
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
}

/** The most the camera is ever turned up or sideways: a little over half a degree. */
const MOST_TURN = 0.01;
/** And the most it is ever tipped. */
const MOST_ROLL = 0.006;
/** The most a massive shock (Heartfall, Starstrike, Ground Slam) kicks the field of view, in degrees. */
const MOST_FOV = 1.35;
/** How much of the level drains away each second. A full jolt lasts 0.6 seconds. */
const DRAIN = 1.7;
/** Below this the camera is left alone. */
const STILL = 0.02;

export class Shake {
  /**
   * How much of the shudder is shown, from 0 (none) to 1. For players who
   * want a still picture.
   */
  strength = 1;
  #level = 0;
  #time = 0;

  /** How shaken the camera is now, from 0 to 1. */
  get level(): number {
    return this.#level;
  }

  /**
   * Something heavy happened. `amount` is how heavy, from 0 to 1: a piece of
   * wall falling is 0.2, which is not felt, and a star landing 0.9, which moves
   * the picture by about a hundredth of its height. Jolts add up, to 1 at most.
   */
  jolt(amount: number): void {
    if (!(amount > 0)) return;
    this.#level = Math.min(1, this.#level + amount);
  }

  /**
   * Moves time on by `seconds` and writes how far to turn the camera into
   * `out`. Returns false, and writes nothing, when the camera should be left alone.
   */
  update(seconds: number, out: Turn): boolean {
    const level = this.#level;
    this.#level = Math.max(0, level - DRAIN * Math.max(0, seconds));
    this.#time += Math.max(0, seconds);
    const felt = level * level * Math.min(1, Math.max(0, this.strength));
    if (felt < STILL * STILL) return false;
    const t = this.#time;
    // Two waves on each turn, at speeds that never fall into step with each other.
    out.pitch = MOST_TURN * felt * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1.3) * 0.4);
    out.yaw = MOST_TURN * felt * (Math.sin(t * 53 + 2.1) * 0.6 + Math.sin(t * 29 + 0.4) * 0.4);
    out.roll = MOST_ROLL * felt * (Math.sin(t * 47 + 4.2) * 0.6 + Math.sin(t * 31 + 3.3) * 0.4);
    out.fov = MOST_FOV * felt;
    return true;
  }
}

/**
 * How much of a jolt reaches a camera `distance` tiles away from where it
 * happened. Nearly all of it from anywhere over the island, half at 120
 * tiles, little from across the sky.
 */
export function feltFrom(distance: number): number {
  const far = Math.max(0, distance) / 120;
  return 1 / (1 + far * far);
}
