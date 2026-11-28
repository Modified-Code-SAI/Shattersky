import { Color, SRGBColorSpace } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { clothColour, TEAM_COLOURS } from './surface.ts';

/** A colour as its three channels on screen, each 0 to 1. */
function channels(colour: Color): [number, number, number] {
  const out = { r: 0, g: 0, b: 0 };
  colour.getRGB(out, SRGBColorSpace);
  return [out.r, out.g, out.b];
}

describe('cloth in a team colour', () => {
  it('is painted softer than the pure colour, and still plainly that colour', () => {
    for (const hex of TEAM_COLOURS) {
      const pure = channels(new Color(hex));
      const cloth = channels(clothColour(hex));
      const spread = (c: readonly number[]): number => Math.max(...c) - Math.min(...c);
      expect(spread(cloth)).toBeLessThan(spread(pure));
      expect(spread(cloth)).toBeGreaterThan(spread(pure) * 0.6);
      // Its strongest and weakest channels are the ones they were.
      expect(cloth.indexOf(Math.max(...cloth))).toBe(pure.indexOf(Math.max(...pure)));
      expect(cloth.indexOf(Math.min(...cloth))).toBe(pure.indexOf(Math.min(...pure)));
    }
  });

  it('keeps the four players easy to tell apart', () => {
    const all = TEAM_COLOURS.map((hex) => channels(clothColour(hex)));
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) {
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(0.3);
      }
    }
  });

  it('writes into the colour it is given', () => {
    const mine = new Color();
    expect(clothColour(TEAM_COLOURS[1], mine)).toBe(mine);
    expect(mine.equals(clothColour(TEAM_COLOURS[1]))).toBe(true);
  });
});
