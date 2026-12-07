/**
 * Dependency-free Cloud Firestore REST API store for server-authoritative
 * multiplayer standings (`standings/{uid}`) and leaderboard sync
 * (`leaderboard/{uid}`).
 *
 * When running on Google Cloud Run (`K_SERVICE` set and `FIREBASE_PROJECT_ID`
 * configured), obtains an OAuth 2.0 access token from the GCE/Cloud Run
 * metadata server and caches it until expiry. Outside Cloud Run (local dev or
 * offline tests without injected credentials), falls back gracefully to a no-op
 * store with zero outbound network calls.
 */
import { cleanName } from './parse.ts';
import type { Log } from './room.ts';
import { DEFAULT_SERVER_RATING, serverLeagueFor, type ServerStanding } from './standings.ts';

/** Cloud Run / GCE metadata server endpoint for the default service account token. */
export const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

const FIRESTORE_API_ROOT = 'https://firestore.googleapis.com/v1';
const DEFAULT_DATABASE_ID = '(default)';
const VALID_DOC_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const METADATA_TIMEOUT_MS = 5_000;
const FIRESTORE_TIMEOUT_MS = 10_000;
const MAX_RATING = 10_000;
const MAX_COUNT = 1_000_000_000;

export interface FirestoreStoreOptions {
  /** Firebase / Google Cloud project id (e.g. `shattersky-5e4a6`). */
  readonly projectId: string;
  /** Optional Firestore database id. Defaults to `(default)`. */
  readonly databaseId?: string;
  /**
   * Explicitly enables or disables Firestore I/O. Defaults to true when
   * `projectId` is non-empty and either `getToken` is injected or the server is
   * running on Cloud Run (`K_SERVICE` is set).
   */
  readonly enabled?: boolean;
  /** Injectable HTTP fetch function for unit testing. */
  readonly fetch?: typeof globalThis.fetch;
  /** Injectable OAuth access token provider for unit testing. */
  readonly getToken?: () => Promise<string | null>;
  /** Injectable clock in epoch milliseconds for deterministic testing. */
  readonly now?: () => number;
  /** Structured logger. Never receives tokens or authorization headers. */
  readonly log?: Log;
}

export interface StandingsStore {
  /** True when Firestore persistence is active; false for local/offline no-op mode. */
  readonly enabled: boolean;
  /** Reads `standings/{uid}` from Firestore, or null when missing or unavailable. */
  loadStanding(uid: string): Promise<ServerStanding | null>;
  /** Persists `standings/{uid}` to Firestore. Returns true on success. */
  saveStanding(uid: string, standing: ServerStanding): Promise<boolean>;
  /**
   * Authoritatively patches `leaderboard/{uid}` with ranked standing fields
   * (`uid`, `name`, `rating`, `league`, `wins`, `renown`, `updatedAt`) while
   * preserving any client-managed fields via `updateMask`.
   */
  syncLeaderboardStanding(uid: string, name: string, standing: ServerStanding): Promise<boolean>;
}

interface FirestoreFieldValue {
  readonly stringValue?: string;
  readonly integerValue?: string | number;
  readonly doubleValue?: number;
  readonly timestampValue?: string;
}

interface FirestoreDocument {
  readonly fields?: Readonly<Record<string, FirestoreFieldValue>>;
}

interface CachedToken {
  readonly token: string;
  readonly expiresAt: number;
}

function isValidUid(uid: string): boolean {
  return VALID_DOC_ID.test(uid);
}

function readWholeField(
  fields: Readonly<Record<string, FirestoreFieldValue>>,
  key: string,
  cap: number,
): number | null {
  const entry = fields[key];
  if (entry === undefined) return null;
  let parsed: number;
  if (typeof entry.integerValue === 'string') {
    parsed = Number(entry.integerValue);
  } else if (typeof entry.integerValue === 'number') {
    parsed = entry.integerValue;
  } else if (typeof entry.doubleValue === 'number') {
    parsed = Math.round(entry.doubleValue);
  } else {
    return null;
  }
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return Math.min(parsed, cap);
}

function readStringField(
  fields: Readonly<Record<string, FirestoreFieldValue>>,
  key: string,
): string | null {
  const value = fields[key]?.stringValue;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function parseStandingDoc(uid: string, body: unknown): ServerStanding | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const doc = body as FirestoreDocument;
  const fields = doc.fields;
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return null;

  const rating = readWholeField(fields, 'rating', MAX_RATING);
  const matches = readWholeField(fields, 'matches', MAX_COUNT);
  if (rating === null && matches === null) return null;

  const cleanRating = rating ?? DEFAULT_SERVER_RATING;
  const cleanMatches = matches ?? 0;
  const rawWon = readWholeField(fields, 'won', MAX_COUNT) ?? 0;
  const won = Math.min(rawWon, cleanMatches);
  const renown = readWholeField(fields, 'renown', MAX_COUNT) ?? 0;
  const league = readStringField(fields, 'league')?.slice(0, 24) ?? serverLeagueFor(cleanRating);

  return {
    uid,
    rating: cleanRating,
    league,
    matches: cleanMatches,
    won,
    renown,
  };
}

function safeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Strip anything that could resemble a bearer token or query credential.
    return error.message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 160);
  }
  return 'unknown';
}

/** A no-op standings store used in local development and offline tests. */
export function createNoopStandingsStore(): StandingsStore {
  return {
    enabled: false,
    loadStanding: () => Promise.resolve(null),
    saveStanding: () => Promise.resolve(false),
    syncLeaderboardStanding: () => Promise.resolve(false),
  };
}

/**
 * Builds a Cloud Firestore REST API standings store. Uses the Cloud Run
 * metadata server to fetch and cache OAuth access tokens unless a custom
 * `getToken` provider is supplied.
 */
export function createFirestoreStore(options: FirestoreStoreOptions): StandingsStore {
  const projectId = options.projectId.trim();
  const enabled =
    options.enabled ??
    (projectId !== '' && (options.getToken !== undefined || process.env.K_SERVICE !== undefined));

  if (!enabled || projectId === '') {
    return createNoopStandingsStore();
  }

  const databaseId = options.databaseId ?? DEFAULT_DATABASE_ID;
  const httpFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? (() => undefined);

  const documentsBase =
    `${FIRESTORE_API_ROOT}/projects/${encodeURIComponent(projectId)}` +
    `/databases/${encodeURIComponent(databaseId)}/documents`;

  let cachedToken: CachedToken | null = null;
  let pendingToken: Promise<string | null> | null = null;

  const fetchMetadataToken = async (): Promise<string | null> => {
    const currentNow = now();
    if (cachedToken !== null && currentNow < cachedToken.expiresAt) {
      return cachedToken.token;
    }
    pendingToken ??= (async (): Promise<string | null> => {
      try {
        const response = await httpFetch(METADATA_TOKEN_URL, {
          method: 'GET',
          headers: { 'Metadata-Flavor': 'Google' },
          signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
        });
        if (!response.ok) {
          log('firestoreTokenFailed', { status: response.status });
          return null;
        }
        const body: unknown = await response.json();
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          log('firestoreTokenFailed', { error: 'malformed token payload' });
          return null;
        }
        const record = body as Record<string, unknown>;
        const accessToken = record.access_token;
        const expiresIn = record.expires_in;
        if (typeof accessToken !== 'string' || accessToken === '') {
          log('firestoreTokenFailed', { error: 'missing access token' });
          return null;
        }
        const ttlSec =
          typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
            ? expiresIn
            : 300;
        const ttlMs = ttlSec * 1000;
        const margin = ttlMs > TOKEN_REFRESH_MARGIN_MS ? TOKEN_REFRESH_MARGIN_MS : ttlMs / 2;
        cachedToken = {
          token: accessToken,
          expiresAt: now() + Math.max(0, ttlMs - margin),
        };
        return accessToken;
      } catch (error) {
        log('firestoreTokenFailed', { error: safeErrorMessage(error) });
        return null;
      } finally {
        pendingToken = null;
      }
    })();
    return pendingToken;
  };

  const resolveToken = async (): Promise<string | null> => {
    if (options.getToken !== undefined) {
      try {
        const token = await options.getToken();
        return typeof token === 'string' && token !== '' ? token : null;
      } catch (error) {
        log('firestoreTokenFailed', { error: safeErrorMessage(error) });
        return null;
      }
    }
    return fetchMetadataToken();
  };

  const documentUrl = (collection: string, uid: string, updateMask?: readonly string[]): string => {
    const base = `${documentsBase}/${collection}/${encodeURIComponent(uid)}`;
    if (updateMask === undefined || updateMask.length === 0) return base;
    const params = updateMask
      .map((field) => `updateMask.fieldPaths=${encodeURIComponent(field)}`)
      .join('&');
    return `${base}?${params}`;
  };

  const patchDocument = async (
    collection: string,
    uid: string,
    fields: Readonly<Record<string, FirestoreFieldValue>>,
  ): Promise<boolean> => {
    if (!isValidUid(uid)) return false;
    const token = await resolveToken();
    if (token === null) return false;
    const fieldNames = Object.keys(fields);
    try {
      const response = await httpFetch(documentUrl(collection, uid, fieldNames), {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
        signal: AbortSignal.timeout(FIRESTORE_TIMEOUT_MS),
      });
      if (!response.ok) {
        log('firestoreWriteFailed', { collection, status: response.status });
        return false;
      }
      return true;
    } catch (error) {
      log('firestoreWriteFailed', { collection, error: safeErrorMessage(error) });
      return false;
    }
  };

  return {
    enabled: true,

    async loadStanding(uid: string): Promise<ServerStanding | null> {
      if (!isValidUid(uid)) return null;
      const token = await resolveToken();
      if (token === null) return null;
      try {
        const response = await httpFetch(documentUrl('standings', uid), {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(FIRESTORE_TIMEOUT_MS),
        });
        if (response.status === 404) return null;
        if (!response.ok) {
          log('firestoreReadFailed', { collection: 'standings', status: response.status });
          return null;
        }
        const body: unknown = await response.json();
        return parseStandingDoc(uid, body);
      } catch (error) {
        log('firestoreReadFailed', { collection: 'standings', error: safeErrorMessage(error) });
        return null;
      }
    },

    saveStanding(uid: string, standing: ServerStanding): Promise<boolean> {
      const updatedAt = new Date(now()).toISOString();
      return patchDocument('standings', uid, {
        uid: { stringValue: uid },
        rating: { integerValue: String(Math.max(0, Math.round(standing.rating))) },
        league: { stringValue: standing.league },
        matches: { integerValue: String(Math.max(0, Math.round(standing.matches))) },
        won: { integerValue: String(Math.max(0, Math.round(standing.won))) },
        renown: { integerValue: String(Math.max(0, Math.round(standing.renown))) },
        updatedAt: { timestampValue: updatedAt },
      });
    },

    syncLeaderboardStanding(uid: string, name: string, standing: ServerStanding): Promise<boolean> {
      const updatedAt = new Date(now()).toISOString();
      return patchDocument('leaderboard', uid, {
        uid: { stringValue: uid },
        name: { stringValue: cleanName(name) },
        rating: { integerValue: String(Math.max(0, Math.round(standing.rating))) },
        league: { stringValue: standing.league },
        wins: { integerValue: String(Math.max(0, Math.round(standing.won))) },
        renown: { integerValue: String(Math.max(0, Math.round(standing.renown))) },
        updatedAt: { timestampValue: updatedAt },
      });
    },
  };
}
