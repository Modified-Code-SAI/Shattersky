/**
 * How clearly small things read in the finished picture.
 *
 * The look is a painting, and a painting is soft in its broad surfaces and
 * clear in its details. The brush as first built was soft everywhere: it
 * wiped away roof tiles, faces and clusters of leaves, and Austin found the
 * picture blurry, most of all when he zoomed in on something.
 *
 * A level keeps the brush and makes it finer. It shortens the brush's reach,
 * shortens it again on whatever is right in front of the camera, where
 * someone has come to look closely, and firms up the edges afterwards. None
 * of this changes a colour, a light or a shape: only how fine the marks are.
 *
 * The levels were set by measuring fine detail in the reference corner
 * against the painting Austin chose as the style. `soft` has two thirds of
 * the painting's fine detail and `clear` has the same as the painting. On a
 * picture 800 pixels high `crisp` has a fifth more and `sharp`, with the brush
 * put down, half as much again. On a larger screen those two sit nearer the
 * painting, because the firming of edges works at the size of one pixel.
 *
 * Austin flipped between the four on his own screen and chose `sharp`: it
 * looked best to him from a distance. So the game is drawn with the brush put
 * down, and the painted look rests on the colours, the light and the shapes.
 */

export const SHARPNESS_NAMES = ['soft', 'clear', 'crisp', 'sharp'] as const;

export type SharpnessName = (typeof SHARPNESS_NAMES)[number];

export interface Sharpness {
  readonly name: SharpnessName;
  /** The share of the preset's brush reach used on what is far from the camera. 0 puts the brush down. */
  readonly reach: number;
  /** The share of that reach left on what is right in front of the camera. */
  readonly near: number;
  /** The share of the look's own brush amount that is used. */
  readonly amount: number;
  /** How firmly edges are sharpened after the brush, from 0 (not at all) to 1. */
  readonly edges: number;
}

export const SHARPNESS: Readonly<Record<SharpnessName, Sharpness>> = {
  // The brush as it was first built. Kept so the others can be judged against it.
  soft: { name: 'soft', reach: 1, near: 1, amount: 1, edges: 0 },
  clear: { name: 'clear', reach: 0.58, near: 0.4, amount: 0.9, edges: 0.6 },
  crisp: { name: 'crisp', reach: 0.4, near: 0.3, amount: 0.78, edges: 0.75 },
  sharp: { name: 'sharp', reach: 0, near: 1, amount: 0, edges: 0.85 },
};

/** The level the game is drawn at unless it is told otherwise. Austin's choice. */
export const STANDARD_SHARPNESS: SharpnessName = 'sharp';

/** Nearer the camera than this, in tiles, the brush is at its finest. */
export const NEAR_TILES = 8;
/** Further than this it has its whole reach. */
export const FAR_TILES = 30;

/**
 * Whether a level paints at all. One that does not is drawn without the
 * brush's pass, which is work saved on every picture.
 */
export function holdsBrush(level: Sharpness): boolean {
  return level.reach > 0 && level.amount > 0;
}

export function isSharpnessName(value: unknown): value is SharpnessName {
  return typeof value === 'string' && (SHARPNESS_NAMES as readonly string[]).includes(value);
}
