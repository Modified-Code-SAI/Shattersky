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
 *   effects ──┐ (ducked by VO & climax impacts; distant shots send to echo)
 *   climax ───┤ (priority-1 hits punch through impact ducking)
 *   music ────┼─► master ─► limiter ─► speakers
 *   voice ────┤
 *   ui ───────┤ (completely dry: zero echo send, zero ducking)
 *   ambience ─┤ (independent gain, zero sky convolver mud)
 *   echo ─────┘
 */
import { BUILDS_AT_ONCE, SampleBuilder } from './builder.ts';
import { dice } from './dsp.ts';
import {
  antiFatigueJitter,
  HrtfPannerPool,
  syncAudioListener,
  type ListenerPose,
  type Vec3Like,
} from './hrtf.ts';
import {
  buildSound,
  priorityOf,
  rateFor,
  SOUNDS,
  type SoundName,
  type SoundPriority,
  variantCount,
  warmOrder,
} from './sounds.ts';

export interface Levels {
  /** Everything, from 0 to 1. */
  readonly master: number;
  readonly music: number;
  readonly effects: number;
  readonly voice: number;
  readonly muted: boolean;
  /** Optional independent ambience volume (0..1). Defaults to effects when omitted. */
  readonly ambience?: number;
}

export type SoundBus = 'effects' | 'ui' | 'ambience';

export interface PlayOptions {
  /** Louder or softer than the sound's own level. 1 leaves it alone. */
  readonly gain?: number;
  /** Where it is between the speakers: -1 is left, 1 is right. Used on stereo fallback & 2D pings. */
  readonly pan?: number;
  /** Optional 3D world position for pooled WebAudio HRTF spatialization (effects bus). */
  readonly position?: Vec3Like;
  /**
   * Optional 2D distance/rear attenuation multiplier applied only when falling back to
   * stereo panning (skipped when a 3D HRTF `PannerNode` handles inverse rolloff natively).
   */
  readonly spatialGain?: number;
  /** Higher or lower. 1 leaves it alone. */
  readonly rate?: number;
  /** Seconds from now. */
  readonly delay?: number;
  /**
   * Normalized distance from the camera (0 = close & crisp, 1 = far edge of island).
   * Drives low-pass air absorption and distance-scaled sky reverb send.
   */
  readonly distance?: number;
  /** Target mix bus. Defaults to `'effects'`. */
  readonly bus?: SoundBus;
  /** Explicit echo send override (0..1). Ignored on `'ui'` bus (always dry). */
  readonly echo?: number;
  /** Optional tag for cancelling scheduled windup/cast audio via `cancelTag`. */
  readonly tag?: string;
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
  /** True when pooled 3D HRTF spatialization is active on the current AudioContext. */
  readonly hrtf?: boolean;
  /** Highest active Boss Titan phase driving musical escalation (0 = no boss, 1..3 = phase). */
  readonly bossPhase?: number;
}

/** The most sounds at once. Past this, quiet low-priority ones drop; past HARD_MAX_VOICES, lower priorities are stolen. */
const MAX_VOICES = 28;
const HARD_MAX_VOICES = 48;
/** Default echo send for non-spatial signals (horns, sigils) on the effects bus. */
const SIGNAL_ECHO = 0.12;
/** While a voice speaks, the music, effects, and ambience step back to this share of themselves. */
const MUSIC_UNDER_VOICE = 0.5;
const EFFECTS_UNDER_VOICE = 0.8;
const AMBIENCE_UNDER_VOICE = 0.65;
/** Air absorption rolloff bounds: crisp 18 kHz up close, warm 2.5 kHz at max distance. */
const AIR_NEAR_HZ = 18000;
const AIR_FAR_HZ = 2500;
/** Rolling window (seconds) for detecting rapid repeated combat impacts for anti-fatigue EQ/pitch jitter. */
const ANTI_FATIGUE_WINDOW_SEC = 0.45;
const ANTI_FATIGUE_MAX_HISTORY = 10;

interface ActiveVoice {
  readonly id: number;
  readonly priority: SoundPriority;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly tag: string | undefined;
  readonly stop: (now: number) => void;
  readonly cleanup: () => void;
}

type ContextMaker = () => AudioContext | null;

function browserContext(): AudioContext | null {
  const make =
    (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return make === undefined ? null : new make({ latencyHint: 'interactive' });
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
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

function initialWarmList(): [SoundName, number][] {
  const entries: [SoundName, number][] = [];
  for (const name of warmOrder()) {
    const count = variantCount(name);
    for (let v = 0; v < count; v += 1) {
      entries.push([name, v]);
    }
  }
  return entries.reverse();
}

export class SoundEngine {
  readonly #make: ContextMaker;
  readonly #roll = dice(7);
  readonly #buffers = new Map<string, AudioBuffer>();
  readonly #last = new Map<SoundName, number>();
  readonly #variantTurn = new Map<SoundName, number>();
  readonly #recentImpactTimes = new Map<SoundName, number[]>();
  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #effects: GainNode | null = null;
  #music: GainNode | null = null;
  #voice: GainNode | null = null;
  #ui: GainNode | null = null;
  #ambience: GainNode | null = null;
  #climax: GainNode | null = null;
  #echo: AudioNode | null = null;
  #hrtf: HrtfPannerPool | null = null;
  #levels: Levels = { master: 0.8, music: 0.6, effects: 0.8, voice: 0.9, muted: false };
  #ambienceGain = 1;
  #ducked = false;
  #impactDuckStrength = 0;
  #impactDuckTimer: ReturnType<typeof setTimeout> | null = null;
  #activeVoices: ActiveVoice[] = [];
  #nextVoiceId = 1;
  #played = 0;
  #dropped = 0;
  #stolen = 0;
  #broken = false;
  /** When the audio was last asked to start, by the machine's clock in milliseconds. */
  #askedAt = Number.NEGATIVE_INFINITY;
  #hidden = false;
  #toWarm: [SoundName, number][] = initialWarmList();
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

  /** Dedicated dry UI bus: straight to master, zero echo send, zero VO/combat ducking. */
  get uiBus(): GainNode | null {
    return this.#ui;
  }

  /** Dedicated ambience bus: independent gain control, routed to master without convolver mud. */
  get ambienceBus(): GainNode | null {
    return this.#ambience;
  }

  /** Where anything that wants an echo sends a share of itself. */
  get echo(): AudioNode | null {
    return this.#echo;
  }

  get running(): boolean {
    return this.#context?.state === 'running';
  }

  /** True when the active AudioContext supports pooled 3D HRTF `PannerNode` positioning. */
  get hrtfSupported(): boolean {
    return this.#hrtf?.supported === true;
  }

  /** Number of pooled 3D HRTF `PannerNode` instances currently in use by active voices. */
  get hrtfPoolInUse(): number {
    return this.#hrtf?.inUse ?? 0;
  }

  /** Number of idle 3D HRTF `PannerNode` instances ready in the pool for zero-alloc reuse. */
  get hrtfPoolAvailable(): number {
    return this.#hrtf?.available ?? 0;
  }

  /** Syncs WebAudio's `AudioListener` to the current 3D camera position and orientation. */
  syncListener(pose: ListenerPose): void {
    const context = this.#context;
    if (context === null) return;
    syncAudioListener(context, pose);
  }

  /** Number of currently active voices tracked by the mixer. */
  get activeVoiceCount(): number {
    const context = this.#context;
    if (context !== null) this.#pruneFinished(context.currentTime);
    return this.#activeVoices.length;
  }

  /** Number of lower-priority voices stolen so higher-priority climax sounds could play. */
  get stolenCount(): number {
    return this.#stolen;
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

  /** Independent gain control (0..1) for the ambience bus. */
  setAmbienceGain(gain: number): void {
    if (!Number.isFinite(gain)) return;
    this.#ambienceGain = clamp01(gain);
    this.#applyLevels(0.05);
  }

  /** Makes room for a voice: the music, effects, and ambience step back while `on`, and come back after. */
  duck(on: boolean): void {
    if (this.#ducked === on) return;
    this.#ducked = on;
    this.#applyLevels(0.12);
  }

  /**
   * Brief combat impact sidechain ducking: climax explosions momentarily dip
   * music, ambience, and background effects by 20–30% for 120–220ms so big
   * hits punch cleanly through the mix.
   */
  impactDuck(strength = 0.25, holdMs = 170): void {
    if (this.#context === null || !this.#ready(this.#context)) return;
    if (!Number.isFinite(strength) || strength <= 0) return;
    const clampedStrength = Math.min(0.45, Math.max(0, strength));
    const clampedHold = Math.min(350, Math.max(80, Number.isFinite(holdMs) ? holdMs : 170));
    this.#impactDuckStrength = Math.max(this.#impactDuckStrength, clampedStrength);
    this.#applyLevels(0.012);
    if (this.#impactDuckTimer !== null) {
      clearTimeout(this.#impactDuckTimer);
    }
    this.#impactDuckTimer = setTimeout(() => {
      this.#impactDuckTimer = null;
      this.#impactDuckStrength = 0;
      this.#applyLevels(0.14);
    }, clampedHold);
  }

  /**
   * Cancels any scheduled or playing voices matching `tag` (e.g., a Paragon
   * windup boom whose caster died or was stunned before impact).
   */
  cancelTag(tag: string): number {
    const context = this.#context;
    const now = context?.currentTime ?? 0;
    let cancelled = 0;
    const remaining: ActiveVoice[] = [];
    for (const voice of this.#activeVoices) {
      if (voice.tag === tag) {
        voice.stop(now);
        cancelled += 1;
      } else {
        remaining.push(voice);
      }
    }
    this.#activeVoices = remaining;
    return cancelled;
  }

  /** Plays a sound effect. Safe to call at any time, as often as the game likes. */
  play(name: SoundName, options: PlayOptions = {}): void {
    const context = this.#context;
    const busKind: SoundBus = options.bus ?? 'effects';
    const targetBus = this.#busFor(busKind, priorityOf(name));
    if (context === null || targetBus === null || !this.#ready(context)) {
      this.#dropped += 1;
      return;
    }
    const def = SOUNDS[name];
    const priority = priorityOf(name);
    const now = context.currentTime;
    this.#pruneFinished(now);
    const start = now + Math.max(0, options.delay ?? 0);
    const last = this.#last.get(name);
    if (last !== undefined && Math.abs(start - last) < def.gap) {
      this.#dropped += 1;
      return;
    }
    const baseGain = def.level * (options.gain ?? 1);
    if (baseGain <= 0.001) {
      this.#dropped += 1;
      return;
    }
    if (
      busKind !== 'ui' &&
      this.#activeVoices.length >= MAX_VOICES &&
      priority === 3 &&
      def.level < 0.5
    ) {
      this.#dropped += 1;
      return;
    }
    if (this.#activeVoices.length >= HARD_MAX_VOICES) {
      const stolen = this.#stealLowerPriority(priority, now);
      if (!stolen) {
        this.#dropped += 1;
        return;
      }
    }
    let panner3d: PannerNode | null = null;
    try {
      if (busKind === 'effects' && options.position !== undefined && this.#hrtf !== null) {
        panner3d = this.#hrtf.acquire(options.position, start);
      }
      const gain = baseGain * (panner3d === null ? (options.spatialGain ?? 1) : 1);
      if (gain <= 0.001) {
        if (panner3d !== null) this.#hrtf?.release(panner3d);
        this.#dropped += 1;
        return;
      }

      const source = context.createBufferSource();
      const buffer = this.#bufferOf(name, context);
      source.buffer = buffer;

      const recentHits = busKind === 'effects' ? this.#countRecentHits(name, start) : 0;
      const fatigue =
        recentHits > 0 ? antiFatigueJitter(recentHits, this.#roll(), this.#roll()) : null;
      const wander = def.vary === 0 ? 1 : 1 + (this.#roll() * 2 - 1) * def.vary;
      const playbackRate = Math.max(
        0.25,
        Math.min(4, (options.rate ?? 1) * wander * (fatigue?.pitchScale ?? 1)),
      );
      source.playbackRate.value = playbackRate;

      const volume = context.createGain();
      volume.gain.value = gain;
      const nodes: AudioNode[] = [volume];
      let head: AudioNode = source;

      // Subtle anti-fatigue presence-band EQ softening on rapid repeated combat impacts (never on UI).
      if (
        fatigue !== null &&
        Math.abs(fatigue.eqGainDb) >= 0.25 &&
        typeof context.createBiquadFilter === 'function'
      ) {
        const eq = context.createBiquadFilter();
        eq.type = 'peaking';
        eq.Q.value = 1.1;
        eq.frequency.value = Math.min(
          Math.max(400, context.sampleRate * 0.45),
          fatigue.eqFrequencyHz,
        );
        if (eq.gain !== undefined) eq.gain.value = fatigue.eqGainDb;
        head.connect(eq);
        head = eq;
        nodes.push(eq);
      }

      // Distance-based low-pass air absorption on spatialized effects (never on dry UI).
      const dist = options.distance === undefined ? undefined : clamp01(options.distance);
      if (
        busKind === 'effects' &&
        dist !== undefined &&
        dist > 0.05 &&
        typeof context.createBiquadFilter === 'function'
      ) {
        const air = context.createBiquadFilter();
        air.type = 'lowpass';
        air.Q.value = 0.6;
        air.frequency.value = AIR_NEAR_HZ * (AIR_FAR_HZ / AIR_NEAR_HZ) ** dist;
        head.connect(air);
        head = air;
        nodes.push(air);
      }

      head.connect(volume);
      let out: AudioNode = volume;
      if (panner3d !== null) {
        volume.connect(panner3d);
        out = panner3d;
      } else {
        const pan = options.pan ?? 0;
        if (pan !== 0 && typeof context.createStereoPanner === 'function') {
          const panner = context.createStereoPanner();
          panner.pan.value = Math.max(-1, Math.min(1, pan));
          volume.connect(panner);
          out = panner;
          nodes.push(panner);
        }
      }
      out.connect(targetBus);

      // Distance-scaled reverb send: close hits stay punchy & dry, distant shots carry airy sky reverb.
      // UI bus has ZERO reverb send; ambience bus skips convolver unless explicitly requested.
      const echoNode = this.#echo;
      if (echoNode !== null && busKind !== 'ui') {
        const echoAmount =
          options.echo !== undefined
            ? clamp01(options.echo)
            : busKind === 'ambience'
              ? 0
              : dist !== undefined
                ? dist > 0.06
                  ? 0.02 + 0.3 * dist
                  : 0
                : SIGNAL_ECHO;
        if (echoAmount > 0.005) {
          const send = context.createGain();
          send.gain.value = echoAmount;
          out.connect(send);
          send.connect(echoNode);
          nodes.push(send);
        }
      }

      const voiceId = this.#nextVoiceId;
      this.#nextVoiceId += 1;
      const duration =
        typeof buffer.duration === 'number' &&
        Number.isFinite(buffer.duration) &&
        buffer.duration > 0
          ? buffer.duration / playbackRate
          : 0.4;
      const endsAt = start + duration + 0.05;
      const acquiredPanner = panner3d;
      let cleaned = false;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        this.#removeVoice(voiceId);
        try {
          source.disconnect();
        } catch {
          // Already disconnected.
        }
        for (const node of nodes) {
          try {
            node.disconnect();
          } catch {
            // Already disconnected.
          }
        }
        if (acquiredPanner !== null) {
          this.#hrtf?.release(acquiredPanner);
        }
      };

      const stopVoice = (stopAt: number): void => {
        if (cleaned) return;
        try {
          if (start > stopAt) {
            // Scheduled in the future (e.g., windup boom): stop immediately before it begins.
            volume.gain.value = 0;
            source.stop(stopAt);
          } else {
            // Already sounding: tiny click-free fade out.
            volume.gain.setTargetAtTime(0, stopAt, 0.005);
            source.stop(stopAt + 0.025);
          }
        } catch {
          // Already stopped.
        }
        cleanup();
      };

      source.onended = cleanup;
      source.start(start);
      this.#activeVoices.push({
        id: voiceId,
        priority: busKind === 'ui' ? 2 : priority,
        startedAt: start,
        endsAt,
        tag: options.tag,
        stop: stopVoice,
        cleanup,
      });
      if (last === undefined || start > last) this.#last.set(name, start);
      if (busKind === 'effects') this.#recordRecentHit(name, start);
      this.#played += 1;
    } catch {
      if (panner3d !== null) this.#hrtf?.release(panner3d);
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
      let next = this.#toWarm.pop();
      // A sound that was played before its turn is built already.
      while (next !== undefined && this.#buffers.has(this.#keyOf(next[0], next[1]))) {
        next = this.#toWarm.pop();
      }
      if (next === undefined) return;
      this.#warmOne(context, next[0], next[1]);
      // Built here on the page: that is enough for one frame.
      room = this.#builder.background ? room - 1 : 0;
    }
  }

  #warmOne(context: AudioContext, name: SoundName, variant: number): void {
    const rate = rateFor(name, context.sampleRate);
    const key = this.#keyOf(name, variant);
    this.#warming += 1;
    const job =
      variant === 0
        ? ({ kind: 'sound', name, rate } as const)
        : ({ kind: 'sound', name, rate, variant } as const);
    this.#builder.build(job, (samples) => {
      this.#warming -= 1;
      if (!this.#buffers.has(key)) {
        try {
          this.#buffers.set(
            key,
            this.#bufferFrom(context, samples ?? buildSound(name, rate, variant), rate),
          );
        } catch {
          // It will be tried again when it is played.
        }
      }
      // The worker answered: on to the next.
      if (samples !== null) this.warm();
    });
  }

  /** True once every sound (and variant) is built. */
  get warmed(): boolean {
    return this.#toWarm.length === 0 && this.#warming === 0;
  }

  report(): Pick<SoundReport, 'state' | 'played' | 'dropped' | 'built' | 'background' | 'hrtf'> {
    const state = this.#context?.state;
    return {
      state: state === 'running' ? 'running' : state === 'suspended' ? 'suspended' : 'off',
      played: this.#played,
      dropped: this.#dropped,
      built: this.#buffers.size,
      background: this.#builder.background,
      hrtf: this.hrtfSupported,
    };
  }

  /** Releases the synthesis worker, audio nodes, and underlying AudioContext. */
  dispose(): void {
    if (this.#impactDuckTimer !== null) {
      clearTimeout(this.#impactDuckTimer);
      this.#impactDuckTimer = null;
    }
    this.#impactDuckStrength = 0;
    const voices = this.#activeVoices;
    this.#activeVoices = [];
    for (const voice of voices) voice.cleanup();
    this.#recentImpactTimes.clear();
    this.#hrtf?.dispose();
    this.#hrtf = null;
    this.#builder.dispose();
    const context = this.#context;
    this.#context = null;
    this.#master?.disconnect();
    this.#effects?.disconnect();
    this.#music?.disconnect();
    this.#voice?.disconnect();
    this.#ui?.disconnect();
    this.#ambience?.disconnect();
    this.#climax?.disconnect();
    this.#echo?.disconnect();
    this.#master = null;
    this.#effects = null;
    this.#music = null;
    this.#voice = null;
    this.#ui = null;
    this.#ambience = null;
    this.#climax = null;
    this.#echo = null;
    if (context !== null && typeof context.close === 'function') {
      void context.close().catch(() => undefined);
    }
  }

  #busFor(bus: SoundBus, priority: SoundPriority): GainNode | null {
    if (bus === 'ui') return this.#ui;
    if (bus === 'ambience') return this.#ambience;
    return priority === 1 ? (this.#climax ?? this.#effects) : this.#effects;
  }

  #countRecentHits(name: SoundName, now: number): number {
    const history = this.#recentImpactTimes.get(name);
    if (history === undefined || history.length === 0) return 0;
    const cutoff = now - ANTI_FATIGUE_WINDOW_SEC;
    let count = 0;
    for (const t of history) {
      if (t >= cutoff && t <= now + 0.05) count += 1;
    }
    return count;
  }

  #recordRecentHit(name: SoundName, now: number): void {
    const cutoff = now - ANTI_FATIGUE_WINDOW_SEC;
    const existing = this.#recentImpactTimes.get(name);
    if (existing === undefined) {
      this.#recentImpactTimes.set(name, [now]);
      return;
    }
    const kept = existing.filter((t) => t >= cutoff && t <= now + 0.05);
    kept.push(now);
    if (kept.length > ANTI_FATIGUE_MAX_HISTORY) {
      kept.splice(0, kept.length - ANTI_FATIGUE_MAX_HISTORY);
    }
    this.#recentImpactTimes.set(name, kept);
  }

  #pruneFinished(now: number): void {
    if (this.#activeVoices.length === 0) return;
    const expired: ActiveVoice[] = [];
    for (const voice of this.#activeVoices) {
      if (voice.endsAt <= now) expired.push(voice);
    }
    if (expired.length === 0) return;
    for (const voice of expired) voice.cleanup();
  }

  #removeVoice(id: number): void {
    const index = this.#activeVoices.findIndex((voice) => voice.id === id);
    if (index >= 0) this.#activeVoices.splice(index, 1);
  }

  /** Steals the oldest strictly lower-priority voice when at HARD_MAX_VOICES. */
  #stealLowerPriority(incomingPriority: SoundPriority, now: number): boolean {
    let victimIndex = -1;
    for (let i = 0; i < this.#activeVoices.length; i += 1) {
      const candidate = this.#activeVoices[i]!;
      if (candidate.priority <= incomingPriority) continue;
      if (victimIndex < 0) {
        victimIndex = i;
        continue;
      }
      const best = this.#activeVoices[victimIndex]!;
      if (
        candidate.priority > best.priority ||
        (candidate.priority === best.priority && candidate.startedAt < best.startedAt)
      ) {
        victimIndex = i;
      }
    }
    if (victimIndex < 0) return false;
    const [victim] = this.#activeVoices.splice(victimIndex, 1);
    victim?.stop(now);
    this.#stolen += 1;
    return true;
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

  #keyOf(name: SoundName, variant: number): string {
    return `${name}:${variant}`;
  }

  #pickVariant(name: SoundName): number {
    const count = variantCount(name);
    if (count <= 1) return 0;
    const prev = this.#variantTurn.get(name);
    const step = prev === undefined ? 0 : 1 + Math.floor(this.#roll() * (count - 1));
    const next = prev === undefined ? 0 : (prev + step) % count;
    this.#variantTurn.set(name, next);
    return next;
  }

  #bufferOf(name: SoundName, context: AudioContext): AudioBuffer {
    const variant = this.#pickVariant(name);
    const key = this.#keyOf(name, variant);
    const made = this.#buffers.get(key);
    if (made !== undefined) return made;
    // A long mellow sound is built at half the detail. The browser stretches it back as it plays.
    const rate = rateFor(name, context.sampleRate);
    const buffer = this.#bufferFrom(context, buildSound(name, rate, variant), rate);
    this.#buffers.set(key, buffer);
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
    // Preserve core gain node creation order: master (0), effects (1), music (2), voice (3).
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

    // Dedicated dry UI bus: straight to master, zero echo send, zero ducking.
    const ui = context.createGain();
    ui.connect(master);

    // Dedicated ambience bus: independent gain, straight to master without convolver mud.
    const ambience = context.createGain();
    ambience.connect(master);

    // Dedicated climax bus: priority-1 impacts stay un-ducked while background ducks under them.
    const climax = context.createGain();
    climax.connect(master);

    const echo = context.createConvolver();
    echo.buffer = echoOf(context);
    const echoIn = context.createGain();
    const echoOut = context.createGain();
    echoOut.gain.value = 0.9;
    echoIn.connect(echo);
    echo.connect(echoOut);
    echoOut.connect(master);

    this.#context = context;
    this.#master = master;
    this.#effects = effects;
    this.#music = music;
    this.#voice = voice;
    this.#ui = ui;
    this.#ambience = ambience;
    this.#climax = climax;
    this.#echo = echoIn;
    this.#hrtf = new HrtfPannerPool(context);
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
    const impactBg = 1 - this.#impactDuckStrength * 0.8;
    const impactMusic = 1 - this.#impactDuckStrength;
    const effectsBase = levels.effects ** 2;
    const ambienceBase = (levels.ambience ?? levels.effects) ** 2 * this.#ambienceGain ** 2;
    // The ear hears loudness in steps, not in a line: half a slider should sound half as loud.
    set(this.#master, levels.muted ? 0 : levels.master ** 2);
    set(this.#effects, effectsBase * (this.#ducked ? EFFECTS_UNDER_VOICE : 1) * impactBg);
    set(this.#music, levels.music ** 2 * (this.#ducked ? MUSIC_UNDER_VOICE : 1) * impactMusic);
    set(this.#voice, levels.voice ** 2);
    // Dry UI bus never ducks under VO or combat impacts.
    set(this.#ui, effectsBase);
    set(this.#ambience, ambienceBase * (this.#ducked ? AMBIENCE_UNDER_VOICE : 1) * impactMusic);
    set(this.#climax, effectsBase * (this.#ducked ? EFFECTS_UNDER_VOICE : 1));
  }
}
