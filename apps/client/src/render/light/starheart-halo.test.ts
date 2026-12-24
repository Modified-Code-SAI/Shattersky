import { describe, expect, it } from 'vitest';
import { buildStarheartHaloGeometry, starheartDangerRatio } from './starheart-halo.ts';

describe('StarheartHalo', () => {
  it('builds a clean single-draw-call merged Astrolabe halo geometry with finite vertex attributes', () => {
    const geo = buildStarheartHaloGeometry();
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    expect(pos.count).toBeGreaterThan(200);
    expect(col.count).toBe(pos.count);
    for (let i = 0; i < pos.count * 3; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true);
      expect(Number.isFinite(col.array[i])).toBe(true);
    }
    geo.dispose();
  });

  it('computes smooth diegetic danger ratio from Starheart HP', () => {
    expect(starheartDangerRatio(1000, 1000)).toBe(0);
    expect(starheartDangerRatio(500, 1000)).toBe(0);
    expect(starheartDangerRatio(325, 1000)).toBeCloseTo(0.5, 2);
    expect(starheartDangerRatio(150, 1000)).toBe(1);
    expect(starheartDangerRatio(0, 1000)).toBe(1);
    expect(starheartDangerRatio(Number.NaN, 1000)).toBe(0);
  });
});
