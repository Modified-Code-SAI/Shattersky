/**
 * How the moving parts of a building move, as plain sums with no drawing in
 * them: the part that rises out of the ground when a hidden building wakes,
 * the part that drops and climbs back when a building fires, and the part
 * that spins.
 *
 * The model list says which part moves which way, and how far (see
 * `PartEntry` in `assets/model-convert.ts`). `structures.ts` asks here where
 * each part is, each frame.
 */

/** How long a `rise` part takes to come up, or to go back down, in seconds. */
export const WAKE_SECONDS = 0.5;
/** How long a `drop` part takes to fall, and then to climb back, in seconds. */
export const DROP_SECONDS = 0.1;
export const CLIMB_SECONDS = 1;
/** How fast a `spin` part turns when the model list does not say, in radians a second. */
export const SPIN_SPEED = 1.6;

/** Where a building's `rise` and `drop` parts are in their movements. */
export interface PartState {
  /** 0 while the building lies hidden with its part lowered, 1 once the part is fully up. */
  woken: number;
  /** 0 at rest, 1 at the bottom of a drop. */
  dropped: number;
  /** True from the moment the building fires until its part reaches the bottom. */
  falling: boolean;
  /** How long the fall it is in takes from top to bottom, in seconds. */
  fallSeconds: number;
}

export function restingParts(): PartState {
  return { woken: 0, dropped: 0, falling: false, fallSeconds: DROP_SECONDS };
}

/** Moves the parts on by the time since the last frame. `hidden` is the building's own. */
export function stepParts(state: PartState, hidden: boolean, seconds: number): void {
  const step = seconds / WAKE_SECONDS;
  state.woken = hidden ? Math.max(0, state.woken - step) : Math.min(1, state.woken + step);
  if (state.falling) {
    state.dropped += seconds / state.fallSeconds;
    if (state.dropped >= 1) {
      state.dropped = 1;
      state.falling = false;
    }
  } else {
    state.dropped = Math.max(0, state.dropped - seconds / CLIMB_SECONDS);
  }
}

/** The building fired: its `drop` part falls from wherever it is. */
export function fireParts(state: PartState): void {
  // A part already on its way down for a wind-up keeps its own time.
  if (!state.falling) state.fallSeconds = DROP_SECONDS;
  state.falling = true;
}

/**
 * The building began an attack that lands in `seconds`: its `drop` part
 * falls from wherever it is, timed to reach the bottom as the attack lands.
 * The Repulsor Pylon's ring comes down like this, and its wave goes out as
 * the ring arrives.
 */
export function windParts(state: PartState, seconds: number): void {
  state.falling = true;
  // What is left of the way down, in the time that is left.
  state.fallSeconds = Math.max(0.02, seconds) / Math.max(0.05, 1 - state.dropped);
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * How far below its place in the model a `rise` part is drawn: its whole
 * travel while the building is hidden, nothing once it is up. It starts and
 * stops gently.
 */
export function riseDepth(travel: number, woken: number): number {
  return travel * (1 - ease(Math.min(1, Math.max(0, woken))));
}

/**
 * How far below its place in the model a `drop` part is drawn. It falls
 * hard, and settles gently as it climbs back.
 */
export function dropDepth(travel: number, dropped: number): number {
  return travel * ease(Math.min(1, Math.max(0, dropped)));
}

/** How far a `spin` part has turned, in radians. `speed` is the model list's, if it gave one. */
export function spinAngle(time: number, speed: number | undefined): number {
  return time * (speed ?? SPIN_SPEED);
}
