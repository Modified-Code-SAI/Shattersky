import type { ServerMessage } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import type { MatchLink } from './live-session.ts';
import {
  LOOPBACK_CODE,
  LOOPBACK_GUEST,
  LOOPBACK_NO_MATCH,
  createLoopbackLobby,
} from './loopback-lobby.ts';

const VERSIONS = { protocolVersion: 1, contentVersion: 1 };

/** A line to the stand-in, with what it said and the timers it set kept for the test. */
async function standIn() {
  const waits: (() => void)[] = [];
  let tick: (() => void) | null = null;
  const open = createLoopbackLobby({
    later: (callback) => waits.push(callback),
    onStart: (run) => {
      tick = run;
    },
  });
  const link: MatchLink = await open();
  const said: ServerMessage[] = [];
  link.onMessage = (message) => said.push(message);
  return {
    link,
    said,
    /** Runs the timers that are due, oldest first. */
    wait: () => {
      for (const run of waits.splice(0)) run();
    },
    tick: () => tick?.(),
    last: () => said.at(-1),
  };
}

describe('the stand-in lobby inside the page', () => {
  it('seats whoever makes a match, and Brindle, and plays the open seat from the start', async () => {
    const game = await standIn();
    game.link.send({
      type: 'createMatch',
      ...VERSIONS,
      name: 'Ash',
      mode: 'freeForAll',
      seats: 3,
      length: 'quick',
    });
    const first = game.last();
    expect(first).toMatchObject({ type: 'seated', player: 0 });
    expect(first?.type === 'seated' ? first.lobby : null).toMatchObject({
      code: LOOPBACK_CODE,
      host: 0,
      started: false,
    });

    // Brindle takes one seat, and only one: the last stays open.
    game.wait();
    game.wait();
    const filled = game.last();
    expect(filled?.type === 'lobby' ? filled.lobby.seats.map((entry) => entry.name) : null).toEqual(
      ['Ash', LOOPBACK_GUEST, null],
    );

    // As on the real server, the match starts with a seat open, and the server plays it.
    game.link.send({ type: 'startMatch' });
    const welcome = game.last();
    expect(welcome).toMatchObject({ type: 'welcome', player: 0, snapshot: null });
    expect(welcome?.type === 'welcome' ? welcome.setup.players : []).toHaveLength(3);
    const started = game.said.at(-2);
    expect(started).toMatchObject({ type: 'lobby', lobby: { started: true } });
    expect(started?.type === 'lobby' ? started.lobby.seats[2] : null).toEqual({
      seat: 2,
      team: 2,
      kind: 'bot',
      name: 'Rival 3',
      connected: true,
    });

    // From here the line is the match's: a tick comes for every tick.
    game.tick();
    expect(game.last()).toMatchObject({ type: 'tick', tick: 1 });
  });

  it('lets the player move to an open seat, and refuses one that is taken', async () => {
    const game = await standIn();
    game.link.send({
      type: 'createMatch',
      ...VERSIONS,
      name: 'Ash',
      mode: 'teams',
      seats: 4,
      length: 'quick',
    });
    game.link.send({ type: 'takeSeat', seat: 2 });
    const moved = game.last();
    expect(moved).toMatchObject({ type: 'seated', player: 2 });
    const lobby = moved?.type === 'seated' ? moved.lobby : null;
    // The seat moved to is on the other side, and whoever made the match still starts it.
    expect(lobby?.host).toBe(2);
    expect(lobby?.seats.map((entry) => [entry.name, entry.team])).toEqual([
      [null, 0],
      [null, 0],
      ['Ash', 1],
      [null, 1],
    ]);
    game.wait();
    game.link.send({ type: 'takeSeat', seat: 0 });
    expect(game.last()).toEqual({ type: 'error', reason: 'seatTaken' });
  });

  it('seats whoever joins in a duel that starts by itself', async () => {
    const game = await standIn();
    game.link.send({ type: 'joinMatch', ...VERSIONS, name: 'Ash', code: 'QWERT' });
    expect(game.last()).toMatchObject({
      type: 'seated',
      player: 1,
      lobby: { code: 'QWERT', host: 0 },
    });
    // Only the Warden who made the match can start it.
    game.link.send({ type: 'startMatch' });
    expect(game.last()).toEqual({ type: 'error', reason: 'notHost' });
    game.wait();
    expect(game.last()).toMatchObject({ type: 'welcome', player: 1 });
  });

  it('knows no match by one code, and none to come back to', async () => {
    const game = await standIn();
    game.link.send({ type: 'joinMatch', ...VERSIONS, name: 'Ash', code: LOOPBACK_NO_MATCH });
    expect(game.last()).toEqual({ type: 'error', reason: 'noSuchMatch' });
    game.link.send({ type: 'hello', ...VERSIONS, matchId: LOOPBACK_CODE, token: 'loopback' });
    expect(game.last()).toEqual({ type: 'error', reason: 'noSuchMatch' });
  });

  it('says nothing more once the player has left', async () => {
    const game = await standIn();
    game.link.send({
      type: 'createMatch',
      ...VERSIONS,
      name: 'Ash',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    game.link.send({ type: 'leave' });
    const heard = game.said.length;
    game.wait();
    expect(game.said).toHaveLength(heard);
  });
});
