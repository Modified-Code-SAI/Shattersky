/**
 * Community Strongholds & Global Leaderboard data model, sanitizers, and
 * curated offline showcase entries.
 *
 * Online players sync their published strongholds and leaderboard rows to
 * Firestore (`strongholds/{id}` and `leaderboard/{uid}`). Offline or signed-out
 * players still get a full, raidable gallery of Showcase Strongholds across all
 * four biomes and a live-ranked Warden Leaderboard blended with their own stats.
 */
import type { DataIndex } from '@shattersky/data';
import { computeIslandSynergies } from '@shattersky/sim';
import {
  citadelDefenseSummary,
  sanitiseBlueprint,
  type Blueprint,
  type CitadelDefenseSummary,
} from '../game/blueprint.ts';
import { MAX_CAMPAIGN_STARS } from '../game/campaign.ts';
import { buildPresetLayout, type PresetId } from '../game/presets.ts';
import { isBiomeId, type BiomeId } from '../render/biomes.ts';
import { moderatePublicText } from '../game/profanity.ts';
import { cleanName } from './save.ts';

export const STRONGHOLD_TITLE_MAX = 36;
export const STRONGHOLDS_LIMIT = 25;
export const LEADERBOARD_LIMIT = 25;

export interface SharedStronghold {
  readonly id: string;
  readonly ownerUid: string;
  readonly ownerName: string;
  readonly title: string;
  readonly biome: BiomeId;
  readonly tier: number;
  readonly synergyCount: number;
  readonly layout: Blueprint['layout'];
  readonly raids: number;
  readonly defenses: number;
  readonly updatedAt: number;
  /** True for built-in showcase strongholds available even offline. */
  readonly showcase?: boolean;
  /** True when this stronghold belongs to the local Warden. */
  readonly own?: boolean;
}

export interface LeaderboardEntry {
  readonly uid: string;
  readonly name: string;
  readonly campaignStars: number;
  readonly masteryRank: number;
  readonly wins: number;
  readonly renown: number;
  readonly citadelBiome: BiomeId;
  readonly updatedAt: number;
  /** True for the local player's own row. */
  readonly local?: boolean;
  /** True for built-in rival entries when offline. */
  readonly showcase?: boolean;
}

export interface CommunityModel {
  readonly loading: boolean;
  readonly publishing: boolean;
  readonly strongholds: readonly SharedStronghold[];
  readonly leaderboard: readonly LeaderboardEntry[];
  readonly notice: string | null;
}

export function cleanStrongholdTitle(typed: unknown): string | null {
  if (typeof typed !== 'string') return null;
  const cleaned = Array.from(
    typed.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' '),
  )
    .slice(0, STRONGHOLD_TITLE_MAX)
    .join('')
    .trim();
  return cleaned === '' ? null : moderatePublicText(cleaned);
}

function safeCount(value: unknown, max = 1_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function safeTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.floor(value);
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
  }
  return 0;
}

/** Deterministically counts active tactical synergy links for a blueprint layout. */
export function countLayoutSynergies(layout: Blueprint['layout'], data: DataIndex): number {
  return computeIslandSynergies(
    layout.map((piece, idx) => ({
      id: idx + 1,
      island: 0,
      type: piece.type,
      tile: piece.tile,
      facing: piece.facing,
      state: 'active' as const,
    })),
    data,
    0,
  ).links.length;
}

/** Validates an untrusted stronghold document from Firestore or local storage. */
export function sanitiseStronghold(
  raw: unknown,
  data: DataIndex,
  fallbackId?: string,
): SharedStronghold | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const from = raw as Record<string, unknown>;
  const id = typeof from.id === 'string' && from.id.trim() !== '' ? from.id.trim() : fallbackId;
  if (id === undefined || id === '') return null;
  const ownerUid =
    typeof from.ownerUid === 'string' && from.ownerUid.trim() !== '' ? from.ownerUid.trim() : id;
  const ownerName = cleanName(from.ownerName) ?? 'Warden';
  const title = cleanStrongholdTitle(from.title) ?? `${ownerName}'s Citadel`;
  const biome: BiomeId = isBiomeId(from.biome) ? from.biome : 'highmeadow';
  const blueprint = sanitiseBlueprint({ tier: from.tier, layout: from.layout }, data);
  if (blueprint === null) return null;
  const computedSynergies = countLayoutSynergies(blueprint.layout, data);
  return {
    id,
    ownerUid,
    ownerName,
    title,
    biome,
    tier: blueprint.tier,
    synergyCount: computedSynergies,
    layout: blueprint.layout,
    raids: safeCount(from.raids),
    defenses: safeCount(from.defenses),
    updatedAt: safeTimestamp(from.updatedAt),
  };
}

/** Validates an untrusted leaderboard entry from Firestore. */
export function sanitiseLeaderboardEntry(
  raw: unknown,
  fallbackUid?: string,
): LeaderboardEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const from = raw as Record<string, unknown>;
  const uid =
    typeof from.uid === 'string' && from.uid.trim() !== '' ? from.uid.trim() : fallbackUid;
  if (uid === undefined || uid === '') return null;
  const name = cleanName(from.name);
  if (name === null) return null;
  return {
    uid,
    name,
    campaignStars: safeCount(from.campaignStars, MAX_CAMPAIGN_STARS),
    masteryRank: Math.max(4, Math.min(40, safeCount(from.masteryRank, 40) || 4)),
    wins: safeCount(from.wins),
    renown: safeCount(from.renown),
    citadelBiome: isBiomeId(from.citadelBiome) ? from.citadelBiome : 'highmeadow',
    updatedAt: safeTimestamp(from.updatedAt),
  };
}

const SHOWCASE_SPECS: readonly {
  readonly id: string;
  readonly ownerName: string;
  readonly title: string;
  readonly biome: BiomeId;
  readonly tier: number;
  readonly preset: PresetId;
  readonly raids: number;
  readonly defenses: number;
}[] = [
  {
    id: 'showcase-emerald-keep',
    ownerName: 'High-Warden Lyra',
    title: 'Emerald Star-Ring',
    biome: 'highmeadow',
    tier: 3,
    preset: 'citadel',
    raids: 48,
    defenses: 31,
  },
  {
    id: 'showcase-suncrest-vault',
    ownerName: 'Kaelen Dune',
    title: 'Suncrest Bastion Vault',
    biome: 'suncrest',
    tier: 4,
    preset: 'bastion',
    raids: 64,
    defenses: 45,
  },
  {
    id: 'showcase-frostspire-crossfire',
    ownerName: 'Freya Rime',
    title: 'Glacial Crossfire Keep',
    biome: 'frostspire',
    tier: 4,
    preset: 'funnel',
    raids: 52,
    defenses: 39,
  },
  {
    id: 'showcase-stormpeak-anvil',
    ownerName: 'Dax Obsidian',
    title: 'Stormpeak Forge Anvil',
    biome: 'stormpeak',
    tier: 5,
    preset: 'citadel',
    raids: 91,
    defenses: 72,
  },
];

const showcaseCache = new WeakMap<DataIndex, readonly SharedStronghold[]>();

/** Built-in curated strongholds across all 4 biomes so players can always raid community layouts. */
export function showcaseStrongholds(data: DataIndex): readonly SharedStronghold[] {
  const cached = showcaseCache.get(data);
  if (cached !== undefined) return cached;
  const built = SHOWCASE_SPECS.map((spec, idx) => {
    const layout = buildPresetLayout(spec.preset, spec.tier, data);
    const synergyCount = countLayoutSynergies(layout, data);
    return {
      id: spec.id,
      ownerUid: spec.id,
      ownerName: spec.ownerName,
      title: spec.title,
      biome: spec.biome,
      tier: spec.tier,
      synergyCount,
      layout,
      raids: spec.raids,
      defenses: spec.defenses,
      updatedAt: 1_750_000_000_000 - idx * 60_000,
      showcase: true,
    };
  });
  showcaseCache.set(data, built);
  return built;
}

export const SHOWCASE_LEADERBOARD: readonly LeaderboardEntry[] = [
  {
    uid: 'showcase-dax',
    name: 'Dax Obsidian',
    campaignStars: 58,
    masteryRank: 34,
    wins: 41,
    renown: 218,
    citadelBiome: 'stormpeak',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
  {
    uid: 'showcase-freya',
    name: 'Freya Rime',
    campaignStars: 49,
    masteryRank: 29,
    wins: 28,
    renown: 164,
    citadelBiome: 'frostspire',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
  {
    uid: 'showcase-kaelen',
    name: 'Kaelen Dune',
    campaignStars: 38,
    masteryRank: 24,
    wins: 19,
    renown: 121,
    citadelBiome: 'suncrest',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
  {
    uid: 'showcase-lyra',
    name: 'High-Warden Lyra',
    campaignStars: 26,
    masteryRank: 18,
    wins: 14,
    renown: 88,
    citadelBiome: 'highmeadow',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
  {
    uid: 'showcase-rowan',
    name: 'Rowan Gale',
    campaignStars: 14,
    masteryRank: 12,
    wins: 7,
    renown: 44,
    citadelBiome: 'highmeadow',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
  {
    uid: 'showcase-mira',
    name: 'Mira Sunspire',
    campaignStars: 6,
    masteryRank: 8,
    wins: 3,
    renown: 19,
    citadelBiome: 'suncrest',
    updatedAt: 1_750_000_000_000,
    showcase: true,
  },
];

/** Ranks leaderboard entries by campaign stars, then mastery rank, then wins, then renown. */
export function sortLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.campaignStars - a.campaignStars ||
      b.masteryRank - a.masteryRank ||
      b.wins - a.wins ||
      b.renown - a.renown ||
      a.name.localeCompare(b.name),
  );
}

/** Merges cloud strongholds, the local player's published citadel, and curated showcases. */
export function mergeStrongholds(
  cloud: readonly SharedStronghold[],
  own: SharedStronghold | null,
  showcases: readonly SharedStronghold[],
): SharedStronghold[] {
  const byId = new Map<string, SharedStronghold>();
  if (own !== null) byId.set(own.id, { ...own, own: true });
  for (const item of cloud) {
    if (own !== null && item.id === own.id) {
      byId.set(item.id, { ...item, own: true });
    } else if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  for (const showcase of showcases) {
    if (!byId.has(showcase.id)) byId.set(showcase.id, showcase);
  }
  return Array.from(byId.values())
    .sort((a, b) => Number(b.own === true) - Number(a.own === true) || b.updatedAt - a.updatedAt)
    .slice(0, STRONGHOLDS_LIMIT);
}

/** Merges cloud leaderboard rows, the local Warden's live row, and showcase rivals. */
export function mergeLeaderboard(
  cloud: readonly LeaderboardEntry[],
  local: LeaderboardEntry,
  showcases: readonly LeaderboardEntry[] = SHOWCASE_LEADERBOARD,
): LeaderboardEntry[] {
  const byUid = new Map<string, LeaderboardEntry>();
  for (const item of showcases) byUid.set(item.uid, item);
  for (const item of cloud) byUid.set(item.uid, item);
  byUid.set(local.uid, { ...local, local: true });
  return sortLeaderboard(Array.from(byUid.values())).slice(0, LEADERBOARD_LIMIT);
}

/** Filters strongholds by biome ('all' returns every stronghold). */
export function filterStrongholds(
  list: readonly SharedStronghold[],
  biome: BiomeId | 'all',
): SharedStronghold[] {
  if (biome === 'all') return [...list];
  return list.filter((entry) => entry.biome === biome);
}

export type StrongholdSortMode = 'featured' | 'defense' | 'tier';

/** Computes the live Citadel Defense Rating & Grade for a shared stronghold layout. */
export function strongholdDefenseSummary(
  fortress: Pick<SharedStronghold, 'layout' | 'tier' | 'synergyCount'>,
  data: DataIndex,
): CitadelDefenseSummary {
  const counts = new Map<string, number>();
  for (const piece of fortress.layout) {
    const category = data.structure(piece.type)?.category;
    if (category === undefined) continue;
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const pieces = Array.from(counts.entries()).map(([category, owned]) => ({ category, owned }));
  return citadelDefenseSummary(pieces, fortress.tier, fortress.synergyCount);
}

/** Filters & sorts Community Strongholds by biome, title/owner search, and defense/tier rank. */
export function queryStrongholds(
  list: readonly SharedStronghold[],
  data: DataIndex,
  options: {
    readonly biome: BiomeId | 'all';
    readonly query: string;
    readonly sort: StrongholdSortMode;
  },
): SharedStronghold[] {
  const needle = options.query.trim().toLowerCase();
  const filtered = filterStrongholds(list, options.biome).filter((entry) => {
    if (needle === '') return true;
    return (
      entry.title.toLowerCase().includes(needle) || entry.ownerName.toLowerCase().includes(needle)
    );
  });
  if (options.sort === 'featured') return filtered;
  if (options.sort === 'tier') {
    return [...filtered].sort(
      (a, b) =>
        b.tier - a.tier ||
        b.synergyCount - a.synergyCount ||
        b.layout.length - a.layout.length ||
        a.title.localeCompare(b.title),
    );
  }
  const ratings = new Map<string, number>(
    filtered.map((item) => [item.id, strongholdDefenseSummary(item, data).rating]),
  );
  return [...filtered].sort(
    (a, b) =>
      (ratings.get(b.id) ?? 0) - (ratings.get(a.id) ?? 0) ||
      b.tier - a.tier ||
      a.title.localeCompare(b.title),
  );
}
