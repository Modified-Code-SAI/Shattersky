/**
 * Shattersky 2.0: Multi-part 3D Sculpted Biome Boss Titans with lazy Colab
 * `.glb` hot-swap, glowing exposed weak-point crystals, Phase 1/2/3 aura shifts,
 * and live colorblind-safe geometric telegraph synchronization.
 *
 * Every sculpted fallback part is built with `ShapeBuilder` sharing
 * `SurfaceLibrary.material({ space: 'object' })` so Boss Titans harmonize
 * natively with the sunlit painterly Style B world, cast crisp shadows, and
 * display progressive ember-crack battle damage (`userData.damage`) and phase
 * tier sheen (`userData.tier`).
 */
import { bossTitanById } from '@shattersky/data';
import {
  angleToRadians,
  type BossTelegraphView,
  type BossTitanId,
  type BossTitanView,
  type SimEvent,
  type WorldView,
} from '@shattersky/protocol';
import {
  abs,
  attribute,
  dot,
  float,
  int,
  ivec2,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionViewDirection,
  pow,
  texture,
  textureLoad,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec3,
} from 'three/tsl';
import {
  type BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
} from 'three/webgpu';
import type { ModelLibrary, StreamingModelLibrary } from '../assets/models.ts';
import { toFloat } from '../coords.ts';
import type { GroundTelegraphs, LiveBossTelegraph } from '../fx/telegraphs.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { Rig } from './rig.ts';
import { ShapeBuilder, type Style } from './shapes.ts';
import { WHOLE } from './work.ts';

type FloatNode = Node<'float'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

export interface BossVisualMeta {
  readonly id: BossTitanId;
  readonly accentHex: number;
  readonly secondaryHex: number;
  readonly hoverY: number;
  readonly targetHeight: number;
  readonly auraRadius: number;
}

export const BOSS_VISUAL_META: Readonly<Record<BossTitanId, BossVisualMeta>> = {
  verdantWarden: {
    id: 'verdantWarden',
    accentHex: 0x38bdf8,
    secondaryHex: 0x717a29,
    hoverY: 0,
    targetHeight: 3.6,
    auraRadius: 2.1,
  },
  solarWyrm: {
    id: 'solarWyrm',
    accentHex: 0xf59e0b,
    secondaryHex: 0xc86950,
    hoverY: 0.28,
    targetHeight: 3.8,
    auraRadius: 2.25,
  },
  glacialSovereign: {
    id: 'glacialSovereign',
    accentHex: 0x7dd3fc,
    secondaryHex: 0xf4cd78,
    hoverY: 0.55,
    targetHeight: 3.7,
    auraRadius: 2.2,
  },
  tempestLeviathan: {
    id: 'tempestLeviathan',
    accentHex: 0xa78bfa,
    secondaryHex: 0x38bdf8,
    hoverY: 0.95,
    targetHeight: 3.9,
    auraRadius: 2.45,
  },
};

export interface BuiltBossRigParts {
  readonly body: BufferGeometry;
  readonly head: BufferGeometry;
  readonly leftLimb: BufferGeometry;
  readonly rightLimb: BufferGeometry;
  readonly weakPoint: BufferGeometry;
  readonly aura: BufferGeometry;
  readonly headPivot: readonly [number, number, number];
  readonly leftPivot: readonly [number, number, number];
  readonly rightPivot: readonly [number, number, number];
  readonly weakPointPivot: readonly [number, number, number];
  readonly auraPivot: readonly [number, number, number];
}

// --- Shared Style B Boss Materials ---
const MOSS_STONE: Style = { surface: 'stone', tint: 0xa2967e };
const MOSS_DARK: Style = { surface: 'stone', tint: 0x6f6c5c };
const MOSS_CANOPY: Style = { surface: 'plaster', tint: 0x677a2b };
const ANCIENT_TIMBER: Style = { surface: 'timber', tint: 0x5c422a };
const AETHER_CRYSTAL: Style = { surface: 'plaster', tint: 0x38bdf8, glow: 1.55, metal: 0.35 };
const WEAK_GOLD_CORE: Style = { surface: 'plaster', tint: 0xffdf78, glow: 1.75, metal: 0.35 };

const OBSIDIAN_PLATE: Style = { surface: 'stone', tint: 0x2e2930 };
const OBSIDIAN_EDGE: Style = { surface: 'masonry', tint: 0x4b424d };
const BRASS_FORGE: Style = { surface: 'metal', tint: 0xe8ba54, metal: 0.86 };
const KILN_TERRACOTTA: Style = { surface: 'roof', tint: 0xc86950 };
const MAGMA_CORE: Style = { surface: 'plaster', tint: 0xff7b26, glow: 1.65, metal: 0.25 };

const FROST_SLATE: Style = { surface: 'stone', tint: 0x7b92a8 };
const FROST_STEEL: Style = { surface: 'metal', tint: 0x4c6178, metal: 0.72 };
const SNOW_CREST: Style = { surface: 'plaster', tint: 0xe6f2fa };
const PRISM_ICE: Style = { surface: 'plaster', tint: 0x84dcff, glow: 1.45, metal: 0.38 };

const STORM_BASALT: Style = { surface: 'stone', tint: 0x35323c };
const STORM_IRON: Style = { surface: 'metal', tint: 0x525768, metal: 0.82 };
const CORSAIR_COPPER: Style = { surface: 'metal', tint: 0xd18246, metal: 0.86 };
const TEMPEST_BANNER: Style = { surface: 'plaster', tint: 0x9a52d9, glow: 0.45 };
const TEMPEST_CORE: Style = { surface: 'plaster', tint: 0xb794ff, glow: 1.65, metal: 0.36 };

/** Helper building an articulated 6-segment orbital phase aura ring centered at local origin. */
function buildPhaseAuraRing(radius: number, primary: Style, trim: Style): BufferGeometry {
  const b = new ShapeBuilder();
  const count = 8;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    const isCrystal = i % 2 === 0;
    if (isCrystal) {
      b.crystal([x, -0.26, z], 0.2, 0.56, 5, primary, { yaw: -a });
    } else {
      b.box([x, -0.06, z], [0.56, 0.12, 0.16], trim, { yaw: -a + Math.PI * 0.5 });
    }
  }
  return b.build();
}

/** Builds an expressive faceted weak-point crystal cluster centered at local origin. */
function buildWeakPointCluster(core: Style, frame: Style): BufferGeometry {
  const b = new ShapeBuilder();
  b.crystal([0, -0.45, 0], 0.38, 0.95, 6, core);
  b.crystal([0.28, -0.24, 0.16], 0.18, 0.54, 5, WEAK_GOLD_CORE, { pitch: 0.32, yaw: 0.6 });
  b.crystal([-0.28, -0.24, 0.16], 0.18, 0.54, 5, WEAK_GOLD_CORE, { pitch: 0.32, yaw: -0.6 });
  b.drum([0, -0.48, 0], 0.46, 0.42, 0.14, 6, frame);
  return b.build();
}

function buildVerdantWardenParts(): BuiltBossRigParts {
  // Sylvaron: moss-stone colossus with timber ribs, broad boulder pauldrons, and Starheart crystal chest.
  const body = new ShapeBuilder();
  // Heavy planted stone pillar legs & waist plinth.
  body.box([-0.62, 0, 0], [0.68, 1.15, 0.78], MOSS_DARK, { taper: 0.85 });
  body.box([0.62, 0, 0], [0.68, 1.15, 0.78], MOSS_DARK, { taper: 0.85 });
  body.box([0, 1.02, 0], [1.62, 0.52, 1.1], MOSS_STONE, { taper: 0.9 });
  // Broad vaulted limestone torso + ancient timber straps + mossy canopy shoulders.
  body.box([0, 1.48, 0], [2.15, 1.45, 1.38], MOSS_STONE, { taper: 0.84 });
  body.box([0, 2.78, 0], [2.28, 0.34, 1.42], MOSS_CANOPY, { taper: 0.92 });
  body.box([-1.08, 2.22, 0], [0.76, 0.76, 1.18], MOSS_DARK, { taper: 0.78 });
  body.box([1.08, 2.22, 0], [0.76, 0.76, 1.18], MOSS_DARK, { taper: 0.78 });
  body.box([-1.08, 2.94, 0], [0.84, 0.24, 1.12], MOSS_CANOPY, { taper: 0.8 });
  body.box([1.08, 2.94, 0], [0.84, 0.24, 1.12], MOSS_CANOPY, { taper: 0.8 });
  body.box([0, 1.62, 0.66], [1.45, 0.18, 0.18], ANCIENT_TIMBER);
  body.box([0, 2.48, 0.66], [1.65, 0.2, 0.2], BRASS_FORGE);
  // Dorsal ancient monolith spines rising behind the shoulders.
  body.box([-0.48, 2.85, -0.46], [0.34, 0.92, 0.34], MOSS_STONE, { pitch: -0.2, taper: 0.55 });
  body.box([0.48, 2.85, -0.46], [0.34, 0.92, 0.34], MOSS_STONE, { pitch: -0.2, taper: 0.55 });

  const head = new ShapeBuilder();
  head.box([0, 0, 0], [0.92, 0.78, 0.86], MOSS_STONE, { taper: 0.82 });
  head.box([0, 0.68, 0], [0.98, 0.22, 0.9], MOSS_CANOPY, { taper: 0.76 });
  // Glowing visor rune eyes & antlered timber-brass crown.
  head.box([-0.22, 0.36, 0.42], [0.22, 0.12, 0.08], AETHER_CRYSTAL);
  head.box([0.22, 0.36, 0.42], [0.22, 0.12, 0.08], AETHER_CRYSTAL);
  head.box([-0.5, 0.72, 0], [0.16, 0.62, 0.16], ANCIENT_TIMBER, { pitch: -0.18, yaw: 0.4 });
  head.box([0.5, 0.72, 0], [0.16, 0.62, 0.16], ANCIENT_TIMBER, { pitch: -0.18, yaw: -0.4 });

  const makeArm = (side: -1 | 1): BufferGeometry => {
    const a = new ShapeBuilder();
    a.box([side * 0.2, -0.95, 0], [0.54, 1.05, 0.54], MOSS_STONE, { taper: 0.88 });
    a.box([side * 0.24, -1.78, 0.14], [0.74, 0.86, 0.84], MOSS_DARK, { taper: 0.84 });
    a.box([side * 0.24, -1.05, 0.24], [0.64, 0.16, 0.64], BRASS_FORGE);
    a.crystal([side * 0.32, -1.6, 0.5], 0.16, 0.45, 5, AETHER_CRYSTAL, { pitch: 0.5 });
    return a.build();
  };

  return {
    body: body.build(),
    head: head.build(),
    leftLimb: makeArm(-1),
    rightLimb: makeArm(1),
    weakPoint: buildWeakPointCluster(AETHER_CRYSTAL, BRASS_FORGE),
    aura: buildPhaseAuraRing(
      BOSS_VISUAL_META.verdantWarden.auraRadius,
      AETHER_CRYSTAL,
      MOSS_CANOPY,
    ),
    headPivot: [0, 2.95, 0.12],
    leftPivot: [-1.42, 2.55, 0.05],
    rightPivot: [1.42, 2.55, 0.05],
    weakPointPivot: [0, 2.15, 0.72],
    auraPivot: [0, 1.85, 0],
  };
}

function buildSolarWyrmParts(): BuiltBossRigParts {
  // Ignis-Vael: brass-obsidian coiled magma wyrm with bronze furnace rings & solar fin wings.
  const body = new ShapeBuilder();
  // Coiled obsidian tail base wrapped with bronze astrolabe furnace rings.
  body.drum([0, 0, 0], 1.48, 1.28, 0.55, 10, OBSIDIAN_PLATE);
  body.drum([0, 0.52, -0.12], 1.18, 0.92, 0.78, 9, OBSIDIAN_EDGE);
  body.drum([0, 0.65, -0.12], 1.24, 1.24, 0.16, 10, BRASS_FORGE);
  // Sweeping serpentine upright chest torso with molten kiln vents.
  body.drum([0, 1.25, 0.08], 0.95, 0.82, 1.18, 8, OBSIDIAN_PLATE, { pitch: 0.12 });
  body.drum([0, 1.72, 0.16], 1.02, 1.02, 0.16, 8, BRASS_FORGE, { pitch: 0.12 });
  body.drum([0, 2.28, 0.24], 0.86, 0.62, 0.78, 8, OBSIDIAN_EDGE, { pitch: 0.16 });
  body.box([0, 1.45, -0.52], [0.34, 1.4, 0.44], KILN_TERRACOTTA, { taper: 0.65 });
  body.box([0, 1.82, -0.68], [0.18, 0.95, 0.28], MAGMA_CORE, { taper: 0.5 });

  const head = new ShapeBuilder();
  // Horned bronze-and-obsidian draconic skull & sweeping furnace crest.
  head.box([0, 0, 0.24], [0.96, 0.68, 1.25], OBSIDIAN_PLATE, { taper: 0.74 });
  head.box([0, -0.18, 0.42], [0.76, 0.26, 1.05], BRASS_FORGE, { taper: 0.78 });
  head.box([0, 0.08, 0.88], [0.54, 0.22, 0.28], MAGMA_CORE);
  // Swept golden horns.
  head.box([-0.42, 0.52, -0.2], [0.18, 0.92, 0.22], BRASS_FORGE, {
    pitch: -0.58,
    yaw: 0.28,
    taper: 0.4,
  });
  head.box([0.42, 0.52, -0.2], [0.18, 0.92, 0.22], BRASS_FORGE, {
    pitch: -0.58,
    yaw: -0.28,
    taper: 0.4,
  });
  head.box([0, 0.62, -0.15], [0.22, 0.58, 0.56], KILN_TERRACOTTA, { taper: 0.5 });

  const makeWing = (side: -1 | 1): BufferGeometry => {
    const w = new ShapeBuilder();
    w.box([side * 0.78, 0.18, -0.1], [1.45, 0.18, 0.34], BRASS_FORGE, { yaw: side * 0.22 });
    w.box([side * 1.12, -0.28, -0.25], [1.65, 0.75, 0.12], KILN_TERRACOTTA, {
      yaw: side * 0.25,
      taper: 0.72,
    });
    w.box([side * 1.65, 0.38, -0.2], [0.92, 0.22, 0.14], MAGMA_CORE, { yaw: side * 0.3 });
    return w.build();
  };

  return {
    body: body.build(),
    head: head.build(),
    leftLimb: makeWing(-1),
    rightLimb: makeWing(1),
    weakPoint: buildWeakPointCluster(MAGMA_CORE, BRASS_FORGE),
    aura: buildPhaseAuraRing(BOSS_VISUAL_META.solarWyrm.auraRadius, MAGMA_CORE, BRASS_FORGE),
    headPivot: [0, 3.0, 0.42],
    leftPivot: [-0.88, 2.25, 0.0],
    rightPivot: [0.88, 2.25, 0.0],
    weakPointPivot: [0, 2.02, 0.88],
    auraPivot: [0, 1.75, 0],
  };
}

function buildGlacialSovereignParts(): BuiltBossRigParts {
  // Borealis Rex: crystalline frost automaton crowned with Observatory prism-ice & brass astrolabe rings.
  const body = new ShapeBuilder();
  // Floating tapered crystal-and-slate obelisk lower core.
  body.crystal([0, 0.15, 0], 0.92, 1.45, 6, FROST_SLATE);
  body.drum([0, 1.25, 0], 0.98, 1.22, 1.38, 6, FROST_STEEL);
  body.drum([0, 1.95, 0], 1.28, 1.28, 0.16, 8, BRASS_FORGE);
  body.box([0, 2.55, 0], [1.72, 0.32, 1.25], SNOW_CREST, { taper: 0.85 });
  // Back prism crystal fan.
  body.crystal([-0.55, 2.45, -0.45], 0.26, 1.25, 5, PRISM_ICE, { pitch: -0.25, yaw: 0.35 });
  body.crystal([0.55, 2.45, -0.45], 0.26, 1.25, 5, PRISM_ICE, { pitch: -0.25, yaw: -0.35 });
  body.crystal([0, 2.55, -0.55], 0.32, 1.45, 6, PRISM_ICE, { pitch: -0.18 });

  const head = new ShapeBuilder();
  // Faceted glacial sovereign helm & brass observatory halo crown.
  head.crystal([0, -0.05, 0], 0.56, 0.98, 6, FROST_SLATE);
  head.box([0, 0.42, 0.46], [0.58, 0.16, 0.1], PRISM_ICE);
  head.drum([0, 0.82, 0], 0.72, 0.62, 0.14, 8, BRASS_FORGE);
  head.crystal([0, 0.88, 0], 0.22, 0.62, 4, PRISM_ICE);

  const makeSentinelArm = (side: -1 | 1): BufferGeometry => {
    const a = new ShapeBuilder();
    // Levitating frost-steel sentinel gauntlet with glowing prism lance blade.
    a.box([side * 0.26, -0.45, 0], [0.52, 0.68, 0.52], FROST_STEEL, { taper: 0.82 });
    a.box([side * 0.26, -0.05, 0], [0.58, 0.14, 0.58], BRASS_FORGE);
    a.crystal([side * 0.28, -1.55, 0.2], 0.28, 1.22, 5, PRISM_ICE, { pitch: 0.18 });
    return a.build();
  };

  return {
    body: body.build(),
    head: head.build(),
    leftLimb: makeSentinelArm(-1),
    rightLimb: makeSentinelArm(1),
    weakPoint: buildWeakPointCluster(PRISM_ICE, BRASS_FORGE),
    aura: buildPhaseAuraRing(BOSS_VISUAL_META.glacialSovereign.auraRadius, PRISM_ICE, BRASS_FORGE),
    headPivot: [0, 2.82, 0.06],
    leftPivot: [-1.36, 2.35, 0.08],
    rightPivot: [1.36, 2.35, 0.08],
    weakPointPivot: [0, 1.98, 0.96],
    auraPivot: [0, 1.95, 0],
  };
}

function buildTempestLeviathanParts(): BuiltBossRigParts {
  // Valkyra-Thane: storm-armored sky-titan / thunderhead manta with copper coils & swept lightning wings.
  const body = new ShapeBuilder();
  body.box([0, 0.45, -0.1], [1.42, 0.85, 2.25], STORM_BASALT, { taper: 0.82 });
  body.box([0, 1.15, 0.05], [1.65, 0.72, 1.95], STORM_IRON, { taper: 0.78 });
  // Dorsal copper Faraday coils & violet storm banners.
  for (const zOff of [-0.55, 0.05, 0.62]) {
    body.drum([0, 1.85, zOff], 0.34, 0.26, 0.42, 6, CORSAIR_COPPER);
    body.crystal([0, 2.22, zOff], 0.16, 0.48, 5, TEMPEST_CORE);
  }
  // Twin trailing lightning tail spars.
  body.box([-0.38, 0.62, -1.72], [0.22, 0.22, 1.45], STORM_IRON, { taper: 0.55 });
  body.box([0.38, 0.62, -1.72], [0.22, 0.22, 1.45], STORM_IRON, { taper: 0.55 });
  body.box([0, 0.48, -1.85], [0.46, 0.08, 1.35], TEMPEST_BANNER);

  const head = new ShapeBuilder();
  head.box([0, 0, 0.35], [1.15, 0.66, 1.18], STORM_IRON, { taper: 0.72 });
  head.box([0, 0.34, 0.45], [0.82, 0.22, 0.88], CORSAIR_COPPER, { taper: 0.75 });
  head.box([-0.3, 0.24, 0.9], [0.26, 0.12, 0.1], AETHER_CRYSTAL);
  head.box([0.3, 0.24, 0.9], [0.26, 0.12, 0.1], AETHER_CRYSTAL);
  // Swept lightning-rod horns.
  head.box([-0.55, 0.42, -0.05], [0.16, 0.88, 0.18], CORSAIR_COPPER, { pitch: -0.65, yaw: 0.32 });
  head.box([0.55, 0.42, -0.05], [0.16, 0.88, 0.18], CORSAIR_COPPER, { pitch: -0.65, yaw: -0.32 });

  const makeStormWing = (side: -1 | 1): BufferGeometry => {
    const w = new ShapeBuilder();
    // Swept armored manta wing with Faraday spar & glowing storm-violet membrane.
    w.box([side * 1.15, 0.08, 0.15], [2.25, 0.22, 0.48], STORM_IRON, { yaw: side * 0.24 });
    w.box([side * 1.32, -0.04, -0.32], [2.35, 0.14, 1.15], TEMPEST_BANNER, {
      yaw: side * 0.26,
      taper: 0.78,
    });
    w.box([side * 2.18, 0.14, -0.25], [0.65, 0.18, 0.24], CORSAIR_COPPER, { yaw: side * 0.35 });
    w.crystal([side * 2.42, 0.08, -0.32], 0.2, 0.62, 5, AETHER_CRYSTAL, {
      pitch: 1.2,
      yaw: side * 0.4,
    });
    return w.build();
  };

  return {
    body: body.build(),
    head: head.build(),
    leftLimb: makeStormWing(-1),
    rightLimb: makeStormWing(1),
    weakPoint: buildWeakPointCluster(TEMPEST_CORE, CORSAIR_COPPER),
    aura: buildPhaseAuraRing(
      BOSS_VISUAL_META.tempestLeviathan.auraRadius,
      TEMPEST_CORE,
      CORSAIR_COPPER,
    ),
    headPivot: [0, 1.55, 1.05],
    leftPivot: [-0.88, 1.38, 0.12],
    rightPivot: [0.88, 1.38, 0.12],
    weakPointPivot: [0, 1.28, 1.22],
    auraPivot: [0, 1.35, 0],
  };
}

/**
 * Pure deterministic sculpted multi-part geometry builder for each of the four
 * Biome Boss Titans, carrying every attribute required by `SurfaceLibrary`.
 */
export function buildBossSculptedParts(bossId: BossTitanId): BuiltBossRigParts {
  switch (bossId) {
    case 'verdantWarden':
      return buildVerdantWardenParts();
    case 'solarWyrm':
      return buildSolarWyrmParts();
    case 'glacialSovereign':
      return buildGlacialSovereignParts();
    case 'tempestLeviathan':
      return buildTempestLeviathanParts();
  }
}

/** Computes exact normalized telegraph fill progress (`0..1`) at `nowTick`. */
export function computeBossTelegraphProgress(
  telegraph: BossTelegraphView,
  nowTick: number,
): number {
  const span = Math.max(1, telegraph.impactTick - telegraph.startTick);
  return Math.min(1, Math.max(0, (nowTick - telegraph.startTick) / span));
}

/** Extracts active colorblind-safe geometric telegraphs for every living boss on `islandId`. */
export function extractBossTelegraphs(
  world: WorldView,
  islandId: number,
  blend: number,
): LiveBossTelegraph[] {
  const bosses = world.bosses;
  if (bosses === undefined || bosses.length === 0) return [];
  const nowTick = world.tick - 1 + blend;
  const out: LiveBossTelegraph[] = [];
  for (const boss of bosses) {
    if (boss.island !== islandId || boss.defeated || boss.telegraph === null) continue;
    const t = boss.telegraph;
    const def = bossTitanById(boss.bossId);
    const parsedHex = Number.parseInt(def.accentHex.replace(/^#/, ''), 16);
    const colour = Number.isFinite(parsedHex) ? parsedHex : BOSS_VISUAL_META[boss.bossId].accentHex;
    out.push({
      x: toFloat(t.at.x),
      z: toFloat(t.at.y),
      radius: toFloat(t.radius),
      progress: computeBossTelegraphProgress(t, nowTick),
      colour,
      kind: t.kind,
      direction: t.direction === null ? 0 : angleToRadians(t.direction),
    });
  }
  return out;
}

function initBossMesh(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.flash = 0;
  mesh.userData.built = WHOLE;
  mesh.userData.weave = -1;
  mesh.userData.tier = 0;
  mesh.userData.damage = 0;
}

interface HotSwapBossShader {
  readonly material: MeshStandardNodeMaterial;
  readonly rowAUniform: { value: number };
  readonly rowBUniform: { value: number };
  readonly blendUniform: { value: number };
  readonly flashUniform: { value: number };
  readonly phaseGlowUniform: { value: number };
  readonly weakPointUniform: { value: number };
}

/**
 * Material for lazy-streamed Colab `.glb` boss rigs: samples 1024x1024 PBR
 * `rig.map` when present, drives live GPU skeletal poses from `rig.poses`,
 * and layers gilded Phase Fresnel rim, Phase II/III boss-accent overdrive,
 * exposed 1.5x weak-point golden punish sheen, and hit-flash reactivity.
 */
function createHotSwapBossMaterial(rig: Rig, bossId: BossTitanId): HotSwapBossShader {
  const material = new MeshStandardNodeMaterial();
  const rowAUniform = uniform(0);
  const rowBUniform = uniform(0);
  const blendUniform = uniform(0);
  const flashUniform = uniform(0);
  const phaseGlowUniform = uniform(0);
  const weakPointUniform = uniform(0);
  const accent = new Color(BOSS_VISUAL_META[bossId].accentHex);
  const accentNode = vec3(accent.r, accent.g, accent.b);

  const hasSkin = rig.geometry.getAttribute('skin') !== undefined;
  let viewNormal: Vec3Node;
  if (hasSkin) {
    const skin: Vec4Node = attribute('skin', 'vec4');
    const read = (bone: FloatNode, row: FloatNode, line: number): Vec4Node =>
      textureLoad(rig.poses, ivec2(int(bone.add(0.5)).mul(3).add(line), int(row.add(0.5))));
    const between = (bone: FloatNode, line: number): Vec4Node =>
      mix(read(bone, rowAUniform, line), read(bone, rowBUniform, line), blendUniform);
    const line = (index: number): Vec4Node => {
      const first = between(skin.x, index);
      if (rig.influences === 1) return first;
      return first.mul(skin.z).add(between(skin.y, index).mul(skin.w));
    };
    const m0 = line(0);
    const m1 = line(1);
    const m2 = line(2);
    const rest: Vec3Node = positionGeometry;
    material.positionNode = vec3(
      dot(m0.xyz, rest).add(m0.w),
      dot(m1.xyz, rest).add(m1.w),
      dot(m2.xyz, rest).add(m2.w),
    );
    const posedNormal = vec3(
      dot(m0.xyz, normalGeometry),
      dot(m1.xyz, normalGeometry),
      dot(m2.xyz, normalGeometry),
    );
    viewNormal = normalize(varying(transformNormalToView(posedNormal)));
    material.normalNode = viewNormal;
  } else {
    viewNormal = normalize(varying(transformNormalToView(normalGeometry)));
  }

  const baseTint: Vec3Node =
    rig.map !== undefined ? texture(rig.map, uv()).rgb.mul(0.95) : attribute('color', 'vec3');
  const paint: Vec3Node = attribute('paint', 'vec3');
  const fresnel = pow(
    max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), float(1e-5)),
    float(3.0),
  );
  material.colorNode = mix(baseTint, vec3(1.0, 0.94, 0.82), flashUniform.mul(0.55));
  material.roughnessNode = mix(float(rig.map !== undefined ? 0.74 : 0.8), float(0.42), paint.z);
  material.metalnessNode = paint.z;
  material.emissiveNode = baseTint
    .mul(paint.y)
    .mul(float(1.4))
    .add(vec3(0.905, 0.612, 0.188).mul(fresnel).mul(float(0.26)))
    .add(accentNode.mul(fresnel).mul(phaseGlowUniform).mul(float(0.68)))
    .add(vec3(1.0, 0.86, 0.34).mul(fresnel).mul(weakPointUniform).mul(float(0.9)))
    .add(vec3(1.0, 0.82, 0.52).mul(flashUniform.mul(0.35)));
  return {
    material,
    rowAUniform,
    rowBUniform,
    blendUniform,
    flashUniform,
    phaseGlowUniform,
    weakPointUniform,
  };
}

interface BossActor {
  readonly id: number;
  readonly bossId: BossTitanId;
  readonly root: Group;
  readonly sculptedGroup: Group;
  readonly bodyMesh: Mesh;
  readonly headMesh: Mesh;
  readonly leftLimbMesh: Mesh;
  readonly rightLimbMesh: Mesh;
  readonly weakPointMesh: Mesh;
  readonly auraMesh: Mesh;
  readonly sculptedGeometries: readonly BufferGeometry[];
  readonly pivots: {
    readonly head: readonly [number, number, number];
    readonly left: readonly [number, number, number];
    readonly right: readonly [number, number, number];
    readonly weakPoint: readonly [number, number, number];
    readonly aura: readonly [number, number, number];
  };
  hotSwapMesh: Mesh | null;
  hotSwapMaterial: MeshStandardNodeMaterial | null;
  hotSwapRig: Rig | null;
  hotSwapShader: HotSwapBossShader | null;
  hotSwapAt: number;
  hotSwapTelegraphActive: boolean;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  yaw: number;
  phase: 1 | 2 | 3;
  flash: number;
  defeatAge: number;
  seen: number;
}

const DEFEAT_COLLAPSE_SECONDS = 1.35;

function turnYawToward(current: number, wanted: number, share: number): number {
  let delta = (wanted - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * Math.min(1, share);
}

/**
 * Manages rendering, animation, lazy Colab `.glb` hot-swap, and telegraph
 * synchronization for all Biome Boss Titans active on the viewed island.
 */
export class BossTitanLayer {
  readonly group = new Group();

  readonly #island: number;
  readonly #library: SurfaceLibrary;
  readonly #models: ModelLibrary;
  readonly #actors = new Map<number, BossActor>();
  readonly #requestedBossModels = new Set<BossTitanId>();
  readonly #loadedBossRigs = new Map<BossTitanId, Rig>();
  #frame = 0;
  #reducedMotion = false;
  #disposed = false;

  constructor(island: number, library: SurfaceLibrary, models: ModelLibrary) {
    this.#island = island;
    this.#library = library;
    this.#models = models;
    this.group.name = 'boss titans';
  }

  /** Number of Boss Titan actors currently rendered on this island. */
  get count(): number {
    return this.#actors.size;
  }

  /** Boss IDs whose lazy-streamed Colab `.glb` rigs are currently hot-swapped in. */
  get hotSwappedIds(): readonly BossTitanId[] {
    return [...this.#loadedBossRigs.keys()];
  }

  setReducedMotion(reduced: boolean): void {
    this.#reducedMotion = reduced;
  }

  /** Remembers boss positions right before each simulation tick for smooth frame blending. */
  capture(world: WorldView): void {
    const bosses = world.bosses;
    if (bosses === undefined) return;
    for (const boss of bosses) {
      if (boss.island !== this.#island) continue;
      const actor = this.#actors.get(boss.id);
      if (actor === undefined) continue;
      actor.fromX = toFloat(boss.pos.x);
      actor.fromZ = toFloat(boss.pos.y);
    }
  }

  /** Reacts to `bossPhaseShift` with an immediate hit/phase flash on the titan meshes. */
  onEvent(event: SimEvent): void {
    if (event.type !== 'bossPhaseShift' || event.island !== this.#island) return;
    const actor = this.#actors.get(event.boss);
    if (actor !== undefined) {
      actor.flash = this.#reducedMotion ? 0.45 : 1;
    }
  }

  /**
   * Synchronizes every Boss Titan on this island, triggers lazy Colab `.glb`
   * streaming if available, animates weak-point crystals & phase auras, and
   * updates `GroundTelegraphs` with live colorblind-safe geometric shapes.
   */
  sync(
    world: WorldView,
    blend: number,
    seconds: number,
    time: number,
    telegraphs?: GroundTelegraphs | null,
  ): void {
    const frame = ++this.#frame;
    const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const t = Number.isFinite(time) ? time : 0;
    const motion = this.#reducedMotion ? 0.35 : 1;
    const nowTick = world.tick - 1 + blend;

    const bosses = world.bosses ?? [];
    for (const boss of bosses) {
      if (boss.island !== this.#island) continue;
      let actor = this.#actors.get(boss.id);
      if (actor === undefined) {
        actor = this.#createActor(boss);
        this.#actors.set(boss.id, actor);
        this.group.add(actor.root);
        this.#tryLazyBossModel(boss.bossId);
      }
      actor.seen = frame;

      // Apply hot-swapped Colab rig if it arrived asynchronously.
      const streamedRig = this.#loadedBossRigs.get(boss.bossId);
      if (streamedRig !== undefined && actor.hotSwapMesh === null) {
        this.#attachHotSwapRig(actor, streamedRig);
      }

      if (boss.phase !== actor.phase) {
        actor.phase = boss.phase;
        actor.flash = Math.max(actor.flash, this.#reducedMotion ? 0.4 : 0.95);
      }
      actor.flash = Math.max(0, actor.flash - dt * 2.6);

      actor.toX = toFloat(boss.pos.x);
      actor.toZ = toFloat(boss.pos.y);
      const x = actor.fromX + (actor.toX - actor.fromX) * blend;
      const z = actor.fromZ + (actor.toZ - actor.fromZ) * blend;
      const wantedYaw = Math.PI / 2 - angleToRadians(boss.facing);
      actor.yaw = turnYawToward(actor.yaw, wantedYaw, dt * 8);

      const meta = BOSS_VISUAL_META[boss.bossId];
      const hpRatio = boss.maxHp > 0 ? Math.min(1, Math.max(0, boss.hp / boss.maxHp)) : 0;
      const damage = (1 - hpRatio) * 0.92;
      const tier = boss.phase === 3 ? 1 : boss.phase === 2 ? 0.55 : 0;

      if (boss.defeated) {
        actor.defeatAge = Math.min(DEFEAT_COLLAPSE_SECONDS, actor.defeatAge + dt);
        const drop = actor.defeatAge / DEFEAT_COLLAPSE_SECONDS;
        actor.root.position.set(x, meta.hoverY - drop * 3.2, z);
        actor.root.rotation.set(drop * 0.45, actor.yaw, drop * 0.25);
        actor.root.visible = drop < 0.99;
        continue;
      }

      actor.defeatAge = 0;
      actor.root.visible = true;

      // Telegraph wind-up posture (0 idle .. 1 peak impact strike).
      const teleProgress =
        boss.telegraph !== null ? computeBossTelegraphProgress(boss.telegraph, nowTick) : 0;
      const windupLift = boss.telegraph !== null ? Math.sin(teleProgress * Math.PI) : 0;

      // Phase-driven rhythmic hover / breathing energy.
      const phaseRate = boss.phase === 3 ? 2.4 : boss.phase === 2 ? 1.55 : 0.95;
      const breath = Math.sin(t * 2.0 * phaseRate + boss.id) * 0.16 * motion;
      actor.root.position.set(x, meta.hoverY + breath + windupLift * 0.35 * motion, z);
      actor.root.rotation.set(
        -windupLift * 0.14 * motion,
        actor.yaw,
        Math.sin(t * 1.1 + boss.id) * 0.04 * motion,
      );

      // Articulated head & limb animations tailored per boss archetype.
      actor.headMesh.rotation.set(
        -windupLift * 0.24 * motion,
        Math.sin(t * 1.3 + boss.id) * 0.14 * motion,
        0,
      );
      if (boss.bossId === 'tempestLeviathan' || boss.bossId === 'solarWyrm') {
        // Winged titans beat their wings faster as phases escalate and flare wide on telegraphs.
        const flap = (Math.sin(t * 3.4 * phaseRate + boss.id) * 0.28 + windupLift * 0.42) * motion;
        actor.leftLimbMesh.rotation.set(0, 0, flap);
        actor.rightLimbMesh.rotation.set(0, 0, -flap);
      } else {
        // Colossus & Frost Automaton raise articulated heavy fists/gauntlets during slams.
        const swing = Math.sin(t * 2.1 * phaseRate + boss.id) * 0.18 * motion;
        const slamRaise = -windupLift * 1.15 * motion;
        actor.leftLimbMesh.rotation.set(swing + slamRaise, 0, -windupLift * 0.18 * motion);
        actor.rightLimbMesh.rotation.set(-swing + slamRaise, 0, windupLift * 0.18 * motion);
      }

      // Exposed weak-point crystal animation: flares & spins rapidly during punish windows.
      actor.weakPointMesh.visible = actor.hotSwapMesh === null || boss.weakPointExposed;
      if (boss.weakPointExposed) {
        const pulse = 1.32 + Math.sin(t * (this.#reducedMotion ? 3.5 : 10.5)) * 0.18 * motion;
        actor.weakPointMesh.scale.setScalar(pulse);
        actor.weakPointMesh.rotation.y = t * (this.#reducedMotion ? 1.2 : 4.2);
        actor.weakPointMesh.userData.flash = this.#reducedMotion ? 0.35 : 0.75;
        actor.weakPointMesh.userData.tier = 1;
      } else {
        actor.weakPointMesh.scale.setScalar(0.62);
        actor.weakPointMesh.rotation.y = t * 0.6 * motion;
        actor.weakPointMesh.userData.flash = actor.flash * 0.5;
        actor.weakPointMesh.userData.tier = tier;
      }

      // Orbiting Phase 1 / 2 / 3 aura halo shift.
      const auraScale = boss.phase === 3 ? 1.34 : boss.phase === 2 ? 1.16 : 0.98;
      actor.auraMesh.scale.setScalar(auraScale);
      actor.auraMesh.rotation.y = t * 0.9 * phaseRate * motion;
      actor.auraMesh.rotation.x =
        boss.bossId === 'glacialSovereign'
          ? 0.28 + Math.sin(t * 1.4) * 0.15 * motion
          : Math.sin(t * 0.9 * phaseRate) * 0.12 * motion;
      actor.auraMesh.userData.tier = tier;
      actor.auraMesh.userData.flash =
        boss.phase === 3
          ? this.#reducedMotion
            ? 0.2
            : 0.38 + 0.18 * Math.sin(t * 8)
          : actor.flash * 0.5;

      // Apply progressive battle damage & hit flash across body/head/limbs.
      for (const part of [
        actor.bodyMesh,
        actor.headMesh,
        actor.leftLimbMesh,
        actor.rightLimbMesh,
      ]) {
        part.userData.damage = damage;
        part.userData.tier = tier;
        part.userData.flash = actor.flash;
      }

      // Advance live GPU skeletal animation & hit-flash on hot-swapped Colab boss GLBs.
      if (actor.hotSwapRig !== null && actor.hotSwapShader !== null) {
        const telegraphActive = boss.telegraph !== null;
        if (telegraphActive !== actor.hotSwapTelegraphActive) {
          actor.hotSwapTelegraphActive = telegraphActive;
          actor.hotSwapAt = 0;
        }
        const clip = telegraphActive
          ? (actor.hotSwapRig.clips.get('attack') ?? actor.hotSwapRig.clips.get('idle'))
          : actor.hotSwapRig.clips.get('idle');
        actor.hotSwapAt += dt * phaseRate * (this.#reducedMotion ? 0.4 : 1);
        if (clip !== undefined && clip.frames > 1) {
          const span = Math.max(0.05, clip.seconds);
          const progress = clip.loop
            ? (actor.hotSwapAt % span) / span
            : Math.min(1, actor.hotSwapAt / span);
          const pose = progress * (clip.frames - 1);
          const low = Math.floor(pose);
          const high = Math.min(clip.frames - 1, low + 1);
          actor.hotSwapShader.rowAUniform.value = clip.start + low;
          actor.hotSwapShader.rowBUniform.value = clip.start + high;
          actor.hotSwapShader.blendUniform.value = pose - low;
        }
        actor.hotSwapShader.flashUniform.value = actor.flash;
        actor.hotSwapShader.phaseGlowUniform.value =
          boss.phase === 3
            ? this.#reducedMotion
              ? 0.85
              : 0.95 + Math.sin(t * 6.5) * 0.2
            : boss.phase === 2
              ? 0.45
              : 0;
        actor.hotSwapShader.weakPointUniform.value = boss.weakPointExposed
          ? this.#reducedMotion
            ? 0.78
            : 0.92 + Math.sin(t * 9.5) * 0.22
          : 0;
      }
    }

    // Prune bosses no longer on this island.
    for (const [id, actor] of this.#actors) {
      if (actor.seen !== frame) {
        this.#disposeActor(actor);
        this.#actors.delete(id);
      }
    }

    // Push synchronized Boss Titan colorblind-safe geometric telegraphs.
    if (telegraphs !== null && telegraphs !== undefined) {
      telegraphs.setBossTelegraphs(extractBossTelegraphs(world, this.#island, blend));
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.group.removeFromParent();
    for (const actor of this.#actors.values()) {
      this.#disposeActor(actor);
    }
    this.#actors.clear();
    this.#requestedBossModels.clear();
    this.#loadedBossRigs.clear();
  }

  #createActor(boss: BossTitanView): BossActor {
    const parts = buildBossSculptedParts(boss.bossId);
    const material = this.#library.material({ space: 'object' });
    const root = new Group();
    root.name = `boss:${boss.bossId}:${boss.id}`;

    const sculptedGroup = new Group();
    sculptedGroup.name = `boss:${boss.bossId}:sculpted`;

    const bodyMesh = new Mesh(parts.body, material);
    bodyMesh.name = `boss:${boss.bossId}:body`;
    initBossMesh(bodyMesh);

    const headMesh = new Mesh(parts.head, material);
    headMesh.name = `boss:${boss.bossId}:head`;
    headMesh.position.set(parts.headPivot[0], parts.headPivot[1], parts.headPivot[2]);
    initBossMesh(headMesh);

    const leftLimbMesh = new Mesh(parts.leftLimb, material);
    leftLimbMesh.name = `boss:${boss.bossId}:leftLimb`;
    leftLimbMesh.position.set(parts.leftPivot[0], parts.leftPivot[1], parts.leftPivot[2]);
    initBossMesh(leftLimbMesh);

    const rightLimbMesh = new Mesh(parts.rightLimb, material);
    rightLimbMesh.name = `boss:${boss.bossId}:rightLimb`;
    rightLimbMesh.position.set(parts.rightPivot[0], parts.rightPivot[1], parts.rightPivot[2]);
    initBossMesh(rightLimbMesh);

    sculptedGroup.add(bodyMesh, headMesh, leftLimbMesh, rightLimbMesh);

    const weakPointMesh = new Mesh(parts.weakPoint, material);
    weakPointMesh.name = `boss:${boss.bossId}:weakPoint`;
    weakPointMesh.position.set(
      parts.weakPointPivot[0],
      parts.weakPointPivot[1],
      parts.weakPointPivot[2],
    );
    initBossMesh(weakPointMesh);

    const auraMesh = new Mesh(parts.aura, material);
    auraMesh.name = `boss:${boss.bossId}:aura`;
    auraMesh.position.set(parts.auraPivot[0], parts.auraPivot[1], parts.auraPivot[2]);
    auraMesh.castShadow = false;
    initBossMesh(auraMesh);

    root.add(sculptedGroup, weakPointMesh, auraMesh);

    const x = toFloat(boss.pos.x);
    const z = toFloat(boss.pos.y);
    const yaw = Math.PI / 2 - angleToRadians(boss.facing);
    root.position.set(x, BOSS_VISUAL_META[boss.bossId].hoverY, z);
    root.rotation.set(0, yaw, 0);

    return {
      id: boss.id,
      bossId: boss.bossId,
      root,
      sculptedGroup,
      bodyMesh,
      headMesh,
      leftLimbMesh,
      rightLimbMesh,
      weakPointMesh,
      auraMesh,
      sculptedGeometries: [
        parts.body,
        parts.head,
        parts.leftLimb,
        parts.rightLimb,
        parts.weakPoint,
        parts.aura,
      ],
      pivots: {
        head: parts.headPivot,
        left: parts.leftPivot,
        right: parts.rightPivot,
        weakPoint: parts.weakPointPivot,
        aura: parts.auraPivot,
      },
      hotSwapMesh: null,
      hotSwapMaterial: null,
      hotSwapRig: null,
      hotSwapShader: null,
      hotSwapAt: 0,
      hotSwapTelegraphActive: false,
      fromX: x,
      fromZ: z,
      toX: x,
      toZ: z,
      yaw,
      phase: boss.phase,
      flash: 0,
      defeatAge: 0,
      seen: 0,
    };
  }

  /** Attempts lazy streaming hot-swap from `ModelLibrary.loadBossOnDemand`, falling back cleanly on null. */
  #tryLazyBossModel(bossId: BossTitanId): void {
    if (this.#requestedBossModels.has(bossId)) return;
    this.#requestedBossModels.add(bossId);
    const streaming = this.#models as Partial<StreamingModelLibrary>;
    const existing = streaming.boss?.(bossId) ?? null;
    if (existing !== null) {
      this.#loadedBossRigs.set(bossId, existing);
      return;
    }
    const loader = streaming.loadBossOnDemand;
    if (typeof loader !== 'function') return;
    void loader.call(this.#models, bossId).then(
      (rig) => {
        if (this.#disposed || rig === null) return;
        this.#loadedBossRigs.set(bossId, rig);
      },
      () => undefined,
    );
  }

  #attachHotSwapRig(actor: BossActor, rig: Rig): void {
    const shader = createHotSwapBossMaterial(rig, actor.bossId);
    const mesh = new Mesh(rig.geometry, shader.material);
    mesh.name = `boss:${actor.bossId}:hotswap`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const targetH = BOSS_VISUAL_META[actor.bossId].targetHeight;
    const scale = rig.map !== undefined ? 1 : rig.height > 0.1 ? targetH / rig.height : 1;
    mesh.scale.setScalar(scale);
    actor.root.add(mesh);
    actor.sculptedGroup.visible = false;
    actor.hotSwapMesh = mesh;
    actor.hotSwapMaterial = shader.material;
    actor.hotSwapRig = rig;
    actor.hotSwapShader = shader;
    actor.hotSwapAt = 0;
  }

  #disposeActor(actor: BossActor): void {
    actor.root.removeFromParent();
    for (const geo of actor.sculptedGeometries) geo.dispose();
    if (actor.hotSwapMesh !== null) {
      actor.hotSwapMesh.removeFromParent();
      actor.hotSwapMesh = null;
    }
    if (actor.hotSwapMaterial !== null) {
      actor.hotSwapMaterial.dispose();
      actor.hotSwapMaterial = null;
    }
    actor.hotSwapRig = null;
    actor.hotSwapShader = null;
  }
}
