import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, nearestBase, type SampledVoice } from './instruments.ts';
import {
  barNotes,
  BARS_PER_SECTION,
  hasTheme,
  isDark,
  MOODS,
  stepSeconds,
  STEPS_PER_BAR,
  type ScoreNote,
} from './score.ts';

/** The notes of D major and of D minor (with the raised seventh its last chord uses), as steps above D. */
const BRIGHT_KEY = [0, 2, 4, 5, 7, 9, 11];
const DARK_KEY = [0, 2, 3, 5, 7, 8, 10, 11];

function section(
  mood: (typeof MOODS)[number],
  from = 0,
  hero: string | null = null,
): ScoreNote[][] {
  return Array.from({ length: BARS_PER_SECTION }, (_, bar) => barNotes(mood, from + bar, 1, hero));
}

/** Every Paragon with a theme, and none. */
const HEROES = [null, 'orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const;

describe('the score', () => {
  it.each(MOODS)('%s keeps every note inside its bar and its key', (mood) => {
    const key = isDark(mood) ? DARK_KEY : BRIGHT_KEY;
    const bars = HEROES.flatMap((hero) => [
      ...section(mood, 0, hero),
      ...section(mood, BARS_PER_SECTION, hero),
    ]);
    for (const bar of bars) {
      expect(bar.length).toBeGreaterThan(0);
      for (const note of bar) {
        expect(Number.isInteger(note.at)).toBe(true);
        expect(note.at).toBeGreaterThanOrEqual(0);
        expect(note.at).toBeLessThan(STEPS_PER_BAR);
        expect(note.steps).toBeGreaterThan(0);
        expect(note.gain).toBeGreaterThan(0);
        expect(note.gain).toBeLessThanOrEqual(1);
        if (note.voice === 'drumLow' || note.voice === 'drumHigh' || note.voice === 'tick')
          continue;
        expect(key, `${mood} ${note.voice} ${note.note}`).toContain(
          (((note.note - 62) % 12) + 12) % 12,
        );
      }
    }
  });

  it('is the same every time, and differs from bar to bar', () => {
    expect(barNotes('calm', 3, 7)).toEqual(barNotes('calm', 3, 7));
    expect(barNotes('calm', 0, 7)).not.toEqual(barNotes('calm', 2, 7));
  });

  it('gives the theme to the flute at home and to the horns under a raid', () => {
    const voicesOf = (bars: ScoreNote[][]): Set<string> =>
      new Set(bars.flatMap((bar) => bar.map((note) => note.voice)));
    expect(voicesOf(section('menu'))).toContain('flute');
    // At home the flute rests the first time round and plays the second.
    expect(voicesOf(section('calm'))).not.toContain('flute');
    expect(voicesOf(section('calm', BARS_PER_SECTION))).toContain('flute');
    expect(voicesOf(section('assault'))).toContain('brass');
    expect(voicesOf(section('assault'))).toContain('drumLow');
    expect(voicesOf(section('starfall'))).toContain('choir');
    expect(voicesOf(section('tense'))).not.toContain('brass');
  });

  it('plays the same tune in both keys: the dark one only bends a few notes down', () => {
    const tune = (mood: 'menu' | 'assault', voice: 'flute' | 'brass', lift: number): number[][] =>
      section(mood).map((bar) =>
        bar.filter((note) => note.voice === voice).map((note) => note.note + lift),
      );
    const bright = tune('menu', 'flute', 0);
    const dark = tune('assault', 'brass', 12);
    expect(dark.map((bar) => bar.length)).toEqual(bright.map((bar) => bar.length));
    const apart = bright.flat().map((note, index) => Math.abs(note - dark.flat()[index]!));
    expect(Math.max(...apart)).toBeLessThanOrEqual(3);
  });

  it('asks each instrument only for notes it can reach', () => {
    for (const mood of MOODS) {
      for (const bar of HEROES.flatMap((hero) => section(mood, 0, hero))) {
        for (const note of bar) {
          if (note.voice === 'pad' || note.voice === 'flute') continue;
          const bases = INSTRUMENTS[note.voice satisfies SampledVoice].bases;
          if (bases.length === 1) continue;
          // More than half an octave from a built note, an instrument starts to sound like a toy.
          const away = Math.abs(nearestBase(bases, note.note) - note.note);
          expect(away, `${mood} ${note.voice} ${note.note}`).toBeLessThanOrEqual(6);
        }
      }
    }
  });

  it('gives every Paragon a distinct theme of its own in a fight, and only there', () => {
    const paragons = ['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const;
    expect(hasTheme('constructor')).toBe(false);
    const horns = (mood: (typeof MOODS)[number], hero: string | null): number[] =>
      section(mood, 0, hero).flatMap((bar) =>
        bar.filter((note) => note.voice === 'brass').map((note) => note.note),
      );
    const seen = new Set<string>();
    const mainHorns = horns('assault', null);
    for (const hero of paragons) {
      expect(hasTheme(hero), hero).toBe(true);
      const line = horns('assault', hero);
      expect(line).not.toEqual(mainHorns);
      expect(horns('starfall', hero)).toEqual(line);
      seen.add(line.join(','));
      // At home and while scouted the music is the same whoever is about.
      for (const mood of ['menu', 'calm', 'tense'] as const) {
        expect(section(mood, 0, hero)).toEqual(section(mood, 0, null));
      }
    }
    expect(seen.size).toBe(paragons.length);
    // A Paragon with no theme yet fights to the main one.
    expect(section('assault', 0, 'somebodyNew')).toEqual(section('assault', 0, null));
  });

  it('quickens as the fight grows', () => {
    expect(stepSeconds('calm')).toBeGreaterThan(stepSeconds('tense'));
    expect(stepSeconds('tense')).toBeGreaterThan(stepSeconds('assault'));
    expect(stepSeconds('assault')).toBeGreaterThan(stepSeconds('starfall'));
  });

  it('colors all four biomes with distinct reachable chime shimmer layers', () => {
    const biomes = ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'] as const;
    const signatures = new Set<string>();
    for (const biome of biomes) {
      const chimes = Array.from({ length: BARS_PER_SECTION }, (_, bar) =>
        barNotes('calm', bar, 1, null, biome),
      )
        .flat()
        .filter((note) => note.voice === 'chime');
      expect(chimes.length, biome).toBeGreaterThan(0);
      for (const note of chimes) {
        const away = Math.abs(nearestBase(INSTRUMENTS.chime.bases, note.note) - note.note);
        expect(away, `${biome} chime ${note.note}`).toBeLessThanOrEqual(6);
      }
      signatures.add(chimes.map((note) => `${note.at}:${note.note}`).join(','));
    }
    expect(signatures.size).toBe(biomes.length);
  });

  it('escalates tempo, percussion density, brass register, and choir across Boss Titan phases 1 -> 2 -> 3', () => {
    expect(stepSeconds('assault', 0)).toBeGreaterThan(stepSeconds('assault', 1));
    expect(stepSeconds('assault', 1)).toBeGreaterThan(stepSeconds('assault', 2));
    expect(stepSeconds('assault', 2)).toBeGreaterThan(stepSeconds('assault', 3));

    const phases = [0, 1, 2, 3] as const;
    const barsByPhase = phases.map((phase) =>
      Array.from({ length: BARS_PER_SECTION }, (_, bar) =>
        barNotes('assault', bar, 1, null, 'highmeadow', 0, phase),
      ).flat(),
    );

    // Every note across all 3 boss phases stays strictly inside DARK_KEY and reachable instrument ranges.
    for (const [phase, notes] of barsByPhase.entries()) {
      for (const note of notes) {
        expect(Number.isInteger(note.at)).toBe(true);
        expect(note.at).toBeGreaterThanOrEqual(0);
        expect(note.at).toBeLessThan(STEPS_PER_BAR);
        if (note.voice === 'drumLow' || note.voice === 'drumHigh' || note.voice === 'tick') {
          continue;
        }
        expect(DARK_KEY, `phase ${phase} ${note.voice} ${note.note}`).toContain(
          (((note.note - 62) % 12) + 12) % 12,
        );
        if (note.voice !== 'pad' && note.voice !== 'flute') {
          const bases = INSTRUMENTS[note.voice satisfies SampledVoice].bases;
          if (bases.length > 1) {
            expect(
              Math.abs(nearestBase(bases, note.note) - note.note),
              `phase ${phase} ${note.voice} ${note.note}`,
            ).toBeLessThanOrEqual(6);
          }
        }
      }
    }

    const percCount = (notes: ScoreNote[]) =>
      notes.filter((n) => n.voice === 'drumLow' || n.voice === 'drumHigh' || n.voice === 'tick')
        .length;
    const maxBrass = (notes: ScoreNote[]) =>
      Math.max(...notes.filter((n) => n.voice === 'brass').map((n) => n.note));

    expect(percCount(barsByPhase[1]!)).toBeGreaterThan(percCount(barsByPhase[0]!));
    expect(percCount(barsByPhase[2]!)).toBeGreaterThan(percCount(barsByPhase[1]!));
    expect(percCount(barsByPhase[3]!)).toBeGreaterThan(percCount(barsByPhase[2]!));

    // Phase 3 brass climbs into the high octave climax register (>= 74) and brings choir into assault.
    expect(maxBrass(barsByPhase[3]!)).toBeGreaterThan(maxBrass(barsByPhase[1]!));
    expect(maxBrass(barsByPhase[3]!)).toBeGreaterThanOrEqual(74);
    expect(barsByPhase[2]!.some((n) => n.voice === 'choir')).toBe(false);
    expect(barsByPhase[3]!.some((n) => n.voice === 'choir')).toBe(true);
  });
});
