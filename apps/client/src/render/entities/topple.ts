/**
 * Which way a tall building is drawn falling when it topples.
 *
 * The simulation says which way it falls, and crushes whatever stands there.
 * The picture has to agree, or troops are seen crushed by a tower that fell
 * the other way.
 */
import type { Vector3 } from 'three/webgpu';

/**
 * The line on the ground that a toppling building turns about, in the
 * building's own directions. Turning the building about it by a positive
 * angle tips its top the way it falls.
 *
 * `toward` is the way it falls: an angle on the ground from east toward
 * north, in radians, as the simulation gives it. `turned` is the turn about
 * the vertical that the building already stands at.
 */
export function toppleAxis(toward: number, turned: number, out: Vector3): Vector3 {
  const way = toward + turned;
  return out.set(Math.sin(way), 0, -Math.cos(way));
}
