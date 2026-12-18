/**
 * First-class Web Gamepad API support for Shattersky 2.0.
 *
 * Polls standard gamepads with radial deadzone filtering, a smooth quadratic
 * deflection curve, rising-edge button triggers, and optional D-pad repeat for
 * menu and staging-drawer navigation. Operates strictly without browser
 * pointer-capture locks so mouse, touch, keyboard, and gamepad seamlessly
 * coexist on desktop and handheld devices.
 */

export const DEFAULT_GAMEPAD_DEADZONE = 0.16;
export const DEFAULT_TRIGGER_THRESHOLD = 0.45;
export const DEFAULT_DPAD_REPEAT_DELAY = 0.38;
export const DEFAULT_DPAD_REPEAT_INTERVAL = 0.14;

/** Standard W3C Gamepad axis indices. */
export const GAMEPAD_AXIS = {
  LEFT_X: 0,
  LEFT_Y: 1,
  RIGHT_X: 2,
  RIGHT_Y: 3,
} as const;

/** Standard W3C Gamepad button indices. */
export const GAMEPAD_BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

export type GamepadDirection = 'up' | 'down' | 'left' | 'right';

export interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value?: number;
}

export interface GamepadLike {
  readonly id?: string;
  readonly index?: number;
  readonly connected?: boolean;
  readonly mapping?: string;
  readonly axes: readonly number[];
  readonly buttons: readonly (GamepadButtonLike | undefined)[];
}

export type GamepadReader = () => readonly (GamepadLike | null | undefined)[];

export interface StickVector {
  readonly x: number;
  readonly y: number;
}

export interface GamepadButtonEdges {
  readonly a: boolean;
  readonly b: boolean;
  readonly x: boolean;
  readonly y: boolean;
  readonly lb: boolean;
  readonly rb: boolean;
  readonly lt: boolean;
  readonly rt: boolean;
  readonly back: boolean;
  readonly start: boolean;
}

/** Per-frame normalized gamepad input consumed by the game loop and menus. */
export interface GamepadFrame {
  readonly connected: boolean;
  readonly id: string | null;
  /** Left stick horizontal pan (-1..1). Positive pans right. */
  readonly panX: number;
  /** Left stick vertical pan (-1..1). Positive pans up/forward on screen. */
  readonly panY: number;
  /** Right stick horizontal camera orbit (-1..1). Positive turns right. */
  readonly orbitDelta: number;
  /** Right stick vertical camera zoom (-1..1). Negative zooms in, positive zooms out. */
  readonly zoomDelta: number;
  /** Bumper cycle delta: -1 on LB press, +1 on RB press, 0 otherwise. */
  readonly cycleDelta: -1 | 0 | 1;
  readonly cyclePrev: boolean;
  readonly cycleNext: boolean;
  /** Primary confirm / land / order (`A` or `RT` rising edge). */
  readonly confirm: boolean;
  /** Cancel / back / secondary (`B` or `LT` rising edge). */
  readonly cancel: boolean;
  /** Paragon power slot 1 (`X` rising edge). */
  readonly power1: boolean;
  /** Paragon power slot 2 (`Y` rising edge). */
  readonly power2: boolean;
  /** Rally Flare trigger (`LT` rising edge). */
  readonly rallyFlare: boolean;
  /** Pause toggle (`Start` rising edge). */
  readonly togglePause: boolean;
  /** Paragon Follow-Cam toggle (`Back / Select` rising edge). */
  readonly toggleFollowCam: boolean;
  /** Menu & staging-drawer focus direction from D-pad (`buttons[12..15]`). */
  readonly menuDirection: GamepadDirection | null;
  /** Rising-edge flags for individual standard buttons. */
  readonly buttons: GamepadButtonEdges;
  /** True when any stick exceeded deadzone or any action edge fired. */
  readonly anyInput: boolean;
}

export interface GamepadControllerOptions {
  /** Radial stick deadzone in [0, 0.95]. Defaults to `0.16`. */
  readonly deadzone?: number;
  /** Analog trigger press threshold in (0, 1]. Defaults to `0.45`. */
  readonly triggerThreshold?: number;
  /** Hold delay (seconds) before held D-pad starts repeating. Defaults to `0.38`. */
  readonly repeatDelaySec?: number;
  /** Repeat interval (seconds) while D-pad remains held. Defaults to `0.14`. */
  readonly repeatIntervalSec?: number;
  /** Injectable gamepad list reader; defaults to `navigator.getGamepads?.()`. */
  readonly readGamepads?: GamepadReader;
}

const IDLE_BUTTONS: GamepadButtonEdges = {
  a: false,
  b: false,
  x: false,
  y: false,
  lb: false,
  rb: false,
  lt: false,
  rt: false,
  back: false,
  start: false,
};

export const IDLE_GAMEPAD_FRAME: GamepadFrame = {
  connected: false,
  id: null,
  panX: 0,
  panY: 0,
  orbitDelta: 0,
  zoomDelta: 0,
  cycleDelta: 0,
  cyclePrev: false,
  cycleNext: false,
  confirm: false,
  cancel: false,
  power1: false,
  power2: false,
  rallyFlare: false,
  togglePause: false,
  toggleFollowCam: false,
  menuDirection: null,
  buttons: IDLE_BUTTONS,
  anyInput: false,
};

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function defaultReadGamepads(): readonly (GamepadLike | null | undefined)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    return navigator.getGamepads() ?? [];
  } catch {
    return [];
  }
}

/**
 * Applies a circular radial deadzone and smooth quadratic deflection curve to
 * a 2-axis analog stick pair so small drift is zeroed and gentle deflections
 * offer fine control without diagonal snapping.
 */
export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = DEFAULT_GAMEPAD_DEADZONE,
): StickVector {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const dz = Number.isFinite(deadzone) ? clamp(deadzone, 0, 0.95) : DEFAULT_GAMEPAD_DEADZONE;
  const magnitude = Math.hypot(x, y);
  if (magnitude <= dz || magnitude === 0) {
    return { x: 0, y: 0 };
  }
  const clamped = Math.min(1, magnitude);
  const rescaled = (clamped - dz) / (1 - dz);
  const curved = rescaled * rescaled;
  const scale = curved / magnitude;
  return {
    x: x * scale,
    y: y * scale,
  };
}

function pickActiveGamepad(pads: readonly (GamepadLike | null | undefined)[]): GamepadLike | null {
  let fallback: GamepadLike | null = null;
  for (const pad of pads) {
    if (pad === null || pad === undefined) continue;
    if (pad.connected === false) continue;
    if (pad.mapping === 'standard') return pad;
    fallback ??= pad;
  }
  return fallback;
}

function readAxis(pad: GamepadLike, index: number): number {
  const value = pad.axes[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isButtonDown(pad: GamepadLike, index: number, threshold: number): boolean {
  const button = pad.buttons[index];
  if (button === undefined) return false;
  if (button.pressed) return true;
  return typeof button.value === 'number' && Number.isFinite(button.value)
    ? button.value >= threshold
    : false;
}

function readDpadDirection(pad: GamepadLike): GamepadDirection | null {
  const up = isButtonDown(pad, GAMEPAD_BUTTON.DPAD_UP, 0.5);
  const down = isButtonDown(pad, GAMEPAD_BUTTON.DPAD_DOWN, 0.5);
  const left = isButtonDown(pad, GAMEPAD_BUTTON.DPAD_LEFT, 0.5);
  const right = isButtonDown(pad, GAMEPAD_BUTTON.DPAD_RIGHT, 0.5);
  if (up && !down) return 'up';
  if (down && !up) return 'down';
  if (left && !right) return 'left';
  if (right && !left) return 'right';
  return null;
}

const TRACKED_BUTTON_INDICES: readonly number[] = [
  GAMEPAD_BUTTON.A,
  GAMEPAD_BUTTON.B,
  GAMEPAD_BUTTON.X,
  GAMEPAD_BUTTON.Y,
  GAMEPAD_BUTTON.LB,
  GAMEPAD_BUTTON.RB,
  GAMEPAD_BUTTON.LT,
  GAMEPAD_BUTTON.RT,
  GAMEPAD_BUTTON.BACK,
  GAMEPAD_BUTTON.START,
];

export class GamepadController {
  readonly #deadzone: number;
  readonly #triggerThreshold: number;
  readonly #repeatDelaySec: number;
  readonly #repeatIntervalSec: number;
  readonly #readGamepads: GamepadReader;
  readonly #previousDown = new Map<number, boolean>();
  #heldDirection: GamepadDirection | null = null;
  #repeatElapsed = 0;
  #repeating = false;

  constructor(options: GamepadControllerOptions = {}) {
    const dz = options.deadzone ?? DEFAULT_GAMEPAD_DEADZONE;
    this.#deadzone = Number.isFinite(dz) ? clamp(dz, 0, 0.95) : DEFAULT_GAMEPAD_DEADZONE;
    const trigger = options.triggerThreshold ?? DEFAULT_TRIGGER_THRESHOLD;
    this.#triggerThreshold = Number.isFinite(trigger)
      ? clamp(trigger, 0.05, 1)
      : DEFAULT_TRIGGER_THRESHOLD;
    const delay = options.repeatDelaySec ?? DEFAULT_DPAD_REPEAT_DELAY;
    this.#repeatDelaySec = Number.isFinite(delay)
      ? Math.max(0.05, delay)
      : DEFAULT_DPAD_REPEAT_DELAY;
    const interval = options.repeatIntervalSec ?? DEFAULT_DPAD_REPEAT_INTERVAL;
    this.#repeatIntervalSec = Number.isFinite(interval)
      ? Math.max(0.02, interval)
      : DEFAULT_DPAD_REPEAT_INTERVAL;
    this.#readGamepads = options.readGamepads ?? defaultReadGamepads;
  }

  get deadzone(): number {
    return this.#deadzone;
  }

  /** Clears tracked button edges and D-pad repeat timers. */
  reset(): void {
    this.#previousDown.clear();
    this.#heldDirection = null;
    this.#repeatElapsed = 0;
    this.#repeating = false;
  }

  /**
   * Reads the currently connected gamepad and produces a normalized frame.
   * Pass frame delta `dt` (in seconds) to enable smooth D-pad hold repeat in menus.
   */
  poll(dt = 0): GamepadFrame {
    const pad = pickActiveGamepad(this.#readGamepads());
    if (pad === null) {
      if (this.#previousDown.size > 0 || this.#heldDirection !== null) {
        this.reset();
      }
      return IDLE_GAMEPAD_FRAME;
    }

    const left = applyRadialDeadzone(
      readAxis(pad, GAMEPAD_AXIS.LEFT_X),
      readAxis(pad, GAMEPAD_AXIS.LEFT_Y),
      this.#deadzone,
    );
    const right = applyRadialDeadzone(
      readAxis(pad, GAMEPAD_AXIS.RIGHT_X),
      readAxis(pad, GAMEPAD_AXIS.RIGHT_Y),
      this.#deadzone,
    );

    const edges = new Map<number, boolean>();
    for (const index of TRACKED_BUTTON_INDICES) {
      const threshold =
        index === GAMEPAD_BUTTON.LT || index === GAMEPAD_BUTTON.RT ? this.#triggerThreshold : 0.5;
      const down = isButtonDown(pad, index, threshold);
      const wasDown = this.#previousDown.get(index) === true;
      edges.set(index, down && !wasDown);
      this.#previousDown.set(index, down);
    }

    const buttons: GamepadButtonEdges = {
      a: edges.get(GAMEPAD_BUTTON.A) === true,
      b: edges.get(GAMEPAD_BUTTON.B) === true,
      x: edges.get(GAMEPAD_BUTTON.X) === true,
      y: edges.get(GAMEPAD_BUTTON.Y) === true,
      lb: edges.get(GAMEPAD_BUTTON.LB) === true,
      rb: edges.get(GAMEPAD_BUTTON.RB) === true,
      lt: edges.get(GAMEPAD_BUTTON.LT) === true,
      rt: edges.get(GAMEPAD_BUTTON.RT) === true,
      back: edges.get(GAMEPAD_BUTTON.BACK) === true,
      start: edges.get(GAMEPAD_BUTTON.START) === true,
    };

    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const menuDirection = this.#stepDpad(readDpadDirection(pad), safeDt);

    const cyclePrev = buttons.lb;
    const cycleNext = buttons.rb;
    const cycleDelta: -1 | 0 | 1 = cycleNext && !cyclePrev ? 1 : cyclePrev && !cycleNext ? -1 : 0;
    const confirm = buttons.a || buttons.rt;
    const cancel = buttons.b || buttons.lt;
    const power1 = buttons.x;
    const power2 = buttons.y;
    const rallyFlare = buttons.lt;
    const togglePause = buttons.start;
    const toggleFollowCam = buttons.back;

    // Standard gamepad Y axis is -1 up / +1 down; invert left Y so +panY moves up-screen.
    const panX = left.x;
    const panY = left.y === 0 ? 0 : -left.y;
    const orbitDelta = right.x;
    const zoomDelta = right.y;

    const anyInput =
      panX !== 0 ||
      panY !== 0 ||
      orbitDelta !== 0 ||
      zoomDelta !== 0 ||
      cyclePrev ||
      cycleNext ||
      confirm ||
      cancel ||
      power1 ||
      power2 ||
      rallyFlare ||
      togglePause ||
      toggleFollowCam ||
      menuDirection !== null;

    return {
      connected: true,
      id: pad.id ?? null,
      panX,
      panY,
      orbitDelta,
      zoomDelta,
      cycleDelta,
      cyclePrev,
      cycleNext,
      confirm,
      cancel,
      power1,
      power2,
      rallyFlare,
      togglePause,
      toggleFollowCam,
      menuDirection,
      buttons,
      anyInput,
    };
  }

  #stepDpad(current: GamepadDirection | null, dt: number): GamepadDirection | null {
    if (current === null) {
      this.#heldDirection = null;
      this.#repeatElapsed = 0;
      this.#repeating = false;
      return null;
    }
    if (current !== this.#heldDirection) {
      this.#heldDirection = current;
      this.#repeatElapsed = 0;
      this.#repeating = false;
      return current;
    }
    if (dt <= 0) return null;
    this.#repeatElapsed += dt;
    const threshold = this.#repeating ? this.#repeatIntervalSec : this.#repeatDelaySec;
    if (this.#repeatElapsed >= threshold) {
      this.#repeatElapsed -= threshold;
      this.#repeating = true;
      return current;
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// DOM Focus Navigation Helper for Menus & Staging Drawer
// ---------------------------------------------------------------------------

export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface FocusableElement {
  focus(): void;
  readonly disabled?: boolean;
  readonly hidden?: boolean;
  getAttribute?(name: string): string | null;
  getBoundingClientRect?(): RectLike;
  readonly ownerDocument?: { readonly activeElement: unknown } | null;
}

export interface FocusRoot {
  querySelectorAll(selectors: string): Iterable<FocusableElement>;
  readonly activeElement?: unknown;
  readonly ownerDocument?: { readonly activeElement: unknown } | null;
}

export const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isElementEligible(element: FocusableElement): boolean {
  if (element.disabled === true || element.hidden === true) return false;
  if (element.getAttribute?.('aria-disabled') === 'true') return false;
  if (element.getAttribute?.('aria-hidden') === 'true') return false;
  if (typeof element.getBoundingClientRect === 'function') {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return false;
  }
  return true;
}

function centerOf(element: FocusableElement): { readonly x: number; readonly y: number } | null {
  if (typeof element.getBoundingClientRect !== 'function') return null;
  const rect = element.getBoundingClientRect();
  return {
    x: rect.left + rect.width * 0.5,
    y: rect.top + rect.height * 0.5,
  };
}

function activeElementOf(root: FocusRoot): unknown {
  if (root.activeElement !== undefined && root.activeElement !== null) {
    return root.activeElement;
  }
  if (
    root.ownerDocument?.activeElement !== undefined &&
    root.ownerDocument.activeElement !== null
  ) {
    return root.ownerDocument.activeElement;
  }
  if (typeof document !== 'undefined') {
    return document.activeElement;
  }
  return null;
}

/**
 * Moves DOM focus across visible interactive elements within `root` using 2D
 * spatial geometry (with clean DOM-order wraparound at edges) so gamepads can
 * drive the Asymmetric Left-Blade menu, Staging Drawer, Relic Draft, and
 * Settings screens without pointer capture.
 */
export function moveGamepadFocus(
  direction: GamepadDirection,
  root: FocusRoot | null | undefined = typeof document !== 'undefined' ? document : null,
): FocusableElement | null {
  if (root === null || root === undefined) return null;

  const candidates: FocusableElement[] = [];
  for (const el of root.querySelectorAll(FOCUSABLE_SELECTOR)) {
    if (isElementEligible(el)) candidates.push(el);
  }
  if (candidates.length === 0) return null;

  const active = activeElementOf(root);
  const activeIndex = candidates.findIndex((el) => el === active);
  if (activeIndex < 0) {
    const first = candidates[0]!;
    first.focus();
    return first;
  }

  const current = candidates[activeIndex]!;
  const origin = centerOf(current);
  let chosen: FocusableElement | null = null;

  if (origin !== null) {
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < candidates.length; i++) {
      if (i === activeIndex) continue;
      const candidate = candidates[i]!;
      const pos = centerOf(candidate);
      if (pos === null) continue;

      let primary: number;
      let secondary: number;
      switch (direction) {
        case 'right':
          primary = pos.x - origin.x;
          secondary = Math.abs(pos.y - origin.y);
          break;
        case 'left':
          primary = origin.x - pos.x;
          secondary = Math.abs(pos.y - origin.y);
          break;
        case 'down':
          primary = pos.y - origin.y;
          secondary = Math.abs(pos.x - origin.x);
          break;
        case 'up':
          primary = origin.y - pos.y;
          secondary = Math.abs(pos.x - origin.x);
          break;
      }

      if (primary <= 1) continue;
      // Strongly prefer aligned elements in the same row/column over diagonals.
      const score = primary + secondary * 2.5;
      if (score < bestScore) {
        bestScore = score;
        chosen = candidate;
      }
    }
  }

  if (chosen === null) {
    const step = direction === 'down' || direction === 'right' ? 1 : -1;
    const wrappedIndex = (activeIndex + step + candidates.length) % candidates.length;
    chosen = candidates[wrappedIndex]!;
  }

  chosen.focus();
  return chosen;
}
