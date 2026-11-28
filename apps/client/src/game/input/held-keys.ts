/**
 * How long each key has been held.
 *
 * Asking "is the key down?" once a frame is not enough. When frames are slow,
 * a key can go down and come up between two of them and never be seen, and a
 * tap that should have turned the camera does nothing. So every press and
 * release is timed, and each reading says how long each key was held since
 * the reading before. The camera then moves the same distance for the same
 * hold, however many frames were drawn meanwhile.
 *
 * Times are in milliseconds on the browser's own clock: the one a key event's
 * `timeStamp` and an animation frame's time both use.
 *
 * A reading must never be cut down to the time between two frames. A browser
 * that is behind hands a frame a time that is already old: keys that went
 * down and came up after that time have been heard by then, and two such
 * frames can be stamped one screen refresh apart with a whole hold between
 * them. What counts is how long the key was down, by the key's own times.
 */

/**
 * The most one key counts for in one reading. It is far longer than a game
 * can go between two frames and still be played, so it never touches a real
 * hold. It is only there for a key left down while the computer slept, which
 * would otherwise count for hours.
 */
export const LONGEST_HOLD_MS = 10_000;

export class HeldKeys {
  /** The keys that are down, with the time each went down or was last counted up to. */
  readonly #since = new Map<string, number>();
  /** Time held that no reading has counted yet. */
  readonly #owed = new Map<string, number>();
  /** How long each key was held, as the last reading found it. */
  #read = new Map<string, number>();

  /** A key went down. A repeat from a key that is already down changes nothing. */
  press(code: string, at: number): void {
    if (!this.#since.has(code)) this.#since.set(code, at);
  }

  /** A key came up. Returns false if it was never seen going down. */
  release(code: string, at: number): boolean {
    const since = this.#since.get(code);
    if (since === undefined) return false;
    this.#since.delete(code);
    this.#owe(code, at - since);
    return true;
  }

  /** Lets go of every key: the window lost the keyboard, so no key up will come. */
  clear(): void {
    this.#since.clear();
    this.#owed.clear();
    this.#read = new Map();
  }

  /**
   * Takes a reading: how long each key was held since the last one, up to
   * `now`. A key that has come up counts for its whole hold, whenever that
   * was. While `counting` is false, as when a menu is open, held time is
   * thrown away instead of being saved up for later.
   */
  read(now: number, counting: boolean): void {
    for (const [code, since] of this.#since) {
      // A press stamped after `now` belongs to the next reading.
      if (now <= since) continue;
      this.#owe(code, now - since);
      this.#since.set(code, now);
    }
    const read = new Map<string, number>();
    if (counting) {
      for (const [code, held] of this.#owed) read.set(code, Math.min(held, LONGEST_HOLD_MS));
    }
    this.#owed.clear();
    this.#read = read;
  }

  /** How long a key was held, in milliseconds, as the last reading found it. */
  held(code: string): number {
    return this.#read.get(code) ?? 0;
  }

  #owe(code: string, milliseconds: number): void {
    if (milliseconds > 0) this.#owed.set(code, (this.#owed.get(code) ?? 0) + milliseconds);
  }
}
