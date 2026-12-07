/**
 * What stands on an island's wooded shoulders, and its shapes: boulders,
 * bushes and trees.
 *
 * All of it is decoration beyond the rim, where no unit ever walks. It is
 * there to break the island's round edge and to frame the stronghold in
 * green, as in the painting the game's look follows. Everything is made from
 * the island's seed, so every player sees the same wood.
 *
 * The trees and bushes built here are stand-ins: soft pads of leaves on a
 * leaning trunk. Where the art pipeline's models are given, those are planted
 * in the same places.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { noise3, seededRandom, smoothstep } from '../noise.ts';
import {
  brookCourse,
  brookHalfWidth,
  brookSide,
  edgeRadius,
  landHeight,
  type IslandShape,
} from './island-shape.ts';
import { ISLAND_COLOURS } from './palette.ts';

export interface Boulder {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half its width, in tiles. */
  readonly size: number;
  readonly turn: number;
  /** How much moss sits on top, from 0 to 1. */
  readonly moss: number;
}

export interface Bush {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
}

export interface Tree {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly height: number;
  /** How far its crown may reach from its trunk before it would hang over the play ground. */
  readonly room: number;
}

export interface Scatter {
  readonly boulders: readonly Boulder[];
  readonly bushes: readonly Bush[];
  readonly trees: readonly Tree[];
  /** Low grassy humps. Only drawn when the art pipeline's models are there. */
  readonly mounds: readonly Bush[];
}

/** The art pipeline's scenery, by kind. A kind with no models keeps its stand-ins. */
export interface SceneryModels {
  readonly trees: readonly BufferGeometry[];
  readonly bushes: readonly BufferGeometry[];
  readonly mounds: readonly BufferGeometry[];
}

/** The nearest a tree's trunk stands to the rim, in tiles. */
export const TREE_CLEARANCE = 2.6;
/** How many places are tried for a tree. About one in six takes. */
const TREE_TRIES = 420;

interface Spot {
  readonly x: number;
  readonly z: number;
  readonly reach: number;
}

function clear(
  taken: readonly Spot[],
  x: number,
  z: number,
  reach: number,
  slack: number,
): boolean {
  for (const spot of taken) {
    if (Math.hypot(spot.x - x, spot.z - z) < (spot.reach + reach) * slack) return false;
  }
  return true;
}

/** Chooses where every boulder, bush and tree of an island stands. */
export function scatterShoulders(shape: IslandShape): Scatter {
  const random = seededRandom(shape.seed + 4001);
  const boulders: Boulder[] = [];
  const bushes: Bush[] = [];
  const trees: Tree[] = [];
  const stones: Spot[] = [];
  const trunks: Spot[] = [];
  const shrubs: Spot[] = [];

  const at = (angle: number, beyond: number): { x: number; z: number } => ({
    x: shape.centreX + Math.cos(angle) * (shape.rimRadius + beyond),
    z: shape.centreZ + Math.sin(angle) * (shape.rimRadius + beyond),
  });
  const widthAt = (angle: number): number => edgeRadius(shape, angle) - shape.rimRadius;
  // Nothing stands in the brook. `reach` is how near the water's edge a thing may come.
  const course = brookCourse(shape);
  const wet = (x: number, z: number, reach: number): boolean => {
    if (course === null) return false;
    const dx = x - shape.centreX;
    const dz = z - shape.centreZ;
    const beyond = Math.hypot(dx, dz) - shape.rimRadius;
    if (beyond < course.from - reach) return false;
    const side = Math.abs(brookSide(shape, Math.atan2(dz, dx), beyond));
    return side < brookHalfWidth(course, Math.max(beyond, course.from + 0.3)) + reach;
  };
  const stone = (x: number, y: number, z: number, size: number): void => {
    // Boulders may lean on each other, as fallen rock does.
    if (!clear(stones, x, z, size, 0.62)) return;
    const turn = random() * Math.PI * 2;
    const moss = random();
    // A boulder may sit at the water's edge, but not in the water.
    if (wet(x, z, size * 0.7)) return;
    stones.push({ x, z, reach: size });
    boulders.push({ x, y, z, size, turn, moss });
  };

  // Boulders at the foot of the step and along narrow coast, so the rim is
  // never one clean line. Big ones first, so the small ones gather round them.
  for (let i = 0; i < 110; i++) {
    const angle = random() * Math.PI * 2;
    const width = widthAt(angle);
    const size = i < 34 ? 0.95 + random() * 0.75 : 0.4 + random() * 0.5;
    // Far enough out that no part of it rises through the play ground.
    const clearOfRim = 0.3 + size * 0.75;
    if (width >= 2.4) {
      const { x, z } = at(angle, clearOfRim + random() * 0.7);
      // Sunk a little into the ground, and never standing above the play ground by much.
      const y = Math.min(landHeight(shape, x, z) + size * 0.3, 0.22 - size * 0.66);
      stone(x, y, z, size);
    } else if (random() < 0.55) {
      // On narrow coast a boulder bulges from the top of the cliff.
      const { x, z } = at(angle, Math.max(width + 0.15, clearOfRim) + random() * 0.4);
      stone(x, -0.25 - size * 0.5 - random() * 0.4, z, size);
    }
  }
  // Boulders out on the shoulders, more of them toward the coast.
  for (let i = 0; i < 60; i++) {
    const angle = random() * Math.PI * 2;
    const width = widthAt(angle);
    if (width < 2.6) continue;
    const share = Math.sqrt(random());
    const size = i < 16 ? 0.8 + random() * 0.7 : 0.34 + random() * 0.45;
    const { x, z } = at(angle, 2.1 + (width - 2.2) * share);
    stone(x, landHeight(shape, x, z) + size * 0.2, z, size);
  }

  // Trees, where a shoulder is wide enough to hold one. They stand thick, as
  // in the painting: a wood round the stronghold, not a tree here and there.
  for (let i = 0; i < TREE_TRIES; i++) {
    const angle = random() * Math.PI * 2;
    const width = widthAt(angle);
    if (width < 3.8) continue;
    // Far enough out that no crown hangs over the play ground.
    const beyond = TREE_CLEARANCE + (width - 3.6) * random();
    const { x, z } = at(angle, beyond);
    // Trees stand in groves, with open ground between them.
    const grove = noise3(x * 0.3, 2.9, z * 0.3, shape.seed + 97) * 0.5 + 0.5;
    if (random() > smoothstep(0.2, 0.46, grove)) continue;
    if (!clear(trunks, x, z, 0.95, 1) || !clear(stones, x, z, 0.3, 1)) continue;
    const height = 2.3 + random() * 1.3;
    // A tree may lean over the brook, with its trunk on the bank.
    if (wet(x, z, 0.5)) continue;
    trunks.push({ x, z, reach: 0.95 });
    trees.push({ x, y: landHeight(shape, x, z) - 0.05, z, height, room: beyond - 0.3 });
  }

  // Bushes fill in between, thickest in clumps.
  for (let i = 0; i < 260; i++) {
    const angle = random() * Math.PI * 2;
    const width = widthAt(angle);
    if (width < 2.4) continue;
    const size = 0.32 + random() * 0.46;
    const { x, z } = at(angle, 1.25 + size + (width - 2.3) * random());
    const clump = noise3(x * 0.45, 0.7, z * 0.45, shape.seed + 91) * 0.5 + 0.5;
    if (random() > smoothstep(0.3, 0.62, clump)) continue;
    if (!clear(shrubs, x, z, size, 0.7) || !clear(trunks, x, z, size - 0.75, 1)) continue;
    if (wet(x, z, size * 0.8)) continue;
    shrubs.push({ x, z, reach: size });
    bushes.push({ x, y: landHeight(shape, x, z), z, size });
  }

  // Grassy humps lie in drifts over the open ground between the groves.
  const mounds: Bush[] = [];
  const humps: Spot[] = [];
  for (let i = 0; i < 240; i++) {
    const angle = random() * Math.PI * 2;
    const width = widthAt(angle);
    if (width < 2.4) continue;
    const size = 0.3 + random() * 0.4;
    const { x, z } = at(angle, 1.25 + size + (width - 2.3) * random());
    const drift = noise3(x * 0.38, 5.1, z * 0.38, shape.seed + 101) * 0.5 + 0.5;
    if (random() > smoothstep(0.35, 0.6, drift)) continue;
    if (!clear(humps, x, z, size, 0.8) || !clear(stones, x, z, size, 0.9)) continue;
    if (wet(x, z, size)) continue;
    humps.push({ x, z, reach: size });
    mounds.push({ x, y: landHeight(shape, x, z), z, size });
  }
  return { boulders, bushes, trees, mounds };
}

/** Collects points and triangles from many shapes into one mesh. */
export class Gather {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly sways: number[] = [];
  readonly indices: number[] = [];

  get count(): number {
    return this.positions.length / 3;
  }

  finish(withSway: boolean): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colours), 3));
    if (withSway) {
      geometry.setAttribute('sway', new BufferAttribute(new Float32Array(this.sways), 1));
    }
    geometry.setIndex(new BufferAttribute(new Uint32Array(this.indices), 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

export interface Lump {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half its size along its own three axes. */
  readonly wide: number;
  readonly tall: number;
  readonly deep: number;
  readonly turn: number;
  /** How uneven its surface is, as a share of its size. */
  readonly lumpy: number;
  /** How much its underside is flattened, from 0 (round) to 1 (flat). */
  readonly flatUnder: number;
  /** How far its facing is rounded off toward a plain ball, from 0 to 1. */
  readonly puff: number;
  readonly seed: number;
  /** Points around, and rows from bottom to top. */
  readonly around: number;
  readonly rows: number;
  /** The colour and sway of a point, given how high on the lump it is (0 to 1). */
  paint(up: number, out: [number, number, number, number]): void;
}

const _paint: [number, number, number, number] = [0, 0, 0, 0];

/** Adds a soft, uneven ball: the one shape behind boulders, bushes and leaves. */
export function addLump(into: Gather, lump: Lump): void {
  const first = into.count;
  const { around, rows } = lump;
  const cos = Math.cos(lump.turn);
  const sin = Math.sin(lump.turn);
  // One point at the bottom, rows of points between, one at the top.
  const total = (rows - 1) * around + 2;
  const local = new Float32Array(total * 3);
  let n = 0;
  const place = (dx: number, dy: number, dz: number): void => {
    const bump =
      1 +
      lump.lumpy * noise3(dx * 1.7 + 3.1, dy * 1.7 + 1.3, dz * 1.7 + 7.9, lump.seed) +
      lump.lumpy * 0.45 * noise3(dx * 3.9, dy * 3.9, dz * 3.9, lump.seed + 5);
    const under = dy < 0 ? 1 - lump.flatUnder * 0.6 : 1;
    const x = dx * lump.wide * bump;
    const y = dy * lump.tall * bump * under;
    const z = dz * lump.deep * bump;
    local[n * 3] = x * cos + z * sin;
    local[n * 3 + 1] = y;
    local[n * 3 + 2] = z * cos - x * sin;
    n++;
  };
  place(0, -1, 0);
  for (let row = 1; row < rows; row++) {
    const tilt = (row / rows) * Math.PI;
    const dy = -Math.cos(tilt);
    const ring = Math.sin(tilt);
    for (let k = 0; k < around; k++) {
      const spin = ((k + (row % 2) * 0.5) / around) * Math.PI * 2;
      place(Math.cos(spin) * ring, dy, Math.sin(spin) * ring);
    }
  }
  place(0, 1, 0);

  const indices: number[] = [];
  const ringAt = (row: number, k: number): number => 1 + (row - 1) * around + (k % around);
  for (let k = 0; k < around; k++) {
    indices.push(0, ringAt(1, k), ringAt(1, k + 1));
    indices.push(total - 1, ringAt(rows - 1, k + 1), ringAt(rows - 1, k));
  }
  for (let row = 1; row < rows - 1; row++) {
    for (let k = 0; k < around; k++) {
      const a = ringAt(row, k);
      const b = ringAt(row, k + 1);
      const c = ringAt(row + 1, k);
      const d = ringAt(row + 1, k + 1);
      indices.push(a, c, b, b, c, d);
    }
  }

  // Which way each point faces: the average of the triangles around it.
  const facing = new Float32Array(total * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const a = (indices[i] ?? 0) * 3;
    const b = (indices[i + 1] ?? 0) * 3;
    const c = (indices[i + 2] ?? 0) * 3;
    const ux = (local[b] ?? 0) - (local[a] ?? 0);
    const uy = (local[b + 1] ?? 0) - (local[a + 1] ?? 0);
    const uz = (local[b + 2] ?? 0) - (local[a + 2] ?? 0);
    const vx = (local[c] ?? 0) - (local[a] ?? 0);
    const vy = (local[c + 1] ?? 0) - (local[a + 1] ?? 0);
    const vz = (local[c + 2] ?? 0) - (local[a + 2] ?? 0);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const at of [a, b, c]) {
      facing[at] = (facing[at] ?? 0) + nx;
      facing[at + 1] = (facing[at + 1] ?? 0) + ny;
      facing[at + 2] = (facing[at + 2] ?? 0) + nz;
    }
  }

  const size = Math.max(lump.wide, lump.tall, lump.deep);
  for (let i = 0; i < total; i++) {
    const x = local[i * 3] ?? 0;
    const y = local[i * 3 + 1] ?? 0;
    const z = local[i * 3 + 2] ?? 0;
    let nx = facing[i * 3] ?? 0;
    let ny = facing[i * 3 + 1] ?? 1;
    let nz = facing[i * 3 + 2] ?? 0;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    // Rounded off toward a plain ball, so light falls on it softly.
    const away = Math.hypot(x, y, z) || 1;
    nx += (x / away - nx) * lump.puff;
    ny += (y / away + 0.25 - ny) * lump.puff;
    nz += (z / away - nz) * lump.puff;
    const again = Math.hypot(nx, ny, nz) || 1;
    into.positions.push(lump.x + x, lump.y + y, lump.z + z);
    into.normals.push(nx / again, ny / again, nz / again);
    lump.paint(Math.min(1, Math.max(0, (y / size) * 0.5 + 0.5)), _paint);
    into.colours.push(_paint[0], _paint[1], _paint[2]);
    into.sways.push(_paint[3]);
  }
  for (const index of indices) into.indices.push(first + index);
}

/**
 * Every boulder of an island as one mesh. The colour attribute carries the
 * island rock's three painted values: how deep in a crease a point sits, how
 * much moss it has, and how far down the island it is.
 */
export function buildBoulderGeometry(scatter: Scatter, seed: number): BufferGeometry {
  const gather = new Gather();
  const random = seededRandom(seed + 4409);
  scatter.boulders.forEach((boulder, index) => {
    const big = boulder.size > 0.7;
    addLump(gather, {
      x: boulder.x,
      y: boulder.y,
      z: boulder.z,
      wide: boulder.size,
      tall: boulder.size * (0.6 + random() * 0.2),
      deep: boulder.size * (0.78 + random() * 0.34),
      turn: boulder.turn,
      lumpy: 0.2,
      flatUnder: 0.2,
      puff: 0.15,
      seed: seed + index * 13,
      around: big ? 18 : 11,
      rows: big ? 11 : 7,
      paint: (up, out) => {
        // Dirt and shade where it meets the ground, a little moss on top of some.
        out[0] = 0.12 + 0.75 * (1 - smoothstep(0.15, 0.5, up));
        out[1] = boulder.moss * 0.42 * smoothstep(0.45, 0.95, up);
        out[2] = 0;
        out[3] = 0;
      },
    });
  });
  return gather.finish(false);
}

/** A palette colour as three plain numbers, in the form shaders work with. */
export function swatch(hex: number): readonly [number, number, number] {
  const colour = new Color(hex);
  return [colour.r, colour.g, colour.b];
}

const LEAF_SUN = swatch(ISLAND_COLOURS.leafSun);
const LEAF_DEEP = swatch(ISLAND_COLOURS.leafDeep);
const BARK = swatch(ISLAND_COLOURS.bark);

/** How finely a lump is cut: points around it, and rows from bottom to top. */
export interface LumpMesh {
  readonly around: number;
  readonly rows: number;
}

/** A pad of leaves on a tree seen close, and one on a bush. */
const FINE: LumpMesh = { around: 13, rows: 8 };
const PLAIN: LumpMesh = { around: 9, rows: 6 };

/** One pad of leaves: lit on top, in its own shade beneath. */
export function leaves(
  gather: Gather,
  random: () => number,
  seed: number,
  spot: { x: number; y: number; z: number },
  size: number,
  flat: number,
  warmth: number,
  sway: number,
  mesh: LumpMesh,
): void {
  // Each pad leans a little toward yellow or toward deep green.
  const lean = warmth + (random() - 0.5) * 0.3;
  addLump(gather, {
    x: spot.x,
    y: spot.y,
    z: spot.z,
    wide: size * (0.9 + random() * 0.25),
    tall: size * flat,
    deep: size * (0.9 + random() * 0.25),
    turn: random() * Math.PI * 2,
    lumpy: 0.32,
    flatUnder: 0.8,
    puff: 0.55,
    seed,
    around: mesh.around,
    rows: mesh.rows,
    paint: (up, out) => {
      // Light gathers on top of a pad and its underside sits in its own shade.
      const lit = smoothstep(0.25, 0.85, up);
      const shade = 0.44 + 0.62 * lit;
      for (let c = 0; c < 3; c++) {
        const deep = LEAF_DEEP[c] ?? 0;
        const sun = LEAF_SUN[c] ?? 0;
        out[c] = (deep + (sun - deep) * Math.min(1, Math.max(0, lean * 0.5 + lit * 0.6))) * shade;
      }
      out[3] = sway * (0.6 + 0.4 * up);
    },
  });
}

/** A bark tube from one point to another, thinner at the far end. */
export function limb(
  gather: Gather,
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  thick: number,
  thin: number,
  swayFrom: number,
  swayTo: number,
  bow: number,
): void {
  const sides = 6;
  const steps = 4;
  const first = gather.count;
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // The limb bows a little sideways on its way up, like wood that grew in wind.
    const bend = Math.sin(t * Math.PI) * bow;
    const cx = from[0] + dx * t - dz * bend;
    const cy = from[1] + (to[1] - from[1]) * t;
    const cz = from[2] + dz * t + dx * bend;
    const radius = thick + (thin - thick) * t;
    for (let k = 0; k < sides; k++) {
      const spin = (k / sides) * Math.PI * 2;
      const nx = Math.cos(spin);
      const nz = Math.sin(spin);
      gather.positions.push(cx + nx * radius, cy, cz + nz * radius);
      gather.normals.push(nx, 0, nz);
      const tone = 0.8 + 0.4 * t;
      gather.colours.push(BARK[0] * tone, BARK[1] * tone, BARK[2] * tone);
      gather.sways.push(swayFrom + (swayTo - swayFrom) * t);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let k = 0; k < sides; k++) {
      const a = first + i * sides + k;
      const b = first + i * sides + ((k + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      gather.indices.push(a, c, b, b, c, d);
    }
  }
}

/**
 * How a tree model is reshaped as it is planted, to stand as the painting's
 * trees do: a broad head of leaves held low on a short trunk, not a small
 * round one up on a pole. `spread` widens the head, and `shorten` is the share
 * taken off the trunk; the head keeps its own shape and is only set lower.
 */
export interface Habit {
  readonly spread: number;
  readonly shorten: number;
}

const AS_MODELLED: Habit = { spread: 1, shorten: 0 };
const TREE_HABIT: Habit = { spread: 1.22, shorten: 0.35 };

/** Where a model's trunk gives way to its head, as shares of its height. */
const HEAD_FROM = 0.3;
const HEAD_BY = 0.65;

/** How much of the head's width a point at height `t` (a share of the model's height) gets. */
function headShare(t: number): number {
  return smoothstep(HEAD_FROM, HEAD_BY, t);
}

/**
 * Where a point at height `t` (a share of the model's height) stands once the
 * trunk is shortened. Below the head everything is pressed down evenly; within
 * the head nothing is, so the head is set lower without being squashed. The
 * two meet smoothly, and higher points always stay higher.
 */
export function shortened(t: number, shorten: number): number {
  const span = HEAD_BY - HEAD_FROM;
  if (t <= HEAD_FROM) return t * (1 - shorten);
  if (t >= HEAD_BY) return t - (shorten * (HEAD_FROM + HEAD_BY)) / 2;
  const into = t - HEAD_FROM;
  return t * (1 - shorten) + (shorten * into * into) / (2 * span);
}

/**
 * Stands one model in the wood: turned, sized and put in its place. `sway` is
 * how far the wind moves its top. Lower points move less, and its foot not at all.
 */
function plant(
  gather: Gather,
  model: BufferGeometry,
  spot: { x: number; y: number; z: number },
  turn: number,
  size: number,
  sway: number,
  tone: number,
  habit: Habit = AS_MODELLED,
): void {
  const position = model.getAttribute('position');
  const normal = model.getAttribute('normal');
  const colour = model.getAttribute('color');
  const index = model.getIndex();
  if (model.boundingBox === null) model.computeBoundingBox();
  const top = Math.max(0.01, model.boundingBox?.max.y ?? 1);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const first = gather.count;
  for (let i = 0; i < position.count; i++) {
    // The head of a tree is widened and set lower; its trunk is only shortened.
    const t = position.getY(i) / top;
    const wider = 1 + (habit.spread - 1) * headShare(t);
    const x = position.getX(i) * wider;
    const y = shortened(t, habit.shorten) * top;
    const z = position.getZ(i) * wider;
    gather.positions.push(
      spot.x + (x * c + z * s) * size,
      spot.y + y * size,
      spot.z + (z * c - x * s) * size,
    );
    // Inverse-transpose normal correction for non-uniform horizontal/vertical scaling.
    const yScale =
      t <= HEAD_FROM
        ? 1 - habit.shorten
        : t >= HEAD_BY
          ? 1
          : 1 - habit.shorten + (habit.shorten * (t - HEAD_FROM)) / (HEAD_BY - HEAD_FROM);
    const nx = normal.getX(i) / Math.max(0.01, wider);
    const ny = normal.getY(i) / Math.max(0.01, yScale);
    const nz = normal.getZ(i) / Math.max(0.01, wider);
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const rx = (nx * c + nz * s) / nLen;
    const ry = ny / nLen;
    const rz = (nz * c - nx * s) / nLen;
    gather.normals.push(rx, ry, rz);
    gather.colours.push(colour.getX(i) * tone, colour.getY(i) * tone, colour.getZ(i) * tone);
    const up = Math.min(1, Math.max(0, y / (shortened(1, habit.shorten) * top)));
    gather.sways.push(sway * up * Math.sqrt(up));
  }
  if (index === null) {
    for (let i = 0; i < position.count; i++) gather.indices.push(first + i);
  } else {
    for (let i = 0; i < index.count; i++) gather.indices.push(first + index.getX(i));
  }
}

/** How tall a model stands. */
function topOf(model: BufferGeometry): number {
  if (model.boundingBox === null) model.computeBoundingBox();
  return Math.max(0.01, model.boundingBox?.max.y ?? 1);
}

const _reaches = new WeakMap<BufferGeometry, number>();

/** How far a model's farthest point is from its middle, seen from above. */
function reachOf(model: BufferGeometry): number {
  let reach = _reaches.get(model);
  if (reach === undefined) {
    const position = model.getAttribute('position');
    reach = 0.01;
    for (let i = 0; i < position.count; i++) {
      reach = Math.max(reach, Math.hypot(position.getX(i), position.getZ(i)));
    }
    _reaches.set(model, reach);
  }
  return reach;
}

/** The largest a planted tree is drawn, as a share of its model's own size. */
const LARGEST_TREE = 1.7;
/** How much larger a tree grows for every tile it stands farther out than the nearest may. */
const GROWS_OUTWARD = 0.24;

const NO_MODELS: SceneryModels = { trees: [], bushes: [], mounds: [] };

/**
 * Every tree and bush of an island as one mesh. Each point carries its
 * colour, and how far the wind moves it (the `sway` attribute, 0 for a root).
 * A kind of scenery that has models is planted from them. The rest is built
 * here as stand-ins.
 */
export function buildFoliageGeometry(
  scatter: Scatter,
  seed: number,
  models: SceneryModels = NO_MODELS,
): BufferGeometry {
  const gather = new Gather();
  const random = seededRandom(seed + 4513);
  // Models are chosen and turned by numbers of their own, so the stand-ins never change.
  const pick = seededRandom(seed + 4519);
  const chosen = (list: readonly BufferGeometry[]): BufferGeometry | undefined =>
    list[Math.floor(pick() * list.length)];

  for (const mound of scatter.mounds) {
    const model = chosen(models.mounds);
    if (model === undefined) break;
    const size = mound.size / reachOf(model);
    plant(
      gather,
      model,
      { ...mound, y: mound.y - 0.03 },
      pick() * Math.PI * 2,
      size,
      0,
      0.9 + pick() * 0.2,
    );
  }
  for (const bush of models.bushes.length > 0 ? scatter.bushes : []) {
    const model = chosen(models.bushes);
    if (model === undefined) break;
    const size = (bush.size * 1.25) / reachOf(model);
    plant(
      gather,
      model,
      { ...bush, y: bush.y - 0.04 },
      pick() * Math.PI * 2,
      size,
      0.25,
      0.88 + pick() * 0.24,
    );
  }
  for (const tree of models.trees.length > 0 ? scatter.trees : []) {
    const model = chosen(models.trees);
    if (model === undefined) break;
    // Taller spots get larger trees, and the largest stand farthest out, where
    // a wide crown hangs over nothing but the shoulder. No crown reaches the
    // play ground, and none stands so tall that it hides much of it.
    const farther = tree.room - (TREE_CLEARANCE - 0.3);
    const size = Math.min(
      0.95 + (tree.height - 2.3) * 0.38 + farther * GROWS_OUTWARD,
      LARGEST_TREE,
      tree.room / (reachOf(model) * TREE_HABIT.spread),
      (tree.room + 2.2) / (topOf(model) * shortened(1, TREE_HABIT.shorten)),
    );
    plant(gather, model, tree, pick() * Math.PI * 2, size, 1, 0.9 + pick() * 0.2, TREE_HABIT);
  }

  (models.bushes.length > 0 ? [] : scatter.bushes).forEach((bush, index) => {
    const warmth = random();
    const pads = 1 + Math.floor(random() * 2.4);
    for (let p = 0; p < pads; p++) {
      const size = bush.size * (p === 0 ? 1 : 0.55 + random() * 0.3);
      const turn = random() * Math.PI * 2;
      const out = p === 0 ? 0 : bush.size * (0.6 + random() * 0.3);
      leaves(
        gather,
        random,
        seed + 7000 + index * 7 + p,
        {
          x: bush.x + Math.cos(turn) * out,
          y: bush.y + size * 0.36,
          z: bush.z + Math.sin(turn) * out,
        },
        size,
        0.58,
        warmth,
        0.25,
        PLAIN,
      );
    }
  });

  (models.trees.length > 0 ? [] : scatter.trees).forEach((tree, index) => {
    const warmth = random();
    const lean = random() * Math.PI * 2;
    const tilt = tree.height * (0.08 + random() * 0.16);
    const crown: [number, number, number] = [
      tree.x + Math.cos(lean) * tilt,
      tree.y + tree.height * 0.8,
      tree.z + Math.sin(lean) * tilt,
    ];
    const girth = 0.1 + tree.height * 0.028;
    limb(gather, [tree.x, tree.y - 0.1, tree.z], crown, girth, girth * 0.5, 0, 0.5, 0.1);

    // The crown: one broad flat pad, with smaller pads crowding round and
    // under it, so it reads as one layered head of leaves and not as balls.
    const spread = tree.height * (0.3 + random() * 0.08);
    leaves(
      gather,
      random,
      seed + 9000 + index * 11,
      { x: crown[0], y: crown[1] + spread * 0.12, z: crown[2] },
      spread,
      0.36,
      warmth,
      1,
      FINE,
    );
    const pads = 3 + Math.floor(random() * 2.6);
    const first = random() * Math.PI * 2;
    for (let b = 0; b < pads; b++) {
      const turn = first + (b / pads) * Math.PI * 2 + (random() - 0.5) * 0.8;
      const out = spread * (0.55 + random() * 0.4);
      const size = spread * (0.5 + random() * 0.24);
      leaves(
        gather,
        random,
        seed + 9000 + index * 11 + b + 1,
        {
          x: crown[0] + Math.cos(turn) * out,
          y: crown[1] - spread * (0.05 + random() * 0.3),
          z: crown[2] + Math.sin(turn) * out,
        },
        size,
        0.4,
        warmth,
        0.9,
        FINE,
      );
    }
    // One or two limbs reach out lower down, each with a pad of its own.
    const limbs = 1 + Math.floor(random() * 1.7);
    for (let b = 0; b < limbs; b++) {
      const turn = random() * Math.PI * 2;
      const reach = spread * (1.0 + random() * 0.4);
      const share = 0.45 + random() * 0.2;
      const fork: [number, number, number] = [
        tree.x + (crown[0] - tree.x) * share,
        tree.y + tree.height * 0.8 * share,
        tree.z + (crown[2] - tree.z) * share,
      ];
      const tip: [number, number, number] = [
        fork[0] + Math.cos(turn) * reach,
        fork[1] + tree.height * (0.08 + random() * 0.12),
        fork[2] + Math.sin(turn) * reach,
      ];
      limb(gather, fork, tip, girth * 0.5, girth * 0.28, 0.5 * share, 0.7, 0.06);
      leaves(
        gather,
        random,
        seed + 9500 + index * 11 + b,
        { x: tip[0], y: tip[1] + 0.05, z: tip[2] },
        spread * (0.45 + random() * 0.2),
        0.42,
        warmth,
        0.8,
        FINE,
      );
    }
  });
  return gather.finish(true);
}
