/**
 * Speaks the game's voice lines, one at a time.
 *
 * A line is a small sound file. The files are fetched and made ready a few at
 * a time once the audio has started, so that a line is there when it is
 * wanted. One voice speaks at a time: news that arrives while a line is being
 * said waits its turn, and a line whose file is still loading is held up to
 * 2.5 seconds rather than dropped. While a line is spoken the music steps
 * back, and the words are handed to the game to show on screen.
 *
 * Like everything in this folder, it does nothing before the audio has
 * started. A file that is missing or cannot be read is a line that is not
 * said: nothing throws and nothing is logged.
 */
import type { CalloutSpeaker } from './callouts.ts';
import type { SoundEngine } from './engine.ts';
import { LINE_IDS, VOICE_LINES, type LineId, type Speaker } from './lines.ts';
import type { Spoken } from './speech.ts';

/** Anyone whose spoken words can appear in the caption bar. */
export type CaptionSpeaker = Speaker | CalloutSpeaker;

/** The words being spoken, for the game to show while they are heard. */
export interface Caption {
  readonly speaker: CaptionSpeaker;
  readonly text: string;
}

/** Fetches the sound file of one line. */
export type LineLoader = (line: LineId) => Promise<ArrayBuffer>;

/** How loud a voice is against everything else, before the player's own setting. */
const VOICE_LEVEL = 0.9;
/** News that has waited this many seconds is left out. */
const STALE = 4;
/** A queued line whose MP3 is still fetching is held up to this many seconds before dropping. */
const LOAD_WAIT = 2.5;
/** How many lines may wait while one is spoken. */
const WAITING = 2;
/** The breath between one line and the next, in seconds. */
const BREATH = 0.35;
/** The same line is not said twice within this many seconds. */
const REST = 12;
/** How many lines are fetched at once. */
const FETCHES = 4;
/** Small talk, the least of the news, comes from one speaker no more often than this, in seconds. */
const SMALL_TALK_REST = 8;

async function fetchLine(line: LineId, signal?: AbortSignal): Promise<ArrayBuffer> {
  const answer = await fetch(
    `./audio/voice/${line}.mp3`,
    signal === undefined ? undefined : { signal },
  );
  if (!answer.ok) throw new Error('No such line.');
  return answer.arrayBuffer();
}

interface Waiting {
  readonly spoken: Spoken;
  /** When it was asked for, by the audio's clock. */
  readonly at: number;
}

export class VoicePlayer {
  /** Told the words of each line as it starts, and `null` when it ends. */
  onCaption: ((caption: Caption | null) => void) | null = null;

  readonly #engine: SoundEngine;
  readonly #load: LineLoader;
  readonly #ready = new Map<LineId, AudioBuffer | 'loading' | 'failed'>();
  readonly #lastSaid = new Map<LineId, number>();
  readonly #lastSpoke = new Map<Speaker, number>();
  readonly #abort = new AbortController();
  readonly #onUnload: (() => void) | null;
  #toLoad: LineId[] = [...LINE_IDS].reverse();
  #queue: Waiting[] = [];
  #turn = 0;
  /** When the line being spoken ends, by the audio's clock. Zero when nobody speaks. */
  #until = 0;
  #speaking = false;
  #said = 0;
  #disposed = false;
  #unloading = false;

  constructor(engine: SoundEngine, load?: LineLoader) {
    this.#engine = engine;
    this.#load = load ?? ((line) => fetchLine(line, this.#abort.signal));
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const halt = (): void => {
        this.#unloading = true;
        this.#toLoad = [];
        this.#abort.abort();
      };
      this.#onUnload = halt;
      window.addEventListener('pagehide', halt);
      window.addEventListener('beforeunload', halt);
    } else {
      this.#onUnload = null;
    }
  }

  /** True while a pre-recorded voice line is actively playing. */
  get speaking(): boolean {
    return this.#speaking;
  }

  /** How many lines have been spoken since the page opened. */
  get said(): number {
    return this.#said;
  }

  /** How many lines are ready to be spoken. */
  get ready(): number {
    let count = 0;
    for (const state of this.#ready.values()) {
      if (state !== 'loading' && state !== 'failed') count += 1;
    }
    return count;
  }

  /** Asks for something to be said. It is said when the voice is free, or left out. */
  say(spoken: Spoken): void {
    const context = this.#engine.context;
    // With no sound there is no voice, and nothing is saved up for later.
    if (context?.state !== 'running' || spoken.lines.length === 0) return;
    // Prioritize requested lines so an early event doesn't wait for the whole voice bank.
    this.#prioritize(spoken.lines);
    this.#queue.push({ spoken, at: context.currentTime });
    if (this.#queue.length > WAITING) {
      // The least of the news is left out, and of equals the oldest.
      let least = 0;
      for (let i = 1; i < this.#queue.length; i += 1) {
        if (this.#queue[i]!.spoken.weight < this.#queue[least]!.spoken.weight) least = i;
      }
      this.#queue.splice(least, 1);
    }
  }

  /** Call once a frame. */
  frame(): void {
    const context = this.#engine.context;
    const bus = this.#engine.voiceBus;
    if (context === null || bus === null || context.state !== 'running') return;
    try {
      const now = context.currentTime;
      this.#fetchNext(context);
      if (this.#speaking) {
        if (now < this.#until) return;
        this.#speaking = false;
        this.#engine.duck(false);
        this.onCaption?.(null);
      }
      if (now < this.#until + BREATH) return;
      this.#queue = this.#queue.filter((entry) => now - entry.at <= STALE);
      const picked = this.#pickReadyOrHold(now);
      if (picked === null) return;
      const { line, buffer } = picked;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const volume = context.createGain();
      volume.gain.value = VOICE_LEVEL;
      source.connect(volume);
      volume.connect(bus);
      source.onended = () => {
        source.disconnect();
        volume.disconnect();
      };
      source.start();
      this.#speaking = true;
      this.#until = now + buffer.duration;
      this.#lastSaid.set(line, now);
      this.#lastSpoke.set(VOICE_LINES[line].speaker, now);
      this.#said += 1;
      this.#engine.duck(true);
      this.onCaption?.(VOICE_LINES[line]);
    } catch {
      // A line that cannot be spoken is left out. The game plays on.
      if (this.#speaking) {
        this.#speaking = false;
        this.#engine.duck(false);
        this.onCaption?.(null);
      }
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#unloading = true;
    this.#abort.abort();
    if (
      this.#onUnload !== null &&
      typeof window !== 'undefined' &&
      typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('pagehide', this.#onUnload);
      window.removeEventListener('beforeunload', this.#onUnload);
    }
    if (this.#speaking) {
      this.#speaking = false;
      this.#engine.duck(false);
      this.onCaption?.(null);
    }
    this.#queue = [];
    this.#toLoad = [];
  }

  #prioritize(lines: readonly LineId[]): void {
    for (const line of lines) {
      if (this.#ready.has(line)) continue;
      const idx = this.#toLoad.indexOf(line);
      if (idx >= 0) {
        this.#toLoad.splice(idx, 1);
        this.#toLoad.push(line);
      }
    }
  }

  /**
   * Inspects queued entries in priority order. If an eligible line's MP3 is
   * already decoded, removes the entry and returns it. If still fetching and
   * within `LOAD_WAIT` (2.5s), keeps the entry queued instead of dropping it.
   */
  #pickReadyOrHold(now: number): { readonly line: LineId; readonly buffer: AudioBuffer } | null {
    while (this.#queue.length > 0) {
      let best = 0;
      for (let i = 1; i < this.#queue.length; i += 1) {
        if (this.#queue[i]!.spoken.weight > this.#queue[best]!.spoken.weight) best = i;
      }
      const entry = this.#queue[best]!;
      const candidates = this.#eligibleLines(entry.spoken, now);
      if (candidates.length === 0) {
        // Every way was said a moment ago, or small-talk cooldown active.
        this.#queue.splice(best, 1);
        continue;
      }
      let hasPending = false;
      for (const { line, step } of candidates) {
        const state = this.#ready.get(line);
        if (state !== undefined && state !== 'loading' && state !== 'failed') {
          this.#queue.splice(best, 1);
          this.#turn += step;
          return { line, buffer: state };
        }
        if (state === undefined || state === 'loading') {
          hasPending = true;
        }
      }
      if (hasPending && now - entry.at <= LOAD_WAIT) {
        // Hold this line up to 2.5 seconds until its MP3 finishes fetching/decoding.
        this.#prioritize(entry.spoken.lines);
        return null;
      }
      // Every eligible line failed to load or waited past LOAD_WAIT: drop cleanly.
      this.#queue.splice(best, 1);
    }
    return null;
  }

  /** Eligible lines for `spoken` in turn order, without advancing `#turn` until one plays. */
  #eligibleLines(spoken: Spoken, now: number): { readonly line: LineId; readonly step: number }[] {
    const { lines, weight } = spoken;
    const out: { readonly line: LineId; readonly step: number }[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[(this.#turn + i) % lines.length]!;
      const last = this.#lastSaid.get(line);
      if (last !== undefined && now - last < REST) continue;
      const spoke = this.#lastSpoke.get(VOICE_LINES[line].speaker);
      if (weight <= 1 && spoke !== undefined && now - spoke < SMALL_TALK_REST) continue;
      out.push({ line, step: i + 1 });
    }
    return out;
  }

  /** Keeps up to `FETCHES` voice lines fetching and decoding concurrently in the background. */
  #fetchNext(context: AudioContext): void {
    if (this.#disposed || this.#unloading || this.#toLoad.length === 0) return;
    let fetching = 0;
    for (const state of this.#ready.values()) if (state === 'loading') fetching += 1;
    while (fetching < FETCHES && this.#toLoad.length > 0) {
      const line = this.#toLoad.pop();
      if (line === undefined) return;
      this.#ready.set(line, 'loading');
      fetching += 1;
      let ok = false;
      this.#load(line)
        .then(
          (bytes) =>
            // The older form of the call, which every browser has.
            new Promise<AudioBuffer>((resolve, reject) => {
              void context.decodeAudioData(bytes, resolve, reject);
            }),
        )
        .then(
          (buffer) => {
            ok = true;
            this.#ready.set(line, buffer);
          },
          () => this.#ready.set(line, 'failed'),
        )
        .finally(() => {
          // Only chain immediately on success; failed fetches (such as page unload
          // aborts in WebKit) must not synchronously cascade into more network calls.
          if (
            ok &&
            !this.#disposed &&
            !this.#unloading &&
            this.#engine.context === context &&
            context.state === 'running'
          ) {
            this.#fetchNext(context);
          }
        });
    }
  }
}
