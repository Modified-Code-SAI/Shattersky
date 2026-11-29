/**
 * The soft darkening where surfaces meet (ambient occlusion), made once.
 *
 * Its result is read by every material in the scene (see pipeline.ts), so
 * three.js sets it up again whenever a material is first drawn, such as the
 * first troop of a new kind. Each time, it would write its program afresh
 * under a new name, and the graphics card would have to make it again, which
 * stops the picture for a moment in the middle of play. This one keeps what
 * it made the first time.
 */
import GTAONode from 'three/addons/tsl/display/GTAONode.js';
import type { Camera, Node, NodeBuilder } from 'three/webgpu';

class SteadyAO extends GTAONode {
  #made: Node | null | undefined = undefined;

  override setup(builder: NodeBuilder): Node | null | undefined {
    if (this.#made === undefined) this.#made = super.setup(builder);
    return this.#made;
  }
}

/** Like three.js's `ao`, but set up only once. */
export function steadyAO(depth: Node, normal: Node, camera: Camera): GTAONode {
  return new SteadyAO(depth, normal, camera);
}
