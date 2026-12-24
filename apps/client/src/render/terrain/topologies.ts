/**
 * Shattersky 2.0: Deterministic 3D Tactical Island Topologies & Dynamic Cliff
 * Rim Crumbles.
 *
 * Mirrors the exact integer tile boundaries in `@shattersky/sim`'s
 * `topologies.ts` so visual chasms, twin bridges, sunken calderas, cardinal
 * stone choke spans, elevated northern citadel terraces, and dynamic sheared
 * cliff-rim breaches match gameplay pathing and knockoff zones 1:1.
 *
 * Built with `ShapeBuilder` sharing `SurfaceLibrary.material({ space: 'object' })`
 * so an entire island topology renders in 1 static draw call (+ 1 batched draw
 * call whenever rim crumbles exist).
 */
import type { IslandTopologyId, RimCrumbleView } from '@shattersky/protocol';
import { type BufferGeometry, Group, Mesh } from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { ShapeBuilder, type Style } from '../entities/shapes.ts';
import { WHOLE } from '../entities/work.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import { seededRandom } from '../noise.ts';
import type { IslandShape } from './island-shape.ts';

const STONE_WARM: Style = { surface: 'stone', tint: 0xb9a083 };
const STONE_PAVING: Style = { surface: 'masonry', tint: 0xc9b59a };
const STONE_MASONRY: Style = { surface: 'masonry', tint: 0x9b866e };
const STONE_DARK: Style = { surface: 'stone', tint: 0x6c6258 };
const CHASM_ABYSS: Style = { surface: 'stone', tint: 0x222933 };
const CHASM_CORE: Style = { surface: 'stone', tint: 0x151a22 };
const CALDERA_BASALT: Style = { surface: 'stone', tint: 0x2e2a30 };
const TIMBER_DECK: Style = { surface: 'timber', tint: 0x825d3b };
const TIMBER_RAIL: Style = { surface: 'timber', tint: 0x5d4129 };
const BRASS_TRIM: Style = { surface: 'metal', tint: 0xf4cd78, metal: 0.82 };
const LANTERN_GLOW: Style = { surface: 'plaster', tint: 0xffe4a0, glow: 1.25 };
const AETHER_VEIN: Style = { surface: 'plaster', tint: 0x38bdf8, glow: 1.25, metal: 0.3 };
const CALDERA_CORE: Style = { surface: 'plaster', tint: 0xff8c3a, glow: 1.45, metal: 0.25 };
const SALMON_TRIM: Style = { surface: 'roof', tint: 0xc86950 };

export interface TopologyMetrics {
  readonly topology: IslandTopologyId;
  readonly sizeTiles: number;
  readonly half: number;
  readonly bridgeOffset: number;
  readonly pitRadius: number;
  readonly trenchInner: number;
  readonly trenchOuter: number;
  readonly chokeHalfWidth: number;
  readonly cliffY: number;
  readonly rampOffset: number;
}

/**
 * Pure deterministic layout metrics matching `packages/sim/src/topologies.ts`
 * so 3D overlays align identically with simulation walkability and elevation.
 */
export function topologyMetrics(topology: IslandTopologyId, sizeTiles: number): TopologyMetrics {
  const safeSize = Math.max(16, Math.trunc(Number.isFinite(sizeTiles) ? sizeTiles : 44));
  const half = safeSize >> 1;
  const bridgeOffset = Math.max(4, Math.trunc(safeSize / 5));
  const pitR2 = Math.max(4, Math.trunc((safeSize * 10) / 44));
  const trenchIn2 = Math.max(pitR2 + 4, Math.trunc((safeSize * 24) / 44));
  const trenchOut2 = Math.max(trenchIn2 + 4, Math.trunc((safeSize * 30) / 44));
  const chokeHalf2 = Math.max(2, Math.trunc((safeSize * 4) / 44));
  const cliffY = half + 2;
  const rampOffset = Math.max(4, Math.trunc(safeSize / 7));

  return {
    topology,
    sizeTiles: safeSize,
    half,
    bridgeOffset,
    pitRadius: pitR2 / 2,
    trenchInner: trenchIn2 / 2,
    trenchOuter: trenchOut2 / 2,
    chokeHalfWidth: chokeHalf2 / 2,
    cliffY,
    rampOffset,
  };
}

function initTopologyMesh(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.flash = 0;
  mesh.userData.built = WHOLE;
  mesh.userData.weave = -1;
  mesh.userData.tier = 0;
  mesh.userData.damage = 0;
}

function buildChasmSegment(
  builder: ShapeBuilder,
  xMin: number,
  xMax: number,
  zMid: number,
  seedOffset: number,
): void {
  const width = xMax - xMin;
  if (width < 0.6) return;
  const xMid = (xMin + xMax) * 0.5;
  const chasmDepth = 4.0;

  // Deep abyssal rift floor plate + recessed inner obsidian canyon trough for layered depth.
  builder.box([xMid, 0.01, zMid], [width, 0.022, chasmDepth - 0.14], CHASM_ABYSS);
  builder.box(
    [xMid, 0.022, zMid],
    [Math.max(0.4, width - 0.3), 0.014, chasmDepth - 1.15],
    CHASM_CORE,
  );

  // North & south fractured basalt shelves + stepped stone lip curbs framing the chasm cut,
  // paired with jagged meandering Aether fissure seams and canted crystalline clusters.
  const steps = Math.max(2, Math.round(width / 1.4));
  const stepW = width / steps;
  for (let i = 0; i < steps; i++) {
    const sx = xMin + (i + 0.5) * stepW;
    const wave = Math.sin((i + seedOffset) * 2.3);
    const wave2 = Math.cos((i + seedOffset) * 1.7);
    const jitter = wave * 0.09;
    const h = 0.22 + Math.abs(wave2) * 0.16;

    // Outer fractured stone rim curbs.
    builder.box([sx, 0, zMid - 2.04 + jitter], [stepW * 1.03, h, 0.44], STONE_DARK, {
      taper: 0.76,
    });
    builder.box([sx, 0, zMid + 2.04 - jitter], [stepW * 1.03, h, 0.44], STONE_DARK, {
      taper: 0.76,
    });

    // Inner stepped abyssal basalt cliff ledges dropping into the void.
    const ledgeH = 0.09 + Math.abs(wave) * 0.07;
    builder.box(
      [sx, 0.015, zMid - 1.56 + jitter * 0.7],
      [stepW * 0.92, ledgeH, 0.46],
      CALDERA_BASALT,
      {
        taper: 0.72,
      },
    );
    builder.box(
      [sx, 0.015, zMid + 1.56 - jitter * 0.7],
      [stepW * 0.92, ledgeH, 0.46],
      CALDERA_BASALT,
      {
        taper: 0.72,
      },
    );

    // Broken, meandering luminescent Aether fissure vein segments instead of a flat ruler strip.
    const veinZ = zMid + wave * 0.34;
    const veinYaw = wave2 * 0.18;
    builder.box(
      [sx, 0.036, veinZ],
      [stepW * 0.88, 0.022, 0.16 + Math.abs(wave) * 0.1],
      AETHER_VEIN,
      {
        yaw: veinYaw,
      },
    );

    // Clustered canted Aether crystal spires emerging from the chasm walls every ~2 segments.
    if ((i + seedOffset) % 2 === 0 && width >= 2.0) {
      const side = (i + seedOffset) % 4 === 0 ? -1 : 1;
      const cz = zMid + side * (1.28 + Math.abs(wave2) * 0.22);
      const crystalH = 0.42 + Math.abs(wave) * 0.24;
      builder.crystal([sx, 0.03, cz], 0.14 + Math.abs(wave2) * 0.06, crystalH, 5, AETHER_VEIN, {
        yaw: wave2 * 1.4,
        pitch: -side * 0.34,
      });
      // Companion smaller secondary shard angled beside the main crystal.
      builder.crystal(
        [sx + stepW * 0.18, 0.03, cz - side * 0.12],
        0.09,
        crystalH * 0.62,
        5,
        AETHER_VEIN,
        {
          yaw: wave * 2.1,
          pitch: -side * 0.48,
        },
      );
    }

    // Occasional weathered masonry ruin blocks along the chasm edge for architectural history.
    if ((i + seedOffset) % 3 === 1) {
      const ruinSide = i % 2 === 0 ? -1 : 1;
      builder.box(
        [sx, h * 0.7, zMid + ruinSide * 2.12],
        [0.42, 0.18 + Math.abs(wave) * 0.1, 0.32],
        STONE_MASONRY,
        { yaw: wave2 * 0.25, taper: 0.86 },
      );
    }
  }
}

function buildArchedBridge(builder: ShapeBuilder, cx: number, zMid: number): void {
  const bridgeWidth = 4.0;
  const span = 4.4;
  const segments = 5;
  const segLen = span / segments;

  // Arched timber plank deck rising gently across the central chasm.
  for (let i = 0; i < segments; i++) {
    const t = (i + 0.5) / segments;
    const z = zMid - span * 0.5 + (i + 0.5) * segLen;
    const arch = Math.sin(t * Math.PI) * 0.14;
    const deckH = 0.08 + arch;
    builder.box([cx, 0.01, z], [bridgeWidth - 0.36, deckH, segLen + 0.06], TIMBER_DECK);
    // Transverse cross-plank rib for painterly tactile texture.
    builder.box([cx, deckH + 0.005, z], [bridgeWidth - 0.44, 0.025, 0.16], TIMBER_RAIL);
  }

  // Mid-span gilded brass keystone arch crests & external basalt corbel piers flanking the bridge.
  for (const edge of [-1, 1]) {
    const ex = cx + edge * (bridgeWidth * 0.5 - 0.16);
    const outerX = cx + edge * (bridgeWidth * 0.5 + 0.06);
    // External corbel buttress pier anchoring the mid-span over the chasm.
    builder.box([outerX, 0.01, zMid], [0.24, 0.34, 0.92], STONE_DARK, { taper: 0.8 });
    // Raised center keystone block & gilded brass arch crest medallion.
    builder.box([ex, 0.36, zMid], [0.34, 0.18, 0.62], STONE_PAVING, { taper: 0.9 });
    builder.box([ex, 0.54, zMid], [0.28, 0.06, 0.46], BRASS_TRIM);
    builder.box([outerX + edge * 0.04, 0.22, zMid], [0.06, 0.22, 0.32], BRASS_TRIM);
  }

  // Sturdy dressed-masonry north & south bridge abutments.
  for (const side of [-1, 1]) {
    const az = zMid + side * 2.18;
    builder.box([cx, 0, az], [bridgeWidth + 0.4, 0.22, 0.56], STONE_MASONRY, { taper: 0.92 });
    // Low side parapet railings & corner brass lantern bollards (never occlude crossing units).
    for (const edge of [-1, 1]) {
      const ex = cx + edge * (bridgeWidth * 0.5 - 0.16);
      builder.box([ex, 0.08, zMid], [0.24, 0.32, span - 0.3], STONE_WARM, { taper: 0.88 });
      builder.box([ex, 0.4, zMid], [0.28, 0.06, span - 0.25], TIMBER_RAIL);
      // Corner lantern posts at bridge entries crowned with salmon pagoda eaves & brass finials.
      builder.box([ex, 0, az], [0.38, 0.62, 0.38], STONE_MASONRY, { taper: 0.86 });
      builder.box([ex, 0.62, az], [0.3, 0.1, 0.3], BRASS_TRIM);
      builder.box([ex, 0.72, az], [0.2, 0.2, 0.2], LANTERN_GLOW);
      builder.box([ex, 0.92, az], [0.28, 0.08, 0.28], SALMON_TRIM, { taper: 0.6 });
      builder.drum([ex, 1.0, az], 0.06, 0.01, 0.14, 6, BRASS_TRIM);
    }
  }
}

function buildTwinBridge(
  builder: ShapeBuilder,
  shape: IslandShape,
  metrics: TopologyMetrics,
): void {
  const zMid = metrics.half;
  const westX = metrics.half - metrics.bridgeOffset;
  const eastX = metrics.half + metrics.bridgeOffset;
  const halfSpan = Math.sqrt(Math.max(4, shape.rimRadius * shape.rimRadius - 4)) - 0.35;
  const xLeft = shape.centreX - halfSpan;
  const xRight = shape.centreX + halfSpan;

  buildChasmSegment(builder, xLeft, westX - 2, zMid, 1);
  buildChasmSegment(builder, westX + 2, eastX - 2, zMid, 11);
  buildChasmSegment(builder, eastX + 2, xRight, zMid, 23);

  buildArchedBridge(builder, westX, zMid);
  buildArchedBridge(builder, eastX, zMid);
}

function buildCraterRim(builder: ShapeBuilder, shape: IslandShape, metrics: TopologyMetrics): void {
  const cx = shape.centreX;
  const cz = shape.centreZ;
  const pitR = metrics.pitRadius;
  const trenchIn = metrics.trenchInner;
  const trenchOut = metrics.trenchOuter;
  const trenchMid = (trenchIn + trenchOut) * 0.5;
  const trenchWidth = trenchOut - trenchIn;

  // Sunken multi-tiered obsidian caldera basin + incandescent molten magma core.
  builder.drum([cx, 0.01, cz], pitR - 0.08, pitR - 0.14, 0.025, 16, CALDERA_BASALT);
  builder.drum([cx, 0.024, cz], pitR * 0.82, pitR * 0.74, 0.02, 16, CHASM_CORE);
  builder.drum([cx, 0.04, cz], pitR * 0.56, pitR * 0.42, 0.032, 12, CALDERA_CORE);
  // Radiating crystalline caldera fracture veins + canted molten crystal spires bursting inside the pit.
  for (let i = 0; i < 6; i++) {
    const yaw = (i / 6) * Math.PI;
    builder.box(
      [cx, 0.048, cz],
      [pitR * 1.54, 0.026, 0.24],
      i % 2 === 0 ? CALDERA_CORE : AETHER_VEIN,
      { yaw },
    );
    const spireA = (i / 6) * Math.PI * 2 + 0.26;
    const sx = cx + Math.cos(spireA) * (pitR * 0.64);
    const sz = cz + Math.sin(spireA) * (pitR * 0.64);
    builder.crystal([sx, 0.03, sz], 0.16, 0.48 + (i % 2) * 0.18, 5, CALDERA_CORE, {
      yaw: -spireA,
      pitch: 0.34,
    });
  }
  // Stepped jagged caldera rim stone ring around `pitR`, accented with brass cardinal anchors & crystals.
  const rimSegs = 16;
  for (let i = 0; i < rimSegs; i++) {
    const a = (i / rimSegs) * Math.PI * 2;
    const rx = cx + Math.cos(a) * (pitR + 0.12);
    const rz = cz + Math.sin(a) * (pitR + 0.12);
    const h = 0.42 + (i % 3) * 0.16;
    const arcW = (Math.PI * 2 * pitR) / rimSegs + 0.22;
    builder.box([rx, 0, rz], [arcW, h, 0.72], i % 2 === 0 ? STONE_DARK : STONE_WARM, {
      yaw: -a + Math.PI * 0.5,
      taper: 0.72,
    });
    if (i % 4 === 0) {
      // Cardinal gilded brass caldera rune anchor facing each stone choke causeway.
      builder.box([rx, h * 0.85, rz], [0.56, 0.12, 0.44], BRASS_TRIM, {
        yaw: -a + Math.PI * 0.5,
      });
      builder.crystal([rx, h * 0.92, rz], 0.2, 0.58, 5, AETHER_VEIN, { yaw: a });
    } else if (i % 4 === 2) {
      // Diagonal magma basalt shard tooth jutting inward over the caldera.
      builder.crystal([rx, h * 0.62, rz], 0.14, 0.42, 5, CALDERA_CORE, {
        yaw: -a,
        pitch: 0.28,
      });
    }
  }

  // Outer fissure arcs in the 4 diagonal quadrants (layered obsidian canyon + stepped basalt ledges + crystals).
  const chokeAngle = Math.asin(Math.min(0.45, (metrics.chokeHalfWidth + 0.15) / trenchMid));
  const arcSamples = 5;
  for (let quad = 0; quad < 4; quad++) {
    const startA = quad * (Math.PI * 0.5) + chokeAngle;
    const endA = (quad + 1) * (Math.PI * 0.5) - chokeAngle;
    const spanA = endA - startA;
    if (spanA <= 0.05) continue;
    const segLen = (spanA * trenchMid) / arcSamples + 0.26;
    for (let s = 0; s < arcSamples; s++) {
      const a = startA + ((s + 0.5) / arcSamples) * spanA;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const fx = cx + cos * trenchMid;
      const fz = cz + sin * trenchMid;
      const tangentYaw = -a + Math.PI * 0.5;
      const wave = Math.sin((quad * 7 + s) * 2.1);

      // Deep chasm floor + recessed obsidian core trench.
      builder.box([fx, 0.01, fz], [segLen, 0.022, trenchWidth - 0.14], CHASM_ABYSS, {
        yaw: tangentYaw,
      });
      builder.box([fx, 0.022, fz], [segLen * 0.94, 0.014, trenchWidth - 1.05], CHASM_CORE, {
        yaw: tangentYaw,
      });
      // Meandering luminescent Aether rift seam.
      const veinR = trenchMid + wave * 0.26;
      builder.box(
        [cx + cos * veinR, 0.036, cz + sin * veinR],
        [segLen * 0.86, 0.022, 0.2],
        AETHER_VEIN,
        { yaw: tangentYaw + wave * 0.16 },
      );

      // Inner and outer stepped basalt shelves + fractured rim stone lips.
      const shelfInR = trenchIn + 0.34;
      const shelfOutR = trenchOut - 0.34;
      builder.box(
        [cx + cos * shelfInR, 0.015, cz + sin * shelfInR],
        [segLen * 0.9, 0.1, 0.42],
        CALDERA_BASALT,
        {
          yaw: tangentYaw,
          taper: 0.72,
        },
      );
      builder.box(
        [cx + cos * shelfOutR, 0.015, cz + sin * shelfOutR],
        [segLen * 0.9, 0.1, 0.42],
        CALDERA_BASALT,
        {
          yaw: tangentYaw,
          taper: 0.72,
        },
      );
      const ix = cx + cos * (trenchIn - 0.12);
      const iz = cz + sin * (trenchIn - 0.12);
      const ox = cx + cos * (trenchOut + 0.12);
      const oz = cz + sin * (trenchOut + 0.12);
      builder.box([ix, 0, iz], [segLen, 0.26, 0.38], STONE_DARK, { yaw: tangentYaw, taper: 0.76 });
      builder.box([ox, 0, oz], [segLen, 0.26, 0.38], STONE_DARK, { yaw: tangentYaw, taper: 0.76 });

      // Canted crystalline Aether spires emerging from alternating diagonal trench ledges.
      if (s % 2 === 1) {
        const edgeR = s === 1 ? trenchIn + 0.48 : trenchOut - 0.48;
        builder.crystal(
          [cx + cos * edgeR, 0.03, cz + sin * edgeR],
          0.14,
          0.46 + Math.abs(wave) * 0.16,
          5,
          AETHER_VEIN,
          { yaw: tangentYaw + wave * 0.8, pitch: s === 1 ? 0.36 : -0.36 },
        );
      }
    }
  }

  // 4 Cardinal stone choke spans (East, North, West, South) with brass arch keystones & glowing gate lanterns.
  const spanLength = trenchWidth + 0.8;
  const spanWidth = metrics.chokeHalfWidth * 2;
  for (let dir = 0; dir < 4; dir++) {
    const a = dir * (Math.PI * 0.5);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const bx = cx + cos * trenchMid;
    const bz = cz + sin * trenchMid;
    const yaw = -a + Math.PI * 0.5;

    // Dressed stone causeway deck across the outer trench.
    builder.box([bx, 0.01, bz], [spanWidth - 0.2, 0.14, spanLength], STONE_PAVING, { yaw });
    builder.box([bx, 0.14, bz], [spanWidth - 0.8, 0.03, spanLength - 0.4], STONE_WARM, { yaw });

    // Flanking stone curb rails, mid-span brass keystones & warm bastion lantern gate bollards.
    const perpX = -sin;
    const perpZ = cos;
    for (const side of [-1, 1]) {
      const sx = bx + perpX * side * (spanWidth * 0.5 - 0.15);
      const sz = bz + perpZ * side * (spanWidth * 0.5 - 0.15);
      builder.box([sx, 0.08, sz], [0.28, 0.3, spanLength - 0.2], STONE_MASONRY, {
        yaw,
        taper: 0.88,
      });
      // Mid-span raised keystone & brass crest plate on each choke parapet.
      builder.box([sx, 0.36, sz], [0.34, 0.14, 0.58], STONE_PAVING, { yaw, taper: 0.9 });
      builder.box([sx, 0.5, sz], [0.28, 0.05, 0.42], BRASS_TRIM, { yaw });
      for (const end of [-1, 1]) {
        const px = sx + cos * end * (spanLength * 0.45);
        const pz = sz + sin * end * (spanLength * 0.45);
        builder.box([px, 0, pz], [0.42, 0.58, 0.42], STONE_MASONRY, { yaw, taper: 0.85 });
        builder.box([px, 0.58, pz], [0.32, 0.1, 0.32], BRASS_TRIM, { yaw });
        builder.box([px, 0.68, pz], [0.2, 0.18, 0.2], LANTERN_GLOW, { yaw });
        builder.box([px, 0.86, pz], [0.28, 0.08, 0.28], SALMON_TRIM, { yaw, taper: 0.6 });
        builder.drum([px, 0.94, pz], 0.055, 0.01, 0.13, 6, BRASS_TRIM);
      }
    }
  }
}

function buildTerracedOverlook(
  builder: ShapeBuilder,
  shape: IslandShape,
  metrics: TopologyMetrics,
): void {
  const cliffZ = metrics.cliffY;
  const westRampX = metrics.half - metrics.rampOffset;
  const eastRampX = metrics.half + metrics.rampOffset;
  const terraceHeight = 0.24;

  // Elevated northern citadel masonry terrace deck sliced into east-west masonry courses inside rimRadius.
  const zStart = cliffZ + 1.0;
  const zEnd = shape.centreZ + shape.rimRadius - 0.7;
  const stripDepth = 2.0;
  for (let z = zStart; z < zEnd; z += stripDepth) {
    const zMid = Math.min(zEnd, z + stripDepth * 0.5);
    const dz = zMid - shape.centreZ;
    const halfW = Math.sqrt(Math.max(0, (shape.rimRadius - 0.65) ** 2 - dz * dz));
    if (halfW < 1.2) continue;
    const actualDepth = Math.min(stripDepth, zEnd - z) + 0.08;
    builder.box([shape.centreX, 0.01, zMid], [halfW * 2, terraceHeight, actualDepth], STONE_PAVING);
  }

  // Southern scarp retaining masonry wall along `z = cliffZ..cliffZ+1`, pierced at West & East ramps.
  const scarpHalfW = Math.sqrt(
    Math.max(4, (shape.rimRadius - 0.4) ** 2 - (cliffZ + 0.5 - shape.centreZ) ** 2),
  );
  const scarpMinX = shape.centreX - scarpHalfW;
  const scarpMaxX = shape.centreX + scarpHalfW;
  const wallSpans: readonly (readonly [number, number])[] = [
    [scarpMinX, westRampX - 2.0],
    [westRampX + 2.0, eastRampX - 2.0],
    [eastRampX + 2.0, scarpMaxX],
  ];

  for (const [x0, x1] of wallSpans) {
    const w = x1 - x0;
    if (w < 0.5) continue;
    const xm = (x0 + x1) * 0.5;
    builder.box([xm, 0, cliffZ + 0.5], [w, 0.52, 0.92], STONE_MASONRY, { taper: 0.9 });
    builder.box([xm, 0.52, cliffZ + 0.5], [w + 0.06, 0.09, 0.96], STONE_WARM);
    builder.box([xm, 0.61, cliffZ + 0.5], [w, 0.05, 0.24], BRASS_TRIM);
    // Inlaid gilded brass promenade crest strip along the northern terrace verge.
    builder.box(
      [xm, terraceHeight + 0.01, cliffZ + 1.16],
      [Math.max(0.4, w - 0.2), 0.025, 0.16],
      BRASS_TRIM,
    );
    // Buttress piers & crenellation merlons along the citadel scarp.
    const piers = Math.max(1, Math.floor(w / 2.6));
    for (let i = 0; i <= piers; i++) {
      const px = x0 + (i / Math.max(1, piers)) * w;
      builder.box([px, 0, cliffZ + 0.02], [0.46, 0.58, 0.42], STONE_DARK, { taper: 0.82 });
      builder.box([px, 0.62, cliffZ + 0.5], [0.54, 0.2, 0.54], STONE_PAVING, { taper: 0.9 });
    }
  }

  // Twin monumental gilded brass royal braziers flanking the central citadel overlook bastion.
  const centralMidX = (westRampX + eastRampX) * 0.5;
  const brazierOffset = Math.max(1.2, (eastRampX - westRampX - 4.0) * 0.34);
  for (const side of [-1, 1]) {
    const bx = centralMidX + side * brazierOffset;
    const bz = cliffZ + 0.5;
    builder.box([bx, 0.62, bz], [0.64, 0.26, 0.64], STONE_MASONRY, { taper: 0.84 });
    builder.drum([bx, 0.88, bz], 0.22, 0.34, 0.18, 8, BRASS_TRIM);
    builder.crystal([bx, 0.98, bz], 0.18, 0.44, 5, CALDERA_CORE, { yaw: side * 0.6 });
    builder.crystal([bx + side * 0.08, 0.96, bz], 0.1, 0.28, 5, LANTERN_GLOW, {
      yaw: -side * 1.1,
      pitch: 0.22,
    });
  }

  // Two wide 4-tile stepped masonry-and-timber citadel ramps with pagoda-capped entry lanterns.
  const rampWidth = 4.0;
  for (const rx of [westRampX, eastRampX]) {
    const treads = 4;
    const rampStartZ = cliffZ - 0.85;
    const rampEndZ = cliffZ + 1.15;
    const treadDepth = (rampEndZ - rampStartZ) / treads;
    for (let i = 0; i < treads; i++) {
      const h = terraceHeight * ((i + 1) / treads);
      const tz = rampStartZ + (i + 0.5) * treadDepth;
      builder.box([rx, 0.01, tz], [rampWidth - 0.34, h, treadDepth + 0.05], STONE_WARM);
      builder.box([rx, h + 0.01, tz], [rampWidth - 0.5, 0.025, 0.14], TIMBER_DECK);
    }
    // Flanking ramp cheek walls, stepped masonry buttresses & gilded pagoda entry lanterns.
    for (const side of [-1, 1]) {
      const ex = rx + side * (rampWidth * 0.5 - 0.15);
      builder.box([ex, 0, cliffZ + 0.15], [0.3, 0.44, 2.1], STONE_MASONRY, { taper: 0.88 });
      builder.box([ex + side * 0.14, 0, cliffZ + 0.15], [0.22, 0.3, 0.68], STONE_DARK, {
        taper: 0.82,
      });
      builder.box([ex, 0, rampStartZ - 0.1], [0.42, 0.64, 0.42], STONE_MASONRY, { taper: 0.85 });
      builder.box([ex, 0.64, rampStartZ - 0.1], [0.32, 0.1, 0.32], BRASS_TRIM);
      builder.box([ex, 0.74, rampStartZ - 0.1], [0.2, 0.2, 0.2], LANTERN_GLOW);
      builder.box([ex, 0.94, rampStartZ - 0.1], [0.3, 0.09, 0.3], SALMON_TRIM, { taper: 0.6 });
      builder.drum([ex, 1.03, rampStartZ - 0.1], 0.055, 0.01, 0.14, 6, BRASS_TRIM);
    }
  }
}

/**
 * Pure deterministic builder for an island's tactical topology 3D overlay.
 * Returns `null` for standardized `'plateau'` islands (0 draw calls).
 */
export function buildTopologyGeometry(
  topology: IslandTopologyId,
  shape: IslandShape,
  sizeTiles = 44,
): BufferGeometry | null {
  if (topology === 'plateau') return null;
  const metrics = topologyMetrics(topology, sizeTiles);
  const builder = new ShapeBuilder();

  if (topology === 'twinBridge') {
    buildTwinBridge(builder, shape, metrics);
  } else if (topology === 'craterRim') {
    buildCraterRim(builder, shape, metrics);
  } else {
    buildTerracedOverlook(builder, shape, metrics);
  }

  return builder.empty ? null : builder.build();
}

/**
 * Pure deterministic builder for dynamic cliff-fracture meshes rendered at
 * each active `RimCrumbleView` hazard gap along an island's outer rim.
 */
export function buildRimCrumblesGeometry(
  crumbles: readonly RimCrumbleView[],
  shape: IslandShape,
): BufferGeometry | null {
  if (crumbles.length === 0) return null;
  const builder = new ShapeBuilder();

  for (const crumble of crumbles) {
    const cx = toFloat(crumble.at.x);
    const cz = toFloat(crumble.at.y);
    const radius = Math.max(1.1, toFloat(crumble.radius));
    const random = seededRandom(crumble.id * 997 + 13);
    const outAngle = Math.atan2(cz - shape.centreZ, cx - shape.centreX);

    // Dark abyssal breach floor so players clearly read the knockoff gap.
    builder.drum([cx, 0.015, cz], radius * 0.96, radius * 0.92, 0.025, 10, CHASM_ABYSS, {
      yaw: outAngle,
    });
    // Glowing subterranean rift fracture lines along the sheared edge.
    builder.drum([cx, 0.032, cz], radius * 0.62, radius * 0.48, 0.02, 8, AETHER_VEIN, {
      yaw: outAngle + 0.3,
    });

    // Ring of sheared cliff rock teeth & tilted slabs bordering the crater notch.
    const shards = 10;
    for (let i = 0; i < shards; i++) {
      const a = outAngle + (i / shards) * Math.PI * 2 + (random() - 0.5) * 0.25;
      const dist = radius * (0.86 + random() * 0.24);
      const sx = cx + Math.cos(a) * dist;
      const sz = cz + Math.sin(a) * dist;
      const sw = 0.42 + random() * 0.38;
      const sh = 0.28 + random() * 0.38;
      const sd = 0.34 + random() * 0.3;
      builder.box([sx, -0.06, sz], [sw, sh, sd], i % 2 === 0 ? STONE_DARK : STONE_WARM, {
        yaw: a + random() * 0.5,
        pitch: 0.14 + random() * 0.22,
        taper: 0.68,
      });
    }
  }

  return builder.empty ? null : builder.build();
}

/**
 * Owns an island's static tactical topology overlay and dynamically synced
 * cliff-rim crumble meshes, sharing `SurfaceLibrary.material({ space: 'object' })`.
 */
export class IslandTopologyLayer {
  readonly group = new Group();

  readonly #shape: IslandShape;
  readonly #topology: IslandTopologyId;
  readonly #library: SurfaceLibrary;
  readonly #staticMesh: Mesh | null;
  #crumbleMesh: Mesh | null = null;
  #crumbleSignature = '';

  constructor(
    topology: IslandTopologyId,
    shape: IslandShape,
    sizeTiles: number,
    library: SurfaceLibrary,
  ) {
    this.group.name = `topology:${topology}`;
    this.#topology = topology;
    this.#shape = shape;
    this.#library = library;

    const geo = buildTopologyGeometry(topology, shape, sizeTiles);
    if (geo !== null) {
      const mesh = new Mesh(geo, library.material({ space: 'object' }));
      mesh.name = `topology:${topology}:static`;
      initTopologyMesh(mesh);
      this.group.add(mesh);
      this.#staticMesh = mesh;
    } else {
      this.#staticMesh = null;
    }
  }

  get topology(): IslandTopologyId {
    return this.#topology;
  }

  get drawCallCount(): number {
    return (this.#staticMesh !== null ? 1 : 0) + (this.#crumbleMesh !== null ? 1 : 0);
  }

  /** Rebuilds the batched rim-crumble fracture mesh only when `rimCrumbles` changes. */
  syncCrumbles(crumbles: readonly RimCrumbleView[] | undefined): void {
    const list = crumbles ?? [];
    const signature =
      list.length === 0 ? '' : list.map((c) => `${c.id}:${c.at.x}:${c.at.y}:${c.radius}`).join('|');
    if (signature === this.#crumbleSignature) return;
    this.#crumbleSignature = signature;

    if (this.#crumbleMesh !== null) {
      this.#crumbleMesh.removeFromParent();
      this.#crumbleMesh.geometry.dispose();
      this.#crumbleMesh = null;
    }
    const geo = buildRimCrumblesGeometry(list, this.#shape);
    if (geo !== null) {
      const mesh = new Mesh(geo, this.#library.material({ space: 'object' }));
      mesh.name = 'topology:rimCrumbles';
      initTopologyMesh(mesh);
      this.group.add(mesh);
      this.#crumbleMesh = mesh;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    if (this.#staticMesh !== null) {
      this.#staticMesh.geometry.dispose();
    }
    if (this.#crumbleMesh !== null) {
      this.#crumbleMesh.geometry.dispose();
      this.#crumbleMesh = null;
    }
    this.#crumbleSignature = '';
  }
}
