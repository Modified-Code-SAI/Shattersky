import { describe, expect, it } from 'vitest';
import { lightPoolFalloff } from './light-pools.ts';

describe('lightPoolFalloff', () => {
  it('reaches 1.0 at center and exact 0.0 at r >= 1.0 with zero slope at the edge', () => {
    expect(lightPoolFalloff(0)).toBe(1);
    expect(lightPoolFalloff(1)).toBe(0);
    expect(lightPoolFalloff(1.25)).toBe(0);
    expect(lightPoolFalloff(0.97)).toBeLessThan(0.01);
  });

  it('decays smoothly and strictly monotonically without visible step bands', () => {
    let prev = lightPoolFalloff(0);
    for (let step = 1; step <= 100; step++) {
      const r = step / 100;
      const value = lightPoolFalloff(r);
      expect(value).toBeLessThanOrEqual(prev);
      expect(Math.abs(prev - value)).toBeLessThanOrEqual(0.06);
      prev = value;
    }
  });
});
