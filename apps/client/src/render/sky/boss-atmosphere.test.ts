import type { WorldView } from '@shattersky/protocol';
import { Color } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { HIGHMEADOW, LightState, sampleLight } from '../look.ts';
import { applyBossAtmosphere, bossAtmosphereOf } from './boss-atmosphere.ts';

function mockWorld(phase: 1 | 2 | 3, hp = 1000, weakPointExposed = false): WorldView {
  return {
    tick: 200,
    bosses: [
      {
        id: 10,
        bossId: 'tempestLeviathan',
        island: 1,
        hp,
        maxHp: 5000,
        phase,
        weakPointExposed,
        weakPointEndsTick: weakPointExposed ? 260 : 0,
        defeated: hp <= 0,
      },
    ],
  } as unknown as WorldView;
}

describe('bossAtmosphereOf and applyBossAtmosphere', () => {
  it('maps Phase I/II/III and death cleanly to drama targets and elemental tint', () => {
    expect(bossAtmosphereOf(null, 1).drama).toBe(0);
    expect(bossAtmosphereOf(mockWorld(1), 1).drama).toBe(0);
    expect(bossAtmosphereOf(mockWorld(2), 1)).toMatchObject({
      drama: 0.55,
      vulnerable: false,
      tintHex: 0x3b1f5c,
    });
    expect(bossAtmosphereOf(mockWorld(3, 800, true), 1)).toMatchObject({
      drama: 1,
      vulnerable: true,
    });
    expect(bossAtmosphereOf(mockWorld(3, 0, true), 1).drama).toBe(0);
    expect(bossAtmosphereOf(mockWorld(3, 800, true), 0).drama).toBe(0);
  });

  it('deepens sky drama in Phase III, boosts emissive glow, and lifts exposure while vulnerable', () => {
    const base = new LightState();
    sampleLight(HIGHMEADOW, 0.3, base);

    const climax = new LightState();
    sampleLight(HIGHMEADOW, 0.3, climax);
    applyBossAtmosphere(climax, 1, 0, 1.5, true, new Color(0x3b1f5c));
    expect(climax.skyLight).toBeLessThan(base.skyLight);
    expect(climax.sunIntensity).toBeGreaterThan(base.sunIntensity);
    expect(climax.glow).toBeGreaterThan(base.glow);

    const punished = new LightState();
    sampleLight(HIGHMEADOW, 0.3, punished);
    applyBossAtmosphere(punished, 1, 1, 1.5, true, new Color(0x3b1f5c));
    expect(punished.exposure).toBeGreaterThan(climax.exposure);
    expect(punished.glow).toBeGreaterThan(climax.glow);
  });

  it('suppresses rhythmic tension pulse under reducedMotion', () => {
    const a = new LightState();
    const b = new LightState();
    sampleLight(HIGHMEADOW, 0.3, a);
    sampleLight(HIGHMEADOW, 0.3, b);
    applyBossAtmosphere(a, 1, 0, 0.5, true, new Color(0x6e2e16));
    applyBossAtmosphere(b, 1, 0, 1.8, true, new Color(0x6e2e16));
    expect(a.sunIntensity).toBeCloseTo(b.sunIntensity, 6);
    expect(a.exposure).toBeCloseTo(b.exposure, 6);
  });
});
