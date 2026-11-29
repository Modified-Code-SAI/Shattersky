import { describe, expect, it } from 'vitest';
import { phantomComing, phantomGoing } from './crowd.ts';

describe('a phantom coming out of the air', () => {
  it('starts gone and is all there within half a second', () => {
    let gone = 1;
    for (let frame = 0; frame < 30; frame++) gone = phantomComing(gone, 1 / 60);
    expect(gone).toBe(0);
    expect(phantomComing(1, 0.2)).toBeGreaterThan(0.5);
  });

  it('leaves a troop that was never a phantom all there', () => {
    expect(phantomComing(0, 0.5)).toBe(0);
  });
});

describe('a phantom thinning away', () => {
  it('thins at once when its time is up, and is gone within a second', () => {
    expect(phantomGoing(0, 0.1, true)).toBeGreaterThan(0);
    expect(phantomGoing(0, 0.45, true)).toBeCloseTo(0.5, 6);
    expect(phantomGoing(0, 1, true)).toBe(1);
  });

  it('is seen to fall a moment first when it is struck down', () => {
    expect(phantomGoing(0, 0.3, false)).toBe(0);
    expect(phantomGoing(0, 0.8, false)).toBeGreaterThan(0);
    expect(phantomGoing(0, 1.4, false)).toBe(1);
  });

  it('never comes back from how far it had got, as when it faded while still coming out', () => {
    expect(phantomGoing(0.6, 0.05, true)).toBe(0.6);
    expect(phantomGoing(0.6, 0.1, false)).toBe(0.6);
  });
});
