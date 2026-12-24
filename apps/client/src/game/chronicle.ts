/**
 * Warden Chronicle: persistent RPG progression, closed-loop economy, 3-branch
 * Talent Tree (18 talents), War-Forge permanent troop & Invocation upgrades
 * (Ranks 1-5), Equippable Sky-Relics (3 loadout slots), Soft+Hard Pity
 * Astrolabe Vault Chests, Daily Sky-Contracts, 7-Day Tribute Streak, and 24
 * Trophy Achievements.
 *
 * Pure deterministic data & state transitions — persisted cleanly under
 * `shattersky.chronicle.v1` so Firestore's strict `wardens/{uid}` schema stays
 * 100% compatible while delivering hours of rewarding campaign & solo depth.
 */
import { EXPEDITION_RELICS, GAME_DATA, relicById, type ExpeditionRelicDef } from '@shattersky/data';
import type { RelicRarity } from '@shattersky/protocol';
import { paragonMasteryBonuses } from './mastery.ts';
import { browserStore, type KeyValueStore } from './settings.ts';
import { allMilestoneChests, storyMetaForMission, type BonusObjectiveDef } from './story.ts';

export const CHRONICLE_STORAGE_KEY = 'shattersky.chronicle.v1';
export const CHRONICLE_VERSION = 1;
export const MAX_WARDEN_LEVEL = 50;
export const MAX_EQUIPPED_RELICS = 3;
export const MAX_FORGE_RANK = 5;

export type ChestTier = 'ironwood' | 'gilded' | 'mythic';
export type TalentBranch = 'vanguard' | 'artificer' | 'navigator';
export type CampaignDifficulty = 'standard' | 'heroic' | 'mythic';
export type RelicFactionId = ExpeditionRelicDef['faction'];

export interface ChestCatalogEntry {
  readonly tier: ChestTier;
  readonly name: string;
  readonly subtitle: string;
  readonly crownCost: number;
  readonly cards: number;
  readonly crownRange: readonly [number, number];
  readonly dustRange: readonly [number, number];
  readonly baseLegendaryChance: number;
  readonly rareChance: number;
}

export const CHEST_CATALOG: Readonly<Record<ChestTier, ChestCatalogEntry>> = {
  ironwood: {
    tier: 'ironwood',
    name: 'Ironwood Sky-Crate',
    subtitle: 'Supplies, Starfire Crowns & Common/Rare Sky-Relics',
    crownCost: 180,
    cards: 3,
    crownRange: [65, 130],
    dustRange: [35, 75],
    baseLegendaryChance: 0.06,
    rareChance: 0.3,
  },
  gilded: {
    tier: 'gilded',
    name: 'Gilded Starheart Chest',
    subtitle: 'Guaranteed Rare+ Sky-Relic, Astral Dust & Paragon XP',
    crownCost: 450,
    cards: 4,
    crownRange: [150, 290],
    dustRange: [95, 185],
    baseLegendaryChance: 0.22,
    rareChance: 0.78,
  },
  mythic: {
    tier: 'mythic',
    name: 'Mythic Sovereign Reliquary',
    subtitle: 'High Legendary Relic odds, massive Dust & Key jackpots',
    crownCost: 1050,
    cards: 4,
    crownRange: [340, 620],
    dustRange: [240, 440],
    baseLegendaryChance: 0.58,
    rareChance: 1.0,
  },
};

/** Soft pity starts at 4 misses (+18%/miss); hard pity guarantees a Legendary at 7 misses. */
export const VAULT_SOFT_PITY_START = 4;
export const VAULT_SOFT_PITY_STEP = 0.18;
export const VAULT_HARD_PITY_CAP = 7;

export const RELIC_CRAFT_COST: Readonly<Record<RelicRarity, number>> = {
  common: 180,
  rare: 420,
  legendary: 900,
};

export const RELIC_DUPLICATE_DUST: Readonly<Record<RelicRarity, number>> = {
  common: 65,
  rare: 170,
  legendary: 400,
};

export interface TalentDef {
  readonly id: string;
  readonly branch: TalentBranch;
  readonly tier: 1 | 2 | 3;
  readonly name: string;
  readonly maxRank: number;
  readonly requires?: string;
  readonly summary: string;
  readonly perRankLabel: string;
}

export const WARDEN_TALENTS: readonly TalentDef[] = [
  // --- Vanguard Branch (Assault & Paragons) ---
  {
    id: 'van_comet',
    branch: 'vanguard',
    tier: 1,
    name: 'Comet Vanguard',
    maxRank: 3,
    summary: 'Hardens your raiding squads during Campaign & Solo assaults.',
    perRankLabel: '+1 bonus starter squad per rank on Campaign missions',
  },
  {
    id: 'van_paragon_haste',
    branch: 'vanguard',
    tier: 1,
    name: 'Paragon Cadence',
    maxRank: 3,
    summary: 'Sharpens your Paragon’s battle rhythm.',
    perRankLabel: '+12% Paragon Mastery XP & -6% cooldown in Relics',
  },
  {
    id: 'van_combo',
    branch: 'vanguard',
    tier: 2,
    requires: 'van_comet',
    name: 'Cataclysm Resonance',
    maxRank: 3,
    summary: 'Supercharges Elemental Ability Combos and destruction chains.',
    perRankLabel: '+15% Combo bonus Starfire & XP',
  },
  {
    id: 'van_rally',
    branch: 'vanguard',
    tier: 2,
    requires: 'van_paragon_haste',
    name: 'Banner of Fury',
    maxRank: 3,
    summary: 'Empowers your mid-raid Rally Flare & Vanguard strikes.',
    perRankLabel: '+10% squad offense readiness & +50 Crowns per Boss kill',
  },
  {
    id: 'van_titan',
    branch: 'vanguard',
    tier: 3,
    requires: 'van_combo',
    name: 'Titan-Slayer’s Oath',
    maxRank: 2,
    summary: 'Mastery over Biome Boss Titans and Heroic Fortresses.',
    perRankLabel: '+25% Boss victory Crowns & +1 extra Starstrike charge',
  },
  {
    id: 'van_apex',
    branch: 'vanguard',
    tier: 3,
    requires: 'van_rally',
    name: 'Sovereign Striker',
    maxRank: 2,
    summary: 'Elite vanguard command granting extra starting Starshards.',
    perRankLabel: '+5 starting Starshards in Campaign & Heroic raids',
  },

  // --- Artificer Branch (Stronghold, Upgrades & Forge) ---
  {
    id: 'art_forge',
    branch: 'artificer',
    tier: 1,
    name: 'Master Forgesmith',
    maxRank: 3,
    summary: 'Reduces War-Forge upgrade expenses across your army.',
    perRankLabel: '-6% War-Forge Crown upgrade cost per rank',
  },
  {
    id: 'art_masonry',
    branch: 'artificer',
    tier: 1,
    name: 'Gilded Masonry',
    maxRank: 3,
    summary: 'Increases Starfire rewards earned from clean defenses & strongholds.',
    perRankLabel: '+15% Stronghold defense & Skirmish Crown payout',
  },
  {
    id: 'art_salvage',
    branch: 'artificer',
    tier: 2,
    requires: 'art_forge',
    name: 'Astral Refiner',
    maxRank: 3,
    summary: 'Extracts pure Astral Dust from shattered enemy structures.',
    perRankLabel: '+15% Astral Dust earned from raids & duplicates',
  },
  {
    id: 'art_invocations',
    branch: 'artificer',
    tier: 2,
    requires: 'art_masonry',
    name: 'Runic Satchel',
    maxRank: 3,
    summary: 'Packs additional Invocation power into every Campaign assault.',
    perRankLabel: '+1 extra Mending Light / Invocation charge at max ranks',
  },
  {
    id: 'art_relics',
    branch: 'artificer',
    tier: 3,
    requires: 'art_salvage',
    name: 'Astrolabe Resonance',
    maxRank: 2,
    summary: 'Reduces Astral Dust cost when forging new Sky-Relics.',
    perRankLabel: '-10% Relic Forge Dust cost per rank',
  },
  {
    id: 'art_bastion',
    branch: 'artificer',
    tier: 3,
    requires: 'art_invocations',
    name: 'Heart of the Citadel',
    maxRank: 2,
    summary: 'Elevates your starting campaign tier and fortifies every sortie.',
    perRankLabel: '+1 bonus Siege/Heavy reinforcement on Boss Fortresses',
  },

  // --- Navigator Branch (Rewards, Expeditions & Fortune) ---
  {
    id: 'nav_bounty',
    branch: 'navigator',
    tier: 1,
    name: 'Starfire Cartographer',
    maxRank: 3,
    summary: 'Charts high-value treasure routes across the archipelago.',
    perRankLabel: '+10% Warden XP & Starfire Crowns from all modes',
  },
  {
    id: 'nav_contracts',
    branch: 'navigator',
    tier: 1,
    name: 'Guild Charter',
    maxRank: 3,
    summary: 'Increases payouts from Daily Sky-Contracts and Bonus Objectives.',
    perRankLabel: '+15% Daily Contract & Bonus Objective rewards',
  },
  {
    id: 'nav_vault',
    branch: 'navigator',
    tier: 2,
    requires: 'nav_bounty',
    name: 'Keymaster’s Instinct',
    maxRank: 3,
    summary: 'Sharpens Astrolabe Vault yields and treasure drops.',
    perRankLabel: '+12% Crowns & Dust inside every Astrolabe Vault Chest',
  },
  {
    id: 'nav_expedition',
    branch: 'navigator',
    tier: 2,
    requires: 'nav_contracts',
    name: 'Sky-Expedition Ace',
    maxRank: 3,
    summary: 'Magnifies loot earned from Sky-Expedition stages and Boss Titans.',
    perRankLabel: '+20% Sky-Expedition Crowns & Dust rewards',
  },
  {
    id: 'nav_fortune',
    branch: 'navigator',
    tier: 3,
    requires: 'nav_vault',
    name: 'Sovereign’s Fortune',
    maxRank: 2,
    summary: 'Increases Rare & Legendary odds in every Astrolabe Vault Chest.',
    perRankLabel: '+5% bonus Legendary Vault odds per rank',
  },
  {
    id: 'nav_legend',
    branch: 'navigator',
    tier: 3,
    requires: 'nav_expedition',
    name: 'Eternal Archon’s Grace',
    maxRank: 2,
    summary: 'Accelerates Paragon Mastery across every champion simultaneously.',
    perRankLabel: '+20% Paragon Mastery XP from all victories',
  },
];

export interface DailyContractDef {
  readonly id: string;
  readonly metric: 'raids' | 'sigils' | 'structures' | 'campaignClears' | 'combos' | 'bosses';
  readonly title: string;
  readonly detail: string;
  readonly goal: number;
  readonly crowns: number;
  readonly dust: number;
  readonly xp: number;
  readonly keyTier: ChestTier | null;
}

const CONTRACT_POOL: readonly DailyContractDef[] = [
  {
    id: 'dc_sigils_3',
    metric: 'sigils',
    title: 'Sky-Sigil Sweep',
    detail: 'Claim 3 Sigils across any raids',
    goal: 3,
    crowns: 180,
    dust: 60,
    xp: 140,
    keyTier: 'ironwood',
  },
  {
    id: 'dc_raids_2',
    metric: 'raids',
    title: 'Double Sortie',
    detail: 'Complete 2 raids in Campaign, Expedition, or Skirmish',
    goal: 2,
    crowns: 150,
    dust: 50,
    xp: 120,
    keyTier: null,
  },
  {
    id: 'dc_structures_18',
    metric: 'structures',
    title: 'Stonebreaker’s Quota',
    detail: 'Topple 18 enemy structures',
    goal: 18,
    crowns: 200,
    dust: 75,
    xp: 150,
    keyTier: 'ironwood',
  },
  {
    id: 'dc_campaign_2',
    metric: 'campaignClears',
    title: 'Archipelago Advance',
    detail: 'Win 2 Sky-Conquest campaign assaults',
    goal: 2,
    crowns: 240,
    dust: 90,
    xp: 180,
    keyTier: 'gilded',
  },
  {
    id: 'dc_boss_1',
    metric: 'bosses',
    title: 'Titan Hunter',
    detail: 'Defeat 1 Boss Fortress or Biome Boss Titan',
    goal: 1,
    crowns: 300,
    dust: 120,
    xp: 220,
    keyTier: 'gilded',
  },
  {
    id: 'dc_combos_2',
    metric: 'combos',
    title: 'Arcane Tactician',
    detail: 'Trigger 2 Destruction Chains (3×+) or Elemental Combos',
    goal: 2,
    crowns: 210,
    dust: 85,
    xp: 160,
    keyTier: 'ironwood',
  },
];

export interface AchievementDef {
  readonly id: string;
  readonly category: 'campaign' | 'combat' | 'forge' | 'collection';
  readonly title: string;
  readonly detail: string;
  readonly goal: number;
  readonly crowns: number;
  readonly dust: number;
  readonly keyTier: ChestTier | null;
}

export const WARDEN_ACHIEVEMENTS: readonly AchievementDef[] = [
  // Campaign (6)
  {
    id: 'ach_first_island',
    category: 'campaign',
    title: 'First Horizon',
    detail: 'Clear your first Sky-Conquest island',
    goal: 1,
    crowns: 150,
    dust: 50,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_act1_boss',
    category: 'campaign',
    title: 'Oath of Highmeadow',
    detail: 'Conquer the Crown of Highmeadow Boss Fortress',
    goal: 1,
    crowns: 300,
    dust: 120,
    keyTier: 'gilded',
  },
  {
    id: 'ach_act2_boss',
    category: 'campaign',
    title: 'Quencher of Kilns',
    detail: 'Conquer Sunblade Sanctum in Act II',
    goal: 2,
    crowns: 420,
    dust: 160,
    keyTier: 'gilded',
  },
  {
    id: 'ach_act3_boss',
    category: 'campaign',
    title: 'Shatterer of Prisms',
    detail: 'Conquer the Glacier Throne in Act III',
    goal: 3,
    crowns: 560,
    dust: 220,
    keyTier: 'mythic',
  },
  {
    id: 'ach_saga_complete',
    category: 'campaign',
    title: 'Liberator of Shattersky',
    detail: 'Defeat all 4 Boss Fortresses in The Shattered Crown Saga',
    goal: 4,
    crowns: 1000,
    dust: 420,
    keyTier: 'mythic',
  },
  {
    id: 'ach_stars_30',
    category: 'campaign',
    title: 'Starheart Cartographer',
    detail: 'Earn 30 total Campaign Sigil Stars',
    goal: 30,
    crowns: 500,
    dust: 200,
    keyTier: 'gilded',
  },
  // Combat (6)
  {
    id: 'ach_sigils_10',
    category: 'combat',
    title: 'Sigil Collector',
    detail: 'Earn 10 total Sigils across raids',
    goal: 10,
    crowns: 200,
    dust: 70,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_sigils_50',
    category: 'combat',
    title: 'Sky-Marshal',
    detail: 'Earn 50 total Sigils across raids',
    goal: 50,
    crowns: 550,
    dust: 210,
    keyTier: 'gilded',
  },
  {
    id: 'ach_structures_50',
    category: 'combat',
    title: 'Ruin Architect',
    detail: 'Destroy 50 enemy structures',
    goal: 50,
    crowns: 220,
    dust: 80,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_structures_250',
    category: 'combat',
    title: 'Siege Sovereign',
    detail: 'Destroy 250 enemy structures',
    goal: 250,
    crowns: 600,
    dust: 240,
    keyTier: 'gilded',
  },
  {
    id: 'ach_combo_5',
    category: 'combat',
    title: 'Unstoppable Momentum',
    detail: 'Reach a 5× Destruction Chain in a single raid',
    goal: 5,
    crowns: 320,
    dust: 120,
    keyTier: 'gilded',
  },
  {
    id: 'ach_heroic_clear',
    category: 'combat',
    title: 'Heroic Vanguard',
    detail: 'Clear 3 Campaign islands on Heroic or Mythic difficulty',
    goal: 3,
    crowns: 500,
    dust: 200,
    keyTier: 'mythic',
  },
  // Forge & Leveling (6)
  {
    id: 'ach_level_5',
    category: 'forge',
    title: 'Rising Captain',
    detail: 'Reach Warden Level 5',
    goal: 5,
    crowns: 240,
    dust: 90,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_level_15',
    category: 'forge',
    title: 'Aether-Marshal',
    detail: 'Reach Warden Level 15',
    goal: 15,
    crowns: 550,
    dust: 220,
    keyTier: 'gilded',
  },
  {
    id: 'ach_level_30',
    category: 'forge',
    title: 'Eternal Archon',
    detail: 'Reach Warden Level 30',
    goal: 30,
    crowns: 1100,
    dust: 450,
    keyTier: 'mythic',
  },
  {
    id: 'ach_forge_3',
    category: 'forge',
    title: 'Tempered Vanguard',
    detail: 'Perform 3 War-Forge upgrades on troops or Invocations',
    goal: 3,
    crowns: 220,
    dust: 85,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_forge_max',
    category: 'forge',
    title: 'Masterwork Arsenal',
    detail: 'Upgrade any troop or Invocation to Rank 5 in the War-Forge',
    goal: 5,
    crowns: 480,
    dust: 180,
    keyTier: 'gilded',
  },
  {
    id: 'ach_talents_5',
    category: 'forge',
    title: 'Astrolabe Scholar',
    detail: 'Invest 5 Talent Points in the Warden Talent Tree',
    goal: 5,
    crowns: 260,
    dust: 100,
    keyTier: 'gilded',
  },
  // Collection & Vault (6)
  {
    id: 'ach_chest_1',
    category: 'collection',
    title: 'First Vault Cracked',
    detail: 'Open your first Astrolabe Vault Chest',
    goal: 1,
    crowns: 140,
    dust: 60,
    keyTier: 'ironwood',
  },
  {
    id: 'ach_chest_10',
    category: 'collection',
    title: 'Reliquary Hunter',
    detail: 'Open 10 Astrolabe Vault Chests',
    goal: 10,
    crowns: 450,
    dust: 190,
    keyTier: 'gilded',
  },
  {
    id: 'ach_relics_5',
    category: 'collection',
    title: 'Relic Curator',
    detail: 'Own 5 distinct Sky-Relics in your Treasury',
    goal: 5,
    crowns: 320,
    dust: 140,
    keyTier: 'gilded',
  },
  {
    id: 'ach_relics_legendary',
    category: 'collection',
    title: 'Mythic Artifact',
    detail: 'Own at least 1 Legendary Sky-Relic',
    goal: 1,
    crowns: 480,
    dust: 200,
    keyTier: 'mythic',
  },
  {
    id: 'ach_objectives_10',
    category: 'collection',
    title: 'Perfectionist Commander',
    detail: 'Complete 10 Campaign Bonus Objectives',
    goal: 10,
    crowns: 400,
    dust: 160,
    keyTier: 'gilded',
  },
  {
    id: 'ach_streak_3',
    category: 'collection',
    title: 'Devoted Warden',
    detail: 'Claim 3 Daily Tribute days in a streak',
    goal: 3,
    crowns: 300,
    dust: 120,
    keyTier: 'gilded',
  },
];

export interface TributeDayReward {
  readonly day: number;
  readonly label: string;
  readonly crowns: number;
  readonly dust: number;
  readonly keyTier: ChestTier | null;
}

export const SEVEN_DAY_TRIBUTE: readonly TributeDayReward[] = [
  { day: 1, label: 'Day I · Vanguard Ration', crowns: 180, dust: 50, keyTier: 'ironwood' },
  { day: 2, label: 'Day II · Astral Powder', crowns: 220, dust: 90, keyTier: null },
  { day: 3, label: 'Day III · Gilded Key', crowns: 260, dust: 100, keyTier: 'gilded' },
  { day: 4, label: 'Day IV · Starfire Reserve', crowns: 340, dust: 120, keyTier: 'ironwood' },
  { day: 5, label: 'Day V · Foundry Tribute', crowns: 400, dust: 160, keyTier: 'gilded' },
  { day: 6, label: 'Day VI · High-Sky Vault', crowns: 480, dust: 210, keyTier: 'gilded' },
  { day: 7, label: 'Day VII · Sovereign Reliquary', crowns: 750, dust: 350, keyTier: 'mythic' },
];

export interface WardenChronicle {
  readonly v: number;
  readonly xp: number;
  readonly crowns: number;
  readonly dust: number;
  readonly keys: Readonly<Record<ChestTier, number>>;
  readonly vaultPity: number;
  readonly chestsOpened: number;
  readonly rngCounter: number;
  /** Talent ranks keyed by talent ID. */
  readonly talents: Readonly<Record<string, number>>;
  /** War-Forge permanent campaign/solo ranks (1..5) keyed by unit/invocation ID. */
  readonly forgeRanks: Readonly<Record<string, number>>;
  readonly totalForgeUpgrades: number;
  /** Owned Sky-Relics keyed by relic ID -> upgrade star level (1..3). */
  readonly ownedRelics: Readonly<Record<string, number>>;
  /** Up to 3 active equipped Sky-Relics carried into Campaign & Solo sorties. */
  readonly equippedRelics: readonly string[];
  /** Completed secondary bonus objective IDs (`missionId:kind`). */
  readonly objectivesDone: readonly string[];
  /** Claimed biome Star Milestone Chest IDs. */
  readonly claimedMilestones: readonly string[];
  /** First-clear campaign mission IDs already paid out. */
  readonly firstCleared: readonly string[];
  /** Heroic (★) & Mythic (★★) clear stars per mission ID. */
  readonly heroicStars: Readonly<Record<string, number>>;
  readonly mythicStars: Readonly<Record<string, number>>;
  /** Story cutscene IDs already viewed (still replayable from Chronicle). */
  readonly seenScenes: readonly string[];
  /** Calendar day key (`YYYY-MM-DD`) of active Daily Sky-Contracts. */
  readonly contractDay: string;
  readonly contractProgress: Readonly<Record<string, number>>;
  readonly contractClaimed: readonly string[];
  /** 7-Day Tribute streak tracking. */
  readonly lastTributeDay: string | null;
  readonly tributeStreak: number;
  /** Calendar day (`YYYY-MM-DD`) on which Daily First-Victory 2x bonus was claimed. */
  readonly firstWinDay: string | null;
  /** Calendar day (`YYYY-MM-DD`) on which today's Daily Sky-Trial bounty was claimed. */
  readonly trialClaimedDay?: string | null;
  /** Lifetime counters for achievements. */
  readonly stats: {
    readonly totalRaids: number;
    readonly totalSigils: number;
    readonly totalStructures: number;
    readonly totalBosses: number;
    readonly bestComboChain: number;
  };
  readonly claimedAchievements: readonly string[];
}

export interface VaultRewardCard {
  readonly kind: 'crowns' | 'dust' | 'relic' | 'duplicateDust' | 'bonusKey';
  readonly rarity: RelicRarity;
  readonly title: string;
  readonly subtitle: string;
  readonly amount: number;
  readonly relicId?: string;
  readonly keyTier?: ChestTier;
}

export interface VaultOpenResult {
  readonly next: WardenChronicle;
  readonly tier: ChestTier;
  readonly cards: readonly VaultRewardCard[];
  readonly hitLegendary: boolean;
  readonly triggeredPity: boolean;
}

export interface RaidOutcomeInput {
  readonly mode: 'campaign' | 'expedition' | 'skirmish' | 'provingGround' | 'ownRaid';
  readonly missionId?: string | null;
  readonly difficulty?: CampaignDifficulty;
  readonly sigils: number;
  readonly destroyed: number;
  readonly elapsedSeconds: number;
  readonly usedParagon: boolean;
  readonly maxComboChain: number;
  readonly defeatedBoss: boolean;
  readonly stageCleared?: boolean;
  readonly paragonMasteryRank?: number;
  readonly dayKey: string;
}

export interface RaidRewardReceipt {
  readonly next: WardenChronicle;
  readonly xpGained: number;
  readonly crownsGained: number;
  readonly dustGained: number;
  readonly keysGained: Readonly<Record<ChestTier, number>>;
  readonly leveledUp: boolean;
  readonly oldLevel: number;
  readonly newLevel: number;
  readonly firstClearBonus: boolean;
  readonly firstWinBonus: boolean;
  readonly newlyCompletedObjectives: readonly BonusObjectiveDef[];
  readonly comboBonusCrowns: number;
}

const WARDEN_TITLES: readonly { readonly minLevel: number; readonly title: string }[] = [
  { minLevel: 1, title: 'Sky-Initiate' },
  { minLevel: 3, title: 'Outrider Warden' },
  { minLevel: 6, title: 'Cloud-Captain' },
  { minLevel: 10, title: 'Bastion Commander' },
  { minLevel: 15, title: 'Aether-Marshal' },
  { minLevel: 21, title: 'Tempest Lord' },
  { minLevel: 28, title: 'Starheart Archon' },
  { minLevel: 36, title: 'Astral Sovereign' },
  { minLevel: 45, title: 'Eternal Sky-Emperor' },
];

/** Polynomial XP needed to advance FROM `level` to `level + 1`. */
export function xpToAdvanceFrom(level: number): number {
  const safe = Math.max(1, Math.min(MAX_WARDEN_LEVEL, Math.floor(level)));
  return 120 + Math.round(45 * Math.pow(safe - 1, 1.72));
}

/** Cumulative XP threshold to reach `level` (1..50). */
export function cumulativeXpForLevel(level: number): number {
  const target = Math.max(1, Math.min(MAX_WARDEN_LEVEL, Math.floor(level)));
  let total = 0;
  for (let l = 1; l < target; l++) total += xpToAdvanceFrom(l);
  return total;
}

export function wardenLevelSummary(xp: number): {
  readonly level: number;
  readonly title: string;
  readonly xp: number;
  readonly currentLevelXp: number;
  readonly nextLevelXp: number;
  readonly progress: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 1;
  let floor = 0;
  while (level < MAX_WARDEN_LEVEL) {
    const need = xpToAdvanceFrom(level);
    if (safeXp < floor + need) break;
    floor += need;
    level += 1;
  }
  const nextLevelXp = level >= MAX_WARDEN_LEVEL ? 0 : xpToAdvanceFrom(level);
  const currentLevelXp = nextLevelXp > 0 ? safeXp - floor : 0;
  const progress = nextLevelXp > 0 ? Math.min(1, currentLevelXp / nextLevelXp) : 1;
  let title = WARDEN_TITLES[0]!.title;
  for (const entry of WARDEN_TITLES) {
    if (level >= entry.minLevel) title = entry.title;
  }
  return { level, title, xp: safeXp, currentLevelXp, nextLevelXp, progress };
}

export function todayKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function emptyChronicle(dayKey: string = todayKey()): WardenChronicle {
  return {
    v: CHRONICLE_VERSION,
    xp: 0,
    crowns: 240,
    dust: 80,
    // Every new Warden begins with 1 starter Ironwood Sky-Crate key for immediate reward discovery.
    keys: { ironwood: 1, gilded: 0, mythic: 0 },
    vaultPity: 0,
    chestsOpened: 0,
    rngCounter: 1,
    talents: {},
    forgeRanks: {},
    totalForgeUpgrades: 0,
    ownedRelics: { meadowSigil: 1 },
    equippedRelics: ['meadowSigil'],
    objectivesDone: [],
    claimedMilestones: [],
    firstCleared: [],
    heroicStars: {},
    mythicStars: {},
    seenScenes: [],
    contractDay: dayKey,
    contractProgress: {},
    contractClaimed: [],
    lastTributeDay: null,
    tributeStreak: 0,
    firstWinDay: null,
    trialClaimedDay: null,
    stats: {
      totalRaids: 0,
      totalSigils: 0,
      totalStructures: 0,
      totalBosses: 0,
      bestComboChain: 0,
    },
    claimedAchievements: [],
  };
}

/** Deterministic daily seed hash for `YYYY-MM-DD`. */
function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function nextUnitFloat(seed: number): { readonly value: number; readonly nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  const nextSeed = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, nextSeed };
}

/** Picks 3 deterministic Daily Sky-Contracts for `dayKey`. */
export function dailyContractsForDay(dayKey: string): readonly DailyContractDef[] {
  const h = hashString(`contracts:${dayKey}`);
  const indices: number[] = [];
  const pool = CONTRACT_POOL.map((_, idx) => idx);
  let state = h;
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const r = nextUnitFloat(state);
    state = r.nextSeed;
    const pick = Math.floor(r.value * pool.length);
    const chosen = pool.splice(pick, 1)[0];
    if (chosen !== undefined) indices.push(chosen);
  }
  return indices.map((idx) => CONTRACT_POOL[idx]!);
}

export function talentRank(state: WardenChronicle, id: string): number {
  return Math.max(0, state.talents[id] ?? 0);
}

export function spentTalentPoints(state: WardenChronicle): number {
  let sum = 0;
  for (const def of WARDEN_TALENTS) {
    sum += Math.min(def.maxRank, Math.max(0, state.talents[def.id] ?? 0));
  }
  return sum;
}

/** Players start with 1 Talent Point at Level 1 and earn +1 on every level-up. */
export function availableTalentPoints(state: WardenChronicle): number {
  const { level } = wardenLevelSummary(state.xp);
  return Math.max(0, level - spentTalentPoints(state));
}

export function canInvestTalent(state: WardenChronicle, talentId: string): boolean {
  const def = WARDEN_TALENTS.find((t) => t.id === talentId);
  if (def === undefined) return false;
  if (availableTalentPoints(state) <= 0) return false;
  const current = talentRank(state, talentId);
  if (current >= def.maxRank) return false;
  if (def.requires !== undefined && talentRank(state, def.requires) < 1) return false;
  return true;
}

export function investTalent(state: WardenChronicle, talentId: string): WardenChronicle {
  if (!canInvestTalent(state, talentId)) return state;
  return {
    ...state,
    talents: {
      ...state.talents,
      [talentId]: talentRank(state, talentId) + 1,
    },
  };
}

export function resetTalents(state: WardenChronicle): WardenChronicle {
  if (spentTalentPoints(state) === 0) return state;
  return { ...state, talents: {} };
}

export function forgeRankOf(state: WardenChronicle, subjectId: string): number {
  return Math.max(1, Math.min(MAX_FORGE_RANK, state.forgeRanks[subjectId] ?? 1));
}

export function forgeUpgradeCost(
  state: WardenChronicle,
  subjectId: string,
): { readonly crowns: number; readonly dust: number; readonly nextRank: number } | null {
  const current = forgeRankOf(state, subjectId);
  if (current >= MAX_FORGE_RANK) return null;
  const nextRank = current + 1;
  const baseCrowns = [0, 120, 260, 480, 820][current] ?? 820;
  const baseDust = [0, 0, 35, 95, 190][current] ?? 190;
  const discount = 1 - talentRank(state, 'art_forge') * 0.06;
  return {
    crowns: Math.max(40, Math.round(baseCrowns * discount)),
    dust: baseDust,
    nextRank,
  };
}

export function upgradeForgeSubject(state: WardenChronicle, subjectId: string): WardenChronicle {
  const known =
    GAME_DATA.units.some((u) => u.id === subjectId) ||
    GAME_DATA.invocations.some((i) => i.id === subjectId);
  if (!known) return state;
  const cost = forgeUpgradeCost(state, subjectId);
  if (cost === null) return state;
  if (state.crowns < cost.crowns || state.dust < cost.dust) return state;
  return {
    ...state,
    crowns: state.crowns - cost.crowns,
    dust: state.dust - cost.dust,
    forgeRanks: {
      ...state.forgeRanks,
      [subjectId]: cost.nextRank,
    },
    totalForgeUpgrades: state.totalForgeUpgrades + 1,
  };
}

export function relicCraftDustCost(state: WardenChronicle, relic: ExpeditionRelicDef): number {
  const base = RELIC_CRAFT_COST[relic.rarity];
  const discount = 1 - talentRank(state, 'art_relics') * 0.1;
  return Math.max(60, Math.round(base * discount));
}

export function craftRelic(state: WardenChronicle, relicId: string): WardenChronicle {
  const relic = relicById(relicId);
  if (relic === undefined) return state;
  if ((state.ownedRelics[relicId] ?? 0) >= 1) return state;
  const cost = relicCraftDustCost(state, relic);
  if (state.dust < cost) return state;
  const equipped =
    state.equippedRelics.length < MAX_EQUIPPED_RELICS
      ? [...state.equippedRelics, relicId]
      : state.equippedRelics;
  return {
    ...state,
    dust: state.dust - cost,
    ownedRelics: { ...state.ownedRelics, [relicId]: 1 },
    equippedRelics: equipped,
  };
}

export function toggleEquipRelic(state: WardenChronicle, relicId: string): WardenChronicle {
  if ((state.ownedRelics[relicId] ?? 0) < 1) return state;
  if (state.equippedRelics.includes(relicId)) {
    return {
      ...state,
      equippedRelics: state.equippedRelics.filter((id) => id !== relicId),
    };
  }
  const next =
    state.equippedRelics.length >= MAX_EQUIPPED_RELICS
      ? [...state.equippedRelics.slice(1), relicId]
      : [...state.equippedRelics, relicId];
  return { ...state, equippedRelics: next };
}

const RARITY_ORDER: Readonly<Record<RelicRarity, number>> = {
  legendary: 3,
  rare: 2,
  common: 1,
};

/**
 * One-click Faction Synergy Preset: equips up to 3 owned Sky-Relics prioritizing
 * `faction` (highest rarity & star rank first) to awaken 2pc/3pc Faction Resonance,
 * topping up any remaining slots with the strongest owned relics from other factions.
 */
export function equipFactionLoadout(
  state: WardenChronicle,
  faction: RelicFactionId,
): WardenChronicle {
  const ownedDefs = Object.entries(state.ownedRelics)
    .filter(([, stars]) => stars > 0)
    .map(([id, stars]) => ({ def: relicById(id), stars }))
    .filter(
      (entry): entry is { readonly def: ExpeditionRelicDef; readonly stars: number } =>
        entry.def !== undefined,
    );
  const matching = ownedDefs.filter((entry) => entry.def.faction === faction);
  if (matching.length === 0) return state;

  const byPower = (
    a: { readonly def: ExpeditionRelicDef; readonly stars: number },
    b: { readonly def: ExpeditionRelicDef; readonly stars: number },
  ): number =>
    RARITY_ORDER[b.def.rarity] - RARITY_ORDER[a.def.rarity] ||
    b.stars - a.stars ||
    a.def.id.localeCompare(b.def.id);

  matching.sort(byPower);
  const others = ownedDefs.filter((entry) => entry.def.faction !== faction).sort(byPower);
  const picked = [...matching, ...others]
    .slice(0, MAX_EQUIPPED_RELICS)
    .map((entry) => entry.def.id);
  if (
    picked.length === state.equippedRelics.length &&
    picked.every((id, idx) => state.equippedRelics[idx] === id)
  ) {
    return state;
  }
  return { ...state, equippedRelics: picked };
}

/** Deterministic Soft+Hard Pity Astrolabe Vault Chest opening. */
export function openVaultChest(
  state: WardenChronicle,
  tier: ChestTier,
  payWithCrowns = false,
): VaultOpenResult | null {
  const spec = CHEST_CATALOG[tier];
  const hasKey = (state.keys[tier] ?? 0) > 0;
  if (!hasKey && (!payWithCrowns || state.crowns < spec.crownCost)) return null;

  let crowns = hasKey ? state.crowns : state.crowns - spec.crownCost;
  let dust = state.dust;
  const keys = { ...state.keys };
  if (hasKey) keys[tier] = Math.max(0, keys[tier] - 1);

  const ownedRelics = { ...state.ownedRelics };
  let equippedRelics = [...state.equippedRelics];
  let seed = hashString(`vault:${state.chestsOpened}:${state.rngCounter}:${tier}`);
  const roll = (): number => {
    const r = nextUnitFloat(seed);
    seed = r.nextSeed;
    return r.value;
  };

  const vaultBoost = 1 + talentRank(state, 'nav_vault') * 0.12;
  const dustRefiner = 1 + talentRank(state, 'art_salvage') * 0.15;
  const fortuneBonus = talentRank(state, 'nav_fortune') * 0.05;

  // Card 1: Starfire Crowns payout
  const crownAmount = Math.round(
    (spec.crownRange[0] + roll() * (spec.crownRange[1] - spec.crownRange[0])) * vaultBoost,
  );
  crowns += crownAmount;

  // Card 2: Astral Dust payout
  const dustAmount = Math.round(
    (spec.dustRange[0] + roll() * (spec.dustRange[1] - spec.dustRange[0])) *
      vaultBoost *
      dustRefiner,
  );
  dust += dustAmount;

  const cards: VaultRewardCard[] = [
    {
      kind: 'crowns',
      rarity: tier === 'mythic' ? 'rare' : 'common',
      title: `+${crownAmount} Starfire Crowns`,
      subtitle: 'Spend in the War-Forge or Astrolabe Vault',
      amount: crownAmount,
    },
    {
      kind: 'dust',
      rarity: tier === 'ironwood' ? 'common' : 'rare',
      title: `+${dustAmount} Astral Dust`,
      subtitle: 'Craft & refine Sky-Relics',
      amount: dustAmount,
    },
  ];

  // Card 3: Sky-Relic drop governed by Soft+Hard Pity
  const missesAfter = state.vaultPity + 1;
  const softBonus =
    missesAfter >= VAULT_SOFT_PITY_START
      ? (missesAfter - VAULT_SOFT_PITY_START + 1) * VAULT_SOFT_PITY_STEP
      : 0;
  const legChance = Math.min(1, spec.baseLegendaryChance + fortuneBonus + softBonus);
  const hardPity = missesAfter >= VAULT_HARD_PITY_CAP;
  const rarityRoll = roll();
  let dropRarity: RelicRarity = 'common';
  let hitLegendary = false;
  let triggeredPity = false;

  if (hardPity || rarityRoll < legChance) {
    dropRarity = 'legendary';
    hitLegendary = true;
    triggeredPity = hardPity || softBonus > 0;
  } else if (rarityRoll < Math.min(1, legChance + spec.rareChance)) {
    dropRarity = 'rare';
  }

  const rarityPool = EXPEDITION_RELICS.filter((r) => r.rarity === dropRarity);
  const unownedPool = rarityPool.filter((r) => (ownedRelics[r.id] ?? 0) === 0);
  const pickPool = unownedPool.length > 0 ? unownedPool : rarityPool;
  const chosenRelic = pickPool[Math.floor(roll() * pickPool.length)] ?? EXPEDITION_RELICS[0]!;

  if ((ownedRelics[chosenRelic.id] ?? 0) === 0) {
    ownedRelics[chosenRelic.id] = 1;
    if (equippedRelics.length < MAX_EQUIPPED_RELICS) {
      equippedRelics = [...equippedRelics, chosenRelic.id];
    }
    cards.push({
      kind: 'relic',
      rarity: chosenRelic.rarity,
      title: chosenRelic.name,
      subtitle: `NEW Sky-Relic · ${chosenRelic.tagline}`,
      amount: 1,
      relicId: chosenRelic.id,
    });
  } else {
    const dupDust = Math.round(RELIC_DUPLICATE_DUST[chosenRelic.rarity] * dustRefiner);
    dust += dupDust;
    ownedRelics[chosenRelic.id] = Math.min(3, (ownedRelics[chosenRelic.id] ?? 1) + 1);
    cards.push({
      kind: 'duplicateDust',
      rarity: chosenRelic.rarity,
      title: `${chosenRelic.name} ★${ownedRelics[chosenRelic.id]}`,
      subtitle: `Duplicate refined into +${dupDust} Astral Dust`,
      amount: dupDust,
      relicId: chosenRelic.id,
    });
  }

  // Card 4 (Gilded & Mythic chests): Bonus Key or Extra Starfire Jackpot
  if (spec.cards >= 4) {
    if (roll() < (tier === 'mythic' ? 0.45 : 0.25)) {
      const bonusTier: ChestTier = tier === 'mythic' ? 'gilded' : 'ironwood';
      keys[bonusTier] += 1;
      cards.push({
        kind: 'bonusKey',
        rarity: bonusTier === 'gilded' ? 'legendary' : 'rare',
        title: `+1 ${CHEST_CATALOG[bonusTier].name} Key`,
        subtitle: 'Vault jackpot! Crack another chest free',
        amount: 1,
        keyTier: bonusTier,
      });
    } else {
      const jackpot = Math.round((tier === 'mythic' ? 260 : 110) * vaultBoost);
      crowns += jackpot;
      cards.push({
        kind: 'crowns',
        rarity: tier === 'mythic' ? 'legendary' : 'rare',
        title: `+${jackpot} Sovereign Bonus`,
        subtitle: 'Bonus Starfire Crown cache',
        amount: jackpot,
      });
    }
  }

  const next: WardenChronicle = {
    ...state,
    crowns,
    dust,
    keys,
    vaultPity: hitLegendary ? 0 : missesAfter,
    chestsOpened: state.chestsOpened + 1,
    rngCounter: state.rngCounter + 1,
    ownedRelics,
    equippedRelics,
  };
  return { next, tier, cards, hitLegendary, triggeredPity };
}

/** Syncs Daily Sky-Contracts when the calendar date rolls over. */
export function ensureContractDay(state: WardenChronicle, dayKey: string): WardenChronicle {
  if (state.contractDay === dayKey) return state;
  return {
    ...state,
    contractDay: dayKey,
    contractProgress: {},
    contractClaimed: [],
  };
}

/** True when the player's Daily First-Victory 2x Starfire & XP bonus is still ready today. */
export function hasDailyFirstWin(state: WardenChronicle, dayKey: string = todayKey()): boolean {
  return state.firstWinDay !== dayKey;
}

/** True when today's rotating Daily Sky-Trial bounty has not yet been claimed. */
export function hasDailyTrialBounty(state: WardenChronicle, dayKey: string = todayKey()): boolean {
  return state.trialClaimedDay !== dayKey;
}

/** Claims today's Daily Sky-Trial Bounty (+420 Crowns, +160 Dust, +240 XP, +1 Gilded Key; +1 Mythic Key on 3 ★). */
export function claimDailyTrialReward(
  state: WardenChronicle,
  dayKey: string,
  sigils: number,
): { readonly next: WardenChronicle; readonly mythicBonus: boolean } | null {
  if (sigils <= 0 || state.trialClaimedDay === dayKey) return null;
  const mythicBonus = sigils >= 3;
  return {
    mythicBonus,
    next: {
      ...state,
      xp: state.xp + 240,
      crowns: state.crowns + 420,
      dust: state.dust + 160,
      keys: {
        ...state.keys,
        gilded: state.keys.gilded + 1,
        mythic: state.keys.mythic + (mythicBonus ? 1 : 0),
      },
      trialClaimedDay: dayKey,
    },
  };
}

/** Claims today's 7-Day Tribute Streak reward if not yet claimed today. */
export function canClaimTribute(state: WardenChronicle, dayKey: string): boolean {
  return state.lastTributeDay !== dayKey;
}

export function claimDailyTribute(
  state: WardenChronicle,
  dayKey: string,
): { readonly next: WardenChronicle; readonly reward: TributeDayReward } | null {
  if (!canClaimTribute(state, dayKey)) return null;
  const nextStreak = (state.tributeStreak % 7) + 1;
  const reward = SEVEN_DAY_TRIBUTE[nextStreak - 1] ?? SEVEN_DAY_TRIBUTE[0]!;
  const keys = { ...state.keys };
  if (reward.keyTier !== null) keys[reward.keyTier] += 1;
  return {
    reward,
    next: {
      ...state,
      crowns: state.crowns + reward.crowns,
      dust: state.dust + reward.dust,
      keys,
      lastTributeDay: dayKey,
      tributeStreak: nextStreak,
    },
  };
}

/** Claims a completed Daily Sky-Contract. */
export function claimDailyContract(state: WardenChronicle, contractId: string): WardenChronicle {
  const contracts = dailyContractsForDay(state.contractDay);
  const def = contracts.find((c) => c.id === contractId);
  if (def === undefined) return state;
  if (state.contractClaimed.includes(contractId)) return state;
  if ((state.contractProgress[contractId] ?? 0) < def.goal) return state;

  const bonus = 1 + talentRank(state, 'nav_contracts') * 0.15;
  const crowns = Math.round(def.crowns * bonus);
  const dust = Math.round(def.dust * bonus);
  const xp = Math.round(def.xp * (1 + talentRank(state, 'nav_bounty') * 0.1));
  const keys = { ...state.keys };
  if (def.keyTier !== null) keys[def.keyTier] += 1;

  return {
    ...state,
    xp: state.xp + xp,
    crowns: state.crowns + crowns,
    dust: state.dust + dust,
    keys,
    contractClaimed: [...state.contractClaimed, contractId],
  };
}

/** Claims a Biome Star Milestone Chest once the player holds enough biome stars. */
export function claimBiomeMilestone(
  state: WardenChronicle,
  milestoneId: string,
  biomeStarsEarned: number,
): WardenChronicle {
  const chest = allMilestoneChests().find((c) => c.id === milestoneId);
  if (chest === undefined) return state;
  if (biomeStarsEarned < chest.starsRequired) return state;
  if (state.claimedMilestones.includes(milestoneId)) return state;
  const keys = { ...state.keys };
  keys[chest.chestTier] += 1;
  return {
    ...state,
    crowns: state.crowns + chest.crowns,
    dust: state.dust + chest.dust,
    keys,
    claimedMilestones: [...state.claimedMilestones, milestoneId],
  };
}

/** Evaluates achievement progress from Chronicle + Campaign stars. */
export function achievementProgress(
  state: WardenChronicle,
  campaignStarsTotal: number,
  campaignBossesCleared: number,
  campaignIslandsCleared: number,
): readonly (AchievementDef & {
  readonly current: number;
  readonly completed: boolean;
  readonly claimed: boolean;
})[] {
  const heroicClears =
    Object.values(state.heroicStars).filter((s) => s > 0).length +
    Object.values(state.mythicStars).filter((s) => s > 0).length;
  const { level } = wardenLevelSummary(state.xp);
  const maxForge = Math.max(1, ...Object.values(state.forgeRanks));
  const ownedCount = Object.keys(state.ownedRelics).length;
  const hasLegendary = Object.keys(state.ownedRelics).some(
    (id) => relicById(id)?.rarity === 'legendary',
  );

  const values: Readonly<Record<string, number>> = {
    ach_first_island: campaignIslandsCleared,
    ach_act1_boss: campaignBossesCleared,
    ach_act2_boss: campaignBossesCleared,
    ach_act3_boss: campaignBossesCleared,
    ach_saga_complete: campaignBossesCleared,
    ach_stars_30: campaignStarsTotal,
    ach_sigils_10: state.stats.totalSigils,
    ach_sigils_50: state.stats.totalSigils,
    ach_structures_50: state.stats.totalStructures,
    ach_structures_250: state.stats.totalStructures,
    ach_combo_5: state.stats.bestComboChain,
    ach_heroic_clear: heroicClears,
    ach_level_5: level,
    ach_level_15: level,
    ach_level_30: level,
    ach_forge_3: state.totalForgeUpgrades,
    ach_forge_max: maxForge,
    ach_talents_5: spentTalentPoints(state),
    ach_chest_1: state.chestsOpened,
    ach_chest_10: state.chestsOpened,
    ach_relics_5: ownedCount,
    ach_relics_legendary: hasLegendary ? 1 : 0,
    ach_objectives_10: state.objectivesDone.length,
    ach_streak_3: state.tributeStreak,
  };

  return WARDEN_ACHIEVEMENTS.map((def) => {
    const current = Math.min(def.goal, Math.max(0, values[def.id] ?? 0));
    return {
      ...def,
      current,
      completed: current >= def.goal,
      claimed: state.claimedAchievements.includes(def.id),
    };
  });
}

export function claimAchievement(
  state: WardenChronicle,
  achievementId: string,
  campaignStarsTotal: number,
  campaignBossesCleared: number,
  campaignIslandsCleared: number,
): WardenChronicle {
  const list = achievementProgress(
    state,
    campaignStarsTotal,
    campaignBossesCleared,
    campaignIslandsCleared,
  );
  const found = list.find((a) => a.id === achievementId);
  if (found === undefined || !found.completed || found.claimed) return state;
  const keys = { ...state.keys };
  if (found.keyTier !== null) keys[found.keyTier] += 1;
  return {
    ...state,
    crowns: state.crowns + found.crowns,
    dust: state.dust + found.dust,
    keys,
    claimedAchievements: [...state.claimedAchievements, achievementId],
  };
}

export interface ClaimAllRewardsResult {
  readonly next: WardenChronicle;
  readonly claimedCount: number;
  readonly crownsGained: number;
  readonly dustGained: number;
  readonly xpGained: number;
  readonly keysGained: number;
}

/**
 * Atomically claims every ready reward in the Astrolabe Treasury: today's
 * 7-Day Tribute (if ready), all completed Daily Sky-Contracts, and all
 * completed Trophy Hall Achievements.
 */
export function claimAllVaultRewards(
  rawState: WardenChronicle,
  campaignStarsTotal: number,
  campaignBossesCleared: number,
  campaignIslandsCleared: number,
  dayKey: string,
): ClaimAllRewardsResult {
  let state = ensureContractDay(rawState, dayKey);
  let claimedCount = 0;
  const startCrowns = state.crowns;
  const startDust = state.dust;
  const startXp = state.xp;
  const startKeys = state.keys.ironwood + state.keys.gilded + state.keys.mythic;

  const tribute = claimDailyTribute(state, dayKey);
  if (tribute !== null) {
    state = tribute.next;
    claimedCount += 1;
  }

  for (const contract of dailyContractsForDay(dayKey)) {
    const afterContract = claimDailyContract(state, contract.id);
    if (afterContract !== state) {
      state = afterContract;
      claimedCount += 1;
    }
  }

  for (const ach of achievementProgress(
    state,
    campaignStarsTotal,
    campaignBossesCleared,
    campaignIslandsCleared,
  )) {
    if (ach.completed && !ach.claimed) {
      const afterAch = claimAchievement(
        state,
        ach.id,
        campaignStarsTotal,
        campaignBossesCleared,
        campaignIslandsCleared,
      );
      if (afterAch !== state) {
        state = afterAch;
        claimedCount += 1;
      }
    }
  }

  const endKeys = state.keys.ironwood + state.keys.gilded + state.keys.mythic;
  return {
    next: state,
    claimedCount,
    crownsGained: state.crowns - startCrowns,
    dustGained: state.dust - startDust,
    xpGained: state.xp - startXp,
    keysGained: endKeys - startKeys,
  };
}

/** Counts total unclaimed rewards waiting for the player (drives glowing notification badges). */
export function unclaimedRewardCount(
  state: WardenChronicle,
  dayKey: string,
  campaignStarsTotal: number,
  campaignBossesCleared: number,
  campaignIslandsCleared: number,
): number {
  let total = state.keys.ironwood + state.keys.gilded + state.keys.mythic;
  if (canClaimTribute(state, dayKey)) total += 1;
  total += availableTalentPoints(state);
  const synced = ensureContractDay(state, dayKey);
  for (const contract of dailyContractsForDay(dayKey)) {
    if (
      !synced.contractClaimed.includes(contract.id) &&
      (synced.contractProgress[contract.id] ?? 0) >= contract.goal
    ) {
      total += 1;
    }
  }
  for (const ach of achievementProgress(
    synced,
    campaignStarsTotal,
    campaignBossesCleared,
    campaignIslandsCleared,
  )) {
    if (ach.completed && !ach.claimed) total += 1;
  }
  return total;
}

/** Applies full dopamine reward payouts after any completed raid or stage. */
export function recordRaidOutcome(
  rawState: WardenChronicle,
  outcome: RaidOutcomeInput,
): RaidRewardReceipt {
  const state = ensureContractDay(rawState, outcome.dayKey);
  const oldLevel = wardenLevelSummary(state.xp).level;
  const resonances = factionResonances(state.equippedRelics);
  const masteryBonuses = paragonMasteryBonuses(outcome.paragonMasteryRank ?? 1);
  const resonanceLoot = resonances.reduce((s, r) => s + r.lootMultiplierDelta, 0);
  const resonanceXp = resonances.reduce((s, r) => s + r.xpMultiplierDelta, 0);
  const bountyMult =
    1 + talentRank(state, 'nav_bounty') * 0.1 + resonanceLoot + masteryBonuses.lootMultiplierDelta;
  const xpMult =
    1 + talentRank(state, 'nav_bounty') * 0.1 + resonanceXp + masteryBonuses.xpMultiplierDelta;
  const dustMult =
    1 +
    talentRank(state, 'art_salvage') * 0.15 +
    resonanceLoot +
    masteryBonuses.lootMultiplierDelta;
  const contractMult = 1 + talentRank(state, 'nav_contracts') * 0.15;
  const expeditionMult =
    outcome.mode === 'expedition' ? 1 + talentRank(state, 'nav_expedition') * 0.2 : 1;
  const diffMult =
    outcome.difficulty === 'mythic' ? 1.85 : outcome.difficulty === 'heroic' ? 1.4 : 1;

  let xpGained = Math.round(
    (40 + outcome.sigils * 42 + outcome.destroyed * 4 + (outcome.defeatedBoss ? 90 : 0)) *
      xpMult *
      diffMult,
  );
  let crownsGained = Math.round(
    (35 + outcome.sigils * 45 + outcome.destroyed * 5 + (outcome.defeatedBoss ? 120 : 0)) *
      bountyMult *
      expeditionMult *
      diffMult,
  );
  let dustGained = Math.round(
    (10 + outcome.sigils * 14 + Math.floor(outcome.destroyed * 1.5)) *
      dustMult *
      expeditionMult *
      diffMult,
  );

  // Combo chain dopamine bonus
  const comboTier = Math.max(0, outcome.maxComboChain - 1);
  const comboTalent = 1 + talentRank(state, 'van_combo') * 0.15;
  const comboBonusCrowns = Math.round(comboTier * 18 * comboTalent);
  crownsGained += comboBonusCrowns;
  xpGained += Math.round(comboTier * 12 * comboTalent);

  if (outcome.defeatedBoss) {
    crownsGained += talentRank(state, 'van_rally') * 50;
    crownsGained = Math.round(crownsGained * (1 + talentRank(state, 'van_titan') * 0.25));
  }

  // Daily First-Victory 2x Starfire & Warden XP Bonus!
  const firstWinBonus = outcome.sigils > 0 && state.firstWinDay !== outcome.dayKey;
  if (firstWinBonus) {
    xpGained *= 2;
    crownsGained *= 2;
  }

  const keysGained: Record<ChestTier, number> = { ironwood: 0, gilded: 0, mythic: 0 };
  let firstClearBonus = false;
  let firstCleared = state.firstCleared;
  const newlyCompletedObjectives: BonusObjectiveDef[] = [];
  let objectivesDone = state.objectivesDone;
  const heroicStars = { ...state.heroicStars };
  const mythicStars = { ...state.mythicStars };

  if (outcome.mode === 'campaign' && outcome.missionId) {
    const meta = storyMetaForMission(outcome.missionId);
    if (outcome.sigils > 0) {
      if (!state.firstCleared.includes(outcome.missionId)) {
        firstClearBonus = true;
        firstCleared = [...state.firstCleared, outcome.missionId];
        crownsGained += meta.firstClearCrowns;
        dustGained += meta.firstClearDust;
        if (meta.firstClearChest !== null) keysGained[meta.firstClearChest] += 1;
      }
      if (outcome.difficulty === 'heroic') {
        heroicStars[outcome.missionId] = Math.max(
          heroicStars[outcome.missionId] ?? 0,
          Math.min(3, outcome.sigils),
        );
        if ((state.heroicStars[outcome.missionId] ?? 0) === 0) keysGained.gilded += 1;
      } else if (outcome.difficulty === 'mythic') {
        mythicStars[outcome.missionId] = Math.max(
          mythicStars[outcome.missionId] ?? 0,
          Math.min(3, outcome.sigils),
        );
        if ((state.mythicStars[outcome.missionId] ?? 0) === 0) keysGained.mythic += 1;
      }

      // Evaluate 3 tactical bonus objectives
      for (const obj of meta.objectives) {
        if (objectivesDone.includes(obj.id)) continue;
        const met =
          (obj.kind === 'fastClear' && outcome.elapsedSeconds <= obj.threshold) ||
          (obj.kind === 'useParagon' && outcome.usedParagon) ||
          (obj.kind === 'threeSigils' && outcome.sigils >= obj.threshold);
        if (met) {
          newlyCompletedObjectives.push(obj);
          objectivesDone = [...objectivesDone, obj.id];
          crownsGained += Math.round(obj.crownReward * contractMult);
          dustGained += Math.round(obj.dustReward * contractMult);
        }
      }
    }
  } else if (outcome.mode === 'expedition' && outcome.stageCleared) {
    keysGained[outcome.defeatedBoss ? 'gilded' : 'ironwood'] += 1;
  }

  // Check Warden Level-Up bonuses (+1 Gilded Key + 120 Crowns per level gained!)
  const nextXp = state.xp + xpGained;
  const newLevel = wardenLevelSummary(nextXp).level;
  const levelsGained = Math.max(0, newLevel - oldLevel);
  if (levelsGained > 0) {
    crownsGained += levelsGained * 120;
    keysGained.gilded += levelsGained;
  }

  // Advance Daily Sky-Contracts
  const contractProgress = { ...state.contractProgress };
  for (const contract of dailyContractsForDay(outcome.dayKey)) {
    const delta =
      contract.metric === 'raids'
        ? 1
        : contract.metric === 'sigils'
          ? outcome.sigils
          : contract.metric === 'structures'
            ? outcome.destroyed
            : contract.metric === 'campaignClears'
              ? outcome.mode === 'campaign' && outcome.sigils > 0
                ? 1
                : 0
              : contract.metric === 'bosses'
                ? outcome.defeatedBoss
                  ? 1
                  : 0
                : outcome.maxComboChain >= 3
                  ? 1
                  : 0;
    if (delta > 0) {
      contractProgress[contract.id] = Math.min(
        contract.goal,
        (contractProgress[contract.id] ?? 0) + delta,
      );
    }
  }

  const next: WardenChronicle = {
    ...state,
    xp: nextXp,
    crowns: state.crowns + crownsGained,
    dust: state.dust + dustGained,
    keys: {
      ironwood: state.keys.ironwood + keysGained.ironwood,
      gilded: state.keys.gilded + keysGained.gilded,
      mythic: state.keys.mythic + keysGained.mythic,
    },
    firstCleared,
    objectivesDone,
    heroicStars,
    mythicStars,
    contractProgress,
    firstWinDay: firstWinBonus ? outcome.dayKey : state.firstWinDay,
    stats: {
      totalRaids: state.stats.totalRaids + 1,
      totalSigils: state.stats.totalSigils + Math.max(0, outcome.sigils),
      totalStructures: state.stats.totalStructures + Math.max(0, outcome.destroyed),
      totalBosses: state.stats.totalBosses + (outcome.defeatedBoss ? 1 : 0),
      bestComboChain: Math.max(state.stats.bestComboChain, outcome.maxComboChain),
    },
  };

  return {
    next,
    xpGained,
    crownsGained,
    dustGained,
    keysGained,
    leveledUp: levelsGained > 0,
    oldLevel,
    newLevel,
    firstClearBonus,
    firstWinBonus,
    newlyCompletedObjectives,
    comboBonusCrowns,
  };
}

export interface MatchOutcomeInput {
  readonly outcome: 'won' | 'drawn' | 'lost';
  readonly renown: number;
  readonly sigils: number;
  readonly destroyed: number;
  readonly teams: boolean;
  readonly online: boolean;
  readonly dayKey: string;
  readonly paragonMasteryRank?: number;
}

export interface MatchRewardReceipt {
  readonly next: WardenChronicle;
  readonly xpGained: number;
  readonly crownsGained: number;
  readonly dustGained: number;
  readonly keysGained: Readonly<Record<ChestTier, number>>;
  readonly leveledUp: boolean;
  readonly oldLevel: number;
  readonly newLevel: number;
  readonly firstWinBonus: boolean;
}

/** Applies Warden Chronicle progression payouts when a Skirmish, FFA, 2v2, or Online match ends. */
export function recordMatchOutcome(
  rawState: WardenChronicle,
  outcome: MatchOutcomeInput,
): MatchRewardReceipt {
  const state = ensureContractDay(rawState, outcome.dayKey);
  const oldLevel = wardenLevelSummary(state.xp).level;
  const resonances = factionResonances(state.equippedRelics);
  const masteryBonuses = paragonMasteryBonuses(outcome.paragonMasteryRank ?? 1);
  const resonanceLoot = resonances.reduce((s, r) => s + r.lootMultiplierDelta, 0);
  const resonanceXp = resonances.reduce((s, r) => s + r.xpMultiplierDelta, 0);
  const bountyMult =
    1 + talentRank(state, 'nav_bounty') * 0.1 + resonanceLoot + masteryBonuses.lootMultiplierDelta;
  const xpMult =
    1 + talentRank(state, 'nav_bounty') * 0.1 + resonanceXp + masteryBonuses.xpMultiplierDelta;
  const dustMult =
    1 +
    talentRank(state, 'art_salvage') * 0.15 +
    resonanceLoot +
    masteryBonuses.lootMultiplierDelta;
  const modeBonus = outcome.online ? 1.2 : outcome.teams ? 1.1 : 1;

  const baseXp = outcome.outcome === 'won' ? 320 : outcome.outcome === 'drawn' ? 210 : 130;
  const baseCrowns = outcome.outcome === 'won' ? 360 : outcome.outcome === 'drawn' ? 220 : 120;
  const baseDust = outcome.outcome === 'won' ? 120 : outcome.outcome === 'drawn' ? 75 : 40;

  let xpGained = Math.round(
    (baseXp + Math.max(0, outcome.renown) * 14 + Math.max(0, outcome.sigils) * 20) *
      xpMult *
      modeBonus,
  );
  let crownsGained = Math.round(
    (baseCrowns + Math.max(0, outcome.renown) * 16 + Math.max(0, outcome.destroyed) * 3) *
      bountyMult *
      modeBonus,
  );
  const dustGained = Math.round(
    (baseDust + Math.max(0, outcome.sigils) * 8) * dustMult * modeBonus,
  );

  // Daily First-Victory 2x Starfire & Warden XP Bonus applies to winning Skirmish/FFA/2v2/Online matches too!
  const firstWinBonus = outcome.outcome === 'won' && state.firstWinDay !== outcome.dayKey;
  if (firstWinBonus) {
    xpGained *= 2;
    crownsGained *= 2;
  }

  const keysGained: Record<ChestTier, number> = { ironwood: 0, gilded: 0, mythic: 0 };
  if (outcome.outcome === 'won') keysGained.gilded += 1;
  else if (outcome.outcome === 'drawn') keysGained.ironwood += 1;

  const nextXp = state.xp + xpGained;
  const newLevel = wardenLevelSummary(nextXp).level;
  const levelsGained = Math.max(0, newLevel - oldLevel);
  if (levelsGained > 0) {
    crownsGained += levelsGained * 120;
    keysGained.gilded += levelsGained;
  }

  const next: WardenChronicle = {
    ...state,
    xp: nextXp,
    crowns: state.crowns + crownsGained,
    dust: state.dust + dustGained,
    keys: {
      ironwood: state.keys.ironwood + keysGained.ironwood,
      gilded: state.keys.gilded + keysGained.gilded,
      mythic: state.keys.mythic + keysGained.mythic,
    },
    firstWinDay: firstWinBonus ? outcome.dayKey : state.firstWinDay,
  };

  return {
    next,
    xpGained,
    crownsGained,
    dustGained,
    keysGained,
    leveledUp: levelsGained > 0,
    oldLevel,
    newLevel,
    firstWinBonus,
  };
}

export function markSceneSeen(state: WardenChronicle, sceneId: string): WardenChronicle {
  if (state.seenScenes.includes(sceneId)) return state;
  return { ...state, seenScenes: [...state.seenScenes, sceneId] };
}

export interface FactionResonanceBonus {
  readonly faction: ExpeditionRelicDef['faction'];
  readonly count: number;
  readonly tier: 2 | 3;
  readonly name: string;
  readonly summary: string;
  readonly bonusSquads: number;
  readonly bonusStarshards: number;
  readonly extraStarstrike: number;
  readonly extraMending: number;
  readonly lootMultiplierDelta: number;
  readonly xpMultiplierDelta: number;
}

/** Computes active 2-piece & 3-piece Sky-Faction Relic Resonance set bonuses. */
export function factionResonances(relicIds: readonly string[]): readonly FactionResonanceBonus[] {
  const counts: Record<ExpeditionRelicDef['faction'], number> = {
    hearthguard: 0,
    foundry: 0,
    observatory: 0,
    corsairs: 0,
  };
  const seen = new Set<string>();
  for (const id of relicIds) {
    if (seen.has(id)) continue;
    const def = relicById(id);
    if (def === undefined) continue;
    seen.add(id);
    counts[def.faction] += 1;
  }

  const out: FactionResonanceBonus[] = [];
  if (counts.hearthguard >= 2) {
    const t3 = counts.hearthguard >= 3;
    out.push({
      faction: 'hearthguard',
      count: counts.hearthguard,
      tier: t3 ? 3 : 2,
      name: t3 ? 'Sovereign Hearthguard (3pc)' : 'Hearthguard Bulwark (2pc)',
      summary: t3
        ? '+1 Bonus Squad & +1 Mending Light on raids'
        : '+1 Bonus Frontline Squad on raids',
      bonusSquads: 1,
      bonusStarshards: 0,
      extraStarstrike: 0,
      extraMending: t3 ? 1 : 0,
      lootMultiplierDelta: 0,
      xpMultiplierDelta: 0,
    });
  }
  if (counts.foundry >= 2) {
    const t3 = counts.foundry >= 3;
    out.push({
      faction: 'foundry',
      count: counts.foundry,
      tier: t3 ? 3 : 2,
      name: t3 ? 'Suncrest Forgefire (3pc)' : 'Foundry Overdrive (2pc)',
      summary: t3
        ? '+10 Starting Starshards & +1 Starstrike charge'
        : '+5 Starting Starshards for Paragon Ultimates',
      bonusSquads: 0,
      bonusStarshards: t3 ? 10 : 5,
      extraStarstrike: t3 ? 1 : 0,
      extraMending: 0,
      lootMultiplierDelta: 0,
      xpMultiplierDelta: 0,
    });
  }
  if (counts.observatory >= 2) {
    const t3 = counts.observatory >= 3;
    out.push({
      faction: 'observatory',
      count: counts.observatory,
      tier: t3 ? 3 : 2,
      name: t3 ? 'Celestial Conjunction (3pc)' : 'Observatory Astral Focus (2pc)',
      summary: t3
        ? '+1 Starstrike, +1 Mending Light & +15% Warden XP'
        : '+1 Extra Starstrike Invocation charge',
      bonusSquads: 0,
      bonusStarshards: 0,
      extraStarstrike: 1,
      extraMending: t3 ? 1 : 0,
      lootMultiplierDelta: 0,
      xpMultiplierDelta: t3 ? 0.15 : 0,
    });
  }
  if (counts.corsairs >= 2) {
    const t3 = counts.corsairs >= 3;
    out.push({
      faction: 'corsairs',
      count: counts.corsairs,
      tier: t3 ? 3 : 2,
      name: t3 ? 'Tempest Armada (3pc)' : 'Corsair Gale Fury (2pc)',
      summary: t3
        ? '+30% Crowns & Dust loot + +1 Bonus Squad'
        : '+15% Starfire Crowns & Astral Dust loot',
      bonusSquads: t3 ? 1 : 0,
      bonusStarshards: 0,
      extraStarstrike: 0,
      extraMending: 0,
      lootMultiplierDelta: t3 ? 0.3 : 0.15,
      xpMultiplierDelta: 0,
    });
  }
  return out;
}

/** Compiles permanent War-Forge, Talent, Equipped Relic, and Faction Resonance bonuses for Campaign & Solo raids. */
export function campaignProgressionBonuses(state: WardenChronicle): {
  readonly relicIds: readonly string[];
  readonly resonances: readonly FactionResonanceBonus[];
  readonly bonusSquads: number;
  readonly bonusStarshards: number;
  readonly extraStarstrike: number;
  readonly extraMending: number;
  readonly paragonXpMultiplier: number;
  readonly researchLevels: Readonly<Record<string, number>>;
} {
  const relicIds = state.equippedRelics.filter((id) => relicById(id) !== undefined);
  const resonances = factionResonances(relicIds);
  const resSquads = resonances.reduce((s, r) => s + r.bonusSquads, 0);
  const resShards = resonances.reduce((s, r) => s + r.bonusStarshards, 0);
  const resStrike = resonances.reduce((s, r) => s + r.extraStarstrike, 0);
  const resMend = resonances.reduce((s, r) => s + r.extraMending, 0);
  return {
    relicIds,
    resonances,
    bonusSquads: talentRank(state, 'van_comet') + resSquads,
    bonusStarshards: talentRank(state, 'van_apex') * 5 + resShards,
    extraStarstrike: talentRank(state, 'van_titan') + resStrike,
    extraMending: (talentRank(state, 'art_invocations') >= 2 ? 1 : 0) + resMend,
    paragonXpMultiplier:
      1 + talentRank(state, 'van_paragon_haste') * 0.12 + talentRank(state, 'nav_legend') * 0.2,
    researchLevels: state.forgeRanks,
  };
}

/**
 * Computes the Warden's holistic Campaign Fleet Power Score across Warden Level,
 * spent Talents, War-Forge ranks, equipped Sky-Relics, Faction Resonances, and
 * active Paragon Mastery Rank.
 */
export function wardenPowerScore(state: WardenChronicle, paragonRank = 1): number {
  const { level } = wardenLevelSummary(state.xp);
  let score = 1000 + Math.max(0, level - 1) * 35 + spentTalentPoints(state) * 65;
  score += Math.max(0, paragonRank - 1) * 55;
  let forgeLevels = 0;
  for (const rank of Object.values(state.forgeRanks)) {
    forgeLevels += Math.max(0, rank - 1);
  }
  score += forgeLevels * 80;
  for (const id of state.equippedRelics) {
    const def = relicById(id);
    if (def === undefined) continue;
    const base = def.rarity === 'legendary' ? 260 : def.rarity === 'rare' ? 160 : 90;
    const stars = Math.max(1, state.ownedRelics[id] ?? 1);
    score += base + (stars - 1) * 40;
  }
  for (const res of factionResonances(state.equippedRelics)) {
    score += res.tier >= 3 ? 360 : 180;
  }
  return score;
}

/** Recommended Fleet Power for a Sky-Conquest island at `difficulty` (`standard` / `heroic` / `mythic`). */
export function recommendedMissionPower(
  missionIndex: number,
  isBoss: boolean,
  difficulty: CampaignDifficulty = 'standard',
): number {
  const base = 980 + Math.max(0, missionIndex - 1) * 115 + (isBoss ? 220 : 0);
  const mult = difficulty === 'mythic' ? 1.55 : difficulty === 'heroic' ? 1.28 : 1.0;
  return Math.round((base * mult) / 10) * 10;
}

function clampNonNegInt(val: unknown, max = 999_999_999): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(max, Math.floor(val)));
}

export function sanitiseChronicle(raw: unknown, dayKey: string = todayKey()): WardenChronicle {
  const base = emptyChronicle(dayKey);
  if (typeof raw !== 'object' || raw === null) return base;
  const r = raw as Record<string, unknown>;
  const rawKeys = (typeof r.keys === 'object' && r.keys !== null ? r.keys : {}) as Record<
    string,
    unknown
  >;
  const talents: Record<string, number> = {};
  if (typeof r.talents === 'object' && r.talents !== null) {
    for (const def of WARDEN_TALENTS) {
      const rank = clampNonNegInt((r.talents as Record<string, unknown>)[def.id], def.maxRank);
      if (rank > 0) talents[def.id] = rank;
    }
  }
  const forgeRanks: Record<string, number> = {};
  if (typeof r.forgeRanks === 'object' && r.forgeRanks !== null) {
    for (const [k, v] of Object.entries(r.forgeRanks as Record<string, unknown>)) {
      const rank = clampNonNegInt(v, MAX_FORGE_RANK);
      if (rank > 1) forgeRanks[k] = rank;
    }
  }
  const ownedRelics: Record<string, number> = {};
  if (typeof r.ownedRelics === 'object' && r.ownedRelics !== null) {
    for (const [k, v] of Object.entries(r.ownedRelics as Record<string, unknown>)) {
      if (relicById(k) === undefined) continue;
      const star = clampNonNegInt(v, 3);
      if (star > 0) ownedRelics[k] = star;
    }
  }
  if (Object.keys(ownedRelics).length === 0) ownedRelics.meadowSigil = 1;

  const equippedRelics = Array.isArray(r.equippedRelics)
    ? r.equippedRelics
        .filter((id): id is string => typeof id === 'string' && (ownedRelics[id] ?? 0) > 0)
        .slice(0, MAX_EQUIPPED_RELICS)
    : Object.keys(ownedRelics).slice(0, 1);

  const strList = (val: unknown, limit = 200): string[] =>
    Array.isArray(val)
      ? [...new Set(val.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(
          0,
          limit,
        )
      : [];

  const starMap = (val: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (typeof val === 'object' && val !== null) {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        const s = clampNonNegInt(v, 3);
        if (s > 0) out[k] = s;
      }
    }
    return out;
  };

  const contractDay =
    typeof r.contractDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.contractDay)
      ? r.contractDay
      : dayKey;
  const contractProgress: Record<string, number> = {};
  if (typeof r.contractProgress === 'object' && r.contractProgress !== null) {
    for (const [k, v] of Object.entries(r.contractProgress as Record<string, unknown>)) {
      const n = clampNonNegInt(v, 10_000);
      if (n > 0) contractProgress[k] = n;
    }
  }

  const rawStats = (typeof r.stats === 'object' && r.stats !== null ? r.stats : {}) as Record<
    string,
    unknown
  >;

  return ensureContractDay(
    {
      v: CHRONICLE_VERSION,
      xp: clampNonNegInt(r.xp),
      crowns: clampNonNegInt(r.crowns),
      dust: clampNonNegInt(r.dust),
      keys: {
        ironwood: clampNonNegInt(rawKeys.ironwood, 999),
        gilded: clampNonNegInt(rawKeys.gilded, 999),
        mythic: clampNonNegInt(rawKeys.mythic, 999),
      },
      vaultPity: clampNonNegInt(r.vaultPity, VAULT_HARD_PITY_CAP),
      chestsOpened: clampNonNegInt(r.chestsOpened),
      rngCounter: Math.max(1, clampNonNegInt(r.rngCounter)),
      talents,
      forgeRanks,
      totalForgeUpgrades: clampNonNegInt(r.totalForgeUpgrades),
      ownedRelics,
      equippedRelics,
      objectivesDone: strList(r.objectivesDone, 120),
      claimedMilestones: strList(r.claimedMilestones, 32),
      firstCleared: strList(r.firstCleared, 32),
      heroicStars: starMap(r.heroicStars),
      mythicStars: starMap(r.mythicStars),
      seenScenes: strList(r.seenScenes, 40),
      contractDay,
      contractProgress,
      contractClaimed: strList(r.contractClaimed, 12),
      lastTributeDay:
        typeof r.lastTributeDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.lastTributeDay)
          ? r.lastTributeDay
          : null,
      tributeStreak: clampNonNegInt(r.tributeStreak, 7),
      firstWinDay:
        typeof r.firstWinDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.firstWinDay)
          ? r.firstWinDay
          : null,
      trialClaimedDay:
        typeof r.trialClaimedDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.trialClaimedDay)
          ? r.trialClaimedDay
          : null,
      stats: {
        totalRaids: clampNonNegInt(rawStats.totalRaids),
        totalSigils: clampNonNegInt(rawStats.totalSigils),
        totalStructures: clampNonNegInt(rawStats.totalStructures),
        totalBosses: clampNonNegInt(rawStats.totalBosses),
        bestComboChain: clampNonNegInt(rawStats.bestComboChain, 99),
      },
      claimedAchievements: strList(r.claimedAchievements, 48),
    },
    dayKey,
  );
}

export function loadChronicle(
  store: KeyValueStore | null = browserStore(),
  dayKey: string = todayKey(),
): WardenChronicle {
  if (store === null) return emptyChronicle(dayKey);
  try {
    const raw = store.getItem(CHRONICLE_STORAGE_KEY);
    if (raw === null) return emptyChronicle(dayKey);
    return sanitiseChronicle(JSON.parse(raw) as unknown, dayKey);
  } catch {
    return emptyChronicle(dayKey);
  }
}

export function saveChronicle(store: KeyValueStore | null, chronicle: WardenChronicle): void {
  if (store === null) return;
  try {
    store.setItem(CHRONICLE_STORAGE_KEY, JSON.stringify(chronicle));
  } catch {
    // Private browsing or full storage refuses writes; carry on cleanly.
  }
}
