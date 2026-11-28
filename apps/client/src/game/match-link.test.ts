import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@shattersky/protocol';
import { createSkirmishSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import type { MatchLink } from './live-session.ts';
import { joinMatch, readServerMessage, webSocketLink, type SocketLike } from './match-link.ts';

/** A socket the test opens, feeds and closes by hand. */
function fakeSocket() {
  const sent: string[] = [];
  let readyState = 0;
  let closedWith: number | undefined;
  const handlers: {
    open: (() => void)[];
    message: ((event: { data: unknown }) => void)[];
    close: ((event: { reason: string }) => void)[];
  } = { open: [], message: [], close: [] };
  const socket = {
    get readyState() {
      return readyState;
    },
    send: (data: string) => sent.push(data),
    close: (code?: number) => {
      closedWith = code;
      readyState = 3;
    },
    addEventListener: (type: 'open' | 'message' | 'close', handler: never) => {
      (handlers[type] as unknown[]).push(handler);
    },
  } as SocketLike;
  return {
    socket,
    sent,
    closedWith: () => closedWith,
    open: () => {
      readyState = 1;
      for (const handler of handlers.open) handler();
    },
    say: (data: unknown) => {
      for (const handler of handlers.message) handler({ data });
    },
    drop: (reason: string) => {
      readyState = 3;
      for (const handler of handlers.close) handler({ reason });
    },
  };
}

const WELCOME: ServerMessage = {
  type: 'welcome',
  player: 1,
  setup: createSkirmishSetup(3),
  snapshot: null,
};

describe('the WebSocket line to the match server', () => {
  it('is ready once the socket is open, and carries each message as one frame of JSON', async () => {
    const fake = fakeSocket();
    const opening = webSocketLink('wss://example.test/match', () => fake.socket);
    fake.open();
    const link = await opening;

    const got: ServerMessage[] = [];
    link.onMessage = (message) => got.push(message);
    const ping: ClientMessage = { type: 'ping', sentAt: 12 };
    link.send(ping);
    expect(fake.sent).toEqual([JSON.stringify(ping)]);
    fake.say(JSON.stringify({ type: 'pong', sentAt: 12 }));
    expect(got).toEqual([{ type: 'pong', sentAt: 12 }]);

    link.close();
    expect(fake.closedWith()).toBe(1000);
    // A closed socket is sent nothing more.
    link.send(ping);
    expect(fake.sent).toHaveLength(1);
  });

  it('breaks its promise when the server cannot be reached', async () => {
    const fake = fakeSocket();
    const opening = webSocketLink('wss://example.test/match', () => fake.socket);
    fake.drop('');
    await expect(opening).rejects.toThrow('The match server could not be reached.');
  });

  it('says why the line was lost, in the server’s words when it gave any', async () => {
    const fake = fakeSocket();
    const opening = webSocketLink('wss://example.test/match', () => fake.socket);
    fake.open();
    const link = await opening;
    const reasons: string[] = [];
    link.onClose = (reason) => reasons.push(reason);
    fake.drop('the match is over');
    expect(reasons).toEqual(['the match is over']);
  });

  it('drops whatever is not one of the server’s messages', () => {
    expect(readServerMessage('{"type":"pong","sentAt":1}')).toEqual({ type: 'pong', sentAt: 1 });
    expect(readServerMessage('not json')).toBeNull();
    expect(readServerMessage('"a string"')).toBeNull();
    expect(readServerMessage('{"type":"command"}')).toBeNull();
    expect(readServerMessage(new ArrayBuffer(4))).toBeNull();
    // A tick is run as it stands, so one without its parts never gets that far.
    expect(readServerMessage('{"type":"tick","tick":"3","commands":[]}')).toBeNull();
    expect(readServerMessage('{"type":"tick","tick":3}')).toBeNull();
    expect(readServerMessage('{"type":"tick","tick":3,"commands":[],"checksum":null}')).toEqual({
      type: 'tick',
      tick: 3,
      commands: [],
      checksum: null,
    });
  });
});

describe('the greeting', () => {
  function plainLink() {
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
    return { link, sent, isClosed: () => closed };
  }

  it('says hello with this build’s versions, and keeps what comes after the welcome', async () => {
    const { link, sent } = plainLink();
    const joining = joinMatch(link, { matchId: 'KESTREL', token: 'Dana' });
    expect(sent).toEqual([
      {
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: GAME_DATA.contentVersion,
        matchId: 'KESTREL',
        token: 'Dana',
      },
    ]);
    link.onMessage({ type: 'pong', sentAt: 1 });
    link.onMessage(WELCOME);
    const joined = await joining;
    expect(joined.welcome).toBe(WELCOME);
    expect(joined.link).toBe(link);
    // A tick that comes before the game has taken the line is not lost.
    const tick: ServerMessage = { type: 'tick', tick: 1, commands: [], checksum: null };
    link.onMessage(tick);
    expect(joined.early).toEqual([tick]);
  });

  it('gives the server’s reason when it refuses', async () => {
    const { link } = plainLink();
    const joining = joinMatch(link, { matchId: 'KESTREL', token: 'Dana' });
    link.onMessage({ type: 'error', reason: 'That match is full.' });
    await expect(joining).rejects.toThrow('That match is full.');
  });

  it('gives up when the server hangs up or never answers', async () => {
    const first = plainLink();
    const hungUp = joinMatch(first.link, { matchId: 'KESTREL', token: 'Dana' });
    first.link.onClose('the connection closed');
    await expect(hungUp).rejects.toThrow('the connection closed');

    const second = plainLink();
    const silent = joinMatch(second.link, { matchId: 'KESTREL', token: 'Dana' }, 5);
    await expect(silent).rejects.toThrow('The match server did not answer.');
    expect(second.isClosed()).toBe(true);
  });
});
