/**
 * The player's own settings: keys, camera feel, interface size, sound. They live in
 * the browser's local storage, so they survive closing the tab but stay on
 * this machine. Account-wide settings come with accounts.
 */
import {
  DEFAULT_MATCH_MINUTES,
  MAX_MATCH_MINUTES,
  MIN_MATCH_MINUTES,
  clampMatchMinutes,
} from '@shattersky/protocol';
import { sanitiseBindings } from './input/bindings.ts';
import { DEFAULT_PARAGON, isParagonId, type ParagonId } from './paragons.ts';
import type { QualityName } from './stage.ts';

export interface Settings {
  bindings: Record<string, string[]>;
  /** Pan when the pointer rests against an edge of the window. */
  edgePan: boolean;
  /** Multipliers on the camera's speeds. 1 is the default feel. */
  panSpeed: number;
  rotateSpeed: number;
  zoomSpeed: number;
  /** Size of the interface's text and panels. 1 is the default. */
  uiScale: number;
  quality: QualityName;
  /** Show the technical readout: renderer, tick, checksum. */
  showReadout: boolean;
  /** How loud everything is, the music, the sound effects, ambience and the voices. 0 is silent, 1 is full. */
  volume: number;
  musicVolume: number;
  effectsVolume: number;
  ambienceVolume: number;
  voiceVolume: number;
  /** Show the words of every voice line while it is spoken. */
  subtitles: boolean;
  /** Scale factor for voice subtitles (0.8..1.6). */
  subtitleScale: number;
  /** Colourblind-safe palette preset for team colours and tactical indicators. */
  colorblindMode: ColorblindMode;
  /** Stronger panel edges, text contrast, and focus outlines. */
  highContrast: boolean;
  /** Silences everything, and keeps the volumes as they were. */
  muted: boolean;
  /** How well the computer's Wardens play in a match on this machine. */
  rivals: RivalLevel;
  /**
   * Selected match time limit in whole minutes (3 to 60) for local and newly
   * created online matches. If nobody reaches the Renown goal first, the
   * match ends when this time runs out and declares a winner.
   */
  matchMinutes: number;
  /**
   * Show the live in-game tutorial in every mode: what to click, arrows,
   * highlights and plain-English guidance. On by default.
   */
  guide: boolean;
  /** Read tutorial instructions aloud using the browser's speech synthesis. */
  readAloud: boolean;
  /** Subtle camera shake on heavy combat impacts, topples, and Sky-Drop landings. */
  screenShake: boolean;
  /** Show 3D-projected floating combat damage, healing, and loot telemetry. */
  combatNumbers: boolean;
  /** Enable cinematic Paragon ultimate FOV pulses, gilded edge aura, and solo hitstop. */
  cinematicEffects: boolean;
  /** Which Paragon hero leads the player's stronghold and raids. */
  paragon: ParagonId;
  /** Camera vertical field of view in degrees (32..62, default 42). */
  fovDeg: number;
  /** Atmospheric fog & darkness relief (0 = standard painterly depth, 1 = maximum clarity). */
  fogRelief: number;
  /** Reduces bright combat flashes, FOV pulses, and camera shake for visual comfort. */
  reducedMotion: boolean;
  /** Preferred AI Rival personality in local matches ('auto' assigns distinct traits per seat). */
  rivalPersonality: RivalPersonalityChoice;
}

export const COLORBLIND_MODES = ['none', 'deuteranopia', 'protanopia', 'tritanopia'] as const;
export type ColorblindMode = (typeof COLORBLIND_MODES)[number];

/**
 * How well the computer's Wardens play. `practice` is a rival that follows a
 * script. The other three are the levels of the bots in `@shattersky/balance`.
 */
export const RIVAL_LEVELS = ['practice', 'novice', 'veteran', 'master'] as const;
export type RivalLevel = (typeof RIVAL_LEVELS)[number];

export const RIVAL_PERSONALITY_CHOICES = ['auto', 'rusher', 'architect', 'combo'] as const;
export type RivalPersonalityChoice = (typeof RIVAL_PERSONALITY_CHOICES)[number];

export const SPEED_RANGE = { min: 0.4, max: 2.5, step: 0.1 } as const;
export const UI_SCALE_RANGE = { min: 0.8, max: 1.6, step: 0.05 } as const;
export const SUBTITLE_SCALE_RANGE = { min: 0.8, max: 1.6, step: 0.1 } as const;
export const VOLUME_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const FOV_RANGE = { min: 32, max: 62, step: 1 } as const;
export const FOG_RELIEF_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const MATCH_MINUTES_RANGE = {
  min: MIN_MATCH_MINUTES,
  max: MAX_MATCH_MINUTES,
  step: 1,
} as const;

const STORAGE_KEY = 'shattersky.settings.v1';
const QUALITIES: readonly string[] = ['auto', 'ultra', 'high', 'medium', 'low'];

/** Reads an explicit `?quality=` URL override when valid, otherwise falls back to saved settings. */
export function qualityFromQuery(query: URLSearchParams, fallback: QualityName): QualityName {
  const value = query.get('quality');
  return value !== null && QUALITIES.includes(value) ? (value as QualityName) : fallback;
}

/** The part of the browser's storage this file needs. Tests pass their own. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function defaultSettings(): Settings {
  return {
    bindings: sanitiseBindings(null),
    edgePan: true,
    panSpeed: 1,
    rotateSpeed: 1,
    zoomSpeed: 1,
    uiScale: 1,
    quality: 'auto',
    showReadout: false,
    volume: 0.8,
    musicVolume: 0.6,
    effectsVolume: 0.8,
    ambienceVolume: 0.75,
    voiceVolume: 0.9,
    subtitles: true,
    subtitleScale: 1,
    colorblindMode: 'none',
    highContrast: false,
    muted: false,
    rivals: 'novice',
    matchMinutes: DEFAULT_MATCH_MINUTES,
    guide: true,
    readAloud: false,
    screenShake: true,
    combatNumbers: true,
    cinematicEffects: true,
    paragon: DEFAULT_PARAGON,
    fovDeg: 42,
    fogRelief: 0,
    reducedMotion: false,
    rivalPersonality: 'auto',
  };
}

function numberIn(value: unknown, range: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

/** Turns whatever was saved into a full, sane set of settings. */
export function sanitiseSettings(saved: unknown): Settings {
  const settings = defaultSettings();
  if (typeof saved !== 'object' || saved === null) return settings;
  const record = saved as Record<string, unknown>;
  settings.bindings = sanitiseBindings(record.bindings);
  if (typeof record.edgePan === 'boolean') settings.edgePan = record.edgePan;
  settings.panSpeed = numberIn(record.panSpeed, SPEED_RANGE, settings.panSpeed);
  settings.rotateSpeed = numberIn(record.rotateSpeed, SPEED_RANGE, settings.rotateSpeed);
  settings.zoomSpeed = numberIn(record.zoomSpeed, SPEED_RANGE, settings.zoomSpeed);
  settings.uiScale = numberIn(record.uiScale, UI_SCALE_RANGE, settings.uiScale);
  if (typeof record.quality === 'string' && QUALITIES.includes(record.quality)) {
    settings.quality = record.quality as QualityName;
  }
  if (typeof record.showReadout === 'boolean') settings.showReadout = record.showReadout;
  settings.volume = numberIn(record.volume, VOLUME_RANGE, settings.volume);
  settings.musicVolume = numberIn(record.musicVolume, VOLUME_RANGE, settings.musicVolume);
  settings.effectsVolume = numberIn(record.effectsVolume, VOLUME_RANGE, settings.effectsVolume);
  settings.ambienceVolume = numberIn(record.ambienceVolume, VOLUME_RANGE, settings.ambienceVolume);
  settings.voiceVolume = numberIn(record.voiceVolume, VOLUME_RANGE, settings.voiceVolume);
  if (typeof record.subtitles === 'boolean') settings.subtitles = record.subtitles;
  settings.subtitleScale = numberIn(
    record.subtitleScale,
    SUBTITLE_SCALE_RANGE,
    settings.subtitleScale,
  );
  const cb = COLORBLIND_MODES.find((mode) => mode === record.colorblindMode);
  if (cb !== undefined) settings.colorblindMode = cb;
  if (typeof record.highContrast === 'boolean') settings.highContrast = record.highContrast;
  if (typeof record.muted === 'boolean') settings.muted = record.muted;
  const rivals = RIVAL_LEVELS.find((level) => level === record.rivals);
  if (rivals !== undefined) settings.rivals = rivals;
  if (typeof record.matchMinutes === 'number' && Number.isFinite(record.matchMinutes)) {
    settings.matchMinutes = clampMatchMinutes(record.matchMinutes);
  }
  if (typeof record.guide === 'boolean') settings.guide = record.guide;
  if (typeof record.readAloud === 'boolean') settings.readAloud = record.readAloud;
  if (typeof record.screenShake === 'boolean') settings.screenShake = record.screenShake;
  if (typeof record.combatNumbers === 'boolean') settings.combatNumbers = record.combatNumbers;
  if (typeof record.cinematicEffects === 'boolean') {
    settings.cinematicEffects = record.cinematicEffects;
  }
  if (isParagonId(record.paragon)) settings.paragon = record.paragon;
  settings.fovDeg = Math.round(numberIn(record.fovDeg, FOV_RANGE, settings.fovDeg));
  settings.fogRelief = numberIn(record.fogRelief, FOG_RELIEF_RANGE, settings.fogRelief);
  if (typeof record.reducedMotion === 'boolean') settings.reducedMotion = record.reducedMotion;
  const personality = RIVAL_PERSONALITY_CHOICES.find(
    (choice) => choice === record.rivalPersonality,
  );
  if (personality !== undefined) settings.rivalPersonality = personality;
  return settings;
}

/** Reads the saved settings. A browser that refuses storage simply gets the defaults. */
export function loadSettings(store: KeyValueStore | null): Settings {
  if (store === null) return defaultSettings();
  try {
    const text = store.getItem(STORAGE_KEY);
    return sanitiseSettings(text === null ? null : (JSON.parse(text) as unknown));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(store: KeyValueStore | null, settings: Settings): void {
  if (store === null) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private windows and full disks refuse to save. The game carries on.
  }
}

/** The browser's storage, or null where it is switched off. */
export function browserStore(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The storage that lasts as long as the tab does, or null where it is switched off. */
export function tabStore(): KeyValueStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
