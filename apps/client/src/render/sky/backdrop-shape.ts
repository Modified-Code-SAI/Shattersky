/**
 * The shapes of the far view: each neighbouring island and each islet, built
 * on the processor and painted point by point.
 *
 * A neighbour is built the way your own island is, by the same code: level
 * ground, a step down to wooded shoulders, boulder cliffs and a tapering
 * underside. It is only cut more coarsely, and its colours are worked out
 * here once, where your island's are worked out on the graphics card for
 * every pixel. An islet is a clump of the same rounded boulders with grass on
 * top and, on the larger ones, a tree.
 *
 * The colours follow the ground and rock materials in `terrain/island.ts`. If
 * those change, change these to match, so that a neighbour still looks like
 * an island of the same world.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { clamp, noise3, seededRandom, smoothstep } from '../noise.ts';
import {
  buildRockGeometry,
  buildTopGeometry,
  type IslandDetail,
  type IslandShape,
} from '../terrain/island-shape.ts';
import { ISLAND_COLOURS } from '../terrain/palette.ts';
import {
  Gather,
  addLump,
  leaves,
  limb,
  scatterShoulders,
  swatch,
  type LumpMesh,
} from '../terrain/woods-shape.ts';
import { NEIGHBOUR_SHOULDER, type Floating } from './backdrop-plan.ts';

/** How finely the far view is cut. */
export interface FarDetail {
  readonly island: IslandDetail;
  /** A neighbour's boulders smaller than this are left off. */
  readonly smallestBoulder: number;
  /** Whether a neighbour's bushes are planted, or only its trees. */
  readonly bushes: boolean;
  /** The most pads of leaves a tree has beside its crown. */
  readonly treePads: number;
  /** The boulders of a neighbour, and those an islet is made of. */
  readonly boulder: LumpMesh;
  readonly isletRock: LumpMesh;
}

export const FAR_DETAIL = {
  full: {
    island: { segments: 128, cliffRings: 8, bellyRings: 12 },
    smallestBoulder: 0.9,
    bushes: true,
    treePads: 3,
    boulder: { around: 9, rows: 6 },
    isletRock: { around: 12, rows: 8 },
  },
  reduced: {
    island: { segments: 80, cliffRings: 6, bellyRings: 10 },
    smallestBoulder: 1.1,
    bushes: false,
    treePads: 1,
    boulder: { around: 8, rows: 5 },
    isletRock: { around: 8, rows: 6 },
  },
} as const satisfies Record<string, FarDetail>;

/** The share of a neighbour's level ground that is meadow, as on your own island. */
const BUILD_SHARE = 0.77;
/** Leaves seen from far off need few points. */
const FAR_CROWN: LumpMesh = { around: 9, rows: 5 };
const FAR_PAD: LumpMesh = { around: 7, rows: 4 };

type Rgb = [number, number, number];
type Swatch = readonly [number, number, number];

const STONE = swatch(ISLAND_COLOURS.stone);
const STONE_COOL = swatch(ISLAND_COLOURS.stoneCool);
const CREASE = swatch(ISLAND_COLOURS.crease);
const EARTH = swatch(ISLAND_COLOURS.earth);
const SAND = swatch(ISLAND_COLOURS.sand);
const GRASS_DRY = swatch(ISLAND_COLOURS.grassDry);
const GRASS_MID = swatch(ISLAND_COLOURS.grassMid);
const GRASS_DEEP = swatch(ISLAND_COLOURS.grassDeep);
const GRASS_RING = swatch(ISLAND_COLOURS.grassRing);

/** Writes the colour that lies `share` of the way from one colour to another. */
function blend(out: Rgb, from: Swatch, to: Swatch, share: number): Rgb {
  const t = clamp(share, 0, 1);
  out[0] = from[0] + (to[0] - from[0]) * t;
  out[1] = from[1] + (to[1] - from[1]) * t;
  out[2] = from[2] + (to[2] - from[2]) * t;
  return out;
}

/** Smooth noise from 0 to 1. */
function soft(x: number, y: number, z: number, seed: number): number {
  return noise3(x, y, z, seed) * 0.5 + 0.5;
}

/**
 * The green of grass, from dry (`lush` 0) to rich (1), and paler on a landing
 * ring. The same mixture as `meadowPaint` in `terrain/palette.ts`.
 */
function meadow(out: Rgb, lush: number, ring: number): Rgb {
  blend(out, GRASS_DRY, GRASS_MID, smoothstep(0.36, 0.5, lush));
  blend(out, out, GRASS_DEEP, smoothstep(0.5, 0.66, lush));
  return blend(out, out, GRASS_RING, ring * 0.7);
}

const _green: Rgb = [0, 0, 0];

/**
 * The colour of island rock at a point. `facingUp` runs from -1 (it faces
 * down) to 1 (it faces the sky). `crease` is how deep in a crease the point
 * sits, `moss` how much green spills onto it, and `depth` how far down the
 * island it is, each from 0 to 1.
 */
function rockColour(
  out: Rgb,
  x: number,
  y: number,
  z: number,
  facingUp: number,
  crease: number,
  moss: number,
  depth: number,
  seed: number,
): Rgb {
  const bed = soft(x * 0.09, y * 0.05, z * 0.09, seed + 301);
  const drift = soft(x * 0.21, y * 0.15, z * 0.21, seed + 307);
  // Warm beige in some beds, cooler and greyer in others.
  blend(out, STONE, STONE_COOL, smoothstep(0.4, 0.62, bed));
  // Rock that faces the sky takes the sun squarely, and is painted a shade deeper.
  const sky = 1 - 0.26 * smoothstep(0.25, 0.9, facingUp);
  // Creases hold dirt and shadow.
  blend(out, out, CREASE, crease * 0.7);
  const shade = sky * (1 - 0.22 * crease);
  // The underside sits in its own shade and cools toward the tip.
  const under = smoothstep(0.1, 0.9, depth);
  out[0] *= shade * (1 - 0.34 * under);
  out[1] *= shade * (1 - 0.28 * under);
  out[2] *= shade * (1 - 0.18 * under);
  // Grass and moss spill over from above, mostly where the rock faces the sky.
  const spill = moss + (drift - 0.5) * 0.55;
  const mossy = smoothstep(0.4, 0.66, spill + facingUp * 0.3);
  // A dark damp line where the green gives out.
  const damp = smoothstep(0.16, 0.4, spill) * (1 - mossy);
  out[0] *= 1 - 0.28 * damp;
  out[1] *= 1 - 0.32 * damp;
  out[2] *= 1 - 0.4 * damp;
  meadow(_green, bed, 0.5);
  _green[0] *= 0.9;
  _green[1] *= 0.9;
  _green[2] *= 0.9;
  return blend(out, out, _green, mossy);
}

const _rgb: Rgb = [0, 0, 0];
const _ring: Rgb = [0, 0, 0];
const _under: Rgb = [0, 0, 0];

/** Paints a neighbour's ground: meadow, a paler landing ring, a stone lip, and green shoulders. */
function paintGround(ground: BufferGeometry, shape: IslandShape): void {
  const position = ground.getAttribute('position');
  const normal = ground.getAttribute('normal');
  const colours = new Float32Array(position.count * 3);
  const seed = shape.seed;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const fromCentre = Math.hypot(x - shape.centreX, z - shape.centreZ);
    const broad = soft(x * 0.045, 0.3, z * 0.045, seed + 211);
    // The level ground has few points, far apart, so only broad drifts of
    // colour are painted on it: anything finer would come out as streaks.
    // The shoulders have many points and take finer patches.
    const level = fromCentre <= shape.rimRadius + 0.01;
    const patch = level
      ? soft(x * 0.07, 1.7, z * 0.07, seed + 223)
      : soft(x * 0.19, 1.7, z * 0.19, seed + 223);
    const speckle = level ? 0.5 : soft(x * 0.6, 4.1, z * 0.6, seed + 227);

    // Where the meadow gives way to the landing ring, along a line that wanders.
    const ring = smoothstep(
      shape.buildRadius - 0.45,
      shape.buildRadius + 0.75,
      fromCentre + (patch - 0.5) * 1.7,
    );
    const coast = smoothstep(shape.rimRadius - 0.1, shape.rimRadius + 0.55, fromCentre);
    meadow(_rgb, broad * 0.6 + patch * 0.4, ring);
    const tufts = smoothstep(0.16, 0.46, patch * 0.82 + speckle * 0.18);
    blend(_ring, SAND, _rgb, tufts * 0.94);
    const bare = smoothstep(0.76, 0.9, broad * 0.5 + speckle * 0.5);
    blend(_rgb, _rgb, EARTH, bare * 0.7);
    blend(_rgb, _rgb, _ring, ring);
    blend(_rgb, _rgb, STONE, coast * 0.85);

    // Beyond the rim the land steps down to wooded shoulders: rich green
    // where it lies level, bare stone where it is steep.
    const flat = smoothstep(0.6, 0.88, normal.getY(i));
    const low = smoothstep(0.2, 0.7, -y);
    const creep = smoothstep(0.42, 0.66, patch * 0.6 + speckle * 0.4);
    const wooded = low * (flat + (1 - flat) * creep * 0.85);
    meadow(_under, broad * 0.35 + patch * 0.3 + 0.3, 0);
    _under[0] *= 0.94;
    _under[1] *= 0.94;
    _under[2] *= 0.94;
    blend(_rgb, _rgb, _under, wooded);
    const dirt = 1 - 0.2 * low * (1 - flat);
    colours[i * 3] = _rgb[0] * dirt;
    colours[i * 3 + 1] = _rgb[1] * dirt;
    colours[i * 3 + 2] = _rgb[2] * dirt;
  }
  ground.setAttribute('color', new BufferAttribute(colours, 3));
}

/**
 * Paints a neighbour's rock. The rock arrives with three painted values at
 * each point in place of a colour (see `buildRockGeometry`), and leaves with
 * the colour they stand for.
 */
function paintRock(rock: BufferGeometry, seed: number): void {
  const position = rock.getAttribute('position');
  const normal = rock.getAttribute('normal');
  const painted = rock.getAttribute('color') as BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    rockColour(
      _rgb,
      position.getX(i),
      position.getY(i),
      position.getZ(i),
      normal.getY(i),
      painted.getX(i),
      painted.getY(i),
      painted.getZ(i),
      seed,
    );
    painted.setXYZ(i, _rgb[0], _rgb[1], _rgb[2]);
  }
}

/** One tree as it is seen from far off: a trunk, a broad flat crown and a pad or two beside it. */
function farTree(
  gather: Gather,
  random: () => number,
  seed: number,
  foot: { x: number; y: number; z: number },
  height: number,
  mostPads: number,
): void {
  const warmth = random();
  const lean = random() * Math.PI * 2;
  const tilt = height * (0.08 + random() * 0.16);
  const crown: [number, number, number] = [
    foot.x + Math.cos(lean) * tilt,
    foot.y + height * 0.8,
    foot.z + Math.sin(lean) * tilt,
  ];
  const girth = 0.1 + height * 0.028;
  limb(gather, [foot.x, foot.y - 0.1, foot.z], crown, girth, girth * 0.5, 0, 0, 0.1);
  const spread = height * (0.34 + random() * 0.08);
  leaves(
    gather,
    random,
    seed,
    { x: crown[0], y: crown[1] + spread * 0.12, z: crown[2] },
    spread,
    0.36,
    warmth,
    0,
    FAR_CROWN,
  );
  const pads = Math.min(mostPads, 2 + Math.floor(random() * 1.6));
  const first = random() * Math.PI * 2;
  for (let pad = 0; pad < pads; pad++) {
    const turn = first + (pad / pads) * Math.PI * 2 + (random() - 0.5) * 0.8;
    const out = spread * (0.55 + random() * 0.4);
    leaves(
      gather,
      random,
      seed + pad + 1,
      {
        x: crown[0] + Math.cos(turn) * out,
        y: crown[1] - spread * (0.05 + random() * 0.3),
        z: crown[2] + Math.sin(turn) * out,
      },
      spread * (0.5 + random() * 0.24),
      0.4,
      warmth,
      0,
      FAR_PAD,
    );
  }
}

/** A neighbour's larger boulders, its trees and its bushes, each built lightly. */
function farWoods(shape: IslandShape, detail: FarDetail): BufferGeometry {
  const scatter = scatterShoulders(shape);
  const gather = new Gather();
  const random = seededRandom(shape.seed + 6007);
  scatter.boulders.forEach((boulder, index) => {
    if (boulder.size < detail.smallestBoulder) return;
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
      seed: shape.seed + index * 13,
      around: detail.boulder.around,
      rows: detail.boulder.rows,
      paint: (up, out) => {
        // Dirt and shade where it meets the ground, a little moss on top of some.
        const crease = 0.12 + 0.75 * (1 - smoothstep(0.15, 0.5, up));
        const moss = boulder.moss * 0.42 * smoothstep(0.45, 0.95, up);
        rockColour(_rgb, boulder.x, boulder.y, boulder.z, up * 2 - 1, crease, moss, 0, shape.seed);
        out[0] = _rgb[0];
        out[1] = _rgb[1];
        out[2] = _rgb[2];
        out[3] = 0;
      },
    });
  });
  scatter.trees.forEach((tree, index) => {
    // A wood this far off reads as thick with two of every three of its trees.
    if (index % 3 === 2) return;
    farTree(gather, random, shape.seed + 9000 + index * 11, tree, tree.height, detail.treePads);
  });
  if (detail.bushes) {
    scatter.bushes.forEach((bush, index) => {
      // The small ones would be lost at this distance.
      if (bush.size < 0.6) return;
      leaves(
        gather,
        random,
        shape.seed + 7000 + index * 7,
        { x: bush.x, y: bush.y + bush.size * 0.36, z: bush.z },
        bush.size * 1.2,
        0.58,
        random(),
        0,
        FAR_PAD,
      );
    });
  }
  return gather.finish(false);
}

/** A neighbouring island, with its top at height 0: its ground, its rock and what grows on it. */
export function buildFarIsland(island: Floating, detail: FarDetail): BufferGeometry[] {
  const rim = island.radius - NEIGHBOUR_SHOULDER;
  const shape: IslandShape = {
    centreX: island.x,
    centreZ: island.z,
    buildRadius: rim * BUILD_SHARE,
    rimRadius: rim,
    seed: island.seed,
  };
  const ground = buildTopGeometry(shape, detail.island);
  paintGround(ground, shape);
  const rock = buildRockGeometry(shape, detail.island);
  paintRock(rock, shape.seed);
  return [ground, rock, farWoods(shape, detail)];
}

/**
 * An islet, with its top at height 0: a broad grassy boulder, smaller ones
 * hanging beneath it down to a point, and a few bulging from its sides. The
 * larger islets carry a tree and a bush or two.
 */
export function buildIslet(islet: Floating, detail: FarDetail): BufferGeometry {
  const random = seededRandom(islet.seed);
  const gather = new Gather();
  const reach = islet.radius;
  // How far the whole clump hangs down, for cooling its colour toward the tip.
  const hangs = reach * 2.9;
  let made = 0;
  const boulder = (
    x: number,
    y: number,
    z: number,
    wide: number,
    tall: number,
    grassy: number,
  ): void => {
    const piece = made++;
    addLump(gather, {
      x: islet.x + x,
      y,
      z: islet.z + z,
      wide,
      tall,
      deep: wide * (0.82 + random() * 0.3),
      turn: random() * Math.PI * 2,
      lumpy: 0.24,
      flatUnder: 0,
      puff: 0.2,
      seed: islet.seed + piece * 17,
      around: detail.isletRock.around,
      rows: detail.isletRock.rows,
      paint: (up, out) => {
        const height = y + (up * 2 - 1) * tall;
        // Each boulder's underside is tucked against the one below it.
        const crease = 0.1 + 0.55 * (1 - smoothstep(0.08, 0.42, up));
        const moss = grassy * smoothstep(0.52, 0.82, up);
        const depth = clamp(-height / hangs, 0, 1) * 0.55;
        rockColour(_rgb, islet.x + x, y, islet.z + z, up * 2 - 1, crease, moss, depth, islet.seed);
        out[0] = _rgb[0];
        out[1] = _rgb[1];
        out[2] = _rgb[2];
        out[3] = 0;
      },
    });
  };

  // The cap: broad and low, green on top.
  const capWide = reach * 0.9;
  const capTall = reach * 0.4;
  const capY = -capTall * 0.92;
  boulder(0, capY, 0, capWide, capTall, 1.3);
  // The clump beneath it, each boulder smaller and a little to one side of the last.
  let x = 0;
  let z = 0;
  const hanging: readonly (readonly [number, number, number])[] = [
    [0.68, 0.66, -0.95],
    [0.45, 0.6, -1.7],
    [0.25, 0.5, -2.35],
  ];
  for (const [wide, tall, at] of hanging) {
    const turn = random() * Math.PI * 2;
    const aside = reach * wide * (0.1 + random() * 0.22);
    x += Math.cos(turn) * aside;
    z += Math.sin(turn) * aside;
    boulder(x, reach * at, z, reach * wide, reach * tall, 0);
  }
  // And two or three bulging from its sides, the upper ones mossy.
  const knobs = 2 + Math.floor(random() * 1.8);
  const first = random() * Math.PI * 2;
  for (let knob = 0; knob < knobs; knob++) {
    const turn = first + (knob / knobs) * Math.PI * 2 + (random() - 0.5) * 0.9;
    const wide = reach * (0.36 + random() * 0.2);
    const down = reach * (0.42 + random() * 0.4);
    boulder(
      Math.cos(turn) * reach * 0.6,
      -down,
      Math.sin(turn) * reach * 0.6,
      wide,
      wide * (0.7 + random() * 0.2),
      down < reach * 0.6 ? 0.8 : 0.2,
    );
  }

  // How high the cap's top stands at a spot on it, give or take its lumps.
  const capTop = (dx: number, dz: number): number => {
    const out = Math.min(0.95, Math.hypot(dx, dz) / capWide);
    return capY + capTall * Math.sqrt(1 - out * out);
  };
  if (reach >= 3 && random() < 0.75) {
    const turn = random() * Math.PI * 2;
    const out = reach * random() * 0.3;
    const dx = Math.cos(turn) * out;
    const dz = Math.sin(turn) * out;
    const foot = { x: islet.x + dx, y: capTop(dx, dz) - 0.25, z: islet.z + dz };
    farTree(gather, random, islet.seed + 9000, foot, 2.3 + random() * 1.1, detail.treePads);
  }
  const bushes = reach >= 2.5 ? 1 + Math.floor(random() * 2.5) : 0;
  for (let bush = 0; bush < bushes; bush++) {
    const turn = random() * Math.PI * 2;
    const out = reach * (0.2 + random() * 0.45);
    const dx = Math.cos(turn) * out;
    const dz = Math.sin(turn) * out;
    const size = 0.4 + random() * 0.35;
    leaves(
      gather,
      random,
      islet.seed + 7000 + bush * 7,
      { x: islet.x + dx, y: capTop(dx, dz) + size * 0.2, z: islet.z + dz },
      size,
      0.58,
      random(),
      0,
      FAR_PAD,
    );
  }
  return gather.finish(false);
}

/**
 * Everything that floats in the distance as one shape, each thing in its
 * place. Every point carries its colour, and in `afloat` where in its rise
 * and fall it begins and how far it rises.
 */
export function buildBackdropGeometry(
  placed: readonly Floating[],
  detail: FarDetail,
): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const afloat: number[] = [];
  const indices: number[] = [];

  for (const each of placed) {
    const parts =
      each.kind === 'island' ? buildFarIsland(each, detail) : [buildIslet(each, detail)];
    for (const part of parts) {
      const position = part.getAttribute('position');
      const normal = part.getAttribute('normal');
      const colour = part.getAttribute('color');
      const first = positions.length / 3;
      for (let i = 0; i < position.count; i++) {
        // Each part is built with its top at height 0. This lifts it to where it floats.
        positions.push(position.getX(i), position.getY(i) + each.y, position.getZ(i));
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        colours.push(colour.getX(i), colour.getY(i), colour.getZ(i));
        afloat.push(each.phase, each.bob);
      }
      const index = part.getIndex();
      if (index === null) {
        for (let i = 0; i < position.count; i++) indices.push(first + i);
      } else {
        for (let i = 0; i < index.count; i++) indices.push(first + index.getX(i));
      }
      part.dispose();
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setAttribute('afloat', new BufferAttribute(new Float32Array(afloat), 2));
  const Index = positions.length / 3 > 65535 ? Uint32Array : Uint16Array;
  geometry.setIndex(new BufferAttribute(new Index(indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}
