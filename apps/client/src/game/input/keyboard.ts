/**
 * The keyboard: which bound keys are held, and which action a press means.
 */
import { actionDef, actionForKey, keysOf, type Bindings } from './bindings.ts';
import { HeldKeys } from './held-keys.ts';

export interface KeyboardOptions {
  /** The bindings in force. Asked on every press, so a rebind applies at once. */
  bindings(): Bindings;
  /** True while a piece is in hand, when piece keys win. */
  placing(): boolean;
  /** False while a menu is open or the player is typing: game keys do nothing. */
  enabled(): boolean;
  /** A key that acts once per press went down. `at` is when, on the browser's clock. */
  onAction(action: string, at: number): void;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class Keyboard {
  readonly #options: KeyboardOptions;
  readonly #held = new HeldKeys();
  #abort: AbortController | null = null;

  constructor(options: KeyboardOptions) {
    this.#options = options;
  }

  attach(target: Window): void {
    this.detach();
    const controller = new AbortController();
    this.#abort = controller;
    const { signal } = controller;
    target.addEventListener('keydown', (event) => this.#onDown(event), { signal });
    target.addEventListener('keyup', (event) => this.#onUp(event), { signal });
    // A key let go while the window is elsewhere or hidden never reports it.
    target.addEventListener('blur', () => this.#held.clear(), { signal });
    target.document.addEventListener(
      'visibilitychange',
      () => {
        if (target.document.hidden) this.#held.clear();
      },
      { signal },
    );
  }

  detach(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.#held.clear();
  }

  /**
   * Takes a reading of the held keys, up to the time `now` in milliseconds.
   * Take one before asking what is held.
   */
  read(now: number): void {
    this.#held.read(now, this.#options.enabled());
  }

  /**
   * How long a held action, such as panning, had a key down between the last
   * two readings, in seconds.
   */
  held(action: string): number {
    let longest = 0;
    for (const key of keysOf(this.#options.bindings(), action)) {
      longest = Math.max(longest, this.#held.held(key));
    }
    return longest / 1000;
  }

  /** Seconds of one held action less seconds of its opposite. */
  axis(negative: string, positive: string): number {
    return this.held(positive) - this.held(negative);
  }

  #onDown(event: KeyboardEvent): void {
    if (!this.#options.enabled() || isTyping(event.target)) return;
    // Leave the browser its own shortcuts.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionForKey(this.#options.bindings(), event.code, this.#options.placing());
    if (action === null) return;
    // Bound keys belong to the game: Tab must not move focus, Space must not press a button.
    event.preventDefault();
    if (actionDef(action)?.held === true) {
      this.#held.press(event.code, event.timeStamp);
    } else if (!event.repeat) {
      this.#options.onAction(action, event.timeStamp);
    }
  }

  #onUp(event: KeyboardEvent): void {
    if (this.#held.release(event.code, event.timeStamp)) event.preventDefault();
  }
}
