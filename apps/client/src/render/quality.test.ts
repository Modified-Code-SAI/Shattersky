import { describe, expect, it } from 'vitest';
import {
  ADAPTIVE_RENDER_SCALE_MAX,
  ADAPTIVE_RENDER_SCALE_MIN,
  QUALITY,
  QualityGovernor,
  SOFTWARE_QUALITY,
  clampAdaptiveRenderScale,
  isStrongCard,
  settingsFor,
  startingQuality,
} from './quality.ts';

const CARD = { webgpu: true, software: false, strong: false };
const STRONG_CARD = { webgpu: true, software: false, strong: true };
const OLD_CARD = { webgpu: false, software: false, strong: false };
const NO_CARD = { webgpu: false, software: true, strong: false };

describe('the preset a machine starts on', () => {
  it('goes by what is doing the drawing', () => {
    expect(startingQuality(STRONG_CARD)).toBe('ultra');
    expect(startingQuality(CARD)).toBe('high');
    expect(startingQuality(OLD_CARD)).toBe('medium');
    expect(startingQuality(NO_CARD)).toBe('low');
  });

  it('is never the top one without WebGPU, however strong the card', () => {
    expect(startingQuality({ webgpu: false, software: false, strong: true })).toBe('medium');
    expect(startingQuality({ webgpu: true, software: true, strong: true })).toBe('low');
  });
});

describe('a strong graphics card', () => {
  it('is known by the name the browser gives for it', () => {
    for (const name of [
      'NVIDIA GeForce RTX 4090 Laptop GPU nvidia lovelace',
      'nvidia ampere',
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'NVIDIA RTX A4000',
      'AMD Radeon RX 7800 XT amd rdna-3',
      'Intel(R) Arc(TM) A770 Graphics',
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Max, Unspecified Version)',
    ]) {
      expect(isStrongCard(name), name).toBe(true);
    }
  });

  it('is not one the list leaves out, which then starts a preset lower and loses nothing else', () => {
    for (const name of [
      '',
      'intel gen-12lp',
      'Intel(R) Iris(R) Xe Graphics',
      'NVIDIA GeForce GTX 1650 nvidia turing',
      'AMD Radeon(TM) 680M amd rdna-2',
      'AMD Radeon RX 6400',
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
      'Google SwiftShader',
    ]) {
      expect(isStrongCard(name), name).toBe(false);
    }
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

describe('QualityGovernor adaptive 3D render-scale', () => {
  it('smoothly trims render scale under slow frames, clamps strictly to [0.65, 1.0], and recovers cleanly', () => {
    expect(clampAdaptiveRenderScale(0.2)).toBe(ADAPTIVE_RENDER_SCALE_MIN);
    expect(clampAdaptiveRenderScale(1.4)).toBe(ADAPTIVE_RENDER_SCALE_MAX);
    expect(clampAdaptiveRenderScale(Number.NaN)).toBe(ADAPTIVE_RENDER_SCALE_MAX);

    const governor = new QualityGovernor();
    expect(governor.renderScale).toBe(1);

    // Sustained slow frames on low preset trim render scale smoothly down to the 0.65 floor.
    for (let i = 0; i < 240; i++) {
      governor.update(28, 'low', 14);
      expect(governor.renderScale).toBeGreaterThanOrEqual(ADAPTIVE_RENDER_SCALE_MIN);
      expect(governor.renderScale).toBeLessThanOrEqual(ADAPTIVE_RENDER_SCALE_MAX);
    }
    expect(governor.renderScale).toBeCloseTo(ADAPTIVE_RENDER_SCALE_MIN, 2);

    // Fast frames with CPU headroom smoothly recover render scale back to 1.0.
    for (let i = 0; i < 700; i++) {
      governor.update(16, 'low', 3);
    }
    expect(governor.renderScale).toBeCloseTo(ADAPTIVE_RENDER_SCALE_MAX, 2);
  });

  it('does not falsely trim render scale on a smooth 30 Hz battery-capped display', () => {
    const governor = new QualityGovernor();
    for (let i = 0; i < 180; i++) {
      governor.update(33.3, 'high', 3.5);
    }
    expect(governor.renderScale).toBeGreaterThan(0.95);
  });
});
