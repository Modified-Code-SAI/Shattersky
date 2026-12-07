/**
 * The brush: a last pass over the finished picture that makes it read as
 * painted.
 *
 * For every point it looks at the four small squares of picture that meet at
 * that point, and leans toward the calmest of them. Flat areas become smooth
 * dabs of colour, while edges stay where they are, the way a painter blocks
 * in shapes and leaves the outlines crisp. This is a light form of what is
 * known as a Kuwahara filter.
 *
 * The brush is finer on whatever is close to the camera. A painter gives the
 * things in front the small marks and leaves the distance loose, and someone
 * who has zoomed in on a building has come to see its details.
 *
 * It reads the picture seventeen times for each point, which any graphics
 * card from the last ten years does without effort. The cheapest preset
 * leaves it out.
 */
import {
  convertToTexture,
  float,
  luminance,
  mix,
  smoothstep,
  textureSize,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { FAR_TILES, NEAR_TILES } from './sharpness.ts';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

/** How the brush is held. Each is a number the stage can change between two pictures. */
export interface BrushHold {
  /**
   * How far the brush looks, as a share of the picture's height, so it paints
   * the same on every screen. At 0 it changes nothing.
   */
  readonly reach: FloatNode;
  /** The share of that reach left on what is right in front of the camera. */
  readonly near: FloatNode;
  /** Blends the painted picture over the plain one, from 0 (off) to 1. */
  readonly amount: FloatNode;
}

/**
 * `distance` is how far from the camera the surface at each point is, in
 * tiles. It is what makes the brush finer up close.
 */
export function painterly(
  picture: Node,
  hold: BrushHold,
  distance: FloatNode,
  track?: (resource: { dispose(): void }) => void,
): Node<'vec4'> {
  const image = convertToTexture(picture);
  track?.(image);
  const at = uv();
  // The typings do not say that a texture's size is a pair of whole numbers.
  const size = vec2(textureSize(image) as unknown as Node<'ivec2'>);
  const far = smoothstep(NEAR_TILES, FAR_TILES, distance);
  const reach = hold.reach.mul(mix(hold.near, float(1), far));
  const stride = vec2(size.y.mul(reach)).div(size);
  // Four looks into each square, spread evenly over it.
  const inner = 0.25;
  const outer = 0.75;
  const spots = [
    [inner, inner],
    [outer, inner],
    [inner, outer],
    [outer, outer],
  ] as const;

  let total: Vec3Node = vec3(0);
  let weights: FloatNode = float(0);
  for (const [sx, sy] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ] as const) {
    let sum: Vec3Node = vec3(0);
    let squares: FloatNode = float(0);
    for (const [ox, oy] of spots) {
      const colour: Vec3Node = image.sample(at.add(vec2(ox * sx, oy * sy).mul(stride))).rgb;
      const light = luminance(colour);
      sum = sum.add(colour);
      squares = squares.add(light.mul(light));
    }
    const mean = sum.mul(0.25);
    const light = luminance(mean);
    // How busy the square is. A calm square counts for far more than a busy one.
    const busy = squares.mul(0.25).sub(light.mul(light)).max(0);
    const weight = float(1).div(busy.add(0.0004)).pow(2);
    total = total.add(mean.mul(weight));
    weights = weights.add(weight);
  }
  const plain: Vec3Node = image.sample(at).rgb;
  return vec4(mix(plain, total.div(weights), hold.amount), 1);
}
