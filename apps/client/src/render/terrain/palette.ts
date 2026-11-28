/**
 * The colours of the island, mixed by hand to match the painting Austin chose
 * as the look of the game: deep olive meadow, warm beige stone, ochre earth.
 *
 * The ground, the blades of grass that stand on it and the moss on the rock
 * all take their greens from here, so they always agree.
 */
import { mix, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { Node, Texture } from 'three/webgpu';
import { paint, wash } from '../materials/paint.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** Ordinary sRGB hex values, as a colour picker shows them. */
export const ISLAND_COLOURS = {
  /** Sunny, drier grass. */
  grassDry: 0x76862f,
  grassMid: 0x56742b,
  /** Rich grass in the damper hollows. */
  grassDeep: 0x3b5a27,
  /** The thin, pale grass of the landing ring. */
  grassRing: 0x858a44,
  /** Worn earth where feet have passed. */
  earth: 0xab8862,
  sand: 0xb39c75,
  stone: 0xbba385,
  /** Stone in a bed that runs cooler and greyer. */
  stoneCool: 0xb3a694,
  /** The dirt that gathers in the creases between boulders. */
  crease: 0x6f6654,
  /** Leaves in the sun, and deep inside a tree. Darker and more olive than the meadow. */
  leafSun: 0x66752b,
  leafDeep: 0x2e391a,
  bark: 0x4d3c2c,
} as const;

/**
 * The green of the meadow at one spot. `lush` runs from dry (0) to rich (1)
 * and `ring` from the meadow (0) to the landing ring (1).
 */
export function meadowPaint(lush: FloatNode, ring: FloatNode): Vec3Node {
  let green = mix(
    paint(ISLAND_COLOURS.grassDry),
    paint(ISLAND_COLOURS.grassMid),
    smoothstep(0.36, 0.5, lush),
  );
  green = mix(green, paint(ISLAND_COLOURS.grassDeep), smoothstep(0.5, 0.66, lush));
  return mix(green, paint(ISLAND_COLOURS.grassRing), ring.mul(0.7));
}

/** Four sizes of soft irregularity read from the noise texture at a spot on the ground. */
export interface GroundNoise {
  /** Drifts as wide as the island. */
  readonly broad: Vec4Node;
  /** Patches a few strides across. */
  readonly patch: Vec4Node;
  readonly speckle: Vec4Node;
  /** Clumps about a stride across. */
  readonly clump: Vec4Node;
}

export function groundNoise(noise: Texture, xz: Vec2Node): GroundNoise {
  return {
    broad: texture(noise, xz.mul(0.0113)),
    patch: texture(noise, xz.mul(0.047).add(vec2(0.37, 0.11))),
    speckle: texture(noise, xz.mul(0.21)),
    clump: texture(noise, xz.mul(0.53).add(vec2(0.71, 0.29))),
  };
}

/**
 * The painted green of the meadow at a spot, with its dabs of lighter and
 * darker. The ground and the blades standing on it both use this, so a tuft
 * grows out of the meadow without an edge.
 */
export function meadowAt(at: GroundNoise, ring: FloatNode): Vec3Node {
  const lush = at.broad.g.mul(0.6).add(at.patch.r.mul(0.4));
  return wash(meadowPaint(lush, ring), at.speckle.a, at.clump.r);
}

/**
 * Which way the meadow faces at a spot: nearly up, but with soft lumps, so it
 * catches the light like mossy mounds. `amount` flattens it where there is no grass.
 */
export function meadowFacing(at: GroundNoise, amount: FloatNode | number): Vec3Node {
  const lump = at.clump.rg.sub(0.5).mul(0.5).add(at.speckle.rg.sub(0.5).mul(0.42)).mul(amount);
  return vec3(lump.x, 1, lump.y).normalize();
}
