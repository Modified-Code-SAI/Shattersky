import { describe, expect, it } from 'vitest';
import {
  BANNER_BIOMES,
  BANNER_UNIFORMS,
  applyBannerBiome,
  planBannerPlacements,
  setBannerReducedMotion,
} from './citadel-banners.ts';
import { edgeRadius, type IslandShape } from './island-shape.ts';
import { scatterShoulders } from './woods-shape.ts';

const SAMPLE_SHAPE: IslandShape = {
  centreX: 22,
  centreZ: 22,
  buildRadius: 15,
  rimRadius: 19,
  seed: 1009,
};

describe('Citadel heraldic banners', () => {
  it('places cardinal pilgrimage banners strictly on solid outer shoulders beyond rimRadius', () => {
    const scatter = scatterShoulders(SAMPLE_SHAPE);
    const placements = planBannerPlacements(SAMPLE_SHAPE, scatter);
    expect(placements.length).toBeGreaterThanOrEqual(3);
    expect(placements.length).toBeLessThanOrEqual(4);

    for (const p of placements) {
      const dist = Math.hypot(p.x - SAMPLE_SHAPE.centreX, p.z - SAMPLE_SHAPE.centreZ);
      const edge = edgeRadius(SAMPLE_SHAPE, p.angle);
      expect(dist).toBeGreaterThanOrEqual(SAMPLE_SHAPE.rimRadius + 0.55);
      expect(dist).toBeLessThan(edge - 0.4);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it('updates live biome uniforms and toggles reduced-motion cleanly', () => {
    for (const biome of ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'] as const) {
      applyBannerBiome(biome);
      expect(BANNER_UNIFORMS.emblemGlow.value).toBeCloseTo(BANNER_BIOMES[biome].emblemGlow);
    }
    setBannerReducedMotion(true);
    expect(BANNER_UNIFORMS.windActive.value).toBe(0);
    setBannerReducedMotion(false);
    expect(BANNER_UNIFORMS.windActive.value).toBe(1);
    applyBannerBiome('highmeadow');
  });
});
