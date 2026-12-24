/**
 * Bespoke 3D scenic biome landmarks mounted on an island's outer shoulders.
 *
 * Every landmark stands strictly beyond the playable landing ring (`beyond >= 2.0`
 * tiles past `rimRadius`), avoiding the brook and dense trees/boulders, so
 * gameplay pathing and building footprints are never obstructed.
 *
 * Built with `ShapeBuilder` sharing `SurfaceLibrary.material({ space: 'object' })`,
 * each biome renders in at most 2 draw calls (1 static batch + 1 optional animated
 * accent mesh such as Highmeadow's rotating sky-windmill sails, Suncrest's
 * floating golden crystals, Frostspire's levitating rune shards, or Stormpeak's
 * lightning-synced storm-conductor pylons).
 */
import { factionForBiome, type SkyFactionDef } from '@shattersky/data';
import { type BufferGeometry, Group, Mesh } from 'three/webgpu';
import type { BiomeId } from '../biomes.ts';
import { ShapeBuilder, type Style } from '../entities/shapes.ts';
import { WHOLE } from '../entities/work.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import { seededRandom } from '../noise.ts';
import {
  brookCourse,
  brookHalfWidth,
  brookSide,
  edgeRadius,
  landHeight,
  shoulderWidth,
  type IslandShape,
} from './island-shape.ts';
import type { Scatter } from './woods-shape.ts';

/** Minimum distance beyond `rimRadius` so landmarks never encroach on the landing ring. */
export const LANDMARK_MIN_BEYOND = 2.05;
/** Maximum landmarks placed per island. */
const MAX_LANDMARKS = 5;
/** Target minimum landmarks before relaxing tree/boulder spacing slightly. */
const TARGET_MIN_LANDMARKS = 3;

export interface LandmarkAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly beyond: number;
  readonly yaw: number;
  readonly scale: number;
  /** 0 = biome hero centerpiece, 1 = secondary monolith/arch/column, 2 = scenic accent. */
  readonly role: 0 | 1 | 2;
}

export type AnimatedLandmarkMode = 'none' | 'windmill' | 'bob' | 'stormPulse';

export interface BuiltLandmarkSet {
  readonly staticGeometry: BufferGeometry | null;
  readonly animatedGeometry: BufferGeometry | null;
  readonly animatedPivot: readonly [number, number, number];
  readonly animatedYaw: number;
  readonly animatedMode: AnimatedLandmarkMode;
}

interface CandidateSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly beyond: number;
  readonly width: number;
  readonly yaw: number;
  readonly scale: number;
}

/**
 * Deterministically selects 3–6 scenic anchor spots strictly on outer shoulders
 * (`r >= rimRadius + LANDMARK_MIN_BEYOND`), clear of the brook, trees, and boulders.
 */
export function planLandmarks(shape: IslandShape, scatter: Scatter): LandmarkAnchor[] {
  const random = seededRandom(shape.seed + 6131);
  const course = brookCourse(shape);

  const hitsBrook = (angle: number, beyond: number): boolean => {
    if (course === null) return false;
    if (beyond < course.from - 1.4) return false;
    const side = Math.abs(brookSide(shape, angle, beyond));
    return side < brookHalfWidth(course, Math.max(beyond, course.from + 0.3)) + 2.1;
  };

  const hitsScatter = (
    x: number,
    z: number,
    treeClearance: number,
    boulderMargin: number,
  ): boolean => {
    for (const tree of scatter.trees) {
      if (Math.hypot(x - tree.x, z - tree.z) < treeClearance) return true;
    }
    for (const boulder of scatter.boulders) {
      if (Math.hypot(x - boulder.x, z - boulder.z) < boulder.size + boulderMargin) return true;
    }
    return false;
  };

  const chosen: CandidateSpot[] = [];

  const collect = (
    minWidth: number,
    minShoulder: number,
    treeClearance: number,
    boulderMargin: number,
    minSeparation: number,
    limit: number,
  ): void => {
    const steps = 96;
    const offset = random() * Math.PI * 2;
    const candidates: CandidateSpot[] = [];

    for (let i = 0; i < steps; i++) {
      const angle = offset + (i / steps) * Math.PI * 2;
      const width = edgeRadius(shape, angle) - shape.rimRadius;
      const sw = shoulderWidth(shape, angle);
      if (width < minWidth || sw < minShoulder) continue;

      const maxBeyond = width - 0.85;
      if (maxBeyond < LANDMARK_MIN_BEYOND) continue;

      const fractions = [0.56, 0.46, 0.66];
      for (const fraction of fractions) {
        const beyond = Math.min(maxBeyond, Math.max(LANDMARK_MIN_BEYOND, width * fraction));
        if (beyond < LANDMARK_MIN_BEYOND || beyond > maxBeyond) continue;
        if (hitsBrook(angle, beyond)) continue;

        const radius = shape.rimRadius + beyond;
        const x = shape.centreX + Math.cos(angle) * radius;
        const z = shape.centreZ + Math.sin(angle) * radius;
        if (hitsScatter(x, z, treeClearance, boulderMargin)) continue;

        const y = landHeight(shape, x, z) - 0.08;
        const yaw = angle + Math.PI * 0.5 + (random() - 0.5) * 0.55;
        const scale = 0.88 + random() * 0.24;
        candidates.push({ x, y, z, angle, beyond, width, yaw, scale });
        break;
      }
    }

    // Prefer wider, more prominent shoulders first so hero landmarks claim the best ridges.
    candidates.sort((a, b) => b.width - a.width || a.angle - b.angle);

    for (const candidate of candidates) {
      if (chosen.length >= limit) break;
      let separated = true;
      for (const existing of chosen) {
        if (Math.hypot(candidate.x - existing.x, candidate.z - existing.z) < minSeparation) {
          separated = false;
          break;
        }
      }
      if (!separated) continue;
      chosen.push(candidate);
    }
  };

  // Pass 1: spacious scenic spots on broad shoulders, well clear of trees & boulders.
  collect(3.3, 2.3, 1.55, 0.85, 7.2, MAX_LANDMARKS);
  // Pass 2: if densely wooded, relax tree/boulder margins slightly while preserving rim & brook safety.
  if (chosen.length < TARGET_MIN_LANDMARKS) {
    collect(3.0, 2.0, 1.15, 0.55, 4.8, TARGET_MIN_LANDMARKS + 1);
  }
  // Pass 3: narrower island fallback (still strictly >= LANDMARK_MIN_BEYOND and clear of brook).
  if (chosen.length < TARGET_MIN_LANDMARKS) {
    collect(2.92, 1.6, 0.85, 0.35, 3.6, TARGET_MIN_LANDMARKS);
  }

  return chosen.map((spot, index) => {
    const role: 0 | 1 | 2 = index === 0 ? 0 : index % 2 === 1 ? 1 : 2;
    return {
      x: spot.x,
      y: spot.y,
      z: spot.z,
      angle: spot.angle,
      beyond: spot.beyond,
      yaw: spot.yaw,
      scale: spot.scale,
      role,
    };
  });
}

/** Transforms a local offset `(lx, ly, lz)` around an anchor's world base, scale, and yaw. */
function localToWorld(
  anchor: LandmarkAnchor,
  lx: number,
  ly: number,
  lz: number,
): readonly [number, number, number] {
  const s = anchor.scale;
  const c = Math.cos(anchor.yaw);
  const sn = Math.sin(anchor.yaw);
  const rx = (lx * c + lz * sn) * s;
  const rz = (-lx * sn + lz * c) * s;
  return [anchor.x + rx, anchor.y + ly * s, anchor.z + rz];
}

// --- Biome Styles ---

const STONE_MOSS: Style = { surface: 'stone', tint: 0x8f8a7a };
const STONE_DARK: Style = { surface: 'stone', tint: 0x6f6c62 };
const MOSS_CAP: Style = { surface: 'plaster', tint: 0x628c4b };
const WAYSTONE_RUNE: Style = { surface: 'plaster', tint: 0xc8f0a8, glow: 0.55, metal: 0.1 };
const TIMBER_WARM: Style = { surface: 'timber', tint: 0x735235 };
const TIMBER_DARK: Style = { surface: 'timber', tint: 0x4f3825 };
const PLASTER_CREAM: Style = { surface: 'plaster', tint: 0xe2d6be };
const ROOF_WARM: Style = { surface: 'roof', tint: 0xb66045 };
const SAIL_CANVAS: Style = { surface: 'plaster', tint: 0xf0e6cf };
const FLOWER_GOLD: Style = { surface: 'plaster', tint: 0xf4c94e, glow: 0.18 };
const FLOWER_CORAL: Style = { surface: 'plaster', tint: 0xe87b64, glow: 0.15 };
const FLOWER_SKY: Style = { surface: 'plaster', tint: 0x7bc2e8, glow: 0.18 };

const SANDSTONE_LIGHT: Style = { surface: 'masonry', tint: 0xdcb985 };
const SANDSTONE_DEEP: Style = { surface: 'stone', tint: 0xb88652 };
const GOLD_TRIM: Style = { surface: 'metal', tint: 0xe8ba54, metal: 0.78 };
const SUN_CRYSTAL: Style = { surface: 'plaster', tint: 0xffd268, glow: 1.15, metal: 0.34 };

const FROST_STONE: Style = { surface: 'stone', tint: 0x7c93a8 };
const FROST_DARK: Style = { surface: 'masonry', tint: 0x4c6178 };
const SNOW_CAP: Style = { surface: 'plaster', tint: 0xe6f2fa };
const GLACIER_CRYSTAL: Style = { surface: 'plaster', tint: 0x84dcff, glow: 0.92, metal: 0.36 };
const GLACIER_CORE: Style = { surface: 'plaster', tint: 0xc2f0ff, glow: 1.25, metal: 0.42 };

const BASALT_DARK: Style = { surface: 'stone', tint: 0x38343a };
const BASALT_EDGE: Style = { surface: 'masonry', tint: 0x52494f };
const MAGMA_VEIN: Style = { surface: 'plaster', tint: 0xff6a1f, glow: 1.5 };
const STORM_IRON: Style = { surface: 'metal', tint: 0x4b4f5c, metal: 0.8 };
const STORM_COPPER: Style = { surface: 'metal', tint: 0xc97b42, metal: 0.85 };
const STORM_ARC_CORE: Style = { surface: 'plaster', tint: 0x9cd6ff, glow: 1.45, metal: 0.38 };

// --- Highmeadow Builders ---

function buildHighmeadowWindmill(
  builder: ShapeBuilder,
  sailBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): { readonly pivot: readonly [number, number, number]; readonly yaw: number } {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  // Stone foundation plinth + tapered timber-and-plaster windmill body.
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.96 * s, 0.82 * s, 0.78 * s, 8, STONE_MOSS, { yaw });
  builder.drum(localToWorld(anchor, 0, 0.75, 0), 0.78 * s, 0.56 * s, 2.15 * s, 8, PLASTER_CREAM, {
    yaw,
  });
  // Timber structural collar rings and corner braces.
  builder.drum(localToWorld(anchor, 0, 1.5, 0), 0.73 * s, 0.71 * s, 0.14 * s, 8, TIMBER_WARM, {
    yaw,
  });
  builder.drum(localToWorld(anchor, 0, 2.68, 0), 0.62 * s, 0.62 * s, 0.14 * s, 8, TIMBER_WARM, {
    yaw,
  });
  // Overhanging shingled cap roof + weather finial.
  builder.drum(localToWorld(anchor, 0, 2.8, 0), 0.78 * s, 0.05 * s, 0.85 * s, 8, ROOF_WARM, {
    yaw,
  });
  builder.box(localToWorld(anchor, 0, 0.75, 0.68), [0.34 * s, 0.68 * s, 0.14 * s], TIMBER_DARK, {
    yaw,
  });
  // Axle nacelle protruding on +Z side in anchor-local frame.
  builder.box(localToWorld(anchor, 0, 2.52, 0.64), [0.28 * s, 0.28 * s, 0.45 * s], TIMBER_DARK, {
    yaw,
  });

  // 4-blade timber & canvas sails centered at local origin [0, 0, 0] for clean Z-axis rotation.
  sailBuilder.drum([0, 0, -0.14 * s], 0.16 * s, 0.13 * s, 0.34 * s, 6, TIMBER_DARK, {
    pitch: Math.PI / 2,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // Main wooden spar radiating outward from hub.
    const sparLen = 1.65 * s;
    const midX = cos * (sparLen * 0.5);
    const midY = sin * (sparLen * 0.5);
    const w = Math.abs(cos) > 0.5 ? sparLen : 0.08 * s;
    const h = Math.abs(sin) > 0.5 ? sparLen : 0.08 * s;
    sailBuilder.box([midX, midY - h * 0.5, 0.06 * s], [w, h, 0.07 * s], TIMBER_WARM);

    // Canvas sail panel offset slightly to one side of each spar.
    const sailR = 1.05 * s;
    const sx = cos * sailR - sin * 0.16 * s;
    const sy = sin * sailR + cos * 0.16 * s;
    const sw = Math.abs(cos) > 0.5 ? 1.15 * s : 0.34 * s;
    const sh = Math.abs(sin) > 0.5 ? 1.15 * s : 0.34 * s;
    sailBuilder.box([sx, sy - sh * 0.5, 0.1 * s], [sw, sh, 0.04 * s], SAIL_CANVAS);
  }

  return { pivot: localToWorld(anchor, 0, 2.66, 0.92), yaw };
}

function buildHighmeadowWaystone(builder: ShapeBuilder, anchor: LandmarkAnchor): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.78 * s, 0.65 * s, 0.28 * s, 7, STONE_DARK, { yaw });
  // Tall weathered standing menhir with slight ancient lean.
  builder.box(localToWorld(anchor, 0, 0.22, 0), [0.68 * s, 2.35 * s, 0.38 * s], STONE_MOSS, {
    yaw,
    pitch: 0.07,
    taper: 0.62,
  });
  // Moss drape & glowing carved rune sigil.
  builder.box(localToWorld(anchor, 0, 2.38, 0.12), [0.46 * s, 0.24 * s, 0.28 * s], MOSS_CAP, {
    yaw,
    taper: 0.72,
  });
  builder.box(localToWorld(anchor, 0, 1.18, 0.19), [0.16 * s, 0.62 * s, 0.08 * s], WAYSTONE_RUNE, {
    yaw,
    pitch: 0.07,
  });
  // Smaller flanking companion stone.
  builder.box(localToWorld(anchor, 0.66, 0.08, 0.14), [0.42 * s, 1.32 * s, 0.28 * s], STONE_DARK, {
    yaw: yaw + 0.35,
    pitch: -0.09,
    taper: 0.65,
  });
}

function buildHighmeadowCairn(builder: ShapeBuilder, anchor: LandmarkAnchor): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.68 * s, 0.52 * s, 0.42 * s, 7, STONE_MOSS, { yaw });
  builder.drum(
    localToWorld(anchor, 0.04, 0.38, -0.02),
    0.48 * s,
    0.34 * s,
    0.42 * s,
    7,
    STONE_DARK,
    {
      yaw: yaw + 0.4,
    },
  );
  builder.drum(
    localToWorld(anchor, -0.02, 0.76, 0.03),
    0.32 * s,
    0.16 * s,
    0.4 * s,
    6,
    STONE_MOSS,
    {
      yaw: yaw + 0.8,
    },
  );
  builder.drum(localToWorld(anchor, 0, 1.12, 0), 0.17 * s, 0.08 * s, 0.24 * s, 6, MOSS_CAP, {
    yaw,
  });
  // Wildflower clusters around the cairn base.
  const flowers: readonly Style[] = [
    FLOWER_GOLD,
    FLOWER_CORAL,
    FLOWER_SKY,
    FLOWER_GOLD,
    FLOWER_SKY,
  ];
  for (let i = 0; i < flowers.length; i++) {
    const a = (i / flowers.length) * Math.PI * 2 + 0.3;
    const dist = 0.64 + (i % 2) * 0.22;
    const fx = Math.cos(a) * dist;
    const fz = Math.sin(a) * dist;
    builder.drum(localToWorld(anchor, fx, 0.02, fz), 0.16 * s, 0.11 * s, 0.22 * s, 5, MOSS_CAP, {
      yaw,
    });
    builder.crystal(
      localToWorld(anchor, fx, 0.16, fz),
      0.11 * s,
      0.22 * s,
      5,
      flowers[i] ?? FLOWER_GOLD,
      { yaw: yaw + a },
    );
  }
}

// --- Suncrest Builders ---

function buildSuncrestArch(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  for (const side of [-1, 1]) {
    const px = side * 0.96;
    builder.box(localToWorld(anchor, px, 0, 0), [0.76 * s, 0.42 * s, 0.76 * s], SANDSTONE_DEEP, {
      yaw,
      taper: 0.9,
    });
    builder.box(localToWorld(anchor, px, 0.4, 0), [0.54 * s, 2.15 * s, 0.54 * s], SANDSTONE_LIGHT, {
      yaw,
      taper: 0.84,
    });
    builder.box(localToWorld(anchor, px, 2.48, 0), [0.68 * s, 0.22 * s, 0.68 * s], GOLD_TRIM, {
      yaw,
    });
  }
  // Monumental sunstone lintel + stepped cornice.
  builder.box(localToWorld(anchor, 0, 2.66, 0), [2.78 * s, 0.42 * s, 0.62 * s], SANDSTONE_LIGHT, {
    yaw,
  });
  builder.box(localToWorld(anchor, 0, 3.06, 0), [2.25 * s, 0.26 * s, 0.52 * s], SANDSTONE_DEEP, {
    yaw,
    taper: 0.88,
  });
  builder.box(localToWorld(anchor, 0, 2.74, 0), [0.62 * s, 0.62 * s, 0.68 * s], GOLD_TRIM, {
    yaw,
    taper: 0.8,
  });
  // Floating warm sun crystal above the arch keystone.
  animBuilder.crystal(localToWorld(anchor, 0, 3.52, 0), 0.26 * s, 0.72 * s, 6, SUN_CRYSTAL, {
    yaw,
  });
}

function buildSuncrestObelisk(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.box(localToWorld(anchor, 0, 0, 0), [0.92 * s, 0.34 * s, 0.92 * s], SANDSTONE_DEEP, {
    yaw,
    taper: 0.88,
  });
  builder.box(localToWorld(anchor, 0, 0.32, 0), [0.66 * s, 2.38 * s, 0.66 * s], SANDSTONE_LIGHT, {
    yaw,
    taper: 0.48,
  });
  builder.box(localToWorld(anchor, 0, 1.35, 0), [0.58 * s, 0.14 * s, 0.58 * s], GOLD_TRIM, { yaw });
  builder.box(localToWorld(anchor, 0, 2.52, 0), [0.42 * s, 0.16 * s, 0.42 * s], GOLD_TRIM, { yaw });
  // Hovering warm crystal tip bobbing above the obelisk.
  animBuilder.crystal(localToWorld(anchor, 0, 2.86, 0), 0.22 * s, 0.68 * s, 4, SUN_CRYSTAL, {
    yaw,
  });
}

function buildSuncrestPillars(builder: ShapeBuilder, anchor: LandmarkAnchor): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  const specs: readonly {
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly h: number;
  }[] = [
    { x: 0, z: 0, w: 0.64, h: 1.95 },
    { x: 0.62, z: 0.26, w: 0.5, h: 1.28 },
    { x: -0.56, z: -0.22, w: 0.46, h: 0.92 },
  ];
  for (const spec of specs) {
    builder.box(
      localToWorld(anchor, spec.x, 0, spec.z),
      [spec.w * s, spec.h * s, spec.w * s],
      SANDSTONE_DEEP,
      { yaw, taper: 0.88 },
    );
    builder.box(
      localToWorld(anchor, spec.x, spec.h * 0.55, spec.z),
      [(spec.w + 0.14) * s, 0.16 * s, (spec.w + 0.14) * s],
      SANDSTONE_LIGHT,
      { yaw },
    );
    builder.box(
      localToWorld(anchor, spec.x, spec.h, spec.z),
      [(spec.w + 0.18) * s, 0.18 * s, (spec.w + 0.18) * s],
      GOLD_TRIM,
      { yaw, taper: 0.86 },
    );
  }
}

// --- Frostspire Builders ---

function buildFrostspireGlacierCluster(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 1.05 * s, 0.84 * s, 0.36 * s, 7, FROST_STONE, {
    yaw,
  });
  // Dramatic fan of faceted translucent-glow glacier crystals.
  builder.crystal(localToWorld(anchor, 0, 0.25, 0), 0.44 * s, 3.15 * s, 6, GLACIER_CORE, {
    yaw,
    pitch: 0.08,
  });
  builder.crystal(localToWorld(anchor, 0.52, 0.18, 0.22), 0.32 * s, 2.25 * s, 6, GLACIER_CRYSTAL, {
    yaw: yaw + 0.7,
    pitch: 0.28,
  });
  builder.crystal(localToWorld(anchor, -0.48, 0.16, 0.28), 0.3 * s, 2.05 * s, 5, GLACIER_CRYSTAL, {
    yaw: yaw - 0.85,
    pitch: 0.32,
  });
  builder.crystal(localToWorld(anchor, 0.18, 0.14, -0.52), 0.26 * s, 1.75 * s, 5, GLACIER_CRYSTAL, {
    yaw: yaw + 2.4,
    pitch: 0.36,
  });
  builder.crystal(localToWorld(anchor, -0.34, 0.12, -0.36), 0.22 * s, 1.35 * s, 5, SNOW_CAP, {
    yaw: yaw - 2.2,
    pitch: 0.4,
  });
  // Levitating frost prism hovering above the central crystal peak.
  animBuilder.crystal(localToWorld(anchor, 0, 3.55, 0.18), 0.18 * s, 0.56 * s, 5, GLACIER_CORE, {
    yaw,
  });
}

function buildFrostspireRuneMonolith(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.76 * s, 0.62 * s, 0.32 * s, 6, FROST_STONE, {
    yaw,
  });
  builder.box(localToWorld(anchor, 0, 0.28, 0), [0.68 * s, 2.45 * s, 0.42 * s], FROST_DARK, {
    yaw,
    taper: 0.72,
  });
  // Frost-rimmed shoulder ledges & glowing cyan rune inlays.
  builder.box(localToWorld(anchor, 0, 2.68, 0), [0.62 * s, 0.18 * s, 0.38 * s], SNOW_CAP, {
    yaw,
    taper: 0.8,
  });
  builder.box(localToWorld(anchor, 0, 0.95, 0.21), [0.16 * s, 0.45 * s, 0.08 * s], GLACIER_CORE, {
    yaw,
  });
  builder.box(localToWorld(anchor, 0, 1.65, 0.19), [0.24 * s, 0.36 * s, 0.08 * s], GLACIER_CORE, {
    yaw,
  });
  // Hovering diamond frost shard above the monolith crown.
  animBuilder.crystal(localToWorld(anchor, 0, 3.05, 0), 0.19 * s, 0.52 * s, 4, GLACIER_CORE, {
    yaw,
  });
}

function buildFrostspireIceSpires(builder: ShapeBuilder, anchor: LandmarkAnchor): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.72 * s, 0.54 * s, 0.28 * s, 6, FROST_STONE, {
    yaw,
  });
  builder.drum(
    localToWorld(anchor, -0.18, 0.2, 0),
    0.34 * s,
    0.02 * s,
    2.35 * s,
    6,
    GLACIER_CRYSTAL,
    {
      yaw,
      pitch: 0.16,
    },
  );
  builder.drum(localToWorld(anchor, 0.32, 0.15, 0.18), 0.26 * s, 0.02 * s, 1.68 * s, 5, SNOW_CAP, {
    yaw: yaw + 1.1,
    pitch: 0.24,
  });
}

// --- Stormpeak Builders ---

function buildStormpeakPylon(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  // Stepped obsidian & iron lightning-conductor base.
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.96 * s, 0.76 * s, 0.52 * s, 6, BASALT_DARK, {
    yaw,
  });
  builder.drum(localToWorld(anchor, 0, 0.48, 0), 0.52 * s, 0.26 * s, 2.55 * s, 6, STORM_IRON, {
    yaw,
  });
  // Copper Faraday collector rings along the mast.
  builder.drum(localToWorld(anchor, 0, 1.35, 0), 0.62 * s, 0.62 * s, 0.12 * s, 6, STORM_COPPER, {
    yaw,
  });
  builder.drum(localToWorld(anchor, 0, 2.15, 0), 0.48 * s, 0.48 * s, 0.12 * s, 6, STORM_COPPER, {
    yaw,
  });
  // Twin fork prongs cradling the storm plasma crystal.
  for (const side of [-1, 1]) {
    builder.box(
      localToWorld(anchor, side * 0.3, 2.75, 0),
      [0.14 * s, 0.95 * s, 0.16 * s],
      STORM_IRON,
      { yaw, pitch: side * 0.12, taper: 0.55 },
    );
  }
  // Glowing magma footing accents.
  builder.box(localToWorld(anchor, 0, 0.12, 0.62), [0.24 * s, 0.3 * s, 0.16 * s], MAGMA_VEIN, {
    yaw,
  });
  // Pulsing storm-conductor crystal tip (reacts to lightning `stormFlashBoost`).
  animBuilder.crystal(localToWorld(anchor, 0, 3.05, 0), 0.3 * s, 0.92 * s, 6, STORM_ARC_CORE, {
    yaw,
  });
}

function buildStormpeakBasaltColumns(builder: ShapeBuilder, anchor: LandmarkAnchor): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  const columns: readonly {
    readonly x: number;
    readonly z: number;
    readonly r: number;
    readonly h: number;
    readonly hot: boolean;
  }[] = [
    { x: 0, z: 0, r: 0.38, h: 2.65, hot: true },
    { x: 0.52, z: 0.18, r: 0.32, h: 1.92, hot: true },
    { x: -0.48, z: 0.22, r: 0.3, h: 1.65, hot: false },
    { x: 0.18, z: -0.48, r: 0.28, h: 2.18, hot: true },
    { x: -0.34, z: -0.4, r: 0.26, h: 1.22, hot: false },
  ];
  for (const col of columns) {
    builder.drum(
      localToWorld(anchor, col.x, 0, col.z),
      col.r * s,
      col.r * 0.92 * s,
      col.h * s,
      6,
      col.hot ? BASALT_DARK : BASALT_EDGE,
      { yaw },
    );
    if (col.hot) {
      // Glowing magma vein rising up the lower basalt fissure.
      builder.box(
        localToWorld(anchor, col.x * 0.72, 0.12, col.z * 0.72 + col.r * 0.62),
        [0.12 * s, Math.min(1.2, col.h * 0.55) * s, 0.1 * s],
        MAGMA_VEIN,
        { yaw },
      );
    }
  }
}

function buildStormpeakOutcrop(
  builder: ShapeBuilder,
  animBuilder: ShapeBuilder,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  builder.drum(localToWorld(anchor, 0, 0, 0), 0.56 * s, 0.34 * s, 1.42 * s, 6, BASALT_DARK, {
    yaw,
    pitch: 0.12,
  });
  builder.drum(localToWorld(anchor, 0.42, 0, -0.18), 0.38 * s, 0.22 * s, 1.05 * s, 6, BASALT_EDGE, {
    yaw: yaw + 0.5,
  });
  builder.box(localToWorld(anchor, 0, 0.18, 0.36), [0.14 * s, 0.72 * s, 0.1 * s], MAGMA_VEIN, {
    yaw,
  });
  builder.drum(localToWorld(anchor, 0, 1.38, 0.14), 0.12 * s, 0.06 * s, 0.85 * s, 5, STORM_COPPER, {
    yaw,
  });
  animBuilder.crystal(localToWorld(anchor, 0, 2.22, 0.14), 0.16 * s, 0.46 * s, 5, STORM_ARC_CORE, {
    yaw,
  });
}

// --- Sky-Faction Ruins & Heraldic Banners ---

const FACTION_BRASS: Style = { surface: 'metal', tint: 0xf4cd78, metal: 0.84 };

/** Resolves the Sky-Faction definition and parsed hex heraldry colour for `biome`. */
export function factionHeraldryForBiome(biome: BiomeId): {
  readonly faction: SkyFactionDef;
  readonly hex: number;
} {
  const faction = factionForBiome(biome);
  const parsed = Number.parseInt(faction.heraldryHex.replace(/^#/, ''), 16);
  const hex = Number.isFinite(parsed) ? parsed : 0x717a29;
  return { faction, hex };
}

/**
 * Adds a biome-matched Sky-Faction heraldic banner standard and weathered faction
 * ruin directly onto the existing static landmark batch (zero extra draw calls).
 */
function buildFactionBannerAndRuins(
  builder: ShapeBuilder,
  biome: BiomeId,
  anchor: LandmarkAnchor,
): void {
  const s = anchor.scale;
  const yaw = anchor.yaw;
  const { hex } = factionHeraldryForBiome(biome);
  const bannerCloth: Style = { surface: 'plaster', tint: hex };
  const bannerGlow: Style = { surface: 'plaster', tint: hex, glow: 0.42 };

  // Place heraldic banner standard snugly beside the landmark on the safe outer shoulder.
  const bx = anchor.role === 0 ? -1.05 : 0.92;
  const bz = anchor.role === 0 ? 0.35 : -0.32;
  const poleStyle =
    biome === 'stormpeak'
      ? STORM_IRON
      : biome === 'frostspire'
        ? FROST_DARK
        : biome === 'suncrest'
          ? SANDSTONE_DEEP
          : TIMBER_DARK;
  const ruinStyle =
    biome === 'stormpeak'
      ? BASALT_EDGE
      : biome === 'frostspire'
        ? FROST_STONE
        : biome === 'suncrest'
          ? SANDSTONE_LIGHT
          : STONE_MOSS;

  // Stone banner plinth, mast pole, brass crossbar, and swallowtail faction pennant.
  builder.drum(localToWorld(anchor, bx, 0, bz), 0.32 * s, 0.24 * s, 0.24 * s, 6, ruinStyle, {
    yaw,
  });
  builder.box(localToWorld(anchor, bx, 0.22, bz), [0.09 * s, 2.25 * s, 0.09 * s], poleStyle, {
    yaw,
  });
  builder.box(localToWorld(anchor, bx, 2.45, bz), [0.16 * s, 0.2 * s, 0.16 * s], FACTION_BRASS, {
    yaw,
    taper: 0.4,
  });
  builder.box(
    localToWorld(anchor, bx + 0.36, 2.24, bz),
    [0.76 * s, 0.07 * s, 0.07 * s],
    FACTION_BRASS,
    {
      yaw,
    },
  );
  // Twin-tail faction banner hanging cleanly from the crossbar in true faction heraldryHex.
  builder.box(
    localToWorld(anchor, bx + 0.38, 1.32, bz),
    [0.62 * s, 0.92 * s, 0.05 * s],
    bannerCloth,
    {
      yaw,
    },
  );
  builder.box(
    localToWorld(anchor, bx + 0.38, 1.66, bz),
    [0.22 * s, 0.26 * s, 0.07 * s],
    bannerGlow,
    {
      yaw,
    },
  );
  builder.box(
    localToWorld(anchor, bx + 0.22, 1.02, bz),
    [0.22 * s, 0.32 * s, 0.05 * s],
    bannerCloth,
    {
      yaw,
      taper: 0.45,
    },
  );
  builder.box(
    localToWorld(anchor, bx + 0.54, 1.02, bz),
    [0.22 * s, 0.32 * s, 0.05 * s],
    bannerCloth,
    {
      yaw,
      taper: 0.45,
    },
  );

  // Faction-specific weathered architectural ruin accent beside the banner plinth.
  const rx = bx + (anchor.role === 0 ? -0.42 : 0.44);
  const rz = bz - 0.34;
  if (biome === 'highmeadow') {
    // Broken Hearthguard mossy hearth-arch & fallen keystone.
    builder.box(localToWorld(anchor, rx, 0, rz), [0.34 * s, 1.05 * s, 0.32 * s], STONE_MOSS, {
      yaw: yaw + 0.2,
      taper: 0.82,
    });
    builder.box(
      localToWorld(anchor, rx + 0.22, 0.96, rz),
      [0.58 * s, 0.24 * s, 0.3 * s],
      STONE_DARK,
      {
        yaw: yaw + 0.2,
        pitch: 0.14,
      },
    );
  } else if (biome === 'suncrest') {
    // Cracked Suncrest Foundry bronze anvil pedestal & kiln arch fragment.
    builder.box(localToWorld(anchor, rx, 0, rz), [0.56 * s, 0.62 * s, 0.42 * s], SANDSTONE_DEEP, {
      yaw: yaw - 0.25,
      taper: 0.85,
    });
    builder.box(localToWorld(anchor, rx, 0.62, rz), [0.68 * s, 0.16 * s, 0.32 * s], FACTION_BRASS, {
      yaw: yaw - 0.25,
    });
  } else if (biome === 'frostspire') {
    // Shattered Observatory armillary stone pedestal & frost prism shard.
    builder.drum(localToWorld(anchor, rx, 0, rz), 0.38 * s, 0.3 * s, 0.72 * s, 6, FROST_DARK, {
      yaw,
    });
    builder.crystal(localToWorld(anchor, rx, 0.72, rz), 0.14 * s, 0.44 * s, 5, GLACIER_CRYSTAL, {
      yaw: yaw + 0.5,
      pitch: 0.22,
    });
  } else {
    // Weathered Stormpeak Corsair timber skiff rib ruin & copper mooring cleat.
    builder.box(localToWorld(anchor, rx, 0, rz), [0.22 * s, 1.15 * s, 0.18 * s], TIMBER_DARK, {
      yaw: yaw + 0.3,
      pitch: 0.32,
      taper: 0.7,
    });
    builder.drum(
      localToWorld(anchor, rx + 0.28, 0, rz + 0.16),
      0.24 * s,
      0.18 * s,
      0.46 * s,
      6,
      STORM_COPPER,
      {
        yaw,
      },
    );
  }

  // Sculpted glowing biome lantern brazier flanking the banner plinth (0 extra draw calls).
  const lx = bx + (anchor.role === 0 ? 0.56 : -0.56);
  const lz = bz + 0.24;
  const brazierMetal =
    biome === 'suncrest' ? GOLD_TRIM : biome === 'frostspire' ? FROST_DARK : STORM_IRON;
  const brazierFlame: Style =
    biome === 'frostspire'
      ? GLACIER_CORE
      : biome === 'stormpeak'
        ? MAGMA_VEIN
        : biome === 'suncrest'
          ? SUN_CRYSTAL
          : { surface: 'plaster', tint: 0xffd072, glow: 1.35 };
  builder.drum(localToWorld(anchor, lx, 0, lz), 0.22 * s, 0.14 * s, 0.18 * s, 6, brazierMetal, {
    yaw,
  });
  builder.drum(localToWorld(anchor, lx, 0.16, lz), 0.07 * s, 0.06 * s, 0.78 * s, 6, brazierMetal, {
    yaw,
  });
  builder.drum(localToWorld(anchor, lx, 0.92, lz), 0.18 * s, 0.24 * s, 0.16 * s, 6, brazierMetal, {
    yaw,
  });
  builder.crystal(localToWorld(anchor, lx, 1.06, lz), 0.13 * s, 0.34 * s, 6, brazierFlame, {
    yaw: yaw + 0.3,
  });
}

export interface LandmarkLightPool {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colour: number;
  readonly radius: number;
  readonly strength: number;
}

const LANDMARK_POOL_STYLE: Readonly<
  Record<BiomeId, { readonly colour: number; readonly radius: number; readonly strength: number }>
> = {
  highmeadow: { colour: 0xffc46b, radius: 3.1, strength: 0.34 },
  suncrest: { colour: 0xffd578, radius: 3.3, strength: 0.36 },
  frostspire: { colour: 0x7be8ff, radius: 3.3, strength: 0.38 },
  stormpeak: { colour: 0xff7836, radius: 3.5, strength: 0.44 },
};

/** Returns practical ground light pool specs for every outer-shoulder landmark in `biome`. */
export function landmarkLightPools(
  biome: BiomeId,
  anchors: readonly LandmarkAnchor[],
): readonly LandmarkLightPool[] {
  const style = LANDMARK_POOL_STYLE[biome];
  return anchors.map((anchor) => ({
    x: anchor.x,
    y: anchor.y + 0.14,
    z: anchor.z,
    colour: style.colour,
    radius: style.radius * (anchor.role === 0 ? 1.15 : anchor.role === 1 ? 1.0 : 0.78),
    strength: style.strength * (anchor.role === 2 ? 0.65 : 1.0),
  }));
}

/**
 * Pure geometry builder for any biome's scenic landmarks, producing at most 2
 * `BufferGeometry` meshes (1 static batch + 1 animated accent batch) carrying
 * all attributes required by `SurfaceLibrary`.
 */
export function buildBiomeLandmarkGeometries(
  biome: BiomeId,
  anchors: readonly LandmarkAnchor[],
): BuiltLandmarkSet {
  const staticBuilder = new ShapeBuilder();
  const animBuilder = new ShapeBuilder();
  let animatedPivot: readonly [number, number, number] = [0, 0, 0];
  let animatedYaw = 0;
  let animatedMode: AnimatedLandmarkMode = 'none';

  for (const anchor of anchors) {
    if (biome === 'highmeadow') {
      if (anchor.role === 0) {
        const mill = buildHighmeadowWindmill(staticBuilder, animBuilder, anchor);
        animatedPivot = mill.pivot;
        animatedYaw = mill.yaw;
        animatedMode = 'windmill';
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else if (anchor.role === 1) {
        buildHighmeadowWaystone(staticBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else {
        buildHighmeadowCairn(staticBuilder, anchor);
      }
    } else if (biome === 'suncrest') {
      animatedMode = 'bob';
      if (anchor.role === 0) {
        buildSuncrestArch(staticBuilder, animBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else if (anchor.role === 1) {
        buildSuncrestObelisk(staticBuilder, animBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else {
        buildSuncrestPillars(staticBuilder, anchor);
      }
    } else if (biome === 'frostspire') {
      animatedMode = 'bob';
      if (anchor.role === 0) {
        buildFrostspireGlacierCluster(staticBuilder, animBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else if (anchor.role === 1) {
        buildFrostspireRuneMonolith(staticBuilder, animBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else {
        buildFrostspireIceSpires(staticBuilder, anchor);
      }
    } else {
      animatedMode = 'stormPulse';
      if (anchor.role === 0) {
        buildStormpeakPylon(staticBuilder, animBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else if (anchor.role === 1) {
        buildStormpeakBasaltColumns(staticBuilder, anchor);
        buildFactionBannerAndRuins(staticBuilder, biome, anchor);
      } else {
        buildStormpeakOutcrop(staticBuilder, animBuilder, anchor);
      }
    }
  }

  return {
    staticGeometry: staticBuilder.empty ? null : staticBuilder.build(),
    animatedGeometry: animBuilder.empty ? null : animBuilder.build(),
    animatedPivot,
    animatedYaw,
    animatedMode: animBuilder.empty ? 'none' : animatedMode,
  };
}

interface BiomeEntry {
  readonly root: Group;
  readonly staticMesh: Mesh | null;
  readonly animatedMesh: Mesh | null;
  readonly animatedPivot: readonly [number, number, number];
  readonly animatedMode: AnimatedLandmarkMode;
  readonly geometries: readonly BufferGeometry[];
}

function initLandmarkMesh(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.flash = 0;
  mesh.userData.built = WHOLE;
  mesh.userData.weave = -1;
  mesh.userData.tier = 0;
  mesh.userData.damage = 0;
}

export class BiomeLandmarks {
  readonly group = new Group();

  readonly #anchors: readonly LandmarkAnchor[];
  readonly #library: SurfaceLibrary;
  readonly #cache = new Map<BiomeId, BiomeEntry>();
  #biome: BiomeId = 'highmeadow';
  #spin = 0;

  constructor(shape: IslandShape, scatter: Scatter, library: SurfaceLibrary) {
    this.group.name = 'biome landmarks';
    this.#anchors = planLandmarks(shape, scatter);
    this.#library = library;
    this.setBiome('highmeadow');
  }

  /** Scenic anchor spots chosen for this island's outer shoulders. */
  get anchors(): readonly LandmarkAnchor[] {
    return this.#anchors;
  }

  /** Active biome currently displayed. */
  get biome(): BiomeId {
    return this.#biome;
  }

  /** Practical ground light pools cast by this biome's illuminated landmarks. */
  lightPools(): readonly LandmarkLightPool[] {
    return landmarkLightPools(this.#biome, this.#anchors);
  }

  /** Number of visible meshes (draw calls) for the active biome (0, 1, or 2). */
  get drawCallCount(): number {
    const active = this.#cache.get(this.#biome);
    if (active === undefined) return 0;
    return (active.staticMesh !== null ? 1 : 0) + (active.animatedMesh !== null ? 1 : 0);
  }

  /** Switches landmarks to `biome`, lazily constructing and caching each biome's 1–2 meshes. */
  setBiome(biome: BiomeId): void {
    this.#biome = biome;
    let entry = this.#cache.get(biome);
    if (entry === undefined) {
      entry = this.#buildEntry(biome);
      this.#cache.set(biome, entry);
      this.group.add(entry.root);
    }
    for (const [id, cached] of this.#cache) {
      cached.root.visible = id === biome;
    }
  }

  /** Animates rotating windmill sails, bobbing crystals, and lightning-reactive Stormpeak pylons. */
  update(seconds: number, time: number, stormFlashBoost: number): void {
    const active = this.#cache.get(this.#biome);
    if (active === undefined || active.animatedMesh === null) return;
    const mesh = active.animatedMesh;
    if (active.animatedMode === 'windmill') {
      if (Number.isFinite(seconds) && seconds > 0) {
        this.#spin += seconds * 0.72;
        mesh.rotation.z = this.#spin;
      }
    } else if (active.animatedMode === 'bob') {
      if (Number.isFinite(time)) {
        mesh.position.y = active.animatedPivot[1] + Math.sin(time * 2.1) * 0.14;
      }
    } else if (active.animatedMode === 'stormPulse') {
      const boost = Number.isFinite(stormFlashBoost) ? Math.max(0, stormFlashBoost) : 0;
      const ambientPulse = Number.isFinite(time) ? 0.08 + 0.06 * Math.sin(time * 4.8) : 0.08;
      mesh.userData.flash = Math.min(1, Math.max(0, ambientPulse + boost * 1.15));
      if (Number.isFinite(time)) {
        mesh.position.y = active.animatedPivot[1] + Math.sin(time * 3.1) * 0.05;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const entry of this.#cache.values()) {
      entry.root.removeFromParent();
      for (const geometry of entry.geometries) geometry.dispose();
    }
    this.#cache.clear();
  }

  #buildEntry(biome: BiomeId): BiomeEntry {
    const built = buildBiomeLandmarkGeometries(biome, this.#anchors);
    const material = this.#library.material({ space: 'object' });
    const root = new Group();
    root.name = `landmarks:${biome}`;
    const geometries: BufferGeometry[] = [];

    let staticMesh: Mesh | null = null;
    if (built.staticGeometry !== null) {
      staticMesh = new Mesh(built.staticGeometry, material);
      staticMesh.name = `landmarks:${biome}:static`;
      initLandmarkMesh(staticMesh);
      root.add(staticMesh);
      geometries.push(built.staticGeometry);
    }

    let animatedMesh: Mesh | null = null;
    if (built.animatedGeometry !== null) {
      animatedMesh = new Mesh(built.animatedGeometry, material);
      animatedMesh.name = `landmarks:${biome}:animated`;
      initLandmarkMesh(animatedMesh);
      if (built.animatedMode === 'windmill') {
        animatedMesh.position.set(
          built.animatedPivot[0],
          built.animatedPivot[1],
          built.animatedPivot[2],
        );
        // 'YXZ' spins the sails around their local Z axle first, then yaws to face outward.
        animatedMesh.rotation.order = 'YXZ';
        animatedMesh.rotation.y = built.animatedYaw;
      }
      root.add(animatedMesh);
      geometries.push(built.animatedGeometry);
    }

    return {
      root,
      staticMesh,
      animatedMesh,
      animatedPivot: built.animatedPivot,
      animatedMode: built.animatedMode,
      geometries,
    };
  }
}
