/*
 * The security rules of the database (`firestore.rules`), tried against the
 * Firebase emulator: what a Warden may read and write, and what nobody may.
 *
 * These tests need the emulator, so `npm test` passes them by. `npm run rules`
 * starts the emulator and runs them, one file after the other: this file
 * empties the emulator's database before each test.
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import type { Blueprint } from '../game/blueprint.ts';
import { WARDENS } from './firebase-config.ts';
import { emptySave, saveToPlain } from './save.ts';

import { emulatorHosts } from './emulator-hosts.ts';
// The rules as text. Vite hands over any file's text when asked with "?raw".
import RULES from '../../../../firestore.rules?raw';

/** Where the emulator listens. Undefined when none is running. */
const emulator = emulatorHosts().firestore;

const STRONGHOLDS = 'strongholds';
const LEADERBOARD = 'leaderboard';

const BLUEPRINT: Blueprint = {
  tier: 2,
  layout: [
    { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
    { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 1, level: 2 },
  ],
};

/** A save exactly as the game writes it. */
function written(more: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...saveToPlain({
      ...emptySave(),
      name: 'Wren',
      nameAt: 1_700_000_000_000,
      blueprint: BLUEPRINT,
      blueprintAt: 1_700_000_000_500,
      record: { matches: 3, won: 2, raids: 5, sigils: 9, destroyed: 40, cleanDefenses: 1 },
      recordAt: 1_700_000_001_000,
    }),
    updatedAt: serverTimestamp(),
    ...more,
  };
}

/** A published stronghold document exactly as the game writes it. */
function strongholdDoc(
  ownerUid: string,
  more: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ownerUid,
    ownerName: 'Wren',
    title: 'Emerald Star-Ring',
    biome: 'highmeadow',
    tier: 2,
    synergyCount: 3,
    layout: BLUEPRINT.layout,
    raids: 0,
    defenses: 0,
    updatedAt: serverTimestamp(),
    ...more,
  };
}

/** A leaderboard row exactly as the game writes it. */
function leaderboardDoc(uid: string, more: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid,
    name: 'Wren',
    campaignStars: 18,
    masteryRank: 14,
    wins: 12,
    renown: 75,
    citadelBiome: 'highmeadow',
    updatedAt: serverTimestamp(),
    ...more,
  };
}

describe.skipIf(emulator === undefined)('the database rules', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, port] = (emulator ?? '127.0.0.1:8085').split(':');
    env = await initializeTestEnvironment({
      projectId: 'demo-shattersky',
      firestore: {
        rules: RULES,
        host: host ?? '127.0.0.1',
        port: Number(port ?? '8085'),
      },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env.cleanup();
  });

  const as = (uid: string) =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore();
  const guest = (uid: string) =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  const emptyProvider = (uid: string) =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: '' as never } }).firestore();
  const nobody = () => env.unauthenticatedContext().firestore();

  it('let a Warden write their own save and read it back', async () => {
    const mine = doc(as('wren'), WARDENS, 'wren');
    await assertSucceeds(setDoc(mine, written()));
    await assertSucceeds(getDoc(mine));
    // And write it again, changed, and with no blueprint.
    await assertSucceeds(setDoc(mine, written({ name: 'Wren of the West', blueprint: null })));
    await assertSucceeds(deleteDoc(mine));
  });

  it('let a guest keep a save too', async () => {
    const mine = doc(guest('visitor'), WARDENS, 'visitor');
    await assertSucceeds(setDoc(mine, written()));
    await assertSucceeds(getDoc(mine));
    await assertSucceeds(deleteDoc(mine));
  });

  it("keep everyone else out of a Warden's save", async () => {
    await setDoc(doc(as('wren'), WARDENS, 'wren'), written());
    await assertFails(getDoc(doc(as('rook'), WARDENS, 'wren')));
    await assertFails(setDoc(doc(as('rook'), WARDENS, 'wren'), written()));
    await assertFails(deleteDoc(doc(as('rook'), WARDENS, 'wren')));
    await assertFails(getDoc(doc(nobody(), WARDENS, 'wren')));
    await assertFails(setDoc(doc(nobody(), WARDENS, 'wren'), written()));
    await assertFails(setDoc(doc(nobody(), WARDENS, 'anyone'), written()));
  });

  it('let nobody list the Wardens', async () => {
    await setDoc(doc(as('wren'), WARDENS, 'wren'), written());
    await assertFails(getDocs(collection(as('wren'), WARDENS)));
    await assertFails(getDocs(collection(nobody(), WARDENS)));
  });

  it('refuse a save that is not shaped like one', async () => {
    const mine = doc(as('wren'), WARDENS, 'wren');
    const missingRecord = written();
    delete missingRecord.record;
    const refused: Record<string, unknown>[] = [
      written({ admin: true }),
      written({ v: 2 }),
      written({ name: '' }),
      written({ name: 'x'.repeat(65) }),
      written({ name: 7 }),
      written({ nameAt: -1 }),
      written({ nameAt: 1.5 }),
      // Timestamps forged beyond the 5-minute clock-skew allowance are rejected.
      written({ nameAt: Date.now() + 600_000 }),
      written({ blueprint: 'a castle' }),
      written({ blueprint: { tier: 9, layout: [] } }),
      written({ blueprint: { tier: 1, layout: [], secret: 1 } }),
      written({ blueprint: { tier: 1, layout: Array.from({ length: 401 }, () => ({})) } }),
      written({
        record: { matches: -1, won: 0, raids: 0, sigils: 0, destroyed: 0, cleanDefenses: 0 },
      }),
      written({
        record: { matches: 1.5, won: 0, raids: 0, sigils: 0, destroyed: 0, cleanDefenses: 0 },
      }),
      // Wins may never exceed total matches played.
      written({
        record: { matches: 2, won: 3, raids: 0, sigils: 0, destroyed: 0, cleanDefenses: 0 },
      }),
      written({ record: { matches: 1 } }),
      written({
        record: {
          matches: 1,
          won: 0,
          raids: 0,
          sigils: 0,
          destroyed: 0,
          cleanDefenses: 0,
          rating: 3000,
        },
      }),
      missingRecord,
      // A save may not say when it was written. The server does.
      written({ updatedAt: 5 }),
      written({ updatedAt: new Date(0) }),
    ];
    for (const save of refused) await assertFails(setDoc(mine, save));
    // The largest blueprint the game allows is taken.
    const full = { tier: 5, layout: Array.from({ length: 400 }, () => BLUEPRINT.layout[0]) };
    await assertSucceeds(setDoc(mine, written({ blueprint: full })));
  });

  it('let only the match server write what a Warden earned', async () => {
    await env.withSecurityRulesDisabled(async (server) => {
      await setDoc(doc(server.firestore(), 'standings', 'wren'), { rating: 1200 });
    });
    await assertSucceeds(getDoc(doc(as('wren'), 'standings', 'wren')));
    await assertFails(setDoc(doc(as('wren'), 'standings', 'wren'), { rating: 3000 }));
    await assertFails(getDoc(doc(as('rook'), 'standings', 'wren')));
    await assertFails(getDoc(doc(nobody(), 'standings', 'wren')));
  });

  it('let non-anonymous owners publish, update, and delete strongholds while blocking guests and tampering', async () => {
    const mine = doc(as('wren'), STRONGHOLDS, 'wren');

    // Guests and tokens without a verified sign_in_provider cannot publish strongholds.
    await assertFails(
      setDoc(doc(guest('visitor'), STRONGHOLDS, 'visitor'), strongholdDoc('visitor')),
    );
    await assertFails(
      setDoc(doc(emptyProvider('wren'), STRONGHOLDS, 'wren'), strongholdDoc('wren')),
    );
    await assertFails(setDoc(doc(nobody(), STRONGHOLDS, 'wren'), strongholdDoc('wren')));

    // Cannot create with forged raids or defenses counters.
    await assertFails(setDoc(mine, strongholdDoc('wren', { raids: 5 })));
    await assertFails(setDoc(mine, strongholdDoc('wren', { defenses: 1 })));

    // Valid create succeeds.
    await assertSucceeds(setDoc(mine, strongholdDoc('wren')));

    // Public single-doc reads and bounded list queries (<= 25) succeed.
    await assertSucceeds(getDoc(doc(nobody(), STRONGHOLDS, 'wren')));
    await assertSucceeds(
      getDocs(query(collection(nobody(), STRONGHOLDS), orderBy('updatedAt', 'desc'), limit(25))),
    );
    // Unbounded list queries and limits above 25 are refused.
    await assertFails(getDocs(collection(nobody(), STRONGHOLDS)));
    await assertFails(getDocs(query(collection(nobody(), STRONGHOLDS), limit(26))));

    // Simulate the match server incrementing raids/defenses via Admin SDK.
    await env.withSecurityRulesDisabled(async (server) => {
      await setDoc(
        doc(server.firestore(), STRONGHOLDS, 'wren'),
        strongholdDoc('wren', { raids: 12, defenses: 9 }),
      );
    });

    // Owner may update metadata/layout while preserving server-recorded counters.
    await assertSucceeds(
      setDoc(mine, strongholdDoc('wren', { title: 'Stormpeak Bastion', raids: 12, defenses: 9 })),
    );
    // Owner cannot tamper with raids or defenses on update.
    await assertFails(setDoc(mine, strongholdDoc('wren', { raids: 13, defenses: 9 })));
    await assertFails(setDoc(mine, strongholdDoc('wren', { raids: 12, defenses: 10 })));
    await assertFails(setDoc(mine, strongholdDoc('wren', { raids: 0, defenses: 0 })));
    // Invalid schema updates are blocked (empty layout, extra key, invalid biome).
    await assertFails(setDoc(mine, strongholdDoc('wren', { layout: [], raids: 12, defenses: 9 })));
    await assertFails(setDoc(mine, strongholdDoc('wren', { extra: true, raids: 12, defenses: 9 })));
    await assertFails(
      setDoc(mine, strongholdDoc('wren', { biome: 'volcano', raids: 12, defenses: 9 })),
    );

    // Other users and guests cannot overwrite or delete another Warden's stronghold.
    await assertFails(
      setDoc(
        doc(as('rook'), STRONGHOLDS, 'wren'),
        strongholdDoc('rook', { raids: 12, defenses: 9 }),
      ),
    );
    await assertFails(deleteDoc(doc(as('rook'), STRONGHOLDS, 'wren')));
    await assertFails(deleteDoc(doc(guest('wren'), STRONGHOLDS, 'wren')));

    // Non-anonymous owner can delete their own stronghold.
    await assertSucceeds(deleteDoc(mine));
  });

  it('let only the match server write leaderboard rows while allowing bounded public reads', async () => {
    const mine = doc(as('wren'), LEADERBOARD, 'wren');

    // Clients (signed-in Google users, guests, bare tokens, and unauthenticated) cannot write leaderboard rows.
    await assertFails(setDoc(mine, leaderboardDoc('wren')));
    await assertFails(
      setDoc(doc(guest('visitor'), LEADERBOARD, 'visitor'), leaderboardDoc('visitor')),
    );
    await assertFails(
      setDoc(doc(emptyProvider('wren'), LEADERBOARD, 'wren'), leaderboardDoc('wren')),
    );
    await assertFails(setDoc(doc(nobody(), LEADERBOARD, 'wren'), leaderboardDoc('wren')));

    // Simulate match server writing authoritative leaderboard row via Admin SDK.
    await env.withSecurityRulesDisabled(async (server) => {
      await setDoc(doc(server.firestore(), LEADERBOARD, 'wren'), leaderboardDoc('wren'));
    });

    // Public single-doc reads and bounded list queries (<= 25) succeed; unbounded and limit(26) fail.
    await assertSucceeds(getDoc(doc(nobody(), LEADERBOARD, 'wren')));
    await assertSucceeds(getDoc(mine));
    await assertSucceeds(
      getDocs(
        query(collection(nobody(), LEADERBOARD), orderBy('campaignStars', 'desc'), limit(25)),
      ),
    );
    await assertFails(getDocs(collection(nobody(), LEADERBOARD)));
    await assertFails(getDocs(query(collection(nobody(), LEADERBOARD), limit(26))));

    // Clients cannot update or delete server-authored leaderboard rows.
    await assertFails(setDoc(mine, leaderboardDoc('wren', { campaignStars: 36, wins: 999 })));
    await assertFails(deleteDoc(mine));
    await assertFails(deleteDoc(doc(as('rook'), LEADERBOARD, 'wren')));
  });

  it('allow optional multi-slot blueprints, quests, and match history on wardens saves with bounds', async () => {
    const mine = doc(as('wren'), WARDENS, 'wren');
    await assertSucceeds(
      setDoc(
        mine,
        written({
          blueprints: { tier1: BLUEPRINT, tier2: BLUEPRINT },
          blueprintsAt: 1_700_000_002_000,
          quests: { q1: 2, q2: 5 },
          questsAt: 1_700_000_002_000,
          history: [{ id: 'm1', outcome: 'won', renown: 12 }],
          historyAt: 1_700_000_002_000,
        }),
      ),
    );
    // Reject oversized optional collections.
    await assertFails(
      setDoc(
        mine,
        written({
          blueprints: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 },
        }),
      ),
    );
    await assertFails(
      setDoc(
        mine,
        written({
          history: Array.from({ length: 26 }, (_, i) => ({ id: `m${i}` })),
        }),
      ),
    );
  });

  it('keep everything else closed', async () => {
    await assertFails(setDoc(doc(as('wren'), 'anything', 'else'), { a: 1 }));
    await assertFails(getDoc(doc(as('wren'), 'anything', 'else')));
    await assertFails(setDoc(doc(as('wren'), WARDENS, 'wren', 'notes', 'one'), { a: 1 }));
  });
});
