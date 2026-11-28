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

  constructor(options: KeyboardOptions) {
    this.#options = options;
  }

  attach(target: Window): void {
    target.addEventListener('keydown', (event) => this.#onDown(event));
    target.addEventListener('keyup', (event) => this.#onUp(event));
    // A key let go while the window is elsewhere never reports it.
    target.addEventListener('blur', () => this.#held.clear());
  }

  /**
   * Takes a reading of the held keys, up to the time `now`. No key counts for
   * more than `limit`. Both are in milliseconds. Take one before asking what
   * is held.
   */
  read(now: number, limit: number): void {
    this.#held.read(now, limit, this.#options.enabled());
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
    this.#held.press(event.code, event.timeStamp);
    if (!event.repeat && actionDef(action)?.held !== true) {
      this.#options.onAction(action, event.timeStamp);
    }
  }

  #onUp(event: KeyboardEvent): void {
    if (this.#held.release(event.code, event.timeStamp)) event.preventDefault();
  }
}
