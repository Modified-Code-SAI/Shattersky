import { describe, expect, it } from 'vitest';
import { hashState } from './hash.ts';

describe('the state checksum', () => {
  it('is a whole number from 0 to 4294967295', () => {
    const hash = hashState({ a: 1, b: [1, 2, 3], c: 'x', d: null, e: true });
    expect(Number.isInteger(hash)).toBe(true);
    expect(hash).toBeGreaterThanOrEqual(0);
    expect(hash).toBeLessThanOrEqual(4294967295);
  });

  it('is the same for the same data, whatever order the fields were added in', () => {
    expect(hashState({ a: 1, b: 2 })).toBe(hashState({ b: 2, a: 1 }));
  });

  it('changes when any value changes', () => {
    const base = hashState({ tick: 5, units: [{ id: 1, hp: 60 }] });
    expect(hashState({ tick: 6, units: [{ id: 1, hp: 60 }] })).not.toBe(base);
    expect(hashState({ tick: 5, units: [{ id: 1, hp: 59 }] })).not.toBe(base);
    expect(hashState({ tick: 5, units: [{ id: 2, hp: 60 }] })).not.toBe(base);
    expect(hashState({ tick: 5, units: [] })).not.toBe(base);
  });

  it('tells apart things that look alike', () => {
    expect(hashState([1, 2])).not.toBe(hashState([2, 1]));
    expect(hashState([[1], [2]])).not.toBe(hashState([[1, 2]]));
    expect(hashState({ a: null })).not.toBe(hashState({ a: 0 }));
    expect(hashState({ a: false })).not.toBe(hashState({ a: 0 }));
    expect(hashState('1')).not.toBe(hashState(1));
    expect(hashState({ ab: 1 })).not.toBe(hashState({ a: { b: 1 } }));
    expect(hashState(-1)).not.toBe(hashState(4294967295));
    expect(hashState(4294967296)).not.toBe(hashState(0));
  });

  it('has not changed', () => {
    // Checksums are compared between machines. The method must never change
    // without bumping PROTOCOL_VERSION.
    expect(
      hashState({ tick: 1, list: [1, -2, 3000000000], name: 'kindling', none: null }),
    ).toMatchInlineSnapshot(`913560918`);
  });

  it('refuses fractions, undefined and anything that is not plain data', () => {
    expect(() => hashState({ x: 0.5 })).toThrow(/state\.x/);
    expect(() => hashState({ x: Number.NaN })).toThrow(TypeError);
    expect(() => hashState({ list: [1, { y: undefined }] })).toThrow(/state\.list\[1\]\.y/);
    expect(() => hashState({ f: () => 1 })).toThrow(TypeError);
  });
});
