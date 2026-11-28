import { expect, test } from 'vitest';
import { smoothStep } from './atmosphere.ts';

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
