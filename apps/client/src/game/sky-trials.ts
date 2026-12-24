/**
 * Daily Rotating Sky-Trial Challenge: deterministic date-seeded high-stakes
 * fortress gauntlets rotating across all 4 Biomes, Boss Titans, and curated
 * mutator combinations, awarding a generous Daily Bounty (Gilded Vault Key +
 * Starfire Crowns + Astral Dust + Warden XP; Mythic Key on a 3-Sigil sweep!).
 *
 * Pure deterministic data & helpers — zero DOM/renderer dependencies.
 */
import type { CampaignMutatorId } from '@shattersky/protocol';
import type { BiomeId } from '../render/biomes.ts';
import { CAMPAIGN_MISSIONS, type CampaignMission } from './campaign.ts';

export interface DailySkyTrialDef {
  readonly id: string;
  readonly dayKey: string;
  readonly seed: number;
  readonly name: string;
  readonly subtitle: string;
  readonly biome: BiomeId;
  readonly baseMissionId: string;
  readonly mutatorIds: readonly CampaignMutatorId[];
  readonly bountyCrowns: number;
  readonly bountyDust: number;
  readonly bountyXp: number;
  readonly clearKeyTier: 'gilded';
  readonly ruinBonusKeyTier: 'mythic';
}

interface TrialTemplate {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly biome: BiomeId;
  readonly baseMissionId: string;
  readonly mutatorIds: readonly CampaignMutatorId[];
}

const TRIAL_TEMPLATES: readonly TrialTemplate[] = [
  {
    id: 'trial_emerald_wall',
    name: 'Emerald Bastion Trial',
    subtitle: 'Reinforced stone ramparts backed by overcharged Hearthguard spires.',
    biome: 'highmeadow',
    baseMissionId: 'hm-3',
    mutatorIds: ['reinforcedWalls', 'overchargedSpires'],
  },
  {
    id: 'trial_sunblade_crucible',
    name: 'Sunblade Crucible Blitz',
    subtitle: 'Superheated Foundry batteries with blazing Aether recharge.',
    biome: 'suncrest',
    baseMissionId: 'sc-3',
    mutatorIds: ['rapidAether', 'overchargedSpires'],
  },
  {
    id: 'trial_frostspire_gale',
    name: 'Frostspire Gale Gauntlet',
    subtitle: 'Razor crosswinds and rigged snapmines guarding the Glacier Throne.',
    biome: 'frostspire',
    baseMissionId: 'fs-3',
    mutatorIds: ['highWinds', 'volatileTraps'],
  },
  {
    id: 'trial_obsidian_apex',
    name: 'Obsidian Caldera Trial',
    subtitle: 'Full volcanic fortress assault with enraged Sovereign defenses.',
    biome: 'stormpeak',
    baseMissionId: 'sp-3',
    mutatorIds: ['volatileTraps', 'bossEnrage', 'overchargedSpires'],
  },
  {
    id: 'trial_clover_siege',
    name: 'Clover Keep Vanguard',
    subtitle: 'Low-gravity leaps over heavily fortified Hearthguard inner vaults.',
    biome: 'highmeadow',
    baseMissionId: 'hm-2',
    mutatorIds: ['lowGravity', 'reinforcedWalls'],
  },
  {
    id: 'trial_kiln_storm',
    name: 'Kiln Ridge Bombardment',
    subtitle: 'Suncrest artillery ridge under fierce crosswinds and volatile traps.',
    biome: 'suncrest',
    baseMissionId: 'sc-2b',
    mutatorIds: ['highWinds', 'volatileTraps', 'rapidAether'],
  },
  {
    id: 'trial_prism_overload',
    name: 'Prism Relay Overload',
    subtitle: 'Frostspire lens arrays supercharged for blistering spire volleys.',
    biome: 'frostspire',
    baseMissionId: 'fs-2b',
    mutatorIds: ['overchargedSpires', 'rapidAether'],
  },
  {
    id: 'trial_caldera_rim',
    name: 'Caldera Rim Reckoning',
    subtitle: 'Low-gravity chaos amidst Stormpeak’s fiercest ambush corridors.',
    biome: 'stormpeak',
    baseMissionId: 'sp-2b',
    mutatorIds: ['lowGravity', 'volatileTraps', 'overchargedSpires'],
  },
];

function hashDay(dayKey: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < dayKey.length; i++) {
    h ^= dayKey.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministically picks today's rotating Sky-Trial Challenge for `dayKey` (`YYYY-MM-DD`). */
export function dailySkyTrialForDay(dayKey: string): DailySkyTrialDef {
  const hash = hashDay(`skytrial:${dayKey}`);
  const tpl = TRIAL_TEMPLATES[hash % TRIAL_TEMPLATES.length]!;
  return {
    id: tpl.id,
    dayKey,
    seed: (hash ^ 0x51a773a5) >>> 0,
    name: tpl.name,
    subtitle: tpl.subtitle,
    biome: tpl.biome,
    baseMissionId: tpl.baseMissionId,
    mutatorIds: tpl.mutatorIds,
    bountyCrowns: 420,
    bountyDust: 160,
    bountyXp: 240,
    clearKeyTier: 'gilded',
    ruinBonusKeyTier: 'mythic',
  };
}

/** Builds a ready-to-launch `CampaignMission` view for today's Daily Sky-Trial. */
export function missionForDailyTrial(trial: DailySkyTrialDef): CampaignMission {
  const base = CAMPAIGN_MISSIONS.find((m) => m.id === trial.baseMissionId) ?? CAMPAIGN_MISSIONS[0]!;
  return {
    ...base,
    id: `trial-${trial.dayKey}`,
    name: trial.name,
    biome: trial.biome,
    mutator: `Daily Sky-Trial — ${trial.subtitle}`,
    mutatorIds: trial.mutatorIds,
    defenderAi: 'veteran',
    baseXp: trial.bountyXp,
  };
}
