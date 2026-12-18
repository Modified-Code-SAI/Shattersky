import { expect, test } from 'vitest';
import { HIGHMEADOW, LightState, sampleLight } from '../look.ts';
import { Atmosphere, relieveLight, smoothStep } from './atmosphere.ts';

test('smoothStep eases from 0 to 1 between its two ends', () => {
  expect(smoothStep(0, 10, -5)).toBe(0);
  expect(smoothStep(0, 10, 0)).toBe(0);
  expect(smoothStep(0, 10, 5)).toBe(0.5);
  expect(smoothStep(0, 10, 10)).toBe(1);
  expect(smoothStep(0, 10, 15)).toBe(1);
});

test('smoothStep runs downward when its first end is the higher one', () => {
  // The haze thickens from height 8 down to depth 60, as the shader has it.
  expect(smoothStep(8, -60, 20)).toBe(0);
  expect(smoothStep(8, -60, 8)).toBe(0);
  expect(smoothStep(8, -60, -26)).toBe(0.5);
  expect(smoothStep(8, -60, -60)).toBe(1);
  expect(smoothStep(8, -60, 0)).toBeCloseTo(0.0383, 4);
});

test('Atmosphere fogRelief defaults to 0 and clamps cleanly to [0, 1]', () => {
  const atmosphere = new Atmosphere();
  expect(atmosphere.fogRelief.value).toBe(0);
  atmosphere.setFogRelief(0.65);
  expect(atmosphere.fogRelief.value).toBeCloseTo(0.65, 5);
  atmosphere.setFogRelief(5);
  expect(atmosphere.fogRelief.value).toBe(1);
  atmosphere.setFogRelief(-2);
  expect(atmosphere.fogRelief.value).toBe(0);
  atmosphere.setFogRelief(Number.NaN);
  expect(atmosphere.fogRelief.value).toBe(0);
});

test('relieveLight gently lifts dim dusk lighting while leaving fogRelief=0 untouched', () => {
  const dusk = new LightState();
  sampleLight(HIGHMEADOW, 1, dusk);
  const originalSky = dusk.skyLight;
  const originalSun = dusk.sunIntensity;
  const originalExposure = dusk.exposure;

  relieveLight(dusk, 0);
  expect(dusk.skyLight).toBe(originalSky);
  expect(dusk.sunIntensity).toBe(originalSun);
  expect(dusk.exposure).toBe(originalExposure);

  relieveLight(dusk, 1);
  expect(dusk.skyLight).toBeGreaterThan(originalSky);
  expect(dusk.sunIntensity).toBeGreaterThan(originalSun);
  expect(dusk.exposure).toBeGreaterThanOrEqual(originalExposure);
});
