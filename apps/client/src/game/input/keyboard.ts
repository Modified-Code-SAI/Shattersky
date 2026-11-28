/**
 * The keyboard: which bound keys are down, and which action a press means.
 */
import { actionDef, actionForKey, keysOf, type Bindings } from './bindings.ts';

export interface KeyboardOptions {
  /** The bindings in force. Asked on every press, so a rebind applies at once. */
  bindings(): Bindings;
  /** True while a piece is in hand, when piece keys win. */
  placing(): boolean;
  /** False while a menu is open or the player is typing: game keys do nothing. */
  enabled(): boolean;
  /** A key that acts once per press went down. */
  onAction(action: string): void;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class Keyboard {
  readonly #options: KeyboardOptions;
  readonly #down = new Set<string>();

  constructor(options: KeyboardOptions) {
    this.#options = options;
  }

  attach(target: Window): void {
    target.addEventListener('keydown', (event) => this.#onDown(event));
    target.addEventListener('keyup', (event) => this.#onUp(event));
    // A key let go while the window is elsewhere never reports it.
    target.addEventListener('blur', () => this.#down.clear());
  }

  /** True while any key of a held action, such as panning, is down. */
  isHeld(action: string): boolean {
    if (!this.#options.enabled()) return false;
    for (const key of keysOf(this.#options.bindings(), action)) {
      if (this.#down.has(key)) return true;
    }
    return false;
  }

  /** -1, 0 or 1 from a pair of opposite held actions. */
  axis(negative: string, positive: string): number {
    return (this.isHeld(positive) ? 1 : 0) - (this.isHeld(negative) ? 1 : 0);
  }

  #onDown(event: KeyboardEvent): void {
    if (!this.#options.enabled() || isTyping(event.target)) return;
    // Leave the browser its own shortcuts.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionForKey(this.#options.bindings(), event.code, this.#options.placing());
    if (action === null) return;
    // Bound keys belong to the game: Tab must not move focus, Space must not press a button.
    event.preventDefault();
    this.#down.add(event.code);
    if (!event.repeat && actionDef(action)?.held !== true) this.#options.onAction(action);
  }

  #onUp(event: KeyboardEvent): void {
    if (this.#down.delete(event.code)) event.preventDefault();
  }
}
