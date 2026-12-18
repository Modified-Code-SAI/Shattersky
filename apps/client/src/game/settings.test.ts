import { describe, expect, it } from 'vitest';
import { defaultBindings } from './input/bindings.ts';
import {
  FOG_RELIEF_RANGE,
  FOV_RANGE,
  RIVAL_PERSONALITY_CHOICES,
  SPEED_RANGE,
  UI_SCALE_RANGE,
  defaultSettings,
  loadSettings,
  qualityFromQuery,
  sanitiseSettings,
  saveSettings,
  type KeyValueStore,
} from './settings.ts';

/** A stand-in for the browser's storage. */
function memoryStore(start: Record<string, string> = {}): KeyValueStore & {
  items: Record<string, string>;
} {
  const items = { ...start };
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
    removeItem: (key) => {
      delete items[key];
    },
  };
}

describe('settings', () => {
  it('start from sensible defaults', () => {
    const settings = defaultSettings();
    expect(settings.bindings).toEqual(defaultBindings());
    expect(settings.edgePan).toBe(true);
    expect(settings.uiScale).toBe(1);
    expect(settings.quality).toBe('auto');
    expect(settings.showReadout).toBe(false);
    // A first visit meets rivals that think, at the gentlest level.
    expect(settings.rivals).toBe('novice');
    // And the guide of a first match.
    expect(settings.guide).toBe(true);
    expect(settings.combatNumbers).toBe(true);
    expect(settings.cinematicEffects).toBe(true);
    expect(settings.fovDeg).toBe(42);
    expect(settings.fogRelief).toBe(0);
    expect(settings.reducedMotion).toBe(false);
    expect(settings.rivalPersonality).toBe('auto');
  });

  it('keep the guide put away, and take nothing but yes or no for it', () => {
    expect(sanitiseSettings({ guide: false }).guide).toBe(false);
    expect(sanitiseSettings({ guide: 'no' }).guide).toBe(true);
    expect(sanitiseSettings({ readAloud: true }).readAloud).toBe(true);
    expect(sanitiseSettings({ readAloud: 'loud' }).readAloud).toBe(false);
  });

  it('clamps matchMinutes to the allowed range', () => {
    expect(defaultSettings().matchMinutes).toBe(14);
    expect(sanitiseSettings({ matchMinutes: 10 }).matchMinutes).toBe(10);
    expect(sanitiseSettings({ matchMinutes: 1 }).matchMinutes).toBe(3);
    expect(sanitiseSettings({ matchMinutes: 120 }).matchMinutes).toBe(60);
    expect(sanitiseSettings({ matchMinutes: 'forever' }).matchMinutes).toBe(14);
  });

  it('keep the level of the rivals, and take no level that is not one', () => {
    expect(sanitiseSettings({ rivals: 'master' }).rivals).toBe('master');
    expect(sanitiseSettings({ rivals: 'practice' }).rivals).toBe('practice');
    expect(sanitiseSettings({ rivals: 'godlike' }).rivals).toBe('novice');
    expect(sanitiseSettings({ rivals: 3 }).rivals).toBe('novice');
  });

  it('come back as they were saved', () => {
    const store = memoryStore();
    const settings = { ...defaultSettings(), panSpeed: 1.5, edgePan: false, uiScale: 1.2 };
    settings.bindings.panForward = ['KeyI'];
    saveSettings(store, settings);
    expect(loadSettings(store)).toEqual(settings);
  });

  it('fall back to the defaults when nothing is saved or the browser refuses', () => {
    expect(loadSettings(null)).toEqual(defaultSettings());
    expect(loadSettings(memoryStore())).toEqual(defaultSettings());
    expect(loadSettings(memoryStore({ 'shattersky.settings.v1': '{not json' }))).toEqual(
      defaultSettings(),
    );
    const refusing: KeyValueStore = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => undefined,
    };
    expect(loadSettings(refusing)).toEqual(defaultSettings());
    expect(() => saveSettings(refusing, defaultSettings())).not.toThrow();
  });

  it('honors valid ?quality= URL overrides and ignores invalid values', () => {
    expect(qualityFromQuery(new URLSearchParams('?quality=medium'), 'auto')).toBe('medium');
    expect(qualityFromQuery(new URLSearchParams('?quality=ultra'), 'low')).toBe('ultra');
    expect(qualityFromQuery(new URLSearchParams('?quality=bogus'), 'high')).toBe('high');
    expect(qualityFromQuery(new URLSearchParams(''), 'auto')).toBe('auto');
  });

  it('keep numbers inside their ranges and ignore junk', () => {
    const clean = sanitiseSettings({
      panSpeed: 99,
      rotateSpeed: -3,
      zoomSpeed: 'fast',
      uiScale: Number.NaN,
      quality: 'cinematic',
      edgePan: 'yes',
      showReadout: true,
    });
    expect(clean.panSpeed).toBe(SPEED_RANGE.max);
    expect(clean.rotateSpeed).toBe(SPEED_RANGE.min);
    expect(clean.zoomSpeed).toBe(1);
    expect(clean.uiScale).toBe(1);
    expect(clean.uiScale).toBeGreaterThanOrEqual(UI_SCALE_RANGE.min);
    expect(clean.quality).toBe('auto');
    expect(clean.edgePan).toBe(true);
    expect(clean.showReadout).toBe(true);
  });

  it('persists and sanitises combatNumbers and cinematicEffects safely', () => {
    // Missing keys from older saves default cleanly to true.
    const legacy = sanitiseSettings({ screenShake: false });
    expect(legacy.combatNumbers).toBe(true);
    expect(legacy.cinematicEffects).toBe(true);

    // Valid booleans survive round-trip persistence.
    const store = memoryStore();
    const saved = { ...defaultSettings(), combatNumbers: false, cinematicEffects: false };
    saveSettings(store, saved);
    const loaded = loadSettings(store);
    expect(loaded.combatNumbers).toBe(false);
    expect(loaded.cinematicEffects).toBe(false);

    // Corrupt values fall back safely to true.
    const corrupt = sanitiseSettings({
      combatNumbers: 'nope',
      cinematicEffects: 42,
    });
    expect(corrupt.combatNumbers).toBe(true);
    expect(corrupt.cinematicEffects).toBe(true);

    const nulled = sanitiseSettings({
      combatNumbers: null,
      cinematicEffects: null,
    });
    expect(nulled.combatNumbers).toBe(true);
    expect(nulled.cinematicEffects).toBe(true);
  });

  it('clamps, validates, and persists fovDeg, fogRelief, reducedMotion, and rivalPersonality', () => {
    // Clamping & rounding for fovDeg (32..62, default 42).
    expect(sanitiseSettings({ fovDeg: 10 }).fovDeg).toBe(FOV_RANGE.min);
    expect(sanitiseSettings({ fovDeg: 95 }).fovDeg).toBe(FOV_RANGE.max);
    expect(sanitiseSettings({ fovDeg: 51.6 }).fovDeg).toBe(52);
    expect(sanitiseSettings({ fovDeg: Number.NaN }).fovDeg).toBe(42);
    expect(sanitiseSettings({ fovDeg: 'wide' }).fovDeg).toBe(42);

    // Clamping & fallback for fogRelief (0..1, default 0).
    expect(sanitiseSettings({ fogRelief: -0.4 }).fogRelief).toBe(FOG_RELIEF_RANGE.min);
    expect(sanitiseSettings({ fogRelief: 2.5 }).fogRelief).toBe(FOG_RELIEF_RANGE.max);
    expect(sanitiseSettings({ fogRelief: 0.65 }).fogRelief).toBe(0.65);
    expect(sanitiseSettings({ fogRelief: Number.POSITIVE_INFINITY }).fogRelief).toBe(0);
    expect(sanitiseSettings({ fogRelief: null }).fogRelief).toBe(0);

    // Boolean validation for reducedMotion (default false).
    expect(sanitiseSettings({ reducedMotion: true }).reducedMotion).toBe(true);
    expect(sanitiseSettings({ reducedMotion: false }).reducedMotion).toBe(false);
    expect(sanitiseSettings({ reducedMotion: 'yes' }).reducedMotion).toBe(false);
    expect(sanitiseSettings({ reducedMotion: 1 }).reducedMotion).toBe(false);

    // Enum validation for rivalPersonality.
    for (const choice of RIVAL_PERSONALITY_CHOICES) {
      expect(sanitiseSettings({ rivalPersonality: choice }).rivalPersonality).toBe(choice);
    }
    expect(sanitiseSettings({ rivalPersonality: 'berserker' }).rivalPersonality).toBe('auto');
    expect(sanitiseSettings({ rivalPersonality: 99 }).rivalPersonality).toBe('auto');
    expect(sanitiseSettings({ rivalPersonality: null }).rivalPersonality).toBe('auto');

    // Full storage round-trip.
    const store = memoryStore();
    const custom = {
      ...defaultSettings(),
      fovDeg: 58,
      fogRelief: 0.75,
      reducedMotion: true,
      rivalPersonality: 'architect' as const,
    };
    saveSettings(store, custom);
    const loaded = loadSettings(store);
    expect(loaded.fovDeg).toBe(58);
    expect(loaded.fogRelief).toBe(0.75);
    expect(loaded.reducedMotion).toBe(true);
    expect(loaded.rivalPersonality).toBe('architect');
  });

  it('upgrades legacy v1 saves missing comfort fields and new keybindings cleanly', () => {
    const legacyPayload = JSON.stringify({
      panSpeed: 1.4,
      quality: 'high',
      rivals: 'veteran',
      bindings: { panForward: ['KeyI'] },
    });
    const store = memoryStore({ 'shattersky.settings.v1': legacyPayload });
    const loaded = loadSettings(store);

    // Legacy preferences are preserved.
    expect(loaded.panSpeed).toBe(1.4);
    expect(loaded.quality).toBe('high');
    expect(loaded.rivals).toBe('veteran');
    expect(loaded.bindings.panForward).toEqual(['KeyI']);

    // New comfort defaults & new key bindings are hydrated safely.
    expect(loaded.fovDeg).toBe(42);
    expect(loaded.fogRelief).toBe(0);
    expect(loaded.reducedMotion).toBe(false);
    expect(loaded.rivalPersonality).toBe('auto');
    expect(loaded.bindings.toggleFollowCam).toEqual(['KeyL']);
    expect(loaded.bindings.rallyFlare).toEqual(['KeyH']);
    expect(loaded.bindings.quickBlueprint).toEqual(['KeyP']);
  });
});
