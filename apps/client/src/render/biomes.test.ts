import { describe, expect, it } from 'vitest';
import { BIOMES, BIOME_IDS, BIOME_LIST, biomeOf, isBiomeId } from './biomes.ts';
import { LightState, sampleLight } from './look.ts';

describe('biomes', () => {
  it('defines four distinct sky-island biomes', () => {
    expect(BIOME_IDS).toEqual(['highmeadow', 'suncrest', 'frostspire', 'stormpeak']);
    expect(BIOME_LIST).toHaveLength(4);
    const groundTones = new Set(BIOME_LIST.map((b) => b.terrain.grassMid));
    expect(groundTones.size).toBe(4);
  });

  it('validates biome ids and falls back to highmeadow safely', () => {
    expect(isBiomeId('frostspire')).toBe(true);
    expect(isBiomeId('stormpeak')).toBe(true);
    expect(isBiomeId('volcano')).toBe(false);
    expect(isBiomeId(null)).toBe(false);
    expect(biomeOf('suncrest').id).toBe('suncrest');
    expect(biomeOf('unknown').id).toBe('highmeadow');
    expect(biomeOf(undefined).id).toBe('highmeadow');
  });

  it('produces valid physical lighting across the full day-to-dusk arc for every biome', () => {
    const out = new LightState();
    for (const biome of BIOME_LIST) {
      for (const t of [0, 0.3, 0.55, 0.85, 1]) {
        sampleLight(biome.look, t, out);
        expect(Number.isFinite(out.sunIntensity)).toBe(true);
        expect(out.sunIntensity).toBeGreaterThan(0);
        expect(out.exposure).toBeGreaterThan(0.5);
        expect(out.hazeDensity).toBeGreaterThan(0);
      }
    }
  });

  it('assigns signature weather to each expansion biome', () => {
    expect(BIOMES.highmeadow.weather.kind).toBe('clear');
    expect(BIOMES.suncrest.weather.kind).toBe('dust');
    expect(BIOMES.frostspire.weather.kind).toBe('snow');
    expect(BIOMES.stormpeak.weather.kind).toBe('embers');
    expect(BIOMES.stormpeak.weather.stormFlash).toBe(true);
  });
});
