/*
 * The game's own connection to Firebase (`firebase.ts`), tried against the
 * Firebase emulator with the database's real rules: a guest signs in, saves,
 * loads, and is refused what the rules refuse.
 *
 * The Google sign-in window needs a browser, so it is not tried here.
 *
 * These tests need the emulator, so `pnpm test` passes them by. `pnpm rules`
 * starts the emulator and runs them.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../game/blueprint.ts';
import { CloudError, type CloudUser } from './cloud.ts';
import { emulatorHosts } from './emulator-hosts.ts';
import { EMULATOR_SETTINGS } from './firebase-config.ts';
import { openFirebase } from './firebase.ts';
import { emptySave, sanitiseSave, saveToPlain, type WardenSave } from './save.ts';

const hosts = emulatorHosts();
const emulator = hosts.firestore !== undefined && hosts.auth !== undefined;

const data = indexGameData(GAME_DATA);

const BLUEPRINT: Blueprint = {
  tier: 1,
  layout: [
    { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
    { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 1, level: 1 },
  ],
};

const SAVE: WardenSave = {
  ...emptySave(),
  name: 'Wren',
  nameAt: 1_700_000_000_000,
  blueprint: BLUEPRINT,
  blueprintAt: 1_700_000_000_500,
  record: { matches: 3, won: 2, raids: 5, sigils: 9, destroyed: 40, cleanDefenses: 1 },
  recordAt: 1_700_000_001_000,
};

async function failure(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return 'nothing went wrong';
  } catch (error) {
    return error instanceof CloudError ? error.failure : `not a CloudError: ${String(error)}`;
  }
}

describe.skipIf(!emulator)('the connection to Firebase', () => {
  it('signs a guest in, saves their Warden and loads it back', async () => {
    const cloud = openFirebase(EMULATOR_SETTINGS, true, 'guest');
    const seen: (CloudUser | null)[] = [];
    const stop = cloud.watch((user) => seen.push(user));

    // Nobody is signed in, so there is no proof of anybody.
    expect(await cloud.idToken()).toBeNull();

    const guest = await cloud.signInAsGuest();
    expect(guest).toMatchObject({ guest: true, name: null });
    expect(guest.uid).not.toBe('');
    expect(seen.at(0)).toBeNull();
    expect(seen.at(-1)).toEqual(guest);

    expect(await cloud.load(guest.uid)).toBeNull();
    await cloud.save(guest.uid, saveToPlain(SAVE));
    expect(sanitiseSave(await cloud.load(guest.uid), data)).toEqual(SAVE);

    // Saved again, changed and with no blueprint.
    const later = { ...SAVE, name: 'Wren of the West', blueprint: null, blueprintAt: 0 };
    await cloud.save(guest.uid, saveToPlain(later));
    expect(sanitiseSave(await cloud.load(guest.uid), data)).toEqual(later);

    // Proof of who they are, for the match server: three parts with dots between.
    expect((await cloud.idToken())?.split('.')).toHaveLength(3);

    stop();
    await cloud.signOut();
  });

  it('is refused what the rules refuse, and says so in its own words', async () => {
    const cloud = openFirebase(EMULATOR_SETTINGS, true, 'refused');
    const guest = await cloud.signInAsGuest();

    // Another Warden's save.
    expect(await failure(cloud.load('somebody-else'))).toBe('refused');
    expect(await failure(cloud.save('somebody-else', saveToPlain(SAVE)))).toBe('refused');
    // A save with something in it that does not belong.
    expect(await failure(cloud.save(guest.uid, { ...saveToPlain(SAVE), rating: 3000 }))).toBe(
      'refused',
    );

    await cloud.save(guest.uid, saveToPlain(SAVE));
    await cloud.signOut();
    // Signed out, even their own.
    expect(await failure(cloud.load(guest.uid))).toBe('refused');
    expect(await cloud.idToken()).toBeNull();
  });

  it('gives each guest an account of their own', async () => {
    const one = openFirebase(EMULATOR_SETTINGS, true, 'one');
    const two = openFirebase(EMULATOR_SETTINGS, true, 'two');
    const first = await one.signInAsGuest();
    const second = await two.signInAsGuest();
    expect(first.uid).not.toBe(second.uid);
    await one.save(first.uid, saveToPlain(SAVE));
    expect(await failure(two.load(first.uid))).toBe('refused');
    expect(await two.load(second.uid)).toBeNull();
  });
});
