/**
 * Builds the shape of a floating island: the flat ground on top, and the rock
 * that hangs beneath it.
 *
 * The simulation's island is a flat disc. Everything out to the rim is ground
 * that units can stand on, so the top here is exactly flat out to the rim.
 * Beyond the rim it is all decoration. In places the land steps down to a
 * lower shoulder where trees and boulders stand, and elsewhere it rolls
 * straight over into cliff, so the island is not a round table. The rock below
 * is a band of rounded boulders, tapering to a cluster of hanging spires.
 *
 * The shape is made from a seed, so the same island always looks the same.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { cells3, clamp, fbm3, noise3, ridged3, smoothstep } from '../noise.ts';

export interface IslandShape {
  /** The middle of the island in three.js space. */
  readonly centreX: number;
  readonly centreZ: number;
  /** Structures stand inside this distance from the middle. */
  readonly buildRadius: number;
  /** The rim: the last ground a unit can stand on. */
  readonly rimRadius: number;
  /** Chooses the island's coastline and rock. */
  readonly seed: number;
}

export interface IslandDetail {
  /** How many steps around the island. */
  readonly segments: number;
  /** Rows of points down the cliff under the lip. */
  readonly cliffRings: number;
  /** Rows of points across the underside. */
  readonly bellyRings: number;
}

export const ISLAND_DETAIL = {
  full: { segments: 448, cliffRings: 22, bellyRings: 64 },
  reduced: { segments: 224, cliffRings: 12, bellyRings: 34 },
} as const satisfies Record<string, IslandDetail>;

/** How far below the ground the lowest spire hangs, roughly. */
export const ISLAND_DEPTH = 27;

/** The widest a shoulder reaches beyond the rim, in tiles. */
export const SHOULDER_REACH = 7.5;

/**
 * How far a wooded shoulder reaches beyond the rim in a given direction. It
 * is 0 where the cliff falls straight from the rim.
 */
export function shoulderWidth(shape: IslandShape, angle: number): number {
  const x = Math.cos(angle);
  const z = Math.sin(angle);
  const lobes = noise3(x * 1.3, z * 1.3, 5.7, shape.seed + 71) * 0.5 + 0.5;
  const bays = noise3(x * 3.3, z * 3.3, 1.9, shape.seed + 73) * 0.5 + 0.5;
  const open = smoothstep(0.38, 0.6, lobes * 0.8 + bays * 0.2);
  return open * (3.6 + 3.2 * bays);
}

/**
 * How far the land reaches from the middle in a given direction. Always a
 * little beyond the rim, so no unit ever stands on thin air, and never by the
 * same amount, so the coast is not a perfect circle.
 */
export function edgeRadius(shape: IslandShape, angle: number): number {
  const x = Math.cos(angle);
  const z = Math.sin(angle);
  const broad = noise3(x * 1.7, z * 1.7, 0.3, shape.seed) * 0.5 + 0.5;
  const fine = noise3(x * 6.1, z * 6.1, 4.2, shape.seed + 17) * 0.5 + 0.5;
  return shape.rimRadius + 0.2 + broad * 0.55 + fine * 0.3 + shoulderWidth(shape, angle);
}

/**
 * Where an island's brook runs. It rises in a pool at the foot of the step,
 * winds across the island's widest shoulder, and falls from the coast.
 */
export interface BrookCourse {
  /** The direction from the island's middle to where the brook falls, in radians. */
  readonly angle: number;
  /** How far past the rim the pool begins. */
  readonly from: number;
  /** How far past the rim the coast is, where the water falls. */
  readonly to: number;
  /** Shifts the brook's bends, so that no two islands' brooks wind alike. */
  readonly phase: number;
}

/** A brook needs a shoulder at least this wide, in tiles, and still this wide a little to each side. */
const BROOK_NEEDS = 4.4;
/** How far the pool reaches along the brook, and half its width at its widest. */
const POOL_LENGTH = 1.3;
const POOL_HALF_WIDTH = 1.5;
/** How deep the dell is that the brook runs in. */
const DELL_DEPTH = 0.26;

const _courses = new WeakMap<IslandShape, BrookCourse | null>();

/** The course of an island's brook, or null when no shoulder is wide enough for one. */
export function brookCourse(shape: IslandShape): BrookCourse | null {
  const known = _courses.get(shape);
  if (known !== undefined) return known;
  const steps = 240;
  let best = 0;
  let bestAngle = 0;
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const width = Math.min(
      shoulderWidth(shape, angle - 0.06),
      shoulderWidth(shape, angle),
      shoulderWidth(shape, angle + 0.06),
    );
    if (width > best) {
      best = width;
      bestAngle = angle;
    }
  }
  const course: BrookCourse | null =
    best < BROOK_NEEDS
      ? null
      : {
          angle: bestAngle,
          // Clear of the boulders that lie at the foot of the step.
          from: 2.2,
          to: edgeRadius(shape, bestAngle) - shape.rimRadius,
          phase: noise3(shape.seed * 0.137, 4.4, 8.1, shape.seed + 113) * Math.PI * 2,
        };
  _courses.set(shape, course);
  return course;
}

/** How far to one side of a straight line the brook has wandered, `beyond` the rim. */
function brookBend(course: BrookCourse, beyond: number): number {
  // It leaves the pool straight and meets the coast straight.
  const ease =
    smoothstep(course.from + 0.8, course.from + 2.2, beyond) *
    (1 - smoothstep(course.to - 1.6, course.to - 0.3, beyond));
  return Math.sin((beyond - course.from) * 1.05 + course.phase) * 0.6 * ease;
}

/**
 * Half the width of the brook's water, `beyond` the rim: a round pool first,
 * then a stream that widens a little toward the coast. 0 before the pool.
 */
export function brookHalfWidth(course: BrookCourse, beyond: number): number {
  if (beyond <= course.from) return 0;
  const along = Math.min(beyond, course.to);
  const stream = 0.6 + 0.22 * smoothstep(course.to - 2, course.to, along);
  const middle = course.from + POOL_LENGTH;
  if (along < middle) {
    const t = (middle - along) / POOL_LENGTH;
    return POOL_HALF_WIDTH * Math.sqrt(Math.max(0, 1 - t * t));
  }
  return stream + (POOL_HALF_WIDTH - stream) * (1 - smoothstep(0, 1.8, along - middle));
}

/**
 * How far a spot lies to the side of the middle of the brook, in tiles, with a
 * sign for which side. Infinity when the island has no brook or the spot is
 * nowhere near it.
 */
export function brookSide(shape: IslandShape, angle: number, beyond: number): number {
  const course = brookCourse(shape);
  if (course === null) return Infinity;
  let turn = (angle - course.angle) % (Math.PI * 2);
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  if (Math.abs(turn) > 0.6) return Infinity;
  return turn * (shape.rimRadius + beyond) - brookBend(course, beyond);
}

/** The direction, from the island's middle, of a spot a given way to the side of the brook. */
export function brookAngle(
  shape: IslandShape,
  course: BrookCourse,
  beyond: number,
  side: number,
): number {
  return course.angle + (brookBend(course, beyond) + side) / (shape.rimRadius + beyond);
}

/**
 * How much a spot belongs to the brook's dell: 1 in the water and at its
 * edge, fading to 0 a few strides up the bank.
 */
function brookNear(shape: IslandShape, course: BrookCourse, angle: number, beyond: number): number {
  const side = Math.abs(brookSide(shape, angle, beyond));
  if (!(side < 5)) return 0;
  const half = brookHalfWidth(course, Math.max(beyond, course.from + POOL_LENGTH * 0.5));
  const near = 1 - smoothstep(half + 0.25, half + 1.8, side);
  return near * smoothstep(course.from - 1.0, course.from + 0.2, beyond);
}

/**
 * How far below the play ground the land would lie at a spot beyond the rim
 * if no brook ran there. `beyond` is the distance past the rim in tiles. The
 * land is level for the first stride, steps down to the shoulder where there
 * is one, tips gently outward, and rolls over at the coast.
 */
function plainDrop(shape: IslandShape, angle: number, beyond: number): number {
  const x = Math.cos(angle);
  const z = Math.sin(angle);
  const width = edgeRadius(shape, angle) - shape.rimRadius;
  // A narrow strip of coast has no room for a shoulder: it only rolls over.
  const room = smoothstep(1.2, 2.8, width);
  const level = 0.85 + 0.6 * (noise3(x * 2.1, z * 2.1, 7.7, shape.seed + 79) * 0.5 + 0.5);
  const step = smoothstep(0.3, 1.3, beyond);
  const radius = shape.rimRadius + beyond;
  const roll = noise3(x * radius * 0.33, 3.3, z * radius * 0.33, shape.seed + 83) * 0.16;
  const tip = Math.max(0, beyond - 1.3) * 0.05;
  const lip = smoothstep(Math.max(0.15, width - 0.7), width, beyond) * 0.2;
  return room * step * (level + roll + tip) + lip;
}

/**
 * How far below the play ground the land lies at a spot beyond the rim.
 *
 * Where the brook runs, the land is a dell: level from one edge of the water
 * to the other, so the water lies flat in it, and rising up the banks to meet
 * the land around.
 */
export function shoulderDrop(shape: IslandShape, angle: number, beyond: number): number {
  if (beyond <= 0) return 0;
  const plain = plainDrop(shape, angle, beyond);
  const course = brookCourse(shape);
  if (course === null) return plain;
  const near = brookNear(shape, course, angle, beyond);
  if (near <= 0) return plain;
  const bed = plainDrop(shape, brookAngle(shape, course, beyond, 0), beyond) + DELL_DEPTH;
  return plain + (bed - plain) * near;
}

/** How high the land stands at a spot in three.js space. 0 everywhere inside the rim. */
export function landHeight(shape: IslandShape, x: number, z: number): number {
  const dx = x - shape.centreX;
  const dz = z - shape.centreZ;
  const beyond = Math.hypot(dx, dz) - shape.rimRadius;
  return beyond <= 0 ? 0 : -shoulderDrop(shape, Math.atan2(dz, dx), beyond);
}

function finish(
  positions: Float32Array,
  indices: Uint32Array,
  colours: Float32Array | null,
): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (colours !== null) geometry.setAttribute('color', new BufferAttribute(colours, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/** The ground: flat to the rim, then a short rounded lip down to where the rock begins. */
export function buildTopGeometry(shape: IslandShape, detail: IslandDetail): BufferGeometry {
  const segments = detail.segments;
  // Rows of points from the middle outward. The first few are shares of the
  // rim radius. Then come rows at set distances beyond the rim, close together,
  // to shape the step down. The last rows share out what is left to the coast.
  const inside = [0, 0.3, 0.6, 0.85, 1];
  const stepAt = [0.3, 0.5, 0.7, 0.9, 1.1, 1.3];
  const shares = [0.14, 0.28, 0.42, 0.56, 0.7, 0.82, 0.92, 1];
  const rows = { length: inside.length + stepAt.length + shares.length };
  const positions = new Float32Array(rows.length * segments * 3);
  for (let j = 0; j < segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    const width = edgeRadius(shape, angle) - shape.rimRadius;
    const stepEnd = Math.min(width, stepAt[stepAt.length - 1] ?? width);
    for (let i = 0; i < rows.length; i++) {
      let beyond: number;
      if (i < inside.length) {
        beyond = ((inside[i] ?? 1) - 1) * shape.rimRadius;
      } else if (i < inside.length + stepAt.length) {
        beyond = Math.min(width, stepAt[i - inside.length] ?? width);
      } else {
        beyond = stepEnd + (width - stepEnd) * (shares[i - inside.length - stepAt.length] ?? 1);
      }
      const radius = shape.rimRadius + beyond;
      const at = (i * segments + j) * 3;
      positions[at] = shape.centreX + Math.cos(angle) * radius;
      positions[at + 1] = -shoulderDrop(shape, angle, beyond);
      positions[at + 2] = shape.centreZ + Math.sin(angle) * radius;
    }
  }
  const indices = new Uint32Array((rows.length - 1) * segments * 6);
  let n = 0;
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const next = (j + 1) % segments;
      const a = i * segments + j;
      const b = i * segments + next;
      const c = (i + 1) * segments + j;
      const d = (i + 1) * segments + next;
      indices[n++] = a;
      indices[n++] = b;
      indices[n++] = c;
      indices[n++] = b;
      indices[n++] = d;
      indices[n++] = c;
    }
  }
  return finish(positions, indices, null);
}

/**
 * The rock under the island.
 *
 * Each point also carries three painted values for the shader, in the colour
 * attribute: red is how deep in a crease it sits (0 open, 1 buried), green is
 * how much moss and grass spills onto it from the lip, and blue is how far
 * down the island it is (0 at the lip, 1 at the lowest tip).
 */
export function buildRockGeometry(shape: IslandShape, detail: IslandDetail): BufferGeometry {
  const segments = detail.segments;
  const cliff = detail.cliffRings;
  const rings = cliff + detail.bellyRings + 1;
  const count = rings * segments;
  const base = new Float32Array(count * 3);
  /** How far below the play ground the rock begins, in each direction. */
  const tops = new Float32Array(segments);
  const seed = shape.seed;

  // First the smooth body: a cliff under the lip, then a tapering underside
  // with a few deeper spires.
  for (let j = 0; j < segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const coast = edgeRadius(shape, angle);
    // The rock begins where the ground's last row ends.
    const top = shoulderDrop(shape, angle, coast - shape.rimRadius);
    tops[j] = top;
    const cliffHeight = 4.6 + 2.2 * (noise3(cos * 2.3, sin * 2.3, 9.1, seed + 3) * 0.5 + 0.5);
    const depthHere = ISLAND_DEPTH * (0.74 + 0.2 * noise3(cos * 1.3, sin * 1.3, 2.2, seed + 5));
    for (let k = 0; k < rings; k++) {
      let radius: number;
      let depth: number;
      if (k <= cliff) {
        const u = k / cliff;
        radius = coast * (1 - 0.075 * Math.pow(u, 1.3));
        depth = top + cliffHeight * Math.pow(u, 0.9);
      } else {
        const s = (k - cliff) / (rings - 1 - cliff);
        radius = coast * 0.925 * Math.max(0.012, Math.pow(1 - s, 0.86));
        // The angle matters less and less toward the middle, where all meet.
        const deep = depthHere + (ISLAND_DEPTH * 0.86 - depthHere) * s;
        const foot = top + cliffHeight;
        depth = foot + (deep - foot) * (0.52 * s + 0.48 * Math.pow(s, 2.5));
        const x = cos * radius;
        const z = sin * radius;
        const spire = cells3(x / 7.5 + 3.1, 0.5, z / 7.5 + 8.7, seed + 9);
        const pull = Math.max(0, 1 - spire.distance * 1.55);
        depth += pull * pull * (2.5 + 7.5 * spire.id) * smoothstep(0.08, 0.45, s);
      }
      const at = (k * segments + j) * 3;
      base[at] = cos * radius;
      base[at + 1] = -depth;
      base[at + 2] = sin * radius;
    }
  }

  const indices = new Uint32Array((rings - 1) * segments * 6);
  let n = 0;
  for (let k = 0; k < rings - 1; k++) {
    for (let j = 0; j < segments; j++) {
      const next = (j + 1) % segments;
      const a = k * segments + j;
      const b = k * segments + next;
      const c = (k + 1) * segments + j;
      const d = (k + 1) * segments + next;
      indices[n++] = a;
      indices[n++] = b;
      indices[n++] = c;
      indices[n++] = b;
      indices[n++] = d;
      indices[n++] = c;
    }
  }

  // The smooth body's facing at each point says which way "outward" is.
  const smooth = finish(base.slice(), indices, null);
  const outward = smooth.getAttribute('normal');

  // Then push each point in or out to carve boulders, with creases between.
  const positions = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  for (let k = 0; k < rings; k++) {
    // The top row must stay put so it meets the ground's lip exactly.
    const hold = smoothstep(0, 3, k);
    for (let j = 0; j < segments; j++) {
      const i = k * segments + j;
      const x = base[i * 3] ?? 0;
      const y = base[i * 3 + 1] ?? 0;
      const z = base[i * 3 + 2] ?? 0;
      // Boulders are a little flatter than they are wide, like bedded stone.
      const stone = cells3(x / 4.1, y / 2.9, z / 4.1, seed + 21);
      const pebble = cells3(x / 1.05, y / 0.85, z / 1.05, seed + 33);
      const edge = stone.second - stone.distance;
      const crease = smoothstep(0, 0.26, edge);
      const bulge = 1 - smoothstep(0, 0.8, stone.distance);
      const smallCrease = smoothstep(0, 0.12, pebble.second - pebble.distance);
      const rough = fbm3(x * 0.33, y * 0.33, z * 0.33, 4, seed + 41);
      const ridge = ridged3(x * 0.9, y * 1.4, z * 0.9, 3, seed + 47);
      // Smooth, rounded boulders: the small roughness is kept faint, so the
      // rock is shaped by light and shade and not by grit.
      const push =
        (0.3 + bulge * 0.8) * crease * 1.25 -
        0.42 +
        rough * 0.42 +
        (smallCrease - 0.6) * 0.03 +
        (ridge - 0.5) * 0.07;
      const amount = push * hold;
      positions[i * 3] = shape.centreX + x + outward.getX(i) * amount;
      positions[i * 3 + 1] = y + outward.getY(i) * amount;
      positions[i * 3 + 2] = shape.centreZ + z + outward.getZ(i) * amount;

      colours[i * 3] = clamp(1 - crease * (0.85 + 0.15 * smallCrease), 0, 1);
      // Grass and moss creep down from the lip, further where the rock faces up.
      const facingUp = clamp(outward.getY(i) * 0.5 + 0.5, 0, 1);
      const reach = 1.3 + 2.4 * (noise3(x * 0.4, 1.7, z * 0.4, seed + 55) * 0.5 + 0.5);
      const belowLip = -y - (tops[j] ?? 0);
      colours[i * 3 + 1] = clamp(1 - belowLip / reach, 0, 1) * (0.55 + 0.45 * facingUp);
      colours[i * 3 + 2] = clamp(-y / ISLAND_DEPTH, 0, 1);
    }
  }
  smooth.dispose();
  return finish(positions, indices, colours);
}
