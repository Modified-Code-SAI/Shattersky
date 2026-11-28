import { describe, expect, it } from 'vitest';
import {
  FAR_TILES,
  isSharpnessName,
  NEAR_TILES,
  SHARPNESS,
  SHARPNESS_NAMES,
  STANDARD_SHARPNESS,
  holdsBrush,
} from './sharpness.ts';

const levels = SHARPNESS_NAMES.map((name) => SHARPNESS[name]);

describe('the sharpness levels', () => {
  it('run from the softest to the sharpest', () => {
    for (let i = 1; i < levels.length; i++) {
      const before = levels[i - 1];
      const level = levels[i];
      if (before === undefined || level === undefined) throw new Error('A level is missing.');
      // A shorter brush, far away and up close, less of it laid on, and firmer edges.
      expect(level.reach).toBeLessThan(before.reach);
      expect(level.reach * level.near).toBeLessThan(before.reach * before.near);
      expect(level.amount).toBeLessThan(before.amount);
      expect(level.edges).toBeGreaterThan(before.edges);
    }
  });

  it('keep the first brush whole as the softest, so the others can be judged against it', () => {
    expect(SHARPNESS.soft).toEqual({ name: 'soft', reach: 1, near: 1, amount: 1, edges: 0 });
  });

  it('never ask for more than the brush has, nor for a broader brush up close', () => {
    for (const level of levels) {
      for (const share of [level.reach, level.near, level.amount, level.edges]) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }
    }
  });

  it('are each filed under their own name', () => {
    for (const name of SHARPNESS_NAMES) expect(SHARPNESS[name].name).toBe(name);
  });

  it('draw the game at the sharpest of them, which is the one Austin chose', () => {
    expect(STANDARD_SHARPNESS).toBe('sharp');
    expect(SHARPNESS[STANDARD_SHARPNESS].edges).toBeGreaterThan(0);
  });

  it('paint with the brush, all but the sharpest, which puts it down', () => {
    expect(SHARPNESS_NAMES.filter((name) => holdsBrush(SHARPNESS[name]))).toEqual([
      'soft',
      'clear',
      'crisp',
    ]);
  });

  it('make the brush finer over a stretch of distance, not at a line', () => {
    expect(NEAR_TILES).toBeGreaterThan(0);
    expect(FAR_TILES).toBeGreaterThan(NEAR_TILES * 2);
  });
});

describe('a sharpness level’s name', () => {
  it('is known when it is one of the four', () => {
    for (const name of SHARPNESS_NAMES) expect(isSharpnessName(name)).toBe(true);
  });

  it('is turned away when it is anything else', () => {
    for (const value of ['', 'blurry', 'Clear', null, undefined, 2]) {
      expect(isSharpnessName(value)).toBe(false);
    }
  });
});
