import { describe, expect, it } from 'vitest';
import { nextInt, nextRange, nextU32, seedRng } from './rng.ts';

describe('the random number generator', () => {
  it('gives the same numbers for the same seed', () => {
    const a = seedRng(1234);
    const b = seedRng(1234);
    for (let i = 0; i < 100; i++) expect(nextU32(a)).toBe(nextU32(b));
  });

  it('gives different numbers for a different seed', () => {
    const a = seedRng(1);
    const b = seedRng(2);
    const first = Array.from({ length: 8 }, () => nextU32(a));
    const second = Array.from({ length: 8 }, () => nextU32(b));
    expect(first).not.toEqual(second);
  });

  it('has not changed', () => {
    // These numbers are part of every replay. They must never change.
    const rng = seedRng(20261128);
    expect(Array.from({ length: 6 }, () => nextU32(rng))).toMatchInlineSnapshot(`
      [
        3290362973,
        1519523330,
        1227324537,
        1395752731,
        3447378415,
        1409947250,
      ]
    `);
  });

  it('keeps its state as whole 32-bit numbers', () => {
    const rng = seedRng(99);
    for (let i = 0; i < 1000; i++) {
      nextU32(rng);
      for (const part of [rng.a, rng.b, rng.c, rng.d]) {
        expect(Number.isInteger(part)).toBe(true);
        expect(part).toBeGreaterThanOrEqual(-2147483648);
        expect(part).toBeLessThanOrEqual(2147483647);
      }
    }
  });

  it('can carry on from a saved state', () => {
    const rng = seedRng(5);
    for (let i = 0; i < 10; i++) nextU32(rng);
    const saved = { ...rng };
    const expected = Array.from({ length: 5 }, () => nextU32(rng));
    expect(Array.from({ length: 5 }, () => nextU32(saved))).toEqual(expected);
  });

  it('picks whole numbers inside the range asked for', () => {
    const rng = seedRng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const value = nextInt(rng, 6);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
      seen.add(value);
    }
    expect(seen.size).toBe(6);
    for (let i = 0; i < 200; i++) {
      const value = nextRange(rng, -3, 3);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThanOrEqual(3);
    }
    expect(nextInt(rng, 1)).toBe(0);
  });

  it('picks every value about equally often', () => {
    const rng = seedRng(42);
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 50000; i++) counts[nextInt(rng, 5)]! += 1;
    for (const count of counts) {
      expect(count).toBeGreaterThan(9500);
      expect(count).toBeLessThan(10500);
    }
  });

  it('refuses a range that makes no sense', () => {
    const rng = seedRng(1);
    expect(() => nextInt(rng, 0)).toThrow(RangeError);
    expect(() => nextInt(rng, 2.5)).toThrow(RangeError);
  });
});
