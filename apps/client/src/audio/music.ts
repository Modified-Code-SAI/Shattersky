/**
 * Plays the music in `score.ts`, live, and follows the mood, biome, Paragon
 * hero, and danger intensity of the game.
 *
 * The game calls `frame` once a frame. Each time, the player schedules the
 * notes of the next half second for the browser to play on time, so the music
 * keeps its beat however unevenly the frames come. When the mood changes, the
 * transition quantizes to the next beat or half-bar with a musical drum fill
 * or harp sweep and smooth crossfade rather than an abrupt hard cut.
 */
import type { Biome } from './ambience.ts';
import { BUILDS_AT_ONCE } from './builder.ts';
import { dice, noteHz } from './dsp.ts';
import type { SoundEngine } from './engine.ts';
import { buildNote, INSTRUMENTS, nearestBase, type SampledVoice } from './instruments.ts';
import {
  barNotes,
  BARS_PER_SECTION,
  isDark,
  type BossPhase,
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
/** Minimum seconds between repeated stinger flourishes of the same kind. */
const STINGER_COOLDOWN = 0.25;

/** Dramatic musical stinger moments coordinated between SFX and live score. */
export type StingerKind =
  | 'bossIntro'
  | 'bossPhaseShift'
  | 'sigil1'
  | 'sigil2'
  | 'sigil3'
  | 'ascended'
  | 'collapseHeart'
  | 'victory'
  | 'defeat'
  | 'chestOpen'
  | 'legendaryDrop'
  | 'forgeUpgrade'
  | 'dialogueTick';

/** Fixed stereo orchestral seating positions (-1 left .. +1 right). */
const SEATING = {
  harp: -0.38,
  flute: -0.22,
  cello: 0.34,
  brass: 0.22,
  chime: 0.28,
  choirLeft: -0.18,
  choirRight: 0.18,
  drumHighLeft: -0.42,
  drumHighRight: 0.42,
  tick: 0.4,
  padLeft: -0.3,
  padRight: 0.3,
} as const;

const CHIME_TONE: Readonly<Record<Biome, { readonly frequency: number; readonly q: number }>> = {
  highmeadow: { frequency: 5200, q: 0.6 },
  suncrest: { frequency: 2800, q: 1.1 },
  frostspire: { frequency: 7400, q: 1.4 },
  stormpeak: { frequency: 1450, q: 1.25 },
};

interface Graph {
  readonly context: AudioContext;
  readonly input: GainNode;
  readonly send: GainNode | null;
  readonly padLeft: AudioNode;
  readonly padRight: AudioNode;
  readonly flute: BiquadFilterNode;
  readonly chimeFilter: BiquadFilterNode;
  readonly wobble: OscillatorNode;
  readonly vibrato: GainNode;
  readonly seats: Readonly<Record<keyof typeof SEATING, AudioNode>>;
  readonly extraNodes: readonly AudioNode[];
}

interface Held {
  readonly gains: readonly GainNode[];
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly ends: number;
}

function sameFamily(a: Mood, b: Mood): boolean {
  const calmA = a === 'menu' || a === 'calm';
  const calmB = b === 'menu' || b === 'calm';
  const combatA = a === 'assault' || a === 'starfall';
  const combatB = b === 'assault' || b === 'starfall';
  return (calmA && calmB) || (combatA && combatB);
}

export class MusicPlayer {
  readonly #engine: SoundEngine;
  readonly #seed: number;
  readonly #human: () => number;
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
  #biomeWanted: Biome = 'highmeadow';
  #biome: Biome = 'highmeadow';
  #dangerWanted = 0;
  #danger = 0;
  #bossPhaseWanted: BossPhase = 0;
  #bossPhase: BossPhase = 0;
  #bar = 0;
  #step = 0;
  #nextTime = 0;
  #notes: ScoreNote[] | null = null;
  #held: Held[] = [];
  #count = 0;
  #percSide = 0;
  #choirSide = 0;
  readonly #lastStinger = new Map<StingerKind, number>();

  constructor(engine: SoundEngine, seed = 1) {
    this.#engine = engine;
    this.#seed = seed;
    this.#human = dice(seed + 1337);
    // Built in the order the music needs them: the harp first, the choir last.
    const order: SampledVoice[] = [
      'harp',
      'drumLow',
      'cello',
      'chime',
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

  /** Current biome coloring applied to the score. */
  get biome(): Biome {
    return this.#biome;
  }

  /** Current danger intensity (0..1) driving the urgency pulse layer. */
  get danger(): number {
    return this.#danger;
  }

  /** Active Boss Titan phase (0 = no boss, 1..3 = phase escalation) currently driving the score. */
  get bossPhase(): BossPhase {
    return this.#bossPhase;
  }

  /**
   * Names the Paragon fighting on the island on screen, or null. Its theme
   * comes in at the start of the next phrase, so no tune is cut in half.
   */
  setHero(hero: string | null): void {
    this.#heroWanted = hero;
  }

  /** Sets the island biome's modal harmonic coloring (takes effect cleanly on the next bar). */
  setBiome(biome: Biome): void {
    this.#biomeWanted = biome;
  }

  /** Sets the urgency pulse intensity (0..1) for wounded Starheart or final-15s raids. */
  setDangerIntensity(intensity: number): void {
    if (!Number.isFinite(intensity)) return;
    this.#dangerWanted = Math.max(0, Math.min(1, intensity));
  }

  /** Sets the active Boss Titan phase (`0 | 1 | 2 | 3`); takes effect on the next beat boundary. */
  setBossPhase(phase: BossPhase): void {
    const safe = phase === 3 ? 3 : phase === 2 ? 2 : phase === 1 ? 1 : 0;
    this.#bossPhaseWanted = safe;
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

  /**
   * Coordinates the live orchestral score with a dramatic stinger: gently
   * clears held pads for climax moments and schedules a quantized flourish
   * using already-built orchestral instruments.
   */
  triggerStinger(kind: StingerKind): void {
    const graph = this.#graph;
    if (graph?.context.state !== 'running') return;
    const now = graph.context.currentTime;
    const last = this.#lastStinger.get(kind);
    if (last !== undefined && now >= last && now - last < STINGER_COOLDOWN) return;
    this.#lastStinger.set(kind, now);
    try {
      if (
        kind === 'bossIntro' ||
        kind === 'bossPhaseShift' ||
        kind === 'collapseHeart' ||
        kind === 'victory' ||
        kind === 'defeat'
      ) {
        this.#fadeHeld(now, 0.22);
      }
      if (kind === 'bossIntro') {
        this.#playFillNote(graph, 'drumLow', 0, now, 0.78);
        this.#playFillNote(graph, 'chime', 50, now + 0.04, 0.52);
      } else if (kind === 'bossPhaseShift') {
        this.#playFillNote(graph, 'drumLow', 0, now, 0.88);
        this.#playFillNote(graph, 'chime', 50, now + 0.05, 0.56);
        const phase = Math.max(this.#bossPhase, this.#bossPhaseWanted);
        const brassChord = phase >= 3 ? [50, 57, 62, 74] : phase >= 2 ? [50, 57, 65] : [50, 57, 62];
        brassChord.forEach((pitch, index) => {
          this.#playFillNote(graph, 'brass', pitch, now + 0.02 + index * 0.06, 0.62 + index * 0.08);
        });
      } else if (kind === 'sigil1' || kind === 'sigil2' || kind === 'sigil3') {
        const notes =
          kind === 'sigil1' ? [74, 81] : kind === 'sigil2' ? [74, 78, 81] : [74, 78, 81, 86];
        notes.forEach((pitch, index) => {
          this.#playFillNote(graph, 'chime', pitch, now + index * 0.075, 0.42 + index * 0.06);
        });
      } else if (kind === 'ascended' || kind === 'victory') {
        const notes = kind === 'victory' ? [62, 69, 74, 81] : [62, 66, 69, 74];
        notes.forEach((pitch, index) => {
          this.#playFillNote(graph, 'chime', pitch, now + 0.05 + index * 0.08, 0.48);
        });
        this.#playFillNote(graph, 'drumLow', 0, now, 0.65);
      } else if (kind === 'legendaryDrop') {
        const notes = [62, 69, 74, 78, 86];
        notes.forEach((pitch, index) => {
          this.#playFillNote(graph, 'chime', pitch, now + 0.04 + index * 0.065, 0.54);
        });
        this.#playFillNote(graph, 'drumLow', 0, now, 0.62);
      } else if (kind === 'chestOpen' || kind === 'forgeUpgrade') {
        const notes = kind === 'chestOpen' ? [69, 74, 81] : [74, 81];
        notes.forEach((pitch, index) => {
          this.#playFillNote(graph, 'chime', pitch, now + 0.03 + index * 0.06, 0.44);
        });
      } else if (kind === 'collapseHeart') {
        this.#playFillNote(graph, 'drumLow', 0, now, 0.85);
        this.#playFillNote(graph, 'chime', 50, now + 0.06, 0.55);
      } else {
        this.#playFillNote(graph, 'chime', 50, now + 0.05, 0.45);
      }
    } catch {
      // Stinger flourishes never interrupt music playback.
    }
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
      this.#fadeHeld(graph.context.currentTime, 0.12);
      try {
        graph.wobble.stop();
      } catch {
        // Already stopped.
      }
      graph.wobble.disconnect();
      graph.vibrato.disconnect();
      graph.flute.disconnect();
      for (const node of graph.extraNodes) node.disconnect();
      graph.send?.disconnect();
      graph.input.disconnect();
    }
    this.#held = [];
    this.#toBuild = [];
    this.#lastStinger.clear();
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
    const extraNodes: AudioNode[] = [];
    const makeSeat = (pan: number, target: AudioNode = input): AudioNode => {
      if (pan !== 0 && typeof context.createStereoPanner === 'function') {
        const panner = context.createStereoPanner();
        panner.pan.value = pan;
        panner.connect(target);
        extraNodes.push(panner);
        return panner;
      }
      return target;
    };

    // Stereo orchestral seating for each section.
    const padFilter = context.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 1500;
    padFilter.Q.value = 0.4;
    padFilter.connect(input);
    extraNodes.push(padFilter);

    const padLeft = makeSeat(SEATING.padLeft, padFilter);
    const padRight = makeSeat(SEATING.padRight, padFilter);

    const fluteSeat = makeSeat(SEATING.flute, input);
    const flute = context.createBiquadFilter();
    flute.type = 'lowpass';
    flute.frequency.value = 3200;
    flute.Q.value = 0.5;
    flute.connect(fluteSeat);

    const chimeSeat = makeSeat(SEATING.chime, input);
    const chimeFilter = context.createBiquadFilter();
    chimeFilter.type = 'lowpass';
    const chimeTone = CHIME_TONE[this.#biome];
    chimeFilter.frequency.value = chimeTone.frequency;
    chimeFilter.Q.value = chimeTone.q;
    chimeFilter.connect(chimeSeat);
    extraNodes.push(chimeFilter);

    const seats: Record<keyof typeof SEATING, AudioNode> = {
      harp: makeSeat(SEATING.harp, input),
      flute: fluteSeat,
      cello: makeSeat(SEATING.cello, input),
      brass: makeSeat(SEATING.brass, input),
      chime: chimeSeat,
      choirLeft: makeSeat(SEATING.choirLeft, input),
      choirRight: makeSeat(SEATING.choirRight, input),
      drumHighLeft: makeSeat(SEATING.drumHighLeft, input),
      drumHighRight: makeSeat(SEATING.drumHighRight, input),
      tick: makeSeat(SEATING.tick, input),
      padLeft,
      padRight,
    };

    // One slow wobble, shared by every flute note.
    const wobble = context.createOscillator();
    wobble.frequency.value = 5.2;
    const vibrato = context.createGain();
    vibrato.gain.value = 9;
    wobble.connect(vibrato);
    wobble.start();
    this.#graph = {
      context,
      input,
      send,
      padLeft,
      padRight,
      flute,
      chimeFilter,
      wobble,
      vibrato,
      seats,
      extraNodes,
    };
    return this.#graph;
  }

  #applyBiomeTone(graph: Graph): void {
    const tone = CHIME_TONE[this.#biome];
    const now = graph.context.currentTime;
    graph.chimeFilter.frequency.setTargetAtTime(tone.frequency, now, 0.15);
    graph.chimeFilter.Q.setTargetAtTime(tone.q, now, 0.15);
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

    // Starting from silence or fading completely to silence happens cleanly without waiting for a beat.
    if (this.#playing === null && this.#wanted !== null) {
      this.#playing = this.#wanted;
      this.#biome = this.#biomeWanted;
      this.#applyBiomeTone(graph);
      this.#danger = this.#dangerWanted;
      this.#bossPhase = this.#bossPhaseWanted;
      this.#bar = 0;
      this.#step = 0;
      this.#notes = null;
      this.#nextTime = Math.max(this.#nextTime, now + 0.05);
    } else if (this.#playing !== null && this.#wanted === null) {
      this.#fadeHeld(now, 0.25);
      this.#playing = null;
      this.#notes = null;
      return;
    }

    if (this.#playing === null) return;
    // After a stall the music picks up from now. It does not play the missed notes in a rush.
    if (this.#nextTime < now) this.#nextTime = now + 0.05;

    while (this.#nextTime < now + AHEAD) {
      // Quantized mood transition: wait for beat (urgent combat) or half-bar boundary.
      if (this.#wanted !== null && this.#wanted !== this.#playing) {
        const urgent = this.#wanted === 'assault' || this.#wanted === 'starfall';
        const boundary = urgent ? this.#step % 4 === 0 : this.#step % 8 === 0;
        if (boundary) {
          this.#applyQuantizedTransition(graph, this.#playing, this.#wanted, this.#nextTime);
        }
      }

      // Boss Titan phase shifts apply cleanly on the next beat boundary so escalation feels immediate.
      if (this.#bossPhase !== this.#bossPhaseWanted && this.#step % 4 === 0) {
        this.#bossPhase = this.#bossPhaseWanted;
        this.#notes = null;
      }

      const mood = this.#playing;
      const step = stepSeconds(mood, this.#bossPhase);
      if (this.#notes === null) {
        if (this.#bar % (BARS_PER_SECTION / 2) === 0) {
          this.#hero = this.#heroWanted;
        }
        if (this.#biome !== this.#biomeWanted) {
          this.#biome = this.#biomeWanted;
          this.#applyBiomeTone(graph);
        }
        this.#danger = this.#dangerWanted;
        this.#bossPhase = this.#bossPhaseWanted;
        this.#notes = barNotes(
          mood,
          this.#bar,
          this.#seed,
          this.#hero,
          this.#biome,
          this.#danger,
          this.#bossPhase,
        );
      }
      for (const note of this.#notes) {
        if (note.at !== this.#step) continue;
        try {
          this.#start(graph, note, this.#nextTime, note.steps * step, now);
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

  /**
   * Executes a smooth beat/half-bar quantized mood transition with a musical
   * swell (percussive drum fill on combat entry, harp sweep on calm/tense).
   */
  #applyQuantizedTransition(graph: Graph, from: Mood, to: Mood, at: number): void {
    const keepPhrase = sameFamily(from, to);
    const step = stepSeconds(to, this.#bossPhaseWanted);
    this.#fadeHeld(at, 0.28);

    // Musical transition swell right at the boundary.
    const enteringCombat = (to === 'assault' || to === 'starfall') && !isDark(from);
    const escalatingToCombat = (to === 'assault' || to === 'starfall') && from === 'tense';
    if (enteringCombat || escalatingToCombat) {
      // Punchy percussive fill into the new combat downbeat.
      this.#playFillNote(
        graph,
        'drumHigh',
        0,
        Math.max(graph.context.currentTime, at - step * 0.5),
        0.55,
      );
      this.#playFillNote(graph, 'drumLow', 0, at, 0.85);
    } else if (!keepPhrase) {
      // Shimmering harp sweep bridging smoothly into calm/menu/tense.
      const sweep = isDark(to) ? [62, 65, 69] : [62, 69, 74];
      sweep.forEach((pitch, index) => {
        this.#playFillNote(graph, 'harp', pitch, at + index * 0.065, 0.55 - index * 0.08);
      });
    }

    this.#playing = to;
    this.#biome = this.#biomeWanted;
    this.#applyBiomeTone(graph);
    this.#danger = this.#dangerWanted;
    this.#bossPhase = this.#bossPhaseWanted;
    if (keepPhrase) {
      // Preserve bar progression seamlessly across assault<->starfall or menu<->calm.
      if (this.#step >= STEPS_PER_BAR / 2) {
        this.#bar += 1;
        this.#step = 0;
      }
    } else {
      this.#step = 0;
      this.#bar = this.#bar % BARS_PER_SECTION;
    }
    this.#notes = null;
  }

  #playFillNote(
    graph: Graph,
    voice: SampledVoice,
    pitch: number,
    time: number,
    gain: number,
  ): void {
    try {
      this.#startSample(
        graph,
        voice,
        { voice, note: pitch, at: 0, steps: 2, gain },
        time,
        0.35,
        graph.context.currentTime,
      );
    } catch {
      // Transition fills never interrupt playback.
    }
  }

  #start(graph: Graph, note: ScoreNote, time: number, seconds: number, now: number): void {
    if (note.voice === 'pad') this.#startPad(graph, note, time, seconds);
    else if (note.voice === 'flute') this.#startFlute(graph, note, time, seconds, now);
    else this.#startSample(graph, note.voice, note, time, seconds, now);
  }

  #humanizeTime(time: number, now: number, spanSec: number): number {
    const offset = (this.#human() * 2 - 1) * spanSec;
    return Math.max(now, time + offset);
  }

  #humanizeGain(gain: number): number {
    return gain * (0.94 + this.#human() * 0.12);
  }

  #startPad(graph: Graph, note: ScoreNote, time: number, seconds: number): void {
    const { context } = graph;
    const attack = Math.min(0.7, seconds * 0.4);
    const release = 1.1;
    const end = time + seconds;
    const sources: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    const lanes: readonly [number, AudioNode][] = [
      [-6, graph.padLeft],
      [6, graph.padRight],
    ];
    for (const [cents, seat] of lanes) {
      const gain = context.createGain();
      // Silent until its moment: a note let go before it has begun must not sound at all.
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(PAD_LEVEL * note.gain, time + attack);
      gain.gain.setValueAtTime(PAD_LEVEL * note.gain, end);
      gain.gain.linearRampToValueAtTime(0, end + release);
      gain.connect(seat);
      const wave = context.createOscillator();
      wave.type = 'sawtooth';
      wave.frequency.value = noteHz(note.note);
      wave.detune.value = cents;
      wave.connect(gain);
      wave.start(time);
      wave.stop(end + release + 0.05);
      sources.push(wave);
      gains.push(gain);
    }
    sources[0]!.onended = () => {
      for (const wave of sources) wave.disconnect();
      for (const gain of gains) gain.disconnect();
    };
    this.#held.push({ gains, sources, ends: end + release });
    this.#count += 1;
  }

  #startFlute(graph: Graph, note: ScoreNote, time: number, seconds: number, now: number): void {
    const { context } = graph;
    const start = this.#humanizeTime(time, now, 0.005);
    const level = FLUTE_LEVEL * this.#humanizeGain(note.gain);
    const end = start + Math.max(0.1, seconds - 0.04);
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.06);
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
      wave.start(start);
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
    this.#held.push({ gains: [gain], sources: [body, upper], ends: end + 0.2 });
    this.#count += 1;
  }

  #seatFor(graph: Graph, voice: SampledVoice): AudioNode {
    if (voice === 'harp') return graph.seats.harp;
    if (voice === 'cello') return graph.seats.cello;
    if (voice === 'brass') return graph.seats.brass;
    if (voice === 'chime') return graph.chimeFilter;
    if (voice === 'tick') return graph.seats.tick;
    if (voice === 'choir') {
      this.#choirSide = 1 - this.#choirSide;
      return this.#choirSide === 0 ? graph.seats.choirLeft : graph.seats.choirRight;
    }
    if (voice === 'drumHigh') {
      this.#percSide = 1 - this.#percSide;
      return this.#percSide === 0 ? graph.seats.drumHighLeft : graph.seats.drumHighRight;
    }
    return graph.input; // drumLow stays dead-center for punchy low end.
  }

  #startSample(
    graph: Graph,
    voice: SampledVoice,
    note: ScoreNote,
    time: number,
    seconds: number,
    now: number,
  ): void {
    const { context } = graph;
    const instrument = INSTRUMENTS[voice];
    const base = nearestBase(instrument.bases, note.note);
    const buffer = this.#buffers.get(`${voice}:${base}`);
    // Not built yet: the note is left out this once.
    if (buffer === undefined) return;
    const jitter = voice === 'drumLow' || voice === 'cello' ? 0.002 : 0.005;
    const start = this.#humanizeTime(time, now, jitter);
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (instrument.bases.length > 1) source.playbackRate.value = 2 ** ((note.note - base) / 12);
    const gain = context.createGain();
    const level = instrument.level * this.#humanizeGain(note.gain);
    gain.gain.value = level;
    source.connect(gain);
    gain.connect(this.#seatFor(graph, voice));
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(start);
    if (instrument.held) {
      gain.gain.setValueAtTime(level, start + seconds);
      gain.gain.linearRampToValueAtTime(0, start + seconds + instrument.release);
      source.stop(start + seconds + instrument.release + 0.02);
      this.#held.push({
        gains: [gain],
        sources: [source],
        ends: start + seconds + instrument.release,
      });
    }
    this.#count += 1;
  }

  /** Lets go of every held note, smoothly without a click. */
  #fadeHeld(at: number, constant = 0.24): void {
    for (const held of this.#held) {
      try {
        for (const gainNode of held.gains) {
          const level = gainNode.gain;
          // Hold it where it is, where the browser can, so that the fade starts from there.
          if (typeof level.cancelAndHoldAtTime === 'function') level.cancelAndHoldAtTime(at);
          else level.cancelScheduledValues(at);
          level.setTargetAtTime(0, at, constant);
        }
        for (const source of held.sources) source.stop(at + constant * 4.5);
      } catch {
        // It had already stopped.
      }
    }
    this.#held = [];
  }
}
