/**
 * Stand-in buildings, made from blocks, drums and roofs.
 *
 * They are shown wherever the art pipeline has not delivered a model yet, so
 * the game is always playable and already sits in the right light and
 * materials. Each follows the same rules as a real model: one tile is one
 * unit, the origin is the middle of the footprint on the ground, and the
 * front faces +Z.
 */
import type { BufferGeometry } from 'three/webgpu';
import { ShapeBuilder, type Style } from './shapes.ts';

/**
 * How a separate part of a building behaves. `bob` floats and turns slowly,
 * `spin` turns steadily, `yaw` turns to face what the building aims at, and
 * `show` parts appear one after another as the building's store fills.
 * `rise` comes up out of the ground when a hidden building wakes, and `drop`
 * falls and climbs back each time the building fires (see `part-motion.ts`).
 */
export type PartMotion = 'bob' | 'spin' | 'yaw' | 'show' | 'rise' | 'drop';

export interface ModelPart {
  readonly name: string;
  readonly motion: PartMotion;
  readonly geometry: BufferGeometry;
  /** Where the part sits, and the point it turns about. */
  readonly pivot: readonly [number, number, number];
  /**
   * For a `show` part: the building level from which it is drawn. 0, or left
   * out, when the part does not depend on the level.
   */
  readonly fromLevel?: number;
  /** For a `rise` or a `drop` part: how far it travels, straight up and down, in tiles. */
  readonly travel?: number;
  /**
   * For a `spin` part: the line it turns about, in the model's space, one
   * tile long. Left out, it turns about the vertical.
   */
  readonly axis?: readonly [number, number, number];
  /** For a `spin` part: how fast it turns, in radians a second. Negative turns the other way. */
  readonly speed?: number;
}

export interface StructureModel {
  /** Everything that does not move by itself. */
  readonly body: BufferGeometry;
  readonly parts: readonly ModelPart[];
  /** A heap of stones that replaces the building once it is destroyed. */
  readonly rubble: BufferGeometry;
}

export interface StandInSpec {
  readonly type: string;
  readonly category: string;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const STONE: Style = { surface: 'stone', tint: 0xb09a7c };
const STONE_DARK: Style = { surface: 'stone', tint: 0x94846e };
const MASONRY: Style = { surface: 'masonry', tint: 0xa8947a };
const MASONRY_WARM: Style = { surface: 'masonry', tint: 0xb39b76 };
const TIMBER: Style = { surface: 'timber', tint: 0x6e4f36 };
const TIMBER_DARK: Style = { surface: 'timber', tint: 0x4a382a };
const ROOF: Style = { surface: 'roof', tint: 0xc27560 };
const PLASTER: Style = { surface: 'plaster', tint: 0xcdb994 };
const IRON: Style = { surface: 'metal', tint: 0x565b63, metal: 0.85 };
const BRASS: Style = { surface: 'metal', tint: 0xc9a253, metal: 0.9 };
const CLOTH: Style = { surface: 'plaster', tint: 0xffffff, team: 1 };
const AETHER: Style = { surface: 'plaster', tint: 0x7fd6f0, glow: 0.55 };
const EMBER: Style = { surface: 'plaster', tint: 0xffc56b, glow: 0.8 };

/** A banner on a pole, in the owner's colour. */
function banner(shape: ShapeBuilder, x: number, y: number, z: number, height: number): void {
  shape.drum([x, y, z], 0.035, 0.03, height, 5, TIMBER_DARK);
  shape.box([x + 0.17, y + height * 0.52, z], [0.3, height * 0.44, 0.03], CLOTH);
  shape.drum([x, y + height, z], 0.06, 0, 0.1, 5, BRASS);
}

/** A seeded scatter of stones, for rubble. */
export function rubbleHeap(width: number, depth: number, seed: number): BufferGeometry {
  const shape = new ShapeBuilder();
  let state = (seed * 2654435761) >>> 0;
  const random = (): number => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return (state >>> 8) / 16777216;
  };
  const count = Math.round(5 + width * depth * 2.6);
  for (let i = 0; i < count; i++) {
    // More and bigger stones toward the middle, so the heap is a mound.
    const along = (random() - 0.5) * (random() * 0.5 + 0.5);
    const across = (random() - 0.5) * (random() * 0.5 + 0.5);
    const middle = 1 - Math.min(1, Math.hypot(along, across) * 2);
    const size = 0.16 + random() * 0.26 + middle * 0.18;
    const style = random() < 0.2 ? TIMBER_DARK : random() < 0.5 ? STONE_DARK : MASONRY;
    shape.box(
      [along * width * 0.92, middle * 0.22 * random(), across * depth * 0.92],
      [size * (0.8 + random() * 0.8), size * (0.5 + random() * 0.5), size * (0.8 + random() * 0.6)],
      style,
      { yaw: random() * 3.14, pitch: (random() - 0.5) * 0.7, taper: 0.8 + random() * 0.2 },
    );
  }
  // A scorched, trampled base under the stones.
  shape.box([0, 0, 0], [width * 0.86, 0.05, depth * 0.86], { surface: 'stone', tint: 0x6f665c });
  return shape.build();
}

function starheart(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const w = spec.width;
  body.box([0, 0, 0], [w * 0.94, 0.32, w * 0.94], STONE, { taper: 0.96 });
  body.box([0, 0.32, 0], [w * 0.74, 0.3, w * 0.74], MASONRY, { taper: 0.95 });
  body.drum([0, 0.62, 0], w * 0.24, w * 0.2, 0.34, 8, STONE);
  // Four pylons lean in over the crystal they guard.
  const reach = w * 0.34;
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(angle) * reach;
    const z = Math.sin(angle) * reach;
    body.box([x, 0.5, z], [0.5, 2.5, 0.5], MASONRY_WARM, { taper: 0.62, yaw: -angle });
    body.box([x, 3.0, z], [0.36, 0.14, 0.36], BRASS, { yaw: -angle });
    body.crystal([x, 3.14, z], 0.13, 0.5, 5, AETHER);
    banner(body, Math.cos(angle) * (reach + 0.42), 0.32, Math.sin(angle) * (reach + 0.42), 1.5);
  }
  body.drum([0, 0.96, 0], w * 0.15, w * 0.13, 0.12, 8, BRASS);

  const crystal = new ShapeBuilder();
  crystal.crystal([0, 0, 0], 0.62, spec.height - 2.0, 6, AETHER);
  return {
    body: body.build(),
    parts: [{ name: 'crystal', motion: 'bob', geometry: crystal.build(), pivot: [0, 1.75, 0] }],
    rubble: rubbleHeap(spec.width, spec.depth, 11),
  };
}

function boltTurret(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const r = spec.width * 0.42;
  body.drum([0, 0, 0], r * 1.08, r, 0.3, 10, STONE);
  body.drum([0, 0.3, 0], r * 0.94, r * 0.8, 1.3, 10, MASONRY);
  body.drum([0, 1.6, 0], r * 0.98, r * 0.98, 0.16, 10, TIMBER);
  // Crenellations round the platform.
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    body.box(
      [Math.cos(angle) * r * 0.84, 1.76, Math.sin(angle) * r * 0.84],
      [0.3, 0.26, 0.22],
      MASONRY,
      {
        yaw: -angle + Math.PI / 2,
      },
    );
  }
  banner(body, -r * 0.7, 1.76, -r * 0.5, 1.0);

  // The bolt thrower itself turns to face what it shoots at.
  const head = new ShapeBuilder();
  head.drum([0, 0, 0], 0.2, 0.16, 0.36, 6, TIMBER_DARK);
  head.box([0, 0.36, 0.05], [0.26, 0.2, 1.25], TIMBER);
  head.box([0, 0.5, 0.5], [1.3, 0.08, 0.1], TIMBER_DARK);
  head.box([0, 0.56, 0.12], [0.07, 0.06, 1.2], IRON);
  head.crystal([0, 0.5, 0.74], 0.08, 0.3, 4, EMBER, { pitch: Math.PI / 2 });
  return {
    body: body.build(),
    parts: [{ name: 'head', motion: 'yaw', geometry: head.build(), pivot: [0, 1.76, 0] }],
    rubble: rubbleHeap(spec.width, spec.depth, 23),
  };
}

function watchspire(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const r = spec.width * 0.36;
  const shaft = spec.height - 2.3;
  body.drum([0, 0, 0], r * 1.25, r * 1.1, 0.4, 8, STONE);
  body.drum([0, 0.4, 0], r, r * 0.74, shaft, 8, MASONRY);
  body.drum([0, 0.4 + shaft, 0], r * 1.06, r * 1.06, 0.14, 8, TIMBER);
  // The lamp room: posts round a glowing heart.
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    body.box(
      [Math.cos(angle) * r * 0.8, 0.54 + shaft, Math.sin(angle) * r * 0.8],
      [0.12, 0.7, 0.12],
      TIMBER_DARK,
    );
  }
  body.crystal([0, 0.6 + shaft, 0], 0.2, 0.56, 6, EMBER);
  body.drum([0, 1.24 + shaft, 0], r * 1.3, 0, spec.height - (1.24 + shaft), 8, ROOF);
  body.box([0, 1.5, r * 0.82], [0.26, 0.5, 0.08], TIMBER_DARK);
  banner(body, r * 0.9, 0.54 + shaft, 0, 0.9);
  return { body: body.build(), parts: [], rubble: rubbleHeap(spec.width, spec.depth, 37) };
}

function quarry(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const w = spec.width;
  body.box([0, 0, 0], [w * 0.92, 0.22, w * 0.92], STONE_DARK, { taper: 0.95 });
  // A stepped face of cut stone at the back.
  body.box([-w * 0.12, 0.22, -w * 0.2], [w * 0.6, 0.7, w * 0.42], STONE, { taper: 0.9 });
  body.box([-w * 0.18, 0.92, -w * 0.24], [w * 0.4, 0.6, w * 0.3], STONE, { taper: 0.85, yaw: 0.2 });
  body.box([w * 0.26, 0.22, -w * 0.12], [0.5, 0.42, 0.46], MASONRY, { yaw: 0.5 });
  body.box([w * 0.2, 0.22, w * 0.24], [0.44, 0.34, 0.4], MASONRY, { yaw: -0.3 });
  body.box([w * 0.3, 0.56, w * 0.22], [0.3, 0.26, 0.3], STONE, { yaw: 0.8 });
  // A timber hoist over the workings.
  const top = spec.height - 0.3;
  body.box([-w * 0.3, 0.22, w * 0.3], [0.16, top, 0.16], TIMBER, { pitch: -0.12 });
  body.box([w * 0.02, 0.22, w * 0.34], [0.16, top, 0.16], TIMBER, { pitch: -0.12 });
  body.box([-w * 0.14, top - 0.05, w * 0.1], [w * 0.52, 0.16, 0.16], TIMBER_DARK);
  body.box([-w * 0.14, top - 0.9, w * 0.1], [0.05, 0.86, 0.05], IRON);
  body.box([-w * 0.14, top - 1.3, w * 0.1], [0.4, 0.4, 0.4], STONE);
  banner(body, w * 0.38, 0.22, -w * 0.36, 1.2);
  return { body: body.build(), parts: [], rubble: rubbleHeap(spec.width, spec.depth, 41) };
}

function stoneVault(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const w = spec.width;
  body.box([0, 0, 0], [w * 0.9, 0.3, w * 0.9], STONE, { taper: 0.96 });
  body.box([0, 0.3, 0], [w * 0.8, 1.5, w * 0.74], MASONRY, { taper: 0.9 });
  // Iron bands and a heavy door.
  body.box([0, 0.72, 0], [w * 0.79, 0.12, w * 0.73], IRON);
  body.box([0, 1.36, 0], [w * 0.75, 0.12, w * 0.69], IRON);
  body.box([0, 0.3, w * 0.34], [0.8, 1.05, 0.12], TIMBER_DARK);
  body.box([0, 0.72, w * 0.36], [0.2, 0.2, 0.1], BRASS);
  body.gable([0, 1.8, 0], [w * 0.86, spec.height - 1.8, w * 0.8], ROOF, MASONRY_WARM);
  banner(body, w * 0.36, 0.3, w * 0.38, 1.1);
  return { body: body.build(), parts: [], rubble: rubbleHeap(spec.width, spec.depth, 53) };
}

function warHall(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const w = spec.width;
  const d = spec.depth;
  body.box([0, 0, 0], [w * 0.92, 0.42, d * 0.86], STONE, { taper: 0.97 });
  body.box([0, 0.42, 0], [w * 0.84, 1.3, d * 0.76], PLASTER);
  // The timber frame over the plaster.
  for (const x of [-0.42, -0.14, 0.14, 0.42]) {
    body.box([w * x, 0.42, d * 0.385], [0.12, 1.3, 0.06], TIMBER_DARK);
    body.box([w * x, 0.42, -d * 0.385], [0.12, 1.3, 0.06], TIMBER_DARK);
  }
  for (const z of [-0.38, 0, 0.38]) {
    body.box([w * 0.425, 0.42, d * z], [0.06, 1.3, 0.12], TIMBER_DARK);
    body.box([-w * 0.425, 0.42, d * z], [0.06, 1.3, 0.12], TIMBER_DARK);
  }
  body.box([0, 1.66, 0], [w * 0.88, 0.1, d * 0.8], TIMBER_DARK);
  body.gable([0, 1.76, 0], [w * 0.98, spec.height - 1.76, d * 0.92], ROOF, PLASTER);
  // Doors, and a warm light behind them.
  body.box([0, 0.42, d * 0.39], [0.7, 1.0, 0.06], TIMBER);
  body.box([0, 0.5, d * 0.4], [0.06, 0.84, 0.05], EMBER);
  banner(body, w * 0.34, 0.42, d * 0.46, 1.5);
  banner(body, -w * 0.34, 0.42, d * 0.46, 1.5);
  return { body: body.build(), parts: [], rubble: rubbleHeap(spec.width, spec.depth, 67) };
}

/** For any building with no design of its own: a plain stone house. */
function generic(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const walls = spec.height * 0.62;
  body.box([0, 0, 0], [spec.width * 0.9, 0.24, spec.depth * 0.9], STONE);
  body.box([0, 0.24, 0], [spec.width * 0.8, walls, spec.depth * 0.76], MASONRY, { taper: 0.94 });
  body.gable(
    [0, 0.24 + walls, 0],
    [spec.width * 0.86, spec.height - walls - 0.24, spec.depth * 0.8],
    ROOF,
    MASONRY_WARM,
  );
  return { body: body.build(), parts: [], rubble: rubbleHeap(spec.width, spec.depth, 5) };
}

function bastionTower(spec: StandInSpec): StructureModel {
  const body = new ShapeBuilder();
  const w = spec.width;
  const r = w * 0.44;
  // Heavy battered octagonal keep base
  body.drum([0, 0, 0], r * 1.18, r * 1.06, 0.48, 8, STONE_DARK);
  body.drum([0, 0.48, 0], r * 1.04, r * 0.88, 1.82, 8, MASONRY);
  // Reinforced iron girdle bands & parapet ledge
  body.drum([0, 1.25, 0], r * 0.99, r * 0.99, 0.14, 8, IRON);
  body.drum([0, 2.3, 0], r * 1.12, r * 1.14, 0.24, 8, STONE);
  // Eight stone crenellation merlons & 4 glowing bronze corner braziers
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const mx = Math.cos(angle) * r * 0.98;
    const mz = Math.sin(angle) * r * 0.98;
    body.box([mx, 2.54, mz], [0.28, 0.36, 0.2], MASONRY_WARM, { yaw: -angle });
    if (i % 2 === 1) {
      const bx = Math.cos(angle) * r * 1.04;
      const bz = Math.sin(angle) * r * 1.04;
      body.drum([bx, 2.54, bz], 0.12, 0.16, 0.22, 6, BRASS);
      body.crystal([bx, 2.74, bz], 0.1, 0.26, 5, EMBER);
    }
  }
  // Timber platform & gilded banner
  body.drum([0, 2.54, 0], r * 0.84, r * 0.84, 0.12, 8, TIMBER);
  banner(body, r * 0.82, 2.54, 0, 1.1);

  // Tracking twin-bolt turret head on the parapet
  const head = new ShapeBuilder();
  head.box([0, 0, 0], [0.58, 0.36, 0.62], TIMBER_DARK);
  head.box([0, 0.18, 0], [0.68, 0.12, 0.68], BRASS);
  head.box([-0.24, 0.12, 0.32], [0.14, 0.16, 0.72], IRON);
  head.box([0.24, 0.12, 0.32], [0.14, 0.16, 0.72], IRON);
  head.box([0, 0.2, 0.56], [0.82, 0.08, 0.12], BRASS);
  return {
    body: body.build(),
    parts: [{ name: 'head', motion: 'yaw', geometry: head.build(), pivot: [0, 2.66, 0] }],
    rubble: rubbleHeap(spec.width, spec.depth, 73),
  };
}

const DESIGNS: Record<string, (spec: StandInSpec) => StructureModel> = {
  starheart,
  boltTurret,
  watchspire,
  bastionTower,
  quarry,
  stoneVault,
  warHall,
};

export function buildStandIn(spec: StandInSpec): StructureModel {
  return (DESIGNS[spec.type] ?? generic)(spec);
}

/** The pieces a run of wall is put together from. */
export interface WallPieces {
  /** The post that stands in the middle of every wall tile. */
  readonly post: BufferGeometry;
  /** Half a span of wall, reaching from a post toward +X. Turned to face each neighbour. */
  readonly arm: BufferGeometry;
  /** The two pillars and doors of a gate, across the X axis. */
  readonly gate: BufferGeometry;
  /** What is left of one wall tile. */
  readonly rubble: BufferGeometry;
}

export function buildWallPieces(): WallPieces {
  const post = new ShapeBuilder();
  post.box([0, 0, 0], [0.62, 0.2, 0.62], STONE);
  post.box([0, 0.2, 0], [0.5, 1.5, 0.5], MASONRY, { taper: 0.9 });
  post.box([0, 1.7, 0], [0.56, 0.1, 0.56], STONE);
  post.drum([0, 1.8, 0], 0.2, 0, 0.14, 4, CLOTH, { yaw: Math.PI / 4 });

  const arm = new ShapeBuilder();
  arm.box([0.25, 0, 0], [0.5, 1.3, 0.36], MASONRY);
  arm.box([0.14, 1.3, 0], [0.2, 0.2, 0.36], MASONRY_WARM);
  arm.box([0.42, 1.3, 0], [0.16, 0.2, 0.36], MASONRY_WARM);

  const gate = new ShapeBuilder();
  for (const x of [-0.39, 0.39]) {
    gate.box([x, 0, 0], [0.24, 1.6, 0.6], MASONRY, { taper: 0.92 });
    gate.box([x, 1.6, 0], [0.3, 0.15, 0.66], STONE);
  }
  gate.box([0, 1.2, 0], [0.6, 0.26, 0.4], MASONRY_WARM);
  gate.box([0, 0, 0], [0.56, 1.2, 0.1], TIMBER);
  gate.box([0, 0.36, 0], [0.57, 0.08, 0.12], IRON);
  gate.box([0, 0.86, 0], [0.57, 0.08, 0.12], IRON);

  return {
    post: post.build(),
    arm: arm.build(),
    gate: gate.build(),
    rubble: rubbleHeap(1, 1, 3),
  };
}
