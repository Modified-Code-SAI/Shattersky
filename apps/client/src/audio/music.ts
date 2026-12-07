/**
 * Plays the music in `score.ts`, live, and follows the mood of the game.
 *
 * The game calls `frame` once a frame. Each time, the player writes down the
 * notes of the next half second for the browser to play on time, so the
 * music keeps its beat however unevenly the frames come. When the mood
 * changes, the new mood starts from the top of the theme within half a
 * second, and the old chord fades out under it.
 */
import { BUILDS_AT_ONCE } from './builder.ts';
import { noteHz } from './dsp.ts';
import type { SoundEngine } from './engine.ts';
import { buildNote, INSTRUMENTS, nearestBase, type SampledVoice } from './instruments.ts';
import {
  barNotes,
  BARS_PER_SECTION,
  type Mood,
  type ScoreNote,
  stepSeconds,
  STEPS_PER_BAR,
} from './score.ts';

/** How far ahead notes are handed to the browser, in seconds. */
const AHEAD = 0.5;
/** How loud one wave of the held chord is. Each note of the chord is two waves. */
const PAD_LEVEL = 0.034;
const FLUTE_LEVEL = 0.085;
/** How much of the music goes round the echo. */
const MUSIC_ECHO = 0.34;

interface Graph {
  readonly context: AudioContext;
  readonly input: GainNode;
  readonly send: GainNode | null;
  readonly pad: BiquadFilterNode;
  readonly flute: BiquadFilterNode;
  readonly wobble: OscillatorNode;
  readonly vibrato: GainNode;
}

interface Held {
  readonly gain: GainNode;
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly ends: number;
}

export class MusicPlayer {
  readonly #engine: SoundEngine;
  readonly #seed: number;
  readonly #buffers = new Map<string, AudioBuffer>();
  #toBuild: [SampledVoice, number][] = [];
  /** How many notes are being built in the background. */
  #building = 0;
  #graph: Graph | null = null;
  /** The mood the game asks for. Null for silence. */
  #wanted: Mood | null = null;
  /** The mood being played. */
  #playing: Mood | null = null;
  /** The Paragon the game says is fighting on screen, and the one whose theme is being played. */
  #heroWanted: string | null = null;
  #hero: string | null = null;
  #bar = 0;
  #step = 0;
  #nextTime = 0;
  #notes: ScoreNote[] | null = null;
  #held: Held[] = [];
  #count = 0;

  constructor(engine: SoundEngine, seed = 1) {
    this.#engine = engine;
    this.#seed = seed;
    // Built in the order the music needs them: the harp first, the choir last.
    const order: SampledVoice[] = [
      'harp',
      'drumLow',
      'cello',
      'tick',
      'drumHigh',
      'brass',
      'choir',
    ];
    for (const voice of order) {
      for (const base of INSTRUMENTS[voice].bases) this.#toBuild.push([voice, base]);
    }
    this.#toBuild.reverse();
  }

  get mood(): Mood | null {
    return this.#playing;
  }

  /** The Paragon whose theme is being played, if any. */
  get hero(): string | null {
    return this.#hero;
  }

  /**
   * Names the Paragon fighting on the island on screen, or null. Its theme
   * comes in at the start of the next phrase, so no tune is cut in half.
   */
  setHero(hero: string | null): void {
    this.#heroWanted = hero;
  }

  /** True while there are instruments still to build. */
  get building(): boolean {
    return this.#toBuild.length > 0 || this.#building > 0;
  }

  /** Notes started since the page opened. */
  get notes(): number {
    return this.#count;
  }

  setMood(mood: Mood | null): void {
    this.#wanted = mood;
  }

  /** Hands the browser the notes of the next half second. Safe before the audio has started. */
  frame(): void {
    const context = this.#engine.context;
    if (context?.state !== 'running') return;
    try {
      const graph = this.#graph ?? this.#build(context);
      if (graph === null) return;
      this.#buildMore(context);
      this.#schedule(graph);
    } catch {
      // A browser that cannot play a note leaves the music out. The game plays on.
    }
  }

  dispose(): void {
    const graph = this.#graph;
    this.#graph = null;
    if (graph !== null) {
      this.#fadeHeld(graph.context.currentTime);
      try {
        graph.wobble.stop();
      } catch {
        // Already stopped.
      }
      graph.wobble.disconnect();
      graph.vibrato.disconnect();
      graph.pad.disconnect();
      graph.flute.disconnect();
      graph.send?.disconnect();
      graph.input.disconnect();
    }
    this.#held = [];
    this.#toBuild = [];
  }

  #build(context: AudioContext): Graph | null {
    const bus = this.#engine.musicBus;
    if (bus === null) return null;
    const input = context.createGain();
    input.connect(bus);
    const echo = this.#engine.echo;
    let send: GainNode | null = null;
    if (echo !== null) {
      send = context.createGain();
      send.gain.value = MUSIC_ECHO;
      input.connect(send);
      send.connect(echo);
    }
    // The held chord is bright waves with the brightness taken off: warm, like strings far away.
    const pad = context.createBiquadFilter();
    pad.type = 'lowpass';
    pad.frequency.value = 1500;
    pad.Q.value = 0.4;
    pad.connect(input);
    const flute = context.createBiquadFilter();
    flute.type = 'lowpass';
    flute.frequency.value = 3200;
    flute.Q.value = 0.5;
    flute.connect(input);
    // One slow wobble, shared by every flute note.
    const wobble = context.createOscillator();
    wobble.frequency.value = 5.2;
    const vibrato = context.createGain();
    vibrato.gain.value = 9;
    wobble.connect(vibrato);
    wobble.start();
    this.#graph = { context, input, send, pad, flute, wobble, vibrato };
    return this.#graph;
  }

  /**
   * Builds the instrument notes: in the background a few at a time, each
   * that comes back starting the next, and here, one a frame, where there is
   * no worker. A note not built yet is a rest.
   */
  #buildMore(context: AudioContext): void {
    const builder = this.#engine.builder;
    let room = builder.background ? BUILDS_AT_ONCE - this.#building : 1 - this.#building;
    while (room > 0) {
      const next = this.#toBuild.pop();
      if (next === undefined) return;
      this.#buildNote(context, next[0], next[1]);
      room = builder.background ? room - 1 : 0;
    }
  }

  #buildNote(context: AudioContext, voice: SampledVoice, base: number): void {
    const rate = context.sampleRate;
    this.#building += 1;
    this.#engine.builder.build({ kind: 'note', voice, base, rate }, (made) => {
      this.#building -= 1;
      try {
        const samples = made ?? buildNote(voice, rate, base);
        const buffer = context.createBuffer(1, samples.length, rate);
        buffer.getChannelData(0).set(samples);
        this.#buffers.set(`${voice}:${base}`, buffer);
      } catch {
        // This note is left out of the music. The rest plays on.
      }
      // The worker answered: on to the next.
      if (made !== null) this.#buildMore(context);
    });
  }

  #schedule(graph: Graph): void {
    const now = graph.context.currentTime;
    if (this.#playing !== this.#wanted) {
      this.#fadeHeld(now);
      this.#playing = this.#wanted;
      this.#bar = 0;
      this.#step = 0;
      this.#notes = null;
      this.#nextTime = Math.max(this.#nextTime, now + 0.06);
    }
    const mood = this.#playing;
    if (mood === null) return;
    // After a stall the music picks up from now. It does not play the missed notes in a rush.
    if (this.#nextTime < now) this.#nextTime = now + 0.05;
    const step = stepSeconds(mood);
    while (this.#nextTime < now + AHEAD) {
      if (this.#notes === null && this.#bar % (BARS_PER_SECTION / 2) === 0) {
        this.#hero = this.#heroWanted;
      }
      this.#notes ??= barNotes(mood, this.#bar, this.#seed, this.#hero);
      for (const note of this.#notes) {
        if (note.at !== this.#step) continue;
        try {
          this.#start(graph, note, this.#nextTime, note.steps * step);
        } catch {
          // One note the browser would not take is left out. The beat goes on.
        }
      }
      this.#nextTime += step;
      this.#step += 1;
      if (this.#step === STEPS_PER_BAR) {
        this.#step = 0;
        this.#bar += 1;
        this.#notes = null;
      }
    }
    this.#held = this.#held.filter((held) => held.ends > now);
  }

  #start(graph: Graph, note: ScoreNote, time: number, seconds: number): void {
    if (note.voice === 'pad') this.#startPad(graph, note, time, seconds);
    else if (note.voice === 'flute') this.#startFlute(graph, note, time, seconds);
    else this.#startSample(graph, note.voice, note, time, seconds);
  }

  #startPad(graph: Graph, note: ScoreNote, time: number, seconds: number): void {
    const { context } = graph;
    const attack = Math.min(0.7, seconds * 0.4);
    const release = 1.1;
    const end = time + seconds;
    const gain = context.createGain();
    // Silent until its moment: a note let go before it has begun must not sound at all.
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(PAD_LEVEL * note.gain, time + attack);
    gain.gain.setValueAtTime(PAD_LEVEL * note.gain, end);
    gain.gain.linearRampToValueAtTime(0, end + release);
    gain.connect(graph.pad);
    const sources: OscillatorNode[] = [];
    for (const cents of [-6, 6]) {
      const wave = context.createOscillator();
      wave.type = 'sawtooth';
      wave.frequency.value = noteHz(note.note);
      wave.detune.value = cents;
      wave.connect(gain);
      wave.start(time);
      wave.stop(end + release + 0.05);
      sources.push(wave);
    }
    sources[0]!.onended = () => {
      for (const wave of sources) wave.disconnect();
      gain.disconnect();
    };
    this.#held.push({ gain, sources, ends: end + release });
    this.#count += 1;
  }

  #startFlute(graph: Graph, note: ScoreNote, time: number, seconds: number): void {
    const { context } = graph;
    const level = FLUTE_LEVEL * note.gain;
    const end = time + Math.max(0.1, seconds - 0.04);
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.06);
    gain.gain.linearRampToValueAtTime(level * 0.8, end);
    gain.gain.linearRampToValueAtTime(0, end + 0.14);
    gain.connect(graph.flute);
    const body = context.createOscillator();
    body.type = 'triangle';
    body.frequency.value = noteHz(note.note);
    graph.vibrato.connect(body.detune);
    body.connect(gain);
    // A little of the octave above gives the note its breath.
    const upper = context.createOscillator();
    upper.type = 'sine';
    upper.frequency.value = noteHz(note.note) * 2;
    const upperGain = context.createGain();
    upperGain.gain.value = 0.16;
    upper.connect(upperGain);
    upperGain.connect(gain);
    for (const wave of [body, upper]) {
      wave.start(time);
      wave.stop(end + 0.2);
    }
    body.onended = () => {
      try {
        graph.vibrato.disconnect(body.detune);
      } catch {
        // Already disconnected.
      }
      body.disconnect();
      upper.disconnect();
      upperGain.disconnect();
      gain.disconnect();
    };
    this.#held.push({ gain, sources: [body, upper], ends: end + 0.2 });
    this.#count += 1;
  }

  #startSample(
    graph: Graph,
    voice: SampledVoice,
    note: ScoreNote,
    time: number,
    seconds: number,
  ): void {
    const { context } = graph;
    const instrument = INSTRUMENTS[voice];
    const base = nearestBase(instrument.bases, note.note);
    const buffer = this.#buffers.get(`${voice}:${base}`);
    // Not built yet: the note is left out this once.
    if (buffer === undefined) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (instrument.bases.length > 1) source.playbackRate.value = 2 ** ((note.note - base) / 12);
    const gain = context.createGain();
    const level = instrument.level * note.gain;
    gain.gain.value = level;
    source.connect(gain);
    gain.connect(graph.input);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(time);
    if (instrument.held) {
      gain.gain.setValueAtTime(level, time + seconds);
      gain.gain.linearRampToValueAtTime(0, time + seconds + instrument.release);
      source.stop(time + seconds + instrument.release + 0.02);
      this.#held.push({ gain, sources: [source], ends: time + seconds + instrument.release });
    }
    this.#count += 1;
  }

  /** Lets go of every held note, quickly but without a click. */
  #fadeHeld(now: number): void {
    for (const held of this.#held) {
      try {
        const level = held.gain.gain;
        // Hold it where it is, where the browser can, so that the fade starts from there.
        if (typeof level.cancelAndHoldAtTime === 'function') level.cancelAndHoldAtTime(now);
        else level.cancelScheduledValues(now);
        level.setTargetAtTime(0, now, 0.12);
        for (const source of held.sources) source.stop(now + 0.8);
      } catch {
        // It had already stopped.
      }
    }
    this.#held = [];
  }
}
