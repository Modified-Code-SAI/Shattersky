/**
 * The game's sound and music, behind one small door.
 *
 * The game tells this file three things: what happened (`onEvent`), what the
 * player is looking at (`frame`), and how loud they want it (`setLevels`).
 * Everything else is in here: which sound goes with which event (`cues.ts`),
 * the sounds themselves (`sounds.ts`), the music (`score.ts`, `music.ts`) and
 * the browser's audio (`engine.ts`).
 *
 * Nothing in here can stop the game. With no audio, before the first click,
 * or with the page hidden, every call does nothing and returns.
 */
import type { DataIndex } from '@shattersky/data';
import type { SimEvent, WorldView } from '@shattersky/protocol';
import { Vector3, type Camera } from 'three';
import { Ambience, type Air } from './ambience.ts';
import { calloutFor, type BattleCallout } from './callouts.ts';
import { cuesFor, type Place } from './cues.ts';
import { SoundEngine, type SoundReport } from './engine.ts';
import type { LineId } from './lines.ts';
import { MusicPlayer } from './music.ts';
import type { Mood } from './score.ts';
import type { SoundName } from './sounds.ts';
import { linesFor } from './speech.ts';
import { VoicePlayer, type Caption } from './voice.ts';

export type { SoundReport } from './engine.ts';
export type { LineId } from './lines.ts';
export type { SoundName } from './sounds.ts';
export type { Caption } from './voice.ts';
export { bossCallout, type BattleCallout } from './callouts.ts';

/** The part of the player's settings that is about sound. Each volume runs from 0 to 1. */
export interface SoundSettings {
  readonly volume: number;
  readonly musicVolume: number;
  readonly effectsVolume: number;
  readonly voiceVolume: number;
  readonly muted: boolean;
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
  callout?(callout: BattleCallout): void;
  dispose?(): void;
}

/** At this distance from the camera, in tiles, a sound is at its full level. Further off it fades. */
const NEAR = 24;
/** However far the camera pulls back, the island is never quieter than this. */
const FAR_FLOOR = 0.32;
/** How far to one side a sound at the edge of the screen is heard. 1 would be one speaker only. */
const PAN_WIDTH = 0.6;
/** The raid that plays behind the main menu is heard from a distance. */
const MENU_DUCK = 0.3;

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

export class GameAudio implements GameSounds {
  readonly #engine: SoundEngine;
  readonly #music: MusicPlayer;
  readonly #ambience: Ambience;
  readonly #voice: VoicePlayer;
  readonly #data: DataIndex;
  readonly #spot = new Vector3();
  #settings: SoundSettings = {
    volume: 0.8,
    musicVolume: 0.6,
    effectsVolume: 0.8,
    voiceVolume: 0.9,
    muted: false,
  };
  #panel: string | null = null;
  #seenPanel = false;
  #onCaption: ((caption: Caption | null) => void) | null = null;
  #captionOwner: 'voice' | 'callout' | null = null;
  #calloutClearTimer: ReturnType<typeof setTimeout> | null = null;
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

  /** Gives the interface its clicks: every button, tab and choice under `root`. */
  attachInterface(root: HTMLElement): void {
    this.#uiListeners?.abort();
    const controller = new AbortController();
    this.#uiListeners = controller;
    const { signal } = controller;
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
    });
  }

  /** Speaks one voice line, as if the game had called for it. For tests and for trying a line out. */
  say(line: LineId): void {
    this.#clearCalloutTimer();
    this.#voice.say({ lines: [line], weight: 3 });
  }

  #clearCalloutTimer(): void {
    if (this.#calloutClearTimer !== null) {
      clearTimeout(this.#calloutClearTimer);
      this.#calloutClearTimer = null;
    }
  }

  /** Plays one of the interface's own sounds. */
  ui(sound: SoundName): void {
    this.#engine.play(sound);
  }

  /** Displays a Paragon or Boss Commander callout subtitle with a subtle herald chime. */
  callout(callout: BattleCallout): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.#lastCalloutAt < 2200 && callout.speaker !== 'bossCommander') return;
    this.#lastCalloutAt = now;
    this.#clearCalloutTimer();
    this.#captionOwner = 'callout';
    this.#onCaption?.({ speaker: 'announcer', text: callout.text });
    this.#calloutClearTimer = setTimeout(() => {
      this.#calloutClearTimer = null;
      if (this.#captionOwner === 'callout') {
        this.#captionOwner = null;
        this.#onCaption?.(null);
      }
    }, callout.durationSec * 1000);
    this.#playHeraldChime(callout.pitchHz);
  }

  #playHeraldChime(pitchHz: number): void {
    const context = this.#engine.context;
    const bus = this.#engine.voiceBus;
    if (context === null || bus === null || context.state !== 'running') return;
    if (this.#settings.muted || this.#settings.voiceVolume <= 0) return;
    try {
      const t0 = context.currentTime;
      const osc = context.createOscillator();
      const harm = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'triangle';
      harm.type = 'sine';
      osc.frequency.setValueAtTime(pitchHz, t0);
      osc.frequency.exponentialRampToValueAtTime(pitchHz * 1.25, t0 + 0.14);
      harm.frequency.setValueAtTime(pitchHz * 1.5, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.11, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
      osc.connect(gain);
      harm.connect(gain);
      gain.connect(bus);
      osc.start(t0);
      harm.start(t0);
      osc.stop(t0 + 0.36);
      harm.stop(t0 + 0.36);
      osc.onended = () => {
        osc.disconnect();
        harm.disconnect();
        gain.disconnect();
      };
    } catch {
      // Audio chimes never interrupt play.
    }
  }

  onEvent(event: SimEvent, scene: Scene): void {
    try {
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
      const duck = scene.screen === 'menu' ? MENU_DUCK : 1;
      for (const cue of cues) {
        const heard = cue.at === null ? null : this.#hear(cue.at, scene.camera);
        this.#engine.play(cue.sound, {
          gain: cue.gain * duck * (heard?.gain ?? 1),
          pan: heard?.pan ?? 0,
          delay: cue.delay,
        });
      }
    } catch {
      // A sound that cannot be worked out is left out. The game plays on.
    }
  }

  frame(scene: Scene): void {
    try {
      if (this.#seenPanel && scene.panel !== this.#panel) {
        this.ui(scene.panel === null ? 'uiClose' : 'uiOpen');
      }
      this.#panel = scene.panel;
      this.#seenPanel = true;
      const mood = moodOf(scene);
      const silent = this.#settings.muted || this.#settings.musicVolume <= 0;
      this.#music.setMood(silent ? null : mood);
      this.#music.setHero(heroOf(scene));
      this.#music.frame();
      this.#ambience.frame(airOf(mood, scene.camera.position.y));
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
      wind: this.#ambience.running,
      voices: this.#voice.ready,
      spoken: this.#voice.said,
    };
  }

  /** How loud and how far to one side a place on the island is heard, from where the camera is. */
  #hear(place: Place, camera: Camera): { gain: number; pan: number } {
    const spot = this.#spot.set(place.x, place.y, place.z);
    const distance = camera.position.distanceTo(spot);
    // Transform into camera view space (+x right, +y up, -z forward) so sounds behind the camera never invert left/right.
    spot.applyMatrix4(camera.matrixWorldInverse);
    const horiz = Math.hypot(spot.x, spot.z);
    const panUnit = horiz > 1e-4 && Number.isFinite(horiz) ? spot.x / horiz : 0;
    const behind = spot.z > 0;
    const near = Math.max(FAR_FLOOR, Math.min(1, NEAR / Math.max(NEAR, distance)));
    return { gain: near * (behind ? 0.7 : 1), pan: panUnit * PAN_WIDTH };
  }
}
