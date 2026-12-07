/**
 * What a Warden's account keeps: a name, a stronghold blueprint, Home Citadel
 * biome, Sky-Conquest campaign progress, Paragon Mastery progress, and a record.
 *
 * Each part carries the moment it was last changed, so two copies of the same
 * account, one in this browser and one in the cloud, can be brought together
 * part by part. The same shape is kept in the browser's storage and, once the
 * Warden signs in, in their account.
 *
 * Nothing saved is trusted when it is read back, from either place: a save is
 * old data, and a save in the cloud may have been written by anyone who can
 * sign in.
 */
import type { DataIndex } from '@shattersky/data';
import { MAX_NAME_LENGTH } from '@shattersky/protocol';
import { sanitiseBlueprint, type Blueprint } from '../game/blueprint.ts';
import {
  emptyCampaignProgress,
  normalizeCampaignProgress,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  emptyMasteryProgress,
  normalizeMasteryProgress,
  type MasteryProgress,
} from '../game/mastery.ts';
import { PARAGON_IDS } from '../game/paragons.ts';
import { moderatePublicText } from '../game/profanity.ts';
import {
  emptyQuests,
  mergeHistory,
  mergeQuests,
  sanitiseHistory,
  sanitiseQuests,
  type MatchHistoryEntry,
  type QuestState,
} from '../game/quests.ts';
import { isBiomeId, type BiomeId } from '../render/biomes.ts';
import {
  addRecords,
  emptyRecord,
  isEmptyRecord,
  mergeRecords,
  sameRecord,
  sanitiseRecord,
  type WardenRecord,
} from './record.ts';

/** The version of the shape below. A reader that meets a newer one leaves it alone. */
export const SAVE_VERSION = 1;

export const DEFAULT_NAME = 'Warden';
export const NAME_MAX = MAX_NAME_LENGTH;
export const DEFAULT_CITADEL_BIOME: BiomeId = 'highmeadow';

export type BlueprintSlots = Readonly<Record<string, Blueprint>>;

export interface WardenSave {
  /** The name the Warden chose. */
  readonly name: string;
  /** When each part was last changed, in milliseconds since 1970. 0 for a part never changed. */
  readonly nameAt: number;
  readonly blueprint: Blueprint | null;
  readonly blueprintAt: number;
  /** Up to 5 per-tier blueprint slots (`tier1`..`tier5`). */
  readonly blueprints?: BlueprintSlots;
  readonly blueprintsAt?: number;
  readonly record: WardenRecord;
  readonly recordAt: number;
  /** Home Citadel sky biome theme. Optional in legacy callers; defaults to Highmeadow. */
  readonly citadelBiome?: BiomeId;
  readonly citadelBiomeAt?: number;
  /** Sky-Conquest campaign progress (stars earned per mission). */
  readonly campaign?: CampaignProgress;
  readonly campaignAt?: number;
  /** Paragon Mastery XP and equipped 3D Crest skins. */
  readonly mastery?: MasteryProgress;
  readonly masteryAt?: number;
  /** Persistent Warden Quest progress. */
  readonly quests?: QuestState;
  readonly questsAt?: number;
  /** Recent completed match history (up to 25 entries). */
  readonly history?: readonly MatchHistoryEntry[];
  readonly historyAt?: number;
}

export function emptySave(): WardenSave {
  return {
    name: DEFAULT_NAME,
    nameAt: 0,
    blueprint: null,
    blueprintAt: 0,
    blueprints: {},
    blueprintsAt: 0,
    record: emptyRecord(),
    recordAt: 0,
    citadelBiome: DEFAULT_CITADEL_BIOME,
    citadelBiomeAt: 0,
    campaign: emptyCampaignProgress(),
    campaignAt: 0,
    mastery: emptyMasteryProgress(),
    masteryAt: 0,
    quests: emptyQuests(),
    questsAt: 0,
    history: [],
    historyAt: 0,
  };
}

/**
 * A name as the game will show it: no line breaks or control characters, no
 * run of spaces, moderated for public display, at most MAX_NAME_LENGTH characters.
 * Null when nothing is left.
 */
export function cleanName(typed: unknown): string | null {
  if (typeof typed !== 'string') return null;
  const name = Array.from(typed.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' '))
    .slice(0, NAME_MAX)
    .join('')
    .trim();
  if (name === '') return null;
  return moderatePublicText(name);
}

function moment(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function biomeOfSave(save: WardenSave): BiomeId {
  return save.citadelBiome !== undefined && isBiomeId(save.citadelBiome)
    ? save.citadelBiome
    : DEFAULT_CITADEL_BIOME;
}

function campaignOfSave(save: WardenSave): CampaignProgress {
  return save.campaign ?? emptyCampaignProgress();
}

function masteryOfSave(save: WardenSave): MasteryProgress {
  return save.mastery ?? emptyMasteryProgress();
}

function isEmptyCampaign(campaign: CampaignProgress): boolean {
  return Object.keys(campaign.stars).length === 0;
}

function isDefaultMastery(mastery: MasteryProgress): boolean {
  return (
    Object.values(mastery.xp).every((v) => v === 0) &&
    Object.values(mastery.skins).every((skin) => skin === 'default')
  );
}

function sameCampaign(a: CampaignProgress, b: CampaignProgress): boolean {
  const keysA = Object.keys(a.stars);
  const keysB = Object.keys(b.stars);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a.stars[key] === b.stars[key]);
}

function sameMastery(a: MasteryProgress, b: MasteryProgress): boolean {
  for (const id of PARAGON_IDS) {
    if ((a.xp[id] ?? 0) !== (b.xp[id] ?? 0)) return false;
    if ((a.skins[id] ?? 'default') !== (b.skins[id] ?? 'default')) return false;
  }
  return true;
}

function mergeCampaign(a: CampaignProgress, b: CampaignProgress): CampaignProgress {
  const stars: Record<string, number> = { ...a.stars };
  for (const [id, value] of Object.entries(b.stars)) {
    stars[id] = Math.max(stars[id] ?? 0, value);
  }
  return { stars };
}

function mergeMastery(
  a: MasteryProgress,
  aAt: number,
  b: MasteryProgress,
  bAt: number,
): MasteryProgress {
  const xp: Record<string, number> = {};
  const skins: Record<string, string> = {};
  const preferB = bAt > aAt;
  for (const id of PARAGON_IDS) {
    xp[id] = Math.max(a.xp[id] ?? 0, b.xp[id] ?? 0);
    skins[id] = preferB
      ? (b.skins[id] ?? a.skins[id] ?? 'default')
      : (a.skins[id] ?? b.skins[id] ?? 'default');
  }
  return normalizeMasteryProgress({ xp, skins });
}

const SLOT_KEYS = ['tier1', 'tier2', 'tier3', 'tier4', 'tier5'] as const;

function blueprintToPlain(bp: Blueprint): Record<string, unknown> {
  return {
    tier: bp.tier,
    layout: bp.layout.map((piece) => ({
      type: piece.type,
      tile: { tx: piece.tile.tx, ty: piece.tile.ty },
      facing: piece.facing,
      level: piece.level,
      ...(piece.mode === undefined ? {} : { mode: piece.mode }),
    })),
  };
}

function sanitiseBlueprintSlots(raw: unknown, data: DataIndex | null): BlueprintSlots {
  if (typeof raw !== 'object' || raw === null || data === null) return {};
  const out: Record<string, Blueprint> = {};
  for (const key of SLOT_KEYS) {
    const bp = sanitiseBlueprint((raw as Record<string, unknown>)[key], data);
    if (bp !== null) out[key] = bp;
  }
  return out;
}

function sameBlueprintSlots(a: BlueprintSlots | undefined, b: BlueprintSlots | undefined): boolean {
  const mapA = a ?? {};
  const mapB = b ?? {};
  for (const key of SLOT_KEYS) {
    if (!sameBlueprint(mapA[key] ?? null, mapB[key] ?? null)) return false;
  }
  return true;
}

function sameQuests(a: QuestState | undefined, b: QuestState | undefined): boolean {
  const mapA = a ?? {};
  const mapB = b ?? {};
  const keys = new Set([...Object.keys(mapA), ...Object.keys(mapB)]);
  for (const k of keys) {
    if ((mapA[k] ?? 0) !== (mapB[k] ?? 0)) return false;
  }
  return true;
}

function sameHistory(
  a: readonly MatchHistoryEntry[] | undefined,
  b: readonly MatchHistoryEntry[] | undefined,
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  return listA.every((item, i) => item.id === listB[i]?.id);
}

/**
 * Turns whatever was saved into a save the game can use, around a blueprint
 * that has been checked already.
 */
export function sanitiseSaveAround(
  saved: unknown,
  blueprint: Blueprint | null,
  blueprints: BlueprintSlots = {},
): WardenSave {
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<
    string,
    unknown
  >;
  const name = cleanName(from.name);
  const record = sanitiseRecord(from.record);
  const citadelBiome = isBiomeId(from.citadelBiome) ? from.citadelBiome : DEFAULT_CITADEL_BIOME;
  const campaign = normalizeCampaignProgress(from.campaign);
  const mastery = normalizeMasteryProgress(from.mastery);
  const quests = sanitiseQuests(from.quests);
  const history = sanitiseHistory(from.history);
  return {
    name: name ?? DEFAULT_NAME,
    nameAt: name === null ? 0 : moment(from.nameAt),
    blueprint,
    blueprintAt: blueprint === null ? 0 : moment(from.blueprintAt),
    blueprints,
    blueprintsAt: Object.keys(blueprints).length === 0 ? 0 : moment(from.blueprintsAt),
    record,
    recordAt: isEmptyRecord(record) ? 0 : moment(from.recordAt),
    citadelBiome,
    citadelBiomeAt: isBiomeId(from.citadelBiome) ? moment(from.citadelBiomeAt) : 0,
    campaign,
    campaignAt: isEmptyCampaign(campaign) ? 0 : moment(from.campaignAt),
    mastery,
    masteryAt: isDefaultMastery(mastery) ? 0 : moment(from.masteryAt),
    quests,
    questsAt: Object.keys(quests).length === 0 ? 0 : moment(from.questsAt),
    history,
    historyAt: history.length === 0 ? 0 : moment(from.historyAt),
  };
}

/** Turns whatever was saved into a save the game can use. */
export function sanitiseSave(saved: unknown, data: DataIndex): WardenSave {
  if (typeof saved !== 'object' || saved === null) return emptySave();
  const from = saved as Record<string, unknown>;
  return sanitiseSaveAround(
    from,
    sanitiseBlueprint(from.blueprint, data),
    sanitiseBlueprintSlots(from.blueprints, data),
  );
}

/** The version a save was written with. 0 when it does not say. */
export function versionOf(saved: unknown): number {
  if (typeof saved !== 'object' || saved === null) return 0;
  return moment((saved as Record<string, unknown>).v);
}

/** The save as it is written, to the browser's storage and to the account alike. */
export function saveToPlain(save: WardenSave): Record<string, unknown> {
  const biome = biomeOfSave(save);
  const biomeAt = save.citadelBiomeAt ?? 0;
  const campaign = campaignOfSave(save);
  const campaignAt = save.campaignAt ?? 0;
  const mastery = masteryOfSave(save);
  const masteryAt = save.masteryAt ?? 0;
  const blueprints = save.blueprints ?? {};
  const blueprintsAt = save.blueprintsAt ?? 0;
  const quests = save.quests ?? {};
  const questsAt = save.questsAt ?? 0;
  const history = save.history ?? [];
  const historyAt = save.historyAt ?? 0;

  const plainSlots: Record<string, unknown> = {};
  for (const key of SLOT_KEYS) {
    const slot = blueprints[key];
    if (slot !== undefined) plainSlots[key] = blueprintToPlain(slot);
  }

  return {
    v: SAVE_VERSION,
    name: save.name,
    nameAt: save.nameAt,
    blueprint: save.blueprint === null ? null : blueprintToPlain(save.blueprint),
    blueprintAt: save.blueprintAt,
    ...(Object.keys(plainSlots).length > 0 || blueprintsAt > 0
      ? { blueprints: plainSlots, blueprintsAt }
      : {}),
    record: { ...save.record },
    recordAt: save.recordAt,
    ...(biome !== DEFAULT_CITADEL_BIOME || biomeAt > 0
      ? { citadelBiome: biome, citadelBiomeAt: biomeAt }
      : {}),
    ...(!isEmptyCampaign(campaign) || campaignAt > 0
      ? { campaign: { stars: { ...campaign.stars } }, campaignAt }
      : {}),
    ...(!isDefaultMastery(mastery) || masteryAt > 0
      ? {
          mastery: {
            xp: { ...mastery.xp },
            skins: { ...mastery.skins },
          },
          masteryAt,
        }
      : {}),
    ...(Object.keys(quests).length > 0 || questsAt > 0 ? { quests: { ...quests }, questsAt } : {}),
    ...(history.length > 0 || historyAt > 0
      ? { history: history.map((item) => ({ ...item })), historyAt }
      : {}),
  };
}

export function sameBlueprint(a: Blueprint | null, b: Blueprint | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.tier !== b.tier || a.layout.length !== b.layout.length) return false;
  return a.layout.every((piece, i) => {
    const other = b.layout[i];
    if (other === undefined) return false;
    return (
      piece.type === other.type &&
      piece.tile.tx === other.tile.tx &&
      piece.tile.ty === other.tile.ty &&
      piece.facing === other.facing &&
      piece.level === other.level &&
      (piece.mode ?? null) === (other.mode ?? null)
    );
  });
}

export function sameSave(a: WardenSave, b: WardenSave): boolean {
  return (
    a.name === b.name &&
    a.nameAt === b.nameAt &&
    a.blueprintAt === b.blueprintAt &&
    a.recordAt === b.recordAt &&
    sameBlueprint(a.blueprint, b.blueprint) &&
    sameBlueprintSlots(a.blueprints, b.blueprints) &&
    (a.blueprintsAt ?? 0) === (b.blueprintsAt ?? 0) &&
    sameRecord(a.record, b.record) &&
    biomeOfSave(a) === biomeOfSave(b) &&
    (a.citadelBiomeAt ?? 0) === (b.citadelBiomeAt ?? 0) &&
    sameCampaign(campaignOfSave(a), campaignOfSave(b)) &&
    (a.campaignAt ?? 0) === (b.campaignAt ?? 0) &&
    sameMastery(masteryOfSave(a), masteryOfSave(b)) &&
    (a.masteryAt ?? 0) === (b.masteryAt ?? 0) &&
    sameQuests(a.quests, b.quests) &&
    (a.questsAt ?? 0) === (b.questsAt ?? 0) &&
    sameHistory(a.history, b.history) &&
    (a.historyAt ?? 0) === (b.historyAt ?? 0)
  );
}

/**
 * Two copies of one account's save as one. For the name, blueprint, and biome
 * the copy changed last wins. Campaign stars, quests, history, and Paragon XP
 * always keep the best combined progress across devices.
 */
export function mergeSaves(a: WardenSave, b: WardenSave): WardenSave {
  const nameFromB = b.nameAt > a.nameAt;
  const blueprintFromB =
    a.blueprint === null
      ? b.blueprint !== null
      : b.blueprint !== null && b.blueprintAt > a.blueprintAt;
  const aSlotsAt = a.blueprintsAt ?? 0;
  const bSlotsAt = b.blueprintsAt ?? 0;
  const mergedSlots: Record<string, Blueprint> = {
    ...(bSlotsAt > aSlotsAt ? a.blueprints : b.blueprints),
    ...(bSlotsAt > aSlotsAt ? b.blueprints : a.blueprints),
  };
  const aBiomeAt = a.citadelBiomeAt ?? 0;
  const bBiomeAt = b.citadelBiomeAt ?? 0;
  const biomeFromB = bBiomeAt > aBiomeAt;
  const aMasteryAt = a.masteryAt ?? 0;
  const bMasteryAt = b.masteryAt ?? 0;
  return {
    name: nameFromB ? b.name : a.name,
    nameAt: nameFromB ? b.nameAt : a.nameAt,
    blueprint: blueprintFromB ? b.blueprint : a.blueprint,
    blueprintAt: blueprintFromB ? b.blueprintAt : a.blueprintAt,
    blueprints: mergedSlots,
    blueprintsAt: Math.max(aSlotsAt, bSlotsAt),
    record: mergeRecords(a.record, b.record),
    recordAt: Math.max(a.recordAt, b.recordAt),
    citadelBiome: biomeFromB ? biomeOfSave(b) : biomeOfSave(a),
    citadelBiomeAt: biomeFromB ? bBiomeAt : aBiomeAt,
    campaign: mergeCampaign(campaignOfSave(a), campaignOfSave(b)),
    campaignAt: Math.max(a.campaignAt ?? 0, b.campaignAt ?? 0),
    mastery: mergeMastery(masteryOfSave(a), aMasteryAt, masteryOfSave(b), bMasteryAt),
    masteryAt: Math.max(aMasteryAt, bMasteryAt),
    quests: mergeQuests(a.quests ?? emptyQuests(), b.quests ?? emptyQuests()),
    questsAt: Math.max(a.questsAt ?? 0, b.questsAt ?? 0),
    history: mergeHistory(a.history ?? [], b.history ?? []),
    historyAt: Math.max(a.historyAt ?? 0, b.historyAt ?? 0),
  };
}

/**
 * What a browser that was never signed in brings to an account it signs in
 * to. The account is what the Warden has on every machine, so it wins wherever
 * it holds something, and the browser fills in what the account lacks. Campaign
 * stars, quests, match history, and Paragon Mastery always keep the best progress from both.
 */
export function adoptAccount(
  browser: WardenSave,
  account: WardenSave,
): { save: WardenSave; setAside: Blueprint | null } {
  const keepName = account.nameAt === 0 && browser.nameAt > 0;
  const keepBlueprint = account.blueprint === null && browser.blueprint !== null;
  const keepBiome = (account.citadelBiomeAt ?? 0) === 0 && (browser.citadelBiomeAt ?? 0) > 0;
  const setAside =
    account.blueprint !== null &&
    browser.blueprint !== null &&
    !sameBlueprint(account.blueprint, browser.blueprint)
      ? browser.blueprint
      : null;
  const mergedSlots: Record<string, Blueprint> = {
    ...(browser.blueprints ?? {}),
    ...(account.blueprints ?? {}),
  };
  return {
    save: {
      name: keepName ? browser.name : account.name,
      nameAt: keepName ? browser.nameAt : account.nameAt,
      blueprint: keepBlueprint ? browser.blueprint : account.blueprint,
      blueprintAt: keepBlueprint ? browser.blueprintAt : account.blueprintAt,
      blueprints: mergedSlots,
      blueprintsAt: Math.max(browser.blueprintsAt ?? 0, account.blueprintsAt ?? 0),
      record: addRecords(browser.record, account.record),
      recordAt: Math.max(browser.recordAt, account.recordAt),
      citadelBiome: keepBiome ? biomeOfSave(browser) : biomeOfSave(account),
      citadelBiomeAt: keepBiome ? (browser.citadelBiomeAt ?? 0) : (account.citadelBiomeAt ?? 0),
      campaign: mergeCampaign(campaignOfSave(browser), campaignOfSave(account)),
      campaignAt: Math.max(browser.campaignAt ?? 0, account.campaignAt ?? 0),
      mastery: mergeMastery(
        masteryOfSave(browser),
        browser.masteryAt ?? 0,
        masteryOfSave(account),
        account.masteryAt ?? 0,
      ),
      masteryAt: Math.max(browser.masteryAt ?? 0, account.masteryAt ?? 0),
      quests: mergeQuests(browser.quests ?? emptyQuests(), account.quests ?? emptyQuests()),
      questsAt: Math.max(browser.questsAt ?? 0, account.questsAt ?? 0),
      history: mergeHistory(browser.history ?? [], account.history ?? []),
      historyAt: Math.max(browser.historyAt ?? 0, account.historyAt ?? 0),
    },
    setAside,
  };
}
