/**
 * The Warden's account: their name, their stronghold blueprint and their
 * record, kept in this browser and, once they sign in, in the cloud.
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
import type { KeyValueStore } from '../game/settings.ts';
import type { MatchOverModel } from '../ui/match-over.ts';
import { CloudError, failureOf, type Cloud, type CloudFailure, type CloudUser } from './cloud.ts';
import { withMatch, type WardenRecord } from './record.ts';
import {
  adoptAccount,
  cleanName,
  mergeSaves,
  sameBlueprint,
  sameSave,
  sanitiseSave,
  sanitiseSaveAround,
  saveToPlain,
  SAVE_VERSION,
  versionOf,
  type WardenSave,
  DEFAULT_NAME,
} from './save.ts';
import { sanitiseStandings, type LiveStandings } from './standings.ts';

const STORAGE_KEY = ACCOUNT_STORAGE_KEY;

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
    // Migrate any pre-account blueprint key into the unified account save.
    if (options.store?.getItem(LEGACY_BLUEPRINT_KEY) !== null && blueprint !== null) {
      this.#writeLocal();
    }
  }

  /** Who hears about changes. The game, once it exists. */
  listen(listener: AccountListener): void {
    this.#listener = listener;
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
    };
  }

  // What the game tells the account

  /** The player saved a blueprint. Returns false when the browser refused storage. */
  blueprintSaved(blueprint: Blueprint): boolean {
    this.#save = { ...this.#save, blueprint, blueprintAt: this.#now() };
    return this.#changed();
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
    return true;
  }

  /** A match was played to the end. */
  matchEnded(over: MatchOverModel): void {
    this.#save = {
      ...this.#save,
      record: withMatch(this.#save.record, over),
      recordAt: this.#now(),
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

  // Signing in and out

  async signInWithGoogle(): Promise<void> {
    if (this.#openCloud === null || this.#busy) return;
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
  }

  async signOut(): Promise<void> {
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
  }

  /** Forgets the sentence about what just happened. */
  clearNotice(): void {
    this.#notice = null;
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
    try {
      const cloud = await this.#connect();
      if (this.#user === null) await this.#setUser(await cloud.signInAsGuest());
      return await cloud.idToken();
    } catch {
      return null;
    }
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
    const same = user?.uid === this.#user?.uid;
    this.#user = user;
    if (user === null) {
      this.#keeping = 'browser';
      this.#standings = null;
      if (this.#wasSignedIn) {
        this.#wasSignedIn = false;
        this.#writeLocal();
      }
      this.#listener?.onChange();
      return Promise.resolve();
    }
    if (!same || this.#keeping !== 'account') this.#syncSoon();
    this.#listener?.onChange();
    return this.#queue;
  }

  /** After a change: writes the browser's copy, and sends it on when signed in. */
  #changed(): boolean {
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
      // This browser's copy belongs to another account. It is not handed on.
      merged = theirs;
      this.#setAside = before !== null && !sameBlueprint(before, theirs.blueprint) ? before : null;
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
    if (!user.guest && cloud.loadStandings !== undefined) {
      try {
        const rawStandings = await cloud.loadStandings(user.uid);
        if (this.#user?.uid === user.uid) this.#standings = sanitiseStandings(rawStandings);
      } catch {
        // Standings are optional; a read failure must not block the Warden's save.
      }
    } else {
      this.#standings = null;
    }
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
