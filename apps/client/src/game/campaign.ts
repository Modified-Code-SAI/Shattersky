/**
 * Sky-Conquest Campaign: a 12-island archipelago spanning all four sky biomes
 * (Highmeadow, Suncrest Mesa, Frostspire, and Stormpeak), culminating in four
 * Boss Fortresses guarded by rival Boss Commanders and Paragons.
 *
 * Pure data, fortress builders, and progression helpers — 100% deterministic
 * and unit-tested without browser or renderer dependencies.
 */
import type { DataIndex } from '@shattersky/data';
import type { InvocationStockView, SquadStockView, StructureSetup } from '@shattersky/protocol';
import type { BiomeId } from '../render/biomes.ts';
import type { ParagonId } from './paragons.ts';
import { buildPresetLayout, type PresetId } from './presets.ts';

export interface CampaignMission {
  readonly id: string;
  /** 1-based archipelago island index (1..12). */
  readonly index: number;
  readonly biome: BiomeId;
  readonly name: string;
  readonly subtitle: string;
  readonly isBoss: boolean;
  readonly bossId?: string;
  readonly commander: string;
  /** Tactical theme or boss fortress modifier shown on briefing cards. */
  readonly mutator: string;
  /** Ascension tier of the defending stronghold (1..5). */
  readonly defenderTier: number;
  /** Base fortress archetype enhanced with Bastion & Forge synergy pieces. */
  readonly preset: PresetId;
  /** Defending Paragon guarding the island (null on early outposts). */
  readonly defenderParagon: ParagonId | null;
  /** Assault squads granted to the player for this mission. */
  readonly squads: readonly SquadStockView[];
  /** Invocations granted to the player for this mission. */
  readonly invocations: readonly InvocationStockView[];
  /** Mastery XP awarded on victory (scaled by stars earned). */
  readonly baseXp: number;
}

export interface CampaignProgress {
  /** Highest Sigil stars earned (0..3) keyed by mission id. */
  readonly stars: Readonly<Record<string, number>>;
}

export const EMPTY_CAMPAIGN: CampaignProgress = { stars: {} };

export function emptyCampaignProgress(): CampaignProgress {
  return EMPTY_CAMPAIGN;
}

export const CAMPAIGN_MISSIONS: readonly CampaignMission[] = [
  // --- Region 1: Highmeadow ---
  {
    id: 'hm-1',
    index: 1,
    biome: 'highmeadow',
    name: 'Windmill Watch',
    subtitle: 'Outer frontier outpost guarding the Highmeadow approach',
    isBoss: false,
    commander: 'Captain Rowan',
    mutator: 'Standard Outpost — Light watchspires and open approach',
    defenderTier: 1,
    preset: 'citadel',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 2 },
      { unitType: 'cragback', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 90,
  },
  {
    id: 'hm-2',
    index: 2,
    biome: 'highmeadow',
    name: 'Clover Bastion',
    subtitle: 'Twin stone wings anchored by reinforced wall gates',
    isBoss: false,
    commander: 'Warden Lyra',
    mutator: 'Twin Bastions — Flanking towers shield the recessed Starheart',
    defenderTier: 2,
    preset: 'bastion',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'cragback', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 110,
  },
  {
    id: 'hm-3',
    index: 3,
    biome: 'highmeadow',
    name: 'Crown of Highmeadow',
    subtitle: 'Boss Fortress of the Emerald Reach',
    isBoss: true,
    bossId: 'highmeadowBoss',
    commander: 'Warden Aurelia',
    mutator: 'Overcharged Spires — High-level core guarded by Orrin Vale',
    defenderTier: 3,
    preset: 'citadel',
    defenderParagon: 'orrinVale',
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 165,
  },

  // --- Region 2: Suncrest Mesa ---
  {
    id: 'sc-1',
    index: 4,
    biome: 'suncrest',
    name: 'Ochre Gatehouse',
    subtitle: 'Dust-swept chokepoint cut into red sandstone',
    isBoss: false,
    commander: 'Outrider Tariq',
    mutator: 'Killbox Approach — Mine-lined southern corridor',
    defenderTier: 2,
    preset: 'funnel',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 130,
  },
  {
    id: 'sc-2',
    index: 5,
    biome: 'suncrest',
    name: 'Mirage Citadel',
    subtitle: 'Forge-linked sandstone ring shimmering in heat haze',
    isBoss: false,
    commander: 'Artificer Nadira',
    mutator: 'Forge-Linked Battery — Turrets clustered for rapid fire',
    defenderTier: 3,
    preset: 'bastion',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 2 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 150,
  },
  {
    id: 'sc-3',
    index: 6,
    biome: 'suncrest',
    name: 'Sunblade Sanctum',
    subtitle: 'Boss Fortress of the Suncrest Mesa',
    isBoss: true,
    bossId: 'suncrestBoss',
    commander: 'Khalid Sunblade',
    mutator: 'Sandstorm Bastion — Reinforced walls & Vessa Kirin garrison',
    defenderTier: 4,
    preset: 'funnel',
    defenderParagon: 'vessaKirin',
    squads: [
      { unitType: 'kindling', count: 4 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 210,
  },

  // --- Region 3: Frostspire ---
  {
    id: 'fs-1',
    index: 7,
    biome: 'frostspire',
    name: 'Rimewatch Keep',
    subtitle: 'Snow-laden curtain walls perched above the cloud sea',
    isBoss: false,
    commander: 'Sentinel Freya',
    mutator: 'Glacial Ramparts — Bastion-anchored outer perimeter',
    defenderTier: 3,
    preset: 'citadel',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 3 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 170,
  },
  {
    id: 'fs-2',
    index: 8,
    biome: 'frostspire',
    name: 'Aurora Hold',
    subtitle: 'Split glacial bastions with heavy anti-air cover',
    isBoss: false,
    commander: 'Runesmith Soren',
    mutator: 'Twin Frost Wings — Crossfire arcs cover both flanks',
    defenderTier: 4,
    preset: 'bastion',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 4 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 195,
  },
  {
    id: 'fs-3',
    index: 9,
    biome: 'frostspire',
    name: 'Glacier Throne',
    subtitle: 'Boss Fortress of the Frostspire Peaks',
    isBoss: true,
    bossId: 'frostspireBoss',
    commander: 'Jarl Kael of the Glacier',
    mutator: 'Glacial Bulwark — Tier IV fortress guarded by Isolde Wren',
    defenderTier: 4,
    preset: 'citadel',
    defenderParagon: 'isoldeWren',
    squads: [
      { unitType: 'kindling', count: 5 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 250,
  },

  // --- Region 4: Stormpeak ---
  {
    id: 'sp-1',
    index: 10,
    biome: 'stormpeak',
    name: 'Cinder Gate',
    subtitle: 'Volcanic chokepoint bathed in rising ash and sparks',
    isBoss: false,
    commander: 'Ashwarden Drax',
    mutator: 'Cinder Killbox — Dense trap corridor with siege batteries',
    defenderTier: 4,
    preset: 'funnel',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 5 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 225,
  },
  {
    id: 'sp-2',
    index: 11,
    biome: 'stormpeak',
    name: 'Basalt Crucible',
    subtitle: 'Twin obsidian keeps guarding the inner caldera',
    isBoss: false,
    commander: 'Pyre-General Cassia',
    mutator: 'Volcanic Forge Link — High-tier batteries linked at full power',
    defenderTier: 5,
    preset: 'bastion',
    defenderParagon: null,
    squads: [
      { unitType: 'kindling', count: 5 },
      { unitType: 'glintshot', count: 5 },
      { unitType: 'cragback', count: 4 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 3 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 260,
  },
  {
    id: 'sp-3',
    index: 12,
    biome: 'stormpeak',
    name: 'Citadel of the Sovereign',
    subtitle: 'Final Boss Fortress atop Stormpeak Caldera',
    isBoss: true,
    bossId: 'stormpeakBoss',
    commander: 'Obsidian Sovereign Vorn',
    mutator: 'Obsidian Core — Max-tier Citadel guarded by Sol Maren',
    defenderTier: 5,
    preset: 'citadel',
    defenderParagon: 'solMaren',
    squads: [
      { unitType: 'kindling', count: 6 },
      { unitType: 'glintshot', count: 5 },
      { unitType: 'cragback', count: 4 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 3 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 350,
  },
];

export const MAX_CAMPAIGN_STARS = CAMPAIGN_MISSIONS.length * 3;

export function missionById(id: string): CampaignMission | undefined {
  return CAMPAIGN_MISSIONS.find((m) => m.id === id);
}

export function missionsInBiome(biome: BiomeId): readonly CampaignMission[] {
  return CAMPAIGN_MISSIONS.filter((m) => m.biome === biome);
}

/**
 * First mission of Highmeadow is always unlocked. Every subsequent mission
 * unlocks once the preceding island has earned at least 1 Sigil star.
 */
export function isMissionUnlocked(missionId: string, progress: CampaignProgress): boolean {
  const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === missionId);
  if (idx <= 0) return idx === 0;
  const prev = CAMPAIGN_MISSIONS[idx - 1];
  if (prev === undefined) return false;
  return (progress.stars[prev.id] ?? 0) >= 1;
}

/** Records a new star count for `missionId`, keeping the player's best score (0..3). */
export function recordMissionStars(
  progress: CampaignProgress,
  missionId: string,
  earnedStars: number,
): CampaignProgress {
  const clamped = Math.max(0, Math.min(3, Math.floor(earnedStars)));
  const current = progress.stars[missionId] ?? 0;
  if (clamped <= current) return progress;
  return {
    stars: {
      ...progress.stars,
      [missionId]: clamped,
    },
  };
}

export function totalCampaignStars(progress: CampaignProgress): number {
  let sum = 0;
  for (const m of CAMPAIGN_MISSIONS) {
    sum += Math.max(0, Math.min(3, progress.stars[m.id] ?? 0));
  }
  return sum;
}

export function bossesDefeated(progress: CampaignProgress): number {
  return CAMPAIGN_MISSIONS.filter((m) => m.isBoss && (progress.stars[m.id] ?? 0) >= 1).length;
}

/**
 * Generates the guaranteed-legal defender stronghold layout for a campaign
 * mission, upgrading boss fortress structures to match the mission's tier.
 */
export function buildCampaignLayout(mission: CampaignMission, data: DataIndex): StructureSetup[] {
  const base = buildPresetLayout(mission.preset, mission.defenderTier, data);
  const boostLevel = mission.isBoss
    ? Math.min(3, mission.defenderTier)
    : Math.min(2, mission.defenderTier);
  return base.map((piece) => {
    const def = data.structure(piece.type);
    const maxLvl = def?.levels.length ?? 1;
    const level =
      piece.type === 'starheart'
        ? Math.min(maxLvl, mission.defenderTier)
        : Math.min(maxLvl, Math.max(piece.level ?? 1, boostLevel));
    return { ...piece, level };
  });
}

export function normalizeCampaignProgress(raw: unknown): CampaignProgress {
  if (typeof raw !== 'object' || raw === null) return EMPTY_CAMPAIGN;
  const record = (raw as { stars?: unknown }).stars;
  if (typeof record !== 'object' || record === null) return EMPTY_CAMPAIGN;
  const clean: Record<string, number> = {};
  for (const m of CAMPAIGN_MISSIONS) {
    const val = (record as Record<string, unknown>)[m.id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      const clamped = Math.max(0, Math.min(3, Math.floor(val)));
      if (clamped > 0) clean[m.id] = clamped;
    }
  }
  return { stars: clean };
}
