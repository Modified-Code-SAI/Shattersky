import { describe, expect, it } from 'vitest';
import { QUALITY, SOFTWARE_QUALITY, settingsFor, startingQuality } from './quality.ts';

const CARD = { webgpu: true, software: false };
const OLD_CARD = { webgpu: false, software: false };
const NO_CARD = { webgpu: false, software: true };

describe('the preset a machine starts on', () => {
  it('goes by what is doing the drawing', () => {
    expect(startingQuality(CARD)).toBe('high');
    expect(startingQuality(OLD_CARD)).toBe('medium');
    expect(startingQuality(NO_CARD)).toBe('low');
  });
});

describe('what a preset stands for on a machine', () => {
  it('is the table’s own settings on a machine with a graphics card', () => {
    for (const name of ['ultra', 'high', 'medium', 'low'] as const) {
      expect(settingsFor(name, true, CARD)).toBe(QUALITY[name]);
      expect(settingsFor(name, false, CARD)).toBe(QUALITY[name]);
    }
  });

  it('is lighter than Low on a machine with no graphics card that chooses for itself', () => {
    const settings = settingsFor('low', true, NO_CARD);
    expect(settings).toBe(SOFTWARE_QUALITY);
    expect(settings.name).toBe('low');
    // Its cost goes by the pixels it works out: under a fifth of Low's.
    const pixels = (q: typeof settings): number => (q.maxPixelRatio * q.renderScale) ** 2;
    expect(pixels(settings)).toBeLessThan(pixels(QUALITY.low) * 0.2);
    expect(settings.maxPixelRatio).toBeLessThan(QUALITY.low.maxPixelRatio);
    expect(settings.shadowCascades).toBe(0);
    expect(settings.farView).toBe('none');
  });

  it('shows the islands in the distance on every preset in the table', () => {
    for (const name of ['ultra', 'high', 'medium', 'low'] as const) {
      expect(QUALITY[name].farView).not.toBe('none');
    }
  });

  it('is never changed for a preset that was asked for by name', () => {
    for (const name of ['ultra', 'high', 'medium', 'low'] as const) {
      expect(settingsFor(name, false, NO_CARD)).toBe(QUALITY[name]);
    }
  });
});
