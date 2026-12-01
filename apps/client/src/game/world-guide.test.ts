import { describe, expect, it } from 'vitest';
import { clampGuidePin } from './world-guide.ts';

describe('clampGuidePin', () => {
  it('keeps an on-screen target directly at its projected position', () => {
    const pin = clampGuidePin({ x: 500, y: 320 }, 'Click your Starheart!', 1280, 720);
    expect(pin).toEqual({
      x: 500,
      y: 320,
      label: 'Click your Starheart!',
      offscreen: false,
      angleDeg: 0,
    });
  });

  it('clamps an off-screen target neatly to the viewport edge with an angle toward it', () => {
    const right = clampGuidePin({ x: 1600, y: 360 }, 'Click Starheart!', 1280, 720);
    expect(right).not.toBeNull();
    expect(right?.offscreen).toBe(true);
    expect(right?.x).toBeLessThan(1280);
    // Pointing straight right from center is -90 deg relative to downward arrow.
    expect(right?.angleDeg).toBeCloseTo(-90, 0);
  });

  it('returns null when behind the camera or viewport is empty', () => {
    expect(clampGuidePin(null, 'Click', 1280, 720)).toBeNull();
    expect(clampGuidePin({ x: 100, y: 100 }, 'Click', 0, 0)).toBeNull();
  });
});
