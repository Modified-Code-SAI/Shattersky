/**
 * The online service, on Firebase: sign-in with Firebase Authentication, and
 * one document for each Warden in Cloud Firestore.
 *
 * This file is the only one that touches Firebase. It is loaded when a player
 * signs in and not before, so the rest of the game neither waits for it nor
 * needs the network.
 */
import { getApps, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore/lite';
import { CloudError, type Cloud, type CloudFailure, type CloudUser } from './cloud.ts';
import { STANDINGS, WARDENS, type FirebaseSettings } from './firebase-config.ts';

const STRONGHOLDS = 'strongholds';
const LEADERBOARD = 'leaderboard';
const QUERY_LIMIT = 25;

/** Where the emulator listens on a developer's machine, as `firebase.json` sets it. */
const EMULATOR_HOST = '127.0.0.1';
const AUTH_EMULATOR_PORT = 9099;
const FIRESTORE_EMULATOR_PORT = 8085;

/** What Firebase calls each kind of failure. Anything not listed counts as out of reach. */
const FAILURES: Record<string, CloudFailure> = {
  'auth/popup-closed-by-user': 'cancelled',
  'auth/cancelled-popup-request': 'cancelled',
  'auth/user-cancelled': 'cancelled',
  'auth/popup-blocked': 'blocked',
  'auth/unauthorized-domain': 'refused',
  'auth/operation-not-allowed': 'refused',
  'auth/admin-restricted-operation': 'refused',
  'auth/user-disabled': 'refused',
  'permission-denied': 'refused',
  'invalid-argument': 'refused',
  'failed-precondition': 'refused',
  'resource-exhausted': 'unreachable',
  unauthenticated: 'refused',
};

function codeOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

function translate(error: unknown): CloudError {
  if (error instanceof CloudError) return error;
  const code = codeOf(error);
  const message = error instanceof Error ? error.message : String(error);
  return new CloudError(
    FAILURES[code] ?? 'unreachable',
    `${code === '' ? 'error' : code}: ${message}`,
  );
}

function userOf(user: User): CloudUser {
  // A guest who signed in with Google carries the name on the sign-in they added.
  const name =
    user.displayName ?? user.providerData.find((from) => from.displayName !== null)?.displayName;
  return { uid: user.uid, name: name ?? null, guest: user.isAnonymous };
}

/** App names already wired to the local emulators (connecting twice throws). */
const emulatorApps = new Set<string>();

/**
 * Opens the service. `appName` is for tests that open it more than once: the
 * game opens it once, under Firebase's own default name.
 */
export function openFirebase(
  settings: FirebaseSettings,
  emulator: boolean,
  appName?: string,
): Cloud {
  const targetName = appName ?? '[DEFAULT]';
  const app = getApps().find((a) => a.name === targetName) ?? initializeApp(settings, appName);
  const auth = getAuth(app);
  const database = getFirestore(app);
  if (emulator && !emulatorApps.has(targetName)) {
    emulatorApps.add(targetName);
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${AUTH_EMULATOR_PORT}`, {
      disableWarnings: true,
    });
    connectFirestoreEmulator(database, EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
  }

  return {
    watch(listener) {
      return onAuthStateChanged(auth, (user) => listener(user === null ? null : userOf(user)));
    },

    async signInWithGoogle() {
      const google = new GoogleAuthProvider();
      // Always ask which Google account, so a shared computer does not pick one silently.
      google.setCustomParameters({ prompt: 'select_account' });
      const guest = auth.currentUser?.isAnonymous === true ? auth.currentUser : null;
      try {
        const signedIn =
          guest === null ? await signInWithPopup(auth, google) : await linkWithPopup(guest, google);
        return userOf(signedIn.user);
      } catch (error) {
        // That Google account has a Warden already: sign in to it, and leave the guest behind.
        if (codeOf(error) === 'auth/credential-already-in-use') {
          const credential = GoogleAuthProvider.credentialFromError(error as never);
          if (credential !== null) {
            try {
              return userOf((await signInWithCredential(auth, credential)).user);
            } catch (second) {
              throw translate(second);
            }
          }
        }
        throw translate(error);
      }
    },

    async signInAsGuest() {
      try {
        return userOf((await signInAnonymously(auth)).user);
      } catch (error) {
        throw translate(error);
      }
    },

    async signOut() {
      try {
        await signOut(auth);
      } catch (error) {
        throw translate(error);
      }
    },

    async load(uid) {
      try {
        const found = await getDoc(doc(database, WARDENS, uid));
        return found.exists() ? found.data() : null;
      } catch (error) {
        throw translate(error);
      }
    },

    async save(uid, document) {
      try {
        // The rules ask for the server's own clock here, so nobody can back-date a save.
        await setDoc(doc(database, WARDENS, uid), { ...document, updatedAt: serverTimestamp() });
      } catch (error) {
        throw translate(error);
      }
    },

    async loadStandings(uid) {
      try {
        const found = await getDoc(doc(database, STANDINGS, uid));
        return found.exists() ? found.data() : null;
      } catch (error) {
        throw translate(error);
      }
    },

    async listStrongholds() {
      try {
        const snap = await getDocs(
          query(
            collection(database, STRONGHOLDS),
            orderBy('updatedAt', 'desc'),
            limit(QUERY_LIMIT),
          ),
        );
        return snap.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
      } catch (error) {
        throw translate(error);
      }
    },

    async publishStronghold(id, document) {
      try {
        await setDoc(doc(database, STRONGHOLDS, id), {
          ...document,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        throw translate(error);
      }
    },

    async deleteStronghold(id) {
      try {
        await deleteDoc(doc(database, STRONGHOLDS, id));
      } catch (error) {
        throw translate(error);
      }
    },

    async deleteSave(uid) {
      try {
        await deleteDoc(doc(database, WARDENS, uid));
      } catch (error) {
        throw translate(error);
      }
    },

    async listLeaderboard() {
      try {
        const snap = await getDocs(
          query(
            collection(database, LEADERBOARD),
            orderBy('campaignStars', 'desc'),
            limit(QUERY_LIMIT),
          ),
        );
        return snap.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
      } catch (error) {
        throw translate(error);
      }
    },

    async saveLeaderboard(uid, document) {
      try {
        await setDoc(doc(database, LEADERBOARD, uid), {
          ...document,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        throw translate(error);
      }
    },

    async idToken() {
      try {
        return (await auth.currentUser?.getIdToken()) ?? null;
      } catch (error) {
        throw translate(error);
      }
    },
  };
}
