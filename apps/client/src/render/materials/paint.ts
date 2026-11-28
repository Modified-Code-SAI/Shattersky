/**
 * Painted colour: the heart of the game's look.
 *
 * Austin chose a look that is "almost like a painting of nature": soft, with
 * no harsh grain. So surfaces are not coloured by photographs. Each one has a
 * colour chosen by hand, the way a painter mixes one, and a photo-scanned
 * texture only breathes a little life into it, blurred and faint.
 *
 * Everything that decides how strongly the scans show is in this file.
 */
import { float, luminance, max, mix, vec3 } from 'three/tsl';
import { Color, type Node } from 'three/webgpu';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

/** How much of a scan's light and dark shows through the painted colour. 0 is none. */
export const GRAIN_STRENGTH = 0.3;
/**
 * How much the scans are blurred, in halvings of their sharpness. The blur
 * costs nothing: the graphics card simply reads a smaller copy of the picture.
 * The scans are also shipped small, at 512 pixels, which is a blur in itself.
 */
export const GRAIN_BLUR = 0.6;
/** Scans are stretched over this many times their natural size, so their marks read as broad strokes. */
export const GRAIN_STRETCH = 1.9;

/** A colour from a colour picker's hex value, in the form shaders work with. */
export function paint(hex: number): Vec3Node {
  const colour = new Color(hex);
  return vec3(colour.r, colour.g, colour.b);
}

/**
 * Turns a sample of a scan into gentle light and dark around 1, ready to be
 * multiplied into a painted colour. `average` is the scan's average colour.
 * Only the scan's light and dark is used, never its colour, so it cannot
 * speckle a painted surface with stray hues.
 */
export function grainOf(
  sample: Vec3Node,
  average: Vec3Node,
  strength: FloatNode | number = GRAIN_STRENGTH,
): FloatNode {
  return mix(float(1), luminance(sample).div(max(luminance(average), 0.02)), strength);
}

/**
 * A soft wash of lighter and darker, warmer and cooler, as a brush leaves.
 * `broad` and `fine` are two soft noises from 0 to 1.
 */
export function wash(colour: Vec3Node, broad: FloatNode, fine: FloatNode): Vec3Node {
  const value = mix(float(0.88), float(1.1), broad.mul(0.6).add(fine.mul(0.4)));
  const warmth = mix(vec3(0.97, 1.0, 1.05), vec3(1.05, 1.0, 0.93), fine);
  return colour.mul(value).mul(warmth);
}
