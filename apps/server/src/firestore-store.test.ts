import { GAME_DATA } from '@shattersky/data';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  METADATA_TOKEN_URL,
  createFirestoreStore,
  createNoopStandingsStore,
} from './firestore-store.ts';
import { createOnlineSetup } from './setup.ts';
import { StandingsBook, type ServerStanding } from './standings.ts';

interface CapturedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | null;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function headerRecord(init?: ConstructorParameters<typeof Headers>[0]): Record<string, string> {
  const out: Record<string, string> = {};
  if (init === undefined) return out;
  const headers = new Headers(init);
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

describe('firestore standings store', () => {
  it('falls back to a zero-network no-op store when disabled or missing projectId', async () => {
    let calls = 0;
    const mockFetch: typeof globalThis.fetch = () => {
      calls += 1;
      return Promise.resolve(jsonResponse(200, {}));
    };

    const disabled = createFirestoreStore({
      projectId: 'shattersky-5e4a6',
      enabled: false,
      fetch: mockFetch,
    });
    const emptyProject = createFirestoreStore({
      projectId: '   ',
      enabled: true,
      fetch: mockFetch,
    });
    const noop = createNoopStandingsStore();

    for (const store of [disabled, emptyProject, noop]) {
      expect(store.enabled).toBe(false);
      expect(await store.loadStanding('uid-1')).toBeNull();
      expect(
        await store.saveStanding('uid-1', {
          uid: 'uid-1',
          rating: 1250,
          league: 'Silver',
          matches: 3,
          won: 2,
          renown: 40,
        }),
      ).toBe(false);
      expect(
        await store.syncLeaderboardStanding('uid-1', 'Anna', {
          uid: 'uid-1',
          rating: 1250,
          league: 'Silver',
          matches: 3,
          won: 2,
          renown: 40,
        }),
      ).toBe(false);
    }
    expect(calls).toBe(0);
  });

  it('caches Cloud Run metadata server tokens until expiry and never logs credentials', async () => {
    let currentNow = 1_700_000_000_000;
    let tokenFetches = 0;
    const requests: CapturedRequest[] = [];
    const logs: { event: string; details: Readonly<Record<string, string | number>> }[] = [];

    const mockFetch: typeof globalThis.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      const headers = headerRecord(init?.headers);
      const body = typeof init?.body === 'string' ? init.body : null;
      requests.push({ url, method, headers, body });

      if (url === METADATA_TOKEN_URL) {
        tokenFetches += 1;
        return Promise.resolve(
          jsonResponse(200, {
            access_token: `secret-token-${tokenFetches}`,
            expires_in: 120,
          }),
        );
      }
      return Promise.resolve(jsonResponse(404, { error: { code: 404 } }));
    };

    const store = createFirestoreStore({
      projectId: 'shattersky-5e4a6',
      enabled: true,
      fetch: mockFetch,
      now: () => currentNow,
      log: (event, details) => logs.push({ event, details }),
    });

    // First call fetches token from metadata server with required Metadata-Flavor header.
    expect(await store.loadStanding('uid-anna')).toBeNull();
    expect(tokenFetches).toBe(1);
    expect(requests[0]?.url).toBe(METADATA_TOKEN_URL);
    expect(requests[0]?.headers['metadata-flavor']).toBe('Google');
    expect(requests[1]?.headers.authorization).toBe('Bearer secret-token-1');

    // Second call within cache window (120s - 60s margin = 60s) reuses cached token.
    currentNow += 30_000;
    expect(await store.loadStanding('uid-ben')).toBeNull();
    expect(tokenFetches).toBe(1);
    expect(requests[2]?.headers.authorization).toBe('Bearer secret-token-1');

    // Once past expiry margin, fetches a fresh token.
    currentNow += 35_000;
    expect(await store.loadStanding('uid-cy')).toBeNull();
    expect(tokenFetches).toBe(2);
    expect(requests[4]?.headers.authorization).toBe('Bearer secret-token-2');

    // Logs never contain any secret token text.
    expect(JSON.stringify(logs)).not.toContain('secret-token');
  });

  it('loads, saves standings/{uid}, and patches leaderboard/{uid} with updateMask', async () => {
    const fixedNow = Date.UTC(2026, 6, 15, 12, 0, 0);
    const requests: CapturedRequest[] = [];

    const mockFetch: typeof globalThis.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      const headers = headerRecord(init?.headers);
      const body = typeof init?.body === 'string' ? init.body : null;
      requests.push({ url, method, headers, body });

      if (method === 'GET' && url.endsWith('/standings/uid-anna')) {
        return Promise.resolve(
          jsonResponse(200, {
            fields: {
              rating: { integerValue: '1540' },
              league: { stringValue: 'Sunstone' },
              matches: { integerValue: '12' },
              won: { integerValue: '9' },
              renown: { integerValue: '320' },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse(200, {}));
    };

    const store = createFirestoreStore({
      projectId: 'shattersky-5e4a6',
      getToken: () => Promise.resolve('injected-token'),
      fetch: mockFetch,
      now: () => fixedNow,
    });

    const loaded = await store.loadStanding('uid-anna');
    expect(loaded).toEqual({
      uid: 'uid-anna',
      rating: 1540,
      league: 'Sunstone',
      matches: 12,
      won: 9,
      renown: 320,
    });

    // Rejects invalid document IDs before issuing any network request.
    expect(await store.loadStanding('../evil')).toBeNull();
    expect(requests).toHaveLength(1);

    const standing: ServerStanding = {
      uid: 'uid-anna',
      rating: 1556,
      league: 'Sunstone',
      matches: 13,
      won: 10,
      renown: 365,
    };

    expect(await store.saveStanding('uid-anna', standing)).toBe(true);
    const saveReq = requests[1]!;
    expect(saveReq.method).toBe('PATCH');
    expect(saveReq.url).toContain(
      '/projects/shattersky-5e4a6/databases/(default)/documents/standings/uid-anna?',
    );
    expect(saveReq.url).toContain('updateMask.fieldPaths=rating');
    expect(saveReq.url).toContain('updateMask.fieldPaths=updatedAt');
    expect(JSON.parse(saveReq.body!)).toEqual({
      fields: {
        uid: { stringValue: 'uid-anna' },
        rating: { integerValue: '1556' },
        league: { stringValue: 'Sunstone' },
        matches: { integerValue: '13' },
        won: { integerValue: '10' },
        renown: { integerValue: '365' },
        updatedAt: { timestampValue: '2026-07-15T12:00:00.000Z' },
      },
    });

    expect(await store.syncLeaderboardStanding('uid-anna', '  Anna\u0007  ', standing)).toBe(true);
    const lbReq = requests[2]!;
    expect(lbReq.method).toBe('PATCH');
    expect(lbReq.url).toContain(
      '/projects/shattersky-5e4a6/databases/(default)/documents/leaderboard/uid-anna?',
    );
    expect(lbReq.url).toContain('updateMask.fieldPaths=wins');
    expect(lbReq.url).toContain('updateMask.fieldPaths=league');
    expect(JSON.parse(lbReq.body!)).toEqual({
      fields: {
        uid: { stringValue: 'uid-anna' },
        name: { stringValue: 'Anna' },
        rating: { integerValue: '1556' },
        league: { stringValue: 'Sunstone' },
        wins: { integerValue: '10' },
        renown: { integerValue: '365' },
        updatedAt: { timestampValue: '2026-07-15T12:00:00.000Z' },
      },
    });
  });

  it('hydrates StandingsBook from Firestore and persists both standings and leaderboard on match end', async () => {
    const savedStandings: { uid: string; standing: ServerStanding }[] = [];
    const syncedLeaderboards: { uid: string; name: string; standing: ServerStanding }[] = [];

    const backingStore = {
      enabled: true,
      loadStanding: (uid: string) =>
        Promise.resolve(
          uid === 'uid-anna'
            ? {
                uid: 'uid-anna',
                rating: 1420,
                league: 'Starsteel',
                matches: 8,
                won: 6,
                renown: 100,
              }
            : null,
        ),
      saveStanding: (uid: string, standing: ServerStanding) => {
        savedStandings.push({ uid, standing });
        return Promise.resolve(true);
      },
      syncLeaderboardStanding: (uid: string, name: string, standing: ServerStanding) => {
        syncedLeaderboards.push({ uid, name, standing });
        return Promise.resolve(true);
      },
    };

    const book = new StandingsBook({}, undefined, backingStore);
    const hydrated = await book.load('uid-anna');
    expect(hydrated?.rating).toBe(1420);
    expect(book.get('uid-anna')?.matches).toBe(8);

    // Run a short match to completion and record standings.
    const sim = createSim(
      createOnlineSetup({ mode: 'duel', seats: 2, length: 'quick', durationMs: 180_000, seed: 3 }),
      GAME_DATA,
    );
    while (sim.world.match.phase !== 'ended') sim.step([]);

    book.recordMatch(
      sim.world,
      new Map([
        [0, 'uid-anna'],
        [1, 'uid-ben'],
      ]),
      undefined,
      new Map([
        ['uid-anna', 'Anna'],
        ['uid-ben', 'Ben'],
      ]),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(savedStandings.map((entry) => entry.uid).sort()).toEqual(['uid-anna', 'uid-ben']);
    expect(syncedLeaderboards.map((entry) => ({ uid: entry.uid, name: entry.name }))).toEqual(
      expect.arrayContaining([
        { uid: 'uid-anna', name: 'Anna' },
        { uid: 'uid-ben', name: 'Ben' },
      ]),
    );
  });

  it('handles metadata/network failures gracefully without throwing or leaking tokens', async () => {
    const logs: { event: string; details: Readonly<Record<string, string | number>> }[] = [];
    const store = createFirestoreStore({
      projectId: 'shattersky-5e4a6',
      enabled: true,
      fetch: () => Promise.reject(new Error('connect failed with Bearer super-secret-token')),
      log: (event, details) => logs.push({ event, details }),
    });

    expect(await store.loadStanding('uid-1')).toBeNull();
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain('super-secret-token');
  });
});
