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
const MOST_FOV = 0.45;
/** How much of the level drains away each second. A full jolt lasts 0.6 seconds. */
const DRAIN = 1.9;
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
  #kickPitch = 0;
  #kickYaw = 0;

  /** How shaken the camera is now, from 0 to 1. */
  get level(): number {
    return this.#level;
  }

  /**
   * Something heavy happened. `amount` is how heavy, from 0 to 1. Simultaneous
   * hits blend smoothly with diminishing returns so heavy multi-unit combat
   * feels crisp without violent camera jitter.
   */
  jolt(amount: number, dirX?: number, dirZ?: number): void {
    if (!(amount > 0)) return;
    const clamped = Math.min(1, amount);
    // Diminishing returns when already shaken: keeps heavy hits strong while
    // preventing dozens of simultaneous small impacts from saturating to 1.0.
    const next = Math.max(this.#level, clamped);
    const added = clamped * (1 - this.#level) * 0.45;
    this.#level = Math.min(1, Math.max(next, this.#level + added));
    if (
      dirX !== undefined &&
      dirZ !== undefined &&
      Number.isFinite(dirX) &&
      Number.isFinite(dirZ)
    ) {
      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-4) {
        const kick = Math.min(0.6, clamped * (1 - this.#level * 0.5));
        this.#kickYaw = Math.max(-1, Math.min(1, this.#kickYaw + (dirX / len) * kick));
        this.#kickPitch = Math.max(-1, Math.min(1, this.#kickPitch + (dirZ / len) * kick));
      }
    }
  }

  /**
   * Moves time on by `seconds` and writes how far to turn the camera into
   * `out`. Returns false, and writes nothing, when the camera should be left alone.
   */
  update(seconds: number, out: Turn): boolean {
    const dt = Math.max(0, seconds);
    const level = this.#level;
    const kickPitch = this.#kickPitch;
    const kickYaw = this.#kickYaw;
    this.#level = Math.max(0, level - DRAIN * dt);
    const kickDecay = Math.max(0, 1 - DRAIN * 2.4 * dt);
    this.#kickPitch = kickPitch * kickDecay;
    this.#kickYaw = kickYaw * kickDecay;
    this.#time += dt;
    // Gentle linear+quadratic blend: keeps tiny thuds (<=0.2) subtle while making
    // mid-tier impacts (0.4-0.75) noticeably punchier.
    const mid = Math.min(1, Math.max(0, (level - 0.18) / 0.32));
    const curve = level * level * (1 - 0.38 * mid) + level * (0.38 * mid);
    const scale = Math.min(1, Math.max(0, this.strength));
    const felt = curve * scale;
    if (felt < STILL * STILL) return false;
    const t = this.#time;
    const dirScale = MOST_TURN * 0.28 * felt;
    // Two waves on each turn, at speeds that never fall into step with each other.
    out.pitch =
      MOST_TURN * felt * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1.3) * 0.4) +
      kickPitch * dirScale;
    out.yaw =
      MOST_TURN * felt * (Math.sin(t * 53 + 2.1) * 0.6 + Math.sin(t * 29 + 0.4) * 0.4) +
      kickYaw * dirScale;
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
