import { PROTOCOL_VERSION, type ClientMessage, type LobbyView } from '@shattersky/protocol';
import { GAME_DATA } from '@shattersky/data';
import { createSkirmishSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import type { MatchLink, Welcome } from './live-session.ts';
import {
  Lobby,
  UNREACHABLE,
  tidyCode,
  tidyName,
  type LobbyListener,
  type LobbyState,
  type SavedSeat,
} from './lobby.ts';

/** A line the test holds both ends of. */
function line(): { link: MatchLink; sent: ClientMessage[]; closed: () => boolean } {
  const sent: ClientMessage[] = [];
  let closed = false;
  const link: MatchLink = {
    send: (message) => sent.push(message),
    onMessage: () => undefined,
    onClose: () => undefined,
    close: () => {
      closed = true;
    },
  };
  return { link, sent, closed: () => closed };
}

function view(names: readonly (string | null)[], started = false): LobbyView {
  return {
    code: 'SKYAB',
    mode: 'duel',
    length: 'quick',
    host: 0,
    started,
    seats: names.map((name, seat) => ({
      seat,
      team: seat,
      kind: name === null ? ('open' as const) : ('human' as const),
      name,
      connected: name !== null,
    })),
  };
}

const WELCOME: Welcome = {
  type: 'welcome',
  player: 0,
  setup: createSkirmishSetup(1),
  snapshot: null,
};

/** A lobby whose line the test opens by hand. */
function lobbyWith(end = line()) {
  const states: LobbyState[] = [];
  const seats: SavedSeat[] = [];
  const welcomes: Parameters<LobbyListener['onWelcome']>[] = [];
  let open: (() => void) | null = null;
  let refuse: (() => void) | null = null;
  const lobby = new Lobby(
    () =>
      new Promise<MatchLink>((resolve, reject) => {
        open = () => resolve(end.link);
        refuse = () => reject(new Error('SecurityError: insecure'));
      }),
    {
      onChange: (state) => states.push(state),
      onSeat: (saved) => seats.push(saved),
      onWelcome: (...all) => welcomes.push(all),
    },
  );
  return {
    lobby,
    end,
    states,
    seats,
    welcomes,
    open: async () => {
      open?.();
      await Promise.resolve();
    },
    refuse: async () => {
      refuse?.();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('a name and a code as they are sent', () => {
  it('tidies a name and gives an empty one a name', () => {
    expect(tidyName('  Ash   of  the   Vale ')).toBe('Ash of the Vale');
    expect(tidyName('A name far too long to show')).toBe('A name far too l');
    expect(tidyName('   ')).toBe('Warden');
  });

  it('keeps the letters of a code, as capitals', () => {
    expect(tidyCode(' sky-ab9 ')).toBe('SKYAB');
    expect(tidyCode('abcdefgh')).toBe('ABCDE');
  });
});

describe('the lobby of a live match', () => {
  it('makes a match, is seated and follows the lobby as it fills', async () => {
    const made = lobbyWith();
    made.lobby.create('  Ash ', 'duel');
    expect(made.lobby.state).toEqual({ stage: 'connecting' });
    await made.open();
    expect(made.end.sent).toEqual([
      {
        type: 'createMatch',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: GAME_DATA.contentVersion,
        name: 'Ash',
        mode: 'duel',
        seats: 2,
        length: 'quick',
      },
    ]);

    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    expect(made.seats).toEqual([{ code: 'SKYAB', token: 'secret' }]);
    expect(made.lobby.state).toMatchObject({ stage: 'lobby', seat: 0, error: null });

    made.end.link.onMessage({ type: 'lobby', lobby: view(['Ash', 'Brindle']) });
    const state = made.lobby.state;
    expect(state.stage === 'lobby' ? state.lobby.seats[1]?.name : null).toBe('Brindle');
  });

  it('asks for the seats and the mode of each kind of match', async () => {
    for (const [kind, mode, seats] of [
      ['freeForAll3', 'freeForAll', 3],
      ['freeForAll4', 'freeForAll', 4],
      ['teams', 'teams', 4],
    ] as const) {
      const made = lobbyWith();
      made.lobby.create('Ash', kind);
      await made.open();
      expect(made.end.sent[0]).toMatchObject({ type: 'createMatch', mode, seats });
    }
  });

  it('joins by code, and comes back with the code and the token', async () => {
    const joined = lobbyWith();
    joined.lobby.join('', 'skyab');
    await joined.open();
    expect(joined.end.sent[0]).toMatchObject({ type: 'joinMatch', name: 'Warden', code: 'SKYAB' });

    const back = lobbyWith();
    back.lobby.rejoin({ code: 'SKYAB', token: 'secret' });
    await back.open();
    expect(back.end.sent[0]).toMatchObject({ type: 'hello', matchId: 'SKYAB', token: 'secret' });

    const quick = lobbyWith();
    quick.lobby.quickMatch('Ash', 'duel', undefined, 'verified-jwt');
    await quick.open();
    expect(quick.end.sent[0]).toEqual({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Ash',
      mode: 'duel',
      seats: 2,
      length: 'quick',
      idToken: 'verified-jwt',
    });
  });

  it('takes a new seat from the server, and sends what the player asks in the lobby', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'teams');
    // Nothing is sent before the server has seated the player.
    made.lobby.start();
    await made.open();
    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    made.lobby.takeSeat(1);
    made.lobby.start();
    expect(made.end.sent.slice(1)).toEqual([{ type: 'takeSeat', seat: 1 }, { type: 'startMatch' }]);
    // The server answers a move with the new seat.
    made.end.link.onMessage({
      type: 'seated',
      player: 1,
      token: 'secret',
      lobby: view([null, 'Ash']),
    });
    expect(made.lobby.state).toMatchObject({ stage: 'lobby', seat: 1 });
  });

  it('shows a refusal in the lobby and stays in it', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'duel');
    await made.open();
    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    made.end.link.onMessage({ type: 'error', reason: 'needsPlayers' });
    expect(made.lobby.state).toMatchObject({
      stage: 'lobby',
      error: 'Every seat needs a Warden before the match can start.',
    });
    expect(made.end.closed()).toBe(false);
    // The next news of the lobby clears it.
    made.end.link.onMessage({ type: 'lobby', lobby: view(['Ash', 'Brindle']) });
    expect(made.lobby.state).toMatchObject({ stage: 'lobby', error: null });
  });

  it('ends a try the server refuses, with the server’s word and a sentence', async () => {
    const joined = lobbyWith();
    joined.lobby.join('Ash', 'NOONE');
    await joined.open();
    joined.end.link.onMessage({ type: 'error', reason: 'noSuchMatch' });
    expect(joined.lobby.state).toEqual({
      stage: 'idle',
      error:
        'There is no match with that code. Check the code. If it is right, both of you reload the page and make the match again.',
      reason: 'noSuchMatch',
    });
    expect(joined.end.closed()).toBe(true);
  });

  it('says in plain words that the server cannot be reached', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'duel');
    await made.refuse();
    expect(made.lobby.state).toEqual({ stage: 'idle', error: UNREACHABLE, reason: null });
  });

  it('says so when the line is lost in the lobby', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'duel');
    await made.open();
    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    made.end.link.onClose('the connection closed');
    expect(made.lobby.state).toEqual({
      stage: 'idle',
      error: 'The line to the match server was lost: the connection closed.',
      reason: null,
    });
  });

  it('hands the line to the game when the match starts, with what came after', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'duel');
    await made.open();
    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    const started = view(['Ash', 'Brindle'], true);
    made.end.link.onMessage({ type: 'lobby', lobby: started });
    made.end.link.onMessage(WELCOME);
    expect(made.lobby.state).toEqual({ stage: 'playing' });
    expect(made.welcomes).toHaveLength(1);
    const [link, welcome, early, lobby] = made.welcomes[0] ?? [];
    expect(link).toBe(made.end.link);
    expect(welcome).toBe(WELCOME);
    expect(lobby).toBe(started);
    // A tick that comes before the game has taken the line is kept for it.
    made.end.link.onMessage({ type: 'tick', tick: 1, commands: [], checksum: null });
    expect(early).toEqual([{ type: 'tick', tick: 1, commands: [], checksum: null }]);
    // The line's end is the game's business from here.
    made.end.link.onClose('gone');
    expect(made.lobby.state).toEqual({ stage: 'playing' });
  });

  it('comes back straight into a running match, with no lobby seen', async () => {
    const back = lobbyWith();
    back.lobby.rejoin({ code: 'SKYAB', token: 'secret' });
    await back.open();
    back.end.link.onMessage(WELCOME);
    expect(back.welcomes[0]?.[3]).toBeNull();
  });

  it('leaves the lobby with a word to the server, and takes no answer to an old try', async () => {
    const made = lobbyWith();
    made.lobby.create('Ash', 'duel');
    await made.open();
    made.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'secret',
      lobby: view(['Ash', null]),
    });
    made.lobby.leave();
    expect(made.end.sent.at(-1)).toEqual({ type: 'leave' });
    expect(made.end.closed()).toBe(true);
    expect(made.lobby.state).toEqual({ stage: 'idle', error: null, reason: null });
    // What the old line still says is not heard.
    made.end.link.onMessage({ type: 'lobby', lobby: view(['Ash', 'Brindle']) });
    expect(made.lobby.state.stage).toBe('idle');

    // A try given up before the line opened closes the line when it does open.
    const late = lobbyWith();
    late.lobby.create('Ash', 'duel');
    late.lobby.leave();
    await late.open();
    expect(late.end.closed()).toBe(true);
    expect(late.end.sent).toEqual([]);
  });

  it('creates and quick-matches 2P Co-op Sky-Expedition rooms with optional stage', async () => {
    const created = lobbyWith();
    created.lobby.create('Ash', 'expedition', undefined, undefined, 3);
    await created.open();
    expect(created.end.sent[0]).toEqual({
      type: 'createMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Ash',
      mode: 'expedition',
      seats: 2,
      length: 'quick',
      expeditionStage: 3,
    });

    const quick = lobbyWith();
    quick.lobby.quickMatch('Ash', 'expedition', undefined, 'tok', 4);
    await quick.open();
    expect(quick.end.sent[0]).toEqual({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Ash',
      mode: 'expedition',
      seats: 2,
      length: 'quick',
      expeditionStage: 4,
      idToken: 'tok',
    });
  });

  it('connects as a read-only spectator without saving a player seat or sending lobby mutations', async () => {
    const watching = lobbyWith();
    watching.lobby.spectate('Observer', 'sky-ab');
    await watching.open();
    expect(watching.end.sent).toEqual([
      {
        type: 'spectateMatch',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: GAME_DATA.contentVersion,
        name: 'Observer',
        code: 'SKYAB',
      },
    ]);

    watching.end.link.onMessage({
      type: 'seated',
      player: 0,
      token: 'spec-tok',
      lobby: { ...view(['Ash', 'Brindle']), spectators: 1 },
      spectating: true,
    });
    // Spectators never overwrite a player's rejoin seat token.
    expect(watching.seats).toEqual([]);
    expect(watching.lobby.state).toMatchObject({ stage: 'lobby', spectating: true });

    // Host/seat mutations are ignored while spectating.
    watching.lobby.start();
    watching.lobby.takeSeat(1);
    expect(watching.end.sent).toHaveLength(1);

    // Mid-match spectate receives welcome directly.
    const liveWatch = lobbyWith();
    liveWatch.lobby.spectate('LateObserver', 'SKYAB');
    await liveWatch.open();
    liveWatch.end.link.onMessage({ ...WELCOME, spectating: true, adaptiveLeadTicks: 3 });
    expect(liveWatch.lobby.state).toEqual({ stage: 'playing' });
    expect(liveWatch.welcomes[0]?.[1]).toMatchObject({ spectating: true, adaptiveLeadTicks: 3 });
  });
});
