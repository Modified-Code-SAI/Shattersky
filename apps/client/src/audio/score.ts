/**
 * The music, written out as notes.
 *
 * Shattersky's music is our own and is played live by the game: this file
 * says which notes sound in each bar, and `music.ts` plays them. There is
 * one theme, eight bars long. At home it is in a bright key on a flute over
 * a harp. Under a raid the same theme turns to the dark key and goes to the
 * horns, over low strings and war drums.
 *
 * Each Paragon has a theme of its own over the same chords. While a Paragon
 * fights on the island on screen, the horns play its theme instead.
 *
 * Nothing here touches the browser, so the tests can read every bar.
 *
 * Notes are numbered by the semitone: 60 is middle C, 62 the D above it.
 * Time is counted in steps, sixteen to a bar.
 */
import type { Biome } from './ambience.ts';
import { dice } from './dsp.ts';

/** What the music is doing, following play. */
export type Mood = 'menu' | 'calm' | 'tense' | 'assault' | 'starfall';

export const MOODS: readonly Mood[] = ['menu', 'calm', 'tense', 'assault', 'starfall'];

export type Voice =
  | 'pad'
  | 'harp'
  | 'flute'
  | 'cello'
  | 'brass'
  | 'choir'
  | 'chime'
  | 'drumLow'
  | 'drumHigh'
  | 'tick';

export interface ScoreNote {
  readonly voice: Voice;
  /** The pitch. Drums ignore it. */
  readonly note: number;
  /** The step of the bar it starts on, from 0 to 15. */
  readonly at: number;
  /** How many steps it is held. */
  readonly steps: number;
  /** How loud, from 0 to 1, before the voice's own level. */
  readonly gain: number;
}

/** Active Boss Titan phase driving musical escalation (0 = no boss, 1..3 = phase). */
export type BossPhase = 0 | 1 | 2 | 3;

export const STEPS_PER_BAR = 16;
export const BARS_PER_SECTION = 8;

/** Beats a minute. A beat is four steps. */
const TEMPO: Record<Mood, number> = {
  menu: 80,
  calm: 80,
  tense: 88,
  assault: 108,
  starfall: 116,
};

/** Tempo escalation (BPM) layered on top of tense/combat moods across Boss Titan phases 1 -> 2 -> 3. */
const BOSS_TEMPO_LIFT: Readonly<Record<BossPhase, number>> = {
  0: 0,
  1: 4,
  2: 10,
  3: 18,
};

/** How long one step lasts in a mood (and optional active Boss Titan phase), in seconds. */
export function stepSeconds(mood: Mood, bossPhase: BossPhase = 0): number {
  const lift = isDark(mood) ? BOSS_TEMPO_LIFT[bossPhase] : 0;
  return 60 / (TEMPO[mood] + lift) / 4;
}

/** True for the moods that play in the dark key. */
export function isDark(mood: Mood): boolean {
  return mood === 'tense' || mood === 'assault' || mood === 'starfall';
}

// The chords, each as four notes from low to high.
const D = [50, 57, 62, 66];
const B_MINOR = [47, 54, 62, 66];
const G = [43, 59, 62, 67];
const A = [45, 57, 61, 64];
const D_MINOR = [50, 57, 62, 65];
const B_FLAT = [46, 53, 62, 65];
const G_MINOR = [43, 58, 62, 67];
// Biome modal color chords: Phrygian bII (Eb), Lydian II (E major), brooding C minor.
const E_FLAT = [51, 58, 63, 67];
const E_MAJOR = [52, 56, 64, 68];
const C_MINOR = [48, 55, 60, 63];

type Chord = readonly number[];

/** The chords of the eight bars. A bar with two chords changes half way. */
const BRIGHT: readonly (readonly Chord[])[] = [
  [D],
  [B_MINOR],
  [G],
  [A],
  [D],
  [B_MINOR],
  [G, A],
  [D],
];
const DARK: readonly (readonly Chord[])[] = [
  [D_MINOR],
  [B_FLAT],
  [G_MINOR],
  [A],
  [D_MINOR],
  [B_FLAT],
  [G_MINOR, A],
  [D_MINOR],
];

const SUNCREST_BRIGHT: readonly (readonly Chord[])[] = [
  [D],
  [E_FLAT],
  [G_MINOR],
  [A],
  [D],
  [E_FLAT],
  [G_MINOR, E_FLAT],
  [D],
];
const SUNCREST_DARK: readonly (readonly Chord[])[] = [
  [D_MINOR],
  [E_FLAT],
  [G_MINOR],
  [A],
  [D_MINOR],
  [E_FLAT],
  [G_MINOR, A],
  [D_MINOR],
];
const FROSTSPIRE_BRIGHT: readonly (readonly Chord[])[] = [
  [D],
  [E_MAJOR],
  [B_MINOR],
  [A],
  [D],
  [E_MAJOR],
  [E_MAJOR, A],
  [D],
];
const STORMPEAK_BRIGHT: readonly (readonly Chord[])[] = [
  [D_MINOR],
  [C_MINOR],
  [B_FLAT],
  [A],
  [D_MINOR],
  [E_FLAT],
  [G_MINOR, A],
  [D_MINOR],
];
const STORMPEAK_DARK: readonly (readonly Chord[])[] = [
  [D_MINOR],
  [E_FLAT],
  [C_MINOR],
  [A],
  [D_MINOR],
  [B_FLAT],
  [E_FLAT, A],
  [D_MINOR],
];

function chordsFor(dark: boolean, biome: Biome, place: number): readonly Chord[] {
  if (biome === 'suncrest') return (dark ? SUNCREST_DARK : SUNCREST_BRIGHT)[place]!;
  if (biome === 'frostspire') return (dark ? DARK : FROSTSPIRE_BRIGHT)[place]!;
  if (biome === 'stormpeak') return (dark ? STORMPEAK_DARK : STORMPEAK_BRIGHT)[place]!;
  return (dark ? DARK : BRIGHT)[place]!;
}

/** Inflects a melody note into the biome's modal color (Phrygian b2, Lydian #4, Stormpeak minor). */
function colorNote(note: number, biome: Biome, dark: boolean): number {
  if (biome === 'highmeadow') return note;
  const degree = (((note - 62) % 12) + 12) % 12;
  if (biome === 'suncrest' && degree === 2) return note - 1; // E -> Eb (Phrygian b2)
  if (biome === 'frostspire' && !dark && degree === 5) return note + 1; // G -> G# (Lydian #4)
  if (biome === 'stormpeak' && !dark && degree === 4) return note - 1; // F# -> F (darker minor)
  return note;
}

/** The theme: for each bar, notes as `[step, pitch, steps held]`. */
type Line = readonly (readonly (readonly [number, number, number])[])[];

const THEME_BRIGHT: Line = [
  [
    [0, 69, 4],
    [4, 74, 4],
    [8, 76, 4],
    [12, 78, 4],
  ],
  [
    [0, 78, 8],
    [8, 74, 4],
    [12, 71, 4],
  ],
  [
    [0, 71, 4],
    [4, 74, 4],
    [8, 79, 6],
    [14, 78, 2],
  ],
  [[0, 76, 12]],
  [
    [0, 69, 4],
    [4, 74, 4],
    [8, 76, 4],
    [12, 78, 4],
  ],
  [
    [0, 81, 8],
    [8, 78, 4],
    [12, 74, 4],
  ],
  [
    [0, 76, 4],
    [4, 79, 4],
    [8, 78, 4],
    [12, 76, 4],
  ],
  [[0, 74, 12]],
];

const THEME_DARK: Line = [
  [
    [0, 69, 4],
    [4, 74, 4],
    [8, 76, 4],
    [12, 77, 4],
  ],
  [
    [0, 77, 8],
    [8, 74, 4],
    [12, 70, 4],
  ],
  [
    [0, 70, 4],
    [4, 74, 4],
    [8, 79, 6],
    [14, 77, 2],
  ],
  [[0, 76, 12]],
  [
    [0, 69, 4],
    [4, 74, 4],
    [8, 76, 4],
    [12, 77, 4],
  ],
  [
    [0, 81, 8],
    [8, 77, 4],
    [12, 74, 4],
  ],
  [
    [0, 74, 4],
    [4, 79, 4],
    [8, 76, 4],
    [12, 73, 4],
  ],
  [[0, 74, 12]],
];

/**
 * Orrin Vale, the Mountain: a slow, heavy tune that falls before it climbs,
 * low on the horns. Written where the horns play it, an octave under the
 * main theme as they play that.
 */
const THEME_ORRIN: Line = [
  [
    [0, 62, 6],
    [6, 60, 2],
    [8, 57, 8],
  ],
  [
    [0, 58, 6],
    [6, 60, 2],
    [8, 62, 8],
  ],
  [
    [0, 67, 6],
    [6, 65, 2],
    [8, 62, 4],
    [12, 58, 4],
  ],
  [
    [0, 57, 12],
    [12, 61, 4],
  ],
  [
    [0, 62, 6],
    [6, 65, 2],
    [8, 69, 8],
  ],
  [
    [0, 70, 6],
    [6, 69, 2],
    [8, 65, 8],
  ],
  [
    [0, 67, 4],
    [4, 65, 4],
    [8, 64, 4],
    [12, 61, 4],
  ],
  [[0, 62, 12]],
];

/**
 * Vessa Kirin, Stormstride: swift, syncopated storm runs that leap up fifths
 * and crackle with restless energy.
 */
const THEME_VESSA: Line = [
  [
    [0, 62, 2],
    [2, 65, 2],
    [4, 69, 4],
    [8, 67, 2],
    [10, 65, 2],
    [12, 69, 4],
  ],
  [
    [0, 70, 2],
    [2, 69, 2],
    [4, 65, 4],
    [8, 62, 2],
    [10, 65, 2],
    [12, 70, 4],
  ],
  [
    [0, 67, 2],
    [2, 69, 2],
    [4, 70, 4],
    [8, 67, 2],
    [10, 65, 2],
    [12, 62, 4],
  ],
  [
    [0, 64, 4],
    [4, 69, 4],
    [8, 67, 2],
    [10, 64, 2],
    [12, 61, 4],
  ],
  [
    [0, 62, 2],
    [2, 69, 2],
    [4, 65, 2],
    [6, 69, 2],
    [8, 70, 4],
    [12, 69, 4],
  ],
  [
    [0, 65, 2],
    [2, 70, 2],
    [4, 69, 4],
    [8, 65, 4],
    [12, 62, 4],
  ],
  [
    [0, 67, 2],
    [2, 70, 2],
    [4, 67, 4],
    [8, 69, 2],
    [10, 64, 2],
    [12, 61, 4],
  ],
  [
    [0, 62, 4],
    [4, 69, 8],
  ],
];

/**
 * Isolde Wren, the Weightless: floating, suspended intervals with rising
 * minor-sixth leaps that drift above the battlefield.
 */
const THEME_ISOLDE: Line = [
  [
    [0, 62, 4],
    [4, 70, 8],
    [12, 69, 4],
  ],
  [
    [0, 65, 6],
    [6, 62, 2],
    [8, 70, 8],
  ],
  [
    [0, 67, 4],
    [4, 62, 4],
    [8, 65, 4],
    [12, 67, 4],
  ],
  [
    [0, 69, 6],
    [6, 64, 6],
    [12, 61, 4],
  ],
  [
    [0, 62, 4],
    [4, 69, 4],
    [8, 70, 4],
    [12, 65, 4],
  ],
  [
    [0, 69, 8],
    [8, 65, 4],
    [12, 62, 4],
  ],
  [
    [0, 67, 4],
    [4, 70, 4],
    [8, 69, 4],
    [12, 64, 4],
  ],
  [[0, 62, 12]],
];

/**
 * Sol Maren, Daybreak: noble, sunlit horn declarations built on open fifths
 * and triumphant rising triads.
 */
const THEME_SOL: Line = [
  [
    [0, 62, 4],
    [4, 69, 6],
    [10, 65, 2],
    [12, 69, 4],
  ],
  [
    [0, 70, 8],
    [8, 65, 4],
    [12, 69, 4],
  ],
  [
    [0, 67, 6],
    [6, 62, 2],
    [8, 67, 4],
    [12, 70, 4],
  ],
  [
    [0, 69, 10],
    [10, 64, 2],
    [12, 69, 4],
  ],
  [
    [0, 62, 4],
    [4, 65, 4],
    [8, 69, 8],
  ],
  [
    [0, 70, 4],
    [4, 69, 4],
    [8, 65, 4],
    [12, 70, 4],
  ],
  [
    [0, 67, 4],
    [4, 65, 4],
    [8, 69, 4],
    [12, 61, 4],
  ],
  [
    [0, 62, 6],
    [6, 69, 6],
  ],
];

/** Each Paragon's theme, by its id in the game data. A Paragon with none here fights to the main theme. */
const PARAGON_THEMES: Readonly<Record<string, Line>> = {
  orrinVale: THEME_ORRIN,
  vessaKirin: THEME_VESSA,
  isoldeWren: THEME_ISOLDE,
  solMaren: THEME_SOL,
};

/** True if a Paragon has a theme of its own. */
export function hasTheme(paragon: string): boolean {
  return Object.hasOwn(PARAGON_THEMES, paragon);
}

/** The chord that sounds at a step of a bar. */
function chordAt(chords: readonly Chord[], step: number): Chord {
  return chords.length > 1 && step >= STEPS_PER_BAR / 2 ? chords[1]! : chords[0]!;
}

/** The notes a harp runs up and down: the chord's upper three, and the same an octave higher. */
function ladder(chord: Chord): number[] {
  const [, second, third, fourth] = chord as [number, number, number, number];
  return [second, third, fourth, second + 12, third + 12, fourth + 12];
}

const HARP_RUNS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 3, 2, 1],
  [0, 2, 3, 5, 4, 3, 2, 3],
  [1, 2, 4, 3, 5, 4, 3, 2],
];

/** The low strings' driving figure under a raid: 1 plays, 2 plays with weight, 0 rests. */
const OSTINATO = [2, 0, 1, 0, 1, 0, 1, 1, 2, 0, 1, 0, 1, 0, 1, 1];
/** War drums: the big drum and the small one, as loudness by step. */
const DRUM_LOW = [1, 0, 0, 0, 0, 0, 0.6, 0, 0.9, 0, 0, 0.5, 0, 0, 0.7, 0];
const DRUM_HIGH = [0, 0, 0, 0, 0.7, 0, 0, 0, 0, 0, 0, 0, 0.8, 0.4, 0, 0];

/**
 * Every note of one bar. `bar` counts from the moment the mood began, so a
 * mood always opens on the first bar of the theme. The same mood, bar, seed,
 * hero, biome, danger, and bossPhase give the same notes. `hero` is the Paragon
 * fighting on the island on screen, or null: under an assault and in Starfall
 * its theme takes the place of the main one. `biome` colors the harmonic mode,
 * `danger` (0..1) adds a taut urgency pulse layer when the Starheart is
 * critically wounded or the raid timer is running out, and `bossPhase` (`0..3`)
 * escalates rhythm, brass register, and harmonic tension across Boss Titan
 * Phases 1 -> 2 -> 3.
 */
export function barNotes(
  mood: Mood,
  bar: number,
  seed: number,
  hero: string | null = null,
  biome: Biome = 'highmeadow',
  danger = 0,
  bossPhase: BossPhase = 0,
): ScoreNote[] {
  const dark = isDark(mood);
  const section = Math.floor(bar / BARS_PER_SECTION);
  const place = bar % BARS_PER_SECTION;
  const chords = chordsFor(dark, biome, place);
  const theme = (dark ? THEME_DARK : THEME_BRIGHT)[place]!;
  const roll = dice(seed * 7919 + bar * 104729 + MOODS.indexOf(mood));
  const clampedDanger = Number.isFinite(danger) ? Math.max(0, Math.min(1, danger)) : 0;
  const notes: ScoreNote[] = [];
  const add = (voice: Voice, note: number, at: number, steps: number, gain: number): void => {
    notes.push({ voice, note, at, steps, gain: Math.min(1, Math.max(0.05, gain)) });
  };

  // The held chord under everything.
  const span = STEPS_PER_BAR / chords.length;
  chords.forEach((chord, index) => {
    for (const note of chord) add('pad', note, index * span, span, dark ? 0.8 : 1);
  });

  if (mood === 'menu' || mood === 'calm') {
    // A harp runs through the chord, eight notes to the bar, and now and then leaves one out.
    const run = HARP_RUNS[(bar + section) % HARP_RUNS.length]!;
    for (let i = 0; i < 8; i += 1) {
      const step = i * 2;
      if (i !== 0 && roll() < 0.18) continue;
      const rungs = ladder(chordAt(chords, step));
      const accent = i === 0 ? 1 : i === 4 ? 0.85 : 0.6 + roll() * 0.15;
      add('harp', rungs[run[i]!]!, step, 6, accent);
    }
    // The low string of the harp marks each bar.
    add('harp', chords[0]![0]! - 12, 0, 12, 0.9);
    // Biome calm colorings: bright harp overtones (Highmeadow), bronze harmonics (Suncrest),
    // crystalline bells (Frostspire), and dark low resonance (Stormpeak).
    if (biome === 'suncrest') {
      add('tick', 0, 6, 1, 0.35);
      add('tick', 0, 14, 1, 0.3);
      add('chime', chordAt(chords, 2)[1]! + 12, 2, 8, 0.4);
      add('chime', chordAt(chords, 10)[2]!, 10, 6, 0.34);
    } else if (biome === 'frostspire') {
      const high = chordAt(chords, 4)[3]! + 12;
      add('chime', Math.min(86, high), 4, 8, 0.48);
      add('chime', Math.min(86, chordAt(chords, 10)[2]! + 12), 10, 6, 0.42);
      if (place % 2 === 1) {
        add('chime', Math.min(86, chordAt(chords, 14)[3]! + 12), 14, 6, 0.35);
      }
    } else if (biome === 'stormpeak') {
      add('drumLow', 0, 0, 1, 0.35);
      add('cello', chords[0]![0]!, 0, 8, 0.45);
      add('chime', chords[0]![0]!, 0, 8, 0.44);
      add('chime', chordAt(chords, 8)[0]! + 7, 8, 6, 0.36);
    } else {
      // Highmeadow: airy bright harp-overtone shimmer.
      add('chime', chordAt(chords, 4)[3]! + 12, 4, 6, 0.28);
      if (place % 2 === 1) {
        add('chime', chordAt(chords, 12)[2]! + 12, 12, 6, 0.24);
      }
    }
    // Brooding Titan pulse if an active Boss Titan stands on the calm island before assault.
    if (mood === 'calm' && bossPhase >= 1) {
      add('drumLow', 0, 0, 1, 0.38 + bossPhase * 0.08);
      add('cello', chords[0]![0]!, 0, 8, 0.44 + bossPhase * 0.08);
    }
    // The flute has the theme: always at the menu, every other time round at home.
    if (mood === 'menu' || section % 2 === 1) {
      for (const [at, note, steps] of theme) {
        add('flute', colorNote(note, biome, dark), at, steps, 1);
      }
    }
    return notes;
  }

  if (mood === 'tense') {
    // A heartbeat, a slow low string, and a few high notes that do not settle.
    add('drumLow', 0, 0, 1, 0.55);
    add('drumLow', 0, 3, 1, 0.38);
    add('cello', chords[0]![0]!, 0, 4, 0.8);
    add('cello', chordAt(chords, 8)[0]!, 8, 4, 0.6);
    add('cello', chordAt(chords, 12)[0]! + 7, 12, 3, 0.45);
    for (const step of [2, 6, 10, 14]) add('tick', 0, step, 1, 0.5);
    for (const step of [4, 10, 14]) {
      if (roll() < 0.4) {
        const rungs = ladder(chordAt(chords, step));
        add('harp', rungs[3 + Math.floor(roll() * 3)]!, step, 8, 0.5);
      }
    }
    if (biome === 'stormpeak') {
      // Brooding low horn pedal and dark bell toll under Stormpeak tension.
      add('brass', chords[0]![0]! + 7, 0, 8, 0.45);
      add('chime', chords[0]![0]!, 0, 8, 0.42);
    } else if (biome === 'frostspire') {
      add('chime', Math.min(86, chordAt(chords, 8)[3]! + 12), 8, 6, 0.42);
    } else if (biome === 'suncrest') {
      add('chime', chordAt(chords, 6)[2]!, 6, 6, 0.36);
    } else if (place % 2 === 0) {
      add('chime', chordAt(chords, 12)[3]! + 12, 12, 6, 0.24);
    }
    if (bossPhase >= 1) {
      add('brass', chords[0]![0]! + 12, 0, 6, 0.52);
      add('drumLow', 0, 8, 1, 0.52);
    }
    if (bossPhase >= 2) {
      add('drumHigh', 0, 4, 1, 0.46);
      add('drumHigh', 0, 12, 1, 0.52);
      add('brass', chordAt(chords, 8)[1]! + 12, 8, 4, 0.58);
    }
    if (bossPhase >= 3) {
      chords.forEach((chord, index) => {
        for (const note of chord.slice(1)) add('choir', note, index * span, span, 0.56);
      });
      for (const step of [1, 5, 9, 13]) add('tick', 0, step, 1, 0.52);
    }
    if (clampedDanger > 0.25) {
      for (const step of [1, 5, 9, 13]) add('tick', 0, step, 1, 0.25 + 0.45 * clampedDanger);
      add('drumLow', 0, 8, 1, 0.35 + 0.35 * clampedDanger);
      add('drumLow', 0, 11, 1, 0.3 + 0.3 * clampedDanger);
    }
    return notes;
  }

  // Assault and Starfall: low strings drive, the war drums play, the horns take the theme.
  for (let step = 0; step < STEPS_PER_BAR; step += 1) {
    const weight = OSTINATO[step]!;
    if (weight > 0) {
      const root = chordAt(chords, step)[0]!;
      const last = step % 8 === 7;
      add('cello', last ? root + 7 : root, step, 1, weight === 2 ? 1 : 0.62);
    }
    if (DRUM_LOW[step]! > 0) add('drumLow', 0, step, 1, DRUM_LOW[step]!);
    if (DRUM_HIGH[step]! > 0) add('drumHigh', 0, step, 1, DRUM_HIGH[step]!);
    if (step % 2 === 0) add('tick', 0, step, 1, step % 4 === 2 ? 0.8 : 0.45);
  }
  // A roll on the small drum leads into every fourth bar.
  if (place % 4 === 3) {
    for (let step = 8; step < STEPS_PER_BAR; step += 1) {
      add('drumHigh', 0, step, 1, 0.3 + (step - 8) * 0.08);
    }
  }
  const heroTheme = hero !== null && hasTheme(hero) ? PARAGON_THEMES[hero]![place]! : null;
  if (heroTheme !== null) {
    // The Paragon's theme is its own: low horns, and a footfall on the big drum under every half bar.
    for (const [at, note, steps] of heroTheme) add('brass', note, at, steps, 1);
    add('drumLow', 0, 4, 1, 0.75);
    add('drumLow', 0, 12, 1, 0.8);
  } else {
    for (const [at, note, steps] of theme) {
      add('brass', colorNote(note - 12, biome, dark), at, steps, 1);
    }
    // The second time round, the flute joins the horns an octave above them.
    if (section % 2 === 1) {
      for (const [at, note, steps] of theme) {
        add('flute', colorNote(note, biome, dark), at, steps, 0.7);
      }
    }
  }

  if (biome === 'frostspire') {
    // Icy crystalline bell harmonics glinting above combat.
    add('chime', Math.min(86, chordAt(chords, 0)[3]! + 12), 0, 6, 0.44);
    add('chime', Math.min(86, chordAt(chords, 8)[2]! + 12), 8, 6, 0.38);
  } else if (biome === 'suncrest') {
    // Warm bronze harmonic accents across Suncrest combat bars.
    add('chime', chordAt(chords, 4)[2]! + 12, 4, 6, 0.36);
    add('chime', chordAt(chords, 12)[1]! + 12, 12, 6, 0.32);
  } else if (biome === 'stormpeak') {
    // Extra volcanic drum weight and ominous low bell toll.
    add('drumLow', 0, 10, 1, 0.52);
    add('chime', chords[0]![0]!, 0, 8, 0.46);
  } else if (place % 4 === 0) {
    // Highmeadow: bright harp-overtone shimmer marking phrase downbeats.
    add('chime', chordAt(chords, 0)[3]! + 12, 0, 6, 0.28);
  }

  if (mood === 'starfall') {
    // Voices hold the chord, and the big drum fills the gaps.
    chords.forEach((chord, index) => {
      for (const note of chord.slice(1)) add('choir', note, index * span, span, 1);
    });
    if (heroTheme === null) {
      add('drumLow', 0, 4, 1, 0.5);
      add('drumLow', 0, 12, 1, 0.6);
    }
  }

  // 3-Phase Boss Titan escalation:
  // Phase 1: Heavy march percussion & low brass authority.
  if (bossPhase >= 1) {
    add('drumLow', 0, 4, 1, 0.78);
    add('drumLow', 0, 12, 1, 0.82);
    add('cello', chordAt(chords, 0)[0]! + 7, 0, 2, 0.76);
    add('cello', chordAt(chords, 8)[0]! + 7, 8, 2, 0.76);
    add('brass', chordAt(chords, 0)[0]! + 12, 0, 4, 0.76);
    add('brass', chordAt(chords, 8)[0]! + 12, 8, 4, 0.78);
  }
  // Phase 2: Syncopated war drums, climbing mid-high brass counter-fanfare & harmonic tension.
  if (bossPhase >= 2) {
    for (const step of [2, 6, 10, 14]) add('drumHigh', 0, step, 1, 0.58);
    for (const step of [1, 5, 9, 13]) add('tick', 0, step, 1, 0.54);
    add('drumLow', 0, 14, 1, 0.74);
    add('brass', chordAt(chords, 4)[1]! + 12, 4, 4, 0.84);
    add('brass', chordAt(chords, 12)[3]!, 12, 4, 0.86);
    add('pad', chordAt(chords, 8)[3]! + 12, 8, 8, 0.62);
    add('chime', chords[0]![0]!, 0, 8, 0.48);
  }
  // Phase 3: Enraged climax — double-time drum barrage, soaring high brass octave & full choir.
  if (bossPhase >= 3) {
    for (const step of [3, 6, 11, 14]) add('drumLow', 0, step, 1, 0.8);
    for (const step of [7, 13, 15]) add('drumHigh', 0, step, 1, 0.74);
    for (const step of [3, 7, 11, 15]) add('tick', 0, step, 1, 0.62);
    add('brass', Math.min(77, chordAt(chords, 0)[2]! + 12), 0, 4, 0.94);
    add('brass', Math.min(77, chordAt(chords, 6)[1]! + 12), 6, 2, 0.88);
    add('brass', Math.min(77, chordAt(chords, 8)[2]! + 12), 8, 4, 0.96);
    add('brass', Math.min(77, chordAt(chords, 12)[2]! + 12), 12, 4, 0.96);
    add('chime', chordAt(chords, 0)[2]! + 12, 0, 6, 0.46);
    add('chime', chordAt(chords, 8)[2]! + 12, 8, 6, 0.46);
    if (mood !== 'starfall') {
      chords.forEach((chord, index) => {
        for (const note of chord.slice(1)) add('choir', note, index * span, span, 0.92);
      });
    } else {
      chords.forEach((chord, index) => {
        add('choir', Math.min(74, chord[2]!), index * span, span, 0.95);
      });
    }
  }

  // Urgency pulse layer when Starheart is critical or raid timer < 15s.
  if (clampedDanger > 0.25) {
    const pulseGain = 0.25 + 0.55 * clampedDanger;
    for (let step = 1; step < STEPS_PER_BAR; step += 2) {
      add('tick', 0, step, 1, pulseGain);
    }
    add('drumLow', 0, 2, 1, 0.38 + 0.4 * clampedDanger);
    add('drumLow', 0, 10, 1, 0.42 + 0.42 * clampedDanger);
    if (clampedDanger > 0.5) {
      const root = chordAt(chords, 4)[0]!;
      add('cello', Math.min(60, root + 12), 4, 1, 0.45 + 0.3 * clampedDanger);
      add('cello', Math.min(60, chordAt(chords, 12)[0]! + 12), 12, 1, 0.48 + 0.3 * clampedDanger);
    }
  }
  return notes;
}
