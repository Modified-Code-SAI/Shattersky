/**
 * Pooled 3D WebAudio HRTF spatializer, camera-synced AudioListener orientation,
 * radial velocity Doppler pitch shift, anti-fatigue impact micro-variance, and
 * frustum-aware off-screen directional panning.
 *
 * Everything here degrades gracefully when `createPanner` or `AudioListener`
 * AudioParams are absent, so older browsers and stereo fallback paths keep
 * running cleanly without throwing.
 */
import { Vector3, type Camera } from 'three';

/** A 3D world-space coordinate or velocity vector in island tiles (or tiles/sec). */
export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** World-space position and orthonormal basis for WebAudio's `AudioListener`. */
export interface ListenerPose {
  readonly position: Vec3Like;
  readonly forward: Vec3Like;
  readonly up: Vec3Like;
}

/** Configuration for the pooled `PannerNode` manager. */
export interface HrtfPoolConfig {
  readonly maxSize?: number;
  readonly panningModel?: PanningModelType;
  readonly distanceModel?: DistanceModelType;
  readonly refDistance?: number;
  readonly maxDistance?: number;
  readonly rolloffFactor?: number;
}

/** Subtle pitch and presence-band EQ micro-variance for dense combat impacts. */
export interface AntiFatigueProfile {
  /** Subtle playback-rate multiplier around 1.0 so rapid hits never sound stamped out. */
  readonly pitchScale: number;
  /** Gentle upper-mid EQ cut in dB (<= 0) preventing 2.4–4.2 kHz ear fatigue during dense clashes. */
  readonly eqGainDb: number;
  /** Center frequency in Hz for the peaking anti-fatigue filter, shifted per hit. */
  readonly eqFrequencyHz: number;
}

/** Frustum visibility check and stereo azimuth pan for urgent off-screen cues. */
export interface OffscreenDirection {
  /** True when the 3D world position lies outside the camera's view frustum. */
  readonly offscreen: boolean;
  /** Stereo pan (-0.95 left .. +0.95 right) pointing toward the event from camera view space. */
  readonly pan: number;
}

/** Default HRTF inverse-distance attenuation constants tuned for 44-tile floating sky islands. */
export const HRTF_REF_DISTANCE = 12;
export const HRTF_MAX_DISTANCE = 95;
export const HRTF_ROLLOFF_FACTOR = 1.15;
export const HRTF_DEFAULT_POOL_SIZE = 28;

/** Safe bounds for radial velocity Doppler playback-rate shifting. */
export const DOPPLER_MIN = 0.78;
export const DOPPLER_MAX = 1.28;
/** Stylized speed of sound in game tiles/sec for audible comet & projectile Doppler whizbys. */
export const DOPPLER_SPEED_OF_SOUND = 90;

const _viewSpot = new Vector3();
const _ndcSpot = new Vector3();

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function normalize3(x: number, y: number, z: number, fallback: Vec3Like): Vec3Like {
  const sx = finite(x);
  const sy = finite(y);
  const sz = finite(z);
  const len = Math.hypot(sx, sy, sz);
  if (!Number.isFinite(len) || len < 1e-6) return fallback;
  return { x: sx / len, y: sy / len, z: sz / len };
}

function setParam(param: AudioParam | undefined, value: number, now: number): boolean {
  if (param === undefined) return false;
  const safe = finite(value);
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(safe, now);
  } else {
    param.value = safe;
  }
  return true;
}

/**
 * Pure radial velocity Doppler playback-rate multiplier for a moving sound source.
 *
 * Positive radial velocity (approaching the listener) shifts pitch up toward `1.28`;
 * negative radial velocity (receding) shifts pitch down toward `0.78`; perpendicular
 * or stationary motion returns `1`. Always clamped safely to `[0.78, 1.28]`.
 */
export function dopplerRate(
  sourcePos: Vec3Like,
  velocity: Vec3Like,
  listenerPos: Vec3Like,
  speedOfSound = DOPPLER_SPEED_OF_SOUND,
): number {
  if (!Number.isFinite(speedOfSound) || speedOfSound <= 1e-3) return 1;
  const sx = sourcePos.x;
  const sy = sourcePos.y;
  const sz = sourcePos.z;
  const vx = velocity.x;
  const vy = velocity.y;
  const vz = velocity.z;
  const lx = listenerPos.x;
  const ly = listenerPos.y;
  const lz = listenerPos.z;
  if (
    !Number.isFinite(sx) ||
    !Number.isFinite(sy) ||
    !Number.isFinite(sz) ||
    !Number.isFinite(vx) ||
    !Number.isFinite(vy) ||
    !Number.isFinite(vz) ||
    !Number.isFinite(lx) ||
    !Number.isFinite(ly) ||
    !Number.isFinite(lz)
  ) {
    return 1;
  }
  const dx = lx - sx;
  const dy = ly - sy;
  const dz = lz - sz;
  const dist = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(dist) || dist < 1e-4) return 1;
  const approach = (vx * dx + vy * dy + vz * dz) / dist;
  const denom = speedOfSound - approach;
  const raw = denom <= 1e-3 ? DOPPLER_MAX : speedOfSound / denom;
  return Math.max(DOPPLER_MIN, Math.min(DOPPLER_MAX, raw));
}

/**
 * Computes subtle pitch micro-variance and upper-mid presence EQ softening for
 * rapid repeated combat impacts so dense battles stay punchy without ear fatigue.
 *
 * Isolated impacts (`recentHits <= 0`) stay completely untouched (`pitchScale = 1`,
 * `eqGainDb = 0`). Rapid bursts progressively shave harsh 2.4–4.2 kHz ear-sensitivity
 * peaks while scattering frequency & pitch slightly across hits.
 */
export function antiFatigueJitter(
  recentHits: number,
  pitchRoll: number,
  eqRoll = pitchRoll,
): AntiFatigueProfile {
  const hits = Number.isFinite(recentHits) ? Math.max(0, recentHits) : 0;
  if (hits <= 0) {
    return { pitchScale: 1, eqGainDb: 0, eqFrequencyHz: 3200 };
  }
  const rPitch = Number.isFinite(pitchRoll) ? Math.max(0, Math.min(1, pitchRoll)) : 0.5;
  const rEq = Number.isFinite(eqRoll) ? Math.max(0, Math.min(1, eqRoll)) : 0.5;
  const density = Math.min(1, hits / 7);
  const spread = 0.018 + 0.032 * density;
  const pitchScale = Math.max(0.93, Math.min(1.06, 1 + (rPitch * 2 - 1) * spread - 0.01 * density));
  const eqGainDb = -(0.65 + 3.6 * density);
  const eqFrequencyHz = 2400 + rEq * 1800;
  return { pitchScale, eqGainDb, eqFrequencyHz };
}

/** Extracts world-space listener position, forward, and up basis vectors from a Three.js `Camera`. */
export function listenerPoseFromCamera(camera: Camera): ListenerPose {
  if (typeof camera.updateWorldMatrix === 'function') {
    camera.updateWorldMatrix(true, false);
  }
  const e = camera.matrixWorld?.elements;
  if (e !== undefined && e.length >= 15) {
    const position: Vec3Like = {
      x: finite(e[12], finite(camera.position.x)),
      y: finite(e[13], finite(camera.position.y)),
      z: finite(e[14], finite(camera.position.z)),
    };
    const forward = normalize3(-e[8], -e[9], -e[10], { x: 0, y: 0, z: -1 });
    const up = normalize3(e[4], e[5], e[6], { x: 0, y: 1, z: 0 });
    return { position, forward, up };
  }
  return {
    position: {
      x: finite(camera.position.x),
      y: finite(camera.position.y),
      z: finite(camera.position.z),
    },
    forward: { x: 0, y: 0, z: -1 },
    up: { x: 0, y: 1, z: 0 },
  };
}

/**
 * Syncs WebAudio's `AudioListener` position and orientation to the active camera pose.
 * Supports both modern `AudioParam` properties (`positionX`, `forwardX`, `upX`) and
 * legacy `setPosition` / `setOrientation` methods.
 */
export function syncAudioListener(context: AudioContext, pose: ListenerPose): boolean {
  const listener = context.listener as
    | (AudioListener & {
        setPosition?: (x: number, y: number, z: number) => void;
        setOrientation?: (
          fx: number,
          fy: number,
          fz: number,
          ux: number,
          uy: number,
          uz: number,
        ) => void;
      })
    | undefined;
  if (listener === undefined) return false;
  try {
    const now = finite(context.currentTime);
    const px = finite(pose.position.x);
    const py = finite(pose.position.y);
    const pz = finite(pose.position.z);
    const forward = normalize3(pose.forward.x, pose.forward.y, pose.forward.z, {
      x: 0,
      y: 0,
      z: -1,
    });
    const up = normalize3(pose.up.x, pose.up.y, pose.up.z, { x: 0, y: 1, z: 0 });

    const modernPos =
      setParam(listener.positionX, px, now) &&
      setParam(listener.positionY, py, now) &&
      setParam(listener.positionZ, pz, now);
    if (!modernPos && typeof listener.setPosition === 'function') {
      listener.setPosition(px, py, pz);
    }

    const modernOrient =
      setParam(listener.forwardX, forward.x, now) &&
      setParam(listener.forwardY, forward.y, now) &&
      setParam(listener.forwardZ, forward.z, now) &&
      setParam(listener.upX, up.x, now) &&
      setParam(listener.upY, up.y, now) &&
      setParam(listener.upZ, up.z, now);
    if (!modernOrient && typeof listener.setOrientation === 'function') {
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
    return true;
  } catch {
    return false;
  }
}

/** Positions a `PannerNode` in 3D world space using AudioParams or legacy `setPosition`. */
export function positionPanner(panner: PannerNode, position: Vec3Like, now: number): void {
  const px = finite(position.x);
  const py = finite(position.y);
  const pz = finite(position.z);
  const t = finite(now);
  const modern =
    setParam(panner.positionX, px, t) &&
    setParam(panner.positionY, py, t) &&
    setParam(panner.positionZ, pz, t);
  if (!modern && typeof panner.setPosition === 'function') {
    panner.setPosition(px, py, pz);
  }
}

/**
 * Checks whether a 3D island coordinate falls outside the camera's view frustum
 * and computes a non-inverting left/right stereo azimuth pan pointing toward it.
 */
export function offscreenDirection(place: Vec3Like, camera: Camera): OffscreenDirection {
  const px = finite(place.x);
  const py = finite(place.y);
  const pz = finite(place.z);
  _viewSpot.set(px, py, pz).applyMatrix4(camera.matrixWorldInverse);
  const horiz = Math.hypot(_viewSpot.x, _viewSpot.z);
  const rawPan = horiz > 1e-4 && Number.isFinite(horiz) ? _viewSpot.x / horiz : 0;
  const behind = _viewSpot.z >= 0;

  let offscreen = behind;
  if (!behind && camera.projectionMatrix !== undefined) {
    _ndcSpot.copy(_viewSpot).applyMatrix4(camera.projectionMatrix);
    const inNdc =
      Number.isFinite(_ndcSpot.x) &&
      Number.isFinite(_ndcSpot.y) &&
      Number.isFinite(_ndcSpot.z) &&
      Math.abs(_ndcSpot.x) <= 1.02 &&
      Math.abs(_ndcSpot.y) <= 1.02 &&
      _ndcSpot.z >= -1 &&
      _ndcSpot.z <= 1;
    offscreen = !inNdc;
  }
  const pan = Math.max(-0.95, Math.min(0.95, rawPan * (offscreen ? 1.15 : 0.75)));
  return { offscreen, pan };
}

/**
 * Pooled 3D WebAudio `PannerNode` manager configured for HRTF binaural positioning
 * with inverse-distance rolloff. Reuses `PannerNode` instances across voices to avoid
 * WebAudio node churn and returns `null` when unavailable or exhausted so callers
 * can fall back seamlessly to `StereoPannerNode`.
 */
export class HrtfPannerPool {
  readonly #context: AudioContext;
  readonly #maxSize: number;
  readonly #panningModel: PanningModelType;
  readonly #distanceModel: DistanceModelType;
  readonly #refDistance: number;
  readonly #maxDistance: number;
  readonly #rolloffFactor: number;
  readonly #idle: PannerNode[] = [];
  readonly #active = new Set<PannerNode>();
  #totalCreated = 0;
  #broken = false;
  #disposed = false;

  constructor(context: AudioContext, config: HrtfPoolConfig = {}) {
    this.#context = context;
    this.#maxSize = Math.max(1, Math.round(config.maxSize ?? HRTF_DEFAULT_POOL_SIZE));
    this.#panningModel = config.panningModel ?? 'HRTF';
    this.#distanceModel = config.distanceModel ?? 'inverse';
    this.#refDistance = config.refDistance ?? HRTF_REF_DISTANCE;
    this.#maxDistance = config.maxDistance ?? HRTF_MAX_DISTANCE;
    this.#rolloffFactor = config.rolloffFactor ?? HRTF_ROLLOFF_FACTOR;
    this.#broken = typeof context.createPanner !== 'function';
  }

  /** True when the underlying `AudioContext` supports `createPanner` and has not errored. */
  get supported(): boolean {
    return !this.#broken && !this.#disposed;
  }

  /** Number of `PannerNode` instances currently checked out to active voices. */
  get inUse(): number {
    return this.#active.size;
  }

  /** Number of idle `PannerNode` instances currently cached and ready for instant reuse. */
  get available(): number {
    return this.#idle.length;
  }

  /** Total `PannerNode` instances allocated by this pool over its lifetime (<= maxSize). */
  get totalCreated(): number {
    return this.#totalCreated;
  }

  /**
   * Acquires a configured HRTF `PannerNode` positioned at `position`, reusing a pooled
   * node whenever possible. Returns `null` if `createPanner` is unsupported or the pool
   * is at capacity (signaling the caller to use the stereo panner fallback).
   */
  acquire(position: Vec3Like, atTime?: number): PannerNode | null {
    if (!this.supported) return null;
    let node = this.#idle.pop();
    if (node === undefined) {
      if (this.#totalCreated >= this.#maxSize) return null;
      try {
        node = this.#createConfigured();
        this.#totalCreated += 1;
      } catch {
        this.#broken = true;
        return null;
      }
    }
    try {
      positionPanner(node, position, atTime ?? this.#context.currentTime);
    } catch {
      this.#safeDisconnect(node);
      this.#idle.push(node);
      return null;
    }
    this.#active.add(node);
    return node;
  }

  /** Disconnects a checked-out `PannerNode` and returns it to the idle pool for reuse. */
  release(node: PannerNode): void {
    if (!this.#active.delete(node)) return;
    this.#safeDisconnect(node);
    if (!this.#disposed) {
      this.#idle.push(node);
    }
  }

  /** Disconnects and clears every pooled node. */
  dispose(): void {
    this.#disposed = true;
    for (const node of this.#active) this.#safeDisconnect(node);
    for (const node of this.#idle) this.#safeDisconnect(node);
    this.#active.clear();
    this.#idle.length = 0;
  }

  #createConfigured(): PannerNode {
    const panner = this.#context.createPanner();
    panner.panningModel = this.#panningModel;
    panner.distanceModel = this.#distanceModel;
    panner.refDistance = this.#refDistance;
    panner.maxDistance = this.#maxDistance;
    panner.rolloffFactor = this.#rolloffFactor;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;
    panner.coneOuterGain = 0;
    return panner;
  }

  #safeDisconnect(node: PannerNode): void {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}
