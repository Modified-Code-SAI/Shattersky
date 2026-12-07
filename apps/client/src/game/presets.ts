/**
 * One-click starter fortress presets for the Stronghold Builder.
 *
 * Each preset adapts cleanly to the selected Ascension tier (I through V),
 * honoring unlock tiers, per-structure caps, total counted structure limits,
 * buildable island radius, and non-overlapping footprints.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import type { Facing, StructureSetup } from '@shattersky/protocol';
import { footprintOf } from './ground.ts';

export const PRESET_IDS = ['citadel', 'bastion', 'funnel'] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export interface PresetMeta {
  readonly id: PresetId;
  readonly name: string;
  readonly shortName: string;
  readonly summary: string;
}

export const PRESETS: readonly PresetMeta[] = [
  {
    id: 'citadel',
    name: 'Citadel Ring',
    shortName: 'Citadel',
    summary: 'Balanced 360° walled ring with guarded stores, gates, and crossfire towers.',
  },
  {
    id: 'bastion',
    name: 'Twin Bastion',
    shortName: 'Bastion',
    summary: 'Fortified east & west defensive wings flanking a recessed Starheart core.',
  },
  {
    id: 'funnel',
    name: 'Killbox Funnel',
    shortName: 'Funnel',
    summary: 'Open southern trap corridor feeding ground raiders into mines and crossfire.',
  },
];

interface PieceSpec {
  readonly type: string;
  readonly tx: number;
  readonly ty: number;
  readonly facing?: Facing;
}

/** Generates a rectangular wall ring with optional gate positions and open gap tiles. */
function wallRing(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  opts: {
    readonly gates?: readonly (readonly [number, number])[];
    readonly gaps?: readonly (readonly [number, number])[];
  } = {},
): PieceSpec[] {
  const gateSet = new Set((opts.gates ?? []).map(([x, y]) => `${x},${y}`));
  const gapSet = new Set((opts.gaps ?? []).map(([x, y]) => `${x},${y}`));
  const pieces: PieceSpec[] = [];
  const pushTile = (tx: number, ty: number) => {
    const key = `${tx},${ty}`;
    if (gapSet.has(key)) return;
    pieces.push({ type: gateSet.has(key) ? 'gate' : 'wall', tx, ty, facing: 0 });
  };
  for (let x = minX; x <= maxX; x++) {
    pushTile(x, minY);
    pushTile(x, maxY);
  }
  for (let y = minY + 1; y < maxY; y++) {
    pushTile(minX, y);
    pushTile(maxX, y);
  }
  return pieces;
}

const CITADEL_PIECES: readonly PieceSpec[] = [
  // Core defenses & army backbone (Tier I+)
  { type: 'bastionTower', tx: 16, ty: 26 },
  { type: 'watchspire', tx: 21, ty: 17 },
  { type: 'boltTurret', tx: 17, ty: 21 },
  { type: 'boltTurret', tx: 25, ty: 21 },
  { type: 'warHall', tx: 16, ty: 16 },
  { type: 'paragonSanctum', tx: 25, ty: 16 },
  { type: 'stoneVault', tx: 20, ty: 24 },
  { type: 'aetherCistern', tx: 25, ty: 25 },
  { type: 'quarry', tx: 17, ty: 23 },
  { type: 'aetherWell', tx: 25, ty: 23 },
  { type: 'musterField', tx: 20, ty: 12 },
  { type: 'skyDock', tx: 20, ty: 29 },
  // Tier II–V heavy defenses & utility
  { type: 'cometcaster', tx: 20, ty: 25 },
  { type: 'stormpiercer', tx: 25, ty: 12 },
  { type: 'watchspire', tx: 17, ty: 12 },
  { type: 'boltTurret', tx: 25, ty: 29 },
  { type: 'boltTurret', tx: 16, ty: 29 },
  { type: 'sunlance', tx: 13, ty: 17 },
  { type: 'galeHorn', tx: 29, ty: 17, facing: 0 },
  { type: 'repulsorPylon', tx: 13, ty: 25 },
  { type: 'prismTower', tx: 29, ty: 25 },
  { type: 'shardReliquary', tx: 13, ty: 13 },
  { type: 'invocationForge', tx: 29, ty: 13 },
  { type: 'researchSpire', tx: 12, ty: 29 },
  { type: 'garrisonHall', tx: 29, ty: 29 },
  { type: 'starOrrery', tx: 16, ty: 8 },
  { type: 'shardScatterer', tx: 26, ty: 8 },
  // Perimeter walls & cardinal gates
  ...wallRing(15, 28, 15, 28, {
    gates: [
      [21, 15],
      [22, 28],
      [15, 21],
      [28, 22],
    ],
  }),
  // Hidden traps guarding the approaches
  { type: 'snapmine', tx: 21, ty: 14 },
  { type: 'snapmine', tx: 22, ty: 29 },
  { type: 'launchPlate', tx: 14, ty: 21, facing: 2 },
  { type: 'launchPlate', tx: 29, ty: 22, facing: 0 },
  { type: 'skyburstMine', tx: 24, ty: 14 },
  { type: 'skyburstMine', tx: 19, ty: 29 },
  { type: 'greatCharge', tx: 14, ty: 18 },
  { type: 'whirlwindSnare', tx: 29, ty: 26 },
];

const BASTION_PIECES: readonly PieceSpec[] = [
  // East & West defensive bastions anchored by Bastion Towers touching walls
  { type: 'bastionTower', tx: 16, ty: 21 },
  { type: 'bastionTower', tx: 26, ty: 21 },
  { type: 'boltTurret', tx: 14, ty: 21 },
  { type: 'boltTurret', tx: 28, ty: 21 },
  { type: 'watchspire', tx: 15, ty: 18 },
  { type: 'watchspire', tx: 27, ty: 18 },
  { type: 'stoneVault', tx: 15, ty: 24 },
  { type: 'aetherCistern', tx: 27, ty: 24 },
  { type: 'warHall', tx: 20, ty: 15 },
  { type: 'paragonSanctum', tx: 20, ty: 26 },
  { type: 'quarry', tx: 10, ty: 21 },
  { type: 'aetherWell', tx: 32, ty: 21 },
  { type: 'musterField', tx: 15, ty: 12 },
  { type: 'skyDock', tx: 26, ty: 12 },
  // Tier II–V reinforcements
  { type: 'cometcaster', tx: 15, ty: 28 },
  { type: 'cometcaster', tx: 26, ty: 28 },
  { type: 'stormpiercer', tx: 21, ty: 11 },
  { type: 'stormpiercer', tx: 21, ty: 31 },
  { type: 'boltTurret', tx: 11, ty: 17 },
  { type: 'boltTurret', tx: 31, ty: 17 },
  { type: 'galeHorn', tx: 11, ty: 25, facing: 2 },
  { type: 'galeHorn', tx: 31, ty: 25, facing: 0 },
  { type: 'sunlance', tx: 18, ty: 18 },
  { type: 'aetherRepeater', tx: 25, ty: 18 },
  { type: 'shardReliquary', tx: 21, ty: 34 },
  { type: 'garrisonHall', tx: 11, ty: 29 },
  { type: 'invocationForge', tx: 31, ty: 29 },
  { type: 'researchSpire', tx: 11, ty: 13 },
  { type: 'starOrrery', tx: 31, ty: 13 },
  // West wing enclosure
  ...wallRing(13, 18, 17, 27, {
    gates: [
      [18, 22],
      [15, 17],
    ],
  }),
  // East wing enclosure
  ...wallRing(25, 30, 17, 27, {
    gates: [
      [25, 22],
      [28, 17],
    ],
  }),
  // Connecting northern spine
  { type: 'wall', tx: 19, ty: 19 },
  { type: 'wall', tx: 20, ty: 19 },
  { type: 'wall', tx: 21, ty: 19 },
  { type: 'wall', tx: 22, ty: 19 },
  { type: 'wall', tx: 23, ty: 19 },
  { type: 'wall', tx: 24, ty: 19 },
  // Traps in the central breach
  { type: 'snapmine', tx: 21, ty: 25 },
  { type: 'snapmine', tx: 22, ty: 25 },
  { type: 'launchPlate', tx: 21, ty: 30, facing: 1 },
  { type: 'greatCharge', tx: 22, ty: 24 },
  { type: 'skyburstMine', tx: 14, ty: 16 },
  { type: 'skyburstMine', tx: 29, ty: 16 },
  { type: 'phantomCage', tx: 21, ty: 18 },
];

const FUNNEL_PIECES: readonly PieceSpec[] = [
  // Crossfire battery flanking the southern killbox
  { type: 'boltTurret', tx: 17, ty: 24 },
  { type: 'boltTurret', tx: 25, ty: 24 },
  { type: 'watchspire', tx: 21, ty: 16 },
  { type: 'paragonSanctum', tx: 17, ty: 19 },
  { type: 'stoneVault', tx: 25, ty: 19 },
  { type: 'aetherCistern', tx: 17, ty: 15 },
  { type: 'warHall', tx: 25, ty: 15 },
  { type: 'quarry', tx: 12, ty: 19 },
  { type: 'aetherWell', tx: 30, ty: 19 },
  { type: 'musterField', tx: 15, ty: 10 },
  { type: 'skyDock', tx: 26, ty: 10 },
  // Tier II–V killbox punishers
  { type: 'cometcaster', tx: 20, ty: 11 },
  { type: 'stormpiercer', tx: 13, ty: 24 },
  { type: 'stormpiercer', tx: 29, ty: 24 },
  { type: 'boltTurret', tx: 14, ty: 28 },
  { type: 'boltTurret', tx: 28, ty: 28 },
  { type: 'watchspire', tx: 13, ty: 15 },
  { type: 'watchspire', tx: 29, ty: 15 },
  { type: 'sunlance', tx: 17, ty: 28 },
  { type: 'prismTower', tx: 25, ty: 28 },
  { type: 'galeHorn', tx: 21, ty: 25, facing: 1 },
  { type: 'repulsorPylon', tx: 21, ty: 28 },
  { type: 'ambushCoil', tx: 19, ty: 25 },
  { type: 'ambushCoil', tx: 23, ty: 25 },
  { type: 'shardReliquary', tx: 21, ty: 8 },
  { type: 'garrisonHall', tx: 10, ty: 24 },
  { type: 'invocationForge', tx: 32, ty: 24 },
  { type: 'researchSpire', tx: 10, ty: 15 },
  // U-shaped outer wall with wide southern funnel entrance
  ...wallRing(15, 28, 14, 27, {
    gates: [
      [15, 20],
      [28, 20],
    ],
    gaps: [
      [20, 27],
      [21, 27],
      [22, 27],
      [23, 27],
    ],
  }),
  // Funnel guide walls channeling raiders straight into the killbox
  { type: 'wall', tx: 19, ty: 28 },
  { type: 'wall', tx: 19, ty: 29 },
  { type: 'wall', tx: 19, ty: 30 },
  { type: 'wall', tx: 24, ty: 28 },
  { type: 'wall', tx: 24, ty: 29 },
  { type: 'wall', tx: 24, ty: 30 },
  // Dense killbox trap corridor
  { type: 'snapmine', tx: 21, ty: 27 },
  { type: 'snapmine', tx: 22, ty: 27 },
  { type: 'launchPlate', tx: 20, ty: 29, facing: 1 },
  { type: 'launchPlate', tx: 23, ty: 29, facing: 1 },
  { type: 'whirlwindSnare', tx: 21, ty: 30 },
  { type: 'greatCharge', tx: 22, ty: 30 },
  { type: 'skyburstMine', tx: 18, ty: 27 },
  { type: 'skyburstMine', tx: 25, ty: 27 },
];

const PRESET_SPECS: Readonly<Record<PresetId, readonly PieceSpec[]>> = {
  citadel: CITADEL_PIECES,
  bastion: BASTION_PIECES,
  funnel: FUNNEL_PIECES,
};

function countsTowardLimit(def: StructureDef): boolean {
  return def.category !== 'wall' && def.category !== 'trap';
}

function insideBuildRadius(
  tx: number,
  ty: number,
  w: number,
  h: number,
  sizeTiles: number,
  buildRadiusMilli: number,
): boolean {
  if (tx < 0 || ty < 0 || tx + w > sizeTiles || ty + h > sizeTiles) return false;
  const centerMilli = (sizeTiles * 1000) / 2;
  const maxDistSq = buildRadiusMilli * buildRadiusMilli;
  const corners = [
    [tx * 1000, ty * 1000],
    [(tx + w) * 1000, ty * 1000],
    [tx * 1000, (ty + h) * 1000],
    [(tx + w) * 1000, (ty + h) * 1000],
  ] as const;
  for (const [cx, cy] of corners) {
    const dx = cx - centerMilli;
    const dy = cy - centerMilli;
    if (dx * dx + dy * dy > maxDistSq) return false;
  }
  return true;
}

/**
 * Builds a guaranteed-legal stronghold layout for the given preset and
 * Ascension tier. Pieces that exceed tier unlocks, per-type caps, total
 * structure limits, build radius, or occupied tiles are automatically skipped.
 */
export function buildPresetLayout(
  presetId: PresetId,
  tier: number,
  data: DataIndex,
): StructureSetup[] {
  const safeTier = Math.max(1, Math.min(5, Math.floor(tier)));
  const tierDef = data.tier(safeTier);
  const structureLimit = tierDef?.structureLimit ?? 14;
  const { sizeTiles, buildRadiusMilli } = data.data.rules.island;

  const occupied = new Set<string>();
  const counts = new Map<string, number>();
  let totalCounted = 0;
  const layout: StructureSetup[] = [];

  const tryPlace = (spec: PieceSpec, level: number): void => {
    const def = data.structure(spec.type);
    if (def === undefined) return;
    if (def.unlockTier > safeTier) return;

    const maxForType = def.maxCount[safeTier - 1] ?? 0;
    const owned = counts.get(def.id) ?? 0;
    if (owned >= maxForType) return;

    const counted = countsTowardLimit(def);
    if (counted && totalCounted >= structureLimit) return;

    const facing: Facing = spec.facing ?? 0;
    const { w, h } = footprintOf(def, facing);
    if (!insideBuildRadius(spec.tx, spec.ty, w, h, sizeTiles, buildRadiusMilli)) return;

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        if (occupied.has(`${spec.tx + dx},${spec.ty + dy}`)) return;
      }
    }

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        occupied.add(`${spec.tx + dx},${spec.ty + dy}`);
      }
    }
    counts.set(def.id, owned + 1);
    if (counted) totalCounted += 1;

    const pieceLevel = Math.max(1, Math.min(def.levels.length, level));
    layout.push({
      type: def.id,
      tile: { tx: spec.tx, ty: spec.ty },
      facing,
      level: pieceLevel,
    });
  };

  // Every stronghold begins with the central Starheart.
  tryPlace({ type: 'starheart', tx: 20, ty: 20, facing: 0 }, safeTier);

  const specs = PRESET_SPECS[presetId];
  for (const spec of specs) {
    tryPlace(spec, 1);
  }

  return layout;
}
