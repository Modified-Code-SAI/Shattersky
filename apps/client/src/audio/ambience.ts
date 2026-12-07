/**
 * The air of the island: wind that never stops and never repeats, and a bird
 * now and then while the island is at peace.
 *
 * The wind is one loop of soft hiss played twice, once to each side, each
 * through a filter of its own. Every few seconds each side is given a new
 * gust: louder and brighter, or softer and duller. So the two sides never
 * move together and no stretch of it comes round again.
 *
 * Like everything in this folder, it does nothing before the audio has
 * started and it cannot stop the game.
 */
import { dice } from './dsp.ts';
import type { SoundEngine } from './engine.ts';
import type { SoundName } from './sounds.ts';

/** What the air should be like at this moment. */
export interface Air {
  /** How much wind, from 0 for none to 1 for a calm day on the island. */
  readonly wind: number;
  /** True while the island is at peace: the birds sing. */
  readonly life: boolean;
}

/** How loud the wind is at the top of a gust. It sits under the music and far under a battle. */
const WIND_LEVEL = 0.15;
/** The thin whistle that rides on the strongest gusts. */
const WHISTLE_LEVEL = 0.05;
/** The hiss goes round after this many seconds. Nobody can hear where. */
const LOOP_SECONDS = 5;
/** Seconds between one bird and the next: at least this long, and up to this much longer. */
const BIRD_REST = 8;
const BIRD_WAIT = 16;

const BIRDS: readonly SoundName[] = ['birdChirp', 'birdTrill', 'birdSong'];

interface Side {
  readonly level: AudioParam;
  readonly pitch: AudioParam;
  /** How strong its gust is, from 0 to 1. */
  strength: number;
  /** How slowly it reaches that, in seconds. */
  ease: number;
  /** When it gets its next gust, by the audio's clock. */
  next: number;
}

interface Voices {
  readonly sides: readonly Side[];
  readonly whistle: { readonly level: AudioParam; readonly pitch: AudioParam };
  readonly sources: readonly AudioBufferSourceNode[];
  readonly nodes: readonly AudioNode[];
}

/** A few seconds of hiss with more low in it than high, as moving air has, that goes round with no seam. */
function hissOf(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const length = Math.round(rate * LOOP_SECONDS);
  const lap = Math.round(rate * 0.25);
  const roll = dice(4242);
  const raw = new Float32Array(length + lap);
  // Three smoothings of the same hiss, added together.
  let slow = 0;
  let middle = 0;
  let quick = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const white = roll() * 2 - 1;
    slow = 0.99765 * slow + white * 0.099;
    middle = 0.963 * middle + white * 0.2965;
    quick = 0.57 * quick + white * 1.0527;
    raw[i] = (slow + middle + quick + white * 0.185) * 0.2;
  }
  const buffer = context.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  data.set(raw.subarray(0, length));
  // What would have come after the end is folded into the beginning, so the end meets it.
  for (let i = 0; i < lap; i += 1) {
    const t = i / lap;
    data[i] = raw[i]! * Math.sqrt(t) + raw[length + i]! * Math.sqrt(1 - t);
  }
  return buffer;
}

export class Ambience {
  readonly #engine: SoundEngine;
  readonly #roll: () => number;
  #voices: Voices | null = null;
  #wind = -1;
  #nextBird = Number.POSITIVE_INFINITY;
  #broken = false;

  constructor(engine: SoundEngine, seed = 3) {
    this.#engine = engine;
    this.#roll = dice(seed);
  }

  /** True once the wind is blowing. */
  get running(): boolean {
    return this.#voices !== null;
  }

  /** Call once a frame with what the air should be like. */
  frame(air: Air): void {
    if (this.#broken) return;
    const context = this.#engine.context;
    const bus = this.#engine.effectsBus;
    if (context === null || bus === null || context.state !== 'running') return;
    try {
      this.#voices ??= this.#build(context, bus);
      const now = context.currentTime;
      this.#blow(this.#voices, air.wind, now);
      this.#sing(air.life, now);
    } catch {
      // No wind on this machine. Everything else plays on.
      this.#broken = true;
    }
  }

  dispose(): void {
    const voices = this.#voices;
    this.#voices = null;
    if (voices === null) return;
    for (const source of voices.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      source.disconnect();
    }
    for (const node of voices.nodes) node.disconnect();
  }

  #build(context: AudioContext, bus: AudioNode): Voices {
    const hiss = hissOf(context);
    const sources: AudioBufferSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const stream = (speed: number, from: number, q: number, pan: number) => {
      const source = context.createBufferSource();
      source.buffer = hiss;
      source.loop = true;
      source.playbackRate.value = speed;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = from;
      filter.Q.value = q;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      sources.push(source);
      nodes.push(filter, gain);
      if (pan !== 0 && typeof context.createStereoPanner === 'function') {
        const panner = context.createStereoPanner();
        panner.pan.value = pan;
        gain.connect(panner);
        panner.connect(bus);
        nodes.push(panner);
      } else {
        gain.connect(bus);
      }
      // Each stream starts at its own place in the loop.
      source.start(0, this.#roll() * LOOP_SECONDS * 0.9);
      return { level: gain.gain, pitch: filter.frequency };
    };
    const side = (speed: number, pan: number): Side => ({
      ...stream(speed, 420, 0.8, pan),
      strength: 0.5,
      ease: 1,
      next: 0,
    });
    return {
      sides: [side(0.93, -0.6), side(1.06, 0.6)],
      whistle: stream(1, 1100, 14, 0),
      sources,
      nodes,
    };
  }

  /** Gives each side a new gust when its time has come, and follows a change in the air at once. */
  #blow(voices: Voices, wind: number, now: number): void {
    const changed = Math.abs(wind - this.#wind) > 0.01;
    if (changed) this.#wind = wind;
    let moved = changed;
    for (const side of voices.sides) {
      const due = now >= side.next;
      if (due) {
        // Most gusts are gentle. A strong one is rare.
        side.strength = 0.15 + 0.85 * this.#roll() ** 1.5;
        side.ease = 0.8 + this.#roll() * 1.4;
        side.next = now + 2.5 + this.#roll() * 4;
      }
      if (!due && !changed) continue;
      moved = true;
      const ease = due ? side.ease : 0.6;
      side.level.setTargetAtTime(WIND_LEVEL * wind * (0.25 + 0.75 * side.strength), now, ease);
      side.pitch.setTargetAtTime(300 + 620 * side.strength, now, ease);
    }
    if (!moved) return;
    const strong = Math.max(...voices.sides.map((side) => side.strength));
    const whistle = Math.max(0, strong - 0.55) / 0.45;
    voices.whistle.level.setTargetAtTime(WHISTLE_LEVEL * wind * whistle, now, 1.2);
    voices.whistle.pitch.setTargetAtTime(950 + 500 * strong, now, 1.6);
  }

  /** A bird calls from somewhere on the island, and sometimes another answers. */
  #sing(life: boolean, now: number): void {
    if (!life) {
      this.#nextBird = Number.POSITIVE_INFINITY;
      return;
    }
    if (this.#nextBird === Number.POSITIVE_INFINITY) {
      this.#nextBird = now + 3 + this.#roll() * BIRD_REST;
      return;
    }
    if (now < this.#nextBird) return;
    this.#nextBird = now + BIRD_REST + this.#roll() * BIRD_WAIT;
    const bird = BIRDS[Math.floor(this.#roll() * BIRDS.length)] ?? 'birdChirp';
    const pan = (this.#roll() * 2 - 1) * 0.8;
    this.#engine.play(bird, { gain: 0.4 + this.#roll() * 0.6, pan });
    if (this.#roll() < 0.4) {
      // The answer comes from the other side, and from further off.
      this.#engine.play(bird, {
        gain: 0.3 + this.#roll() * 0.3,
        pan: -pan,
        delay: 1 + this.#roll() * 0.9,
        rate: 0.94 + this.#roll() * 0.12,
      });
    }
  }
}
