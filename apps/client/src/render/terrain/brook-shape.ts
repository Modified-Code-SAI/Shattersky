/**
 * The shape of an island's brook: a pool, a stream in a pebbled bed, and the
 * waterfall where it leaves the island.
 *
 * The brook's course is part of the island's shape (see island-shape.ts), so
 * the land dips for it and nothing grows in it. This file lays the water along
 * that course as one ribbon. On the ground the ribbon lies just above the
 * land, with a strip of pebbles down each side. At the coast it leaves the
 * land and falls in an arc, a little rounded, thinning to spray before it
 * reaches the clouds.
 *
 * Each point carries what the material needs to paint moving water:
 * - `uv`: how far across the water it is, from -1 to 1 at the water's edges,
 *   and how many seconds the water takes to reach it from the spring.
 * - `color`: red is how much it is falling (0 on the ground, 1 in the air),
 *   green is how much it is bank (0 on the water, 1 at the bank's outer edge),
 *   and blue is how solid it is (1, down to 0 where the fall thins away).
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { smoothstep } from '../noise.ts';
import {
  brookAngle,
  brookCourse,
  brookHalfWidth,
  landHeight,
  type BrookCourse,
  type IslandShape,
} from './island-shape.ts';

/** How wide the strip of pebbles is on each side of the water, in tiles. */
const BANK = 0.5;
/** How far the water lies above the land under it, and the outer edge of its banks. */
const WATER_LIFT = 0.05;
const BANK_LIFT = 0.02;
/** How fast the stream runs, in tiles a second. */
export const BROOK_SPEED = 0.8;
/** How fast the water leaves the coast, and how hard it is pulled down. */
const LEAP = 1.4;
const PULL = 9;
/** How far the waterfall drops before the last of it has thinned away. */
export const FALL_DEPTH = 24;
/** Points across the ribbon: two bank edges, two water edges and three between. */
const ACROSS = [-1, -1, -0.55, 0, 0.55, 1, 1] as const;

/** How long the water takes to fall from the coast until the last of it is gone, in seconds. */
export const FALL_SECONDS = Math.sqrt((2 * FALL_DEPTH) / PULL);

/** The brook's leap from the coast: where it leaves the land, and which way it goes. */
export interface BrookFall {
  /** The middle of the water at the coast. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The level direction it leaves in. */
  readonly outX: number;
  readonly outZ: number;
  /** Half the water's width at the coast. */
  readonly half: number;
}

export function brookFall(shape: IslandShape, course: BrookCourse): BrookFall {
  const outX = Math.cos(course.angle);
  const outZ = Math.sin(course.angle);
  const radius = shape.rimRadius + course.to;
  const x = shape.centreX + outX * radius;
  const z = shape.centreZ + outZ * radius;
  return {
    x,
    y: landHeight(shape, x, z) + WATER_LIFT,
    z,
    outX,
    outZ,
    half: brookHalfWidth(course, course.to),
  };
}

/** How far out from the coast and how far down the middle of the fall is after some seconds. */
export function fallReach(seconds: number): { out: number; drop: number } {
  return { out: LEAP * seconds, drop: 0.5 * PULL * seconds * seconds };
}

/** Where the rows of points lie along the brook: close together round the head of the pool. */
function rowsAlong(course: BrookCourse): number[] {
  const rows = [0, 0.02, 0.07, 0.15, 0.27, 0.42, 0.6, 0.8].map((step) => course.from + step);
  for (let at = course.from + 1; at < course.to - 0.1; at += 0.2) rows.push(at);
  rows.push(course.to);
  return rows;
}

/** The moments of the fall at which rows of points lie, in seconds after leaving the coast. */
function rowsDown(): number[] {
  const end = FALL_SECONDS;
  const rows = [0.04, 0.09, 0.15, 0.22, 0.3];
  for (let at = 0.4; at < end; at += 0.1) rows.push(at);
  rows.push(end);
  return rows;
}

/** The brook's water as one mesh in world space, or null when the island has no brook. */
export function buildBrookGeometry(shape: IslandShape): BufferGeometry | null {
  const course = brookCourse(shape);
  if (course === null) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const point = (
    x: number,
    y: number,
    z: number,
    across: number,
    seconds: number,
    falling: number,
    bank: number,
    solid: number,
  ): void => {
    positions.push(x, y, z);
    uvs.push(across, seconds);
    colours.push(falling, bank, solid);
  };

  // On the ground: each row runs across the brook at one distance from the rim.
  const along = rowsAlong(course);
  for (const beyond of along) {
    const half = brookHalfWidth(course, beyond);
    const seconds = (beyond - course.from) / BROOK_SPEED;
    ACROSS.forEach((share, column) => {
      const edge = column === 0 || column === ACROSS.length - 1;
      const side = share * half + (edge ? Math.sign(share) * BANK : 0);
      const angle = brookAngle(shape, course, beyond, side);
      const radius = shape.rimRadius + beyond;
      const x = shape.centreX + Math.cos(angle) * radius;
      const z = shape.centreZ + Math.sin(angle) * radius;
      const y = landHeight(shape, x, z) + (edge ? BANK_LIFT : WATER_LIFT);
      point(x, y, z, edge ? share * 1.6 : share, seconds, 0, edge ? 1 : 0, 1);
    });
  }

  // In the air: each row is one moment of the fall. The water keeps the speed
  // it left with and is pulled down, so the rows draw apart as it gathers pace.
  const fall = brookFall(shape, course);
  const { outX, outZ } = fall;
  const acrossX = -outZ;
  const acrossZ = outX;
  const lipX = fall.x;
  const lipY = fall.y;
  const lipZ = fall.z;
  const lipHalf = fall.half;
  const lipSeconds = (course.to - course.from) / BROOK_SPEED;
  const down = rowsDown();
  const end = down[down.length - 1] ?? 1;
  for (const seconds of down) {
    const { out, drop } = fallReach(seconds);
    // It draws together as it leaves the lip, then spreads into spray.
    const half =
      lipHalf * (1 - 0.15 * smoothstep(0, 0.6, seconds)) + 1.5 * smoothstep(0.6, end, seconds);
    // The way the sheet faces: out from the cliff and a little up.
    const speed = Math.hypot(LEAP, PULL * seconds);
    const faceOut = (PULL * seconds) / speed;
    const faceUp = LEAP / speed;
    const round = smoothstep(0, 0.5, seconds) * 0.45;
    const falling = smoothstep(0, 0.35, seconds);
    const solid = 1 - smoothstep(end * 0.62, end, seconds);
    ACROSS.forEach((share, column) => {
      const edge = column === 0 || column === ACROSS.length - 1;
      // The edges are feathered: a little wider than the water, and see-through.
      const side = share * half * (edge ? 1.3 : 1);
      const bulge = edge ? 0 : Math.sqrt(1 - share * share) * half * round;
      point(
        lipX + outX * (out + faceOut * bulge) + acrossX * side,
        lipY - drop + faceUp * bulge,
        lipZ + outZ * (out + faceOut * bulge) + acrossZ * side,
        edge ? share * 1.3 : share,
        lipSeconds + seconds,
        falling,
        0,
        edge ? 0 : solid,
      );
    });
  }

  const columns = ACROSS.length;
  const rows = along.length + down.length;
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}
