/**
 * Pure, deterministic AAA UI foundation utilities adapted from `/design-game`
 * Volume 05 recipes (`hud_fit_planner.mjs`, `ui_focus_and_layer_manager.mjs`,
 * and live-canvas camera choreography).
 *
 * Zero top-level browser side effects so Node/Vitest unit tests verify every
 * invariant without a DOM.
 */

export const FIT_MIN = 0.5;
export const FIT_MAX = 1.0;
export const FIT_STEP = 0.025;
export const DROP_BELOW = 0.8;

export const MAX_TOP_COMPACT = 4;
export const MAX_BOTTOM_TIGHT = 2;
export const EMERGENCY_TOP_COMPACT = 5;
export const EMERGENCY_BOTTOM_TIGHT = 3;

export const DECK_MIN_FONT_PX = 12;
export const DECK_HARD_FLOOR_PX = 9;
export const ULTRAWIDE_DEFAULT_ASPECT = 16 / 9;

export interface SafeZoneRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rect: readonly [number, number, number, number];
  readonly clamped: boolean;
  readonly aspect: number;
}

export interface HudRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface OverflowStatus {
  readonly topOverflow: boolean;
  readonly bottomOverflow: boolean;
  readonly columnsOverflow: boolean;
  readonly any: boolean;
}

export interface FitProbe {
  readonly fit: number;
  readonly topCompact: number;
  readonly bottomTight: number;
  readonly dropSecondary: boolean;
  readonly viewportW: number;
  readonly viewportH: number;
  readonly uiScale: number;
  readonly textScale: number;
  readonly safeZone: SafeZoneRect;
}

export interface FitPlan {
  readonly fit: number;
  readonly topCompact: number;
  readonly bottomTight: number;
  readonly dropSecondary: boolean;
  readonly overflowResolved: boolean;
  readonly remainingOverflow: OverflowStatus;
  readonly preservedUserScale: boolean;
  readonly effectiveScale: number;
  readonly safeZone: SafeZoneRect;
  readonly isUltrawide: boolean;
  readonly isSteamDeck: boolean;
  readonly deckFontPasses: boolean;
}

function quantizeFit(stepIndex: number): number {
  const maxSteps = Math.round((FIT_MAX - FIT_MIN) / FIT_STEP);
  const clamped = Math.max(0, Math.min(maxSteps, stepIndex));
  return Number((FIT_MIN + clamped * FIT_STEP).toFixed(3));
}

/** Computes centered 16:9 HUD safe rect on 21:9 / 32:9 ultrawide displays. */
export function computeSafeZoneRect(
  viewportW: number,
  viewportH: number,
  maxAspect = ULTRAWIDE_DEFAULT_ASPECT,
): SafeZoneRect {
  const w = Math.max(1, Number(viewportW) || 1920);
  const h = Math.max(1, Number(viewportH) || 1080);
  const aspect = w / h;
  const maxA = Math.max(1, Number(maxAspect) || ULTRAWIDE_DEFAULT_ASPECT);
  if (aspect > maxA + 0.001) {
    const safeW = Math.round(h * maxA);
    const x = Math.round((w - safeW) / 2);
    return {
      x,
      y: 0,
      width: safeW,
      height: Math.round(h),
      rect: [x, 0, safeW, Math.round(h)],
      clamped: true,
      aspect: Number(aspect.toFixed(4)),
    };
  }
  return {
    x: 0,
    y: 0,
    width: Math.round(w),
    height: Math.round(h),
    rect: [0, 0, Math.round(w), Math.round(h)],
    clamped: false,
    aspect: Number(aspect.toFixed(4)),
  };
}

function defaultMeasureOverflow(probe: FitProbe): OverflowStatus {
  const eff = probe.fit * probe.uiScale * probe.textScale;
  const topWidthNeed = (1140 - probe.topCompact * 140) * eff;
  const bottomWidthNeed = (960 - probe.bottomTight * 125) * eff;
  const verticalNeed = (196 - (probe.topCompact >= 3 ? 24 : 0)) * eff;
  const topOverflow = topWidthNeed > probe.safeZone.width - 24;
  const bottomOverflow = bottomWidthNeed > probe.safeZone.width - 24;
  const columnsOverflow = verticalNeed > probe.safeZone.height * 0.34;
  return {
    topOverflow,
    bottomOverflow,
    columnsOverflow,
    any: topOverflow || bottomOverflow || columnsOverflow,
  };
}

function normalizeOverflow(raw: boolean | Partial<OverflowStatus>): OverflowStatus {
  if (typeof raw === 'boolean') {
    return { topOverflow: raw, bottomOverflow: raw, columnsOverflow: false, any: raw };
  }
  const topOverflow = Boolean(raw.topOverflow);
  const bottomOverflow = Boolean(raw.bottomOverflow);
  const columnsOverflow = Boolean(raw.columnsOverflow);
  const any =
    typeof raw.any === 'boolean' ? raw.any : topOverflow || bottomOverflow || columnsOverflow;
  return { topOverflow, bottomOverflow, columnsOverflow, any };
}

/**
 * Pure collapse-first responsive HUD fit solver:
 * 1. Keeps player UI scale at 1.0 while stepping `topCompact` (0..4) & `bottomTight` (0..2).
 * 2. Steps `--hud-fit` down in exact 0.025 increments only if still overflowing.
 * 3. Sheds secondary chrome strictly below `DROP_BELOW` (0.80).
 */
export function planFit(
  options: {
    readonly viewportW?: number;
    readonly viewportH?: number;
    readonly uiScale?: number;
    readonly textScale?: number;
    readonly baseFontPx?: number;
    readonly maxHudAspect?: number;
    readonly measureOverflow?: (probe: FitProbe) => boolean | Partial<OverflowStatus>;
  } = {},
): FitPlan {
  const vpW = Math.max(1, Number(options.viewportW) || 1920);
  const vpH = Math.max(1, Number(options.viewportH) || 1080);
  const uScale = Math.max(0.5, Number(options.uiScale) || 1);
  const tScale = Math.max(0.5, Number(options.textScale) || 1);
  const baseFontPx = Math.max(8, Number(options.baseFontPx) || 14);
  const safeZone = computeSafeZoneRect(vpW, vpH, options.maxHudAspect);
  const probeFn = options.measureOverflow ?? defaultMeasureOverflow;

  const check = (fit: number, topCompact: number, bottomTight: number): OverflowStatus =>
    normalizeOverflow(
      probeFn({
        fit,
        topCompact,
        bottomTight,
        dropSecondary: fit < DROP_BELOW,
        viewportW: vpW,
        viewportH: vpH,
        uiScale: uScale,
        textScale: tScale,
        safeZone,
      }),
    );

  let topCompact = 0;
  let bottomTight = 0;
  let fit = FIT_MAX;
  let status = check(fit, topCompact, bottomTight);

  while (status.any && (topCompact < MAX_TOP_COMPACT || bottomTight < MAX_BOTTOM_TIGHT)) {
    let progressed = false;
    if (status.topOverflow && topCompact < MAX_TOP_COMPACT) {
      topCompact += 1;
      progressed = true;
    }
    if (status.bottomOverflow && bottomTight < MAX_BOTTOM_TIGHT) {
      bottomTight += 1;
      progressed = true;
    }
    if (!progressed) {
      if (topCompact < MAX_TOP_COMPACT) topCompact += 1;
      else if (bottomTight < MAX_BOTTOM_TIGHT) bottomTight += 1;
    }
    status = check(fit, topCompact, bottomTight);
  }

  const maxStepIndex = Math.round((FIT_MAX - FIT_MIN) / FIT_STEP);
  if (status.any) {
    for (let idx = maxStepIndex - 1; idx >= 0; idx -= 1) {
      const candidate = quantizeFit(idx);
      const res = check(candidate, topCompact, bottomTight);
      fit = candidate;
      status = res;
      if (!res.any) break;
    }
  }

  const dropSecondary = fit < DROP_BELOW;
  if (status.any && dropSecondary) {
    topCompact = Math.max(topCompact, EMERGENCY_TOP_COMPACT);
    bottomTight = Math.max(bottomTight, EMERGENCY_BOTTOM_TIGHT);
    status = check(fit, topCompact, bottomTight);
  }

  const effectivePx = baseFontPx * uScale * tScale * fit;
  return {
    fit,
    topCompact,
    bottomTight,
    dropSecondary,
    overflowResolved: !status.any,
    remainingOverflow: status,
    preservedUserScale: fit === FIT_MAX,
    effectiveScale: Number((fit * uScale).toFixed(3)),
    safeZone,
    isUltrawide: safeZone.clamped,
    isSteamDeck: vpW <= 1280 && vpH <= 820 && vpW >= 1024,
    deckFontPasses: effectivePx >= DECK_MIN_FONT_PX,
  };
}

/**
 * Pushes floating 3D-projected world markers and building proximity rings outside
 * padded corner/edge HUD exclusion rects so widgets never clip behind bars.
 */
export function applyHudExclusion(
  x: number,
  y: number,
  w: number,
  h: number,
  rects: readonly HudRect[],
  vpW: number,
  vpH: number,
  pad = 12,
): { readonly x: number; readonly y: number } {
  let mx = Math.max(pad + w / 2, Math.min(vpW - pad - w / 2, x));
  let my = Math.max(pad + h / 2, Math.min(vpH - pad - h / 2, y));
  for (const r of rects) {
    const l = r.left - pad;
    const ri = r.right + pad;
    const t = r.top - pad;
    const b = r.bottom + pad;
    if (mx + w / 2 > l && mx - w / 2 < ri && my + h / 2 > t && my - h / 2 < b) {
      const pL = mx + w / 2 - l;
      const pR = ri - (mx - w / 2);
      const pT = my + h / 2 - t;
      const pB = b - (my - h / 2);
      const m = Math.min(pL, pR, pT, pB);
      if (m === pL) mx -= pL;
      else if (m === pR) mx += pR;
      else if (m === pT) my -= pT;
      else my += pB;
    }
  }
  mx = Math.max(pad + w / 2, Math.min(vpW - pad - w / 2, mx));
  my = Math.max(pad + h / 2, Math.min(vpH - pad - h / 2, my));
  return { x: Math.round(mx), y: Math.round(my) };
}

/**
 * Non-Jumping Live Panel Law (Vol 05 Ch 04):
 * Normalizes blank live lines to `\u00a0` so line-height never collapses and
 * places volatile/conditional buttons at the tail so stable buttons never shift.
 */
export function normalizeLiveLine(text: string | null | undefined): string {
  return text === undefined || text === null || text === '' ? '\u00a0' : text;
}

export function orderStableActions<T extends { readonly volatile?: boolean }>(
  actions: readonly T[],
): readonly T[] {
  const pinned: T[] = [];
  const volatile: T[] = [];
  for (const action of actions) {
    if (action.volatile === true) volatile.push(action);
    else pinned.push(action);
  }
  return [...pinned, ...volatile];
}

export type InputGlyphKind = 'kbm' | 'xbox' | 'dualsense' | 'switch' | 'touch';
export type InputModality = 'pointer' | 'keyboard' | 'gamepad';

/** Classifies gamepad vendor/name into authentic controller glyph family. */
export function classifyGamepadId(idString = ''): 'dualsense' | 'switch' | 'xbox' {
  const s = idString.toLowerCase();
  if (
    s.includes('054c') ||
    s.includes('dualsense') ||
    s.includes('dualshock') ||
    s.includes('playstation')
  ) {
    return 'dualsense';
  }
  if (
    s.includes('057e') ||
    s.includes('switch') ||
    s.includes('joy-con') ||
    s.includes('pro controller')
  ) {
    return 'switch';
  }
  return 'xbox';
}

/**
 * Capture-phase input modality tracker (Law 2: Pointer-vs-Keyboard Focus Return).
 * Tracks whether the latest interaction came from pointer, keyboard, or gamepad,
 * plus debounced glyph family with 0.25 stick deadzone hysteresis.
 */
export interface InputTracker {
  getLastModality(): InputModality;
  getGlyph(): InputGlyphKind;
  recordPointer(pointerType?: string, nowMs?: number): void;
  recordKeyboard(nowMs?: number): void;
  recordGamepad(padId?: string, stickMagnitude?: number, pressed?: boolean, nowMs?: number): void;
  subscribe(listener: (glyph: InputGlyphKind) => void): () => void;
}

export function createInputTracker(
  options: { readonly stickDeadzone?: number; readonly debounceMs?: number } = {},
): InputTracker {
  const deadzone = Math.max(0.05, Math.min(0.95, options.stickDeadzone ?? 0.25));
  const debounceMs = Math.max(0, options.debounceMs ?? 180);
  let modality: InputModality = 'keyboard';
  let glyph: InputGlyphKind = 'kbm';
  let lastSwapMs = Number.NEGATIVE_INFINITY;
  const listeners = new Set<(next: InputGlyphKind) => void>();

  const setGlyph = (next: InputGlyphKind, nowMs: number): void => {
    if (next === glyph || nowMs - lastSwapMs < debounceMs) return;
    glyph = next;
    lastSwapMs = nowMs;
    for (const fn of listeners) fn(glyph);
  };

  return {
    getLastModality: () => modality,
    getGlyph: () => glyph,
    recordPointer(pointerType = 'mouse', nowMs = performance.now()): void {
      modality = 'pointer';
      setGlyph(pointerType === 'touch' ? 'touch' : 'kbm', nowMs);
    },
    recordKeyboard(nowMs = performance.now()): void {
      modality = 'keyboard';
      setGlyph('kbm', nowMs);
    },
    recordGamepad(
      padId = '',
      stickMagnitude = 0,
      pressed = false,
      nowMs = performance.now(),
    ): void {
      if (!pressed && stickMagnitude < deadzone) return;
      modality = 'gamepad';
      setGlyph(classifyGamepadId(padId), nowMs);
    },
    subscribe(listener: (next: InputGlyphKind) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let sharedTracker: InputTracker | null = null;
let sharedTrackerBound = false;

/** Returns the singleton browser input modality tracker (idempotent capture listener). */
export function getSharedInputTracker(): InputTracker {
  sharedTracker ??= createInputTracker();
  if (!sharedTrackerBound && typeof window !== 'undefined') {
    sharedTrackerBound = true;
    window.addEventListener(
      'pointerdown',
      (event: PointerEvent) => {
        sharedTracker?.recordPointer(event.pointerType);
      },
      true,
    );
    window.addEventListener(
      'keydown',
      () => {
        sharedTracker?.recordKeyboard();
      },
      true,
    );
  }
  return sharedTracker;
}

/**
 * Native form control arrow carve-out (Vol 05 Ch 01/04): ensures menu navigation
 * never steals ArrowLeft/Right from range sliders, text inputs, or selects.
 */
export function isNativeArrowKeyTarget(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toUpperCase();
  const isLR = key === 'ArrowLeft' || key === 'ArrowRight';
  const isUD = key === 'ArrowUp' || key === 'ArrowDown';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return isLR || isUD;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type.toLowerCase();
    if (
      type === 'range' ||
      type === 'text' ||
      type === 'search' ||
      type === 'number' ||
      type === 'email'
    ) {
      return isLR;
    }
  }
  return false;
}

/**
 * Smooth title-to-play / menu camera interpolation (Vol 05 Ch 01) with cubic
 * ease-out and subtle vertical arc; snaps cleanly to destination when reducedMotion is on.
 */
export interface CameraPose {
  readonly focusX: number;
  readonly focusZ: number;
  readonly yaw: number;
  readonly distance: number;
  readonly tilt: number;
}

export function sampleMenuCameraPose(
  from: CameraPose,
  to: CameraPose,
  elapsedSec: number,
  durationSec: number,
  reduceMotion: boolean,
): CameraPose & { readonly done: boolean } {
  const t =
    reduceMotion || durationSec <= 0 ? 1 : Math.min(1, Math.max(0, elapsedSec / durationSec));
  const k = 1 - (1 - t) ** 3;
  const lerp = (a: number, b: number): number => a + (b - a) * k;
  // Shortest angular yaw wrap
  const dy = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return {
    focusX: lerp(from.focusX, to.focusX),
    focusZ: lerp(from.focusZ, to.focusZ),
    yaw: from.yaw + dy * k,
    distance: lerp(from.distance, to.distance) + (reduceMotion ? 0 : Math.sin(t * Math.PI) * 0.6),
    tilt: lerp(from.tilt, to.tilt),
    done: t >= 1,
  };
}
