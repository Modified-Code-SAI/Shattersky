import type { ClientMessage, ServerMessage } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { readServerMessage, webSocketLink, type SocketLike } from './match-link.ts';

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
    expect(
      readServerMessage(
        '{"type":"tick","tick":3,"commands":[],"checksum":null,"adaptiveLeadTicks":3}',
      ),
    ).toEqual({
      type: 'tick',
      tick: 3,
      commands: [],
      checksum: null,
      adaptiveLeadTicks: 3,
    });
    expect(
      readServerMessage(
        '{"type":"teamPing","from":0,"kind":"attack","island":2,"at":null,"target":2}',
      ),
    ).toEqual({
      type: 'teamPing',
      from: 0,
      kind: 'attack',
      island: 2,
      at: null,
      target: 2,
    });
    expect(readServerMessage('{"type":"teamChat","from":1,"text":"Push now!"}')).toEqual({
      type: 'teamChat',
      from: 1,
      text: 'Push now!',
    });
  });
});
