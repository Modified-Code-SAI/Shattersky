/**
 * A stand-in for the online service that needs no network: it keeps who is
 * signed in, and every Warden's saved document, in a key-value store.
 *
 * The tests use it, and so does the page when its address has
 * `?cloud=stand-in`, which is how the browser tests sign in without a Google
 * account. Give two games the same `cloud` store and a `session` store each,
 * and they behave as two computers that share one online service.
 */
import type { KeyValueStore } from '../game/settings.ts';
import { CloudError, type Cloud, type CloudUser } from './cloud.ts';

const SESSION_KEY = 'shattersky.stand-in.session';
const WARDENS_KEY = 'shattersky.stand-in.wardens';
export const STANDINGS_KEY = 'shattersky.stand-in.standings';

/** The one Warden the stand-in's sign-in window "chooses". */
export const STAND_IN_USER: CloudUser = {
  uid: 'stand-in-warden',
  name: 'Stand-in Warden',
  guest: false,
};

export interface StandInOptions {
  /** Who is signed in on this computer. */
  readonly session: KeyValueStore;
  /** The saved documents, as the service holds them. */
  readonly cloud: KeyValueStore;
  /** Who the sign-in window signs in. The stand-in's own Warden when left out. */
  readonly user?: CloudUser;
}

export interface StandIn extends Cloud {
  /** Set to make every request fail the way a lost connection does. */
  down: boolean;
  /** How many times a document was written, for tests that count them. */
  readonly writes: number;
}

function read<T>(store: KeyValueStore, key: string, fallback: T): T {
  try {
    const text = store.getItem(key);
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
}

export function openStandIn(options: StandInOptions): StandIn {
  const { session, cloud } = options;
  const listeners = new Set<(user: CloudUser | null) => void>();
  let writes = 0;

  const current = (): CloudUser | null => read<CloudUser | null>(session, SESSION_KEY, null);
  const become = (user: CloudUser | null): void => {
    if (user === null) session.removeItem(SESSION_KEY);
    else session.setItem(SESSION_KEY, JSON.stringify(user));
    for (const listener of listeners) listener(user);
  };
  const reach = (): void => {
    if (standIn.down) throw new CloudError('unreachable', 'The stand-in is switched off.');
  };

  const standIn: StandIn = {
    down: false,
    get writes() {
      return writes;
    },

    watch(listener) {
      listeners.add(listener);
      // As the real service does: the first answer comes a moment later, never at once.
      void Promise.resolve().then(() => {
        if (listeners.has(listener)) listener(current());
      });
      return () => listeners.delete(listener);
    },

    signInWithGoogle() {
      return Promise.resolve().then(() => {
        reach();
        const before = current();
        const chosen = options.user ?? STAND_IN_USER;
        // A guest keeps their account when the sign-in they add has none of its own.
        const wardens = read<Record<string, unknown>>(cloud, WARDENS_KEY, {});
        const user =
          before?.guest === true && wardens[chosen.uid] === undefined
            ? { uid: before.uid, name: chosen.name, guest: false }
            : chosen;
        become(user);
        return user;
      });
    },

    signInAsGuest() {
      return Promise.resolve().then(() => {
        reach();
        const user = { uid: 'stand-in-guest', name: null, guest: true };
        become(user);
        return user;
      });
    },

    signOut() {
      return Promise.resolve().then(() => become(null));
    },

    load(uid) {
      return Promise.resolve().then(() => {
        reach();
        const wardens = read<Record<string, unknown>>(cloud, WARDENS_KEY, {});
        return Object.hasOwn(wardens, uid) ? wardens[uid] : null;
      });
    },

    save(uid, document) {
      return Promise.resolve().then(() => {
        reach();
        const wardens = read<Record<string, unknown>>(cloud, WARDENS_KEY, {});
        cloud.setItem(WARDENS_KEY, JSON.stringify({ ...wardens, [uid]: document }));
        writes += 1;
      });
    },

    loadStandings(uid) {
      return Promise.resolve().then(() => {
        reach();
        const standings = read<Record<string, unknown>>(cloud, STANDINGS_KEY, {});
        return Object.hasOwn(standings, uid) ? standings[uid] : null;
      });
    },

    listStrongholds() {
      return Promise.resolve().then(() => {
        reach();
        const map = read<Record<string, unknown>>(cloud, 'shattersky.stand-in.strongholds', {});
        return Object.entries(map).map(([id, data]) => ({ id, data }));
      });
    },

    publishStronghold(id, document) {
      return Promise.resolve().then(() => {
        reach();
        const map = read<Record<string, unknown>>(cloud, 'shattersky.stand-in.strongholds', {});
        cloud.setItem(
          'shattersky.stand-in.strongholds',
          JSON.stringify({ ...map, [id]: { ...document, updatedAt: Date.now() } }),
        );
      });
    },

    listLeaderboard() {
      return Promise.resolve().then(() => {
        reach();
        const map = read<Record<string, unknown>>(cloud, 'shattersky.stand-in.leaderboard', {});
        return Object.entries(map).map(([id, data]) => ({ id, data }));
      });
    },

    saveLeaderboard(uid, document) {
      return Promise.resolve().then(() => {
        reach();
        const map = read<Record<string, unknown>>(cloud, 'shattersky.stand-in.leaderboard', {});
        cloud.setItem(
          'shattersky.stand-in.leaderboard',
          JSON.stringify({ ...map, [uid]: { ...document, updatedAt: Date.now() } }),
        );
      });
    },

    idToken() {
      return Promise.resolve().then(() => {
        const user = current();
        return user === null ? null : `stand-in-token-for-${user.uid}`;
      });
    },
  };
  return standIn;
}
