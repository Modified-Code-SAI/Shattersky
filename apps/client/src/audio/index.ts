/**
 * The game's sound and music, behind one small door.
 *
 * The game tells this file three things: what happened (`onEvent`), what the
 * player is looking at (`frame`), and how loud they want it (`setLevels`).
 * Everything else is in here: which sound goes with which event (`cues.ts`),
 * the sounds themselves (`sounds.ts`), the music (`score.ts`, `music.ts`),
 * biome ambience (`ambience.ts`), and the browser's audio (`engine.ts`).
 *
 * Nothing in here can stop the game. With no audio, before the first click,
 * or with the page hidden, every call does nothing and returns.
 */
import type { DataIndex } from '@shattersky/data';
import type { SimEvent, WorldView } from '@shattersky/protocol';
import { Vector3, type Camera } from 'three';
import { Ambience, type Air, type Biome } from './ambience.ts';
import { calloutFor, heraldMotifFor, type BattleCallout } from './callouts.ts';
import { cuesFor, type Place } from './cues.ts';
import { SoundEngine, type SoundReport } from './engine.ts';
import { dopplerRate, listenerPoseFromCamera, offscreenDirection } from './hrtf.ts';
import type { LineId } from './lines.ts';
import { MusicPlayer, type StingerKind } from './music.ts';
import type { BossPhase, Mood } from './score.ts';
import type { SoundName } from './sounds.ts';
import { linesFor } from './speech.ts';
import { VoicePlayer, type Caption } from './voice.ts';

export type { Air, Biome } from './ambience.ts';
export type { SoundReport } from './engine.ts';
export {
  antiFatigueJitter,
  dopplerRate,
  HrtfPannerPool,
  listenerPoseFromCamera,
  offscreenDirection,
  syncAudioListener,
  type AntiFatigueProfile,
  type HrtfPoolConfig,
  type ListenerPose,
  type OffscreenDirection,
  type Vec3Like,
} from './hrtf.ts';
export type { LineId } from './lines.ts';
export type { StingerKind } from './music.ts';
export type { BossPhase } from './score.ts';
export type { SoundName } from './sounds.ts';
export type { Caption, CaptionSpeaker } from './voice.ts';
export {
  bossCallout,
  heraldMotifFor,
  type BattleCallout,
  type HeraldMotif,
  type HeraldNote,
} from './callouts.ts';

/** The part of the player's settings that is about sound. Each volume runs from 0 to 1. */
export interface SoundSettings {
  readonly volume: number;
  readonly musicVolume: number;
  readonly effectsVolume: number;
  readonly voiceVolume: number;
  readonly muted: boolean;
  /** Optional independent ambience bus volume (0..1). */
  readonly ambienceVolume?: number;
}

/** What the player is looking at this frame. */
export interface Scene {
  readonly world: WorldView;
  /** The seat of the player at this screen. */
  readonly localPlayer: number;
  /** The island on screen. */
  readonly island: number;
  readonly screen: 'menu' | 'raid' | 'build' | 'aid' | 'replay';
  /** The window that is open over the game. Null when there is none. */
  readonly panel: string | null;
  readonly camera: Camera;
}

/** What the game asks of its sound. The game holds this, never the engine behind it. */
export interface GameSounds {
  setLevels(settings: SoundSettings): void;
  onEvent(event: SimEvent, scene: Scene): void;
  frame(scene: Scene): void;
  ui?(name: SoundName): void;
  hoverUi?(): void;
  playHoverUi?(): void;
  playDrawerUi?(open?: boolean): void;
  callout?(callout: BattleCallout): void;
  playStinger?(kind: StingerKind): void;
  setBiome?(biome: Biome): void;
  setAmbienceVolume?(level: number): void;
  triggerThunder?(intensity?: number): void;
  playRubbleSettle?(place?: Place | null, intensity?: number, camera?: Camera): void;
  playStreakTick?(streak: number): void;
  setDangerIntensity?(intensity: number): void;
  dispose?(): void;
}

/** At this distance from the camera, in tiles, a sound is at its full level. Further off it fades. */
const NEAR = 24;
/** Distance past NEAR at which air absorption and distant sky echo reach full intensity. */
const FAR_SPAN = 46;
/** However far the camera pulls back, the island is never quieter than this. */
const FAR_FLOOR = 0.32;
/** How far to one side a sound at the edge of the screen is heard. 1 would be one speaker only. */
const PAN_WIDTH = 0.6;
/** The raid that plays behind the main menu is heard from a distance. */
const MENU_DUCK = 0.3;
/** Simulation runs at 20 ticks per second. */
const TICKS_PER_SECOND = 20;

/**
 * The music for a moment of play: calm at home, tense while a scout is over
 * an island the player cares about, full during an assault, and Starfall for
 * the last minutes of a match.
 */
export function moodOf(scene: Pick<Scene, 'world' | 'localPlayer' | 'island' | 'screen'>): Mood {
  if (scene.screen === 'menu') return 'menu';
  const { world, localPlayer } = scene;
  let scouting = false;
  let fighting = false;
  for (const raid of world.raids) {
    if (raid.phase === 'ended') continue;
    const mine = raid.defender === localPlayer || raid.attackers.includes(localPlayer);
    if (!mine && raid.island !== scene.island) continue;
    if (raid.phase === 'assault') fighting = true;
    else scouting = true;
  }
  if (world.match.phase === 'starfall') return 'starfall';
  if (fighting) return 'assault';
  if (scouting) return 'tense';
  return 'calm';
}

/**
 * The Paragon fighting on the island on screen, whoever's it is: the first by
 * id. Null when there is none. The music plays its theme in the fight.
 */
export function heroOf(scene: Pick<Scene, 'world' | 'island'>): string | null {
  for (const unit of scene.world.units) {
    if (unit.kind === 'paragon' && unit.island === scene.island) return unit.type;
  }
  return null;
}

/**
 * Highest active Boss Titan phase (`1 | 2 | 3`, or `0` when no living boss is
 * on the viewed island or while on the title screen). Drives 3-phase musical
 * escalation in `MusicPlayer` / `score.ts`.
 */
export function bossPhaseOf(scene: Pick<Scene, 'world' | 'island' | 'screen'>): BossPhase {
  if (scene.screen === 'menu') return 0;
  const bosses = scene.world.bosses;
  if (bosses === undefined || bosses.length === 0) return 0;
  let highest: BossPhase = 0;
  for (const boss of bosses) {
    if (boss.defeated || boss.hp <= 0) continue;
    if (boss.island !== scene.island) continue;
    if (boss.phase > highest) highest = boss.phase;
  }
  return highest;
}

/** How much wind each kind of moment has. A battle is loud enough without it. */
const WIND: Readonly<Record<Mood, number>> = {
  menu: 0.55,
  calm: 1,
  tense: 0.85,
  assault: 0.5,
  starfall: 0.6,
};
/** The camera's height, in tiles, at which the wind is at its fullest. Lower down there is shelter. */
const WINDY_HEIGHT = 50;

/**
 * The air for a moment of play: the wind rises with the camera and falls
 * back under a battle, and the birds sing only while the island is at peace.
 */
export function airOf(mood: Mood, cameraHeight: number): Air {
  const height = Math.max(0, Math.min(1, (cameraHeight - 10) / (WINDY_HEIGHT - 10)));
  return { wind: WIND[mood] * (0.7 + 0.3 * height), life: mood === 'calm' };
}

/** The sound a click on a part of the interface makes. Null for a part that makes none. */
export function clickSound(element: {
  readonly tagName: string;
  readonly className: string;
  getAttribute(name: string): string | null;
}): SoundName | null {
  const tag = element.tagName.toLowerCase();
  if (tag === 'select' || tag === 'input') return null; // They speak when their value changes.
  if (element.getAttribute('role') === 'tab' || element.getAttribute('aria-pressed') !== null) {
    return 'uiSelect';
  }
  if (/\bprimary\b/.test(element.className)) return 'uiConfirm';
  return 'uiClick';
}

/** Climax combat sounds that punch through the mix with brief sidechain ducking. */
function impactDuckFor(
  sound: SoundName,
  distance: number | undefined,
): { readonly strength: number; readonly holdMs: number } | null {
  if (sound === 'collapseHeart' || sound === 'impactSkyfall') {
    return { strength: 0.3, holdMs: 220 };
  }
  if (sound === 'bossShift' || sound === 'comboBlast') {
    return { strength: 0.28, holdMs: 210 };
  }
  if (
    sound === 'powerSlam' ||
    sound === 'powerTitan' ||
    sound === 'powerSkyfall' ||
    sound === 'thunderclap' ||
    sound === 'landingParagon' ||
    sound === 'powerDawnbreak' ||
    sound === 'powerTempest'
  ) {
    return { strength: 0.24, holdMs: 170 };
  }
  if (
    sound === 'bossIntro' ||
    sound === 'perfectWard' ||
    sound === 'worldEvent' ||
    sound === 'ascended' ||
    sound === 'sigil2' ||
    sound === 'sigil3' ||
    sound === 'victory'
  ) {
    return { strength: 0.22, holdMs: 170 };
  }
  if (
    (sound === 'collapse' ||
      sound === 'explosion' ||
      sound === 'impactStarRain' ||
      sound === 'rimCrumble') &&
    (distance ?? 0) < 0.45
  ) {
    return { strength: 0.16, holdMs: 120 };
  }
  return null;
}

const STINGER_SOUNDS: Readonly<Record<StingerKind, SoundName>> = {
  bossIntro: 'bossIntro',
  bossPhaseShift: 'bossShift',
  sigil1: 'sigil1',
  sigil2: 'sigil2',
  sigil3: 'sigil3',
  ascended: 'ascended',
  collapseHeart: 'collapseHeart',
  victory: 'victory',
  defeat: 'raidOver',
  chestOpen: 'chestOpen',
  legendaryDrop: 'legendaryDrop',
  forgeUpgrade: 'forgeUpgrade',
  dialogueTick: 'dialogueTick',
};

export class GameAudio implements GameSounds {
  readonly #engine: SoundEngine;
  readonly #music: MusicPlayer;
  readonly #ambience: Ambience;
  readonly #voice: VoicePlayer;
  readonly #data: DataIndex;
  readonly #spot = new Vector3();
  readonly #sunlanceFocus = new Map<number, { count: number; lastTick: number }>();
  #settings: SoundSettings = {
    volume: 0.8,
    musicVolume: 0.6,
    effectsVolume: 0.8,
    voiceVolume: 0.9,
    muted: false,
  };
  #panel: string | null = null;
  #seenPanel = false;
  #manualDanger = 0;
  #onCaption: ((caption: Caption | null) => void) | null = null;
  #captionOwner: 'voice' | 'callout' | null = null;
  #calloutClearTimer: ReturnType<typeof setTimeout> | null = null;
  #calloutDuckTimer: ReturnType<typeof setTimeout> | null = null;
  #lastCalloutAt = 0;
  #calloutTurn = 0;
  #listeners: AbortController | null = null;
  #uiListeners: AbortController | null = null;

  constructor(data: DataIndex, engine: SoundEngine = new SoundEngine()) {
    this.#data = data;
    this.#engine = engine;
    this.#music = new MusicPlayer(engine);
    this.#ambience = new Ambience(engine);
    this.#voice = new VoicePlayer(engine);
    this.#voice.onCaption = (caption) => {
      if (caption !== null) {
        this.#clearCalloutTimer();
        this.#captionOwner = 'voice';
        this.#onCaption?.(caption);
      } else if (this.#captionOwner === 'voice') {
        this.#captionOwner = null;
        this.#onCaption?.(null);
      }
    };
  }

  /** Told the words of each voice line as it starts, and `null` when it ends. */
  set onCaption(listener: ((caption: Caption | null) => void) | null) {
    this.#onCaption = listener;
  }

  /**
   * Starts listening for the player's first click or key, which is when a
   * browser lets sound begin, and for the page being hidden.
   */
  attach(page: Window): void {
    this.#listeners?.abort();
    const controller = new AbortController();
    this.#listeners = controller;
    const { signal } = controller;
    const gestures = ['pointerdown', 'keydown', 'touchend', 'click'] as const;
    const unlock = (): void => {
      this.#engine.unlock();
      if (!this.#engine.running) return;
      for (const gesture of gestures) page.removeEventListener(gesture, unlock, true);
    };
    for (const gesture of gestures)
      page.addEventListener(gesture, unlock, { capture: true, signal });
    page.document.addEventListener(
      'visibilitychange',
      () => {
        this.#engine.setHidden(page.document.hidden);
      },
      { signal },
    );
  }

  /** Gives the interface its clicks and hover ticks: every button, tab and choice under `root`. */
  attachInterface(root: HTMLElement): void {
    this.#uiListeners?.abort();
    const controller = new AbortController();
    this.#uiListeners = controller;
    const { signal } = controller;
    let lastHovered: Element | null = null;
    root.addEventListener(
      'click',
      (event) => {
        if (!(event.target instanceof Element)) return;
        const element = event.target.closest('button, [role="tab"], select, input, a');
        if (element === null) return;
        const sound = clickSound(element);
        if (sound !== null) this.ui(sound);
      },
      { signal },
    );
    root.addEventListener(
      'pointerover',
      (event) => {
        if (!(event.target instanceof Element)) return;
        const element = event.target.closest('button, [role="tab"]');
        if (element === lastHovered) return;
        lastHovered = element;
        if (element !== null && !(element as HTMLButtonElement).disabled) {
          this.hoverUi();
        }
      },
      { signal },
    );
    // A slider let go, a box ticked, a choice made from a list.
    root.addEventListener(
      'change',
      (event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
          this.ui('uiSelect');
        }
      },
      { signal },
    );
  }

  dispose(): void {
    this.#listeners?.abort();
    this.#listeners = null;
    this.#uiListeners?.abort();
    this.#uiListeners = null;
    this.#clearCalloutTimer();
    this.#captionOwner = null;
    this.#sunlanceFocus.clear();
    this.#voice.dispose();
    this.#music.dispose();
    this.#ambience.dispose();
    this.#engine.dispose();
  }

  setLevels(settings: SoundSettings): void {
    this.#settings = settings;
    this.#engine.setLevels({
      master: settings.volume,
      music: settings.musicVolume,
      effects: settings.effectsVolume,
      voice: settings.voiceVolume,
      muted: settings.muted,
      ...(settings.ambienceVolume === undefined ? {} : { ambience: settings.ambienceVolume }),
    });
  }

  /** Sets the island biome for both ambience soundscape and modal musical color. */
  setBiome(biome: Biome): void {
    this.#ambience.setBiome(biome);
    this.#music.setBiome(biome);
  }

  /** Independent gain control (0..1) for the ambience bus. */
  setAmbienceVolume(level: number): void {
    this.#engine.setAmbienceGain(level);
  }

  /** Triggers a distant rolling thunder rumble (ideal for Stormpeak lightning hooks). */
  triggerThunder(intensity = 1): void {
    this.#ambience.triggerThunder(intensity);
  }

  /** Plays a soft stone rubble bounce/settle foley cue, optionally 3D HRTF spatialized. */
  playRubbleSettle(place: Place | null = null, intensity = 1, camera?: Camera): void {
    const safeIntensity = Number.isFinite(intensity) ? Math.max(0.15, Math.min(1.2, intensity)) : 1;
    const heard = place !== null && camera !== undefined ? this.#hear(place, camera) : null;
    if (camera !== undefined) {
      this.#engine.syncListener(listenerPoseFromCamera(camera));
    }
    this.#engine.play('rubbleBounce', {
      gain: safeIntensity,
      spatialGain: heard?.gain,
      position: place ?? undefined,
      pan: heard?.pan ?? 0,
      distance: heard?.distance,
    });
  }

  /** Plays a crisp pitch-escalating combo/loot chime on the dry UI bus. */
  playStreakTick(streak: number): void {
    const step = Number.isFinite(streak) ? Math.max(0, Math.min(12, Math.round(streak) - 1)) : 0;
    this.#engine.play('streakTick', {
      bus: 'ui',
      rate: 2 ** (step / 12),
    });
  }

  /** Sets explicit musical danger/urgency intensity (0..1) for wounded Starheart / final countdowns. */
  setDangerIntensity(intensity: number): void {
    if (!Number.isFinite(intensity)) return;
    this.#manualDanger = Math.max(0, Math.min(1, intensity));
    this.#music.setDangerIntensity(this.#manualDanger);
  }

  /**
   * Plays a dramatic musical stinger (Boss Encounter Intro, Boss Phase Shift,
   * Sigil 1-3, Ascension, Starheart Collapse, Victory, or Defeat) and
   * coordinates a quantized orchestral response in the live score.
   */
  playStinger(kind: StingerKind): void {
    if (this.#settings.muted) return;
    const sound = STINGER_SOUNDS[kind];
    const duck =
      kind === 'collapseHeart' || kind === 'bossIntro' || kind === 'bossPhaseShift'
        ? { strength: 0.28, holdMs: 240 }
        : { strength: 0.22, holdMs: 180 };
    this.#engine.impactDuck(duck.strength, duck.holdMs);
    this.#engine.play(sound, { echo: 0.24 });
    if (this.#settings.musicVolume > 0) {
      this.#music.triggerStinger(kind);
    }
  }

  /** Speaks one voice line, as if the game had called for it. For tests and for trying a line out. */
  say(line: LineId): void {
    this.#clearCalloutTimer();
    this.#voice.say({ lines: [line], weight: 3 });
    this.#voice.frame();
  }

  #clearCalloutTimer(): void {
    if (this.#calloutClearTimer !== null) {
      clearTimeout(this.#calloutClearTimer);
      this.#calloutClearTimer = null;
    }
    if (this.#calloutDuckTimer !== null) {
      clearTimeout(this.#calloutDuckTimer);
      this.#calloutDuckTimer = null;
      if (!this.#voice.speaking) this.#engine.duck(false);
    }
  }

  /** Plays one of the interface's own sounds on the completely dry UI bus. */
  ui(sound: SoundName): void {
    this.#engine.play(sound, { bus: 'ui' });
  }

  /** Plays an ultra-soft brushed-brass hover tick on the completely dry UI bus. */
  hoverUi(): void {
    this.#engine.play('uiHover', { bus: 'ui' });
  }

  /** Optional alias for `hoverUi()` matching `playDrawerUi()` on `GameSounds`. */
  playHoverUi(): void {
    this.hoverUi();
  }

  /** Plays a crisp slate-brass slide foley cue on the completely dry UI bus (zero echo/ducking). */
  playDrawerUi(open = true): void {
    this.#engine.play('uiDrawer', {
      bus: 'ui',
      rate: open ? 1.04 : 0.92,
    });
  }

  /**
   * Displays a Paragon or Boss Commander callout subtitle with a distinct
   * multi-note heroic herald motif, accurate speaker attribution, and brief VO ducking.
   */
  callout(callout: BattleCallout): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.#lastCalloutAt < 2200 && callout.speaker !== 'bossCommander') return;
    this.#lastCalloutAt = now;
    this.#clearCalloutTimer();
    this.#captionOwner = 'callout';
    // Avoid duplicating "Paragon Name: " when consumers prepend `data.paragon(speaker).name`.
    const isParagon = this.#data.paragon(callout.speaker) !== undefined;
    const prefix = `${callout.speakerName}: `;
    const captionText =
      isParagon && callout.text.startsWith(prefix)
        ? callout.text.slice(prefix.length)
        : callout.text;
    this.#onCaption?.({ speaker: callout.speaker, text: captionText });
    this.#calloutClearTimer = setTimeout(() => {
      this.#calloutClearTimer = null;
      if (this.#captionOwner === 'callout') {
        this.#captionOwner = null;
        this.#onCaption?.(null);
      }
    }, callout.durationSec * 1000);
    this.#playHeraldMotif(callout);
  }

  #playHeraldMotif(callout: BattleCallout): void {
    const context = this.#engine.context;
    const bus = this.#engine.voiceBus;
    if (context === null || bus === null || context.state !== 'running') return;
    if (this.#settings.muted || this.#settings.voiceVolume <= 0) return;
    let filter: BiquadFilterNode | null = null;
    const formantNodes: AudioNode[] = [];
    try {
      const motif = heraldMotifFor(callout);
      if (motif.notes.length === 0) return;
      const maxHz = Math.max(400, context.sampleRate * 0.45);
      const clampHz = (hz: number, fallback: number): number => {
        const safe = Number.isFinite(hz) ? hz : fallback;
        return Math.max(40, Math.min(maxHz, safe));
      };

      const t0 = context.currentTime;
      filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = clampHz(motif.filterHz, 1550);
      filter.Q.value = 0.7;
      filter.connect(bus);

      // Parallel vocal-formant resonance filters give Boss Commanders & fallback motifs rich choral character.
      if (motif.formants !== undefined) {
        const [f1, f2] = motif.formants;
        for (const [freq, level, fallback] of [
          [f1, 0.34, 480],
          [f2, 0.22, 1180],
        ] as const) {
          const band = context.createBiquadFilter();
          band.type = 'bandpass';
          band.frequency.value = clampHz(freq, fallback);
          band.Q.value = 3.2;
          const formantGain = context.createGain();
          formantGain.gain.value = level;
          band.connect(formantGain);
          formantGain.connect(bus);
          formantNodes.push(band, formantGain);
        }
      }

      const safeDisconnect = (node: AudioNode | null): void => {
        if (node === null) return;
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      };
      const activeFilter = filter;
      let maxEnd = 0;
      let remaining = 0;
      const onVoiceDone = (): void => {
        remaining -= 1;
        if (remaining <= 0) {
          safeDisconnect(activeFilter);
          for (const node of formantNodes) safeDisconnect(node);
        }
      };

      for (const note of motif.notes) {
        const delaySec = Number.isFinite(note.delaySec) ? Math.max(0, note.delaySec) : 0;
        const durationSec = Number.isFinite(note.durationSec)
          ? Math.max(0.02, note.durationSec)
          : 0.2;
        const start = t0 + delaySec;
        const end = start + durationSec;
        if (delaySec + durationSec > maxEnd) {
          maxEnd = delaySec + durationSec;
        }
        const gain = context.createGain();
        const peakGain = Number.isFinite(note.gain)
          ? Math.max(0.001, Math.min(1, note.gain))
          : 0.08;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.025, durationSec * 0.2));
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        gain.connect(activeFilter);
        for (let i = 0; i < formantNodes.length; i += 2) {
          gain.connect(formantNodes[i]!);
        }

        const baseHz = clampHz(note.hz, 146.83);
        const osc = context.createOscillator();
        osc.type = note.wave;
        osc.frequency.setValueAtTime(baseHz, start);
        osc.connect(gain);

        const extraNodes: AudioNode[] = [];
        const addHarmonic = (ratio: number, wave: OscillatorType, level: number): void => {
          const harm = context.createOscillator();
          harm.type = wave;
          harm.frequency.setValueAtTime(clampHz(baseHz * ratio, baseHz), start);
          const harmGain = context.createGain();
          harmGain.gain.value = level;
          harm.connect(harmGain);
          harmGain.connect(gain);
          harm.start(start);
          harm.stop(end + 0.02);
          extraNodes.push(harm, harmGain);
        };

        if (note.overtone !== undefined) {
          addHarmonic(note.overtone, 'sine', 0.28);
        }
        if (note.subOvertone !== undefined) {
          addHarmonic(note.subOvertone, 'triangle', 0.26);
        }

        remaining += 1;
        osc.onended = () => {
          safeDisconnect(osc);
          for (const node of extraNodes) safeDisconnect(node);
          safeDisconnect(gain);
          onVoiceDone();
        };
        osc.start(start);
        osc.stop(end + 0.02);
      }

      // Briefly duck music & background effects during the herald motif so it reads clearly.
      this.#engine.duck(true);
      const duckMs = Math.max(450, Math.round((maxEnd + 0.2) * 1000));
      this.#calloutDuckTimer = setTimeout(() => {
        this.#calloutDuckTimer = null;
        if (!this.#voice.speaking) this.#engine.duck(false);
      }, duckMs);
    } catch {
      try {
        filter?.disconnect();
      } catch {
        // Already disconnected.
      }
      for (const node of formantNodes) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      }
      // Audio chimes never interrupt play.
    }
  }

  onEvent(event: SimEvent, scene: Scene): void {
    try {
      // Cancel pending delayed windups if the caster died, was thrown/stunned, or the tower fell.
      if (event.type === 'unitDied' || event.type === 'unitKnockedBack') {
        this.#engine.cancelTag(`caster:${event.unit}`);
      } else if (event.type === 'structureDestroyed') {
        this.#engine.cancelTag(`structure:${event.structure}`);
      }

      // Coordinate live musical phase-shift stinger & Boss phase update on Boss Titan shifts.
      if (
        event.type === 'bossPhaseShift' &&
        event.island === scene.island &&
        scene.screen !== 'menu'
      ) {
        this.#music.setBossPhase(bossPhaseOf(scene));
        if (!this.#settings.muted && this.#settings.musicVolume > 0) {
          this.#music.triggerStinger('bossPhaseShift');
        }
      }

      const hearer = {
        world: scene.world,
        localPlayer: scene.localPlayer,
        island: scene.island,
        data: this.#data,
      };
      // The raid behind the main menu is nobody's own: no one speaks of it.
      if (scene.screen !== 'menu') {
        const spoken = linesFor(event, hearer);
        if (spoken !== null) {
          this.#clearCalloutTimer();
          this.#voice.say(spoken);
        } else {
          const callout = calloutFor(event, hearer, this.#calloutTurn);
          if (callout !== null) {
            this.#calloutTurn += 1;
            this.callout(callout);
          }
        }
      }
      const cues = cuesFor(event, hearer);
      if (cues.length === 0) return;

      this.#engine.syncListener(listenerPoseFromCamera(scene.camera));

      // Track consecutive Sunlance focus beam ticks per structure so pitch & intensity ramp smoothly.
      let sunlanceRamp: { readonly rate: number; readonly gain: number } | null = null;
      if (event.type === 'projectileFired' && event.visual === 'sunlanceBeam') {
        const prev = this.#sunlanceFocus.get(event.source);
        const count =
          prev !== undefined && event.tick - prev.lastTick <= TICKS_PER_SECOND
            ? Math.min(10, prev.count + 1)
            : 0;
        this.#sunlanceFocus.set(event.source, { count, lastTick: event.tick });
        sunlanceRamp = {
          rate: 0.94 + count * 0.054,
          gain: 0.86 + count * 0.042,
        };
      }

      const duck = scene.screen === 'menu' ? MENU_DUCK : 1;
      for (const cue of cues) {
        if (cue.bus === 'ui') {
          this.#engine.play(cue.sound, {
            bus: 'ui',
            gain: cue.gain,
            delay: cue.delay,
            rate: cue.rate,
            tag: cue.tag,
          });
          continue;
        }

        const heard = cue.at === null ? null : this.#hear(cue.at, scene.camera);
        const baseRate =
          sunlanceRamp !== null && cue.sound === 'shotSunlance'
            ? Math.max(cue.rate ?? 0.94, sunlanceRamp.rate)
            : cue.rate;
        const doppler =
          cue.at !== null && cue.velocity !== undefined
            ? dopplerRate(cue.at, cue.velocity, scene.camera.position)
            : 1;
        const rate = doppler === 1 ? baseRate : (baseRate ?? 1) * doppler;
        const cueGain =
          sunlanceRamp !== null && cue.sound === 'shotSunlance'
            ? Math.max(cue.gain, sunlanceRamp.gain)
            : cue.gain;

        if (scene.screen !== 'menu') {
          const impact = impactDuckFor(cue.sound, heard?.distance);
          if (impact !== null && cue.delay === 0) {
            this.#engine.impactDuck(impact.strength, impact.holdMs);
          }
        }

        this.#engine.play(cue.sound, {
          gain: cueGain * duck,
          spatialGain: heard?.gain,
          position: cue.at ?? undefined,
          pan: heard?.pan ?? 0,
          delay: cue.delay,
          rate,
          distance: heard?.distance,
          tag: cue.tag,
        });

        // Directional stereo off-screen raid/world-event alert when an urgent event fires outside view.
        if (scene.screen !== 'menu' && cue.urgent === true && cue.at !== null) {
          const dir = offscreenDirection(cue.at, scene.camera);
          if (dir.offscreen) {
            this.#engine.play('offscreenAlert', {
              pan: dir.pan,
              gain: 0.9,
              echo: 0.14,
            });
          }
        }
      }
    } catch {
      // A sound that cannot be worked out is left out. The game plays on.
    }
  }

  frame(scene: Scene): void {
    try {
      this.#engine.syncListener(listenerPoseFromCamera(scene.camera));
      if (this.#seenPanel && scene.panel !== this.#panel) {
        this.ui(scene.panel === null ? 'uiClose' : 'uiOpen');
      }
      this.#panel = scene.panel;
      this.#seenPanel = true;
      const mood = moodOf(scene);
      const silent = this.#settings.muted || this.#settings.musicVolume <= 0;
      this.#music.setMood(silent ? null : mood);
      this.#music.setHero(heroOf(scene));
      this.#music.setBossPhase(bossPhaseOf(scene));
      this.#music.setDangerIntensity(Math.max(this.#manualDanger, this.#dangerOf(scene, mood)));
      this.#music.frame();

      const baseAir = airOf(mood, scene.camera.position.y);
      const worldHums = this.#worldHumsOf(scene, mood);
      this.#ambience.frame({
        ...baseAir,
        starheartFocus: worldHums.starheartFocus,
        waterFocus: worldHums.waterFocus,
      });
      this.#voice.frame();
      // One thing is built at a time, so that no frame is held up: the instruments first.
      if (!this.#music.building) {
        if (!this.#engine.warmed) this.#engine.warm();
        else this.#engine.builder.retireIfIdle();
      }
    } catch {
      // As above.
    }
  }

  report(): SoundReport {
    return {
      ...this.#engine.report(),
      notes: this.#music.notes,
      mood: this.#music.mood,
      hero: this.#music.hero,
      bossPhase: this.#music.bossPhase,
      wind: this.#ambience.running,
      voices: this.#voice.ready,
      spoken: this.#voice.said,
    };
  }

  /**
   * Computes automatic urgency intensity (0..1) when the Starheart is critically
   * wounded (< 35% HP) or an active raid has under 15 seconds remaining.
   */
  #dangerOf(scene: Scene, mood: Mood): number {
    if (mood === 'menu' || mood === 'calm') return 0;
    let danger = 0;
    const { world, localPlayer, island } = scene;
    for (const raid of world.raids) {
      if (raid.phase !== 'assault') continue;
      const mine = raid.defender === localPlayer || raid.attackers.includes(localPlayer);
      if (!mine && raid.island !== island) continue;
      if (
        typeof world.tick === 'number' &&
        raid.phaseEndsTick !== null &&
        typeof raid.phaseEndsTick === 'number'
      ) {
        const secsLeft = (raid.phaseEndsTick - world.tick) / TICKS_PER_SECOND;
        if (secsLeft >= 0 && secsLeft < 15) {
          danger = Math.max(danger, 0.4 + 0.6 * (1 - secsLeft / 15));
        }
      }
    }
    for (const structure of world.structures) {
      if (structure.island !== island || structure.state === 'destroyed') continue;
      if (this.#data.structure(structure.type)?.category !== 'core') continue;
      if (structure.maxHp > 0 && structure.hp > 0) {
        const ratio = structure.hp / structure.maxHp;
        if (ratio < 0.35) {
          danger = Math.max(danger, 0.35 + 0.65 * (1 - ratio / 0.35));
        }
      }
    }
    return danger;
  }

  /** Computes Starheart crystalline hum & waterfall-brook murmur factors when calm/building. */
  #worldHumsOf(
    scene: Scene,
    mood: Mood,
  ): { readonly starheartFocus: number; readonly waterFocus: number } {
    if (mood !== 'calm' && mood !== 'menu') {
      return { starheartFocus: 0, waterFocus: 0 };
    }
    let sx = 22;
    let sz = 22;
    for (const structure of scene.world.structures) {
      if (structure.island !== scene.island || structure.state === 'destroyed') continue;
      if (this.#data.structure(structure.type)?.category === 'core') {
        sx = structure.tile.tx + 1.5;
        sz = structure.tile.ty + 1.5;
        break;
      }
    }
    const dist = scene.camera.position.distanceTo(this.#spot.set(sx, 2, sz));
    const starheartFocus = Math.max(0, Math.min(1, (48 - dist) / 34));
    const waterFocus = Math.max(0, Math.min(1, (38 - scene.camera.position.y) / 26)) * 0.85;
    return { starheartFocus, waterFocus };
  }

  /** How loud, how far to one side, and how distant a place on the island is heard from the camera. */
  #hear(place: Place, camera: Camera): { gain: number; pan: number; distance: number } {
    const spot = this.#spot.set(place.x, place.y, place.z);
    const rawDistance = camera.position.distanceTo(spot);
    // Transform into camera view space (+x right, +y up, -z forward) so sounds behind the camera never invert left/right.
    spot.applyMatrix4(camera.matrixWorldInverse);
    const horiz = Math.hypot(spot.x, spot.z);
    const panUnit = horiz > 1e-4 && Number.isFinite(horiz) ? spot.x / horiz : 0;
    const behind = spot.z > 0;
    const near = Math.max(FAR_FLOOR, Math.min(1, NEAR / Math.max(NEAR, rawDistance)));
    const distance = Math.max(0, Math.min(1, (rawDistance - NEAR) / FAR_SPAN));
    return { gain: near * (behind ? 0.7 : 1), pan: panUnit * PAN_WIDTH, distance };
  }
}
