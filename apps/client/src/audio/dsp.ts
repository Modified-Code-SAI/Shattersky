/**
 * Sample maths for the sound recipes: tones, noise, filters and envelopes.
 *
 * Every sound in the game is made here from nothing, as a list of numbers,
 * the first time it is needed. Nothing in this file touches the browser, so
 * the tests can build every sound and measure it.
 *
 * A `Clip` is one channel of sound. Its methods change it in place and hand
 * it back, so a recipe reads as one line: a tone, shaped, filtered.
 */

export const TAU = Math.PI * 2;

/** A small seeded generator, so that a sound comes out the same every time it is built. */
export function dice(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Wave = 'sine' | 'saw' | 'square' | 'triangle';

/** The frequency of a note. 69 is the A above middle C, 440 Hz. One step is a semitone. */
export function noteHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

type FilterKind = 'low' | 'band' | 'high';

export class Clip {
  readonly rate: number;
  readonly data: Float32Array;

  constructor(rate: number, seconds: number) {
    this.rate = rate;
    this.data = new Float32Array(Math.max(1, Math.round(rate * seconds)));
  }

  get seconds(): number {
    return this.data.length / this.rate;
  }

  gain(amount: number): this {
    const data = this.data;
    for (let i = 0; i < data.length; i += 1) data[i]! *= amount;
    return this;
  }

  /**
   * A struck sound: up to full in `attack` seconds, then dying away. After
   * `tau` seconds it is at about a third, after three times that it is gone.
   */
  decay(attack: number, tau: number): this {
    const data = this.data;
    const rise = Math.max(1, attack * this.rate);
    const keep = Math.exp(-1 / Math.max(1, tau * this.rate));
    let level = 1;
    for (let i = 0; i < data.length; i += 1) {
      if (i < rise) {
        data[i]! *= i / rise;
      } else {
        data[i]! *= level;
        level *= keep;
      }
    }
    return this.tail(0.004);
  }

  /** A held sound: a smooth rise over `attack` seconds and a smooth fall over the last `release`. */
  swell(attack: number, release: number): this {
    const data = this.data;
    const rise = Math.max(1, attack * this.rate);
    const fall = Math.max(1, release * this.rate);
    const length = data.length;
    for (let i = 0; i < length; i += 1) {
      let level = 1;
      if (i < rise) level = 0.5 - 0.5 * Math.cos((Math.PI * i) / rise);
      const left = length - 1 - i;
      if (left < fall) level *= 0.5 - 0.5 * Math.cos((Math.PI * left) / fall);
      data[i]! *= level;
    }
    return this;
  }

  /** Fades the very end to nothing, so that a clip never stops with a click. */
  tail(seconds: number): this {
    const data = this.data;
    const span = Math.min(data.length, Math.max(1, Math.round(seconds * this.rate)));
    for (let i = 0; i < span; i += 1) data[data.length - 1 - i]! *= i / span;
    return this;
  }

  /** A wobble in loudness, `hz` times a second. `depth` 1 goes all the way to silence. */
  tremolo(hz: number, depth: number): this {
    const data = this.data;
    const step = (TAU * hz) / this.rate;
    for (let i = 0; i < data.length; i += 1) {
      data[i]! *= 1 - depth * (0.5 + 0.5 * Math.sin(i * step));
    }
    return this;
  }

  /** Keeps what is below `from` Hz. Give `to` and the edge glides there over the clip. */
  lowpass(from: number, to = from, q = 0.707): this {
    return this.#filter('low', from, to, q);
  }

  /** Keeps what is above `from` Hz. */
  highpass(from: number, to = from, q = 0.707): this {
    return this.#filter('high', from, to, q);
  }

  /** Keeps a band around `from` Hz. A higher `q` is a narrower, more ringing band. */
  bandpass(from: number, to = from, q = 1): this {
    return this.#filter('band', from, to, q);
  }

  /** Rounds off the loud parts, which thickens a sound. `drive` 1 changes little. */
  drive(amount: number): this {
    const data = this.data;
    const scale = 1 / Math.tanh(amount);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.tanh(data[i]! * amount) * scale;
    return this;
  }

  /** Plays it backwards. */
  reverse(): this {
    this.data.reverse();
    return this;
  }

  /** Scales the clip so that its loudest sample is `peak`. A silent clip stays silent. */
  normalise(peak: number): this {
    const loudest = peakOf(this.data);
    return loudest > 0 ? this.gain(peak / loudest) : this;
  }

  /** Adds another clip into this one, starting `at` seconds in. What runs past the end is cut. */
  add(other: Clip, at = 0, amount = 1): this {
    const data = this.data;
    const start = Math.round(at * this.rate);
    const count = Math.min(other.data.length, data.length - start);
    for (let i = Math.max(0, -start); i < count; i += 1) {
      data[start + i]! += other.data[i]! * amount;
    }
    return this;
  }

  // A state-variable filter whose edge may glide. It stays steady however fast it moves.
  #filter(kind: FilterKind, from: number, to: number, q: number): this {
    const data = this.data;
    const top = this.rate * 0.45;
    const glide = from === to ? 1 : (to / from) ** (1 / data.length);
    const k = 1 / q;
    let cutoff = from;
    let g = Math.tan((Math.PI * Math.min(top, cutoff)) / this.rate);
    let s1 = 0;
    let s2 = 0;
    let a1 = 1 / (1 + g * (g + k));
    let a2 = g * a1;
    let a3 = g * a2;
    for (let i = 0; i < data.length; i += 1) {
      if (glide !== 1 && (i & 15) === 0) {
        g = Math.tan((Math.PI * Math.min(top, Math.max(10, cutoff))) / this.rate);
        a1 = 1 / (1 + g * (g + k));
        a2 = g * a1;
        a3 = g * a2;
      }
      cutoff *= glide;
      const input = data[i]!;
      const v3 = input - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      data[i] = kind === 'low' ? v2 : kind === 'band' ? v1 * k : input - k * v1 - v2;
    }
    return this;
  }
}

export function peakOf(data: Float32Array): number {
  let peak = 0;
  for (const sample of data) {
    const size = Math.abs(sample);
    if (size > peak) peak = size;
  }
  return peak;
}

/** How loud a clip is on average, as the root of its mean square. */
export function loudnessOf(data: Float32Array): number {
  let sum = 0;
  for (const sample of data) sum += sample * sample;
  return Math.sqrt(sum / data.length);
}

function waveAt(wave: Wave, phase: number): number {
  const turn = phase - Math.floor(phase);
  switch (wave) {
    case 'sine':
      return Math.sin(TAU * turn);
    case 'saw':
      return 2 * turn - 1;
    case 'square':
      return turn < 0.5 ? 1 : -1;
    case 'triangle':
      return 1 - 4 * Math.abs(turn - 0.5);
  }
}

/**
 * A tone that glides from `from` Hz to `to` Hz over its length. The glide is
 * even to the ear: an octave takes as long at the top as at the bottom.
 */
export function tone(
  rate: number,
  seconds: number,
  from: number,
  to = from,
  wave: Wave = 'sine',
): Clip {
  const clip = new Clip(rate, seconds);
  const data = clip.data;
  const glide = (to / from) ** (1 / data.length);
  let hz = from;
  let phase = 0;
  for (let i = 0; i < data.length; i += 1) {
    data[i] = waveAt(wave, phase);
    phase += hz / rate;
    hz *= glide;
  }
  return clip;
}

/** A tone with a wobble in its pitch: `depth` is the wobble as a share of the pitch. */
export function wobble(
  rate: number,
  seconds: number,
  hz: number,
  speed: number,
  depth: number,
  wave: Wave = 'sine',
): Clip {
  const clip = new Clip(rate, seconds);
  const data = clip.data;
  let phase = 0;
  for (let i = 0; i < data.length; i += 1) {
    data[i] = waveAt(wave, phase);
    phase += (hz * (1 + depth * Math.sin((TAU * speed * i) / rate))) / rate;
  }
  return clip;
}

/** Hiss: every pitch at once. */
export function noise(rate: number, seconds: number, seed: number): Clip {
  const clip = new Clip(rate, seconds);
  const roll = dice(seed);
  const data = clip.data;
  for (let i = 0; i < data.length; i += 1) data[i] = roll() * 2 - 1;
  return clip;
}

/** Several clips laid over one another. Each may start late: `[clip, seconds]`. */
export function mix(
  rate: number,
  seconds: number,
  layers: readonly (Clip | readonly [Clip, number])[],
): Clip {
  const out = new Clip(rate, seconds);
  for (const layer of layers) {
    if (layer instanceof Clip) out.add(layer);
    else out.add(layer[0], layer[1]);
  }
  return out;
}

/**
 * A struck bell or chime: a note with overtones that do not line up, each
 * dying away at its own pace. `tau` is how long the lowest one rings.
 */
export function bell(rate: number, hz: number, tau: number, bright = 1): Clip {
  const seconds = Math.min(4, tau * 5 + 0.05);
  const out = new Clip(rate, seconds);
  const partials: readonly (readonly [number, number, number])[] = [
    [1, 1, 1],
    [2.0, 0.45 * bright, 0.6],
    [2.76, 0.3 * bright, 0.42],
    [5.4, 0.16 * bright, 0.22],
    [8.93, 0.07 * bright, 0.12],
  ];
  for (const [ratio, level, life] of partials) {
    if (hz * ratio > rate * 0.45) continue;
    // A high overtone is gone long before the note is: it is only built for as long as it lasts.
    const lasts = Math.min(seconds, tau * life * 6 + 0.02);
    out.add(tone(rate, lasts, hz * ratio).decay(0.002, tau * life), 0, level);
  }
  return out;
}

/** A soft, clean chime: almost a pure note. */
export function ping(rate: number, hz: number, tau: number): Clip {
  const seconds = Math.min(3, tau * 5 + 0.03);
  return tone(rate, seconds, hz)
    .add(tone(rate, seconds, hz * 2), 0, 0.22)
    .add(tone(rate, seconds, hz * 3), 0, 0.08)
    .decay(0.003, tau);
}

/**
 * A plucked string, by the Karplus-Strong method: a burst of noise goes round
 * a short loop and is smoothed a little each time. `damp` from 0 to 1: higher
 * is a duller string that dies sooner.
 */
export function pluck(rate: number, hz: number, seconds: number, damp: number, seed: number): Clip {
  const clip = new Clip(rate, seconds);
  const data = clip.data;
  const period = Math.max(2, Math.round(rate / hz));
  const roll = dice(seed);
  const loop = new Float32Array(period);
  // The pluck itself: noise, smoothed once so that it is not harsh.
  let last = 0;
  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    const raw = roll() * 2 - 1;
    loop[i] = (raw + last) / 2;
    sum += loop[i]!;
    last = raw;
  }
  // The noise must hang evenly about zero, or the string would sit off-centre all the way down.
  for (let i = 0; i < period; i += 1) loop[i]! -= sum / period;
  const keep = 0.999 - damp * 0.02;
  const blend = 0.5 - damp * 0.2;
  let at = 0;
  let previous = 0;
  for (let i = 0; i < data.length; i += 1) {
    const sample = loop[at]!;
    data[i] = sample;
    loop[at] = (sample * (1 - blend) + previous * blend) * keep;
    previous = sample;
    at = at + 1 === period ? 0 : at + 1;
  }
  return clip.tail(0.02);
}

/**
 * A brass call: a bright wave whose edge opens as the note swells, with a
 * slow wobble once it is held. `bright` is how far it opens, in multiples of
 * the note.
 */
export function horn(rate: number, hz: number, seconds: number, bright = 5): Clip {
  const body = wobble(rate, seconds, hz, 5.2, 0.004, 'saw');
  const fifth = wobble(rate, seconds, hz * 1.003, 4.7, 0.004, 'saw');
  body.add(fifth, 0, 0.6);
  // The edge opens quickly and settles a little lower, as a blown note does.
  const data = body.data;
  const k = 1 / 0.9;
  let s1 = 0;
  let s2 = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  for (let i = 0; i < data.length; i += 1) {
    if ((i & 15) === 0) {
      const t = i / rate;
      const open = Math.min(1, t / 0.07) * (0.72 + 0.28 * Math.exp(-t / 0.35));
      const cutoff = Math.min(rate * 0.45, hz * (1.2 + bright * open));
      const g = Math.tan((Math.PI * cutoff) / rate);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v3 = data[i]! - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    data[i] = v2;
  }
  return body.swell(0.05, Math.min(0.25, seconds * 0.4));
}

/** A big drum: a low note that drops as it rings, and the slap of the skin. */
export function drum(rate: number, hz: number, tau: number, seed: number): Clip {
  const seconds = tau * 5 + 0.05;
  return mix(rate, seconds, [
    tone(rate, seconds, hz * 1.9, hz * 0.75).decay(0.002, tau),
    // The skin: an overtone that does not line up with the note, and dies sooner.
    tone(rate, seconds, hz * 3.1, hz * 1.9, 'triangle')
      .decay(0.002, tau * 0.45)
      .gain(0.5),
    noise(rate, seconds, seed)
      .lowpass(hz * 14, hz * 4)
      .decay(0.001, tau * 0.35)
      .gain(2),
    noise(rate, 0.04, seed + 1)
      .bandpass(1300, 1300, 1.2)
      .decay(0.0005, 0.008)
      .gain(1.2),
  ]).drive(1.8);
}

/**
 * A single choir voice on an open "aah": detuned sawtooth waves shaped through
 * vowel formants.
 */
export function choirVoice(
  rate: number,
  hz: number,
  seconds: number,
  vibratoOffset = 0,
  thirdFormant = false,
): Clip {
  const out = new Clip(rate, seconds);
  out.add(
    wobble(rate, seconds, hz, 4.6 + vibratoOffset, 0.006, 'saw')
      .add(wobble(rate, seconds, hz * 1.006, 5.1, 0.005, 'saw'))
      .bandpass(760, 760, 4),
  );
  out.add(wobble(rate, seconds, hz * 0.997, 4.3, 0.006, 'saw').bandpass(1150, 1150, 5), 0, 0.5);
  if (thirdFormant) {
    out.add(wobble(rate, seconds, hz * 1.002, 5.6, 0.005, 'saw').bandpass(2700, 2700, 6), 0, 0.15);
  }
  return out;
}

/**
 * Many small sounds scattered over a stretch of time: sparks, coins, falling
 * stones. `make` builds each one, and is told a dice to shape it with.
 */
export function scatter(
  rate: number,
  seconds: number,
  count: number,
  seed: number,
  make: (roll: () => number, index: number) => Clip,
  spread = seconds,
): Clip {
  const out = new Clip(rate, seconds);
  const roll = dice(seed);
  for (let i = 0; i < count; i += 1) {
    const at = (i === 0 ? 0 : roll()) * spread;
    out.add(make(roll, i), at);
  }
  return out;
}
