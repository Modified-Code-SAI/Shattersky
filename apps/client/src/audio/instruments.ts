/**
 * The instruments the music is played on, each as one recorded note.
 *
 * Like the sound effects, they are made from nothing by `dsp.ts`. The music
 * player builds a few notes of each instrument across its range, and plays
 * the ones in between by speeding a neighbour up or slowing it down a little.
 * The held chord and the flute are not here: the player makes those as it
 * goes, because their notes last as long as the music asks.
 */
import {
  biomeChime,
  bowedString,
  choirVoice,
  type Clip,
  drum,
  horn,
  noise,
  noteHz,
  pluck,
  timpani,
} from './dsp.ts';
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
  /** Warm multi-voice bowed cello ensemble with subtle rosin air and wooden body formants. */
  cello: {
    bases: [41, 44, 47, 50, 53, 56, 59],
    make: (rate, note) => bowedString(rate, noteHz(note), 1.3, 550 + note),
    level: 0.28,
    held: true,
    release: 0.08,
  },
  /** Octave-doubled French horns with warm bloom. */
  brass: {
    bases: [55, 58, 61, 64, 67, 70, 73],
    make: (rate, note) => horn(rate, noteHz(note), 2.2, 4.8),
    level: 0.31,
    held: true,
    release: 0.14,
  },
  /** Voices on an open "aah": bright waves through the bands of a sung vowel. */
  choir: {
    bases: [52, 55, 58, 61, 64, 67, 70],
    make: (rate, note) => choirVoice(rate, noteHz(note), 3, 0, true).swell(0.35, 0.3),
    level: 0.2,
    held: true,
    release: 0.35,
  },
  /** Biome-colored orchestral chime: crystal bells, warm bronze, bright harp harmonics, or dark toll. */
  chime: {
    bases: [44, 50, 56, 62, 68, 74, 80, 86],
    make: (rate, note) => biomeChime(rate, noteHz(note), 0.52),
    level: 0.22,
    held: false,
    release: 0,
  },
  /** Pitched orchestral timpani / taiko hit with sub-bass punch and crisp mallet transient. */
  drumLow: {
    bases: [0],
    make: (rate) => timpani(rate, 58, 0.26, 600),
    level: 0.52,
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
