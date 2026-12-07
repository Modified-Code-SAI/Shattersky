/**
 * The air of the island: biome-aware wind, atmospheric texture, and subtle
 * positional world hums (Starheart resonance and waterfall-brook murmur).
 *
 * All continuous ambience routes into the engine's dedicated `ambienceBus` so
 * it has independent volume control and never feeds the 1.6s sky convolver.
 *
 * Like everything in this folder, it does nothing before the audio has
 * started and it cannot stop the game.
 */
import { dice } from './dsp.ts';
import type { SoundEngine } from './engine.ts';
import type { SoundName } from './sounds.ts';

/** Supported archipelago island biomes. */
export type Biome = 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';

export const BIOMES: readonly Biome[] = ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'];

/** What the air should be like at this moment. */
export interface Air {
  /** How much wind, from 0 for none to 1 for a calm day on the island. */
  readonly wind: number;
  /** True while the island is at peace: calm biome life plays. */
  readonly life: boolean;
  /** Optional 0..1 proximity/focus on the Starheart while calm/building. */
  readonly starheartFocus?: number;
  /** Optional 0..1 low-camera factor for subtle waterfall-brook murmur. */
  readonly waterFocus?: number;
}

/** How loud the wind is at the top of a gust. It sits under the music and far under a battle. */
const WIND_LEVEL = 0.15;
/** The hiss goes round after this many seconds. Nobody can hear where. */
const LOOP_SECONDS = 5;
/** Seconds between one ambient life event and the next. */
const LIFE_REST = 8;
const LIFE_WAIT = 16;
/** Subtle continuous Starheart crystalline hum ceiling. */
const STARHEART_HUM_LEVEL = 0.024;
/** Subtle continuous waterfall-brook murmur ceiling. */
const WATER_BROOK_LEVEL = 0.032;

const BIRDS: readonly SoundName[] = ['birdChirp', 'birdTrill', 'birdSong'];

interface BiomeProfile {
  readonly windBaseHz: number;
  readonly windSpanHz: number;
  readonly windQ: number;
  readonly whistleBaseHz: number;
  readonly whistleSpanHz: number;
  readonly whistleLevel: number;
  readonly shimmerHz: number;
  readonly shimmerLevel: number;
  readonly rumbleHz: number;
  readonly rumbleLevel: number;
  readonly lifeMode: 'birds' | 'desert' | 'ice' | 'volcanic';
}

const BIOME_PROFILES: Readonly<Record<Biome, BiomeProfile>> = {
  highmeadow: {
    windBaseHz: 300,
    windSpanHz: 620,
    windQ: 0.8,
    whistleBaseHz: 950,
    whistleSpanHz: 500,
    whistleLevel: 0.05,
    shimmerHz: 2600,
    shimmerLevel: 0,
    rumbleHz: 110,
    rumbleLevel: 0,
    lifeMode: 'birds',
  },
  suncrest: {
    windBaseHz: 460,
    windSpanHz: 860,
    windQ: 1.15,
    whistleBaseHz: 1100,
    whistleSpanHz: 550,
    whistleLevel: 0.03,
    shimmerHz: 3100,
    shimmerLevel: 0.032,
    rumbleHz: 120,
    rumbleLevel: 0,
    lifeMode: 'desert',
  },
  frostspire: {
    windBaseHz: 540,
    windSpanHz: 1040,
    windQ: 1.65,
    whistleBaseHz: 1350,
    whistleSpanHz: 900,
    whistleLevel: 0.075,
    shimmerHz: 4200,
    shimmerLevel: 0.018,
    rumbleHz: 110,
    rumbleLevel: 0,
    lifeMode: 'ice',
  },
  stormpeak: {
    windBaseHz: 220,
    windSpanHz: 340,
    windQ: 0.72,
    whistleBaseHz: 720,
    whistleSpanHz: 340,
    whistleLevel: 0.025,
    shimmerHz: 2200,
    shimmerLevel: 0,
    rumbleHz: 115,
    rumbleLevel: 0.095,
    lifeMode: 'volcanic',
  },
};

interface Side {
  readonly level: AudioParam;
  readonly pitch: AudioParam;
  readonly q: AudioParam;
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
  readonly shimmer: { readonly level: AudioParam; readonly pitch: AudioParam };
  readonly rumble: { readonly level: AudioParam; readonly pitch: AudioParam };
  readonly starheart: { readonly level: AudioParam };
  readonly water: { readonly level: AudioParam };
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly nodes: readonly AudioNode[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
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
  #biome: Biome = 'highmeadow';
  #biomeDirty = true;
  #wind = -1;
  #starheart = -1;
  #water = -1;
  #nextLife = Number.POSITIVE_INFINITY;
  #broken = false;

  constructor(engine: SoundEngine, seed = 3) {
    this.#engine = engine;
    this.#roll = dice(seed);
  }

  /** Current island biome soundscape. */
  get biome(): Biome {
    return this.#biome;
  }

  /** Switches the biome soundscape smoothly without hard cuts. */
  setBiome(biome: Biome): void {
    if (this.#biome === biome) return;
    this.#biome = biome;
    this.#biomeDirty = true;
    // Reset sparse life timer so the new biome's voice enters naturally without leftover cues.
    this.#nextLife = Number.POSITIVE_INFINITY;
  }

  /** Triggers a distant rolling thunder rumble (ideal for Stormpeak lightning flashes). */
  triggerThunder(intensity = 1): void {
    if (this.#broken) return;
    const clamped = clamp01(intensity);
    const pan = (this.#roll() * 2 - 1) * 0.7;
    this.#engine.play('distantThunder', {
      bus: 'ambience',
      gain: 0.55 + 0.45 * clamped,
      pan,
      rate: 0.92 + this.#roll() * 0.16,
    });
  }

  /** True once the wind is blowing. */
  get running(): boolean {
    return this.#voices !== null;
  }

  /** Call once a frame with what the air should be like. */
  frame(air: Air): void {
    if (this.#broken) return;
    const context = this.#engine.context;
    const bus = this.#engine.ambienceBus ?? this.#engine.effectsBus;
    if (context === null || bus === null || context.state !== 'running') return;
    try {
      this.#voices ??= this.#build(context, bus);
      const now = context.currentTime;
      this.#blow(this.#voices, air.wind, now);
      this.#modulateWorldHums(
        this.#voices,
        clamp01(air.starheartFocus ?? 0),
        clamp01(air.waterFocus ?? 0),
        now,
      );
      this.#life(air.life, now);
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
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const stream = (
      speed: number,
      from: number,
      q: number,
      pan: number,
      filterType: BiquadFilterType = 'bandpass',
    ) => {
      const source = context.createBufferSource();
      source.buffer = hiss;
      source.loop = true;
      source.playbackRate.value = speed;
      const filter = context.createBiquadFilter();
      filter.type = filterType;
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
      return { level: gain.gain, pitch: filter.frequency, q: filter.Q };
    };
    const side = (speed: number, pan: number): Side => ({
      ...stream(speed, 420, 0.8, pan),
      strength: 0.5,
      ease: 1,
      next: 0,
    });

    // Wind sides created first so test gain-index assumptions stay exact.
    const sides: Side[] = [side(0.93, -0.6), side(1.06, 0.6)];
    const whistle = stream(1, 1100, 14, 0);
    const shimmer = stream(1.13, 3100, 2.6, 0.25);
    const rumble = stream(0.68, 115, 0.85, 0, 'lowpass');
    const water = stream(1.02, 980, 0.55, -0.2);

    // Subtle Starheart crystalline hum: detuned D4/A4 sine pair through a gentle lowpass.
    const starheartGain = context.createGain();
    starheartGain.gain.value = 0;
    const starheartFilter = context.createBiquadFilter();
    starheartFilter.type = 'lowpass';
    starheartFilter.frequency.value = 1200;
    starheartFilter.Q.value = 0.7;
    starheartFilter.connect(starheartGain);
    starheartGain.connect(bus);
    nodes.push(starheartFilter, starheartGain);
    for (const hz of [293.66, 440.5]) {
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz;
      osc.connect(starheartFilter);
      osc.start();
      sources.push(osc);
    }

    return {
      sides,
      whistle,
      shimmer,
      rumble,
      starheart: { level: starheartGain.gain },
      water: { level: water.level },
      sources,
      nodes,
    };
  }

  /** Gives each side a new gust when its time has come, and follows air/biome changes at once. */
  #blow(voices: Voices, wind: number, now: number): void {
    const profile = BIOME_PROFILES[this.#biome];
    const changed = Math.abs(wind - this.#wind) > 0.01 || this.#biomeDirty;
    if (changed) {
      this.#wind = wind;
      this.#biomeDirty = false;
    }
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
      side.pitch.setTargetAtTime(
        profile.windBaseHz + profile.windSpanHz * side.strength,
        now,
        ease,
      );
      side.q.setTargetAtTime(profile.windQ, now, 0.8);
    }
    if (!moved) return;
    const strong = Math.max(...voices.sides.map((side) => side.strength));
    const whistle = Math.max(0, strong - 0.55) / 0.45;
    voices.whistle.level.setTargetAtTime(profile.whistleLevel * wind * whistle, now, 1.2);
    voices.whistle.pitch.setTargetAtTime(
      profile.whistleBaseHz + profile.whistleSpanHz * strong,
      now,
      1.6,
    );
    voices.shimmer.level.setTargetAtTime(
      profile.shimmerLevel * wind * (0.35 + 0.65 * strong),
      now,
      1.1,
    );
    voices.shimmer.pitch.setTargetAtTime(profile.shimmerHz * (0.9 + 0.25 * strong), now, 1.4);
    voices.rumble.level.setTargetAtTime(
      profile.rumbleLevel * (0.5 + 0.5 * wind) * (0.65 + 0.35 * strong),
      now,
      1.2,
    );
    voices.rumble.pitch.setTargetAtTime(profile.rumbleHz * (0.85 + 0.35 * strong), now, 1.5);
  }

  /** Modulates continuous subtle Starheart hum and waterfall-brook murmur by camera focus/height. */
  #modulateWorldHums(voices: Voices, starheart: number, water: number, now: number): void {
    if (Math.abs(starheart - this.#starheart) > 0.01) {
      this.#starheart = starheart;
      voices.starheart.level.setTargetAtTime(STARHEART_HUM_LEVEL * starheart, now, 0.45);
    }
    if (Math.abs(water - this.#water) > 0.01) {
      this.#water = water;
      // Only lush/alpine islands carry a flowing brook murmur; desert/volcanic stays dry.
      const biomeWater = this.#biome === 'highmeadow' ? 1 : this.#biome === 'frostspire' ? 0.45 : 0;
      voices.water.level.setTargetAtTime(WATER_BROOK_LEVEL * water * biomeWater, now, 0.5);
    }
  }

  /** Plays biome-appropriate sparse life cues while the island is at peace. */
  #life(life: boolean, now: number): void {
    if (!life) {
      this.#nextLife = Number.POSITIVE_INFINITY;
      return;
    }
    if (this.#nextLife === Number.POSITIVE_INFINITY) {
      this.#nextLife = now + 3 + this.#roll() * LIFE_REST;
      return;
    }
    if (now < this.#nextLife) return;
    const mode = BIOME_PROFILES[this.#biome].lifeMode;
    const pan = (this.#roll() * 2 - 1) * 0.8;

    if (mode === 'birds') {
      this.#nextLife = now + LIFE_REST + this.#roll() * LIFE_WAIT;
      const bird = BIRDS[Math.floor(this.#roll() * BIRDS.length)] ?? 'birdChirp';
      this.#engine.play(bird, { bus: 'ambience', gain: 0.4 + this.#roll() * 0.6, pan });
      if (this.#roll() < 0.4) {
        // The answer comes from the other side, and from further off.
        this.#engine.play(bird, {
          bus: 'ambience',
          gain: 0.3 + this.#roll() * 0.3,
          pan: -pan,
          delay: 1 + this.#roll() * 0.9,
          rate: 0.94 + this.#roll() * 0.12,
        });
      }
      return;
    }

    if (mode === 'desert') {
      // Suncrest: warm dry dusty high-band shimmer gusts (NO spring birdsong).
      this.#nextLife = now + 9 + this.#roll() * 14;
      this.#engine.play('sandShimmer', {
        bus: 'ambience',
        gain: 0.45 + this.#roll() * 0.55,
        pan,
        rate: 0.9 + this.#roll() * 0.2,
      });
      return;
    }

    if (mode === 'ice') {
      // Frostspire: rare delicate crystalline ice chimes (NO spring birdsong).
      this.#nextLife = now + 11 + this.#roll() * 16;
      this.#engine.play('iceChime', {
        bus: 'ambience',
        gain: 0.4 + this.#roll() * 0.5,
        pan,
        rate: 0.92 + this.#roll() * 0.18,
      });
      return;
    }

    // Stormpeak: volcanic embers crackle + occasional distant rolling thunder (NO spring birdsong).
    this.#nextLife = now + 7 + this.#roll() * 12;
    if (this.#roll() < 0.22) {
      this.triggerThunder(0.5 + this.#roll() * 0.4);
    } else {
      this.#engine.play('emberCrackle', {
        bus: 'ambience',
        gain: 0.45 + this.#roll() * 0.55,
        pan,
        rate: 0.9 + this.#roll() * 0.22,
      });
    }
  }
}
