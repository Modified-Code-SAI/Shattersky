/**
 * The pointer: turning presses, drags and the wheel on the 3D view into what
 * they mean. A left press may belong to the controls (placing, landing,
 * painting) or to the camera, and this file keeps the two apart.
 */

export interface PointerSpot {
  readonly clientX: number;
  readonly clientY: number;
  readonly shift: boolean;
}

export interface PointerHandlers {
  /** Asks who owns a left press: true for the controls, false for the camera. */
  wantsPress(spot: PointerSpot): boolean;
  press(spot: PointerSpot): void;
  /** The pointer moved during a press the controls own. */
  drag(spot: PointerSpot): void;
  /** The left button came up after a press the controls owned. */
  release(spot: PointerSpot, dragged: boolean): void;
  /** A left click on the world that the controls did not own and that never moved. */
  click(spot: PointerSpot): void;
  /** A right click. */
  secondary(spot: PointerSpot): void;
  /** A press was cut short: the window lost the pointer. */
  abandon(): void;
  /** A camera drag moved by this many pixels. */
  orbit(dx: number, dy: number): void;
  /** The wheel turned. `amount` is in pixels of scroll; `pinch` marks a trackpad pinch. */
  wheel(amount: number, spot: PointerSpot, pinch: boolean): void;
  /** An Alt + left-click released without dragging: places a 3D tactical map ping. */
  pingClick?(spot: PointerSpot): void;
}

/** A press that moves less than this many pixels is a click. */
const CLICK_SLOP = 6;
/** Pixels of scroll that one line or one page of wheel travel stands for. */
const LINE_HEIGHT = 16;
const PAGE_HEIGHT = 400;

type Press =
  | { readonly kind: 'controls'; readonly id: number; readonly x: number; readonly y: number }
  | {
      readonly kind: 'camera';
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly altClick: boolean;
    }
  | { readonly kind: 'maybeClick'; readonly id: number; readonly x: number; readonly y: number }
  | { readonly kind: 'secondary'; readonly id: number; readonly x: number; readonly y: number };

export class Pointer {
  readonly #handlers: PointerHandlers;
  #press: Press | null = null;
  #moved = false;
  #lastX = 0;
  #lastY = 0;
  #inside = false;
  readonly #touches = new Map<number, { x: number; y: number }>();
  #pinchDist: number | null = null;
  /** Where the pointer is, in window coordinates. */
  clientX = 0;
  clientY = 0;
  shift = false;
  /** True while the pointer is over the 3D view and not over a panel. */
  overView = false;
  #abort: AbortController | null = null;

  constructor(handlers: PointerHandlers) {
    this.#handlers = handlers;
  }

  /** True while a press the controls own is held. */
  get pressing(): boolean {
    return this.#press?.kind === 'controls';
  }

  get spot(): PointerSpot {
    return { clientX: this.clientX, clientY: this.clientY, shift: this.shift };
  }

  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    const controller = new AbortController();
    this.#abort = controller;
    const { signal } = controller;
    canvas.addEventListener('pointerdown', (event) => this.#onDown(canvas, event), { signal });
    canvas.addEventListener('pointermove', (event) => this.#onMove(event), { signal });
    canvas.addEventListener('pointerup', (event) => this.#onUp(event), { signal });
    canvas.addEventListener('pointercancel', (event) => this.#onCancel(event), { signal });
    canvas.addEventListener(
      'pointerenter',
      (event) => {
        this.#track(event);
        this.#inside = true;
        this.overView = true;
      },
      { signal },
    );
    canvas.addEventListener(
      'pointerleave',
      () => {
        this.#inside = false;
        // A captured press keeps reporting moves even from outside the view.
        if (this.#press === null) this.overView = false;
      },
      { signal },
    );
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#track(event);
        const scale =
          event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? PAGE_HEIGHT
            : event.deltaMode === WheelEvent.DOM_DELTA_LINE
              ? LINE_HEIGHT
              : 1;
        // Browsers report a trackpad pinch as a wheel turn with Ctrl held.
        this.#handlers.wheel(event.deltaY * scale, this.spot, event.ctrlKey);
      },
      { passive: false, signal },
    );
    // Shift pressed or let go without moving the mouse still changes what a drag means.
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Shift') this.shift = true;
      },
      { signal },
    );
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key === 'Shift') this.shift = false;
      },
      { signal },
    );
    window.addEventListener(
      'blur',
      () => {
        this.shift = false;
        this.#inside = false;
        this.#touches.clear();
        this.#pinchDist = null;
        this.#pinchMid = null;
        this.#clearLongPress();
        this.#abandon();
      },
      { signal },
    );
  }

  #pinchMid: { x: number; y: number } | null = null;
  #longPressTimer: number | null = null;
  #longPressFired = false;

  #clearLongPress(): void {
    if (this.#longPressTimer !== null) {
      window.clearTimeout(this.#longPressTimer);
      this.#longPressTimer = null;
    }
  }

  detach(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.shift = false;
    this.#inside = false;
    this.overView = false;
    this.#press = null;
    this.#touches.clear();
    this.#pinchDist = null;
    this.#pinchMid = null;
    this.#longPressFired = false;
    this.#clearLongPress();
  }

  #track(event: MouseEvent): void {
    this.clientX = event.clientX;
    this.clientY = event.clientY;
    this.shift = event.shiftKey;
  }

  #onDown(canvas: HTMLCanvasElement, event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      this.#touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.#touches.size >= 2) {
        this.#clearLongPress();
        this.#abandon();
        const pts = [...this.#touches.values()];
        const a = pts[0]!;
        const b = pts[1]!;
        this.#pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
        this.#pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic events may not support pointer capture.
        }
        return;
      }
    }
    if (this.#press !== null) return;
    this.#track(event);
    this.#inside = true;
    this.overView = true;
    const at = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.#moved = false;
    this.#longPressFired = false;
    this.#clearLongPress();
    this.#lastX = event.clientX;
    this.#lastY = event.clientY;

    if (event.button === 1 || (event.button === 0 && event.altKey)) {
      this.#press = { kind: 'camera', ...at, altClick: event.button === 0 && event.altKey };
      // The middle button would otherwise start the browser's own scrolling.
      event.preventDefault();
    } else if (event.button === 0) {
      if (this.#handlers.wantsPress(this.spot)) {
        this.#press = { kind: 'controls', ...at };
        this.#handlers.press(this.spot);
      } else {
        this.#press = { kind: 'maybeClick', ...at };
        if (event.pointerType === 'touch') {
          this.#longPressTimer = window.setTimeout(() => {
            this.#longPressTimer = null;
            if (this.#press?.id === event.pointerId && !this.#moved) {
              this.#longPressFired = true;
              this.#handlers.secondary(this.spot);
            }
          }, 420);
        }
      }
    } else if (event.button === 2) {
      this.#press = { kind: 'secondary', ...at };
    } else {
      return;
    }
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events or detached targets may not support pointer capture.
    }
  }

  #onMove(event: PointerEvent): void {
    if (event.pointerType === 'touch' && this.#touches.has(event.pointerId)) {
      this.#touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.#touches.size >= 2) {
        const pts = [...this.#touches.values()];
        const a = pts[0]!;
        const b = pts[1]!;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        if (this.#pinchDist !== null) {
          const delta = this.#pinchDist - dist;
          if (Math.abs(delta) > 0.5) {
            this.clientX = midX;
            this.clientY = midY;
            this.#handlers.wheel(delta, this.spot, true);
          }
        }
        if (this.#pinchMid !== null) {
          const dx = midX - this.#pinchMid.x;
          const dy = midY - this.#pinchMid.y;
          if (Math.hypot(dx, dy) > 1.2) {
            this.#handlers.orbit(dx, dy);
          }
        }
        this.#pinchDist = dist;
        this.#pinchMid = { x: midX, y: midY };
        return;
      }
    }
    this.#track(event);
    const press = this.#press;
    if (press?.id !== event.pointerId) return;
    if (!this.#moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP) {
      this.#moved = true;
      this.#clearLongPress();
      // The slop itself is not part of the turn.
      this.#lastX = event.clientX;
      this.#lastY = event.clientY;
    }
    // Told of every move as it happens, so a stroke follows the pointer's
    // whole path even when few frames are drawn along the way.
    if (press.kind === 'controls') this.#handlers.drag(this.spot);
    if (!this.#moved) return;
    if (press.kind === 'camera' || press.kind === 'maybeClick' || press.kind === 'secondary') {
      this.#handlers.orbit(event.clientX - this.#lastX, event.clientY - this.#lastY);
    }
    this.#lastX = event.clientX;
    this.#lastY = event.clientY;
  }

  #onUp(event: PointerEvent): void {
    this.#clearLongPress();
    if (event.pointerType === 'touch') {
      this.#touches.delete(event.pointerId);
      if (this.#touches.size < 2) {
        this.#pinchDist = null;
        this.#pinchMid = null;
      }
    }
    this.#track(event);
    const press = this.#press;
    if (press?.id !== event.pointerId) return;
    this.#press = null;
    if (!this.#inside) this.overView = false;
    const moved = this.#moved;
    const firedLong = this.#longPressFired;
    this.#longPressFired = false;
    switch (press.kind) {
      case 'controls':
        this.#handlers.release(this.spot, moved);
        break;
      case 'maybeClick':
        if (!moved && !firedLong) this.#handlers.click(this.spot);
        break;
      case 'secondary':
        if (!moved) this.#handlers.secondary(this.spot);
        break;
      case 'camera':
        if (!moved && press.altClick) this.#handlers.pingClick?.(this.spot);
        break;
    }
  }

  #onCancel(event: PointerEvent): void {
    this.#clearLongPress();
    if (event.pointerType === 'touch') {
      this.#touches.delete(event.pointerId);
      if (this.#touches.size < 2) {
        this.#pinchDist = null;
        this.#pinchMid = null;
      }
    }
    this.#abandon();
  }

  #abandon(): void {
    this.#longPressFired = false;
    this.#clearLongPress();
    if (!this.#inside) this.overView = false;
    if (this.#press === null) return;
    const wasControls = this.#press.kind === 'controls';
    this.#press = null;
    if (wasControls) this.#handlers.abandon();
  }
}
