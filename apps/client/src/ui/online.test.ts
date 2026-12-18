import type { LobbyView, SeatView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import type { LobbyState } from '../game/lobby.ts';
import {
  deriveSpectateLink,
  lobbyTitle,
  onlineOf,
  serverLine,
  waitingLine,
  type OnlineExtras,
} from './online.ts';

function seat(at: number, name: string | null, more: Partial<SeatView> = {}): SeatView {
  return {
    seat: at,
    team: at,
    kind: name === null ? 'open' : 'human',
    name,
    connected: name !== null,
    ...more,
  };
}

function lobby(seats: readonly SeatView[], more: Partial<LobbyView> = {}): LobbyView {
  return { code: 'SKYAB', mode: 'duel', length: 'quick', host: 0, started: false, seats, ...more };
}

const EXTRAS: OnlineExtras = {
  available: true,
  standIn: false,
  name: 'Ash',
  code: '',
  linkFor: (code) => `https://example.test/?join=${code}`,
  saved: null,
  server: { state: 'unknown' },
};

function seated(view: LobbyView, at: number, error: string | null = null): LobbyState {
  return { stage: 'lobby', lobby: view, seat: at, token: 'secret', error };
}

describe('the "Play online" window', () => {
  it('shows the door before a match: the name, the code and whether it is whole', () => {
    const idle: LobbyState = { stage: 'idle', error: null, reason: null };
    expect(onlineOf(idle, { ...EXTRAS, code: 'SKY' })).toEqual({
      available: true,
      standIn: false,
      name: 'Ash',
      code: 'SKY',
      canJoin: false,
      busy: false,
      error: null,
      lobby: null,
      comeBack: null,
      server: null,
    });
    expect(onlineOf(idle, { ...EXTRAS, code: 'SKYAB' }).canJoin).toBe(true);
    expect(onlineOf({ stage: 'connecting' }, EXTRAS).busy).toBe(true);
  });

  it('says why the last try failed, and offers the way back to a seat that is kept', () => {
    const failed: LobbyState = { stage: 'idle', error: 'That match is full.', reason: 'matchFull' };
    expect(onlineOf(failed, { ...EXTRAS, saved: 'QWERT' })).toMatchObject({
      error: 'That match is full.',
      comeBack: 'QWERT',
    });
    // While the server is being asked, the way back is not offered a second time.
    expect(onlineOf({ stage: 'connecting' }, { ...EXTRAS, saved: 'QWERT' }).comeBack).toBeNull();
  });

  it('lists the seats of the lobby: who is who, who starts, and which are open', () => {
    const view = lobby([seat(0, 'Brindle'), seat(1, 'Ash'), seat(2, null)], {
      mode: 'freeForAll',
    });
    const model = onlineOf(seated(view, 1), EXTRAS);
    expect(model.lobby).toMatchObject({
      code: 'SKYAB',
      title: 'Free-for-all, 3 Wardens',
      host: false,
      waiting: 'Waiting for Brindle to start the match.',
      link: 'https://example.test/?join=SKYAB',
    });
    expect(model.lobby?.seats).toEqual([
      {
        seat: 0,
        side: null,
        kind: 'human',
        name: 'Brindle',
        you: false,
        host: true,
        away: false,
        canTake: false,
      },
      {
        seat: 1,
        side: null,
        kind: 'human',
        name: 'Ash',
        you: true,
        host: false,
        away: false,
        canTake: false,
      },
      {
        seat: 2,
        side: null,
        kind: 'open',
        name: 'Open seat',
        you: false,
        host: false,
        away: false,
        canTake: true,
      },
    ]);
  });

  it('puts the seats of a team match on their sides, and marks a line that is down', () => {
    const view = lobby(
      [
        seat(0, 'Ash', { team: 0 }),
        seat(1, 'Brindle', { team: 0, connected: false }),
        seat(2, null, { team: 1, kind: 'bot', connected: true }),
        seat(3, null, { team: 1 }),
      ],
      { mode: 'teams' },
    );
    const model = onlineOf(seated(view, 0, 'That seat is taken.'), { ...EXTRAS, linkFor: null });
    expect(model.error).toBe('That seat is taken.');
    expect(model.lobby?.title).toBe('Team match, two against two');
    expect(model.lobby?.link).toBeNull();
    expect(model.lobby?.seats.map((entry) => entry.side)).toEqual([1, 1, 2, 2]);
    expect(model.lobby?.seats[1]).toMatchObject({ name: 'Brindle', away: true });
    // A seat the server plays has a name of its own, and its line is never down.
    expect(model.lobby?.seats[2]).toMatchObject({ name: 'A Warden of the server', away: false });
  });

  it('tells the Warden who starts the match what it is waiting for', () => {
    const full = lobby([seat(0, 'Ash'), seat(1, 'Brindle')]);
    expect(waitingLine(full, 0)).toBe('Everyone is here. Start the match when you are ready.');
    expect(waitingLine(lobby([seat(0, 'Ash'), seat(1, null)]), 0)).toBe(
      'Give the code to the Warden you want to play. One seat is open: start now and the match server plays it.',
    );
    const four = lobby([seat(0, 'Ash'), seat(1, null), seat(2, null), seat(3, null)]);
    expect(waitingLine(four, 0)).toBe(
      'Give the code to the Wardens you want to play. 3 seats are open: start now and the match server plays them.',
    );
    expect(lobbyTitle(full)).toBe('Duel');
  });
});

describe('how the match server is, in a sentence', () => {
  it('says nothing before anybody has asked', () => {
    expect(serverLine({ state: 'unknown' })).toBeNull();
  });

  it('says who is playing when the server answers', () => {
    expect(serverLine({ state: 'up', matches: 0, players: 0 })?.text).toBe(
      'The match server is awake. Nobody is playing right now.',
    );
    expect(serverLine({ state: 'up', matches: 1, players: 1 })?.text).toBe(
      'The match server is awake. 1 Warden is playing, in 1 match.',
    );
    expect(serverLine({ state: 'up', matches: 2, players: 5 })?.text).toBe(
      'The match server is awake. 5 Wardens are playing, in 2 matches.',
    );
  });

  it('warns only when no match can be made: while the game is being updated', () => {
    expect(serverLine({ state: 'updating' })).toEqual({
      text: 'A new version of the game is being published. Reload the page in a few minutes and try again.',
      bad: true,
    });
    expect(serverLine({ state: 'asking' })?.bad).toBe(false);
    expect(serverLine({ state: 'silent' })?.bad).toBe(false);
  });

  it('is said at the door, and not in a lobby', () => {
    const extras: OnlineExtras = { ...EXTRAS, server: { state: 'up', matches: 0, players: 0 } };
    expect(onlineOf({ stage: 'idle', error: null, reason: null }, extras).server).not.toBeNull();
    const view = lobby([seat(0, 'Ash'), seat(1, null)]);
    expect(onlineOf(seated(view, 0), extras).server).toBeNull();
    expect(onlineOf({ stage: 'connecting' }, extras).server).toBeNull();
  });
});

describe('2P Co-op Sky-Expedition lobbies and live spectator links', () => {
  it('formats 2P Co-op Sky-Expedition titles, rules, spectator counts, and spectate links', () => {
    const view = lobby([seat(0, 'Ash', { team: 0 }), seat(1, null, { team: 0 })], {
      mode: 'expedition',
      expeditionStage: 3,
      spectators: 4,
    });
    expect(lobbyTitle(view)).toBe('2P Co-op Sky-Expedition · Stage 3/5');
    expect(lobbyTitle({ ...view, expeditionStage: undefined })).toBe('2P Co-op Sky-Expedition');

    const model = onlineOf(seated(view, 0), {
      ...EXTRAS,
      linkFor: (code) => `https://example.test/?join=${code}&server=wss%3A%2F%2Fmatch.test`,
    });
    expect(model.lobby).toMatchObject({
      title: '2P Co-op Sky-Expedition · Stage 3/5',
      spectators: 4,
      expeditionStage: 3,
      link: 'https://example.test/?join=SKYAB&server=wss%3A%2F%2Fmatch.test',
      spectateLink: 'https://example.test/?server=wss%3A%2F%2Fmatch.test&spectate=SKYAB',
    });
  });

  it('derives ?spectate=CODE links cleanly from invite URLs', () => {
    expect(deriveSpectateLink('https://example.test/?join=ABCDX')).toBe(
      'https://example.test/?spectate=ABCDX',
    );
    expect(deriveSpectateLink(null)).toBeNull();
  });

  it('presents a read-only lobby when connected as a spectator', () => {
    const view = lobby([seat(0, 'Ash'), seat(1, null)], { spectators: 2 });
    const specState: LobbyState = {
      stage: 'lobby',
      lobby: view,
      seat: 0,
      token: 'spec',
      error: null,
      spectating: true,
    };
    const model = onlineOf(specState, EXTRAS);
    expect(model.lobby?.spectating).toBe(true);
    expect(model.lobby?.host).toBe(false);
    expect(model.lobby?.seats.every((entry) => !entry.canTake && !entry.you)).toBe(true);
    expect(model.lobby?.waiting).toContain('Spectating');
  });
});
