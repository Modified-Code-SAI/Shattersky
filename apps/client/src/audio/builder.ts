/**
 * Builds sounds away from the game's own thread, so that a long one never
 * holds up a frame.
 *
 * Every sound and instrument note is made by maths (`sounds.ts`,
 * `instruments.ts`), and the longest take a tenth of a second. Done on the
 * page, that is a stutter. Here they are made by a worker, a second thread
 * the browser runs beside the page, and handed back when they are ready.
 *
 * Where a worker cannot be had (an old browser, a test, a worker that
 * fails), `build` answers null at once and the caller makes the sound itself,
 * as before. Nothing here throws.
 */
import type { SampledVoice } from './instruments.ts';
import type { SoundName } from './sounds.ts';

/** One thing to build, at so many samples a second. */
export type BuildJob =
  | {
      readonly kind: 'sound';
      readonly name: SoundName;
      readonly rate: number;
      readonly variant?: number;
    }
  | {
      readonly kind: 'note';
      readonly voice: SampledVoice;
      readonly base: number;
      readonly rate: number;
    };

/** What the worker hands back: the samples, or null if the recipe failed. */
export interface BuildAnswer {
  readonly id: number;
  readonly samples: Float32Array | null;
}

/** The part of a browser's worker this file needs. Tests pass their own. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  terminate(): void;
}

type Done = (samples: Float32Array | null) => void;

/**
 * How many things each caller asks of the worker at once. Its answers reach
 * the page only between frames, so with one at a time they would come one a
 * frame, which on a slow machine is slow. With a few, a few come each time.
 */
export const BUILDS_AT_ONCE = 6;

function browserWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./builder.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

export class SampleBuilder {
  readonly #make: () => WorkerLike | null;
  /** Undefined until it is first wanted. Null once it is known that there is none. */
  #worker: WorkerLike | null | undefined = undefined;
  readonly #waiting = new Map<number, Done>();
  #next = 1;

  constructor(make: () => WorkerLike | null = browserWorker) {
    this.#make = make;
  }

  /** True while there is a worker to build in. */
  get background(): boolean {
    return this.#worker !== null && this.#worker !== undefined;
  }

  /**
   * Builds in the background and calls `done` with the samples when they are
   * ready. Calls it with null, at once or later, if it must be built on the
   * page instead.
   */
  build(job: BuildJob, done: Done): void {
    const worker = this.#ready();
    if (worker === null) {
      done(null);
      return;
    }
    const id = this.#next;
    this.#next += 1;
    this.#waiting.set(id, done);
    try {
      worker.postMessage({ id, job });
    } catch {
      this.#waiting.delete(id);
      this.#fail();
      done(null);
    }
  }

  #ready(): WorkerLike | null {
    if (this.#worker !== undefined) return this.#worker;
    try {
      const worker = this.#make();
      if (worker !== null) {
        worker.onmessage = (event) => this.#answer(event.data);
        worker.onerror = () => this.#fail();
      }
      this.#worker = worker;
    } catch {
      this.#worker = null;
    }
    return this.#worker;
  }

  #answer(data: unknown): void {
    const answer = data as Partial<BuildAnswer> | null;
    const id = answer?.id;
    if (typeof id !== 'number') return;
    const done = this.#waiting.get(id);
    if (done === undefined) return;
    this.#waiting.delete(id);
    const samples = answer?.samples;
    try {
      done(samples instanceof Float32Array ? samples : null);
    } catch {
      // Whoever asked has gone. Nothing to do.
    }
  }

  /** Terminates the background worker once no jobs remain in flight. */
  retireIfIdle(): void {
    if (this.#waiting.size > 0 || this.#worker === null || this.#worker === undefined) return;
    try {
      this.#worker.terminate();
    } catch {
      // Already gone.
    }
    this.#worker = null;
  }

  /** Immediately terminates the background worker and drops pending callbacks. */
  dispose(): void {
    try {
      this.#worker?.terminate();
    } catch {
      // Already gone.
    }
    this.#worker = null;
    this.#waiting.clear();
  }

  /** The worker broke: everything it owed is built on the page, and so is everything after. */
  #fail(): void {
    try {
      this.#worker?.terminate();
    } catch {
      // It is gone either way.
    }
    this.#worker = null;
    const owed = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const done of owed) {
      try {
        done(null);
      } catch {
        // As above.
      }
    }
  }
}
