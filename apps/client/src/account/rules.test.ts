/*
 * The security rules of the database (`firestore.rules`), tried against the
 * Firebase emulator: what a Warden may read and write, and what nobody may.
 *
 * These tests need the emulator, so `pnpm test` passes them by. `pnpm rules`
 * starts the emulator and runs them, one file after the other: this file
 * empties the emulator's database before each test.
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import type { Blueprint } from '../game/blueprint.ts';
import { WARDENS } from './firebase-config.ts';
import { emptySave, saveToPlain } from './save.ts';

import { emulatorHosts } from './emulator-hosts.ts';
// The rules as text. Vite hands over any file's text when asked with "?raw".
import RULES from '../../../../firestore.rules?raw';

/** Where the emulator listens. Undefined when none is running. */
const emulator = emulatorHosts().firestore;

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

describe.skipIf(emulator === undefined)('the database rules', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, port] = (emulator ?? '127.0.0.1:8080').split(':');
    env = await initializeTestEnvironment({
      projectId: 'demo-shattersky',
      firestore: {
        rules: RULES,
        host: host ?? '127.0.0.1',
        port: Number(port ?? '8080'),
      },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env.cleanup();
  });

  const as = (uid: string) => env.authenticatedContext(uid).firestore();
  const guest = (uid: string) =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  const nobody = () => env.unauthenticatedContext().firestore();

  it('let a Warden write their own save and read it back', async () => {
    const mine = doc(as('wren'), WARDENS, 'wren');
    await assertSucceeds(setDoc(mine, written()));
    await assertSucceeds(getDoc(mine));
    // And write it again, changed, and with no blueprint.
    await assertSucceeds(setDoc(mine, written({ name: 'Wren of the West', blueprint: null })));
  });

  it('let a guest keep a save too', async () => {
    await assertSucceeds(setDoc(doc(guest('visitor'), WARDENS, 'visitor'), written()));
  });

  it("keep everyone else out of a Warden's save", async () => {
    await setDoc(doc(as('wren'), WARDENS, 'wren'), written());
    await assertFails(getDoc(doc(as('rook'), WARDENS, 'wren')));
    await assertFails(setDoc(doc(as('rook'), WARDENS, 'wren'), written()));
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
    const refused: Record<string, unknown>[] = [
      written({ admin: true }),
      written({ v: 2 }),
      written({ name: '' }),
      written({ name: 'x'.repeat(65) }),
      written({ name: 7 }),
      written({ nameAt: -1 }),
      written({ nameAt: 1.5 }),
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

  it('keep everything else closed', async () => {
    await assertFails(setDoc(doc(as('wren'), 'anything', 'else'), { a: 1 }));
    await assertFails(getDoc(doc(as('wren'), 'anything', 'else')));
    await assertFails(setDoc(doc(as('wren'), WARDENS, 'wren', 'notes', 'one'), { a: 1 }));
  });
});
