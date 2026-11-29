import { AdditiveBlending } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { seededRandom } from '../noise.ts';
import {
  ARC_LOOKS,
  Arcs,
  DEFAULT_ARC,
  arcColour,
  arcFade,
  focusedLook,
  jaggedPath,
} from './arcs.ts';

const COIL = ARC_LOOKS.coilLightning ?? DEFAULT_ARC;
const BEAM = ARC_LOOKS.prismBeam ?? DEFAULT_ARC;

/** How far a point is from the straight line between two others. */
function offLine(
  p: readonly number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
  const v = [(p[0] ?? 0) - a[0], (p[1] ?? 0) - a[1], (p[2] ?? 0) - a[2]];
  const along =
    ((v[0] ?? 0) * (d[0] ?? 0) + (v[1] ?? 0) * (d[1] ?? 0) + (v[2] ?? 0) * (d[2] ?? 0)) / length;
  return Math.sqrt(
    Math.max(0, (v[0] ?? 0) ** 2 + (v[1] ?? 0) ** 2 + (v[2] ?? 0) ** 2 - along * along),
  );
}

describe('the path of a stroke of light', () => {
  it('is one straight bar for a beam', () => {
    const out: number[] = [];
    const corners = jaggedPath(1, 4, 2, 5, 1, 3, 0, seededRandom(1), out);
    expect(corners).toBe(2);
    expect(out.slice(0, 6)).toEqual([1, 4, 2, 5, 1, 3]);
  });

  it('leaves and lands exactly where it should, however crooked', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const out: number[] = [];
      const corners = jaggedPath(10, 1.9, 12, 14, 0.5, 9, 0.13, seededRandom(seed), out);
      expect(corners).toBeGreaterThan(3);
      expect(out.slice(0, 3)).toEqual([10, 1.9, 12]);
      const end = out.slice((corners - 1) * 3, corners * 3);
      expect(end[0]).toBeCloseTo(14, 9);
      expect(end[1]).toBeCloseTo(0.5, 9);
      expect(end[2]).toBeCloseTo(9, 9);
    }
  });

  it('strays from the straight line, and never by more than its look allows', () => {
    const from = [10, 1.9, 12] as const;
    const to = [14, 0.5, 9] as const;
    const length = Math.hypot(4, 1.4, 3);
    let most = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const out: number[] = [];
      const corners = jaggedPath(...from, ...to, 0.13, seededRandom(seed), out);
      for (let i = 0; i < corners; i++) {
        most = Math.max(most, offLine(out.slice(i * 3, i * 3 + 3), from, to));
      }
    }
    // It strays along two directions at once, each by `jag` of the length at most.
    expect(most).toBeLessThanOrEqual(0.13 * length * Math.SQRT2 + 1e-9);
    expect(most).toBeGreaterThan(0.13 * length * 0.4);
  });

  it('copes with a stroke straight up, and with one of no length', () => {
    const up: number[] = [];
    const corners = jaggedPath(3, 0, 3, 3, 4, 3, 0.2, seededRandom(7), up);
    for (const value of up.slice(0, corners * 3)) expect(Number.isFinite(value)).toBe(true);
    const none: number[] = [];
    expect(jaggedPath(3, 1, 3, 3, 1, 3, 0.2, seededRandom(7), none)).toBe(2);
    for (const value of none.slice(0, 6)) expect(Number.isFinite(value)).toBe(true);
  });

  it('has more bars the longer it is, up to a limit', () => {
    const count = (length: number): number =>
      jaggedPath(0, 1, 0, length, 1, 0, 0.1, seededRandom(3), []);
    expect(count(1)).toBe(3);
    expect(count(3)).toBeGreaterThan(count(1));
    expect(count(40)).toBe(10);
  });
});

describe('how a stroke fades', () => {
  it('is whole as it strikes and gone when its life is over', () => {
    expect(arcFade(0)).toBe(1);
    expect(arcFade(1)).toBe(0);
    expect(arcFade(2)).toBe(0);
    expect(arcFade(0.5)).toBeLessThan(0.5);
  });
});

describe('the colours of a chain', () => {
  it('gives lightning one colour all the way', () => {
    for (let i = 0; i < 5; i++) expect(arcColour(COIL, i)).toBe(COIL.colour);
  });

  it('splits a beam into its colours after the first stroke', () => {
    expect(arcColour(BEAM, 0)).toBe(BEAM.colour);
    const forks = [1, 2, 3, 4].map((i) => arcColour(BEAM, i));
    expect(new Set(forks).size).toBe(4);
    expect(forks).not.toContain(BEAM.colour);
    // A fifth fork would start the colours again.
    expect(arcColour(BEAM, 5)).toBe(forks[0]);
  });
});

describe('the strokes alight', () => {
  it('lays one bar for a beam and several for lightning', () => {
    const arcs = new Arcs();
    arcs.strike(0, 2, 0, 3, 1, 0, BEAM);
    expect(arcs.count).toBe(1);
    arcs.strike(0, 2, 0, 3, 1, 0, COIL);
    expect(arcs.count).toBeGreaterThan(3);
  });

  it('puts a stroke out when its life is over, and keeps the younger ones', () => {
    const arcs = new Arcs();
    arcs.strike(0, 2, 0, 3, 1, 0, COIL);
    const first = arcs.count;
    arcs.update(0.016);
    arcs.update(COIL.life * 0.6);
    expect(arcs.count).toBe(first);
    arcs.strike(0, 2, 0, 0, 1, 3, BEAM);
    arcs.update(COIL.life * 0.6);
    // The lightning is over. The beam, struck later, is still alight.
    expect(arcs.count).toBe(1);
    expect(arcs.group.children[0]?.visible).toBe(true);
    arcs.update(BEAM.life);
    expect(arcs.count).toBe(0);
    expect(arcs.group.children[0]?.visible).toBe(false);
  });

  it('shows a new stroke whole on its first frame, however long that frame took', () => {
    const arcs = new Arcs();
    arcs.strike(0, 2, 0, 3, 1, 0, BEAM);
    // A frame longer than the stroke's whole life: it is still drawn once.
    arcs.update(BEAM.life * 3);
    expect(arcs.count).toBe(1);
    arcs.update(BEAM.life * 3);
    expect(arcs.count).toBe(0);
  });

  it('leaves a stroke out when every bar is taken, and never overruns', () => {
    const arcs = new Arcs();
    for (let i = 0; i < 400; i++) arcs.strike(0, 2, 0, 3, 1, 0, BEAM);
    expect(arcs.count).toBe(320);
    arcs.update(0.01);
    expect(arcs.count).toBe(320);
    arcs.clear();
    expect(arcs.count).toBe(0);
  });
});

describe('readying the strokes before the first one', () => {
  it('draws one bar too small to see for a single picture, and then none', () => {
    const arcs = new Arcs();
    const bars = arcs.group.children[0] as unknown as { visible: boolean; count: number };
    arcs.prime();
    expect(bars.visible).toBe(true);
    expect(bars.count).toBe(1);
    // It is no stroke: nothing is alight, and the next frame puts it away.
    expect(arcs.count).toBe(0);
    arcs.update(0.016);
    expect(bars.visible).toBe(false);
  });

  it('leaves the strokes alight alone', () => {
    const arcs = new Arcs();
    arcs.strike(0, 2, 0, 3, 1, 0, COIL);
    arcs.update(0.016);
    const before = arcs.count;
    arcs.prime();
    expect(arcs.count).toBe(before);
    expect((arcs.group.children[0] as unknown as { count: number }).count).toBe(before);
  });
});

describe('a stroke as it fades', () => {
  it('adds its light to what is behind it, so a fading stroke never darkens the picture', () => {
    const arcs = new Arcs();
    const bars = arcs.group.children[0] as unknown as {
      material: { blending: number; transparent: boolean; depthWrite: boolean };
    };
    expect(bars.material.blending).toBe(AdditiveBlending);
    expect(bars.material.transparent).toBe(true);
    expect(bars.material.depthWrite).toBe(false);
  });
});

describe('a beam that grows on one raider', () => {
  it('is drawn as it is on its first strike', () => {
    expect(focusedLook(DEFAULT_ARC, 0)).toBe(DEFAULT_ARC);
  });

  it('is drawn well over twice as thick, and brighter, at its strongest, and no more past it', () => {
    const strongest = focusedLook(DEFAULT_ARC, 1);
    expect(strongest.width).toBeGreaterThan(DEFAULT_ARC.width * 2);
    expect(strongest.bright).toBeGreaterThan(DEFAULT_ARC.bright);
    expect(strongest.glow).toBeGreaterThan(DEFAULT_ARC.glow * 2);
    expect(focusedLook(DEFAULT_ARC, 3)).toEqual(strongest);
  });
});
