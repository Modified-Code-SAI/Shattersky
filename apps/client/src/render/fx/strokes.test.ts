import { describe, expect, it } from 'vitest';
import { fanPlace } from './strokes.ts';

describe('a place inside a fan', () => {
  it('is the fan’s point when it is no way out', () => {
    for (const side of [1, -1]) {
      const place = fanPlace(0, side, 3.3, 3);
      expect(place.along).toBeCloseTo(0);
      expect(place.across).toBeCloseTo(0);
    }
  });

  it('is on the far end’s corners at the far end’s sides', () => {
    expect(fanPlace(1, 1, 3.3, 3)).toEqual({ along: 3.3, across: 1.5 });
    expect(fanPlace(1, -1, 3.3, 3)).toEqual({ along: 3.3, across: -1.5 });
  });

  it('never leaves the triangle the rules strike', () => {
    for (let far = 0; far <= 1; far += 0.125) {
      for (let side = -1; side <= 1; side += 0.25) {
        const place = fanPlace(far, side, 4, 2);
        expect(place.along).toBeGreaterThanOrEqual(0);
        expect(place.along).toBeLessThanOrEqual(4);
        // As wide as the fan is that far along, and no wider.
        expect(Math.abs(place.across)).toBeLessThanOrEqual((place.along / 4) * 1 + 1e-9);
      }
    }
  });
});
