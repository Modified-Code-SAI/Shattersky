/**
 * Firms up the edges of the finished picture.
 *
 * Smoothing edges over time, and the brush after it, both leave every edge a
 * touch softer than it was drawn. This puts that back. For every point it
 * looks at the four points beside it and pushes the point away from their
 * average, but only as far as the brightest and darkest of them allow, so an
 * edge gets firmer without growing a bright or dark rim, and a flat area is
 * left exactly as it was.
 *
 * The method is AMD's "robust contrast-adaptive sharpening", published under
 * the MIT licence and logged in docs/licences.md. It reads the picture five
 * times for each point, which costs next to nothing.
 */
import { convertToTexture, float, max, min, textureSize, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

/** The method's own limit on how far a point may be pushed. */
const MOST = 0.25 - 1 / 16;

/**
 * `picture` must already be in screen brightness, 0 to 1, as the eye sees it.
 * `amount` runs from 0, which leaves the picture exactly as it is, to 1.
 */
export function sharpenEdges(
  picture: Node,
  amount: FloatNode,
  track?: (resource: { dispose(): void }) => void,
): Node<'vec4'> {
  const image = convertToTexture(picture);
  track?.(image);
  const at = uv();
  // The typings do not say that a texture's size is a pair of whole numbers.
  const step = vec2(1).div(vec2(textureSize(image) as unknown as Node<'ivec2'>));
  const beside = (x: number, y: number): Vec3Node =>
    image.sample(at.add(vec2(x, y).mul(step))).rgb.clamp(0, 1);

  const middle: Vec3Node = image.sample(at).rgb.clamp(0, 1);
  const up = beside(0, -1);
  const left = beside(-1, 0);
  const right = beside(1, 0);
  const down = beside(0, 1);

  const darkest: Vec3Node = min(min(up, left), min(right, down));
  const brightest: Vec3Node = max(max(up, left), max(right, down));
  // How far the point can be pushed before it would leave what a screen can
  // show, or pass the darkest or brightest of its neighbours.
  const toBlack: Vec3Node = min(darkest, middle).div(max(brightest.mul(4), 0.0001));
  const toWhite: Vec3Node = vec3(1)
    .sub(max(brightest, middle))
    .div(min(darkest.mul(4).sub(4), -0.0001));
  const room: Vec3Node = max(toBlack.negate(), toWhite);
  const push: FloatNode = max(float(-MOST), min(max(room.r, max(room.g, room.b)), 0)).mul(amount);

  const around: Vec3Node = up.add(left).add(right).add(down);
  return vec4(around.mul(push).add(middle).div(push.mul(4).add(1)), 1);
}
