/**
 * The camera: where it looks, from how far, and from which side.
 *
 * It orbits a spot on the ground. It zooms from a near view over a Paragon's
 * shoulder out to the whole island, and tilts as it zooms: low and close, high
 * and far. Every move is aimed at a target and the camera glides there, so
 * nothing ever jumps unless asked to.
 *
 * This file is only arithmetic. It knows nothing about three.js or the
 * browser, so the same code is tested without either.
 */

const DEGREES = Math.PI / 180;

/** The default field of view, top to bottom, in degrees. */
export const CAMERA_FOV = 42;
/** Minimum and maximum player-configurable resting field of view, in degrees. */
export const BASE_FOV_MIN = 32;
export const BASE_FOV_MAX = 62;
const FOV_MIN = 24;
const FOV_MAX = 68;
const FOV_PULSE_LIMIT = 12;

/** Comfortable tactical zoom distance used when Paragon Follow-Cam engages from afar. */
export const FOLLOW_CAM_DISTANCE = 26;
/** Exponential tracking rate for Paragon Follow-Cam focus gliding. */
const FOLLOW_TRACK_RATE = 8.5;

/** How steeply the camera looks down when zoomed right in, and right out. */
const PITCH_NEAR = 22 * DEGREES;
const PITCH_FAR = 42 * DEGREES;
/** The camera never goes flatter or steeper than this, however it is tilted. */
const PITCH_MIN = 12 * DEGREES;
const PITCH_MAX = 82 * DEGREES;
/** How far the player may tilt away from the automatic angle, either way. */
const TILT_DOWN_LIMIT = -24 * DEGREES;
const TILT_UP_LIMIT = 44 * DEGREES;

/** Zoomed right in, the camera looks at about chest height. Far out, at the ground. */
const LOOK_HEIGHT_NEAR = 1.2;

/** How quickly the camera closes on its target. Higher is snappier. */
const GLIDE_RATE = 11;

export interface CameraLimits {
  /** The middle of the island, in tiles. */
  readonly centreX: number;
  readonly centreZ: number;
  /** How far from the middle the camera may look. */
  readonly panRadius: number;
  readonly minDistance: number;
  readonly maxDistance: number;
}

/** Everything that says where the camera is. */
export interface CameraView {
  /** The spot on the ground it orbits, in tiles. */
  focusX: number;
  focusZ: number;
  /** Which side it looks from, in radians. Rising yaw carries the camera to its own right. */
  yaw: number;
  /** How far it is from the spot it looks at. */
  distance: number;
  /** Extra tilt the player has added on top of the automatic angle. Positive looks down more. */
  tilt: number;
}

/** Where to put a three.js camera: its position and the point it looks at. */
export interface CameraPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly lookZ: number;
  readonly fov: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** The shortest way round from one angle to another, from -π to π. */
export function angleDifference(from: number, to: number): number {
  const turn = Math.PI * 2;
  let difference = (to - from) % turn;
  if (difference > Math.PI) difference -= turn;
  if (difference < -Math.PI) difference += turn;
  return difference;
}

/** The whole-island view a raid or a building session opens on. */
export function overviewOf(limits: CameraLimits): CameraView {
  return {
    focusX: limits.centreX,
    focusZ: limits.centreZ,
    yaw: 0.66,
    distance: Math.min(limits.maxDistance, limits.panRadius * 3.4),
    tilt: 0,
  };
}

export class CameraRig {
  #limits: CameraLimits;
  /** Where the camera is now. */
  readonly #now: CameraView;
  /** Where it is heading. */
  readonly #goal: CameraView;
  /** Radians a second of steady turning, for the title screen. Zero for none. */
  spin = 0;
  /** Player-configured resting vertical field of view in degrees (32..62). */
  #baseFov = CAMERA_FOV;
  /** True while Paragon Follow-Cam smoothly tracks the hero's world coordinates. */
  #followMode = false;
  /** True when Reduced Motion is enabled, suppressing transient FOV pulses. */
  #reducedMotion = false;
  /** Transient signed FOV offset in degrees from `pulseFov`, never touching focus/orbit/zoom. */
  #fovOffset = 0;
  #fovPulse: {
    readonly startOffset: number;
    readonly peakDelta: number;
    readonly attack: number;
    readonly release: number;
    age: number;
  } | null = null;

  constructor(limits: CameraLimits, start: CameraView = overviewOf(limits)) {
    this.#limits = limits;
    this.#goal = { ...start };
    this.#now = { ...start };
    this.#keepInBounds();
    Object.assign(this.#now, this.#goal);
  }

  get limits(): CameraLimits {
    return this.#limits;
  }

  /** Where the camera is right now. A copy: changing it changes nothing. */
  get view(): CameraView {
    return { ...this.#now };
  }

  /** Where the camera is heading. A copy. */
  get goal(): CameraView {
    return { ...this.#goal };
  }

  /** How far out it is zoomed, from 0 (right in) to 1 (right out). */
  get zoomLevel(): number {
    return this.#zoomLevelOf(this.#now.distance);
  }

  /** Resting vertical field of view in degrees (32..62, default 42). */
  get baseFov(): number {
    return this.#baseFov;
  }

  /** Sets the player's resting vertical field of view, clamped to `32..62` degrees. */
  setBaseFov(degrees: number): void {
    if (!Number.isFinite(degrees)) return;
    this.#baseFov = clamp(degrees, BASE_FOV_MIN, BASE_FOV_MAX);
  }

  /** True when Paragon Follow-Cam is actively tracking the hero. */
  get followMode(): boolean {
    return this.#followMode;
  }

  /**
   * Enables or disables Paragon Follow-Cam. Enabling pulls the goal zoom into a
   * comfortable tactical distance if the camera is currently zoomed farther out.
   */
  setFollowMode(enabled: boolean): void {
    const next = Boolean(enabled);
    this.#followMode = next;
    if (next) {
      const tactical = clamp(
        FOLLOW_CAM_DISTANCE,
        this.#limits.minDistance,
        this.#limits.maxDistance,
      );
      if (this.#goal.distance > tactical) {
        this.#goal.distance = tactical;
      }
      this.#keepInBounds();
    }
  }

  /** Toggles Paragon Follow-Cam and returns the new active state. */
  toggleFollowMode(): boolean {
    this.setFollowMode(!this.#followMode);
    return this.#followMode;
  }

  /**
   * Smoothly steers the camera focus toward a moving Paragon at `(x, z)` when
   * Follow-Cam is enabled, keeping the focus inside the island's pan bounds.
   */
  trackFollowTarget(x: number, z: number, dt: number): void {
    if (!this.#followMode || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (safeDt <= 0) return;
    const share = 1 - Math.exp(-FOLLOW_TRACK_RATE * safeDt);
    this.#goal.focusX = lerp(this.#goal.focusX, x, share);
    this.#goal.focusZ = lerp(this.#goal.focusZ, z, share);
    this.#keepInBounds();
  }

  /** True when Reduced Motion suppresses FOV pulses. */
  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  /** Enables or disables Reduced Motion, clearing any active FOV pulse when turned on. */
  setReducedMotion(enabled: boolean): void {
    this.#reducedMotion = Boolean(enabled);
    if (this.#reducedMotion) {
      this.clearFovPulse();
    }
  }

  setLimits(limits: CameraLimits): void {
    this.#limits = limits;
    this.#keepInBounds();
  }

  /**
   * Slides the view across the ground. `right` and `forward` run from -1 to 1
   * and are relative to the screen, so "forward" is always up the screen.
   * `amount` is how far to go, as a share of the distance to the ground, so
   * panning feels the same at every zoom. Manual panning cleanly disengages
   * Paragon Follow-Cam so the player always stays in control.
   */
  pan(right: number, forward: number, amount: number): void {
    if (this.#followMode && (right !== 0 || forward !== 0) && amount !== 0) {
      this.#followMode = false;
    }
    const step = this.#goal.distance * amount;
    const sin = Math.sin(this.#goal.yaw);
    const cos = Math.cos(this.#goal.yaw);
    // Up the screen is away from the camera; right is a quarter turn from that.
    this.#goal.focusX += (right * cos - forward * sin) * step;
    this.#goal.focusZ += (-right * sin - forward * cos) * step;
    this.#keepInBounds();
  }

  /** Turns the camera around the spot it looks at. Positive carries it to its own right. */
  rotate(radians: number): void {
    this.#goal.yaw += radians;
  }

  /** Tilts the camera. Positive looks down more steeply. */
  tilt(radians: number): void {
    this.#goal.tilt = clamp(this.#goal.tilt + radians, TILT_DOWN_LIMIT, TILT_UP_LIMIT);
  }

  /**
   * Zooms by a factor: below 1 moves in, above 1 moves out. With an `anchor`,
   * the view slides so that spot on the ground stays under the pointer.
   */
  zoom(factor: number, anchor: { readonly x: number; readonly z: number } | null = null): void {
    const before = this.#goal.distance;
    const after = clamp(before * factor, this.#limits.minDistance, this.#limits.maxDistance);
    if (after === before) return;
    this.#goal.distance = after;
    if (anchor !== null) {
      const share = after / before;
      this.#goal.focusX = anchor.x + (this.#goal.focusX - anchor.x) * share;
      this.#goal.focusZ = anchor.z + (this.#goal.focusZ - anchor.z) * share;
    }
    this.#keepInBounds();
  }

  /** Heads for a new view. Anything left out stays as it is. */
  flyTo(view: Partial<CameraView>): void {
    if (view.yaw !== undefined) {
      // Go the short way round.
      this.#goal.yaw = this.#now.yaw + angleDifference(this.#now.yaw, view.yaw);
    }
    if (view.focusX !== undefined) this.#goal.focusX = view.focusX;
    if (view.focusZ !== undefined) this.#goal.focusZ = view.focusZ;
    if (view.distance !== undefined) this.#goal.distance = view.distance;
    if (view.tilt !== undefined) this.#goal.tilt = view.tilt;
    this.#keepInBounds();
  }

  /** Arrives at the target at once, with no glide. */
  snap(): void {
    Object.assign(this.#now, this.#goal);
  }

  /**
   * Triggers a smooth signed FOV pulse (e.g. `-3.5` degrees for a subtle Paragon
   * ultimate punch) without panning, rotating, zooming, or locking input.
   * Suppressed when Reduced Motion is active.
   */
  pulseFov(deltaDegrees: number, attackSec = 0.12, releaseSec = 0.42): void {
    if (this.#reducedMotion) return;
    if (!Number.isFinite(deltaDegrees) || deltaDegrees === 0) return;
    const peakDelta = clamp(deltaDegrees, -FOV_PULSE_LIMIT, FOV_PULSE_LIMIT);
    const attack = Number.isFinite(attackSec) ? Math.max(0.001, attackSec) : 0.12;
    const release = Number.isFinite(releaseSec) ? Math.max(0.001, releaseSec) : 0.42;
    this.#fovPulse = {
      startOffset: this.#fovOffset,
      peakDelta,
      attack,
      release,
      age: 0,
    };
  }

  /** Immediately cancels any active FOV pulse and restores the resting field of view. */
  clearFovPulse(): void {
    this.#fovOffset = 0;
    this.#fovPulse = null;
  }

  /** Moves the camera toward its target. Call once a frame. */
  update(seconds: number): void {
    const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    if (this.spin !== 0) this.#goal.yaw += this.spin * dt;
    const share = 1 - Math.exp(-GLIDE_RATE * dt);
    const now = this.#now;
    const goal = this.#goal;
    now.focusX = lerp(now.focusX, goal.focusX, share);
    now.focusZ = lerp(now.focusZ, goal.focusZ, share);
    now.yaw = lerp(now.yaw, goal.yaw, share);
    now.tilt = lerp(now.tilt, goal.tilt, share);
    // Zoom glides evenly through near and far alike when it moves by ratio.
    now.distance = Math.exp(lerp(Math.log(now.distance), Math.log(goal.distance), share));
    if (this.#fovPulse !== null) {
      const pulse = this.#fovPulse;
      pulse.age += dt;
      if (pulse.age < pulse.attack) {
        const t = pulse.age / pulse.attack;
        const eased = Math.sin(t * Math.PI * 0.5);
        this.#fovOffset = lerp(pulse.startOffset, pulse.peakDelta, eased);
      } else if (pulse.age < pulse.attack + pulse.release) {
        const t = (pulse.age - pulse.attack) / pulse.release;
        const remain = 1 - t;
        this.#fovOffset = pulse.peakDelta * remain * remain;
      } else {
        this.#fovOffset = 0;
        this.#fovPulse = null;
      }
    }
  }

  /** How steeply the camera looks down right now, in radians. */
  get pitch(): number {
    const auto = lerp(PITCH_NEAR, PITCH_FAR, this.zoomLevel);
    return clamp(auto + this.#now.tilt, PITCH_MIN, PITCH_MAX);
  }

  /** Where the three.js camera goes for the present view. */
  placement(): CameraPlacement {
    const now = this.#now;
    const pitch = this.pitch;
    const lookY = lerp(LOOK_HEIGHT_NEAR, 0, this.zoomLevel);
    const flat = Math.cos(pitch) * now.distance;
    return {
      x: now.focusX + Math.sin(now.yaw) * flat,
      y: lookY + Math.sin(pitch) * now.distance,
      z: now.focusZ + Math.cos(now.yaw) * flat,
      lookX: now.focusX,
      lookY,
      lookZ: now.focusZ,
      fov: clamp(this.#baseFov + this.#fovOffset, FOV_MIN, FOV_MAX),
    };
  }

  #zoomLevelOf(distance: number): number {
    const { minDistance, maxDistance } = this.#limits;
    if (maxDistance <= minDistance) return 1;
    const level = Math.log(distance / minDistance) / Math.log(maxDistance / minDistance);
    return clamp(level, 0, 1);
  }

  #keepInBounds(): void {
    const goal = this.#goal;
    const limits = this.#limits;
    goal.distance = clamp(goal.distance, limits.minDistance, limits.maxDistance);
    const dx = goal.focusX - limits.centreX;
    const dz = goal.focusZ - limits.centreZ;
    const away = Math.hypot(dx, dz);
    if (away > limits.panRadius && away > 0) {
      goal.focusX = limits.centreX + (dx / away) * limits.panRadius;
      goal.focusZ = limits.centreZ + (dz / away) * limits.panRadius;
    }
  }
}
