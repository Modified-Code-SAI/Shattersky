import type { ClientMessage, LobbyView, ServerMessage } from '@shattersky/protocol';
import { createSkirmishSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import type { MatchLink, Welcome } from './live-session.ts';
import { UNREACHABLE } from './lobby.ts';
import {
  OPEN_TIMEOUT_MS,
  Online,
  inviteUrl,
  parseDeepLink,
  serverAddress,
  spectateUrl,
  type OnlineOptions,
} from './online.ts';
import type { KeyValueStore } from './settings.ts';

function memory(first: Record<string, string> = {}): KeyValueStore & { all: Map<string, string> } {
  const all = new Map(Object.entries(first));
  return {
    all,
    getItem: (key) => all.get(key) ?? null,
    setItem: (key, value) => void all.set(key, value),
    removeItem: (key) => void all.delete(key),
  };
}

const LOBBY: LobbyView = {
  code: 'SKYAB',
  mode: 'duel',
  length: 'quick',
  host: 0,
  started: false,
  seats: [
    { seat: 0, team: 0, kind: 'human', name: 'Ash', connected: true },
    { seat: 1, team: 1, kind: 'open', name: null, connected: false },
  ],
};

const WELCOME: Welcome = {
  type: 'welcome',
  player: 0,
  setup: createSkirmishSetup(1),
  snapshot: null,
};

/** Playing online with a server the test plays: each line opened is kept, or refused. */
function online(
  address: string,
  extra: Partial<OnlineOptions> & { reachable?: () => boolean } = {},
) {
  const lines: { link: MatchLink; sent: ClientMessage[] }[] = [];
  const waits: { run: () => void; ms: number }[] = [];
  const welcomes: (LobbyView | null)[] = [];
  let changes = 0;
  let gaveUp = 0;
  const store = extra.store ?? memory();
  const tabStore = extra.tabStore ?? memory();
  const made = new Online({
    query: new URLSearchParams(address),
    built: undefined,
    store,
    tabStore,
    page: 'https://example.test/game/',
    changed: () => {
      changes += 1;
    },
    onWelcome: (_link, _welcome, _early, lobby) => welcomes.push(lobby),
    onGaveUp: () => {
      gaveUp += 1;
    },
    open: () => {
      if (extra.reachable?.() === false) return Promise.reject(new Error('refused'));
      const sent: ClientMessage[] = [];
      const link: MatchLink = {
        send: (message) => sent.push(message),
        onMessage: () => undefined,
        onClose: () => undefined,
        close: () => undefined,
      };
      lines.push({ link, sent });
      return Promise.resolve(link);
    },
    later: (run, ms) => waits.push({ run, ms }),
    ...extra,
  });
  return {
    made,
    lines,
    waits,
    welcomes,
    store,
    tabStore,
    changes: () => changes,
    gaveUp: () => gaveUp,
    /** Lets the promises of a try settle. */
    settle: async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    },
    say: (message: ServerMessage) => lines.at(-1)?.link.onMessage(message),
  };
}

describe('where the match server is', () => {
  it('is the address in the address bar, or else the one the game was built with', () => {
    const none = new URLSearchParams('');
    expect(serverAddress(none, undefined)).toBeNull();
    expect(serverAddress(none, '')).toBeNull();
    expect(serverAddress(none, 'wss://play.example.test/match')).toBe(
      'wss://play.example.test/match',
    );
    const asked = new URLSearchParams('server=ws://localhost:8080/match');
    expect(serverAddress(asked, 'wss://play.example.test/match')).toBe('ws://localhost:8080/match');
    expect(serverAddress(new URLSearchParams('server=loopback'), undefined)).toBe('loopback');
  });

  it('is nothing for an address no line can be opened to', () => {
    expect(serverAddress(new URLSearchParams('server=https://example.test'), undefined)).toBeNull();
    expect(serverAddress(new URLSearchParams('server=javascript:alert(1)'), undefined)).toBeNull();
    expect(serverAddress(new URLSearchParams('server=wss://a b'), undefined)).toBeNull();
  });
});

describe('playing online', () => {
  it('says when there is no server to call, and offers the stand-in', () => {
    const { made } = online('');
    expect(made.model()).toMatchObject({ available: false, standIn: false, lobby: null });
    made.create('duel');
    expect(made.model().busy).toBe(false);
    made.tryStandIn();
    expect(made.model()).toMatchObject({ available: true, standIn: true });
  });

  it('keeps the name from one visit to the next, and the code from the address', () => {
    const store = memory();
    const first = online('server=ws://localhost:8080/match&join=sky-ab', { store });
    expect(first.made.asked).toBe(true);
    expect(first.made.model()).toMatchObject({ name: '', code: 'SKYAB', canJoin: true });
    first.made.setName('Ash');
    first.made.setCode('sk');
    expect(first.made.model()).toMatchObject({ name: 'Ash', code: 'SK', canJoin: false });
    expect(first.changes()).toBe(2);

    const second = online('server=ws://localhost:8080/match', { store });
    expect(second.made.asked).toBe(false);
    expect(second.made.model()).toMatchObject({ name: 'Ash', code: '' });
  });

  it('starts from the name the Warden chose, until another is typed here', () => {
    const store = memory({ 'shattersky.name.v1': 'Ash' });
    let warden: string | null = null;
    const { made } = online('server=ws://localhost:8080/match', {
      store,
      wardenName: () => warden,
    });
    // No name chosen for the account yet: the one typed here on an earlier visit.
    expect(made.model()).toMatchObject({ name: 'Ash' });
    // The Warden chooses a name, or signs in to an account that holds one.
    warden = 'Wren of the West';
    expect(made.model()).toMatchObject({ name: 'Wren of the West' });
    // A name typed here comes first for the rest of the visit.
    made.setName('Wren');
    warden = 'Somebody Else';
    expect(made.model()).toMatchObject({ name: 'Wren' });
  });

  it('keeps the seat the server gave, and gives a link a friend can open', async () => {
    const tabStore = memory();
    const game = online('server=ws://localhost:8080/match', { tabStore });
    game.made.setName('Ash');
    game.made.create('duel');
    expect(game.made.model().busy).toBe(true);
    await game.settle();
    game.say({ type: 'seated', player: 0, token: 'secret', lobby: LOBBY });
    expect(game.made.hasSeat).toBe(true);
    expect([...tabStore.all.values()]).toEqual(['{"code":"SKYAB","token":"secret"}']);
    const model = game.made.model();
    expect(model.lobby).toMatchObject({ code: 'SKYAB', host: true });
    // The friend needs the same server, since it is not the one the game was built with.
    expect(model.lobby?.link).toBe(
      'https://example.test/game/?join=SKYAB&server=ws%3A%2F%2Flocalhost%3A8080%2Fmatch',
    );
    // In the lobby the seat on offer is the one the player sits in.
    expect(model.comeBack).toBeNull();
  });

  it('gives up the seat when the player leaves the lobby', async () => {
    const tabStore = memory();
    const game = online('server=ws://localhost:8080/match', { tabStore });
    game.made.create('duel');
    await game.settle();
    game.say({ type: 'seated', player: 0, token: 'secret', lobby: LOBBY });
    expect(tabStore.all.size).toBe(1);
    game.made.leave();
    expect(game.lines[0]?.sent.at(-1)).toEqual({ type: 'leave' });
    expect(game.made.hasSeat).toBe(false);
    expect(tabStore.all.size).toBe(0);
  });

  it('offers the way back to a seat kept from before, and takes it', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"secret"}' });
    const game = online('server=ws://localhost:8080/match', { tabStore });
    expect(game.made.hasSeat).toBe(true);
    expect(game.made.model().comeBack).toBe('SKYAB');
    game.made.comeBack();
    await game.settle();
    expect(game.lines[0]?.sent[0]).toMatchObject({
      type: 'hello',
      matchId: 'SKYAB',
      token: 'secret',
    });
    game.say({ ...WELCOME, snapshot: null });
    expect(game.welcomes).toEqual([null]);
  });

  it('forgets a seat the server no longer knows', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"old"}' });
    const game = online('server=ws://localhost:8080/match', { tabStore });
    game.made.comeBack();
    await game.settle();
    game.say({ type: 'error', reason: 'badToken' });
    expect(game.made.hasSeat).toBe(false);
    expect(tabStore.all.size).toBe(0);
    expect(game.made.model()).toMatchObject({
      comeBack: null,
      error: 'The match server no longer knows your seat in that match.',
    });
  });

  it('keeps a seat the server was too busy to give back', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"secret"}' });
    const game = online('server=ws://localhost:8080/match', { tabStore });
    game.made.comeBack();
    await game.settle();
    game.say({ type: 'error', reason: 'serverBusy' });
    expect(game.made.model().comeBack).toBe('SKYAB');
  });

  it('reads nothing from a seat that was not written by the game', () => {
    for (const text of ['', 'not json', '[]', '{"code":"SKYAB"}', '{"code":1,"token":2}']) {
      const tabStore = memory({ 'shattersky.seat.v1': text });
      expect(online('server=ws://localhost:8080/match', { tabStore }).made.hasSeat, text).toBe(
        false,
      );
    }
  });

  it('tries again by itself to come back to a running match, a little later each time', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"secret"}' });
    let up = false;
    const game = online('server=ws://localhost:8080/match', { tabStore, reachable: () => up });
    expect(game.made.comeBackByItself()).toBe(true);
    await game.settle();
    // The server could not be reached: another try is set for later.
    expect(game.waits.map((wait) => wait.ms)).toEqual([1000]);
    game.waits[0]?.run();
    await game.settle();
    expect(game.waits.map((wait) => wait.ms)).toEqual([1000, 2000]);
    expect(game.gaveUp()).toBe(0);

    // The server is back: the next try gets through and nothing more is set.
    up = true;
    game.waits[1]?.run();
    await game.settle();
    expect(game.lines).toHaveLength(1);
    game.say({ ...WELCOME, snapshot: null });
    expect(game.welcomes).toHaveLength(1);
    expect(game.waits).toHaveLength(2);
    expect(game.made.hasSeat).toBe(true);
  });

  it('gives up after a while, and at once when the server refuses', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"secret"}' });
    const down = online('server=ws://localhost:8080/match', { tabStore, reachable: () => false });
    down.made.comeBackByItself();
    await down.settle();
    for (let i = 0; i < 5; i++) {
      down.waits[i]?.run();
      await down.settle();
    }
    expect(down.waits.map((wait) => wait.ms)).toEqual([1000, 2000, 4000, 8000, 15000]);
    expect(down.gaveUp()).toBe(1);
    // The seat is kept: the menu still offers the way back.
    expect(down.made.model().comeBack).toBe('SKYAB');

    const refused = online('server=ws://localhost:8080/match', { tabStore });
    refused.made.comeBackByItself();
    await refused.settle();
    refused.say({ type: 'error', reason: 'matchOver' });
    expect(refused.gaveUp()).toBe(1);
    expect(refused.waits).toEqual([]);
    expect(refused.made.hasSeat).toBe(false);
  });

  it('gives a line a while to open, and lets go of one that opens too late', async () => {
    const waits: { run: () => void; ms: number }[] = [];
    const opened: (() => void)[] = [];
    let closed = 0;
    const made = new Online({
      query: new URLSearchParams(''),
      built: 'wss://play.example.test/match',
      store: null,
      tabStore: null,
      page: null,
      changed: () => undefined,
      onWelcome: () => undefined,
      onGaveUp: () => undefined,
      later: (run, ms) => waits.push({ run, ms }),
      // A server that is slow to wake: the socket opens when the test says.
      socket: () => ({
        readyState: 0,
        send: () => undefined,
        close: () => {
          closed += 1;
        },
        addEventListener: (type: string, handler: (event: never) => void) => {
          if (type === 'open') opened.push(handler as () => void);
        },
      }),
    });
    made.create('duel');
    expect(made.model().busy).toBe(true);
    expect(waits.map((wait) => wait.ms)).toEqual([OPEN_TIMEOUT_MS]);
    waits[0]?.run();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(made.model()).toMatchObject({ busy: false, error: UNREACHABLE });
    // The line opens after all: nobody is waiting for it, so it is closed.
    opened[0]?.();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(closed).toBe(1);
    expect(made.model().lobby).toBeNull();
  });

  it('stops trying when the player leaves, and has nothing to come back to with no seat', async () => {
    const none = online('server=ws://localhost:8080/match');
    expect(none.made.comeBackByItself()).toBe(false);

    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"SKYAB","token":"secret"}' });
    const game = online('server=ws://localhost:8080/match', { tabStore, reachable: () => false });
    game.made.comeBackByItself();
    await game.settle();
    game.made.leave();
    game.waits[0]?.run();
    await game.settle();
    expect(game.waits).toHaveLength(1);
    // Walking away from a line that dropped keeps the seat. Walking out of the match does not.
    expect(game.made.hasSeat).toBe(true);
    game.made.forget();
    expect(game.made.hasSeat).toBe(false);
  });

  it('parses ?join=, ?spectate=, ?match=, and ?code= deep links and builds invite & spectate URLs', () => {
    expect(parseDeepLink(new URLSearchParams('join=sky-ab'))).toEqual({
      kind: 'join',
      code: 'SKYAB',
    });
    expect(parseDeepLink(new URLSearchParams('spectate=sky-ab'))).toEqual({
      kind: 'spectate',
      code: 'SKYAB',
    });
    expect(parseDeepLink(new URLSearchParams('match=bcdfg'))).toEqual({
      kind: 'join',
      code: 'BCDFG',
    });
    expect(parseDeepLink(new URLSearchParams('code=hjkm-n'))).toEqual({
      kind: 'join',
      code: 'HJKMN',
    });
    expect(parseDeepLink(new URLSearchParams(''))).toBeNull();

    const specGame = online('server=ws://localhost:8080/match&spectate=sky-ab');
    expect(specGame.made.asked).toBe(true);
    expect(specGame.made.askedSpectate).toBe(true);
    expect(specGame.made.spectateCode).toBe('SKYAB');
    expect(specGame.made.model()).toMatchObject({ code: 'SKYAB', canJoin: true });

    const matchLegacy = online('server=ws://localhost:8080/match&match=bcdfg');
    expect(matchLegacy.made.asked).toBe(true);
    expect(matchLegacy.made.askedSpectate).toBe(false);
    expect(matchLegacy.made.model().code).toBe('BCDFG');

    const codeLegacy = online('server=ws://localhost:8080/match&code=hjkm-n');
    expect(codeLegacy.made.asked).toBe(true);
    expect(codeLegacy.made.model().code).toBe('HJKMN');

    // Invite & spectate URL helpers (both instance methods and standalone functions).
    expect(specGame.made.inviteUrl('sky-ab')).toBe(
      'https://example.test/game/?join=SKYAB&server=ws%3A%2F%2Flocalhost%3A8080%2Fmatch',
    );
    expect(specGame.made.spectateUrl('sky-ab')).toBe(
      'https://example.test/game/?spectate=SKYAB&server=ws%3A%2F%2Flocalhost%3A8080%2Fmatch',
    );
    expect(inviteUrl('SKYAB', 'https://play.example.test/')).toBe(
      'https://play.example.test/?join=SKYAB',
    );
    expect(spectateUrl('SKYAB', 'https://play.example.test/')).toBe(
      'https://play.example.test/?spectate=SKYAB',
    );
    expect(inviteUrl('', 'https://play.example.test/')).toBeNull();
    expect(spectateUrl('SKYAB', null)).toBeNull();
  });

  it('supports spectate(code) and expedition mode creation & quick-match on Online controller', async () => {
    const tabStore = memory({ 'shattersky.seat.v1': '{"code":"OLDCD","token":"keep-me"}' });
    const game = online('server=ws://localhost:8080/match', { tabStore });
    game.made.setName('Watcher');
    game.made.spectate('sky-ab');
    await game.settle();
    expect(game.lines[0]?.sent[0]).toMatchObject({
      type: 'spectateMatch',
      name: 'Watcher',
      code: 'SKYAB',
    });
    game.say({
      type: 'seated',
      player: 0,
      token: 'spec-tok',
      lobby: { ...LOBBY, spectators: 1 },
      spectating: true,
    });
    // Leaving a spectated lobby does not clobber a previously kept player seat.
    game.made.leave();
    expect(game.made.hasSeat).toBe(true);

    const coop = online('server=ws://localhost:8080/match');
    coop.made.setName('Vessa');
    coop.made.create('expedition', undefined, 3);
    await coop.settle();
    expect(coop.lines[0]?.sent[0]).toMatchObject({
      type: 'createMatch',
      name: 'Vessa',
      mode: 'expedition',
      seats: 2,
      expeditionStage: 3,
    });

    coop.made.quickMatch('expedition', undefined, 5);
    await coop.settle();
    expect(coop.lines[1]?.sent[0]).toMatchObject({
      type: 'findMatch',
      name: 'Vessa',
      mode: 'expedition',
      seats: 2,
      expeditionStage: 5,
    });
  });
});
