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
 * It reads the picture seventeen times for each point, which any graphics
 * card from the last ten years does without effort. The cheapest preset
 * leaves it out.
 */
import {
  convertToTexture,
  float,
  luminance,
  mix,
  textureSize,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

/**
 * `reach` is how far the brush looks, as a share of the picture's height, so
 * it paints the same on every screen. `amount` blends the painted picture
 * over the plain one, from 0 (off) to 1.
 */
export function painterly(picture: Node, reach: number, amount: FloatNode): Node<'vec4'> {
  const image = convertToTexture(picture);
  const at = uv();
  // The typings do not say that a texture's size is a pair of whole numbers.
  const size = vec2(textureSize(image) as unknown as Node<'ivec2'>);
  const stride = vec2(size.y.mul(reach)).div(size);
  // Four looks into each square, spread evenly over it.
  const near = 0.25;
  const far = 0.75;
  const spots = [
    [near, near],
    [far, near],
    [near, far],
    [far, far],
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
  return vec4(mix(plain, total.div(weights), amount), 1);
}
