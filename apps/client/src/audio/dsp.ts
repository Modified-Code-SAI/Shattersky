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
    const scale = 1 / fastTanh(amount);
    for (let i = 0; i < data.length; i += 1) data[i] = fastTanh(data[i]! * amount) * scale;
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

/** Fast, C1-smooth odd-symmetric Padé [3/2] soft-clipper matching tanh saturation. */
function fastTanh(x: number): number {
  if (x <= -3) return -1;
  if (x >= 3) return 1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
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
  const len = data.length;
  const invRate = 1 / rate;
  if (wave === 'sine' && from === to) {
    const step = TAU * from * invRate;
    const cs = Math.cos(step);
    const sn = Math.sin(step);
    let s = 0;
    let c = 1;
    for (let i = 0; i < len; i += 1) {
      if ((i & 4095) === 0 && i > 0) {
        const angle = i * step;
        s = Math.sin(angle);
        c = Math.cos(angle);
      }
      data[i] = s;
      const nextS = s * cs + c * sn;
      c = c * cs - s * sn;
      s = nextS;
    }
    return clip;
  }
  const glide = from === to ? 1 : (to / from) ** (1 / len);
  let dp = from * invRate;
  let phase = 0;
  if (wave === 'sine') {
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.sin(TAU * phase);
      phase += dp;
      if (phase >= 1) phase -= Math.floor(phase);
      dp *= glide;
    }
  } else if (wave === 'saw') {
    for (let i = 0; i < len; i += 1) {
      data[i] = 2 * phase - 1;
      phase += dp;
      if (phase >= 1) phase -= Math.floor(phase);
      dp *= glide;
    }
  } else if (wave === 'square') {
    for (let i = 0; i < len; i += 1) {
      data[i] = phase < 0.5 ? 1 : -1;
      phase += dp;
      if (phase >= 1) phase -= Math.floor(phase);
      dp *= glide;
    }
  } else {
    for (let i = 0; i < len; i += 1) {
      data[i] = 1 - 4 * Math.abs(phase - 0.5);
      phase += dp;
      if (phase >= 1) phase -= Math.floor(phase);
      dp *= glide;
    }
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

/** Adds one exponentially decaying sine partial in-place using a 2D rotation oscillator. */
function addSinePartial(
  data: Float32Array,
  rate: number,
  freq: number,
  level: number,
  tau: number,
  riseSec: number,
  lastsSec: number,
): void {
  const len = Math.min(data.length, Math.max(1, Math.round(rate * lastsSec)));
  const rise = Math.max(1, riseSec * rate);
  const invRise = 1 / rise;
  const tailSpan = Math.min(len, Math.max(1, Math.round(0.004 * rate)));
  const tailStart = len - tailSpan;
  const step = (TAU * freq) / rate;
  const cs = Math.cos(step);
  const sn = Math.sin(step);
  const keep = Math.exp(-1 / Math.max(1, tau * rate));
  let s = 0;
  let c = 1;
  let env = 1;
  for (let i = 0; i < len; i += 1) {
    if ((i & 4095) === 0 && i > 0) {
      const angle = i * step;
      s = Math.sin(angle);
      c = Math.cos(angle);
    }
    let amp: number;
    if (i < rise) {
      amp = i * invRise;
    } else {
      amp = env;
      env *= keep;
    }
    if (i >= tailStart) {
      amp *= (len - 1 - i) / tailSpan;
    }
    data[i]! += s * amp * level;
    const nextS = s * cs + c * sn;
    c = c * cs - s * sn;
    s = nextS;
  }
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
    const freq = hz * ratio;
    if (freq > rate * 0.45) continue;
    // A high overtone is gone long before the note is: it is only built for as long as it lasts.
    const lasts = Math.min(seconds, tau * life * 6 + 0.02);
    addSinePartial(out.data, rate, freq, level, tau * life, 0.002, lasts);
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
 * A brass call: an octave-doubled French horn section whose bright wave opens
 * with warm bloom as the note swells, with a slow wobble once it is held.
 * `bright` is how far it opens, in multiples of the note.
 */
export function horn(rate: number, hz: number, seconds: number, bright = 5): Clip {
  const body = new Clip(rate, seconds);
  const data = body.data;
  const len = data.length;
  const invRate = 1 / rate;
  const hasLow = hz > 110;
  const hasHigh = hz * 2 < rate * 0.4;
  const driveAmt = 1.22;
  const driveScale = 1 / fastTanh(driveAmt);
  const k = 1 / 0.95;
  // Sub-audible 24 Hz 1-pole DC blocker after saturation eliminates any asymmetric rectification bias.
  const dcR = Math.exp(-TAU * 24 * invRate);
  const rise = Math.max(1, 0.065 * rate);
  const fall = Math.max(1, Math.min(0.28, seconds * 0.4) * rate);
  const piOverRise = Math.PI / rise;
  const piOverFall = Math.PI / fall;
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let pLow = 0;
  let pHigh = 0;
  let dp1 = 0;
  let dp2 = 0;
  let dp3 = 0;
  let dpLow = 0;
  let dpHigh = 0;
  let s1 = 0;
  let s2 = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  let dcX = 0;
  let dcY = 0;
  // Single-pass fused oscillators (3 detuned saws + optional octave triangles),
  // SVF attack bloom, soft saturation, 24 Hz DC block, and cosine swell.
  for (let i = 0; i < len; i += 1) {
    if ((i & 15) === 0) {
      const t = i * invRate;
      const tauT = TAU * t;
      dp1 = hz * (1 + 0.004 * Math.sin(tauT * 5.1)) * invRate;
      dp2 = hz * 1.0032 * (1 + 0.0038 * Math.sin(tauT * 4.7)) * invRate;
      dp3 = hz * 0.9972 * (1 + 0.0036 * Math.sin(tauT * 5.5)) * invRate;
      if (hasLow) dpLow = hz * 0.5 * (1 + 0.003 * Math.sin(tauT * 4.4)) * invRate;
      if (hasHigh) dpHigh = hz * 2.0015 * (1 + 0.004 * Math.sin(tauT * 5.4)) * invRate;
      const bloom = 1 - Math.exp(-t / 0.042);
      const flare = 0.74 + 0.32 * Math.exp(-Math.max(0, t - 0.04) / 0.36);
      const cutoff = Math.min(rate * 0.45, hz * (1.15 + bright * bloom * flare));
      const g = Math.tan(Math.PI * cutoff * invRate);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    let sample = 2 * p1 - 1 + 0.62 * (2 * p2 - 1) + 0.44 * (2 * p3 - 1);
    p1 += dp1;
    if (p1 >= 1) p1 -= 1;
    p2 += dp2;
    if (p2 >= 1) p2 -= 1;
    p3 += dp3;
    if (p3 >= 1) p3 -= 1;
    if (hasLow) {
      sample += 0.28 * (1 - 4 * Math.abs(pLow - 0.5));
      pLow += dpLow;
      if (pLow >= 1) pLow -= 1;
    }
    if (hasHigh) {
      sample += 0.2 * (1 - 4 * Math.abs(pHigh - 0.5));
      pHigh += dpHigh;
      if (pHigh >= 1) pHigh -= 1;
    }
    const v3 = sample - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    const sat = fastTanh(v2 * driveAmt) * driveScale;
    const hp = sat - dcX + dcR * dcY;
    dcX = sat;
    dcY = hp;
    let env = 1;
    if (i < rise) env = 0.5 - 0.5 * Math.cos(piOverRise * i);
    const left = len - 1 - i;
    if (left < fall) env *= 0.5 - 0.5 * Math.cos(piOverFall * left);
    data[i] = hp * env;
  }
  return body;
}

/**
 * Multi-voice detuned bowed cello section with subtle bandpassed bow-rosin
 * noise and resonant wooden body formants for lush orchestral warmth.
 */
export function bowedString(rate: number, hz: number, seconds: number, seed: number): Clip {
  const out = new Clip(rate, seconds);
  const data = out.data;
  const len = data.length;
  const invRate = 1 / rate;
  const top = rate * 0.45;

  // Gliding lowpass warmth (9.5x -> 4.2x) + fixed cello wood-body resonances (260 Hz & 620 Hz).
  const lpFrom = Math.min(rate * 0.43, hz * 9.5);
  const lpTo = Math.min(rate * 0.43, hz * 4.2);
  const lpGlide = lpFrom === lpTo ? 1 : (lpTo / lpFrom) ** (1 / len);
  const kW = 1 / 0.95;
  let lpCut = lpFrom;
  let a1W = 0;
  let a2W = 0;
  let a3W = 0;
  let s1W = 0;
  let s2W = 0;

  const kL = 1 / 1.9;
  const gL = Math.tan(Math.PI * Math.min(top, 260) * invRate);
  const a1L = 1 / (1 + gL * (gL + kL));
  const a2L = gL * a1L;
  const a3L = gL * a2L;
  let s1L = 0;
  let s2L = 0;

  const kM = 1 / 2.2;
  const gM = Math.tan(Math.PI * Math.min(top, 620) * invRate);
  const a1M = 1 / (1 + gM * (gM + kM));
  const a2M = gM * a1M;
  const a3M = gM * a2M;
  let s1M = 0;
  let s2M = 0;

  // Fused bandpassed rosin bow-air noise.
  const rollAir = dice(seed);
  const airFrom = Math.min(rate * 0.4, hz * 4.2);
  const airTo = Math.min(rate * 0.4, hz * 2.4);
  const airGlide = airFrom === airTo ? 1 : (airTo / airFrom) ** (1 / len);
  const kA = 1 / 2.4;
  let airCut = airFrom;
  let a1A = 0;
  let a2A = 0;
  let a3A = 0;
  let s1A = 0;
  let s2A = 0;
  const airRise = Math.max(1, 0.02 * rate);
  const airFall = Math.max(1, Math.min(0.25, seconds * 0.35) * rate);

  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let pTri = 0;
  let dp1 = 0;
  let dp2 = 0;
  let dp3 = 0;
  let dpTri = 0;

  for (let i = 0; i < len; i += 1) {
    if ((i & 15) === 0) {
      const tauT = TAU * i * invRate;
      dp1 = hz * (1 + 0.0032 * Math.sin(tauT * 5.1)) * invRate;
      dp2 = hz * 1.0052 * (1 + 0.003 * Math.sin(tauT * 4.6)) * invRate;
      dp3 = hz * 0.9954 * (1 + 0.0028 * Math.sin(tauT * 4.2)) * invRate;
      dpTri = hz * (1 + 0.0025 * Math.sin(tauT * 4.8)) * invRate;

      const gW = Math.tan(Math.PI * Math.min(top, Math.max(10, lpCut)) * invRate);
      a1W = 1 / (1 + gW * (gW + kW));
      a2W = gW * a1W;
      a3W = gW * a2W;

      const gA = Math.tan(Math.PI * Math.min(top, Math.max(10, airCut)) * invRate);
      a1A = 1 / (1 + gA * (gA + kA));
      a2A = gA * a1A;
      a3A = gA * a2A;
    }
    lpCut *= lpGlide;
    airCut *= airGlide;

    const core =
      2 * p1 -
      1 +
      0.78 * (2 * p2 - 1) +
      0.74 * (2 * p3 - 1) +
      0.45 * (1 - 4 * Math.abs(pTri - 0.5));
    p1 += dp1;
    if (p1 >= 1) p1 -= 1;
    p2 += dp2;
    if (p2 >= 1) p2 -= 1;
    p3 += dp3;
    if (p3 >= 1) p3 -= 1;
    pTri += dpTri;
    if (pTri >= 1) pTri -= 1;

    const v3W = core - s2W;
    const v1W = a1W * s1W + a2W * v3W;
    const v2W = s2W + a2W * s1W + a3W * v3W;
    s1W = 2 * v1W - s1W;
    s2W = 2 * v2W - s2W;

    const v3L = core - s2L;
    const v1L = a1L * s1L + a2L * v3L;
    const v2L = s2L + a2L * s1L + a3L * v3L;
    s1L = 2 * v1L - s1L;
    s2L = 2 * v2L - s2L;

    const v3M = core - s2M;
    const v1M = a1M * s1M + a2M * v3M;
    const v2M = s2M + a2M * s1M + a3M * v3M;
    s1M = 2 * v1M - s1M;
    s2M = 2 * v2M - s2M;

    const nAir = rollAir() * 2 - 1;
    const v3A = nAir - s2A;
    const v1A = a1A * s1A + a2A * v3A;
    const v2A = s2A + a2A * s1A + a3A * v3A;
    s1A = 2 * v1A - s1A;
    s2A = 2 * v2A - s2A;
    let airEnv = 1;
    if (i < airRise) airEnv = 0.5 - 0.5 * Math.cos((Math.PI * i) / airRise);
    const left = len - 1 - i;
    if (left < airFall) airEnv *= 0.5 - 0.5 * Math.cos((Math.PI * left) / airFall);

    data[i] = v2W + 0.42 * v1L * kL + 0.22 * v1M * kM + 0.14 * v1A * kA * airEnv;
  }

  // Short soft bow-bite onset (<= 90 ms).
  const bowBite = noise(rate, Math.min(seconds, 0.09), seed + 1)
    .bandpass(Math.min(rate * 0.4, Math.max(450, hz * 5.2)), Math.max(300, hz * 2.8), 1.8)
    .decay(0.004, 0.022)
    .gain(0.16);
  return out.add(bowBite).drive(1.18).highpass(24).decay(0.032, 0.56);
}

/**
 * Pitched orchestral timpani / taiko drum: deep sub-bass body punch, resonant
 * kettle harmonics, and crisp felt/wood mallet transient.
 */
export function timpani(rate: number, hz: number, tau: number, seed: number): Clip {
  const seconds = Math.min(3.5, tau * 5 + 0.08);
  const out = new Clip(rate, seconds);
  const data = out.data;
  const len = data.length;
  const invRate = 1 / rate;
  const top = rate * 0.45;

  const g1 = (0.86 / 1.48) ** (1 / len);
  const g2 = (0.96 / 1.03) ** (1 / len);
  const g3 = (1.46 / 1.5) ** (1 / len);
  const g4 = (1.95 / 1.99) ** (1 / len);
  const rise1 = Math.max(1, 0.0025 * rate);
  const rise2 = Math.max(1, 0.004 * rate);
  const rise3 = Math.max(1, 0.002 * rate);
  const riseSkin = Math.max(1, 0.0012 * rate);
  const keep1 = Math.exp(-1 / Math.max(1, tau * 1.25 * rate));
  const keep2 = Math.exp(-1 / Math.max(1, tau * 1.45 * rate));
  const keep3 = Math.exp(-1 / Math.max(1, tau * 0.55 * rate));
  const keep4 = Math.exp(-1 / Math.max(1, tau * 0.34 * rate));
  const keepSkin = Math.exp(-1 / Math.max(1, tau * 0.32 * rate));

  const rollSkin = dice(seed);
  const skinFrom = hz * 10;
  const skinGlide = ((hz * 3.2) / skinFrom) ** (1 / len);
  const kSkin = 1 / 0.707;
  const mallet = noise(rate, Math.min(seconds, 0.055), seed + 1)
    .bandpass(1050, 460, 1.15)
    .decay(0.0005, 0.01)
    .gain(1.15).data;
  const malletLen = mallet.length;

  const tailSpan = Math.min(len, Math.max(1, Math.round(0.004 * rate)));
  const tailStart = len - tailSpan;
  const driveAmt = 1.7;
  const driveScale = 1 / fastTanh(driveAmt);

  let dp1 = hz * 1.48 * invRate;
  let dp2 = hz * 1.03 * invRate;
  let dp3 = hz * 1.5 * invRate;
  let dp4 = hz * 1.99 * invRate;
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let p4 = 0;
  let e1 = 1;
  let e2 = 1;
  let e3 = 1;
  let e4 = 1;
  let eSkin = 1;
  let skinCut = skinFrom;
  let a1S = 0;
  let a2S = 0;
  let a3S = 0;
  let s1S = 0;
  let s2S = 0;

  for (let i = 0; i < len; i += 1) {
    if ((i & 15) === 0) {
      const g = Math.tan(Math.PI * Math.min(top, Math.max(10, skinCut)) * invRate);
      a1S = 1 / (1 + g * (g + kSkin));
      a2S = g * a1S;
      a3S = g * a2S;
    }
    skinCut *= skinGlide;

    const a1 = i < rise1 ? i / rise1 : e1;
    if (i >= rise1) e1 *= keep1;
    const a2 = i < rise2 ? i / rise2 : e2;
    if (i >= rise2) e2 *= keep2;
    const a3 = i < rise3 ? i / rise3 : e3;
    if (i >= rise3) e3 *= keep3;
    const a4 = i < rise3 ? i / rise3 : e4;
    if (i >= rise3) e4 *= keep4;
    const aSkin = i < riseSkin ? i / riseSkin : eSkin;
    if (i >= riseSkin) eSkin *= keepSkin;

    const inp = rollSkin() * 2 - 1;
    const v3 = inp - s2S;
    const v1 = a1S * s1S + a2S * v3;
    const v2 = s2S + a2S * s1S + a3S * v3;
    s1S = 2 * v1 - s1S;
    s2S = 2 * v2 - s2S;

    let sample =
      1.05 * Math.sin(TAU * p1) * a1 +
      0.8 * Math.sin(TAU * p2) * a2 +
      0.44 * (1 - 4 * Math.abs(p3 - 0.5)) * a3 +
      0.24 * Math.sin(TAU * p4) * a4 +
      1.45 * v2 * aSkin +
      (i < malletLen ? mallet[i]! : 0);

    p1 += dp1;
    if (p1 >= 1) p1 -= 1;
    dp1 *= g1;
    p2 += dp2;
    if (p2 >= 1) p2 -= 1;
    dp2 *= g2;
    p3 += dp3;
    if (p3 >= 1) p3 -= 1;
    dp3 *= g3;
    p4 += dp4;
    if (p4 >= 1) p4 -= 1;
    dp4 *= g4;

    if (i >= tailStart) sample *= (len - 1 - i) / tailSpan;
    data[i] = fastTanh(sample * driveAmt) * driveScale;
  }
  return out;
}

/**
 * Luminous orchestral chime / harmonic bell: clean harmonic overtones paired
 * with crystalline upper shimmer that adapts smoothly across all 4 biomes.
 */
export function biomeChime(rate: number, hz: number, tau = 0.55): Clip {
  const seconds = Math.min(2.2, tau * 3.1 + 0.05);
  const out = new Clip(rate, seconds);
  const partials: readonly (readonly [number, number, number])[] = [
    [1, 1.0, 1.0],
    [2.0, 0.42, 0.68],
    [3.0, 0.24, 0.48],
    [4.02, 0.14, 0.32],
    [5.98, 0.07, 0.18],
  ];
  for (const [ratio, level, life] of partials) {
    const freq = hz * ratio;
    if (freq > rate * 0.44) continue;
    const lasts = Math.min(seconds, tau * life * 4.5 + 0.03);
    addSinePartial(out.data, rate, freq, level, tau * life, 0.0025, lasts);
  }
  // Subtle struck-metal / harp-pluck shimmer transient.
  out.add(
    noise(rate, 0.035, Math.round(hz * 7))
      .bandpass(Math.min(rate * 0.42, Math.max(1200, hz * 4)), Math.max(900, hz * 2.5), 2.4)
      .decay(0.0006, 0.008)
      .gain(0.24),
  );
  return out;
}

/** Deep 45-75 Hz cinematic sub-bass impact thump with warm 2nd-harmonic body. */
export function subPunch(rate: number, fromHz: number, toHz: number, tau: number): Clip {
  const seconds = Math.min(2.5, tau * 4.8 + 0.04);
  const out = new Clip(rate, seconds);
  const data = out.data;
  const len = data.length;
  const invRate = 1 / rate;
  const g1 = fromHz === toHz ? 1 : (toHz / fromHz) ** (1 / len);
  const g2 = fromHz === toHz ? 1 : ((toHz * 1.95) / (fromHz * 2)) ** (1 / len);
  const rise = Math.max(1, 0.002 * rate);
  const invRise = 1 / rise;
  const keep1 = Math.exp(-1 / Math.max(1, tau * rate));
  const keep2 = Math.exp(-1 / Math.max(1, tau * 0.55 * rate));
  const tailSpan = Math.min(len, Math.max(1, Math.round(0.004 * rate)));
  const tailStart = len - tailSpan;
  const driveAmt = 1.45;
  const driveScale = 1 / fastTanh(driveAmt);
  let dp1 = fromHz * invRate;
  let dp2 = fromHz * 2 * invRate;
  let p1 = 0;
  let p2 = 0;
  let e1 = 1;
  let e2 = 1;
  for (let i = 0; i < len; i += 1) {
    const a1 = i < rise ? i * invRise : e1;
    const a2 = i < rise ? i * invRise : e2;
    if (i >= rise) {
      e1 *= keep1;
      e2 *= keep2;
    }
    let sample = Math.sin(TAU * p1) * a1 + 0.36 * (1 - 4 * Math.abs(p2 - 0.5)) * a2;
    p1 += dp1;
    if (p1 >= 1) p1 -= 1;
    dp1 *= g1;
    p2 += dp2;
    if (p2 >= 1) p2 -= 1;
    dp2 *= g2;
    if (i >= tailStart) sample *= (len - 1 - i) / tailSpan;
    data[i] = fastTanh(sample * driveAmt) * driveScale;
  }
  return out;
}

/** Layered masonry fracture crackles and cascading stone gravel tail. */
export function masonryCrumble(rate: number, seconds: number, count: number, seed: number): Clip {
  return mix(rate, seconds, [
    scatter(
      rate,
      seconds,
      count,
      seed,
      (roll, index) =>
        noise(rate, 0.085, seed + 23 * index)
          .bandpass(650 + roll() * 2400, 320 + roll() * 750, 1.7)
          .decay(0.0008, 0.009 + roll() * 0.022)
          .gain(0.45 + roll() * 0.55),
      seconds * 0.72,
    ),
    noise(rate, seconds, seed + 999)
      .bandpass(260, 110, 0.9)
      .tremolo(9.5, 0.55)
      .decay(0.02, seconds * 0.36)
      .gain(0.65),
  ]);
}

/** Shimmering high-frequency crystalline shard shatter tail. */
export function crystalShatter(rate: number, seconds: number, count: number, seed: number): Clip {
  return mix(rate, seconds, [
    scatter(
      rate,
      seconds,
      count,
      seed,
      (roll) =>
        bell(rate, 2100 + roll() * 4200, 0.045 + roll() * 0.11, 0.95).gain(0.28 + roll() * 0.42),
      seconds * 0.52,
    ),
    noise(rate, Math.min(seconds, 0.38), seed + 503)
      .highpass(4200)
      .decay(0.001, 0.065)
      .gain(0.35),
  ]);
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
  const data = out.data;
  const len = data.length;
  const invRate = 1 / rate;
  const top = rate * 0.45;
  const vib1 = 4.6 + vibratoOffset;

  const k1 = 1 / 4;
  const g1 = Math.tan(Math.PI * Math.min(top, 760) * invRate);
  const a11 = 1 / (1 + g1 * (g1 + k1));
  const a12 = g1 * a11;
  const a13 = g1 * a12;
  let s11 = 0;
  let s12 = 0;

  const k2 = 1 / 5;
  const g2 = Math.tan(Math.PI * Math.min(top, 1150) * invRate);
  const a21 = 1 / (1 + g2 * (g2 + k2));
  const a22 = g2 * a21;
  const a23 = g2 * a22;
  let s21 = 0;
  let s22 = 0;

  const k3 = 1 / 6;
  const g3 = Math.tan(Math.PI * Math.min(top, 2700) * invRate);
  const a31 = 1 / (1 + g3 * (g3 + k3));
  const a32 = g3 * a31;
  const a33 = g3 * a32;
  let s31 = 0;
  let s32 = 0;

  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let p4 = 0;
  let dp1 = 0;
  let dp2 = 0;
  let dp3 = 0;
  let dp4 = 0;

  for (let i = 0; i < len; i += 1) {
    if ((i & 15) === 0) {
      const tauT = TAU * i * invRate;
      dp1 = hz * (1 + 0.006 * Math.sin(tauT * vib1)) * invRate;
      dp2 = hz * 1.006 * (1 + 0.005 * Math.sin(tauT * 5.1)) * invRate;
      dp3 = hz * 0.997 * (1 + 0.006 * Math.sin(tauT * 4.3)) * invRate;
      if (thirdFormant) dp4 = hz * 1.002 * (1 + 0.005 * Math.sin(tauT * 5.6)) * invRate;
    }

    const in1 = 2 * p1 - 1 + (2 * p2 - 1);
    p1 += dp1;
    if (p1 >= 1) p1 -= 1;
    p2 += dp2;
    if (p2 >= 1) p2 -= 1;

    const v31 = in1 - s12;
    const v11 = a11 * s11 + a12 * v31;
    const v21 = s12 + a12 * s11 + a13 * v31;
    s11 = 2 * v11 - s11;
    s12 = 2 * v21 - s12;

    const in2 = 2 * p3 - 1;
    p3 += dp3;
    if (p3 >= 1) p3 -= 1;

    const v32 = in2 - s22;
    const v12 = a21 * s21 + a22 * v32;
    const v22 = s22 + a22 * s21 + a23 * v32;
    s21 = 2 * v12 - s21;
    s22 = 2 * v22 - s22;

    let sample = v11 * k1 + 0.5 * v12 * k2;
    if (thirdFormant) {
      const in3 = 2 * p4 - 1;
      p4 += dp4;
      if (p4 >= 1) p4 -= 1;
      const v33 = in3 - s32;
      const v13 = a31 * s31 + a32 * v33;
      const v23 = s32 + a32 * s31 + a33 * v33;
      s31 = 2 * v13 - s31;
      s32 = 2 * v23 - s32;
      sample += 0.15 * v13 * k3;
    }
    data[i] = sample;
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
