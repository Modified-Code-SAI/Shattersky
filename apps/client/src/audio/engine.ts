/**
 * The sound engine: the one place that talks to the browser's audio.
 *
 * A browser plays no sound until the player has clicked or pressed a key. So
 * the engine starts silent and does nothing at all until `unlock` is called
 * from such a click. Before that, and in a browser with no audio, every call
 * here is safe and quiet: nothing throws, nothing is logged, and the game
 * starts and plays the same.
 *
 * How the sound flows:
 *
 *   effects ─┐
 *   music ───┤
 *   voice ───┼─► master ─► limiter ─► speakers
 *   echo ────┘   (a little of the effects and the music goes round the echo)
 */
import { BUILDS_AT_ONCE, SampleBuilder } from './builder.ts';
import { dice } from './dsp.ts';
import { buildSound, rateFor, SOUNDS, type SoundName, warmOrder } from './sounds.ts';

export interface Levels {
  /** Everything, from 0 to 1. */
  readonly master: number;
  readonly music: number;
  readonly effects: number;
  readonly voice: number;
  readonly muted: boolean;
}

export interface PlayOptions {
  /** Louder or softer than the sound's own level. 1 leaves it alone. */
  readonly gain?: number;
  /** Where it is between the speakers: -1 is left, 1 is right. */
  readonly pan?: number;
  /** Higher or lower. 1 leaves it alone. */
  readonly rate?: number;
  /** Seconds from now. */
  readonly delay?: number;
}

/** What the engine has been doing, for tests and the technical readout. */
export interface SoundReport {
  /** `off` before the first click, or where there is no audio at all. */
  readonly state: 'off' | 'running' | 'suspended';
  /** Sounds started since the page opened. */
  readonly played: number;
  /** Sounds left out: too many at once, too soon after the same one, or no audio yet. */
  readonly dropped: number;
  /** Sound effects built and ready, out of every one there is. */
  readonly built: number;
  /** True when sounds are built on a thread of their own, away from the page. */
  readonly background: boolean;
  /** Music notes started since the page opened. */
  readonly notes: number;
  readonly mood: string | null;
  /** The Paragon whose theme the music is playing, if any. */
  readonly hero: string | null;
  /** True once the wind over the island is blowing. */
  readonly wind: boolean;
  /** Voice lines fetched and ready to be spoken. */
  readonly voices: number;
  /** Voice lines spoken since the page opened. */
  readonly spoken: number;
}

/** The most sounds at once. Past this, quiet ones drop; past HARD_MAX_VOICES, all drop. */
const MAX_VOICES = 28;
const HARD_MAX_VOICES = 48;
/** How much of the effects goes round the echo. */
const EFFECTS_ECHO = 0.1;
/** While a voice speaks, the music and the effects step back to this share of themselves. */
const MUSIC_UNDER_VOICE = 0.5;
const EFFECTS_UNDER_VOICE = 0.8;

type ContextMaker = () => AudioContext | null;

function browserContext(): AudioContext | null {
  const make =
    (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return make === undefined ? null : new make({ latencyHint: 'interactive' });
}

/** The echo of a wide open sky: a smooth fading hiss, different in each ear. */
function echoOf(context: AudioContext): AudioBuffer {
  const seconds = 1.6;
  const length = Math.round(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const roll = dice(900 + channel);
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // The echo grows duller as it fades, as a real one does.
      const keep = 0.25 + 0.6 * t;
      smooth = smooth * keep + (roll() * 2 - 1) * (1 - keep);
      data[i] = smooth * Math.exp(-5.2 * t) * Math.min(1, i / 400);
    }
  }
  return buffer;
}

export class SoundEngine {
  readonly #make: ContextMaker;
  readonly #roll = dice(7);
  readonly #buffers = new Map<SoundName, AudioBuffer>();
  readonly #last = new Map<SoundName, number>();
  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #effects: GainNode | null = null;
  #music: GainNode | null = null;
  #voice: GainNode | null = null;
  #echo: AudioNode | null = null;
  #levels: Levels = { master: 0.8, music: 0.6, effects: 0.8, voice: 0.9, muted: false };
  #ducked = false;
  #voices = 0;
  #played = 0;
  #dropped = 0;
  #broken = false;
  /** When the audio was last asked to start, by the machine's clock in milliseconds. */
  #askedAt = Number.NEGATIVE_INFINITY;
  #hidden = false;
  #toWarm: SoundName[] = warmOrder().reverse();
  /** How many sounds are being built in the background. */
  #warming = 0;
  readonly #builder: SampleBuilder;

  constructor(make: ContextMaker = browserContext, builder: SampleBuilder = new SampleBuilder()) {
    this.#make = make;
    this.#builder = builder;
  }

  /** Builds sounds and notes away from the page, where it can. */
  get builder(): SampleBuilder {
    return this.#builder;
  }

  /** The browser's audio, once a click has started it. Null before, and where there is none. */
  get context(): AudioContext | null {
    return this.#context;
  }

  /** Where sound effects play into. Null until the audio has started. */
  get effectsBus(): GainNode | null {
    return this.#effects;
  }

  /** Where the music plays into. Null until the audio has started. */
  get musicBus(): GainNode | null {
    return this.#music;
  }

  /** Where the voices speak into. Null until the audio has started. */
  get voiceBus(): GainNode | null {
    return this.#voice;
  }

  /** Where anything that wants an echo sends a share of itself. */
  get echo(): AudioNode | null {
    return this.#echo;
  }

  get running(): boolean {
    return this.#context?.state === 'running';
  }

  /**
   * Starts the audio. Call it from a click or a key press, as often as you
   * like: the browser allows it then and at no other time.
   */
  unlock(): void {
    if (this.#broken) return;
    try {
      if (this.#context === null) this.#build();
      const context = this.#context;
      if (context !== null && context.state === 'suspended' && !this.#hidden) {
        this.#askedAt = Date.now();
        void context.resume().catch(() => undefined);
      }
    } catch {
      // No audio on this machine, or the browser refused. The game plays on in silence.
      this.#broken = true;
      this.#context = null;
    }
  }

  /** Stops the sound while the page is hidden, and starts it again after. */
  setHidden(hidden: boolean): void {
    this.#hidden = hidden;
    const context = this.#context;
    if (context === null) return;
    try {
      if (hidden && context.state === 'running') void context.suspend().catch(() => undefined);
      if (!hidden && context.state === 'suspended') void context.resume().catch(() => undefined);
    } catch {
      // Nothing to do: the browser will sort itself out.
    }
  }

  setLevels(levels: Levels): void {
    this.#levels = levels;
    this.#applyLevels();
  }

  /** Makes room for a voice: the music and the effects step back while `on`, and come back after. */
  duck(on: boolean): void {
    if (this.#ducked === on) return;
    this.#ducked = on;
    this.#applyLevels(0.12);
  }

  /** Plays a sound effect. Safe to call at any time, as often as the game likes. */
  play(name: SoundName, options: PlayOptions = {}): void {
    const context = this.#context;
    const effects = this.#effects;
    if (context === null || effects === null || !this.#ready(context)) {
      this.#dropped += 1;
      return;
    }
    const def = SOUNDS[name];
    const now = context.currentTime;
    const start = now + Math.max(0, options.delay ?? 0);
    const last = this.#last.get(name);
    if (last !== undefined && Math.abs(start - last) < def.gap) {
      this.#dropped += 1;
      return;
    }
    const gain = def.level * (options.gain ?? 1);
    if (
      gain <= 0.001 ||
      this.#voices >= HARD_MAX_VOICES ||
      (this.#voices >= MAX_VOICES && def.level < 0.5)
    ) {
      this.#dropped += 1;
      return;
    }
    try {
      const source = context.createBufferSource();
      source.buffer = this.#bufferOf(name, context);
      const wander = def.vary === 0 ? 1 : 1 + (this.#roll() * 2 - 1) * def.vary;
      source.playbackRate.value = (options.rate ?? 1) * wander;
      const volume = context.createGain();
      volume.gain.value = gain;
      source.connect(volume);
      let out: AudioNode = volume;
      const pan = options.pan ?? 0;
      if (pan !== 0 && typeof context.createStereoPanner === 'function') {
        const panner = context.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, pan));
        volume.connect(panner);
        out = panner;
      }
      out.connect(effects);
      source.onended = () => {
        this.#voices = Math.max(0, this.#voices - 1);
        source.disconnect();
        volume.disconnect();
        if (out !== volume) out.disconnect();
      };
      source.start(start);
      this.#voices += 1;
      if (last === undefined || start > last) this.#last.set(name, start);
      this.#played += 1;
    } catch {
      this.#dropped += 1;
    }
  }

  /**
   * Builds sounds that have not been needed yet, so that their first play is
   * not late. The game calls this once a frame. In the background a few are
   * being built at any time, and each one that comes back starts the next, so
   * the pace is the worker's and not the frames'. Where there is no worker,
   * one is built here on each call. It does nothing before the audio has
   * started, and nothing once every sound is built.
   */
  warm(): void {
    const context = this.#context;
    if (context === null) return;
    let room = this.#builder.background ? BUILDS_AT_ONCE - this.#warming : 1 - this.#warming;
    while (room > 0) {
      let name = this.#toWarm.pop();
      // A sound that was played before its turn is built already.
      while (name !== undefined && this.#buffers.has(name)) name = this.#toWarm.pop();
      if (name === undefined) return;
      this.#warmOne(context, name);
      // Built here on the page: that is enough for one frame.
      room = this.#builder.background ? room - 1 : 0;
    }
  }

  #warmOne(context: AudioContext, name: SoundName): void {
    const rate = rateFor(name, context.sampleRate);
    this.#warming += 1;
    this.#builder.build({ kind: 'sound', name, rate }, (samples) => {
      this.#warming -= 1;
      if (!this.#buffers.has(name)) {
        try {
          this.#buffers.set(
            name,
            this.#bufferFrom(context, samples ?? buildSound(name, rate), rate),
          );
        } catch {
          // It will be tried again when it is played.
        }
      }
      // The worker answered: on to the next.
      if (samples !== null) this.warm();
    });
  }

  /** True once every sound is built. */
  get warmed(): boolean {
    return this.#toWarm.length === 0 && this.#warming === 0;
  }

  report(): Pick<SoundReport, 'state' | 'played' | 'dropped' | 'built' | 'background'> {
    const state = this.#context?.state;
    return {
      state: state === 'running' ? 'running' : state === 'suspended' ? 'suspended' : 'off',
      played: this.#played,
      dropped: this.#dropped,
      built: this.#buffers.size,
      background: this.#builder.background,
    };
  }

  /** Releases the synthesis worker, audio nodes, and underlying AudioContext. */
  dispose(): void {
    this.#builder.dispose();
    const context = this.#context;
    this.#context = null;
    this.#master?.disconnect();
    this.#effects?.disconnect();
    this.#music?.disconnect();
    this.#voice?.disconnect();
    this.#echo?.disconnect();
    this.#master = null;
    this.#effects = null;
    this.#music = null;
    this.#voice = null;
    this.#echo = null;
    if (context !== null && typeof context.close === 'function') {
      void context.close().catch(() => undefined);
    }
  }

  /**
   * True if a sound started now will be heard now. The click that starts the
   * audio wants its own sound, and the browser takes a moment to get going:
   * for that moment a sound may be handed over early. Never for longer, or a
   * browser that stays silent would play everything at once when it wakes.
   */
  #ready(context: AudioContext): boolean {
    if (context.state === 'running') return true;
    return context.state === 'suspended' && !this.#hidden && Date.now() - this.#askedAt < 400;
  }

  #bufferOf(name: SoundName, context: AudioContext): AudioBuffer {
    const made = this.#buffers.get(name);
    if (made !== undefined) return made;
    // A long mellow sound is built at half the detail. The browser stretches it back as it plays.
    const rate = rateFor(name, context.sampleRate);
    const buffer = this.#bufferFrom(context, buildSound(name, rate), rate);
    this.#buffers.set(name, buffer);
    return buffer;
  }

  #bufferFrom(context: AudioContext, samples: Float32Array, rate: number): AudioBuffer {
    const buffer = context.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    return buffer;
  }

  #build(): void {
    const context = this.#make();
    if (context === null) {
      this.#broken = true;
      return;
    }
    const master = context.createGain();
    // Many sounds at once must not crackle: the limiter holds the loudest moments down.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    master.connect(limiter);
    limiter.connect(context.destination);

    const effects = context.createGain();
    const music = context.createGain();
    const voice = context.createGain();
    effects.connect(master);
    music.connect(master);
    voice.connect(master);

    const echo = context.createConvolver();
    echo.buffer = echoOf(context);
    const echoIn = context.createGain();
    const echoOut = context.createGain();
    echoOut.gain.value = 0.9;
    echoIn.connect(echo);
    echo.connect(echoOut);
    echoOut.connect(master);
    const effectsSend = context.createGain();
    effectsSend.gain.value = EFFECTS_ECHO;
    effects.connect(effectsSend);
    effectsSend.connect(echoIn);

    this.#context = context;
    this.#master = master;
    this.#effects = effects;
    this.#music = music;
    this.#voice = voice;
    this.#echo = echoIn;
    // Set initial gain instantaneously so starting muted never bleeds a transient.
    this.#applyLevels(0);
  }

  #applyLevels(glide = 0.03): void {
    const context = this.#context;
    if (context === null) return;
    const levels = this.#levels;
    const now = context.currentTime;
    // A short glide, so that dragging a slider does not click.
    const set = (node: GainNode | null, value: number): void => {
      // A level that is not a number is left as it was: the browser would throw on it.
      if (!Number.isFinite(value) || node === null) return;
      if (glide <= 0) {
        node.gain.value = value;
        node.gain.setValueAtTime(value, now);
      } else {
        node.gain.setTargetAtTime(value, now, glide);
      }
    };
    // The ear hears loudness in steps, not in a line: half a slider should sound half as loud.
    set(this.#master, levels.muted ? 0 : levels.master ** 2);
    set(this.#effects, levels.effects ** 2 * (this.#ducked ? EFFECTS_UNDER_VOICE : 1));
    set(this.#music, levels.music ** 2 * (this.#ducked ? MUSIC_UNDER_VOICE : 1));
    set(this.#voice, levels.voice ** 2);
  }
}
