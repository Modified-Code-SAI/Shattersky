import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { StructureSetup } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { loadBlueprint, saveBlueprint, type Blueprint } from '../game/blueprint.ts';
import type { KeyValueStore } from '../game/settings.ts';
import type { MatchOverModel, StandingModel } from '../ui/match-over.ts';
import { Account } from './account.ts';
import type { CloudUser } from './cloud.ts';
import { openStandIn, STAND_IN_USER, type StandIn } from './stand-in.ts';

const data = indexGameData(GAME_DATA);

const CORE: StructureSetup = { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 };
const TURRET: StructureSetup = {
  type: 'boltTurret',
  tile: { tx: 14, ty: 14 },
  facing: 1,
  level: 1,
};
const WALL: StructureSetup = { type: 'wall', tile: { tx: 17, ty: 17 }, facing: 0, level: 1 };

const FIRST: Blueprint = { tier: 1, layout: [CORE, TURRET] };
const SECOND: Blueprint = { tier: 1, layout: [CORE, TURRET, WALL] };
const THIRD: Blueprint = { tier: 1, layout: [CORE, WALL] };

function memoryStore(): KeyValueStore & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

/** The time, which a test moves on by hand. */
const clock = { now: 1_000 };

/** One computer: a browser with its own storage, playing the game. */
function computer(cloudStore: KeyValueStore | null, user?: CloudUser) {
  const store = memoryStore();
  let standIn: StandIn | null = null;
  const heard: (Blueprint | null)[] = [];
  /** Starts the game on this computer, as loading the page does. */
  const open = (): Account => {
    const account = new Account({
      store,
      data,
      openCloud:
        cloudStore === null
          ? null
          : () => {
              standIn = openStandIn({ session: store, cloud: cloudStore, user });
              return Promise.resolve(standIn);
            },
      now: () => clock.now,
    });
    account.listen({
      onChange: () => undefined,
      onBlueprint: (blueprint) => heard.push(blueprint),
    });
    account.start();
    return account;
  };
  /** What the game does when the player presses "Save as blueprint". */
  const build = (account: Account, blueprint: Blueprint): void => {
    saveBlueprint(store, blueprint);
    account.blueprintSaved(blueprint);
  };
  return {
    store,
    heard,
    open,
    build,
    get standIn(): StandIn {
      if (standIn === null) throw new Error('The online service was never opened.');
      return standIn;
    },
  };
}

function matchOver(
  outcome: MatchOverModel['outcome'],
  own: Partial<StandingModel>,
): MatchOverModel {
  const standing: StandingModel = {
    seat: 0,
    renown: 0,
    teamRenown: 0,
    teamRows: 1,
    place: 1,
    local: true,
    partner: false,
    raids: 0,
    sigils: 0,
    destroyed: 0,
    loot: 0,
    cleanDefenses: 0,
    ...own,
  };
  return {
    outcome,
    endReason: 'timeUp',
    renownTarget: 10,
    teams: false,
    standings: [standing],
    awards: [],
    bestRaid: null,
  };
}

describe('the account, signed out', () => {
  it('keeps the name, the blueprint and the record in the browser', () => {
    const pc = computer(null);
    const account = pc.open();
    expect(account.model()).toMatchObject({
      online: false,
      signedIn: false,
      name: 'Warden',
      keeping: 'browser',
      hasBlueprint: false,
    });

    expect(account.rename('  Austin   of\nIsles ')).toBe(true);
    pc.build(account, FIRST);
    account.matchEnded(matchOver('won', { raids: 2, sigils: 5, destroyed: 9, cleanDefenses: 1 }));
    account.matchEnded(matchOver('lost', { raids: 1, sigils: 1 }));

    // The page is loaded again.
    const again = pc.open();
    expect(again.name).toBe('Austin of Isles');
    expect(again.blueprint).toEqual(FIRST);
    expect(again.model().record).toEqual({
      matches: 2,
      won: 1,
      raids: 3,
      sigils: 6,
      destroyed: 9,
      cleanDefenses: 1,
    });
    expect(again.model().keeping).toBe('browser');
  });

  it('refuses a name with nothing in it, and cuts a long one', () => {
    const account = computer(null).open();
    expect(account.rename('   \n ')).toBe(false);
    expect(account.name).toBe('Warden');
    expect(account.model().notice).toContain('at least one letter');
    expect(account.rename('A'.repeat(60))).toBe(true);
    expect(account.name).toBe('A'.repeat(16));
  });

  it('takes a blueprint saved before accounts existed and migrates it into the account save', () => {
    const pc = computer(null);
    pc.store.setItem('shattersky.blueprint.v1', JSON.stringify(FIRST));
    expect(pc.open().blueprint).toEqual(FIRST);
    expect(pc.store.getItem('shattersky.blueprint.v1')).toBeNull();
    expect(loadBlueprint(pc.store, data)).toEqual(FIRST);
  });

  it('survives a damaged save and a browser with no storage', () => {
    const pc = computer(null);
    pc.store.setItem('shattersky.account.v1', '{broken');
    expect(pc.open().name).toBe('Warden');

    const account = new Account({ store: null, data, openCloud: null, now: () => 1 });
    account.rename('Nobody');
    account.blueprintSaved(FIRST);
    expect(account.name).toBe('Nobody');
    expect(account.blueprint).toEqual(FIRST);
  });

  it('gives no proof of who the player is where no online service is set up', async () => {
    expect(await computer(null).open().idToken()).toBeNull();
  });

  it('does not load the online service until the player signs in', async () => {
    const pc = computer(memoryStore());
    const account = pc.open();
    await account.settled();
    expect(account.model()).toMatchObject({ online: true, signedIn: false, keeping: 'browser' });
    expect(() => pc.standIn).toThrow();
  });
});

describe('the account, signed in', () => {
  it('saves to the account, and loads on another computer', async () => {
    const cloud = memoryStore();
    const home = computer(cloud);
    const atHome = home.open();
    atHome.rename('Austin');
    home.build(atHome, FIRST);
    atHome.matchEnded(matchOver('won', { raids: 1, sigils: 3 }));

    await atHome.signInWithGoogle();
    expect(atHome.model()).toMatchObject({
      signedIn: true,
      signedInAs: STAND_IN_USER.name,
      keeping: 'account',
    });
    expect(atHome.model().notice).toContain('now saved to your account');

    // Another computer, which has never seen the game.
    const work = computer(cloud);
    const atWork = work.open();
    expect(atWork.blueprint).toBeNull();
    await atWork.signInWithGoogle();
    expect(atWork.name).toBe('Austin');
    expect(atWork.blueprint).toEqual(FIRST);
    expect(atWork.model().record).toMatchObject({ matches: 1, won: 1, sigils: 3 });
    expect(atWork.model().keeping).toBe('account');
    // The game was told, and the browser holds it for the next visit.
    expect(work.heard).toEqual([FIRST]);
    expect(loadBlueprint(work.store, data)).toEqual(FIRST);
    // Loading changed nothing, so nothing was written back.
    expect(work.standIn.writes).toBe(0);
  });

  it('is signed in again the next time, and picks up what another computer saved', async () => {
    const cloud = memoryStore();
    const home = computer(cloud);
    const work = computer(cloud);
    const atHome = home.open();
    home.build(atHome, FIRST);
    await atHome.signInWithGoogle();
    const atWork = work.open();
    await atWork.signInWithGoogle();

    clock.now += 60_000;
    work.build(atWork, SECOND);
    atWork.rename('Skyward');
    await atWork.settled();
    expect(atWork.model().keeping).toBe('account');

    // Home is opened again the next day. Nobody presses anything.
    const nextDay = home.open();
    expect(nextDay.blueprint).toEqual(FIRST);
    expect(nextDay.model().keeping).toBe('saving');
    // The service is opened, says who is signed in, and the save follows.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextDay.settled();
    expect(nextDay.model()).toMatchObject({ signedIn: true, keeping: 'account', name: 'Skyward' });
    expect(nextDay.blueprint).toEqual(SECOND);
    expect(nextDay.model().notice).toContain('another computer');
    expect(home.heard.at(-1)).toEqual(SECOND);
  });

  it('keeps what each of two computers saved while both were signed in', async () => {
    const cloud = memoryStore();
    const home = computer(cloud);
    const work = computer(cloud);
    const atHome = home.open();
    const atWork = work.open();
    await atHome.signInWithGoogle();
    await atWork.signInWithGoogle();

    clock.now += 1_000;
    home.build(atHome, FIRST);
    await atHome.settled();
    // Work has not heard of that blueprint, and only changes the name.
    clock.now += 1_000;
    atWork.rename('Skyward');
    await atWork.settled();

    const fresh = computer(cloud);
    const account = fresh.open();
    await account.signInWithGoogle();
    expect(account.blueprint).toEqual(FIRST);
    expect(account.name).toBe('Skyward');
    // And work got the blueprint along the way.
    expect(atWork.blueprint).toEqual(FIRST);
  });

  it('never counts a match twice, and never loses one', async () => {
    const cloud = memoryStore();
    const home = computer(cloud);
    const work = computer(cloud);
    const atHome = home.open();
    const atWork = work.open();
    // Two matches at home before signing in, one at work.
    atHome.matchEnded(matchOver('won', { sigils: 3 }));
    atHome.matchEnded(matchOver('lost', { sigils: 1 }));
    atWork.matchEnded(matchOver('won', { sigils: 2 }));

    await atHome.signInWithGoogle();
    await atWork.signInWithGoogle();
    expect(atWork.model().record).toMatchObject({ matches: 3, won: 2, sigils: 6 });

    // Signing out and in again adds nothing.
    await atWork.signOut();
    await atWork.signInWithGoogle();
    expect(atWork.model().record).toMatchObject({ matches: 3, won: 2, sigils: 6 });

    clock.now += 1_000;
    atWork.matchEnded(matchOver('won', { sigils: 3 }));
    await atWork.settled();
    atHome.retry();
    await atHome.settled();
    expect(atHome.model().record).toMatchObject({ matches: 4, won: 3, sigils: 9 });
  });

  it("puts this browser's stronghold aside when the account has another, and brings it back", async () => {
    const cloud = memoryStore();
    const home = computer(cloud);
    const atHome = home.open();
    home.build(atHome, FIRST);
    await atHome.signInWithGoogle();

    // At a friend's, a stronghold is built before signing in.
    const friend = computer(cloud);
    const there = friend.open();
    clock.now += 5_000;
    friend.build(there, THIRD);
    await there.signInWithGoogle();
    expect(there.blueprint).toEqual(FIRST);
    expect(there.model()).toMatchObject({ hasSetAside: true });
    expect(there.model().notice).toContain('put aside');
    // What the account holds is untouched.
    await atHome.signOut();
    await atHome.signInWithGoogle();
    expect(atHome.blueprint).toEqual(FIRST);

    clock.now += 1_000;
    there.bringBackSetAside();
    await there.settled();
    expect(there.blueprint).toEqual(THIRD);
    expect(friend.heard.at(-1)).toEqual(THIRD);
    expect(loadBlueprint(friend.store, data)).toEqual(THIRD);
    // The one it replaced can still be had back, also after a reload.
    expect(friend.open().model().hasSetAside).toBe(true);
    atHome.retry();
    await atHome.settled();
    expect(atHome.blueprint).toEqual(THIRD);
  });

  it("does not hand one account's stronghold to the next account on the same computer", async () => {
    const cloud = memoryStore();
    const sister: CloudUser = { uid: 'sister', name: 'Sister', guest: false };
    const brother: CloudUser = { uid: 'brother', name: 'Brother', guest: false };

    const store = computer(cloud, sister);
    const hers = store.open();
    hers.rename('Wren');
    store.build(hers, FIRST);
    await hers.signInWithGoogle();
    await hers.signOut();
    expect(hers.model()).toMatchObject({ signedIn: false, keeping: 'browser' });
    expect(hers.model().notice).toContain('Signed out');

    // The same browser, another player.
    const his = new Account({
      store: store.store,
      data,
      openCloud: () => Promise.resolve(openStandIn({ session: store.store, cloud, user: brother })),
      now: () => clock.now,
    });
    await his.signInWithGoogle();
    expect(his.name).toBe('Warden');
    expect(his.blueprint).toBeNull();
    expect(his.model().record.matches).toBe(0);

    // Her account still has everything.
    const elsewhere = computer(cloud, sister);
    const again = elsewhere.open();
    await again.signInWithGoogle();
    expect(again.name).toBe('Wren');
    expect(again.blueprint).toEqual(FIRST);
  });

  it('keeps playing when the account cannot be reached, and catches up after', async () => {
    const cloud = memoryStore();
    const pc = computer(cloud);
    const account = pc.open();
    await account.signInWithGoogle();

    pc.standIn.down = true;
    clock.now += 1_000;
    pc.build(account, FIRST);
    account.rename('Offline');
    await account.settled();
    expect(account.blueprint).toEqual(FIRST);
    expect(account.model().keeping).toBe('waiting');
    expect(account.model().notice).toContain('could not be reached');
    // A reload while it is down loses nothing.
    expect(loadBlueprint(pc.store, data)).toEqual(FIRST);

    pc.standIn.down = false;
    account.retry();
    await account.settled();
    expect(account.model().keeping).toBe('account');

    const other = computer(cloud);
    const there = other.open();
    await there.signInWithGoogle();
    expect(there.blueprint).toEqual(FIRST);
    expect(there.name).toBe('Offline');
  });

  it('says so when the sign-in does not go through, and stays signed out', async () => {
    const pc = computer(memoryStore());
    const account = pc.open();
    // The service is opened by a first try that goes through, then goes down.
    await account.signInWithGoogle();
    await account.signOut();
    pc.standIn.down = true;
    await account.signInWithGoogle();
    expect(account.model()).toMatchObject({ signedIn: false, busy: false, keeping: 'browser' });
    expect(account.model().notice).toContain('could not be reached');
  });

  it('leaves alone an account saved by a newer build of the game', async () => {
    const cloud = memoryStore();
    const pc = computer(cloud);
    const account = pc.open();
    pc.build(account, FIRST);
    const future = { v: 99, name: 'From the future', nameAt: 5, somethingNew: true };
    cloud.setItem('shattersky.stand-in.wardens', JSON.stringify({ [STAND_IN_USER.uid]: future }));

    await account.signInWithGoogle();
    expect(account.model().keeping).toBe('waiting');
    expect(account.name).toBe('Warden');
    expect(pc.standIn.writes).toBe(0);
    expect(JSON.parse(cloud.getItem('shattersky.stand-in.wardens') ?? '{}')).toEqual({
      [STAND_IN_USER.uid]: future,
    });
  });

  it('trusts nothing it reads from the account', async () => {
    const cloud = memoryStore();
    const hostile = {
      v: 1,
      name: { toString: 'x' },
      nameAt: 'yesterday',
      blueprint: { tier: 99, layout: [{ type: 'constructor', tile: { tx: 0.5, ty: 1 } }] },
      blueprintAt: -4,
      record: { matches: 1.5, won: -2, sigils: Number.MAX_SAFE_INTEGER, raids: '7' },
      recordAt: 10,
    };
    cloud.setItem('shattersky.stand-in.wardens', JSON.stringify({ [STAND_IN_USER.uid]: hostile }));
    const account = computer(cloud).open();
    await account.signInWithGoogle();
    expect(account.name).toBe('Warden');
    expect(account.blueprint).toBeNull();
    expect(account.model().record).toEqual({
      matches: 0,
      won: 0,
      raids: 0,
      sigils: 1_000_000_000,
      destroyed: 0,
      cleanDefenses: 0,
    });
  });

  it('gives the match server proof of who the player is, as a guest when need be', async () => {
    const cloud = memoryStore();
    const pc = computer(cloud);
    const account = pc.open();
    pc.build(account, FIRST);
    expect(await account.idToken()).toBe('stand-in-token-for-stand-in-guest');
    await account.settled();
    expect(account.uid).toBe('stand-in-guest');
    // A guest is not "signed in": their account lives in this browser alone.
    expect(account.model()).toMatchObject({ signedIn: false, keeping: 'browser' });

    // Signing in with Google keeps the guest's account and everything in it.
    await account.signInWithGoogle();
    expect(account.uid).toBe('stand-in-guest');
    expect(account.model()).toMatchObject({ signedIn: true, hasSetAside: false });
    expect(account.blueprint).toEqual(FIRST);
    expect(await account.signedInToken()).toBe('stand-in-token-for-stand-in-guest');
  });

  it('loads and sanitises live multiplayer standings when signed in', async () => {
    const cloud = memoryStore();
    cloud.setItem(
      'shattersky.stand-in.standings',
      JSON.stringify({
        [STAND_IN_USER.uid]: { rating: 1420, matches: 8, won: 5, renown: 27 },
      }),
    );
    const pc = computer(cloud);
    const account = pc.open();
    expect(account.signedInToken()).toBeNull();
    await account.signInWithGoogle();
    expect(account.model().standings).toEqual({
      rating: 1420,
      league: 'Starsteel',
      matches: 8,
      won: 5,
      renown: 27,
    });
    await account.signOut();
    expect(account.model().standings).toBeUndefined();
  });

  it('memoizes communityModel between unchanged reads and reports offline notice when cloud queries fail', async () => {
    const cloud = memoryStore();
    const pc = computer(cloud);
    const account = pc.open();
    await account.signInWithGoogle();

    const first = account.communityModel();
    const second = account.communityModel();
    expect(second).toBe(first);

    account.rename('Vanguard');
    const afterRename = account.communityModel();
    expect(afterRename).not.toBe(first);
    expect(afterRename.leaderboard.some((row) => row.local && row.name === 'Vanguard')).toBe(true);

    pc.standIn.down = true;
    await account.refreshCommunity();
    expect(account.communityModel().notice).toContain('offline');
  });

  it('notifies listeners on clearNotice(), supports listen() unsubscribe, and clears ownStronghold on sign-out', async () => {
    const cloud = memoryStore();
    const pc = computer(cloud);
    const account = pc.open();
    let notifications = 0;
    const unlisten = account.listen({
      onChange: () => {
        notifications += 1;
      },
      onBlueprint: () => undefined,
    });

    // Trigger a validation notice, then verify clearNotice() clears it and notifies listeners.
    expect(account.rename('   ')).toBe(false);
    expect(account.model().notice).not.toBeNull();
    const beforeClear = notifications;
    account.clearNotice();
    expect(account.model().notice).toBeNull();
    expect(notifications).toBe(beforeClear + 1);

    // Publishing a stronghold sets ownStronghold; signing out clears it.
    await account.signInWithGoogle();
    pc.build(account, FIRST);
    expect(await account.publishStronghold('Citadel Alpha', FIRST, 'highmeadow', 2)).not.toBeNull();
    expect(account.communityModel().strongholds.find((s) => s.own)?.title).toBe('Citadel Alpha');
    await account.signOut();
    expect(account.communityModel().strongholds.find((s) => s.own)).toBeUndefined();

    // Unsubscribing stops further notifications.
    const afterSignOut = notifications;
    unlisten();
    account.rename('Quiet');
    expect(notifications).toBe(afterSignOut);
  });
});
