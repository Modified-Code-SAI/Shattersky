/**
 * Sky-Conquest Campaign: a 20-island archipelago spanning all four sky biomes
 * (Highmeadow, Suncrest Mesa, Frostspire, and Stormpeak), culminating in four
 * Boss Fortresses guarded by active DefenseBot AI, rival Boss Commanders,
 * real deterministic gameplay mutators, and progressive unlocks of all 13
 * units and all 8 Invocations.
 *
 * Pure data, fortress builders, and progression helpers — 100% deterministic
 * and unit-tested without browser or renderer dependencies.
 */
import { buildStronghold, type Difficulty, type PatternId } from '@shattersky/balance';
import type { DataIndex } from '@shattersky/data';
import type {
  CampaignMutatorId,
  InvocationStockView,
  IslandTopologyId,
  SquadStockView,
  StructureSetup,
} from '@shattersky/protocol';
import { isFootprintWalkableInTopology } from '@shattersky/sim';
import type { BiomeId } from '../render/biomes.ts';
import type { ParagonId } from './paragons.ts';
import { buildPresetLayout, type PresetId } from './presets.ts';

export const MUTATOR_LABELS: Readonly<Record<CampaignMutatorId, string>> = {
  overchargedSpires: 'Overcharged Spires (+25% defense power)',
  reinforcedWalls: 'Reinforced Walls (+50% wall HP)',
  rapidAether: 'Rapid Aether (+40% Aether regen)',
  highWinds: 'High Winds (crosswind pushes flyers & shots)',
  volatileTraps: 'Volatile Traps (+50% trap blast & knockback)',
  lowGravity: 'Low Gravity (amplified knockback & leaps)',
  bossEnrage: 'Boss Enrage (+35% Boss Paragon HP & cooldown haste)',
};

export interface CampaignMission {
  readonly id: string;
  /** 1-based archipelago island index (1..20). */
  readonly index: number;
  readonly biome: BiomeId;
  readonly name: string;
  readonly subtitle: string;
  readonly isBoss: boolean;
  readonly bossId?: string;
  readonly commander: string;
  /** Human-readable tactical briefing shown on mission cards. */
  readonly mutator: string;
  /** Real deterministic gameplay mutators applied in packages/sim. */
  readonly mutatorIds: readonly CampaignMutatorId[];
  /** Ascension tier of the defending stronghold (1..5). */
  readonly defenderTier: number;
  /** Base preset archetype (used when `pattern` is omitted). */
  readonly preset: PresetId;
  /** Distinct stronghold layout pattern from @shattersky/balance for fortress variety. */
  readonly pattern?: PatternId;
  /** Active DefenseBot AI skill defending this island (`null` on first tutorial outpost). */
  readonly defenderAi: Difficulty | null;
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
  // --- Region 1: Highmeadow (Islands 1–5) ---
  {
    id: 'hm-1',
    index: 1,
    biome: 'highmeadow',
    name: 'Windmill Watch',
    subtitle: 'Outer frontier outpost guarding the Highmeadow approach',
    isBoss: false,
    commander: 'Captain Rowan',
    mutator: 'Standard Outpost — Learn comet landings & squad focus-fire',
    mutatorIds: [],
    defenderTier: 1,
    preset: 'citadel',
    defenderAi: null,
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
    subtitle: 'Reinforced stone walls shielding a recessed Starheart',
    isBoss: false,
    commander: 'Warden Lyra',
    mutator: 'Reinforced Walls — Send Tuskrams to shatter stone gates',
    mutatorIds: ['reinforcedWalls'],
    defenderTier: 2,
    preset: 'bastion',
    pattern: 'keep',
    defenderAi: 'novice',
    defenderParagon: null,
    squads: [
      { unitType: 'tuskram', count: 2 },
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
    id: 'hm-2a',
    index: 3,
    biome: 'highmeadow',
    name: 'Bramble Vaults',
    subtitle: 'Exposed outer quarries and vaults guarded by nimble outposts',
    isBoss: false,
    commander: 'Quartermaster Fenn',
    mutator: 'Rapid Aether — Deploy Magpies and Flarecasters to overwhelm defenses',
    mutatorIds: ['rapidAether'],
    defenderTier: 2,
    preset: 'funnel',
    pattern: 'outposts',
    defenderAi: 'novice',
    defenderParagon: null,
    squads: [
      { unitType: 'magpie', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'glintshot', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'battleHymn', count: 1 },
    ],
    baseXp: 125,
  },
  {
    id: 'hm-2b',
    index: 4,
    biome: 'highmeadow',
    name: 'Meadow Vault-Ring',
    subtitle: 'Walled inner square begging to be leaped over',
    isBoss: false,
    commander: 'Herald Brenna',
    mutator: 'Low Gravity — Vaulters and Lightstep leap clean over stone walls',
    mutatorIds: ['lowGravity'],
    defenderTier: 3,
    preset: 'bastion',
    pattern: 'bastions',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'vaulter', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'lightstep', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 145,
  },
  {
    id: 'hm-3',
    index: 5,
    biome: 'highmeadow',
    name: 'Crown of Highmeadow',
    subtitle: 'Boss Fortress of the Emerald Reach',
    isBoss: true,
    bossId: 'highmeadowBoss',
    commander: 'Warden Aurelia',
    mutator: 'Overcharged Spires — Guarded by Sylvaron & Orrin Vale',
    mutatorIds: ['overchargedSpires'],
    defenderTier: 2,
    preset: 'citadel',
    pattern: 'keep',
    defenderAi: 'novice',
    defenderParagon: 'orrinVale',
    squads: [
      { unitType: 'cragback', count: 2 },
      { unitType: 'tuskram', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'battleHymn', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 185,
  },

  // --- Region 2: Suncrest Mesa (Islands 6–10) ---
  {
    id: 'sc-1',
    index: 6,
    biome: 'suncrest',
    name: 'Ochre Gatehouse',
    subtitle: 'Dust-swept chokepoint cut into red sandstone',
    isBoss: false,
    commander: 'Outrider Tariq',
    mutator: 'Volatile Traps — Bait mines before sending Thunder Mantas overhead',
    mutatorIds: ['volatileTraps'],
    defenderTier: 3,
    preset: 'funnel',
    pattern: 'corner',
    defenderAi: 'novice',
    defenderParagon: null,
    squads: [
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'kindling', count: 3 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
      { invocation: 'stasis', count: 1 },
    ],
    baseXp: 145,
  },
  {
    id: 'sc-2',
    index: 7,
    biome: 'suncrest',
    name: 'Mirage Citadel',
    subtitle: 'Forge-linked sandstone ring shimmering in heat haze',
    isBoss: false,
    commander: 'Artificer Nadira',
    mutator: 'Overcharged Spires & Rapid Aether — Freeze linked batteries with Stasis',
    mutatorIds: ['overchargedSpires', 'rapidAether'],
    defenderTier: 3,
    preset: 'bastion',
    pattern: 'twin',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'stasis', count: 2 },
      { invocation: 'tremor', count: 1 },
    ],
    baseXp: 165,
  },
  {
    id: 'sc-2a',
    index: 8,
    biome: 'suncrest',
    name: 'Dune Spire',
    subtitle: 'Sprawling sandstone terraces swept by hot desert gusts',
    isBoss: false,
    commander: 'Wind-Caller Zayd',
    mutator: 'High Winds — Aim Gust to bend enemy fire and push defenders off-rim',
    mutatorIds: ['highWinds'],
    defenderTier: 3,
    preset: 'citadel',
    pattern: 'sprawl',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'vaulter', count: 2 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'mendwing', count: 1 },
    ],
    invocations: [
      { invocation: 'gust', count: 2 },
      { invocation: 'battleHymn', count: 1 },
    ],
    baseXp: 180,
  },
  {
    id: 'sc-2b',
    index: 9,
    biome: 'suncrest',
    name: 'Red Canyon Keep',
    subtitle: 'Tight mesa fortress built to crack light raiders',
    isBoss: false,
    commander: 'Marshal Samira',
    mutator: 'Reinforced Walls & Volatile Traps — Crack cores with Tremor and Veil',
    mutatorIds: ['reinforcedWalls', 'volatileTraps'],
    defenderTier: 4,
    preset: 'funnel',
    pattern: 'keep',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'tuskram', count: 2 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'flarecaster', count: 2 },
    ],
    invocations: [
      { invocation: 'tremor', count: 2 },
      { invocation: 'veil', count: 1 },
    ],
    baseXp: 195,
  },
  {
    id: 'sc-3',
    index: 10,
    biome: 'suncrest',
    name: 'Sunblade Sanctum',
    subtitle: 'Boss Fortress of the Suncrest Mesa',
    isBoss: true,
    bossId: 'suncrestBoss',
    commander: 'Khalid Sunblade',
    mutator: 'Sandstorm Bastion — High Winds, Reinforced Walls & Vessa Kirin',
    mutatorIds: ['highWinds', 'reinforcedWalls'],
    defenderTier: 3,
    preset: 'funnel',
    pattern: 'bastions',
    defenderAi: 'novice',
    defenderParagon: 'vessaKirin',
    squads: [
      { unitType: 'skywhale', count: 1 },
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'glintshot', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'stasis', count: 2 },
      { invocation: 'mendingLight', count: 1 },
      { invocation: 'starstrike', count: 1 },
    ],
    baseXp: 230,
  },

  // --- Region 3: Frostspire (Islands 11–15) ---
  {
    id: 'fs-1',
    index: 11,
    biome: 'frostspire',
    name: 'Rimewatch Keep',
    subtitle: 'Snow-laden curtain walls perched above the cloud sea',
    isBoss: false,
    commander: 'Sentinel Freya',
    mutator: 'High Winds — Glacial gales test your aerial timing',
    mutatorIds: ['highWinds'],
    defenderTier: 4,
    preset: 'citadel',
    pattern: 'outposts',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'skywhale', count: 1 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'stasis', count: 2 },
      { invocation: 'veil', count: 1 },
    ],
    baseXp: 195,
  },
  {
    id: 'fs-2',
    index: 12,
    biome: 'frostspire',
    name: 'Aurora Hold',
    subtitle: 'Split glacial bastions with heavy anti-air cover',
    isBoss: false,
    commander: 'Runesmith Soren',
    mutator: 'Low Gravity & Overcharged Spires — Unleash the Colossus',
    mutatorIds: ['lowGravity', 'overchargedSpires'],
    defenderTier: 4,
    preset: 'bastion',
    pattern: 'twin',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'flarecaster', count: 3 },
      { unitType: 'vaulter', count: 2 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'lightstep', count: 1 },
      { invocation: 'battleHymn', count: 2 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 215,
  },
  {
    id: 'fs-2a',
    index: 13,
    biome: 'frostspire',
    name: 'Icefang Corner',
    subtitle: 'Cliff-hugging keep primed for rim knockbacks',
    isBoss: false,
    commander: 'Husk-Captain Tor',
    mutator: 'Low Gravity & High Winds — Heavy armor holds the rim',
    mutatorIds: ['lowGravity', 'highWinds'],
    defenderTier: 4,
    preset: 'citadel',
    pattern: 'corner',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'gust', count: 1 },
      { invocation: 'stasis', count: 2 },
      { invocation: 'tremor', count: 1 },
    ],
    baseXp: 230,
  },
  {
    id: 'fs-2b',
    index: 14,
    biome: 'frostspire',
    name: 'Permafrost Vault',
    subtitle: 'Labyrinthine snow-choked bastion with hidden Ambush Coils',
    isBoss: false,
    commander: 'Cryo-Seer Astrid',
    mutator: 'Reinforced Walls & Rapid Aether — Drive a Siege Tortoise straight through',
    mutatorIds: ['reinforcedWalls', 'rapidAether'],
    defenderTier: 5,
    preset: 'bastion',
    pattern: 'sprawl',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'siegeTortoise', count: 1 },
      { unitType: 'cragback', count: 3 },
      { unitType: 'flarecaster', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'veil', count: 2 },
      { invocation: 'battleHymn', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 245,
  },
  {
    id: 'fs-3',
    index: 15,
    biome: 'frostspire',
    name: 'Glacier Throne',
    subtitle: 'Boss Fortress of the Frostspire Peaks',
    isBoss: true,
    bossId: 'frostspireBoss',
    commander: 'Jarl Kael of the Glacier',
    mutator: 'Glacial Bulwark — Low Gravity & Isolde Wren',
    mutatorIds: ['lowGravity'],
    defenderTier: 4,
    preset: 'citadel',
    pattern: 'keep',
    defenderAi: 'veteran',
    defenderParagon: 'isoldeWren',
    squads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'siegeTortoise', count: 1 },
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'stasis', count: 2 },
      { invocation: 'tremor', count: 1 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 275,
  },

  // --- Region 4: Stormpeak (Islands 16–20) ---
  {
    id: 'sp-1',
    index: 16,
    biome: 'stormpeak',
    name: 'Cinder Gate',
    subtitle: 'Volcanic chokepoint bathed in rising ash and sparks',
    isBoss: false,
    commander: 'Ashwarden Drax',
    mutator: 'Volatile Traps & High Winds — Dense trap corridor with siege batteries',
    mutatorIds: ['volatileTraps', 'highWinds'],
    defenderTier: 4,
    preset: 'funnel',
    pattern: 'outposts',
    defenderAi: 'veteran',
    defenderParagon: null,
    squads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'skywhale', count: 1 },
      { unitType: 'tuskram', count: 2 },
      { unitType: 'flarecaster', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'stasis', count: 2 },
    ],
    baseXp: 250,
  },
  {
    id: 'sp-2',
    index: 17,
    biome: 'stormpeak',
    name: 'Basalt Crucible',
    subtitle: 'Twin obsidian keeps guarding the inner caldera',
    isBoss: false,
    commander: 'Pyre-General Cassia',
    mutator: 'Overcharged Spires, Rapid Aether & Volatile Traps',
    mutatorIds: ['overchargedSpires', 'rapidAether', 'volatileTraps'],
    defenderTier: 5,
    preset: 'bastion',
    pattern: 'twin',
    defenderAi: 'master',
    defenderParagon: null,
    squads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'siegeTortoise', count: 1 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'phasewalker', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'tremor', count: 2 },
      { invocation: 'veil', count: 2 },
      { invocation: 'mendingLight', count: 1 },
    ],
    baseXp: 275,
  },
  {
    id: 'sp-2a',
    index: 18,
    biome: 'stormpeak',
    name: 'Magma Bastions',
    subtitle: 'Walled volcanic sub-forts interlocking around the caldera',
    isBoss: false,
    commander: 'Forge-Lord Malakor',
    mutator: 'Reinforced Walls & Overcharged Spires — Break every fort in sequence',
    mutatorIds: ['reinforcedWalls', 'overchargedSpires'],
    defenderTier: 5,
    preset: 'bastion',
    pattern: 'bastions',
    defenderAi: 'master',
    defenderParagon: null,
    squads: [
      { unitType: 'skywhale', count: 2 },
      { unitType: 'vaulter', count: 2 },
      { unitType: 'magpie', count: 2 },
      { unitType: 'flarecaster', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'gust', count: 1 },
      { invocation: 'lightstep', count: 1 },
      { invocation: 'battleHymn', count: 2 },
      { invocation: 'stasis', count: 1 },
    ],
    baseXp: 295,
  },
  {
    id: 'sp-2b',
    index: 19,
    biome: 'stormpeak',
    name: 'Caldera Rim',
    subtitle: 'High-altitude volcanic bastion overlooking the endless abyss',
    isBoss: false,
    commander: 'Storm-Marshal Vex',
    mutator: 'Low Gravity, High Winds & Volatile Traps',
    mutatorIds: ['lowGravity', 'highWinds', 'volatileTraps'],
    defenderTier: 5,
    preset: 'funnel',
    pattern: 'corner',
    defenderAi: 'master',
    defenderParagon: null,
    squads: [
      { unitType: 'colossus', count: 2 },
      { unitType: 'phasewalker', count: 3 },
      { unitType: 'glintshot', count: 4 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'veil', count: 1 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 315,
  },
  {
    id: 'sp-3',
    index: 20,
    biome: 'stormpeak',
    name: 'Citadel of the Sovereign',
    subtitle: 'Final Boss Fortress atop Stormpeak Caldera',
    isBoss: true,
    bossId: 'stormpeakBoss',
    commander: 'Obsidian Sovereign Vorn',
    mutator: 'Obsidian Core — Enraged Sovereign Citadel with Sol Maren & Volatile Traps',
    mutatorIds: ['volatileTraps', 'bossEnrage'],
    defenderTier: 4,
    preset: 'citadel',
    pattern: 'keep',
    defenderAi: 'veteran',
    defenderParagon: 'solMaren',
    squads: [
      { unitType: 'colossus', count: 2 },
      { unitType: 'siegeTortoise', count: 1 },
      { unitType: 'skywhale', count: 1 },
      { unitType: 'phasewalker', count: 3 },
      { unitType: 'flarecaster', count: 3 },
      { unitType: 'mendwing', count: 2 },
    ],
    invocations: [
      { invocation: 'starstrike', count: 3 },
      { invocation: 'stasis', count: 2 },
      { invocation: 'tremor', count: 2 },
      { invocation: 'mendingLight', count: 2 },
    ],
    baseXp: 400,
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

function isClearOfChokeCorridor(
  topology: IslandTopologyId,
  sizeTiles: number,
  tx: number,
  ty: number,
  w: number,
  h: number,
): boolean {
  const half = sizeTiles >> 1;
  if (topology === 'twinBridge') {
    const bridgeOffset = Math.max(4, Math.trunc(sizeTiles / 5));
    const westX = half - bridgeOffset;
    const eastX = half + bridgeOffset;
    for (let dy = 0; dy < h; dy += 1) {
      const y = ty + dy;
      if (y >= half - 2 && y < half + 2) return false;
      // Keep 2-tile bridge entry/exit aprons clear so walls never cork a bridge mouth.
      if (y >= half - 4 && y < half + 4) {
        for (let dx = 0; dx < w; dx += 1) {
          const x = tx + dx;
          if (Math.abs(x - westX) <= 2 || Math.abs(x - eastX) <= 2) return false;
        }
      }
    }
    return true;
  }
  if (topology === 'terracedOverlook') {
    const cliffY = half + 2;
    const rampOffset = Math.max(4, Math.trunc(sizeTiles / 7));
    const westX = half - rampOffset;
    const eastX = half + rampOffset;
    for (let dy = 0; dy < h; dy += 1) {
      const y = ty + dy;
      if (y >= cliffY - 1 && y <= cliffY + 1) return false;
      // Keep 2-tile staircase entry/exit aprons unobstructed for dramatic uphill assaults.
      if (y >= cliffY - 3 && y <= cliffY + 3) {
        for (let dx = 0; dx < w; dx += 1) {
          const x = tx + dx;
          if (Math.abs(x - westX) <= 2 || Math.abs(x - eastX) <= 2) return false;
        }
      }
    }
    return true;
  }
  if (topology === 'craterRim') {
    const pitR2 = Math.max(4, Math.trunc((sizeTiles * 10) / 44));
    const trenchIn2 = Math.max(pitR2 + 4, Math.trunc((sizeTiles * 24) / 44));
    const trenchOut2 = Math.max(trenchIn2 + 4, Math.trunc((sizeTiles * 30) / 44));
    const chokeHalf2 = Math.max(2, Math.trunc((sizeTiles * 4) / 44));
    const inSq = trenchIn2 * trenchIn2;
    const outSq = trenchOut2 * trenchOut2;
    const apronInSq = (trenchIn2 - 4) * (trenchIn2 - 4);
    const apronOutSq = (trenchOut2 + 4) * (trenchOut2 + 4);
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        const dx2 = 2 * (tx + dx) + 1 - sizeTiles;
        const dy2 = 2 * (ty + dy) + 1 - sizeTiles;
        const distSq4 = dx2 * dx2 + dy2 * dy2;
        if (distSq4 >= inSq && distSq4 < outSq) return false;
        // Keep inner & outer gate aprons of the 4 cardinal stone choke spans unobstructed.
        if (
          distSq4 >= apronInSq &&
          distSq4 < apronOutSq &&
          (Math.abs(dx2) <= chokeHalf2 + 1 || Math.abs(dy2) <= chokeHalf2 + 1)
        ) {
          return false;
        }
      }
    }
    return true;
  }
  return true;
}

function fitLayoutToTopology(
  pieces: readonly StructureSetup[],
  topology: IslandTopologyId,
  data: DataIndex,
  options: { readonly isBoss: boolean; readonly defenderTier: number },
): StructureSetup[] {
  if (topology === 'plateau') return [...pieces];
  const sizeTiles = data.data.rules.island.sizeTiles;
  const half = sizeTiles >> 1;
  const buildR = data.data.rules.island.buildRadiusMilli / 1000;
  const limitSq = buildR * buildR;
  const occupied = new Uint8Array(sizeTiles * sizeTiles);

  const inBuildCircle = (tx: number, ty: number, w: number, h: number): boolean => {
    if (tx < 0 || ty < 0 || tx + w > sizeTiles || ty + h > sizeTiles) return false;
    for (const cx of [tx, tx + w]) {
      for (const cy of [ty, ty + h]) {
        const dx = cx - half;
        const dy = cy - half;
        if (dx * dx + dy * dy > limitSq) return false;
      }
    }
    return true;
  };

  const canPlaceAt = (tx: number, ty: number, w: number, h: number): boolean => {
    if (!inBuildCircle(tx, ty, w, h)) return false;
    if (!isFootprintWalkableInTopology(topology, sizeTiles, { tx, ty }, { w, h })) return false;
    if (!isClearOfChokeCorridor(topology, sizeTiles, tx, ty, w, h)) return false;
    for (let dy = 0; dy < h; dy += 1) {
      const row = (ty + dy) * sizeTiles;
      for (let dx = 0; dx < w; dx += 1) {
        if (occupied[row + tx + dx] !== 0) return false;
      }
    }
    return true;
  };

  const markOccupied = (tx: number, ty: number, w: number, h: number): void => {
    for (let dy = 0; dy < h; dy += 1) {
      const row = (ty + dy) * sizeTiles;
      for (let dx = 0; dx < w; dx += 1) {
        occupied[row + tx + dx] = 1;
      }
    }
  };

  // Place Starheart first, then defenses/buildings, then traps, then walls so core pieces keep prime spots.
  const priorityOf = (type: string): number => {
    const cat = data.structure(type)?.category;
    if (cat === 'core') return 0;
    if (cat === 'defense') return 1;
    if (cat === 'army' || cat === 'resource') return 2;
    if (cat === 'trap') return 3;
    return 4;
  };
  const ordered = [...pieces].sort((a, b) => priorityOf(a.type) - priorityOf(b.type));

  // Natural chasms, calderas, and elevated scarps already act as powerful fortifications,
  // and Boss Sanctums additionally field a Boss Titan + DefenseBot AI. Cap surplus wall/turret
  // clutter on non-plateau islands so tactical terrain silhouettes breathe and Boss fights stay fair.
  const maxDefenses = options.isBoss
    ? options.defenderTier <= 2
      ? 4
      : options.defenderTier === 3
        ? 5
        : 6
    : 12;
  const maxWalls = options.isBoss ? 18 : 30;
  let defensesPlaced = 0;
  let wallsPlaced = 0;

  // Preserve the natural spacious island footprint instead of shoving the whole stronghold
  // into a cramped northern death-ball: only relocate pieces that actually touch an obstacle,
  // while seating the Starheart cleanly on the fortified side of the chasm/caldera/scarp.
  const placed: StructureSetup[] = [];

  for (const piece of ordered) {
    const def = data.structure(piece.type);
    if (def === undefined) continue;
    if (def.category === 'defense' && defensesPlaced >= maxDefenses) continue;
    if (def.category === 'wall' && wallsPlaced >= maxWalls) continue;
    const w = piece.facing % 2 === 1 ? def.footprint.h : def.footprint.w;
    const h = piece.facing % 2 === 1 ? def.footprint.w : def.footprint.h;
    const targetTx = piece.type === 'starheart' ? half - Math.floor(w / 2) : piece.tile.tx;
    const targetTy =
      piece.type === 'starheart' ? half + (topology === 'craterRim' ? 5 : 5) : piece.tile.ty;

    if (canPlaceAt(targetTx, targetTy, w, h)) {
      markOccupied(targetTx, targetTy, w, h);
      placed.push({ ...piece, tile: { tx: targetTx, ty: targetTy } });
      if (def.category === 'defense') defensesPlaced += 1;
      if (def.category === 'wall') wallsPlaced += 1;
      continue;
    }

    // Deterministic outward spiral search for the nearest legal walkable footprint.
    let bestTx = -1;
    let bestTy = -1;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (let ty = 4; ty <= sizeTiles - 4 - h; ty += 1) {
      for (let tx = 4; tx <= sizeTiles - 4 - w; tx += 1) {
        const dx = tx - targetTx;
        const dy = ty - targetTy;
        const dSq = dx * dx + dy * dy;
        if (dSq >= bestDistSq) continue;
        if (canPlaceAt(tx, ty, w, h)) {
          bestDistSq = dSq;
          bestTx = tx;
          bestTy = ty;
        }
      }
    }
    if (bestTx >= 0) {
      markOccupied(bestTx, bestTy, w, h);
      placed.push({ ...piece, tile: { tx: bestTx, ty: bestTy } });
      if (def.category === 'defense') defensesPlaced += 1;
      if (def.category === 'wall') wallsPlaced += 1;
    }
  }

  return placed;
}

/**
 * Generates a distinct, guaranteed-legal defender stronghold layout for each
 * campaign island, combining @shattersky/balance stronghold patterns with
 * tier-appropriate upgrades and topology-safe placement.
 */
export function buildCampaignLayout(
  mission: CampaignMission,
  data: DataIndex,
  topology: IslandTopologyId = 'plateau',
): StructureSetup[] {
  const base: readonly StructureSetup[] =
    mission.pattern !== undefined
      ? buildStronghold({
          pattern: mission.pattern,
          tier: mission.defenderTier,
          seed: 7100 + mission.index * 131,
        })
      : buildPresetLayout(mission.preset, mission.defenderTier, data);
  const boostLevel = mission.isBoss
    ? Math.min(5, mission.defenderTier)
    : Math.min(4, Math.max(1, mission.defenderTier - 1));
  const upgraded = base.map((piece) => {
    const def = data.structure(piece.type);
    const maxLvl = def?.levels.length ?? 1;
    const level =
      piece.type === 'starheart'
        ? Math.min(maxLvl, mission.defenderTier)
        : Math.min(maxLvl, Math.max(piece.level ?? 1, boostLevel));
    return { ...piece, level };
  });
  return fitLayoutToTopology(upgraded, topology, data, {
    isBoss: mission.isBoss,
    defenderTier: mission.defenderTier,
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
