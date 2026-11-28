/**
 * The instruments the music is played on, each as one recorded note.
 *
 * Like the sound effects, they are made from nothing by `dsp.ts`. The music
 * player builds a few notes of each instrument across its range, and plays
 * the ones in between by speeding a neighbour up or slowing it down a little.
 * The held chord and the flute are not here: the player makes those as it
 * goes, because their notes last as long as the music asks.
 */
import { Clip, drum, horn, noise, noteHz, pluck, tone, wobble } from './dsp.ts';
import type { Voice } from './score.ts';

export type SampledVoice = Exclude<Voice, 'pad' | 'flute'>;

export interface Instrument {
  /** The notes it is built at. A drum has one. */
  readonly bases: readonly number[];
  readonly make: (rate: number, note: number) => Clip;
  /** How loud it sits in the music. */
  readonly level: number;
  /** True if a note stops when the music says so. False if it rings until it has died away. */
  readonly held: boolean;
  /** How long a held note takes to stop, in seconds. */
  readonly release: number;
}

export const INSTRUMENTS: Record<SampledVoice, Instrument> = {
  /** A harp, or a lute: a plucked string. */
  harp: {
    bases: [33, 40, 47, 54, 61, 68, 75],
    make: (rate, note) =>
      pluck(rate, noteHz(note), 2.6, 0.22, 500 + note)
        .lowpass(Math.min(9000, noteHz(note) * 9))
        .decay(0.002, 0.9),
    level: 0.3,
    held: false,
    release: 0,
  },
  /** Low strings, bowed hard and short. */
  cello: {
    bases: [43, 48, 54],
    make: (rate, note) => {
      const hz = noteHz(note);
      return wobble(rate, 1, hz, 5, 0.003, 'saw')
        .add(wobble(rate, 1, hz * 1.005, 4.4, 0.003, 'saw'), 0, 0.8)
        .lowpass(hz * 12, hz * 5, 1.1)
        .decay(0.025, 0.5);
    },
    level: 0.26,
    held: true,
    release: 0.07,
  },
  /** Horns. */
  brass: {
    bases: [57, 62, 67],
    make: (rate, note) => horn(rate, noteHz(note), 2.2, 4.5),
    level: 0.3,
    held: true,
    release: 0.12,
  },
  /** Voices on an open "aah": bright waves through the bands of a sung vowel. */
  choir: {
    bases: [55, 60, 65],
    make: (rate, note) => {
      const hz = noteHz(note);
      const seconds = 3;
      const out = new Clip(rate, seconds);
      out.add(
        wobble(rate, seconds, hz, 4.6, 0.006, 'saw')
          .add(wobble(rate, seconds, hz * 1.006, 5.1, 0.005, 'saw'))
          .bandpass(760, 760, 4),
      );
      out.add(wobble(rate, seconds, hz * 0.997, 4.3, 0.006, 'saw').bandpass(1150, 1150, 5), 0, 0.5);
      out.add(
        wobble(rate, seconds, hz * 1.002, 5.6, 0.005, 'saw').bandpass(2700, 2700, 6),
        0,
        0.15,
      );
      return out.swell(0.35, 0.3);
    },
    level: 0.2,
    held: true,
    release: 0.35,
  },
  /** The big war drum. */
  drumLow: {
    bases: [0],
    make: (rate) =>
      drum(rate, 62, 0.2, 600).add(tone(rate, 0.5, 48, 40).decay(0.005, 0.12), 0, 0.3),
    level: 0.5,
    held: false,
    release: 0,
  },
  /** The small drum. */
  drumHigh: {
    bases: [0],
    make: (rate) => drum(rate, 150, 0.065, 601),
    level: 0.36,
    held: false,
    release: 0,
  },
  /** A shaker: the lightest tick. */
  tick: {
    bases: [0],
    make: (rate) => noise(rate, 0.08, 602).highpass(5200).decay(0.002, 0.014),
    level: 0.07,
    held: false,
    release: 0,
  },
};

/** Builds one note of an instrument, with its loudest moment just under full. */
export function buildNote(voice: SampledVoice, rate: number, base: number): Float32Array {
  return INSTRUMENTS[voice].make(rate, base).tail(0.01).normalise(0.9).data;
}

/** The built note nearest to the one wanted. */
export function nearestBase(bases: readonly number[], note: number): number {
  let best = bases[0]!;
  for (const base of bases) {
    if (Math.abs(base - note) < Math.abs(best - note)) best = base;
  }
  return best;
}
