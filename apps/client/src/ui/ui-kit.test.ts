import { describe, expect, it } from 'vitest';
import {
  applyHudExclusion,
  classifyGamepadId,
  computeSafeZoneRect,
  createInputTracker,
  normalizeLiveLine,
  orderStableActions,
  planFit,
  sampleMenuCameraPose,
} from './ui-kit.ts';

describe('ui-kit (/design-game Vol 05 foundations)', () => {
  it('computes centered 16:9 HUD safe zone on 32:9 ultrawide displays', () => {
    const rect = computeSafeZoneRect(5120, 1440);
    expect(rect.clamped).toBe(true);
    expect(rect.rect).toEqual([1280, 0, 2560, 1440]);
    const normal = computeSafeZoneRect(1920, 1080);
    expect(normal.clamped).toBe(false);
    expect(normal.rect).toEqual([0, 0, 1920, 1080]);
  });

  it('planFit collapses chrome before shrinking user scale and holds Deck >=12px floor', () => {
    const full = planFit({ viewportW: 1920, viewportH: 1080, uiScale: 1 });
    expect(full.fit).toBe(1);
    expect(full.topCompact).toBe(0);
    expect(full.preservedUserScale).toBe(true);

    const deck = planFit({ viewportW: 1280, viewportH: 800, uiScale: 1, baseFontPx: 14 });
    expect(deck.isSteamDeck).toBe(true);
    expect(deck.deckFontPasses).toBe(true);
    expect(deck.overflowResolved).toBe(true);

    const mobile = planFit({ viewportW: 390, viewportH: 844, uiScale: 1 });
    expect(mobile.topCompact).toBeGreaterThanOrEqual(4);
    expect(mobile.fit).toBeGreaterThanOrEqual(0.5);
  });

  it('pushes projected building proximity rings clear of corner/top HUD rects', () => {
    const rects = [
      { left: 0, right: 1280, top: 0, bottom: 68 },
      { left: 0, right: 1280, top: 620, bottom: 720 },
    ];
    const topClamped = applyHudExclusion(400, 40, 180, 120, rects, 1280, 720, 12);
    expect(topClamped.y - 60).toBeGreaterThanOrEqual(80);
    const botClamped = applyHudExclusion(400, 680, 180, 120, rects, 1280, 720, 12);
    expect(botClamped.y + 60).toBeLessThanOrEqual(608);
  });

  it('enforces Law 1 non-jumping live lines and tail-sorted volatile actions', () => {
    expect(normalizeLiveLine('')).toBe('\u00a0');
    expect(normalizeLiveLine(null)).toBe('\u00a0');
    expect(normalizeLiveLine('Active')).toBe('Active');

    const ordered = orderStableActions([
      { id: 'rearm', volatile: true },
      { id: 'upgrade' },
      { id: 'rotate' },
      { id: 'cancel', volatile: true },
    ]);
    expect(ordered.map((x) => x.id)).toEqual(['upgrade', 'rotate', 'rearm', 'cancel']);
  });

  it('debounces input glyphs and ignores analog stick drift below 0.25 deadzone', () => {
    const tracker = createInputTracker({ stickDeadzone: 0.25, debounceMs: 100 });
    expect(tracker.getGlyph()).toBe('kbm');
    tracker.recordGamepad('DualSense 054c', 0.12, false, 1000);
    expect(tracker.getGlyph()).toBe('kbm');
    tracker.recordGamepad('DualSense 054c', 0.65, false, 1000);
    expect(tracker.getGlyph()).toBe('dualsense');
    expect(tracker.getLastModality()).toBe('gamepad');
    tracker.recordPointer('mouse', 1050); // inside debounce window
    expect(tracker.getGlyph()).toBe('dualsense');
    expect(tracker.getLastModality()).toBe('pointer');
    tracker.recordPointer('mouse', 1200);
    expect(tracker.getGlyph()).toBe('kbm');
    expect(classifyGamepadId('Nintendo Switch Pro Controller 057e')).toBe('switch');
  });

  it('interpolates menu camera smoothly and snaps immediately under reduced motion', () => {
    const a = { focusX: 22, focusZ: 22, yaw: 0.4, distance: 34, tilt: 0.72 };
    const b = { focusX: 18, focusZ: 20, yaw: 1.1, distance: 26, tilt: 0.62 };
    const mid = sampleMenuCameraPose(a, b, 0.5, 1.0, false);
    expect(mid.done).toBe(false);
    expect(mid.focusX).toBeLessThan(22);
    expect(mid.focusX).toBeGreaterThan(18);
    const instant = sampleMenuCameraPose(a, b, 0.1, 1.0, true);
    expect(instant.done).toBe(true);
    expect(instant.focusX).toBe(18);
  });
});
