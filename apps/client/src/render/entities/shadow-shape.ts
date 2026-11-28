/**
 * Light shapes that cast a troop's shadow in its place.
 *
 * A troop's shadow on the ground is a soft smudge a hand's width across.
 * Drawing all of a troop's thousands of triangles a second time to make it is
 * a waste, and with two hundred troops on an island it is the largest single
 * cost in the picture. So a troop casts its shadow with a few boxes instead:
 * one for each bone, lying along the limb it moves and moving with it. The
 * boxes are never seen, only their shadow.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';

type Triple = [number, number, number];

/** A box is drawn a little smaller than what it stands for, so that it stays inside it. */
const SHRINK = 0.82;
/** A bone that moves fewer points than this gets no box. */
const FEWEST_POINTS = 4;

/** The corners of a box, as signs along its three axes. */
const CORNERS: readonly Triple[] = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
/** Its twelve triangles, each wound to face outward. */
const FACES: readonly number[] = [
  0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 6, 2, 3, 7, 6, 0, 7, 3, 0, 4, 7, 1, 2, 6,
  1, 6, 5,
];

/**
 * The three directions a cloud of points is spread along, longest first, from
 * the six different numbers of its spread (xx, yy, zz, xy, xz, yz). This is
 * the Jacobi method: it turns the cloud a little at a time until the three
 * directions no longer lean on one another.
 */
export function principalAxes(spread: readonly number[]): [Triple, Triple, Triple] {
  const [xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0] = spread;
  const a = [
    [xx, xy, xz],
    [xy, yy, yz],
    [xz, yz, zz],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const at = (m: number[][], row: number, column: number): number => m[row]?.[column] ?? 0;
  const set = (m: number[][], row: number, column: number, value: number): void => {
    const line = m[row];
    if (line !== undefined) line[column] = value;
  };
  for (let sweep = 0; sweep < 12; sweep++) {
    const off = Math.abs(at(a, 0, 1)) + Math.abs(at(a, 0, 2)) + Math.abs(at(a, 1, 2));
    if (off < 1e-12) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      const apq = at(a, p, q);
      if (Math.abs(apq) < 1e-15) continue;
      const theta = (at(a, q, q) - at(a, p, p)) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = at(a, k, p);
        const akq = at(a, k, q);
        set(a, k, p, c * akp - s * akq);
        set(a, k, q, s * akp + c * akq);
      }
      for (let k = 0; k < 3; k++) {
        const apk = at(a, p, k);
        const aqk = at(a, q, k);
        set(a, p, k, c * apk - s * aqk);
        set(a, q, k, s * apk + c * aqk);
      }
      for (let k = 0; k < 3; k++) {
        const vkp = at(v, k, p);
        const vkq = at(v, k, q);
        set(v, k, p, c * vkp - s * vkq);
        set(v, k, q, s * vkp + c * vkq);
      }
    }
  }
  const axes = [0, 1, 2].map((column) => ({
    size: at(a, column, column),
    axis: [at(v, 0, column), at(v, 1, column), at(v, 2, column)] as Triple,
  }));
  axes.sort((one, two) => two.size - one.size);
  const [first, second, third] = axes;
  if (first === undefined || second === undefined || third === undefined) {
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  }
  return [first.axis, second.axis, third.axis];
}

/**
 * Builds the boxes that cast a troop's shadow, from the troop's own shape.
 *
 * `shape` needs a `position` and a `skin` attribute. `skin` holds two bones
 * and how hard each pulls (see rig.ts). Every point is counted with the bone
 * that pulls on it hardest, and each bone gets one box around its points,
 * turned to lie along them. The result has the same two attributes and bends
 * with the same poses.
 */
export function shadowBoxes(shape: BufferGeometry): BufferGeometry {
  const position = shape.getAttribute('position');
  const skin = shape.getAttribute('skin');
  const groups = new Map<number, number[]>();
  for (let i = 0; i < position.count; i++) {
    const first = skin.getX(i);
    const second = skin.itemSize > 1 ? skin.getY(i) : first;
    const pullFirst = skin.itemSize > 2 ? skin.getZ(i) : 1;
    const pullSecond = skin.itemSize > 3 ? skin.getW(i) : 0;
    const bone = Math.round(pullSecond > pullFirst ? second : first);
    let group = groups.get(bone);
    if (group === undefined) {
      group = [];
      groups.set(bone, group);
    }
    group.push(i);
  }

  const positions: number[] = [];
  const skins: number[] = [];
  const indices: number[] = [];
  const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // Bones in rising order, so that the same troop always gives the same boxes.
  for (const bone of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(bone) ?? [];
    if (group.length < FEWEST_POINTS) continue;
    const mean: Triple = [0, 0, 0];
    for (const i of group) {
      mean[0] += position.getX(i);
      mean[1] += position.getY(i);
      mean[2] += position.getZ(i);
    }
    mean[0] /= group.length;
    mean[1] /= group.length;
    mean[2] /= group.length;
    const spread = [0, 0, 0, 0, 0, 0];
    for (const i of group) {
      const x = position.getX(i) - mean[0];
      const y = position.getY(i) - mean[1];
      const z = position.getZ(i) - mean[2];
      spread[0] = (spread[0] ?? 0) + x * x;
      spread[1] = (spread[1] ?? 0) + y * y;
      spread[2] = (spread[2] ?? 0) + z * z;
      spread[3] = (spread[3] ?? 0) + x * y;
      spread[4] = (spread[4] ?? 0) + x * z;
      spread[5] = (spread[5] ?? 0) + y * z;
    }
    const axes = principalAxes(spread);

    // How far the points reach along each direction, either way from the middle.
    const low: Triple = [Infinity, Infinity, Infinity];
    const high: Triple = [-Infinity, -Infinity, -Infinity];
    for (const i of group) {
      const from: Triple = [
        position.getX(i) - mean[0],
        position.getY(i) - mean[1],
        position.getZ(i) - mean[2],
      ];
      for (let axis = 0; axis < 3; axis++) {
        const along = dot(from, axes[axis] ?? [0, 0, 0]);
        low[axis] = Math.min(low[axis] ?? 0, along);
        high[axis] = Math.max(high[axis] ?? 0, along);
      }
    }
    const longest = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
    if (!(longest > 0)) continue;
    const middle: Triple = [0, 0, 0];
    const half: Triple = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      middle[axis] = ((low[axis] ?? 0) + (high[axis] ?? 0)) / 2;
      // A flat sheet, such as a cloak, still gets a little thickness.
      half[axis] = Math.max(longest * 0.02, (((high[axis] ?? 0) - (low[axis] ?? 0)) / 2) * SHRINK);
    }

    const base = positions.length / 3;
    for (const corner of CORNERS) {
      const point: Triple = [mean[0], mean[1], mean[2]];
      for (let axis = 0; axis < 3; axis++) {
        const direction = axes[axis] ?? [0, 0, 0];
        const along = (middle[axis] ?? 0) + (corner[axis] ?? 0) * (half[axis] ?? 0);
        point[0] += direction[0] * along;
        point[1] += direction[1] * along;
        point[2] += direction[2] * along;
      }
      positions.push(point[0], point[1], point[2]);
      // The whole box goes with its one bone.
      skins.push(bone, bone, 1, 0);
    }
    // Turning the cloud can leave the three directions left-handed, which
    // would turn every face inside out. Facing is put right here.
    const [u, v, w] = axes;
    const handed =
      u[0] * (v[1] * w[2] - v[2] * w[1]) -
      u[1] * (v[0] * w[2] - v[2] * w[0]) +
      u[2] * (v[0] * w[1] - v[1] * w[0]);
    for (let face = 0; face < FACES.length; face += 3) {
      const one = base + (FACES[face] ?? 0);
      const two = base + (FACES[face + 1] ?? 0);
      const three = base + (FACES[face + 2] ?? 0);
      if (handed >= 0) indices.push(one, two, three);
      else indices.push(one, three, two);
    }
  }

  const made = new BufferGeometry();
  made.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  made.setAttribute('skin', new BufferAttribute(new Float32Array(skins), 4));
  made.setIndex(indices);
  return made;
}
