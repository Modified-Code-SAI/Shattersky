/**
 * What grows where on the island's ground, worked out on the processor.
 *
 * The ground's shader decides the same thing for every pixel on the graphics
 * card. Grass blades have to be planted before anything is drawn, so this file
 * repeats the shader's sums in ordinary numbers. The two must stay in step:
 * a change to the masks in `island.ts` needs the same change here.
 */
import type { IslandShape } from './island-shape.ts';

/** The tiling noise texture's pixels, readable the way a shader reads them. */
export class NoiseField {
  readonly #data: Uint8Array;
  readonly #size: number;

  constructor(data: Uint8Array, size: number) {
    this.#data = data;
    this.#size = size;
  }

  /**
   * One channel (0 to 3) at a texture position, from 0 to 1. Positions wrap,
   * and values blend between neighbouring pixels, as the graphics card does.
   */
  sample(u: number, v: number, channel: number): number {
    const size = this.#size;
    const x = u * size - 0.5;
    const y = v * size - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const wrap = (value: number): number => ((value % size) + size) % size;
    const at = (px: number, py: number): number =>
      (this.#data[(wrap(py) * size + wrap(px)) * 4 + channel] ?? 0) / 255;
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  }
}

function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

export interface GroundCover {
  /** How much of this spot is grass, from 0 to 1. */
  readonly grass: number;
  /** 0 in the meadow, 1 on the landing ring. */
  readonly ring: number;
  /** How rich the grass is here, from dry (0) to lush (1). */
  readonly lush: number;
}

/** What covers the ground at a point, in three.js world space. */
export function groundCoverAt(
  shape: IslandShape,
  noise: NoiseField,
  x: number,
  z: number,
): GroundCover {
  const fromCentre = Math.hypot(x - shape.centreX, z - shape.centreZ);
  const broadR = noise.sample(x * 0.0113, z * 0.0113, 0);
  const broadG = noise.sample(x * 0.0113, z * 0.0113, 1);
  const pu = x * 0.047 + 0.37;
  const pv = z * 0.047 + 0.11;
  const patchR = noise.sample(pu, pv, 0);
  const patchG = noise.sample(pu, pv, 1);
  const patchB = noise.sample(pu, pv, 2);
  const speckleR = noise.sample(x * 0.21, z * 0.21, 0);
  const speckleB = noise.sample(x * 0.21, z * 0.21, 2);

  const wander = (patchG - 0.5) * 1.7 + (speckleR - 0.5) * 0.5;
  const ring = smoothstep(shape.buildRadius - 0.45, shape.buildRadius + 0.75, fromCentre + wander);
  const coast = smoothstep(shape.rimRadius - 0.1, shape.rimRadius + 0.55, fromCentre);
  const bareSoil = smoothstep(0.76, 0.9, broadR * 0.5 + patchB * 0.5);
  const tufts = smoothstep(0.4, 0.6, patchR * 0.82 + speckleB * 0.18);
  const meadow = 1 - ring;
  const grass = (meadow * (1 - bareSoil * 0.7) + ring * tufts * 0.66) * (1 - coast);
  return { grass, ring, lush: broadG * 0.6 + patchR * 0.4 };
}
