/**
 * Every sound effect in the game, as a recipe.
 *
 * Nothing here is recorded and nothing is taken from anywhere: each sound is
 * built from tones and noise by the maths in `dsp.ts`, the first time it is
 * played. So the game ships no sound files, and every sound is our own.
 *
 * To add a sound: add a recipe to `SOUNDS`, then name it in `cues.ts` for the
 * event it belongs to. `sounds.test.ts` builds every recipe and checks that
 * it is neither silent nor too loud.
 *
 * What the numbers beside a recipe mean:
 * - `level`: how loud it plays, where 1 is as loud as anything gets.
 * - `gap`: the shortest time, in seconds, between two starts of it. A wall
 *   of twenty Glintshots must not play twenty bow strings on one tick.
 * - `vary`: how far its pitch may wander each time, so that a sound heard
 *   often does not sound stamped out. 0.06 is six parts in a hundred.
 */
import {
  bell,
  choirVoice,
  type Clip,
  crystalShatter,
  drum,
  horn,
  masonryCrumble,
  mix,
  noise,
  noteHz as n,
  ping,
  pluck,
  scatter,
  subPunch,
  timpani,
  tone,
  wobble,
} from './dsp.ts';

export type SoundPriority = 1 | 2 | 3;

export interface SoundDef {
  readonly make: (rate: number, variant?: number) => Clip;
  readonly level: number;
  readonly gap: number;
  readonly vary: number;
  /**
   * True for a long, mellow sound (low horns, choirs) built at half the usual
   * detail. Crisp bells and chimes stay at full sample rate for sparkle.
   */
  readonly long?: boolean;
  /** True for rare celebratory cues warmed after immediate UI/combat sounds, while staying full-rate. */
  readonly deferred?: boolean;
  /** Voice stealing priority: 1 = climax (never dropped for lower), 2 = important, 3 = frequent/foley. */
  readonly priority?: SoundPriority;
  /** Number of subtly distinct micro-variants built with different noise seeds / transient tone. */
  readonly variants?: number;
}

/**
 * A dull blow: a low note that drops as it dies. A knock two octaves up and
 * some roughness ride on it, because small speakers cannot play the low note
 * and would otherwise play nothing.
 */
function thump(rate: number, from: number, to: number, tau: number): Clip {
  const seconds = tau * 5 + 0.03;
  return tone(rate, seconds, from, to)
    .decay(0.002, tau)
    .add(tone(rate, seconds, from * 2, to * 2, 'triangle').decay(0.002, tau * 0.6), 0, 0.5)
    .add(tone(rate, seconds, from * 4.3, to * 3.1, 'triangle').decay(0.001, tau * 0.3), 0, 0.4)
    .drive(2.2);
}

/** A rush of air that slides from one pitch to another. */
function whoosh(
  rate: number,
  seconds: number,
  from: number,
  to: number,
  seed: number,
  q = 1.4,
): Clip {
  return noise(rate, seconds, seed).bandpass(from, to, q);
}

/** A short hard tick. */
function click(rate: number, hz: number, seed: number): Clip {
  return noise(rate, 0.03, seed).highpass(hz).decay(0.0005, 0.005);
}

/** Stones cracking and settling: short bursts, scattered. */
function cracks(rate: number, seconds: number, count: number, seed: number): Clip {
  return scatter(
    rate,
    seconds,
    count,
    seed,
    (roll, index) =>
      noise(rate, 0.09, seed + 17 * index)
        .bandpass(500 + roll() * 1900, 300 + roll() * 600, 1.6)
        .decay(0.001, 0.012 + roll() * 0.02)
        .gain(0.5 + roll() * 0.5),
    seconds * 0.6,
  );
}

/** A burst: the crack, the boom under it and the roar that follows. */
function blast(rate: number, size: number, seed: number): Clip {
  const tau = 0.14 + size * 0.12;
  const seconds = tau * 5;
  return mix(rate, seconds, [
    tone(rate, seconds, 130 - size * 30, 34)
      .decay(0.003, tau)
      .gain(0.55),
    // The roar: wide at first, closing down to a rumble.
    noise(rate, seconds, seed)
      .lowpass(5200, 220)
      .decay(0.002, tau * 0.8)
      .gain(1.5),
    // The body of it, where every speaker can play.
    noise(rate, seconds, seed + 3)
      .bandpass(700, 240, 0.8)
      .decay(0.002, tau * 0.7)
      .gain(1.3),
    noise(rate, 0.08, seed + 1)
      .highpass(1500)
      .decay(0.0005, 0.016)
      .gain(1),
    noise(rate, seconds, seed + 2)
      .lowpass(420)
      .tremolo(11, 0.5)
      .decay(0.05, tau * 1.6)
      .gain(0.7),
  ]).drive(2);
}

/** Notes played one after another, each ringing on over the next. */
function chime(
  rate: number,
  notes: readonly number[],
  step: number,
  tau: number,
  voice: (rate: number, hz: number, tau: number) => Clip = ping,
): Clip {
  const out = mix(rate, step * notes.length + tau * 5, []);
  notes.forEach((note, index) => out.add(voice(rate, n(note), tau), index * step));
  return out;
}

/** A horn call: notes as `[note, start, length]`. */
function call(
  rate: number,
  notes: readonly (readonly [number, number, number])[],
  bright: number,
): Clip {
  const end = Math.max(...notes.map(([, start, length]) => start + length));
  const out = mix(rate, end + 0.05, []);
  for (const [note, start, length] of notes) out.add(horn(rate, n(note), length, bright), start);
  return out.lowpass(5200);
}

/** Voices holding a chord on an open "aah": bright waves through the bands of a sung vowel. */
function choir(rate: number, notes: readonly number[], seconds: number): Clip {
  const out = mix(rate, seconds, []);
  for (const [index, note] of notes.entries()) {
    out.add(choirVoice(rate, n(note), seconds, index * 0.4, false));
  }
  return out.swell(seconds * 0.35, seconds * 0.4);
}

/** One note of birdsong: a whistle that slides from one pitch to another. */
function tweet(rate: number, seconds: number, from: number, to: number): Clip {
  return tone(rate, seconds, from, to)
    .add(tone(rate, seconds, from * 2, to * 2), 0, 0.1)
    .swell(seconds * 0.3, seconds * 0.5);
}

// Middle C is 60. D4 is 62, A4 is 69, D5 is 74.
const SOUND_LIST = {
  // -------------------------------------------------------------------------
  // The interface
  // -------------------------------------------------------------------------

  /** Any button. */
  uiClick: {
    make: (r) =>
      mix(r, 0.07, [tone(r, 0.07, 1250, 820).decay(0.001, 0.012), click(r, 3000, 1).gain(0.25)]),
    level: 0.22,
    gap: 0.03,
    vary: 0.03,
  },
  /** A tab, a card, a choice among several. */
  uiSelect: {
    make: (r) =>
      mix(r, 0.12, [
        tone(r, 0.1, 620, 560).decay(0.002, 0.02),
        tone(r, 0.1, 930, 900).decay(0.002, 0.03).gain(0.4),
      ]),
    level: 0.22,
    gap: 0.03,
    vary: 0.03,
  },
  /** Starting something: a match, a raid. */
  uiConfirm: {
    make: (r) => chime(r, [74, 81], 0.085, 0.14),
    level: 0.3,
    gap: 0.1,
    vary: 0,
  },
  /** A window opens. */
  uiOpen: {
    make: (r) => whoosh(r, 0.14, 500, 2200, 2).swell(0.05, 0.08),
    level: 0.16,
    gap: 0.05,
    vary: 0.04,
  },
  /** A window closes. */
  uiClose: {
    make: (r) => whoosh(r, 0.12, 1800, 450, 3).swell(0.03, 0.08),
    level: 0.14,
    gap: 0.05,
    vary: 0.04,
  },
  /** The game said no: not enough Skystone, no room, not yet. */
  uiDenied: {
    make: (r) => {
      const buzz = (): Clip => tone(r, 0.09, 196, 175, 'saw').lowpass(1100).swell(0.008, 0.03);
      return mix(r, 0.24, [buzz(), [buzz().gain(0.8), 0.12]]);
    },
    level: 0.17,
    gap: 0.25,
    vary: 0,
    priority: 2,
  },
  /** Ultra-soft brushed-brass tick when hovering an interactive control. */
  uiHover: {
    make: (r) =>
      mix(r, 0.036, [
        ping(r, 1760, 0.009).gain(0.75),
        tone(r, 0.028, 1320, 1180, 'triangle').decay(0.001, 0.008).gain(0.55),
        click(r, 4200, 230).gain(0.35),
      ]),
    level: 0.08,
    gap: 0.055,
    vary: 0.04,
    priority: 3,
  },
  /** Crisp slate-brass slide foley for staging drawers and tactical trays. */
  uiDrawer: {
    make: (r) =>
      mix(r, 0.16, [
        whoosh(r, 0.145, 520, 2100, 322, 1.7).swell(0.03, 0.085).gain(0.9),
        click(r, 3400, 323).gain(0.45),
        [ping(r, 1560, 0.028).gain(0.5), 0.085],
        [tone(r, 0.05, 780, 920, 'triangle').decay(0.002, 0.016).gain(0.35), 0.085],
      ]),
    level: 0.15,
    gap: 0.08,
    vary: 0.03,
    priority: 3,
  },
  /** A defense switches firing mode: mechanical detent plus arcane resonance. */
  modeToggle: {
    make: (r) =>
      mix(r, 0.22, [
        click(r, 2600, 231).gain(1.1),
        thump(r, 280, 160, 0.018).gain(0.7),
        [ping(r, n(79), 0.065).gain(0.65), 0.035],
        [bell(r, n(86), 0.09, 0.9).gain(0.4), 0.055],
      ]),
    level: 0.34,
    gap: 0.08,
    vary: 0.03,
    priority: 2,
  },
  /** Pitch-escalating crystalline combo/loot chime helper. */
  streakTick: {
    make: (r) =>
      mix(r, 0.26, [
        bell(r, n(74), 0.08, 0.85).gain(0.8),
        ping(r, n(86), 0.06).gain(0.55),
        click(r, 4000, 232).gain(0.22),
      ]),
    level: 0.28,
    gap: 0.04,
    vary: 0.02,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  /** A building is set down. */
  place: {
    make: (r) =>
      mix(r, 0.4, [
        thump(r, 150, 52, 0.07).gain(0.6),
        noise(r, 0.15, 4).bandpass(900, 500, 1).decay(0.002, 0.035).gain(1.1),
        tone(r, 0.06, 430, 300).decay(0.001, 0.012).gain(0.5),
      ]),
    level: 0.6,
    gap: 0.06,
    vary: 0.05,
  },
  /** A piece of wall is set down. Walls are painted in runs, so it is light. */
  placeWall: {
    make: (r) =>
      mix(r, 0.2, [
        thump(r, 230, 95, 0.035),
        noise(r, 0.06, 5).bandpass(1700, 1100, 1.2).decay(0.001, 0.014).gain(0.45),
      ]),
    level: 0.42,
    gap: 0.045,
    vary: 0.09,
  },
  /** A building is moved to a new place. */
  move: {
    make: (r) =>
      mix(r, 0.4, [
        whoosh(r, 0.2, 380, 1300, 6).swell(0.08, 0.1).gain(0.5),
        [thump(r, 170, 70, 0.05), 0.15],
      ]),
    level: 0.5,
    gap: 0.06,
    vary: 0.05,
  },
  /** A building is taken off the island. */
  remove: {
    make: (r) =>
      mix(r, 0.36, [
        whoosh(r, 0.34, 2600, 420, 7).decay(0.02, 0.09),
        tone(r, 0.3, 520, 190).decay(0.01, 0.07).gain(0.4),
      ]),
    level: 0.4,
    gap: 0.06,
    vary: 0.05,
  },
  /** A Wisp sets to work: two taps of a hammer. */
  buildStart: {
    make: (r) => {
      const tap = (hz: number): Clip =>
        mix(r, 0.3, [
          bell(r, hz, 0.05, 1.3).gain(0.5),
          thump(r, 260, 150, 0.02),
          click(r, 2500, 8),
        ]);
      return mix(r, 0.5, [tap(1750), [tap(2050).gain(0.8), 0.17]]);
    },
    level: 0.4,
    gap: 0.12,
    vary: 0.05,
  },
  /** A building is finished. */
  complete: {
    make: (r) =>
      chime(r, [74, 78, 81, 86], 0.075, 0.3, (rate, hz, tau) => bell(rate, hz, tau, 0.65)),
    level: 0.36,
    gap: 0.2,
    vary: 0.02,
    deferred: true,
    priority: 2,
  },
  /** The Starheart reaches a new tier: majestic brass, choir bloom, timpani, and crystal bells. */
  ascended: {
    make: (r) =>
      mix(r, 3.3, [
        subPunch(r, 64, 42, 0.28).gain(0.75),
        timpani(r, 58, 0.3, 18).gain(0.75),
        call(
          r,
          [
            [50, 0, 2.2],
            [57, 0.05, 2.15],
            [62, 0.1, 2.1],
            [66, 0.28, 1.9],
            [74, 0.42, 1.75],
          ],
          4.8,
        ).gain(0.38),
        [choir(r, [62, 66, 69, 74], 2.2).normalise(0.32), 0.15],
        [chime(r, [74, 81, 86, 90], 0.13, 0.62, bell).gain(0.55), 0.22],
        [crystalShatter(r, 1.1, 6, 19).gain(0.22), 0.35],
      ]),
    level: 0.62,
    gap: 1,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** The Starheart knits a broken building back together. */
  rebuilt: {
    make: (r) =>
      mix(r, 1, [
        chime(r, [81, 86, 90], 0.06, 0.18).gain(0.8),
        noise(r, 0.4, 9).highpass(5000).swell(0.15, 0.25).gain(0.12),
      ]),
    level: 0.3,
    gap: 0.15,
    vary: 0.04,
  },
  /** A squad has finished training. */
  trained: {
    make: (r) => mix(r, 0.6, [drum(r, 110, 0.05, 10), [drum(r, 130, 0.06, 11), 0.12]]),
    level: 0.4,
    gap: 0.2,
    vary: 0.03,
  },
  /** An Invocation is ready at the Forge. */
  prepared: {
    make: (r) => chime(r, [88, 93], 0.1, 0.35).tremolo(9, 0.25),
    level: 0.28,
    gap: 0.2,
    vary: 0,
    long: true,
  },
  /** The Research Spire has finished. */
  research: {
    make: (r) => chime(r, [86, 88, 93, 98], 0.07, 0.25),
    level: 0.28,
    gap: 0.2,
    vary: 0,
    long: true,
  },
  /** Traps are wound up again. */
  rearm: {
    make: (r) => {
      const out = mix(r, 0.4, []);
      for (let i = 0; i < 4; i += 1) out.add(click(r, 1800 + i * 500, 12 + i).gain(0.7), i * 0.05);
      return out.add(thump(r, 320, 200, 0.02), 0.21).add(bell(r, 1400, 0.04).gain(0.3), 0.21);
    },
    level: 0.4,
    gap: 0.2,
    vary: 0.03,
  },

  // -------------------------------------------------------------------------
  // Signals
  // -------------------------------------------------------------------------

  /** The horn of warning: a rival's scout is over your stronghold. */
  hornScouted: {
    make: (r) =>
      call(
        r,
        [
          [53, 0, 0.55],
          [50, 0.5, 1.2],
          [38, 0.5, 1.2],
        ],
        4,
      ).highpass(90),
    level: 0.5,
    gap: 2,
    vary: 0,
    long: true,
    priority: 1,
  },
  /** The horn of the raid: your own skyship is over a rival. */
  hornRaid: {
    make: (r) =>
      call(
        r,
        [
          [50, 0, 0.26],
          [57, 0.24, 0.26],
          [62, 0.48, 0.9],
        ],
        6,
      ),
    level: 0.45,
    gap: 2,
    vary: 0,
    long: true,
    priority: 1,
  },
  /** A partner joined an ongoing raid: rallying rising horn-chime. */
  raidJoined: {
    make: (r) =>
      mix(r, 1.0, [
        call(
          r,
          [
            [57, 0, 0.24],
            [64, 0.18, 0.6],
          ],
          5,
        ).gain(0.45),
        [bell(r, n(76), 0.26, 0.9).gain(0.55), 0.18],
      ]),
    level: 0.36,
    gap: 0.5,
    vary: 0.02,
    priority: 2,
  },
  /** A Warden left a shared raid: muted descending horn-chime. */
  raidLeft: {
    make: (r) =>
      mix(r, 1.0, [
        call(
          r,
          [
            [62, 0, 0.26],
            [55, 0.22, 0.58],
          ],
          3,
        ).gain(0.42),
        [ping(r, n(67), 0.24).gain(0.45), 0.22],
      ]),
    level: 0.32,
    gap: 0.5,
    vary: 0.02,
    priority: 2,
  },
  /** The scout is over: squads may land. */
  assault: {
    make: (r) =>
      mix(r, 1.6, [
        drum(r, 62, 0.16, 20).gain(0.8),
        [drum(r, 62, 0.16, 21).gain(0.85), 0.24],
        [drum(r, 55, 0.24, 22), 0.48],
      ]),
    level: 0.7,
    gap: 1,
    vary: 0,
    priority: 1,
  },
  /** Campaign Boss Encounter Intro: menacing double timpani, dark brass fanfare, choir, and bell toll. */
  bossIntro: {
    make: (r) =>
      mix(r, 2.5, [
        subPunch(r, 68, 40, 0.3).gain(0.85),
        timpani(r, 52, 0.3, 280).gain(0.9),
        [timpani(r, 48, 0.36, 281).gain(1.0), 0.36],
        call(
          r,
          [
            [45, 0.06, 0.42],
            [50, 0.36, 1.5],
            [53, 0.36, 1.5],
            [57, 0.44, 1.42],
          ],
          5.2,
        ).gain(0.52),
        [choir(r, [50, 53, 57], 1.7).normalise(0.32), 0.32],
        [bell(r, n(50), 0.75, 1.25).gain(0.42), 0.36],
      ]),
    level: 0.64,
    gap: 1.5,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** The first Sigil of a raid: Breach — crisp rising two-bell lift with warm horn fifth. */
  sigil1: {
    make: (r) =>
      mix(r, 1.8, [
        subPunch(r, 66, 48, 0.16).gain(0.42),
        chime(r, [81, 88], 0.11, 0.46, bell).gain(0.95),
        call(
          r,
          [
            [57, 0.02, 0.75],
            [64, 0.11, 0.85],
          ],
          4.2,
        ).gain(0.32),
      ]),
    level: 0.44,
    gap: 0.3,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** The second: Heartfall — richer three-bell harmonic lift, timpani strike, and fuller horn triad. */
  sigil2: {
    make: (r) =>
      mix(r, 2.4, [
        subPunch(r, 64, 46, 0.22).gain(0.58),
        timpani(r, 57, 0.24, 282).gain(0.68),
        chime(r, [81, 85, 88], 0.11, 0.56, bell).gain(0.95),
        call(
          r,
          [
            [57, 0.02, 1.15],
            [61, 0.12, 1.1],
            [64, 0.22, 1.15],
          ],
          4.8,
        ).gain(0.4),
        [crystalShatter(r, 0.8, 5, 283).gain(0.2), 0.22],
      ]),
    level: 0.48,
    gap: 0.3,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** The third: Ruin — grand four-bell triumph with deep bell, soaring brass chord, choir bloom, and timpani. */
  sigil3: {
    make: (r) =>
      mix(r, 3.6, [
        subPunch(r, 62, 42, 0.3).gain(0.72),
        timpani(r, 55, 0.28, 284).gain(0.75),
        [timpani(r, 62, 0.32, 285).gain(0.85), 0.32],
        chime(r, [81, 85, 88, 93], 0.105, 0.7, bell).gain(0.95),
        bell(r, n(45), 0.78, 1.35).gain(0.55),
        call(
          r,
          [
            [57, 0.2, 1.55],
            [61, 0.26, 1.5],
            [64, 0.32, 1.5],
            [69, 0.36, 1.55],
          ],
          5.5,
        ).gain(0.42),
        [choir(r, [64, 69, 73], 1.9).normalise(0.32), 0.32],
        [crystalShatter(r, 1.0, 6, 286).gain(0.22), 0.36],
      ]),
    level: 0.52,
    gap: 0.3,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** A raid that went your way is over: heroic brass fanfare, timpani double-hit, choir, and bell cascade. */
  victory: {
    make: (r) =>
      mix(r, 2.9, [
        subPunch(r, 66, 46, 0.24).gain(0.65),
        call(
          r,
          [
            [62, 0, 0.2],
            [66, 0.16, 0.2],
            [69, 0.32, 0.2],
            [74, 0.48, 1.55],
            [66, 0.48, 1.55],
            [57, 0.48, 1.55],
          ],
          6,
        ).gain(0.55),
        timpani(r, 57, 0.18, 287).gain(0.6),
        [timpani(r, 62, 0.28, 23).gain(0.85), 0.48],
        [choir(r, [62, 66, 69, 74], 1.75).normalise(0.34), 0.48],
        [chime(r, [74, 81, 86, 90], 0.08, 0.52, bell).gain(0.45), 0.46],
      ]),
    level: 0.54,
    gap: 2,
    vary: 0,
    deferred: true,
    priority: 1,
  },
  /** A raid that went against you is over: solemn timpani toll, descending horns, and dark choir sigh. */
  raidOver: {
    make: (r) =>
      mix(r, 2.6, [
        subPunch(r, 58, 38, 0.32).gain(0.75),
        timpani(r, 50, 0.34, 24).gain(0.9),
        call(
          r,
          [
            [57, 0.05, 0.52],
            [53, 0.5, 0.52],
            [50, 0.95, 1.35],
            [38, 0.95, 1.35],
          ],
          2.8,
        ).gain(0.54),
        [choir(r, [50, 53, 57], 1.65).normalise(0.28), 0.5],
        [bell(r, n(50), 0.72, 0.85).gain(0.32), 0.95],
      ]),
    level: 0.48,
    gap: 2,
    vary: 0,
    long: true,
    priority: 1,
  },
  /** A store gives up its share. */
  loot: {
    make: (r) =>
      scatter(
        r,
        0.5,
        6,
        25,
        (roll) => ping(r, 2400 + roll() * 2400, 0.04).gain(0.5 + roll() * 0.5),
        0.22,
      ),
    level: 0.3,
    gap: 0.12,
    vary: 0.06,
  },
  /** The Aegis shield closes over a stronghold. */
  shield: {
    make: (r) =>
      mix(r, 1.6, [
        tone(r, 1.5, 290, 880)
          .add(tone(r, 1.5, 293, 886))
          .swell(0.5, 0.9)
          .gain(0.4),
        noise(r, 1.5, 26).bandpass(3000, 7000, 3).swell(0.6, 0.8).gain(0.25),
        [bell(r, n(86), 0.5, 0.6).gain(0.5), 0.5],
      ]),
    level: 0.4,
    gap: 1,
    vary: 0,
  },
  /** Open war: the truce is over. */
  phaseWar: {
    make: (r) =>
      mix(r, 2.8, [
        call(
          r,
          [
            [50, 0, 0.5],
            [57, 0.45, 1.6],
            [45, 0.45, 1.6],
          ],
          5,
        ).gain(0.6),
        [drum(r, 58, 0.22, 27), 0.45],
        [drum(r, 58, 0.22, 28).gain(0.7), 0.85],
      ]),
    level: 0.55,
    gap: 3,
    vary: 0,
    long: true,
    priority: 1,
  },
  /** Starfall: the last minutes of the match — sweeping choir, double timpani, sub-boom, and star-bell shimmer. */
  phaseStarfall: {
    make: (r) =>
      mix(r, 3.6, [
        choir(r, [50, 57, 62, 65], 3.4).normalise(0.52),
        subPunch(r, 60, 38, 0.36).gain(0.75),
        timpani(r, 52, 0.32, 29).gain(0.9),
        [timpani(r, 55, 0.34, 30).gain(0.95), 0.58],
        [chime(r, [74, 77, 81, 86], 0.11, 0.72, bell).gain(0.42), 0.58],
        [crystalShatter(r, 1.2, 10, 288).gain(0.18), 0.62],
      ]),
    level: 0.62,
    gap: 3,
    vary: 0,
    long: true,
    priority: 1,
  },
  /** The match is over. */
  matchEnd: {
    make: (r) =>
      mix(r, 3.6, [
        call(
          r,
          [
            [50, 0, 2.8],
            [57, 0, 2.8],
            [62, 0.05, 2.75],
            [66, 0.1, 2.7],
            [69, 0.15, 2.65],
          ],
          4.5,
        ).gain(0.4),
        drum(r, 50, 0.35, 31),
        [bell(r, n(74), 1.1, 0.7).gain(0.4), 0.1],
      ]),
    level: 0.55,
    gap: 3,
    vary: 0,
    long: true,
    priority: 1,
  },

  // -------------------------------------------------------------------------
  // Squads and their blows
  // -------------------------------------------------------------------------

  /** A squad leaves the skyship as a comet. */
  launch: {
    make: (r) =>
      mix(r, 0.6, [
        whoosh(r, 0.55, 3200, 500, 40, 2).swell(0.3, 0.15),
        tone(r, 0.55, 900, 240).swell(0.3, 0.2).gain(0.12),
      ]),
    level: 0.34,
    gap: 0.08,
    vary: 0.08,
  },
  /** The comet hits the ground. */
  landing: {
    make: (r) =>
      mix(r, 1, [
        thump(r, 125, 38, 0.16).gain(0.6),
        noise(r, 0.6, 41).lowpass(3000, 240).decay(0.002, 0.11).gain(2),
        cracks(r, 0.5, 6, 42).gain(1),
      ]).drive(1.5),
    level: 0.72,
    gap: 0.07,
    vary: 0.07,
  },
  /** A Paragon lands: sub-bass shockwave, masonry crackle, and heroic bronze ring. */
  landingParagon: {
    make: (r) =>
      mix(r, 1.85, [
        blast(r, 1, 43),
        subPunch(r, 66, 44, 0.24).gain(0.82),
        masonryCrumble(r, 1.0, 10, 44).gain(0.45),
        bell(r, n(50), 0.5, 1.2).gain(0.32),
        [crystalShatter(r, 0.7, 8, 289).gain(0.22), 0.03],
      ]),
    level: 0.85,
    gap: 0.2,
    vary: 0.03,
    priority: 1,
  },
  /** A small or quick troop swings. */
  swingLight: {
    make: (r) => whoosh(r, 0.09, 1400, 4200, 45, 1.2).swell(0.03, 0.05),
    level: 0.2,
    gap: 0.06,
    vary: 0.12,
    priority: 3,
  },
  /** A big troop swings. */
  swingHeavy: {
    make: (r) =>
      mix(r, 0.2, [
        whoosh(r, 0.18, 320, 1250, 46, 1.1).swell(0.07, 0.09).gain(1.6),
        tone(r, 0.16, 95, 70).swell(0.05, 0.08).gain(0.15),
      ]),
    level: 0.34,
    gap: 0.08,
    vary: 0.1,
    priority: 3,
  },
  /** A troop is struck. */
  hitUnit: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 1) * 0.06;
      return mix(r, 0.14, [
        thump(r, 230 * shift, 115 * shift, 0.02),
        noise(r, 0.05, 47 + v * 31)
          .bandpass(1100 * shift, 800 * shift, 1 + v * 0.15)
          .decay(0.001, 0.012)
          .gain(0.5 + v * 0.05),
      ]);
    },
    level: 0.3,
    gap: 0.07,
    vary: 0.14,
    priority: 3,
    variants: 3,
  },
  /** A building is struck: stone takes the blow. */
  hitStone: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 1) * 0.07;
      return mix(r, 0.2, [
        thump(r, 170 * shift, 88 * shift, 0.03),
        noise(r, 0.06, 48 + v * 37)
          .bandpass(2300 * shift, 1500 * shift, 2)
          .decay(0.0008, 0.01)
          .gain(0.7),
        tone(r, 0.04, 3100 * shift, 2700 * shift)
          .decay(0.0005, 0.006)
          .gain(0.15 + v * 0.03),
      ]);
    },
    level: 0.34,
    gap: 0.08,
    vary: 0.16,
    priority: 3,
    variants: 3,
  },
  /** A troop falls. */
  death: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 1) * 0.07;
      return mix(r, 0.3, [
        whoosh(r, 0.22, 800 * shift, 260 * shift, 49 + v * 29).decay(0.004, 0.05),
        tone(r, 0.1, 310 * shift, 130 * shift)
          .decay(0.002, 0.03)
          .gain(0.5),
      ]);
    },
    level: 0.3,
    gap: 0.07,
    vary: 0.15,
    priority: 3,
    variants: 3,
  },
  /** A troop goes over the rim of the island. */
  fall: {
    make: (r) =>
      tone(r, 0.7, 950, 230)
        .swell(0.04, 0.5)
        .gain(0.6)
        .add(whoosh(r, 0.7, 2000, 500, 50).swell(0.1, 0.5).gain(0.2)),
    level: 0.12,
    gap: 0.12,
    vary: 0.12,
    priority: 3,
  },
  /** A toppling building lands on a troop. */
  crushed: {
    make: (r) =>
      mix(r, 0.4, [
        thump(r, 140, 50, 0.06).gain(0.6),
        noise(r, 0.14, 51).lowpass(1800, 500).decay(0.001, 0.04).gain(1.2),
      ]),
    level: 0.45,
    gap: 0.08,
    vary: 0.1,
    priority: 2,
  },
  /** A troop is thrown through the air. */
  knockback: {
    make: (r) => whoosh(r, 0.2, 450, 1900, 52).swell(0.05, 0.13),
    level: 0.24,
    gap: 0.09,
    vary: 0.12,
    priority: 3,
  },
  /** A Vaulter goes over a wall. */
  leap: {
    make: (r) => whoosh(r, 0.24, 650, 2700, 53, 1.8).swell(0.1, 0.12),
    level: 0.24,
    gap: 0.08,
    vary: 0.1,
    priority: 3,
  },
  /** A Phasewalker steps through a wall. */
  blink: {
    make: (r) =>
      mix(r, 0.3, [
        tone(r, 0.24, 2500, 1150).tremolo(42, 0.8).decay(0.03, 0.06),
        noise(r, 0.2, 54).highpass(4000).decay(0.04, 0.04).gain(0.2),
      ]),
    level: 0.24,
    gap: 0.08,
    vary: 0.08,
    priority: 3,
  },
  /** A Mendwing's mend takes hold. */
  mend: {
    make: (r) =>
      mix(r, 1.2, [
        ping(r, n(81), 0.22).swell(0.03, 0.4),
        [ping(r, n(88), 0.25).gain(0.7), 0.06],
        noise(r, 0.5, 55).highpass(6000).swell(0.2, 0.3).gain(0.06),
      ]),
    level: 0.2,
    gap: 0.25,
    vary: 0.05,
    priority: 3,
  },
  /** A Garrison Hall's squads come out to fight. */
  sally: {
    make: (r) => {
      const out = mix(r, 1.3, []);
      [0, 0.14, 0.26, 0.36, 0.44].forEach((at, i) =>
        out.add(drum(r, 120, 0.04, 56 + i).gain(0.5 + i * 0.1), at),
      );
      return out.add(call(r, [[62, 0.44, 0.5]], 5).gain(0.4));
    },
    level: 0.5,
    gap: 1,
    vary: 0,
    priority: 2,
  },
  /** A siege unit breaks open and the squad inside comes out. */
  release: {
    make: (r) => mix(r, 0.6, [cracks(r, 0.3, 5, 61).gain(1.6), thump(r, 160, 60, 0.06).gain(0.5)]),
    level: 0.5,
    gap: 0.2,
    vary: 0.06,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Shots. Each defense has a voice of its own, so that it can be told by ear.
  // -------------------------------------------------------------------------

  /** The Bolt Turret: a heavy crossbow. */
  shotBolt: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 1) * 0.05;
      return mix(r, 0.25, [
        click(r, 2200 * shift, 70 + v * 23),
        pluck(r, 196 * shift, 0.2, 0.9, 71 + v * 29)
          .decay(0.001, 0.05)
          .gain(0.8),
        thump(r, 135 * shift, 80 * shift, 0.025).gain(0.7),
      ]);
    },
    level: 0.5,
    gap: 0.06,
    vary: 0.06,
    priority: 3,
    variants: 3,
  },
  /** The Watchspire: a bolt of light. */
  shotSpire: {
    make: (r) =>
      mix(r, 0.3, [
        tone(r, 0.2, 1900, 520).tremolo(64, 0.5).decay(0.004, 0.05),
        ping(r, 2600, 0.03).gain(0.3),
      ]),
    level: 0.26,
    gap: 0.06,
    vary: 0.07,
    priority: 3,
  },
  /** The Stormpiercer: lightning that reaches the sky. */
  shotStorm: {
    make: (r) =>
      mix(r, 0.4, [
        noise(r, 0.26, 72).highpass(1500).tremolo(87, 0.95).decay(0.001, 0.07),
        tone(r, 0.14, 950, 120, 'square').lowpass(2400).decay(0.001, 0.03).gain(0.35),
        thump(r, 110, 50, 0.05).gain(0.6),
      ]),
    level: 0.5,
    gap: 0.07,
    vary: 0.07,
    priority: 2,
  },
  /** The Cometcaster: a great arm throws a boulder. */
  shotComet: {
    make: (r) =>
      mix(r, 0.7, [
        thump(r, 96, 44, 0.11).gain(0.5),
        tone(r, 0.12, 92, 120, 'saw').bandpass(620, 840, 3).swell(0.02, 0.06).gain(0.9),
        [whoosh(r, 0.4, 380, 950, 73).swell(0.1, 0.28).gain(1.1), 0.06],
      ]),
    level: 0.55,
    gap: 0.1,
    vary: 0.05,
    priority: 2,
  },
  /** The Star Orrery: celestial starlight salvo launch. */
  shotStarRain: {
    make: (r) =>
      mix(r, 0.62, [
        chime(r, [81, 88, 93], 0.035, 0.14, bell).gain(0.55),
        whoosh(r, 0.46, 900, 3400, 234, 1.8).swell(0.06, 0.34).gain(1.0),
        thump(r, 150, 68, 0.06).gain(0.45),
      ]),
    level: 0.48,
    gap: 0.09,
    vary: 0.05,
    priority: 2,
  },
  /** The Aether Repeater: crisp high-tech rapid arcane pulse. */
  shotRepeater: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 0.5) * 0.05;
      return mix(r, 0.15, [
        click(r, 3200 * shift, 235 + v * 19).gain(0.9),
        tone(r, 0.09, 1420 * shift, 460 * shift, 'triangle')
          .decay(0.001, 0.022)
          .gain(0.75),
        tone(r, 0.06, 2840 * shift, 1280 * shift)
          .decay(0.001, 0.014)
          .gain(0.4),
      ]);
    },
    level: 0.32,
    gap: 0.045,
    vary: 0.06,
    priority: 3,
    variants: 2,
  },
  /** The Sunlance: searing focused solar beam tick. */
  shotSunlance: {
    make: (r) =>
      mix(r, 0.34, [
        tone(r, 0.28, 720, 760, 'saw').bandpass(1350, 1750, 2.2).swell(0.015, 0.16).gain(0.75),
        tone(r, 0.26, 1440, 1520).tremolo(48, 0.4).swell(0.01, 0.16).gain(0.45),
        noise(r, 0.24, 236).bandpass(3200, 4800, 3.2).swell(0.01, 0.16).gain(0.45),
      ]).drive(1.4),
    level: 0.38,
    gap: 0.05,
    vary: 0.02,
    priority: 2,
  },
  /** A Glintshot's bow. */
  shotGlint: {
    make: (r) =>
      mix(r, 0.2, [
        pluck(r, 392, 0.16, 0.8, 74).decay(0.001, 0.035),
        [whoosh(r, 0.07, 3000, 5200, 75).swell(0.02, 0.04).gain(0.25), 0.01],
      ]),
    level: 0.34,
    gap: 0.05,
    vary: 0.1,
    priority: 3,
  },
  /** A Flarecaster's fire. */
  shotFlare: {
    make: (r) =>
      mix(r, 0.45, [
        noise(r, 0.4, 76).lowpass(700, 2600).tremolo(23, 0.4).swell(0.05, 0.3),
        thump(r, 190, 90, 0.03).gain(0.5),
      ]),
    level: 0.34,
    gap: 0.08,
    vary: 0.08,
    priority: 3,
  },
  /** A Thunder Manta lets its blast egg fall. */
  shotEgg: {
    make: (r) =>
      tone(r, 0.42, 1250, 480)
        .swell(0.05, 0.3)
        .gain(0.5)
        .add(click(r, 1500, 77).gain(0.4)),
    level: 0.11,
    gap: 0.08,
    vary: 0.1,
    priority: 3,
  },
  /** Any shot the game has no voice for yet. */
  shotPlain: {
    make: (r) =>
      mix(r, 0.14, [
        whoosh(r, 0.08, 1500, 3200, 78).swell(0.01, 0.06),
        tone(r, 0.08, 520, 300).decay(0.002, 0.02).gain(0.5),
      ]),
    level: 0.26,
    gap: 0.06,
    vary: 0.1,
    priority: 3,
  },
  /** A Hardlight Wall deflects an enemy shot: crystalline barrier ricochet ping. */
  shotBlocked: {
    make: (r) =>
      mix(r, 0.28, [
        bell(r, 2340, 0.075, 1.2).gain(0.7),
        tone(r, 0.12, 3400, 1950).decay(0.001, 0.03).gain(0.5),
        noise(r, 0.06, 237).highpass(4500).decay(0.0005, 0.014).gain(0.45),
      ]),
    level: 0.32,
    gap: 0.05,
    vary: 0.1,
    priority: 3,
  },
  /** A Gale wind bends a projectile off-course: airy curved Doppler whistle. */
  shotBent: {
    make: (r) =>
      mix(r, 0.28, [
        whoosh(r, 0.26, 850, 2600, 238, 2.2).swell(0.05, 0.16).gain(1.1),
        tone(r, 0.22, 620, 1280).swell(0.06, 0.14).gain(0.35),
      ]),
    level: 0.26,
    gap: 0.06,
    vary: 0.1,
    priority: 3,
  },
  /** A small shot arrives. */
  impact: {
    make: (r) =>
      mix(r, 0.12, [
        noise(r, 0.05, 79).bandpass(1900, 1200, 1.4).decay(0.0006, 0.01),
        thump(r, 185, 100, 0.018).gain(0.7),
      ]),
    level: 0.24,
    gap: 0.06,
    vary: 0.14,
    priority: 3,
  },
  /** A bolt of light arrives. */
  impactSpark: {
    make: (r) =>
      scatter(r, 0.25, 4, 80, (roll) => ping(r, 2000 + roll() * 3200, 0.025).gain(0.6), 0.05).add(
        noise(r, 0.08, 81).highpass(3500).decay(0.001, 0.015).gain(0.3),
      ),
    level: 0.22,
    gap: 0.06,
    vary: 0.12,
    priority: 3,
  },
  /** A Star Orrery starfall meteor bursts in crystalline fire. */
  impactStarRain: {
    make: (r) =>
      mix(r, 0.85, [
        blast(r, 0.55, 239).gain(0.75),
        scatter(
          r,
          0.55,
          10,
          240,
          (roll) => bell(r, 1800 + roll() * 3400, 0.06 + roll() * 0.08, 0.9).gain(0.45),
          0.18,
        ),
        ping(r, n(86), 0.18).gain(0.4),
      ]),
    level: 0.64,
    gap: 0.08,
    vary: 0.08,
    priority: 2,
  },
  /** Isolde Wren's Skyfall meteor strikes the earth: cataclysmic sub-bass, masonry crumble, and crystal shatter. */
  impactSkyfall: {
    make: (r) =>
      mix(r, 2.5, [
        blast(r, 1.15, 241),
        subPunch(r, 64, 42, 0.36).gain(0.95),
        masonryCrumble(r, 1.5, 16, 242).gain(0.62),
        [bell(r, n(50), 0.7, 1.1).gain(0.42), 0.02],
        [crystalShatter(r, 1.4, 18, 243).gain(0.42), 0.04],
      ]).drive(1.7),
    level: 0.96,
    gap: 0.3,
    vary: 0.02,
    priority: 1,
  },
  /** A boulder, a mine or a blast egg goes off: layered sub-bass thump and masonry debris. */
  explosion: {
    make: (r) =>
      mix(r, 1.35, [
        blast(r, 0.7, 82),
        subPunch(r, 68, 46, 0.2).gain(0.72),
        masonryCrumble(r, 0.95, 9, 290).gain(0.42),
      ]).drive(1.6),
    level: 0.8,
    gap: 0.09,
    vary: 0.08,
    priority: 2,
  },
  /** Fire bursts where a flare lands. */
  explosionFire: {
    make: (r) =>
      mix(r, 0.6, [
        noise(r, 0.55, 83).lowpass(4200, 380).decay(0.003, 0.1).gain(1.6),
        thump(r, 150, 55, 0.07).gain(0.45),
      ]),
    level: 0.5,
    gap: 0.08,
    vary: 0.1,
    priority: 2,
  },
  /** The Gale Horn: a wall of wind. */
  coneGale: {
    make: (r) => {
      const up = whoosh(r, 0.4, 280, 1150, 84, 1.2);
      const down = whoosh(r, 0.5, 1150, 380, 85, 1.2);
      return mix(r, 0.9, [
        mix(r, 0.9, [up, [down, 0.4]]).swell(0.16, 0.5),
        call(r, [[50, 0, 0.6]], 3).gain(0.12),
        noise(r, 0.9, 86).bandpass(1900, 2300, 9).swell(0.2, 0.5).gain(0.2),
      ]).highpass(120);
    },
    level: 0.55,
    gap: 0.12,
    vary: 0.05,
    priority: 2,
  },
  /** The Shard Scatterer: a spray of crystal. */
  coneShard: {
    make: (r) =>
      mix(r, 0.5, [
        scatter(
          r,
          0.5,
          14,
          87,
          (roll) => ping(r, 1900 + roll() * 3300, 0.03).gain(0.4 + roll() * 0.6),
          0.16,
        ),
        noise(r, 0.1, 88).highpass(4000).decay(0.001, 0.025).gain(0.5),
        thump(r, 210, 110, 0.025).gain(0.5),
      ]),
    level: 0.4,
    gap: 0.1,
    vary: 0.07,
    priority: 2,
  },
  /** The Skywhale's breath. */
  coneBreath: {
    make: (r) =>
      mix(r, 1, [
        noise(r, 0.95, 89).lowpass(520, 900).tremolo(31, 0.5).swell(0.12, 0.5),
        tone(r, 0.95, 62, 74, 'saw').lowpass(900).swell(0.12, 0.5).gain(0.35),
        whoosh(r, 0.95, 700, 1700, 90, 0.8).swell(0.2, 0.5).gain(1.1),
      ]),
    level: 0.5,
    gap: 0.15,
    vary: 0.05,
    priority: 2,
  },

  /** The Repulsor Pylon: a shockwave all round it. */
  pulseWave: {
    make: (r) =>
      mix(r, 0.8, [
        thump(r, 115, 42, 0.13).gain(0.6),
        whoosh(r, 0.4, 300, 1900, 91, 1).swell(0.02, 0.32).gain(1.3),
        tone(r, 0.3, 190, 92, 'square').lowpass(900).decay(0.004, 0.09).gain(0.4),
      ]),
    level: 0.55,
    gap: 0.1,
    vary: 0.05,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Collapse
  // -------------------------------------------------------------------------

  /** A building comes down: sub-bass ground hit, cascading masonry crumble, and shard debris. */
  collapse: {
    make: (r) =>
      mix(r, 1.75, [
        subPunch(r, 62, 42, 0.24).gain(0.78),
        thump(r, 95, 34, 0.2).gain(0.52),
        masonryCrumble(r, 1.55, 16, 101).gain(1.15),
        noise(r, 0.8, 102).lowpass(3200, 500).decay(0.002, 0.16).gain(1.05),
        [crystalShatter(r, 0.75, 7, 291).gain(0.18), 0.06],
      ]).drive(1.55),
    level: 0.76,
    gap: 0.1,
    vary: 0.1,
    priority: 2,
  },
  /** A piece of wall comes down. */
  collapseWall: {
    make: (r) =>
      mix(r, 0.72, [
        subPunch(r, 72, 48, 0.09).gain(0.62),
        thump(r, 145, 66, 0.06).gain(0.5),
        masonryCrumble(r, 0.62, 8, 103).gain(1.05),
        noise(r, 0.4, 104).lowpass(1600, 400).decay(0.002, 0.09).gain(0.95),
      ]),
    level: 0.5,
    gap: 0.07,
    vary: 0.14,
    priority: 2,
  },
  /** Soft stone clack as shattered rubble bounces and settles. */
  rubbleBounce: {
    make: (r, v = 0) => {
      const shift = 1 + (v - 1) * 0.08;
      return mix(r, 0.11, [
        noise(r, 0.05, 244 + v * 17)
          .bandpass(1500 * shift, 780 * shift, 1.8)
          .decay(0.0006, 0.011)
          .gain(0.95),
        thump(r, 210 * shift, 110 * shift, 0.016).gain(0.55),
        click(r, 2800 * shift, 245 + v * 13).gain(0.35),
      ]);
    },
    level: 0.24,
    gap: 0.045,
    vary: 0.14,
    priority: 3,
    variants: 3,
  },
  /** The Starheart breaks: cataclysmic sub-bass collapse, masonry cascade, and soaring crystal shatter tail. */
  collapseHeart: {
    make: (r) =>
      mix(r, 3.2, [
        blast(r, 1.05, 105),
        subPunch(r, 64, 40, 0.4).gain(0.95),
        masonryCrumble(r, 1.9, 16, 292).gain(0.65),
        crystalShatter(r, 2.2, 28, 106).gain(0.68),
        tone(r, 1.5, 620, 68).swell(0.02, 1.3).gain(0.28),
        [bell(r, n(50), 0.9, 1.15).gain(0.38), 0.04],
      ]).drive(1.55),
    level: 0.92,
    gap: 1,
    vary: 0,
    priority: 1,
  },

  // -------------------------------------------------------------------------
  // Traps
  // -------------------------------------------------------------------------

  /** Any trap goes off: the catch lets go. */
  trapSnap: {
    make: (r) =>
      mix(r, 0.4, [
        click(r, 2500, 110),
        bell(r, 1120, 0.06, 1.6).gain(0.6),
        thump(r, 260, 115, 0.03),
      ]),
    level: 0.5,
    gap: 0.08,
    vary: 0.06,
    priority: 2,
  },
  /** The Launch Plate throws what stood on it. */
  spring: {
    make: (r) =>
      mix(r, 0.6, [
        wobble(r, 0.5, 430, 26, 0.35).decay(0.002, 0.11),
        tone(r, 0.14, 300, 950).decay(0.003, 0.04).gain(0.6),
        bell(r, 760, 0.1, 1.5).gain(0.4),
      ]),
    level: 0.45,
    gap: 0.1,
    vary: 0.06,
    priority: 2,
  },
  /** The Whirlwind Snare pulls raiders inward in a swirling cyclonic vortex. */
  trapVortex: {
    make: (r) =>
      mix(r, 1.15, [
        whoosh(r, 1.05, 340, 1950, 246, 2.4).tremolo(7.5, 0.45).swell(0.12, 0.62).gain(1.1),
        tone(r, 0.95, 220, 440, 'triangle').tremolo(9, 0.4).swell(0.15, 0.55).gain(0.35),
        noise(r, 0.95, 247).bandpass(1600, 720, 4).swell(0.12, 0.58).gain(0.45),
      ]),
    level: 0.48,
    gap: 0.15,
    vary: 0.06,
    priority: 2,
  },
  /** The Phantom Cage releases eerie spectral defenders. */
  trapPhantoms: {
    make: (r) =>
      mix(r, 1.0, [
        tone(r, 0.85, 880, 310).tremolo(18, 0.55).swell(0.08, 0.58).gain(0.55),
        tone(r, 0.85, 1325, 468, 'triangle').swell(0.08, 0.55).gain(0.35),
        noise(r, 0.7, 248).bandpass(2800, 1100, 3.5).swell(0.06, 0.48).gain(0.55),
        [ping(r, n(87), 0.22).gain(0.45), 0.06],
      ]),
    level: 0.44,
    gap: 0.15,
    vary: 0.06,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Powers
  // -------------------------------------------------------------------------

  /** Isolde Wren casts a mote of heavy gravity. */
  shotGravity: {
    make: (r) =>
      mix(r, 0.34, [
        tone(r, 0.3, 420, 145).swell(0.03, 0.22).gain(0.75),
        tone(r, 0.26, 845, 290, 'triangle').tremolo(28, 0.5).swell(0.02, 0.18).gain(0.4),
        whoosh(r, 0.28, 1200, 320, 180, 2.2).swell(0.04, 0.2).gain(0.55),
      ]),
    level: 0.36,
    gap: 0.08,
    vary: 0.08,
  },
  /** Sol Maren strikes with a ray of sunlight. */
  shotDawn: {
    make: (r) =>
      mix(r, 0.32, [
        tone(r, 0.24, 1760, 1320).swell(0.01, 0.2).gain(0.55),
        ping(r, 2640, 0.07).gain(0.65),
        noise(r, 0.2, 181).bandpass(3600, 2000, 3).decay(0.004, 0.06).gain(0.45),
      ]),
    level: 0.32,
    gap: 0.08,
    vary: 0.06,
  },
  /** A gravity mote collapses on impact. */
  impactGravity: {
    make: (r) =>
      mix(r, 0.28, [
        thump(r, 140, 48, 0.055).gain(0.85),
        tone(r, 0.2, 520, 140, 'triangle').decay(0.003, 0.06).gain(0.45),
        whoosh(r, 0.18, 900, 240, 182, 1.8).decay(0.003, 0.05).gain(0.55),
      ]),
    level: 0.34,
    gap: 0.07,
    vary: 0.1,
  },
  /** The Starheart releases a resonant defensive pulse. */
  pulseHeart: {
    make: (r) =>
      mix(r, 0.95, [
        thump(r, 105, 38, 0.16).gain(0.7),
        bell(r, n(62), 0.35, 0.9).gain(0.65),
        whoosh(r, 0.55, 360, 2400, 183, 1.4).swell(0.03, 0.42).gain(1.0),
      ]),
    level: 0.62,
    gap: 0.15,
    vary: 0.04,
  },

  /** Battle Hymn: a rousing horn call and war drum. */
  castHymn: {
    make: (r) =>
      mix(r, 1.15, [
        call(
          r,
          [
            [57, 0, 0.28],
            [62, 0.22, 0.68],
            [69, 0.22, 0.68],
          ],
          5.5,
        ).gain(0.55),
        [drum(r, 68, 0.14, 184).gain(0.8), 0.22],
      ]),
    level: 0.46,
    gap: 0.3,
    vary: 0.02,
  },
  /** Stasis: time freezes in a downward crystalline lock. */
  castStasis: {
    make: (r) =>
      mix(r, 1.0, [
        tone(r, 0.65, 1380, 240).swell(0.03, 0.52).gain(0.5),
        tone(r, 0.65, 694, 121, 'triangle').swell(0.03, 0.52).gain(0.45),
        [bell(r, n(86), 0.24, 0.5).gain(0.65), 0.18],
        noise(r, 0.5, 185).bandpass(4200, 1200, 4).decay(0.01, 0.16).gain(0.35),
      ]),
    level: 0.42,
    gap: 0.3,
    vary: 0.03,
  },
  /** Tremor: the island bedrock shudders and splits. */
  castTremor: {
    make: (r) =>
      mix(r, 1.35, [
        thump(r, 95, 34, 0.22).gain(0.85),
        noise(r, 1.2, 186).lowpass(360).tremolo(11, 0.65).decay(0.03, 0.38).gain(1.35),
        cracks(r, 0.9, 10, 187).gain(1.1),
      ]).drive(1.7),
    level: 0.68,
    gap: 0.3,
    vary: 0.04,
  },
  /** Lightstep: buoyant low-gravity lift. */
  castLightstep: {
    make: (r) =>
      mix(r, 0.9, [
        whoosh(r, 0.65, 520, 3200, 188, 2.0).swell(0.18, 0.38).gain(0.9),
        chime(r, [74, 79, 86], 0.06, 0.18).gain(0.75),
      ]),
    level: 0.38,
    gap: 0.3,
    vary: 0.04,
  },
  /** Veil: shrouding troops in silent mist. */
  castVeil: {
    make: (r) =>
      mix(r, 1.05, [
        noise(r, 0.95, 189).bandpass(2200, 4400, 2.2).swell(0.28, 0.55).gain(0.9),
        tone(r, 0.9, 330, 260).swell(0.25, 0.55).gain(0.38),
        [ping(r, n(88), 0.18).gain(0.45), 0.2],
      ]),
    level: 0.36,
    gap: 0.3,
    vary: 0.03,
  },
  /** Gust: a sweeping directional wall of wind. */
  castGust: {
    make: (r) =>
      mix(r, 1.05, [
        whoosh(r, 0.95, 320, 1950, 190, 1.1).swell(0.14, 0.68).gain(1.3),
        noise(r, 0.9, 191).bandpass(1600, 2900, 5.5).swell(0.2, 0.55).gain(0.45),
        thump(r, 120, 52, 0.1).gain(0.4),
      ]),
    level: 0.52,
    gap: 0.3,
    vary: 0.05,
  },
  /** Starstrike is called down. */
  castStarstrike: {
    make: (r) =>
      mix(r, 1.2, [
        tone(r, 0.7, 380, 1700)
          .add(tone(r, 0.7, 384, 1716))
          .swell(0.4, 0.2)
          .gain(0.3),
        scatter(r, 0.9, 9, 120, (roll) => ping(r, 2200 + roll() * 3000, 0.08).gain(0.5), 0.6),
      ]),
    level: 0.4,
    gap: 0.3,
    vary: 0.03,
  },
  /** Mending Light. */
  castMending: {
    make: (r) =>
      mix(r, 1.8, [
        chime(r, [69, 73, 76], 0.05, 0.4).swell(0.12, 0.8),
        noise(r, 1, 121).highpass(6000).swell(0.4, 0.5).gain(0.06),
        [bell(r, n(88), 0.4, 0.4).gain(0.3), 0.2],
      ]),
    level: 0.36,
    gap: 0.3,
    vary: 0.03,
    long: true,
  },
  /** Any Invocation the game has no voice for yet. */
  cast: {
    make: (r) =>
      mix(r, 1, [
        tone(r, 0.5, 440, 1320).swell(0.25, 0.2).gain(0.35),
        [bell(r, n(81), 0.3, 0.6).gain(0.5), 0.3],
      ]),
    level: 0.36,
    gap: 0.3,
    vary: 0.03,
  },
  /** Orrin Vale hurls a boulder. */
  powerHurl: {
    make: (r) =>
      mix(r, 0.6, [
        whoosh(r, 0.42, 190, 900, 122, 1).swell(0.2, 0.18).gain(1.4),
        tone(r, 0.3, 74, 112, 'saw').lowpass(700).swell(0.1, 0.15).gain(0.35),
      ]),
    level: 0.55,
    gap: 0.2,
    vary: 0.04,
  },
  /** Orrin Vale slams the ground: visceral sub-bass tremor and fracturing masonry rumble. */
  powerSlam: {
    make: (r) =>
      mix(r, 2.25, [
        blast(r, 1, 123),
        subPunch(r, 60, 42, 0.34).gain(0.95),
        noise(r, 2, 124).lowpass(180).tremolo(9, 0.6).decay(0.05, 0.55).gain(0.75),
        masonryCrumble(r, 1.5, 14, 125).gain(0.58),
      ]).drive(1.5),
    level: 0.95,
    gap: 0.3,
    vary: 0.03,
    priority: 1,
  },
  /** Orrin Vale grows to Titanform: colossal mountain sub-swell, timpani, and resonant horn bloom. */
  powerTitan: {
    make: (r) =>
      mix(r, 1.8, [
        subPunch(r, 56, 44, 0.34).gain(0.72),
        tone(r, 1.1, 82, 164, 'saw')
          .add(tone(r, 1.1, 123, 246, 'saw'), 0, 0.6)
          .lowpass(400, 3600, 2)
          .swell(0.5, 0.3)
          .gain(0.6),
        call(r, [[50, 0.25, 1.2]], 4.6).gain(0.32),
        [bell(r, n(50), 0.45, 1.4).gain(0.52), 0.9],
        [timpani(r, 54, 0.28, 126).gain(0.95), 0.9],
        [masonryCrumble(r, 0.8, 8, 293).gain(0.4), 0.88],
      ]),
    level: 0.66,
    gap: 0.5,
    vary: 0,
    priority: 1,
  },
  /** Vessa Kirin streaks forward in a Lightning Dash. */
  powerDash: {
    make: (r) =>
      mix(r, 0.55, [
        noise(r, 0.08, 192).highpass(2000).decay(0.0006, 0.016).gain(1.2),
        whoosh(r, 0.42, 3400, 720, 193, 1.5).decay(0.006, 0.11).gain(1.3),
        tone(r, 0.3, 1480, 320, 'saw').lowpass(3200).tremolo(78, 0.8).decay(0.002, 0.08).gain(0.55),
      ]).drive(1.5),
    level: 0.62,
    gap: 0.15,
    vary: 0.06,
    priority: 2,
  },
  /** Crackling lightning streak when a Paragon dashes through enemy lines (`paragonDashed`). */
  dashStrike: {
    make: (r) =>
      mix(r, 0.42, [
        noise(r, 0.06, 249).highpass(2200).decay(0.0005, 0.012).gain(1.25),
        whoosh(r, 0.34, 4200, 900, 250, 1.7).decay(0.004, 0.08).gain(1.2),
        scatter(
          r,
          0.28,
          6,
          251,
          (roll, i) =>
            noise(r, 0.04, 252 + i)
              .bandpass(2100 + roll() * 2400, 1000, 2.8)
              .decay(0.0005, 0.008)
              .gain(0.75),
          0.2,
        ),
        tone(r, 0.22, 1760, 440, 'saw')
          .lowpass(3600)
          .tremolo(84, 0.85)
          .decay(0.002, 0.06)
          .gain(0.45),
      ]).drive(1.5),
    level: 0.56,
    gap: 0.08,
    vary: 0.08,
    priority: 2,
  },
  /** Vessa Kirin deploys a crackling Static Field. */
  powerStatic: {
    make: (r) =>
      mix(r, 0.95, [
        tone(r, 0.8, 220, 560, 'saw').lowpass(1800).tremolo(54, 0.75).swell(0.08, 0.55).gain(0.55),
        scatter(
          r,
          0.75,
          9,
          194,
          (roll, i) =>
            noise(r, 0.05, 195 + i)
              .bandpass(1800 + roll() * 2600, 1100 + roll() * 900, 2.5)
              .decay(0.0005, 0.01)
              .gain(0.65),
          0.55,
        ),
        thump(r, 150, 62, 0.09).gain(0.55),
      ]),
    level: 0.54,
    gap: 0.25,
    vary: 0.05,
    priority: 2,
  },
  /** Vessa Kirin unleashes Tempest Run across the stronghold: thunder sub-punch and crystalline arc shatter. */
  powerTempest: {
    make: (r) =>
      mix(r, 1.5, [
        subPunch(r, 68, 46, 0.24).gain(0.85),
        noise(r, 0.14, 205).highpass(1400).decay(0.0005, 0.03).gain(1.25),
        whoosh(r, 1.2, 600, 3400, 206, 1.3).swell(0.12, 0.78).gain(1.05),
        [noise(r, 0.12, 207).highpass(1600).decay(0.0005, 0.025).gain(1.2), 0.24],
        [noise(r, 0.12, 208).highpass(1800).decay(0.0005, 0.025).gain(1.1), 0.48],
        [crystalShatter(r, 0.95, 12, 294).gain(0.4), 0.06],
      ]).drive(1.75),
    level: 0.78,
    gap: 0.4,
    vary: 0.03,
    priority: 1,
  },
  /** Isolde Wren opens a pulling Gravity Well. */
  powerGravity: {
    make: (r) =>
      mix(r, 1.15, [
        tone(r, 1.0, 290, 74).swell(0.18, 0.65).gain(0.75),
        tone(r, 0.95, 584, 149, 'triangle').tremolo(18, 0.55).swell(0.22, 0.55).gain(0.45),
        whoosh(r, 0.9, 2200, 260, 209, 2.0).swell(0.25, 0.5).gain(0.95),
      ]),
    level: 0.58,
    gap: 0.25,
    vary: 0.04,
    priority: 2,
  },
  /** Isolde Wren rips wreckage aloft and hurls it. */
  powerWreckage: {
    make: (r) =>
      mix(r, 0.95, [
        cracks(r, 0.42, 7, 210).gain(1.1),
        tone(r, 0.55, 160, 440, 'triangle').swell(0.2, 0.25).gain(0.55),
        [whoosh(r, 0.45, 240, 1400, 211, 1.2).swell(0.14, 0.24).gain(1.25), 0.34],
      ]),
    level: 0.58,
    gap: 0.2,
    vary: 0.05,
    priority: 2,
  },
  /**
   * Isolde Wren summons Skyfall: ominous gravitational sub-bass pull and celestial crystal shimmer.
   * The actual meteor detonation plays via `impactSkyfall` on `projectileLanded`.
   */
  powerSkyfall: {
    make: (r) =>
      mix(r, 1.3, [
        subPunch(r, 64, 44, 0.3).gain(0.78),
        whoosh(r, 1.1, 2900, 260, 212, 1.8).swell(0.48, 0.35).gain(1.05),
        tone(r, 1.05, 580, 92).swell(0.45, 0.35).gain(0.65),
        tone(r, 0.95, 1165, 185, 'triangle').tremolo(22, 0.5).swell(0.35, 0.38).gain(0.35),
        [bell(r, n(62), 0.45, 0.9).gain(0.35), 0.12],
        [bell(r, n(69), 0.4, 0.8).gain(0.3), 0.28],
        [crystalShatter(r, 0.9, 10, 295).gain(0.32), 0.16],
      ]),
    level: 0.74,
    gap: 0.4,
    vary: 0.03,
    priority: 1,
  },
  /** Sol Maren raises a Hardlight Wall barrier. */
  powerHardlight: {
    make: (r) =>
      mix(r, 0.95, [
        chime(r, [74, 81, 86], 0.05, 0.26, bell).gain(0.75),
        tone(r, 0.75, 440, 880).swell(0.18, 0.45).gain(0.45),
        noise(r, 0.65, 214).bandpass(3200, 6200, 4).swell(0.2, 0.35).gain(0.35),
      ]),
    level: 0.48,
    gap: 0.25,
    vary: 0.03,
    priority: 2,
  },
  /** Sol Maren releases a healing pulse of Radiance. */
  powerRadiance: {
    make: (r) =>
      mix(r, 1.25, [
        choir(r, [62, 69, 74], 1.1).gain(0.55),
        chime(r, [74, 78, 81, 86], 0.06, 0.32, bell).gain(0.65),
      ]),
    level: 0.5,
    gap: 0.3,
    vary: 0.02,
    priority: 2,
  },
  /** Sol Maren invokes Dawnbreak: golden brass fanfare, sub-bass radiance, and crystalline halo tail. */
  powerDawnbreak: {
    make: (r) =>
      mix(r, 1.8, [
        subPunch(r, 64, 46, 0.24).gain(0.72),
        timpani(r, 62, 0.24, 296).gain(0.72),
        call(
          r,
          [
            [62, 0, 1.0],
            [69, 0.06, 1.05],
            [74, 0.14, 1.15],
          ],
          6,
        ).gain(0.48),
        [chime(r, [81, 86, 90, 93], 0.07, 0.42, bell).gain(0.62), 0.1],
        [crystalShatter(r, 1.1, 6, 297).gain(0.3), 0.18],
      ]),
    level: 0.74,
    gap: 0.5,
    vary: 0,
    priority: 1,
  },
  /** Any Paragon power the game has no voice for yet. */
  power: {
    make: (r) =>
      mix(r, 0.9, [
        whoosh(r, 0.5, 300, 2200, 127).swell(0.3, 0.15).gain(1.4),
        [thump(r, 120, 45, 0.12).gain(0.6), 0.4],
      ]),
    level: 0.5,
    gap: 0.2,
    vary: 0.04,
    priority: 2,
  },
  /** A Warden mends a building from afar. */
  wardenMend: {
    make: (r) =>
      mix(r, 1, [
        chime(r, [78, 81, 86], 0.06, 0.2),
        bell(r, 1750, 0.05, 1.3).gain(0.3),
        [bell(r, 2050, 0.05, 1.3).gain(0.25), 0.16],
      ]),
    level: 0.34,
    gap: 0.2,
    vary: 0.03,
    priority: 2,
  },
  /** A Warden wards a building. */
  wardenWard: {
    make: (r) =>
      mix(r, 1, [
        tone(r, 0.9, 220, 440)
          .add(tone(r, 0.9, 331, 662), 0, 0.5)
          .swell(0.3, 0.5)
          .gain(0.4),
        noise(r, 0.9, 128).bandpass(2500, 5000, 4).swell(0.35, 0.45).gain(0.2),
        [ping(r, n(86), 0.3).gain(0.4), 0.3],
      ]),
    level: 0.4,
    gap: 0.2,
    vary: 0.03,
    priority: 2,
  },
  /** A Warden's Thunderclap. */
  thunderclap: {
    make: (r) =>
      mix(r, 2.4, [
        // The crack, the tearing sound after it, and the roll that follows.
        noise(r, 0.2, 129).highpass(700).decay(0.0005, 0.035).gain(1.3),
        noise(r, 1.2, 132).lowpass(3600, 260).decay(0.003, 0.22).gain(1.5),
        thump(r, 90, 38, 0.26).gain(0.5),
        noise(r, 2.3, 130).bandpass(420, 150, 0.7).tremolo(6, 0.7).decay(0.02, 0.6).gain(1.6),
      ]).drive(2),
    level: 0.9,
    gap: 0.3,
    vary: 0.05,
    priority: 1,
  },
  /** Any Warden power the game has no voice for yet. */
  wardenPower: {
    make: (r) =>
      mix(r, 0.8, [whoosh(r, 0.4, 400, 2400, 131).swell(0.2, 0.15), [ping(r, n(81), 0.25), 0.25]]),
    level: 0.36,
    gap: 0.2,
    vary: 0.03,
    priority: 2,
  },
  /** A fallen Paragon stands again at its Sanctum. */
  revive: {
    make: (r) =>
      mix(r, 2.2, [
        chime(r, [62, 69, 74, 81], 0.12, 0.5, bell).gain(0.6),
        tone(r, 1.2, 147, 294)
          .add(tone(r, 1.2, 220, 440), 0, 0.6)
          .swell(0.6, 0.5)
          .gain(0.25),
      ]),
    level: 0.42,
    gap: 1,
    vary: 0,
    long: true,
    priority: 2,
  },
  // -------------------------------------------------------------------------
  // A defense about to strike
  // -------------------------------------------------------------------------

  /** A Gale Horn draws breath. */
  windupBreath: {
    make: (r) =>
      mix(r, 0.5, [
        whoosh(r, 0.5, 280, 1500, 140, 1.1).swell(0.42, 0.05).gain(1.2),
        noise(r, 0.5, 141).bandpass(2400, 4200, 3).swell(0.44, 0.04).gain(0.25),
      ]),
    level: 0.3,
    gap: 0.3,
    vary: 0.05,
    priority: 3,
  },
  /** A weapon gathers its charge: a hum that climbs. */
  windupCharge: {
    make: (r) =>
      mix(r, 0.4, [
        tone(r, 0.4, 180, 720, 'triangle').swell(0.34, 0.04).gain(0.5),
        tone(r, 0.4, 362, 1450).tremolo(38, 0.5).swell(0.36, 0.03).gain(0.35),
        noise(r, 0.4, 142).bandpass(1800, 5200, 5).swell(0.36, 0.03).gain(0.25),
      ]),
    level: 0.2,
    gap: 0.25,
    vary: 0.05,
    priority: 3,
  },
  /** The Starheart gathers radiant harmonic energy before releasing a defensive pulse. */
  windupStarheart: {
    make: (r) =>
      mix(r, 0.58, [
        tone(r, 0.55, 293.66, 587.33).swell(0.46, 0.06).gain(0.55),
        tone(r, 0.55, 440, 880, 'triangle').swell(0.48, 0.06).gain(0.42),
        noise(r, 0.54, 258).bandpass(1800, 4800, 3.8).swell(0.46, 0.05).gain(0.32),
        [bell(r, n(74), 0.16, 0.85).gain(0.45), 0.18],
      ]),
    level: 0.32,
    gap: 0.25,
    vary: 0.03,
    priority: 2,
  },
  /** The Star Orrery aligns its rings in a celestial harmonic swell before starfall. */
  windupStarRain: {
    make: (r) =>
      mix(r, 0.72, [
        tone(r, 0.68, 330, 990).swell(0.56, 0.08).gain(0.48),
        tone(r, 0.68, 496, 1480, 'triangle').tremolo(16, 0.35).swell(0.54, 0.08).gain(0.34),
        chime(r, [74, 81, 86], 0.14, 0.14, ping).gain(0.5),
        noise(r, 0.65, 259).bandpass(2200, 5400, 4.2).swell(0.55, 0.06).gain(0.28),
      ]),
    level: 0.28,
    gap: 0.3,
    vary: 0.04,
    priority: 2,
  },
  /** A heavy weapon is drawn back: a ratchet that quickens. */
  windupLoad: {
    make: (r) => {
      const out = mix(r, 0.5, [
        noise(r, 0.45, 143).bandpass(260, 420, 2).swell(0.38, 0.05).gain(0.5),
      ]);
      // The clicks come closer together, and higher, as the arm comes back.
      let at = 0;
      for (let i = 0; i < 9; i += 1) {
        const tick = noise(r, 0.03, 144 + i)
          .bandpass(1100 + i * 110, 900 + i * 110, 3)
          .decay(0.0005, 0.006);
        out.add(tick.gain(1.6 + i * 0.15), at);
        at += 0.075 - i * 0.005;
      }
      return out;
    },
    level: 0.3,
    gap: 0.3,
    vary: 0.06,
    priority: 3,
  },

  /** Lightning leaps from one raider to the next. */
  chainArc: {
    make: (r) =>
      mix(r, 0.5, [
        // The crack, and the sizzle of each leap after it.
        noise(r, 0.06, 170).highpass(1800).decay(0.0005, 0.012).gain(1.1),
        scatter(
          r,
          0.4,
          7,
          171,
          (roll, index) =>
            noise(r, 0.05, 172 + index)
              .bandpass(1500 + roll() * 2500, 900 + roll() * 900, 2.5)
              .decay(0.0005, 0.006 + roll() * 0.012)
              .gain(0.5 + roll() * 0.5),
          0.3,
        ),
        tone(r, 0.3, 240, 120, 'saw').tremolo(57, 0.9).decay(0.002, 0.07).gain(0.35),
      ]).lowpass(7500),
    level: 0.55,
    gap: 0.1,
    vary: 0.08,
    priority: 2,
  },
  /** A split beam strikes several raiders at once. */
  chainBeam: {
    make: (r) =>
      mix(r, 0.45, [
        tone(r, 0.4, 1320, 990).tremolo(31, 0.5).swell(0.01, 0.3).gain(0.4),
        tone(r, 0.4, 663, 496, 'triangle').swell(0.01, 0.3).gain(0.4),
        noise(r, 0.4, 175).bandpass(3000, 1800, 3).swell(0.005, 0.32).gain(0.35),
        click(r, 2200, 176).gain(0.5),
      ]),
    level: 0.22,
    gap: 0.1,
    vary: 0.06,
    priority: 2,
  },
  /** The Sunlance in multi-target split mode: searing forked solar beams. */
  chainSunlance: {
    make: (r) =>
      mix(r, 0.44, [
        tone(r, 0.38, 920, 1180, 'saw').bandpass(1700, 2400, 2.4).swell(0.01, 0.24).gain(0.65),
        tone(r, 0.38, 1840, 1480).tremolo(52, 0.45).swell(0.01, 0.26).gain(0.45),
        noise(r, 0.34, 260).bandpass(3400, 5200, 3.0).swell(0.01, 0.24).gain(0.42),
        ping(r, 2760, 0.06).gain(0.45),
      ]).drive(1.35),
    level: 0.34,
    gap: 0.08,
    vary: 0.05,
    priority: 2,
  },
  /** A defense that lay in wait rises out of the ground. */
  woke: {
    make: (r) =>
      mix(r, 0.9, [
        // Stone grinding as it comes up, and a ring as it locks.
        noise(r, 0.6, 177).bandpass(340, 620, 1.4).tremolo(23, 0.6).swell(0.12, 0.15).gain(1.2),
        cracks(r, 0.5, 6, 178).gain(0.4),
        [thump(r, 170, 80, 0.05).gain(0.5), 0.55],
        [bell(r, n(69), 0.14, 1.4).gain(0.35), 0.56],
      ]),
    level: 0.5,
    gap: 0.2,
    vary: 0.05,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Coming and going
  // -------------------------------------------------------------------------

  /** A squad goes into a Garrison Hall, or aboard a siege unit. */
  garrisoned: {
    make: (r) =>
      mix(r, 0.6, [
        // Three steps on boards, then the door.
        noise(r, 0.06, 160).bandpass(700, 420, 2).decay(0.001, 0.012).gain(1.2),
        [noise(r, 0.06, 161).bandpass(820, 480, 2).decay(0.001, 0.012).gain(1), 0.11],
        [noise(r, 0.06, 162).bandpass(640, 400, 2).decay(0.001, 0.012).gain(1.1), 0.22],
        [thump(r, 210, 110, 0.04).gain(0.25), 0.34],
        [noise(r, 0.14, 163).bandpass(1100, 500, 1.6).decay(0.002, 0.035).gain(1.2), 0.34],
      ]),
    level: 0.3,
    gap: 0.3,
    vary: 0.05,
    priority: 3,
  },
  /** The survivors of a raid come home. */
  returned: {
    make: (r) =>
      mix(r, 1.5, [
        whoosh(r, 0.7, 1800, 380, 164).swell(0.15, 0.5).gain(1.3),
        [chime(r, [74, 69, 66], 0.13, 0.28).gain(0.6), 0.35],
      ]),
    level: 0.3,
    gap: 1,
    vary: 0.02,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // The island's own life. `ambience.ts` plays these now and then, far off.
  // -------------------------------------------------------------------------

  /** A small bird: three quick rising notes. */
  birdChirp: {
    make: (r) =>
      mix(r, 0.4, [
        tweet(r, 0.07, 3100, 4300),
        [tweet(r, 0.07, 3200, 4500), 0.11],
        [tweet(r, 0.09, 3300, 4700), 0.22],
      ]).lowpass(6500),
    level: 0.075,
    gap: 0.4,
    vary: 0.12,
    priority: 3,
  },
  /** A bird that trills: many short notes, falling a little. */
  birdTrill: {
    make: (r) => {
      const out = mix(r, 0.55, []);
      for (let i = 0; i < 9; i += 1) {
        out.add(tweet(r, 0.035, 5300 - i * 90, 4700 - i * 90).gain(0.6 + 0.04 * i), i * 0.052);
      }
      return out.lowpass(7000);
    },
    level: 0.06,
    gap: 0.4,
    vary: 0.1,
    priority: 3,
  },
  /** A bird with a song: a few long notes, then a flourish. */
  birdSong: {
    make: (r) => {
      const out = mix(r, 1.1, [
        tweet(r, 0.14, 2500, 3300),
        [tweet(r, 0.09, 3600, 3500), 0.19],
        [tweet(r, 0.17, 3250, 2350), 0.32],
      ]);
      for (let i = 0; i < 5; i += 1) {
        out.add(tweet(r, 0.045, 3900 + i * 60, 3300 + i * 60).gain(0.7), 0.58 + i * 0.07);
      }
      return out.lowpass(6000);
    },
    level: 0.07,
    gap: 0.6,
    vary: 0.1,
    priority: 3,
  },
  /** Delicate alpine crystalline ice chime for Frostspire ambience. */
  iceChime: {
    make: (r) =>
      mix(r, 1.35, [
        bell(r, n(86), 0.24, 0.7).gain(0.7),
        [bell(r, n(93), 0.28, 0.75).gain(0.6), 0.14],
        [ping(r, n(98), 0.22).gain(0.45), 0.3],
      ]),
    level: 0.08,
    gap: 0.8,
    vary: 0.12,
    priority: 3,
  },
  /** Warm dry desert sand/dust shimmer sweep for Suncrest ambience. */
  sandShimmer: {
    make: (r) =>
      mix(r, 0.9, [
        noise(r, 0.85, 261).bandpass(2600, 4100, 3.5).swell(0.32, 0.42).gain(1.0),
        noise(r, 0.7, 262).bandpass(1300, 1900, 2.2).swell(0.24, 0.38).gain(0.5),
      ]),
    level: 0.07,
    gap: 1.0,
    vary: 0.1,
    priority: 3,
  },
  /** Soft volcanic ember pop and crackle for Stormpeak ambience. */
  emberCrackle: {
    make: (r) =>
      scatter(
        r,
        0.55,
        7,
        263,
        (roll, i) =>
          noise(r, 0.035, 264 + i)
            .bandpass(1800 + roll() * 3200, 900 + roll() * 1100, 2.4)
            .decay(0.0005, 0.005 + roll() * 0.008)
            .gain(0.55 + roll() * 0.45),
        0.42,
      ),
    level: 0.09,
    gap: 0.5,
    vary: 0.14,
    priority: 3,
  },
  /** Distant rolling storm thunder for Stormpeak weather & lightning hooks. */
  distantThunder: {
    make: (r) =>
      mix(r, 3.2, [
        noise(r, 3.1, 272).bandpass(130, 68, 0.85).tremolo(4.2, 0.55).swell(0.18, 2.1).gain(1.4),
        noise(r, 2.4, 273).lowpass(360, 110).tremolo(6.8, 0.5).swell(0.08, 1.8).gain(1.1),
        thump(r, 78, 32, 0.38).gain(0.6),
      ]).drive(1.4),
    level: 0.28,
    gap: 2.0,
    vary: 0.08,
    long: true,
    priority: 3,
  },
  /** A cheerful rising chime when the player finishes a tutorial step. */
  tutorialDone: {
    make: (r) =>
      mix(r, 0.55, [
        bell(r, n(64), 0.16),
        [bell(r, n(68), 0.18), 0.085],
        [bell(r, n(71), 0.24), 0.17],
      ]),
    level: 0.22,
    gap: 0.35,
    vary: 0.02,
    priority: 2,
  },
  /** A glowing Sky-Drop relic crashes onto the island with a crystal chime. */
  skyDropLand: {
    make: (r) =>
      mix(r, 0.72, [
        whoosh(r, 0.26, 2200, 520, 91).swell(0.02, 0.2),
        [thump(r, 140, 58, 0.08).gain(0.55), 0.18],
        [bell(r, n(72), 0.24).gain(0.7), 0.19],
        [bell(r, n(79), 0.3).gain(0.55), 0.26],
      ]),
    level: 0.34,
    gap: 0.35,
    vary: 0.04,
    priority: 2,
  },
  /** Shattering and claiming a Sky-Drop relic: sparkling rising burst. */
  skyDropClaim: {
    make: (r) =>
      mix(r, 0.62, [
        ping(r, 1760, 0.09).gain(0.5),
        [bell(r, n(67), 0.18).gain(0.75), 0.03],
        [bell(r, n(71), 0.2).gain(0.8), 0.09],
        [bell(r, n(74), 0.28).gain(0.85), 0.16],
      ]),
    level: 0.36,
    gap: 0.2,
    vary: 0.05,
    priority: 2,
  },
  /** A triumphant war-horn & bell flourish when a tactical War Order is completed. */
  warOrderDone: {
    make: (r) =>
      mix(r, 0.85, [
        bell(r, n(62), 0.22).gain(0.75),
        [bell(r, n(69), 0.28).gain(0.85), 0.12],
        [bell(r, n(74), 0.42).gain(0.95), 0.25],
        [thump(r, 110, 55, 0.14).gain(0.45), 0.24],
      ]),
    level: 0.38,
    gap: 0.4,
    vary: 0.02,
    priority: 2,
  },

  // -------------------------------------------------------------------------
  // Shattersky 2.0: Combos, Parries, Rally, Boss Titans, Rim Crumbles & Relics
  // -------------------------------------------------------------------------

  /** Elemental combo detonation: visceral sub-bass punch + harmonic fifth burst & crystal bloom. */
  comboBlast: {
    make: (r, v = 0) =>
      mix(r, 1.35, [
        subPunch(r, 66 - v * 3, 34, 0.32).gain(1.0),
        blast(r, 0.78, 310 + v * 17).gain(0.82),
        [bell(r, n(62), 0.28, 1.15).gain(0.55), 0.02],
        [bell(r, n(69), 0.32, 1.25).gain(0.5), 0.055],
        [crystalShatter(r, 0.58, 9, 311 + v * 19).gain(0.46), 0.03],
      ]).drive(1.55),
    level: 0.9,
    gap: 0.2,
    vary: 0.04,
    priority: 1,
    variants: 2,
  },
  /** Timed Perfect-Ward parry: crystalline brass deflect ring + triumphant harmonic rebound. */
  perfectWard: {
    make: (r) =>
      mix(r, 1.05, [
        subPunch(r, 94, 48, 0.15).gain(0.72),
        horn(r, n(62), 0.34, 6.0).gain(0.46),
        bell(r, n(74), 0.24, 1.6).gain(0.85),
        [bell(r, n(81), 0.28, 1.7).gain(0.78), 0.045],
        [bell(r, n(86), 0.38, 1.5).gain(0.72), 0.1],
        [crystalShatter(r, 0.34, 7, 312).gain(0.52), 0.015],
      ]).drive(1.25),
    level: 0.78,
    gap: 0.18,
    vary: 0.03,
    priority: 1,
  },
  /** Ascending sky-flare brass horn summoning raiders to a mid-raid Rally point. */
  rallyHorn: {
    make: (r) =>
      mix(r, 1.25, [
        whoosh(r, 0.44, 460, 2700, 313, 2.0).swell(0.06, 0.28).gain(0.82),
        call(
          r,
          [
            [62, 0.06, 0.22],
            [69, 0.22, 0.26],
            [74, 0.42, 0.58],
          ],
          5.8,
        ).gain(0.68),
        [timpani(r, 62, 0.18, 314).gain(0.58), 0.06],
        [ping(r, n(86), 0.24).gain(0.48), 0.42],
      ]),
    level: 0.64,
    gap: 0.4,
    vary: 0.02,
    priority: 2,
  },
  /** Deep Boss Titan phase-shift roar layered over ominous low brass & bedrock timpani. */
  bossShift: {
    make: (r) =>
      mix(r, 1.95, [
        subPunch(r, 56, 28, 0.46).gain(0.95),
        timpani(r, 48, 0.34, 315).gain(0.85),
        noise(r, 1.6, 316).bandpass(260, 88, 1.2).tremolo(13, 0.55).swell(0.08, 1.05).gain(1.05),
        call(
          r,
          [
            [38, 0.04, 1.15],
            [45, 0.12, 1.1],
            [50, 0.22, 1.05],
          ],
          4.4,
        ).gain(0.56),
        [masonryCrumble(r, 0.95, 10, 317).gain(0.48), 0.16],
      ]).drive(1.45),
    level: 0.92,
    gap: 0.45,
    vary: 0.02,
    priority: 1,
  },
  /** Destructible island cliff rim fracture: bedrock snap + cascading rockfall crumble. */
  rimCrumble: {
    make: (r, v = 0) =>
      mix(r, 1.55, [
        subPunch(r, 64 - v * 4, 32, 0.26).gain(0.88),
        thump(r, 118, 38, 0.2).gain(0.75),
        noise(r, 0.12, 318 + v * 7)
          .highpass(1050)
          .decay(0.001, 0.024)
          .gain(0.85),
        [masonryCrumble(r, 1.35, 16, 319 + v * 13).gain(0.92), 0.04],
        [cracks(r, 1.15, 12, 320 + v * 17).gain(0.78), 0.08],
      ]).drive(1.35),
    level: 0.74,
    gap: 0.22,
    vary: 0.06,
    priority: 2,
    variants: 2,
  },
  /** Celestial Starheart World Event arrival chime: luminous sky sweep + harmonic chord bells. */
  worldEvent: {
    make: (r) =>
      mix(r, 1.65, [
        whoosh(r, 0.46, 3200, 620, 321, 1.8).swell(0.05, 0.3).gain(0.72),
        [subPunch(r, 76, 46, 0.24).gain(0.65), 0.12],
        [chime(r, [62, 69, 74, 78, 86], 0.075, 0.42, bell).gain(0.78), 0.12],
        [choir(r, [62, 69, 74], 1.1).gain(0.38), 0.18],
      ]),
    level: 0.66,
    gap: 0.45,
    vary: 0.02,
    priority: 1,
  },
  /** Gilded astrolabe relic draft chime: brass gear click + luminous harmonic flourish. */
  relicDraft: {
    make: (r) =>
      mix(r, 0.92, [
        click(r, 3200, 324).gain(0.55),
        [chime(r, [69, 74, 78, 81, 86], 0.055, 0.3, bell).gain(0.85), 0.02],
        [ping(r, n(93), 0.22).gain(0.45), 0.26],
      ]),
    level: 0.34,
    gap: 0.2,
    vary: 0.02,
    priority: 2,
  },
  /** Directional stereo off-screen raid/world-event alert ping: crisp two-note brass-bell pulse. */
  offscreenAlert: {
    make: (r) =>
      mix(r, 0.46, [
        bell(r, n(76), 0.13, 1.45).gain(0.8),
        horn(r, n(64), 0.24, 4.6).gain(0.34),
        [bell(r, n(81), 0.18, 1.55).gain(0.9), 0.11],
      ]),
    level: 0.44,
    gap: 0.45,
    vary: 0.02,
    priority: 2,
  },
  /** Astrolabe Vault chest unseal: brass lock clack + rising gilded bell arpeggio. */
  chestOpen: {
    make: (r) =>
      mix(r, 1.15, [
        click(r, 2400, 331).gain(0.62),
        [thump(r, 110, 58, 0.08).gain(0.58), 0.02],
        [whoosh(r, 0.36, 900, 3200, 332, 1.6).swell(0.04, 0.24).gain(0.42), 0.06],
        [chime(r, [62, 69, 74, 78, 86], 0.062, 0.34, bell).gain(0.86), 0.1],
      ]),
    level: 0.56,
    gap: 0.25,
    vary: 0.02,
    deferred: true,
    priority: 1,
  },
  /** Legendary Sky-Relic drop fanfare: deep sub bloom + shimmering major-9th choir & bells. */
  legendaryDrop: {
    make: (r) =>
      mix(r, 1.9, [
        subPunch(r, 84, 42, 0.26).gain(0.74),
        [whoosh(r, 0.48, 700, 4200, 335, 1.5).swell(0.05, 0.32).gain(0.45), 0.04],
        [chime(r, [62, 69, 74, 78, 81, 86, 90], 0.068, 0.48, bell).gain(0.88), 0.08],
        [choir(r, [62, 69, 74, 78], 1.35).gain(0.44), 0.14],
        [ping(r, n(98), 0.36).gain(0.42), 0.52],
      ]),
    level: 0.68,
    gap: 0.4,
    vary: 0.01,
    deferred: true,
    priority: 1,
  },
  /** War-Forge rank upgrade: bright blacksmith anvil strike + rising harmonic fifth ring. */
  forgeUpgrade: {
    make: (r) =>
      mix(r, 0.85, [
        click(r, 4200, 338).gain(0.7),
        bell(r, n(74), 0.22, 1.65).gain(0.82),
        [bell(r, n(81), 0.3, 1.75).gain(0.88), 0.09],
        [ping(r, n(86), 0.28).gain(0.54), 0.18],
      ]),
    level: 0.48,
    gap: 0.16,
    vary: 0.03,
    deferred: true,
    priority: 2,
  },
  /** Story cutscene parchment & brass page-turn cadence tick. */
  dialogueTick: {
    make: (r) =>
      mix(r, 0.14, [
        click(r, 1850, 341).gain(0.55),
        [bell(r, n(76), 0.11, 1.35).gain(0.72), 0.008],
      ]),
    level: 0.22,
    gap: 0.06,
    vary: 0.05,
    deferred: true,
    priority: 3,
  },
} as const satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUND_LIST;

export const SOUNDS: Readonly<Record<SoundName, SoundDef>> = SOUND_LIST;

export const SOUND_NAMES = Object.keys(SOUND_LIST) as SoundName[];

/** How many micro-variants a sound builds (1 for standard sounds, 2-3 for rapid hits/shots). */
export function variantCount(name: SoundName): number {
  return Math.max(1, SOUNDS[name].variants ?? 1);
}

/** Voice-stealing priority for a sound: 1 = climax, 2 = important, 3 = frequent/foley. */
export function priorityOf(name: SoundName): SoundPriority {
  const def = SOUNDS[name];
  if (def.priority !== undefined) return def.priority;
  return def.level >= 0.7 ? 2 : 3;
}

/**
 * Builds one sound, with its loudest moment just under full. `rate` is how
 * many samples a second the result has: see `rateFor`.
 */
export function buildSound(name: SoundName, rate: number, variant = 0): Float32Array {
  return SOUNDS[name].make(rate, variant).tail(0.005).normalise(0.92).data;
}

/** The sample rate to build a sound at, for a browser that plays at `rate`. */
export function rateFor(name: SoundName, rate: number): number {
  return SOUNDS[name].long === true ? Math.round(rate / 2) : rate;
}

/**
 * The order to build the sounds in ahead of time: the short ones a player
 * hears in the first seconds come first, the long or deferred rare ones last.
 */
export function warmOrder(): SoundName[] {
  const late = SOUND_NAMES.filter(
    (name) => SOUNDS[name].long === true || SOUNDS[name].deferred === true,
  );
  const early = SOUND_NAMES.filter(
    (name) => SOUNDS[name].long !== true && SOUNDS[name].deferred !== true,
  );
  return [...early, ...late];
}
