/**
 * Paragon Mastery Ranks (1–10) and unlockable 3D Crest Skins for all four
 * Paragons (Orrin Vale, Vessa Kirin, Isolde Wren, Sol Maren).
 *
 * Pure progression arithmetic & cosmetic skin definitions — no side effects,
 * fully unit-tested and synced through the Warden's local/cloud save.
 */
import { PARAGON_IDS, type ParagonId } from './paragons.ts';

export interface ParagonSkin {
  readonly id: string;
  readonly name: string;
  readonly unlockRank: number;
  /** CSS accent swatch shown in Codex & Mastery pickers. */
  readonly swatchHex: string;
  /** Live 3D crest/cloth hex tint applied to the Paragon rig, or null for default team tint. */
  readonly rigHex: number | null;
  readonly flavor: string;
}

export interface ParagonMasterySummary {
  readonly paragon: ParagonId;
  readonly xp: number;
  readonly rank: number;
  readonly maxRank: number;
  readonly title: string;
  /** XP into the current rank toward the next rank. */
  readonly currentRankXp: number;
  /** XP required for the next rank (0 at max rank). */
  readonly nextRankXp: number;
  /** 0..1 bar progress toward next rank. */
  readonly progress: number;
  readonly equippedSkinId: string;
  readonly skins: readonly (ParagonSkin & { readonly unlocked: boolean })[];
}

export interface MasteryProgress {
  readonly xp: Readonly<Record<ParagonId, number>>;
  readonly skins: Readonly<Record<ParagonId, string>>;
}

/** Cumulative XP required to reach Rank 1..10. */
export const MASTERY_THRESHOLDS: readonly number[] = [
  0, // Rank 1
  120, // Rank 2
  280, // Rank 3 — unlocks Ascendant Crest skin
  500, // Rank 4
  780, // Rank 5
  1120, // Rank 6 — unlocks Mythic Crest skin
  1520, // Rank 7
  2000, // Rank 8
  2560, // Rank 9
  3200, // Rank 10
];

export const MAX_MASTERY_RANK = MASTERY_THRESHOLDS.length;

const RANK_TITLES: readonly string[] = [
  'Initiate',
  'Oathbound',
  'Vanguard',
  'Sky-Knight',
  'Stormbreaker',
  'Ascendant',
  'Archon',
  'Starforged',
  'Grand Warden',
  'Mythic Sovereign',
];

export const PARAGON_SKINS: Readonly<Record<ParagonId, readonly ParagonSkin[]>> = {
  orrinVale: [
    {
      id: 'default',
      name: 'Highmeadow Iron',
      unlockRank: 1,
      swatchHex: '#4f7ea8',
      rigHex: null,
      flavor: 'Classic Warden heraldry worn across the emerald reach.',
    },
    {
      id: 'sunforged',
      name: 'Sunforged Granite',
      unlockRank: 3,
      swatchHex: '#e8b44c',
      rigHex: 0xe8b44c,
      flavor: 'Gilded mesa bronze forged for siege champions.',
    },
    {
      id: 'obsidian',
      name: 'Obsidian Titan',
      unlockRank: 6,
      swatchHex: '#e04f3a',
      rigHex: 0xe04f3a,
      flavor: 'Volcanic Stormpeak crest glowing with ember-forged trim.',
    },
    {
      id: 'starforgedBastion',
      name: 'Starforged Bastion',
      unlockRank: 8,
      swatchHex: '#7de6ff',
      rigHex: 0x7de6ff,
      flavor: 'Aether-veined marble gauntlets etched by Highmeadow archons.',
    },
    {
      id: 'mythicMountain',
      name: 'Mythic Sovereign',
      unlockRank: 10,
      swatchHex: '#ffe38a',
      rigHex: 0xffe38a,
      flavor: 'Radiant Starheart gold heraldry reserved for Rank 10 masters.',
    },
  ],
  vessaKirin: [
    {
      id: 'default',
      name: 'Stormstride Azure',
      unlockRank: 1,
      swatchHex: '#4f7ea8',
      rigHex: null,
      flavor: 'Standard sky-courier lightning mantle.',
    },
    {
      id: 'glacierVolt',
      name: 'Glacier Volt',
      unlockRank: 3,
      swatchHex: '#59d7ff',
      rigHex: 0x59d7ff,
      flavor: 'Crystalline Frostspire arc-silk crackling with cold blue static.',
    },
    {
      id: 'tempestCrown',
      name: 'Tempest Sovereign',
      unlockRank: 6,
      swatchHex: '#b478ff',
      rigHex: 0xb478ff,
      flavor: 'Ultraviolet thunderhead regalia reserved for lightning masters.',
    },
    {
      id: 'solarArc',
      name: 'Solar Arc',
      unlockRank: 8,
      swatchHex: '#ffbe55',
      rigHex: 0xffbe55,
      flavor: 'Blinding gold lightning weave forged in upper-sky storms.',
    },
    {
      id: 'mythicTempest',
      name: 'Mythic Sovereign',
      unlockRank: 10,
      swatchHex: '#d8f8ff',
      rigHex: 0xd8f8ff,
      flavor: 'Pure prismatic star-lightning cloak earned at Rank 10.',
    },
  ],
  isoldeWren: [
    {
      id: 'default',
      name: 'Weightless Slate',
      unlockRank: 1,
      swatchHex: '#4f7ea8',
      rigHex: null,
      flavor: 'Traditional gravity-weaver cloak of the Highmeadow spire.',
    },
    {
      id: 'astralSilver',
      name: 'Astral Silver',
      unlockRank: 3,
      swatchHex: '#92e5c9',
      rigHex: 0x92e5c9,
      flavor: 'Star-etched jade and silver filigree attuned to orbital stones.',
    },
    {
      id: 'eclipseHalo',
      name: 'Eclipse Halo',
      unlockRank: 6,
      swatchHex: '#f071c4',
      rigHex: 0xf071c4,
      flavor: 'Radiant starfall magenta crest pulsing with gravity distortion.',
    },
    {
      id: 'voidNebula',
      name: 'Celestial Nebula',
      unlockRank: 8,
      swatchHex: '#7d8eff',
      rigHex: 0x7d8eff,
      flavor: 'Deep sapphire starfield vestments ringed with orbital motes.',
    },
    {
      id: 'mythicGravity',
      name: 'Mythic Sovereign',
      unlockRank: 10,
      swatchHex: '#f7d9ff',
      rigHex: 0xf7d9ff,
      flavor: 'Luminous starlight mantle of a Rank 10 gravity archon.',
    },
  ],
  solMaren: [
    {
      id: 'default',
      name: 'Daybreak Ivory',
      unlockRank: 1,
      swatchHex: '#4f7ea8',
      rigHex: null,
      flavor: 'Sun-blessed bulwark robes of the dawn order.',
    },
    {
      id: 'solarisGold',
      name: 'Solaris Aureate',
      unlockRank: 3,
      swatchHex: '#ffd257',
      rigHex: 0xffd257,
      flavor: 'Burnished Suncrest gold plate reflecting noon light.',
    },
    {
      id: 'supernova',
      name: 'Supernova Mantle',
      unlockRank: 6,
      swatchHex: '#ff7d47',
      rigHex: 0xff7d47,
      flavor: 'Blazing corona crest worn only by immortal guardians.',
    },
    {
      id: 'auroraShield',
      name: 'Aurora Bulwark',
      unlockRank: 8,
      swatchHex: '#6be5d8',
      rigHex: 0x6be5d8,
      flavor: 'Prism-tempered dawnlight plate shimmered by polar skies.',
    },
    {
      id: 'mythicDawn',
      name: 'Mythic Sovereign',
      unlockRank: 10,
      swatchHex: '#fff0b3',
      rigHex: 0xfff0b3,
      flavor: 'Crown-light regalia of a Rank 10 Daybreak master.',
    },
  ],
};

export const EMPTY_MASTERY: MasteryProgress = {
  xp: { orrinVale: 0, vessaKirin: 0, isoldeWren: 0, solMaren: 0 },
  skins: {
    orrinVale: 'default',
    vessaKirin: 'default',
    isoldeWren: 'default',
    solMaren: 'default',
  },
};

export interface ParagonMasteryPerk {
  readonly rank: number;
  readonly label: string;
  readonly shortLabel: string;
  readonly detail: string;
}

export interface ParagonMasteryBonuses {
  readonly rank: number;
  readonly bonusStarshards: number;
  readonly extraMending: number;
  readonly extraStarstrike: number;
  readonly bonusSquads: number;
  readonly xpMultiplierDelta: number;
  readonly lootMultiplierDelta: number;
  readonly unlockedPerks: readonly ParagonMasteryPerk[];
}

/**
 * Tangible Campaign & Solo Sky-Trial passive perks unlocked as a Paragon climbs
 * Mastery Ranks 1–10 (strictly solo/campaign so live PvP remains balanced).
 */
export const PARAGON_MASTERY_PERKS: readonly ParagonMasteryPerk[] = [
  {
    rank: 2,
    label: '+2 Starting Starshards',
    shortLabel: '+2 Shards',
    detail: 'Begin Campaign & Sky-Trial raids with +2 Starshards for faster Paragon Ultimates.',
  },
  {
    rank: 4,
    label: '+1 Mending Light',
    shortLabel: '+1 Mending',
    detail: 'Carry +1 extra Mending Light Invocation on every Campaign & Sky-Trial assault.',
  },
  {
    rank: 5,
    label: '+15% Warden & Raid XP',
    shortLabel: '+15% XP',
    detail: 'Earn +15% bonus Warden Chronicle XP from completed solo sorties.',
  },
  {
    rank: 7,
    label: '+1 Frontline Squad',
    shortLabel: '+1 Squad',
    detail: 'Deploy +1 bonus vanguard squad (within island army cap) in Campaign & Sky-Trials.',
  },
  {
    rank: 9,
    label: '+1 Starstrike',
    shortLabel: '+1 Starstrike',
    detail: 'Carry +1 extra Starstrike Invocation on every Campaign & Sky-Trial assault.',
  },
  {
    rank: 10,
    label: '+20% Crowns & Dust',
    shortLabel: '+20% Loot',
    detail: 'Mythic Sovereign prestige: +20% Starfire Crowns & Astral Dust from raids.',
  },
];

/** Computes active Campaign & Solo Mastery Perk bonuses for a given Paragon Mastery Rank (1..10). */
export function paragonMasteryBonuses(rank: number): ParagonMasteryBonuses {
  const safeRank = Math.max(1, Math.min(MAX_MASTERY_RANK, Math.floor(rank)));
  return {
    rank: safeRank,
    bonusStarshards: safeRank >= 2 ? 2 : 0,
    extraMending: safeRank >= 4 ? 1 : 0,
    xpMultiplierDelta: safeRank >= 5 ? 0.15 : 0,
    bonusSquads: safeRank >= 7 ? 1 : 0,
    extraStarstrike: safeRank >= 9 ? 1 : 0,
    lootMultiplierDelta: safeRank >= 10 ? 0.2 : 0,
    unlockedPerks: PARAGON_MASTERY_PERKS.filter((perk) => safeRank >= perk.rank),
  };
}

export function emptyMasteryProgress(): MasteryProgress {
  return EMPTY_MASTERY;
}

export function rankForXp(xp: number): number {
  const safe = Math.max(0, Math.floor(xp));
  let rank = 1;
  for (let i = 1; i < MASTERY_THRESHOLDS.length; i++) {
    if (safe >= (MASTERY_THRESHOLDS[i] ?? Infinity)) rank = i + 1;
  }
  return rank;
}

export function masterySummaryFor(
  progress: MasteryProgress,
  paragon: ParagonId,
): ParagonMasterySummary {
  const xp = Math.max(0, Math.floor(progress.xp[paragon] ?? 0));
  const rank = rankForXp(xp);
  const floorXp = MASTERY_THRESHOLDS[rank - 1] ?? 0;
  const ceilXp = MASTERY_THRESHOLDS[rank] ?? floorXp;
  const span = Math.max(0, ceilXp - floorXp);
  const currentRankXp = span > 0 ? xp - floorXp : 0;
  const progressRatio = span > 0 ? Math.min(1, currentRankXp / span) : 1;

  const catalog = PARAGON_SKINS[paragon];
  const skins = catalog.map((skin) => ({
    ...skin,
    unlocked: rank >= skin.unlockRank,
  }));
  const wanted = progress.skins[paragon] ?? 'default';
  const equipped = skins.find((s) => s.id === wanted && s.unlocked) ?? skins[0]!;

  return {
    paragon,
    xp,
    rank,
    maxRank: MAX_MASTERY_RANK,
    title: RANK_TITLES[rank - 1] ?? 'Initiate',
    currentRankXp,
    nextRankXp: span,
    progress: progressRatio,
    equippedSkinId: equipped.id,
    skins,
  };
}

export function equippedSkinFor(progress: MasteryProgress, paragon: ParagonId): ParagonSkin {
  const summary = masterySummaryFor(progress, paragon);
  return (
    PARAGON_SKINS[paragon].find((s) => s.id === summary.equippedSkinId) ??
    PARAGON_SKINS[paragon][0]!
  );
}

/** Awards Mastery XP to `paragon` and returns the updated state plus whether a rank-up occurred. */
export function awardMasteryXp(
  progress: MasteryProgress,
  paragon: ParagonId,
  amount: number,
): { readonly next: MasteryProgress; readonly rankedUp: boolean; readonly newRank: number } {
  const delta = Math.max(0, Math.floor(amount));
  const before = progress.xp[paragon] ?? 0;
  const oldRank = rankForXp(before);
  const after = Math.min(999_999, before + delta);
  const newRank = rankForXp(after);
  return {
    next: {
      xp: { ...progress.xp, [paragon]: after },
      skins: progress.skins,
    },
    rankedUp: newRank > oldRank,
    newRank,
  };
}

/** Equips a skin if the Paragon has unlocked its required Mastery Rank. */
export function equipParagonSkin(
  progress: MasteryProgress,
  paragon: ParagonId,
  skinId: string,
): MasteryProgress {
  const summary = masterySummaryFor(progress, paragon);
  const target = summary.skins.find((s) => s.id === skinId && s.unlocked);
  if (target === undefined) return progress;
  if (progress.skins[paragon] === target.id) return progress;
  return {
    xp: progress.xp,
    skins: { ...progress.skins, [paragon]: target.id },
  };
}

/** Sum of Mastery Ranks across all four Paragons (4..40), shown on global standings. */
export function totalMasteryRank(progress: MasteryProgress): number {
  let sum = 0;
  for (const id of PARAGON_IDS) sum += rankForXp(progress.xp[id] ?? 0);
  return sum;
}

export function normalizeMasteryProgress(raw: unknown): MasteryProgress {
  if (typeof raw !== 'object' || raw === null) return EMPTY_MASTERY;
  const rawXp = (raw as { xp?: unknown }).xp;
  const rawSkins = (raw as { skins?: unknown }).skins;
  const xp: Record<ParagonId, number> = { ...EMPTY_MASTERY.xp };
  const skins: Record<ParagonId, string> = { ...EMPTY_MASTERY.skins };

  for (const id of PARAGON_IDS) {
    if (typeof rawXp === 'object' && rawXp !== null) {
      const val = (rawXp as Record<string, unknown>)[id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        xp[id] = Math.max(0, Math.min(999_999, Math.floor(val)));
      }
    }
    const rank = rankForXp(xp[id]);
    if (typeof rawSkins === 'object' && rawSkins !== null) {
      const skinId = (rawSkins as Record<string, unknown>)[id];
      if (typeof skinId === 'string') {
        const found = PARAGON_SKINS[id].find((s) => s.id === skinId && rank >= s.unlockRank);
        if (found !== undefined) skins[id] = found.id;
      }
    }
  }
  return { xp, skins };
}
