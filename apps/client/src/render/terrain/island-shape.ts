/**
 * Builds the shape of a floating island: the flat ground on top, and the rock
 * that hangs beneath it.
 *
 * The simulation's island is a flat disc. Everything out to the rim is ground
 * that units can stand on, so the top here is exactly flat out to the rim and
 * only then rolls over into cliff. The rock below is decoration: a band of
 * rounded boulders under the lip, tapering to a cluster of hanging spires.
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

/**
 * How far the ground reaches from the middle in a given direction. Always a
 * little beyond the rim, so no unit ever stands on thin air, and never by the
 * same amount, so the coast is not a perfect circle.
 */
export function edgeRadius(shape: IslandShape, angle: number): number {
  const x = Math.cos(angle);
  const z = Math.sin(angle);
  const broad = noise3(x * 1.7, z * 1.7, 0.3, shape.seed) * 0.5 + 0.5;
  const fine = noise3(x * 6.1, z * 6.1, 4.2, shape.seed + 17) * 0.5 + 0.5;
  return shape.rimRadius + 0.2 + broad * 0.55 + fine * 0.3;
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
  // Each row is [how far out, how far below the ground]. Distances at or
  // below 1 are a share of the rim radius. Above 1 they run from the rim (1)
  // to the coast (2).
  const rows: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.3, 0],
    [0.6, 0],
    [0.85, 0],
    [1, 0],
    [1.55, 0.02],
    [1.85, 0.07],
    [2, 0.2],
  ];
  const positions = new Float32Array(rows.length * segments * 3);
  for (let j = 0; j < segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    const coast = edgeRadius(shape, angle);
    rows.forEach(([out, drop], i) => {
      const radius =
        out <= 1 ? out * shape.rimRadius : shape.rimRadius + (coast - shape.rimRadius) * (out - 1);
      const at = (i * segments + j) * 3;
      positions[at] = shape.centreX + Math.cos(angle) * radius;
      positions[at + 1] = -drop;
      positions[at + 2] = shape.centreZ + Math.sin(angle) * radius;
    });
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
  const seed = shape.seed;

  // First the smooth body: a cliff under the lip, then a tapering underside
  // with a few deeper spires.
  for (let j = 0; j < segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const coast = edgeRadius(shape, angle);
    const cliffHeight = 4.6 + 2.2 * (noise3(cos * 2.3, sin * 2.3, 9.1, seed + 3) * 0.5 + 0.5);
    const depthHere = ISLAND_DEPTH * (0.74 + 0.2 * noise3(cos * 1.3, sin * 1.3, 2.2, seed + 5));
    for (let k = 0; k < rings; k++) {
      let radius: number;
      let depth: number;
      if (k <= cliff) {
        const u = k / cliff;
        radius = coast * (1 - 0.075 * Math.pow(u, 1.3));
        depth = 0.2 + cliffHeight * Math.pow(u, 0.9);
      } else {
        const s = (k - cliff) / (rings - 1 - cliff);
        radius = coast * 0.925 * Math.max(0.012, Math.pow(1 - s, 0.86));
        // The angle matters less and less toward the middle, where all meet.
        const deep = depthHere + (ISLAND_DEPTH * 0.86 - depthHere) * s;
        depth = cliffHeight + (deep - cliffHeight) * (0.52 * s + 0.48 * Math.pow(s, 2.5));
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
      const stone = cells3(x / 2.9, y / 2.1, z / 2.9, seed + 21);
      const pebble = cells3(x / 1.05, y / 0.85, z / 1.05, seed + 33);
      const edge = stone.second - stone.distance;
      const crease = smoothstep(0, 0.16, edge);
      const bulge = 1 - smoothstep(0, 0.8, stone.distance);
      const smallCrease = smoothstep(0, 0.12, pebble.second - pebble.distance);
      const rough = fbm3(x * 0.33, y * 0.33, z * 0.33, 4, seed + 41);
      const ridge = ridged3(x * 0.9, y * 1.4, z * 0.9, 3, seed + 47);
      // Smooth, rounded boulders: the small roughness is kept faint, so the
      // rock is shaped by light and shade and not by grit.
      const push =
        (0.3 + bulge * 0.8) * crease * 1.05 -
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
      colours[i * 3 + 1] = clamp(1 - -y / reach, 0, 1) * (0.55 + 0.45 * facingUp);
      colours[i * 3 + 2] = clamp(-y / ISLAND_DEPTH, 0, 1);
    }
  }
  smooth.dispose();
  return finish(positions, indices, colours);
}
