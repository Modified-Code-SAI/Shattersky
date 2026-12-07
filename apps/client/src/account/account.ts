/**
 * The Warden's account: their name, their stronghold blueprint, Home Citadel
 * biome, Sky-Conquest campaign progress, Paragon Mastery, and record, kept in
 * this browser and, once they sign in, in the cloud.
 *
 * The browser's copy always comes first. Every change is written there at
 * once, so the game never waits for the network and plays the same with none.
 * Signed in, each change is then brought together with the account's copy and
 * written back, which is also how a change made on another computer arrives.
 *
 * The online service is only loaded when a player signs in, or was signed in
 * the last time they played.
 */
import type { DataIndex } from '@shattersky/data';
import {
  ACCOUNT_STORAGE_KEY,
  LEGACY_BLUEPRINT_KEY,
  loadBlueprint,
  sanitiseBlueprint,
  type Blueprint,
} from '../game/blueprint.ts';
import {
  emptyCampaignProgress,
  recordMissionStars,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  PARAGON_SKINS,
  awardMasteryXp,
  emptyMasteryProgress,
  equipParagonSkin,
  rankForXp,
  totalMasteryRank,
  type MasteryProgress,
} from '../game/mastery.ts';
import type { ParagonId } from '../game/paragons.ts';
import {
  advanceQuestsFromMatch,
  appendHistory,
  emptyQuests,
  questViews,
  type MatchHistoryEntry,
  type QuestProgressView,
  type QuestState,
} from '../game/quests.ts';
import type { KeyValueStore } from '../game/settings.ts';
import type { BiomeId } from '../render/biomes.ts';
import type { MatchOverModel } from '../ui/match-over.ts';
import { CloudError, failureOf, type Cloud, type CloudFailure, type CloudUser } from './cloud.ts';
import {
  cleanStrongholdTitle,
  mergeLeaderboard,
  mergeStrongholds,
  sanitiseLeaderboardEntry,
  sanitiseStronghold,
  showcaseStrongholds,
  type CommunityModel,
  type LeaderboardEntry,
  type SharedStronghold,
} from './community.ts';
import { withMatch, type WardenRecord } from './record.ts';
import {
  adoptAccount,
  cleanName,
  DEFAULT_CITADEL_BIOME,
  DEFAULT_NAME,
  mergeSaves,
  sameBlueprint,
  sameSave,
  sanitiseSave,
  sanitiseSaveAround,
  saveToPlain,
  SAVE_VERSION,
  versionOf,
  type WardenSave,
} from './save.ts';
import { sanitiseStandings, type LiveStandings } from './standings.ts';

const STORAGE_KEY = ACCOUNT_STORAGE_KEY;
const OWN_STRONGHOLD_KEY = 'shattersky.publishedStronghold.v1';

/** Where the Warden's save is kept right now. */
export type Keeping =
  /** In this browser only: nobody is signed in. */
  | 'browser'
  /** In the account, and it is up to date. */
  | 'account'
  /** In this browser, and on its way to the account. */
  | 'saving'
  /** In this browser. The account could not be reached, and gets it at the next try. */
  | 'waiting';

/** What the interface shows of the account. */
export interface AccountModel {
  /** False where no online service is set up: the account lives in this browser alone. */
  readonly online: boolean;
  /** True while a sign-in or a sign-out is under way. */
  readonly busy: boolean;
  /** The Warden's name. */
  readonly name: string;
  /** True when signed in with a sign-in that works on any computer. A guest is not. */
  readonly signedIn: boolean;
  /** The name the sign-in carries, where it has one. */
  readonly signedInAs: string | null;
  readonly keeping: Keeping;
  /** One sentence about what just happened, or null. */
  readonly notice: string | null;
  readonly record: WardenRecord;
  /** True when a blueprint is saved. */
  readonly hasBlueprint: boolean;
  /**
   * True when this browser's own blueprint was put aside for the account's,
   * and can be brought back.
   */
  readonly hasSetAside: boolean;
  /** Live multiplayer standings from the match server, when signed in and ranked. */
  readonly standings?: LiveStandings;
  /** Persistent Warden quests progress. */
  readonly quests?: readonly QuestProgressView[];
  /** Recent completed match history. */
  readonly history?: readonly MatchHistoryEntry[];
}

export interface AccountListener {
  /** Something the interface shows has changed. */
  onChange(): void;
  /** The account brought a blueprint that is not the one the game has in hand. */
  onBlueprint(blueprint: Blueprint | null): void;
}

export interface AccountOptions {
  /** Where the browser's copy is kept. Null when the browser refuses storage. */
  readonly store: KeyValueStore | null;
  readonly data: DataIndex;
  /** Opens the online service. Null where none is set up. */
  readonly openCloud: (() => Promise<Cloud>) | null;
  /** The time, in milliseconds since 1970. */
  readonly now: () => number;
}

const FAILURES: Record<CloudFailure, string> = {
  cancelled: 'The sign-in window was closed before it finished.',
  blocked: 'Your browser blocked the sign-in window. Allow pop-ups for this page, then try again.',
  unreachable:
    'Your account could not be reached. Everything is still saved in this browser, and goes to your account at the next try.',
  refused:
    'Your account would not take the save. Everything is still saved in this browser. Reloading the page may help.',
};

export class Account {
  readonly #store: KeyValueStore | null;
  readonly #data: DataIndex;
  readonly #openCloud: (() => Promise<Cloud>) | null;
  readonly #now: () => number;
  #listener: AccountListener | null = null;

  #save: WardenSave;
  /** The account this browser's copy was last brought together with. Null when never. */
  #owner: string | null = null;
  /** True when a player was signed in the last time the game ran here. */
  #wasSignedIn = false;
  #setAside: Blueprint | null = null;

  #cloud: Cloud | null = null;
  #opening: Promise<Cloud> | null = null;
  #user: CloudUser | null = null;
  #standings: LiveStandings | null = null;
  #busy = false;
  #keeping: Keeping = 'browser';
  #notice: string | null = null;
  /** The work with the cloud, one piece after another. */
  #queue: Promise<void> = Promise.resolve();
  #syncWaiting = false;

  /** Community Strongholds & Global Leaderboard cached state. */
  #ownStronghold: SharedStronghold | null = null;
  #pendingStrongholdPublish = false;
  #cloudStrongholds: SharedStronghold[] = [];
  #cloudLeaderboard: LeaderboardEntry[] = [];
  #communityLoading = false;
  #communityPublishing = false;
  #communityNotice: string | null = null;
  #communityCache: CommunityModel | null = null;
  /** Serializes interactive auth mutations (Google sign-in, guest sign-in, sign-out). */
  #authQueue: Promise<void> = Promise.resolve();

  constructor(options: AccountOptions) {
    this.#store = options.store;
    this.#data = options.data;
    this.#openCloud = options.openCloud;
    this.#now = options.now;

    let saved: Record<string, unknown> = {};
    try {
      const text = options.store?.getItem(STORAGE_KEY) ?? null;
      const parsed = text === null ? null : (JSON.parse(text) as unknown);
      if (typeof parsed === 'object' && parsed !== null) saved = parsed as Record<string, unknown>;
    } catch {
      // A damaged save is an empty one.
    }
    const blueprint =
      'blueprint' in saved
        ? sanitiseBlueprint(saved.blueprint, options.data)
        : loadBlueprint(options.store, options.data);
    this.#save = sanitiseSaveAround(saved, blueprint);
    if (typeof saved.owner === 'string' && saved.owner !== '') this.#owner = saved.owner;
    this.#wasSignedIn = saved.signedIn === true;
    this.#setAside = sanitiseBlueprint(saved.setAside, options.data);
    // Load any previously published Home Citadel stored locally.
    try {
      const ownText = options.store?.getItem(OWN_STRONGHOLD_KEY) ?? null;
      if (ownText !== null) {
        this.#ownStronghold = sanitiseStronghold(JSON.parse(ownText), options.data);
      }
    } catch {
      // Ignore damaged local stronghold cache.
    }
    // Migrate any pre-account blueprint key into the unified account save.
    if ((options.store?.getItem(LEGACY_BLUEPRINT_KEY) ?? null) !== null && blueprint !== null) {
      this.#writeLocal();
    }
  }

  /** Who hears about changes. Returns an unsubscribe handle. */
  listen(listener: AccountListener): () => void {
    this.#listener = listener;
    return () => {
      if (this.#listener === listener) this.#listener = null;
    };
  }

  /**
   * Picks the account up where the player left it: signed in last time, they
   * are signed in again without being asked. Signed out, nothing is loaded.
   */
  start(): void {
    if (this.#openCloud === null || !this.#wasSignedIn) return;
    this.#keeping = 'saving';
    this.#connect().catch((error: unknown) => this.#failed(error));
  }

  get blueprint(): Blueprint | null {
    return this.#save.blueprint;
  }

  get name(): string {
    return this.#save.name;
  }

  get citadelBiome(): BiomeId {
    return this.#save.citadelBiome ?? DEFAULT_CITADEL_BIOME;
  }

  get campaign(): CampaignProgress {
    return this.#save.campaign ?? emptyCampaignProgress();
  }

  get mastery(): MasteryProgress {
    return this.#save.mastery ?? emptyMasteryProgress();
  }

  /** The name the Warden chose, or null while they still go by the one everybody starts with. */
  get chosenName(): string | null {
    const save = this.#save;
    return save.nameAt > 0 || save.name !== DEFAULT_NAME ? save.name : null;
  }

  model(): AccountModel {
    return {
      online: this.#openCloud !== null,
      busy: this.#busy,
      name: this.#save.name,
      signedIn: this.#user !== null && !this.#user.guest,
      signedInAs: this.#user?.name ?? null,
      // A guest's account lives in this browser alone, so that is what the player is told.
      keeping: this.#user?.guest === true ? 'browser' : this.#keeping,
      notice: this.#notice,
      record: this.#save.record,
      hasBlueprint: this.#save.blueprint !== null,
      hasSetAside: this.#setAside !== null,
      ...(this.#standings === null ? {} : { standings: this.#standings }),
      quests: this.questViews,
      history: this.history,
    };
  }

  communityModel(): CommunityModel {
    if (this.#communityCache !== null) return this.#communityCache;
    const localEntry: LeaderboardEntry = {
      uid: this.#user?.uid ?? 'local-warden',
      name: this.#save.name,
      campaignStars: totalCampaignStars(this.campaign),
      masteryRank: totalMasteryRank(this.mastery),
      wins: this.#save.record.won,
      renown: this.#standings?.renown ?? this.#save.record.sigils,
      citadelBiome: this.citadelBiome,
      updatedAt: this.#now(),
      local: true,
    };
    this.#communityCache = {
      loading: this.#communityLoading,
      publishing: this.#communityPublishing,
      strongholds: mergeStrongholds(
        this.#cloudStrongholds,
        this.#ownStronghold,
        showcaseStrongholds(this.#data),
      ),
      leaderboard: mergeLeaderboard(this.#cloudLeaderboard, localEntry),
      notice: this.#communityNotice,
    };
    return this.#communityCache;
  }

  #invalidateCommunity(): void {
    this.#communityCache = null;
  }

  // What the game tells the account

  /** The player saved a blueprint. Returns false when the browser refused storage. */
  blueprintSaved(blueprint: Blueprint): boolean {
    this.#save = { ...this.#save, blueprint, blueprintAt: this.#now() };
    return this.#changed();
  }

  /** Changes the Home Citadel's sky biome and persists it. */
  setCitadelBiome(biome: BiomeId): void {
    if (this.citadelBiome === biome) return;
    this.#save = { ...this.#save, citadelBiome: biome, citadelBiomeAt: this.#now() };
    this.#changed();
    this.#syncLeaderboardIfSignedIn();
  }

  /** Records the Sigil star rating earned on a Sky-Conquest campaign mission. */
  recordCampaignResult(
    missionId: string,
    stars: number,
  ): { readonly previous: number; readonly best: number; readonly improved: boolean } {
    const previous = this.campaign.stars[missionId] ?? 0;
    const next = recordMissionStars(this.campaign, missionId, stars);
    const best = next.stars[missionId] ?? 0;
    const improved = best > previous;
    if (improved) {
      this.#save = { ...this.#save, campaign: next, campaignAt: this.#now() };
      this.#changed();
      this.#syncLeaderboardIfSignedIn();
    }
    return { previous, best, improved };
  }

  /** Grants Mastery XP to the active Paragon and reports rank-ups or newly unlocked skins. */
  awardParagonXp(
    paragon: ParagonId,
    deltaXp: number,
  ): { readonly rank: number; readonly rankedUp: boolean; readonly unlockedSkin: string | null } {
    const oldRank = rankForXp(this.mastery.xp[paragon] ?? 0);
    const result = awardMasteryXp(this.mastery, paragon, deltaXp);
    if (deltaXp > 0) {
      this.#save = { ...this.#save, mastery: result.next, masteryAt: this.#now() };
      this.#changed();
      if (result.rankedUp) this.#syncLeaderboardIfSignedIn();
    }
    const newlyUnlocked = PARAGON_SKINS[paragon].find(
      (skin) => skin.unlockRank > oldRank && skin.unlockRank <= result.newRank,
    );
    return {
      rank: result.newRank,
      rankedUp: result.rankedUp,
      unlockedSkin: newlyUnlocked?.name ?? null,
    };
  }

  /** Equips an unlocked 3D Crest Skin for a Paragon. */
  equipParagonSkin(paragon: ParagonId, skinId: string): boolean {
    const next = equipParagonSkin(this.mastery, paragon, skinId);
    if (next === this.mastery) return false;
    this.#save = { ...this.#save, mastery: next, masteryAt: this.#now() };
    this.#changed();
    return true;
  }

  /** The player typed a new name. Returns false when nothing usable was typed. */
  rename(typed: string): boolean {
    const name = cleanName(typed);
    if (name === null) {
      this.#notice = 'A name needs at least one letter.';
      this.#listener?.onChange();
      return false;
    }
    if (name === this.#save.name) return true;
    this.#save = { ...this.#save, name, nameAt: this.#now() };
    this.#notice = null;
    this.#changed();
    this.#syncLeaderboardIfSignedIn();
    return true;
  }

  /** Up to 5 per-tier saved blueprints (`tier1`..`tier5`). */
  get blueprintSlots(): Readonly<Record<string, Blueprint>> {
    return this.#save.blueprints ?? {};
  }

  /** Saves a blueprint into one of the 5 tier slots (`tier1`..`tier5`) and sets it active. */
  saveBlueprintSlot(tier: number, blueprint: Blueprint): boolean {
    const clamped = Math.max(1, Math.min(5, Math.floor(tier)));
    const key = `tier${clamped}`;
    const nextSlots = { ...(this.#save.blueprints ?? {}), [key]: blueprint };
    const now = this.#now();
    this.#save = {
      ...this.#save,
      blueprint,
      blueprintAt: now,
      blueprints: nextSlots,
      blueprintsAt: now,
    };
    return this.#changed();
  }

  /** Returns the saved blueprint for `tier` (1..5), or null if empty. */
  blueprintSlot(tier: number): Blueprint | null {
    const clamped = Math.max(1, Math.min(5, Math.floor(tier)));
    return this.#save.blueprints?.[`tier${clamped}`] ?? null;
  }

  get quests(): QuestState {
    return this.#save.quests ?? emptyQuests();
  }

  get questViews(): readonly QuestProgressView[] {
    return questViews(this.quests);
  }

  get history(): readonly MatchHistoryEntry[] {
    return this.#save.history ?? [];
  }

  /** Exports the Warden's local save as formatted JSON for GDPR data portability. */
  exportSaveJson(): string {
    return JSON.stringify(saveToPlain(this.#save), null, 2);
  }

  /** Deletes local and cloud save data and unpublishes any shared stronghold. */
  async deleteAccountData(): Promise<void> {
    const uid = this.#user?.uid ?? null;
    try {
      if (uid !== null && this.#cloud !== null) {
        if (this.#cloud.deleteStronghold !== undefined) {
          await this.#cloud.deleteStronghold(uid).catch(() => undefined);
        }
        if (this.#cloud.deleteSave !== undefined) {
          await this.#cloud.deleteSave(uid).catch(() => undefined);
        }
      }
    } finally {
      this.#ownStronghold = null;
      this.#writeOwnStronghold(null);
      this.#setAside = null;
      this.#save = {
        name: DEFAULT_NAME,
        nameAt: 0,
        blueprint: null,
        blueprintAt: 0,
        blueprints: {},
        blueprintsAt: 0,
        record: { matches: 0, won: 0, raids: 0, sigils: 0, destroyed: 0, cleanDefenses: 0 },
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
      try {
        this.#store?.removeItem(STORAGE_KEY);
        this.#store?.removeItem(LEGACY_BLUEPRINT_KEY);
      } catch {
        // Ignore storage errors.
      }
      this.#notice = 'Your local and cloud Warden save data has been cleared.';
      this.#invalidateCommunity();
      this.#listener?.onBlueprint(null);
      this.#listener?.onChange();
    }
  }

  /** A match was played to the end. Advances record, quests, and match history. */
  matchEnded(over: MatchOverModel, mode = 'Skirmish', paragon: ParagonId = 'orrinVale'): void {
    const now = this.#now();
    const questResult = advanceQuestsFromMatch(this.quests, over);
    const nextHistory = appendHistory(this.history, over, mode, paragon, now);
    let nextMastery = this.mastery;
    let nextMasteryAt = this.#save.masteryAt ?? 0;
    if (questResult.bonusXp > 0) {
      nextMastery = awardMasteryXp(nextMastery, paragon, questResult.bonusXp).next;
      nextMasteryAt = now;
    }
    this.#save = {
      ...this.#save,
      record: withMatch(this.#save.record, over),
      recordAt: now,
      quests: questResult.next,
      questsAt: now,
      history: nextHistory,
      historyAt: now,
      mastery: nextMastery,
      masteryAt: nextMasteryAt,
    };
    this.#changed();
  }

  /** Swaps the blueprint in use with the one that was put aside at sign-in. */
  bringBackSetAside(): void {
    const back = this.#setAside;
    if (back === null) return;
    this.#setAside = this.#save.blueprint;
    this.#save = { ...this.#save, blueprint: back, blueprintAt: this.#now() };
    this.#notice = 'The stronghold this browser held is back. The other one is put aside.';
    this.#changed();
    this.#listener?.onBlueprint(back);
  }

  // Community Strongholds & Global Leaderboard

  async refreshCommunity(): Promise<void> {
    if (this.#communityLoading) return;
    this.#communityLoading = true;
    this.#communityNotice = null;
    this.#invalidateCommunity();
    this.#listener?.onChange();
    try {
      // Strongholds and leaderboards allow public bounded reads even when signed out.
      if (this.#openCloud !== null) {
        const cloud = this.#cloud ?? (await this.#connect());
        const [strongholdsResult, leaderboardResult] = await Promise.allSettled([
          cloud.listStrongholds !== undefined ? cloud.listStrongholds() : Promise.resolve([]),
          cloud.listLeaderboard !== undefined ? cloud.listLeaderboard() : Promise.resolve([]),
        ]);
        if (strongholdsResult.status === 'fulfilled') {
          this.#cloudStrongholds = strongholdsResult.value
            .map((item) => sanitiseStronghold(item.data, this.#data, item.id))
            .filter((item): item is SharedStronghold => item !== null);
        }
        if (leaderboardResult.status === 'fulfilled') {
          this.#cloudLeaderboard = leaderboardResult.value
            .map((item) => sanitiseLeaderboardEntry(item.data, item.id))
            .filter((item): item is LeaderboardEntry => item !== null);
        }
        if (strongholdsResult.status === 'rejected' && leaderboardResult.status === 'rejected') {
          this.#communityNotice = 'Showing local & curated showcase strongholds while offline.';
        } else if (
          strongholdsResult.status === 'rejected' ||
          leaderboardResult.status === 'rejected'
        ) {
          this.#communityNotice = 'Some cloud rankings could not be reached; showing cached data.';
        }
      }
    } catch {
      this.#communityNotice = 'Showing local & curated showcase strongholds while offline.';
    } finally {
      this.#communityLoading = false;
      this.#invalidateCommunity();
      this.#listener?.onChange();
    }
  }

  async publishStronghold(
    typedTitle: string,
    blueprint: Blueprint,
    biome: BiomeId,
    synergyCount: number,
  ): Promise<SharedStronghold | null> {
    const title = cleanStrongholdTitle(typedTitle);
    if (title === null) {
      this.#communityNotice = 'Give your stronghold a short title before publishing.';
      this.#invalidateCommunity();
      this.#listener?.onChange();
      return null;
    }
    if (blueprint.layout.length === 0) {
      this.#communityNotice =
        'Place at least one structure in your Home Citadel before publishing.';
      this.#invalidateCommunity();
      this.#listener?.onChange();
      return null;
    }
    const safeSynergies = Math.max(0, Math.min(100, Math.floor(synergyCount)));
    this.#communityPublishing = true;
    this.#communityNotice = null;
    this.#invalidateCommunity();
    this.#listener?.onChange();
    const uid = this.#user !== null && !this.#user.guest ? this.#user.uid : 'local-warden';
    const entry: SharedStronghold = {
      id: uid,
      ownerUid: uid,
      ownerName: this.#save.name,
      title,
      biome,
      tier: blueprint.tier,
      synergyCount: safeSynergies,
      layout: blueprint.layout,
      raids: this.#ownStronghold?.ownerUid === uid ? this.#ownStronghold.raids : 0,
      defenses: this.#ownStronghold?.ownerUid === uid ? this.#ownStronghold.defenses : 0,
      updatedAt: this.#now(),
      own: true,
    };
    this.#ownStronghold = entry;
    this.#writeOwnStronghold(entry);
    try {
      if (
        this.#cloud !== null &&
        this.#user !== null &&
        !this.#user.guest &&
        this.#cloud.publishStronghold !== undefined
      ) {
        await this.#cloud.publishStronghold(uid, this.#strongholdPayload(entry));
        this.#pendingStrongholdPublish = false;
        this.#communityNotice = `"${title}" is live in the Community Strongholds gallery!`;
      } else {
        this.#pendingStrongholdPublish = true;
        this.#communityNotice = `"${title}" saved to your Strongholds gallery. Sign in with Google to share it worldwide.`;
      }
    } catch {
      this.#pendingStrongholdPublish = true;
      this.#communityNotice = `"${title}" kept locally. Cloud publish will retry once your account is reachable.`;
    } finally {
      this.#communityPublishing = false;
      this.#invalidateCommunity();
      this.#listener?.onChange();
    }
    return entry;
  }

  /** Removes the Warden's published Community Stronghold locally and in the cloud. */
  async unpublishStronghold(): Promise<void> {
    const uid = this.#user !== null && !this.#user.guest ? this.#user.uid : null;
    this.#ownStronghold = null;
    this.#pendingStrongholdPublish = false;
    this.#writeOwnStronghold(null);
    if (uid !== null && this.#cloud?.deleteStronghold !== undefined) {
      try {
        await this.#cloud.deleteStronghold(uid);
        this.#cloudStrongholds = this.#cloudStrongholds.filter((s) => s.ownerUid !== uid);
        this.#communityNotice = 'Your published stronghold was removed from the gallery.';
      } catch {
        this.#communityNotice = 'Removed locally; cloud removal will sync when reachable.';
      }
    } else {
      this.#communityNotice = 'Your published stronghold was removed.';
    }
    this.#invalidateCommunity();
    this.#listener?.onChange();
  }

  #strongholdPayload(entry: SharedStronghold): Record<string, unknown> {
    return {
      ownerUid: entry.ownerUid,
      ownerName: entry.ownerName,
      title: entry.title,
      biome: entry.biome,
      tier: entry.tier,
      synergyCount: entry.synergyCount,
      layout: entry.layout.map((piece) => ({
        type: piece.type,
        tile: { tx: piece.tile.tx, ty: piece.tile.ty },
        facing: piece.facing,
        level: piece.level,
        ...(piece.mode === undefined ? {} : { mode: piece.mode }),
      })),
      raids: entry.raids,
      defenses: entry.defenses,
    };
  }

  #writeOwnStronghold(entry: SharedStronghold | null): void {
    try {
      if (entry === null) this.#store?.removeItem(OWN_STRONGHOLD_KEY);
      else this.#store?.setItem(OWN_STRONGHOLD_KEY, JSON.stringify(entry));
    } catch {
      // Ignore storage quota errors.
    }
  }

  #syncLeaderboardIfSignedIn(): void {
    // Global leaderboard writes are server-authoritative (match server Admin SDK only);
    // local player stats are blended client-side in `mergeLeaderboard` without writing directly.
    this.#invalidateCommunity();
  }

  // Signing in and out

  #serializeAuth<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#authQueue.then(work, work);
    this.#authQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async signInWithGoogle(): Promise<void> {
    if (this.#openCloud === null || this.#busy) return;
    await this.#serializeAuth(async () => {
      if (this.#busy) return;
      this.#busy = true;
      this.#notice = null;
      this.#listener?.onChange();
      try {
        const cloud = await this.#connect();
        await this.#setUser(await cloud.signInWithGoogle());
      } catch (error) {
        this.#failed(error);
      } finally {
        this.#busy = false;
        this.#listener?.onChange();
      }
    });
  }

  async signOut(): Promise<void> {
    if (this.#cloud === null || this.#busy) return;
    await this.#serializeAuth(async () => {
      if (this.#cloud === null || this.#busy) return;
      this.#busy = true;
      this.#listener?.onChange();
      try {
        // What is on its way to the account gets there first.
        await this.#queue;
        await this.#cloud.signOut();
        await this.#setUser(null);
        this.#notice = 'Signed out. Your stronghold stays saved in this browser.';
      } catch (error) {
        this.#failed(error);
      } finally {
        this.#busy = false;
        this.#listener?.onChange();
      }
    });
  }

  /** Forgets the sentence about what just happened. */
  clearNotice(): void {
    if (this.#notice === null) return;
    this.#notice = null;
    this.#listener?.onChange();
  }

  /** Tries again to reach the account, after a failure. */
  retry(): void {
    if (this.#openCloud === null) return;
    this.#notice = null;
    if (this.#user !== null) this.#syncSoon();
    else if (this.#wasSignedIn) this.start();
    this.#listener?.onChange();
  }

  /**
   * Proof of who this player is, for the match server. A player who is not
   * signed in is signed in as a guest first. Null where no online service is
   * set up, or it cannot be reached.
   */
  async idToken(): Promise<string | null> {
    if (this.#openCloud === null) return null;
    return this.#serializeAuth(async () => {
      try {
        const cloud = await this.#connect();
        if (this.#user === null) await this.#setUser(await cloud.signInAsGuest());
        return await cloud.idToken();
      } catch {
        return null;
      }
    });
  }

  /**
   * Proof of who this player is when already signed in with Google. Returns
   * null synchronously without opening the online service while signed out.
   */
  signedInToken(): Promise<string | null> | null {
    if (this.#cloud === null || this.#user === null || this.#user.guest) return null;
    return this.#cloud.idToken().catch(() => null);
  }

  /** The id the online service gave this player. Null while nobody is signed in. */
  get uid(): string | null {
    return this.#user?.uid ?? null;
  }

  /** Resolves when everything on its way to the account has got there, or failed. */
  settled(): Promise<void> {
    return this.#queue;
  }

  // The inside

  /** Opens the online service, once, and waits until it knows who is signed in. */
  #connect(): Promise<Cloud> {
    const open = this.#openCloud;
    if (open === null) return Promise.reject(new CloudError('unreachable', 'No online service.'));
    this.#opening ??= open()
      .then(
        (cloud) =>
          new Promise<Cloud>((resolve) => {
            this.#cloud = cloud;
            cloud.watch((user) => {
              void this.#setUser(user);
              resolve(cloud);
            });
          }),
      )
      .catch((error: unknown) => {
        // The next sign-in tries afresh.
        this.#opening = null;
        throw error;
      });
    return this.#opening;
  }

  /** Takes in who is signed in now. Resolves when their save has been brought together. */
  #setUser(user: CloudUser | null): Promise<void> {
    const same = user?.uid === this.#user?.uid && user?.guest === this.#user?.guest;
    this.#user = user;
    this.#invalidateCommunity();
    if (user === null) {
      this.#keeping = 'browser';
      this.#standings = null;
      if (this.#ownStronghold !== null && this.#ownStronghold.ownerUid !== 'local-warden') {
        this.#ownStronghold = null;
        this.#pendingStrongholdPublish = false;
        this.#writeOwnStronghold(null);
      }
      if (this.#wasSignedIn) {
        this.#wasSignedIn = false;
        this.#writeLocal();
      }
      this.#listener?.onChange();
      return Promise.resolve();
    }
    if (
      !user.guest &&
      this.#ownStronghold !== null &&
      this.#ownStronghold.ownerUid !== 'local-warden' &&
      this.#ownStronghold.ownerUid !== user.uid
    ) {
      this.#ownStronghold = null;
      this.#pendingStrongholdPublish = false;
      this.#writeOwnStronghold(null);
    }
    if (!same || this.#keeping !== 'account') this.#syncSoon();
    this.#listener?.onChange();
    return this.#queue;
  }

  /** After a change: writes the browser's copy, and sends it on when signed in. */
  #changed(): boolean {
    this.#invalidateCommunity();
    const wrote = this.#writeLocal();
    if (this.#user !== null) this.#syncSoon();
    this.#listener?.onChange();
    return wrote;
  }

  /** Queues one meeting of the browser's copy and the account's. Several asked for at once are one. */
  #syncSoon(): void {
    this.#keeping = 'saving';
    if (this.#syncWaiting) return;
    this.#syncWaiting = true;
    this.#queue = this.#queue.then(async () => {
      this.#syncWaiting = false;
      try {
        await this.#sync();
      } catch (error) {
        this.#failed(error);
      }
      this.#listener?.onChange();
    });
  }

  /**
   * Brings the browser's copy and the account's together and writes the
   * result to both. Reading before every write is what lets two computers
   * signed in at once each keep what the other saved.
   */
  async #sync(): Promise<void> {
    const cloud = this.#cloud;
    const user = this.#user;
    if (cloud === null || user === null) return;

    const written = await cloud.load(user.uid);
    if (this.#user?.uid !== user.uid) return;
    if (versionOf(written) > SAVE_VERSION) {
      throw new CloudError('refused', 'The account was saved by a newer build of the game.');
    }
    const theirs = sanitiseSave(written, this.#data);
    const before = this.#save.blueprint;

    let merged: WardenSave;
    if (this.#owner === user.uid) {
      merged = mergeSaves(this.#save, theirs);
      if (!sameBlueprint(before, merged.blueprint)) {
        this.#notice = 'Loaded the stronghold you saved on another computer.';
      }
    } else if (this.#owner === null) {
      const adopted = adoptAccount(this.#save, theirs);
      merged = adopted.save;
      if (adopted.setAside !== null) {
        this.#setAside = adopted.setAside;
        this.#notice =
          "Your account's stronghold is loaded. The one this browser held is put aside, and you can bring it back.";
      } else if (written === null) {
        this.#notice =
          before === null
            ? 'Signed in. Your stronghold will be saved to your account.'
            : 'Signed in. Your stronghold is now saved to your account.';
      } else {
        this.#notice = 'Signed in. Your account is loaded.';
      }
    } else {
      // This browser's copy belongs to another account. Neither its save nor its blueprint is handed on.
      merged = theirs;
      this.#setAside = null;
      if (this.#ownStronghold !== null && this.#ownStronghold.ownerUid !== user.uid) {
        this.#ownStronghold = null;
        this.#pendingStrongholdPublish = false;
        this.#writeOwnStronghold(null);
      }
      this.#notice = 'Signed in. Your account is loaded.';
    }

    this.#save = merged;
    this.#owner = user.uid;
    this.#wasSignedIn = true;
    this.#writeLocal();
    if (!sameBlueprint(before, merged.blueprint)) this.#listener?.onBlueprint(merged.blueprint);

    if (written === null || !sameSave(merged, theirs)) {
      await cloud.save(user.uid, saveToPlain(merged));
    }
    if (!user.guest) {
      // Reconcile any offline stronghold published as 'local-warden' to this Google UID and retry cloud publish.
      if (this.#ownStronghold?.ownerUid === 'local-warden') {
        const reconciled: SharedStronghold = {
          ...this.#ownStronghold,
          id: user.uid,
          ownerUid: user.uid,
          ownerName: this.#save.name,
          raids: 0,
          defenses: 0,
          updatedAt: this.#now(),
        };
        this.#ownStronghold = reconciled;
        this.#pendingStrongholdPublish = true;
        this.#writeOwnStronghold(reconciled);
      }
      if (
        this.#pendingStrongholdPublish &&
        this.#ownStronghold !== null &&
        this.#ownStronghold.ownerUid === user.uid &&
        cloud.publishStronghold !== undefined
      ) {
        try {
          await cloud.publishStronghold(user.uid, this.#strongholdPayload(this.#ownStronghold));
          this.#pendingStrongholdPublish = false;
        } catch {
          // Keep #pendingStrongholdPublish true so a later sync retries it.
        }
      }
      if (cloud.loadStandings !== undefined) {
        try {
          const rawStandings = await cloud.loadStandings(user.uid);
          if (this.#user?.uid === user.uid) this.#standings = sanitiseStandings(rawStandings);
        } catch {
          // Standings are optional; a read failure must not block the Warden's save.
        }
      }
    } else {
      this.#standings = null;
    }
    this.#invalidateCommunity();
    this.#syncLeaderboardIfSignedIn();
    // A change made while that was on its way has queued the next meeting already.
    if (!this.#syncWaiting) this.#keeping = 'account';
  }

  #failed(error: unknown): void {
    const failure = failureOf(error);
    this.#notice = FAILURES[failure];
    if (failure === 'unreachable' || failure === 'refused') {
      this.#keeping =
        this.#user !== null || this.#wasSignedIn
          ? 'waiting'
          : this.#keeping === 'saving'
            ? 'browser'
            : this.#keeping;
    }
    this.#listener?.onChange();
  }

  /** Writes the browser's unified copy, including the stronghold blueprint. */
  #writeLocal(): boolean {
    if (this.#store === null) return false;
    try {
      this.#store.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...saveToPlain(this.#save),
          owner: this.#owner,
          signedIn: this.#wasSignedIn,
          setAside:
            this.#setAside === null
              ? null
              : saveToPlain({ ...this.#save, blueprint: this.#setAside }).blueprint,
        }),
      );
      this.#store.removeItem(LEGACY_BLUEPRINT_KEY);
      return true;
    } catch {
      // Private windows and full disks refuse to save. The game carries on.
      return false;
    }
  }
}
