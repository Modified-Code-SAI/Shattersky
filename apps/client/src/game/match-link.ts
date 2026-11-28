/**
 * The line to the match server, as a WebSocket: one message of
 * `packages/protocol/src/net.ts` in each frame, as JSON text. And the
 * greeting that starts every line: `hello` out, `welcome` back.
 */
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@shattersky/protocol';
import type { MatchLink, Welcome } from './live-session.ts';

/** The part of a browser's WebSocket this file uses. Tests pass their own. */
export interface SocketLike {
  /** 1 while the socket is open. */
  readonly readyState: number;
  send(data: string): void;
  close(code?: number): void;
  addEventListener(type: 'open', handler: () => void): void;
  addEventListener(type: 'message', handler: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', handler: (event: { reason: string }) => void): void;
}

const SOCKET_OPEN = 1;

/** The kinds of message a server may send. Anything else on the line is dropped. */
const SERVER_TYPES: readonly string[] = ['welcome', 'tick', 'desync', 'pong', 'error'];

/** Reads one frame from the server. Null for anything that is not one of its messages. */
export function readServerMessage(data: unknown): ServerMessage | null {
  if (typeof data !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.type !== 'string' || !SERVER_TYPES.includes(record.type)) return null;
  // A tick is run as it stands, so its two parts are checked before it gets that far.
  if (record.type === 'tick') {
    if (!Number.isSafeInteger(record.tick) || !Array.isArray(record.commands)) return null;
  }
  return parsed as ServerMessage;
}

/**
 * Opens a line to the match server at `url` (`wss://…`). The promise is kept
 * when the line is open, and broken when the server cannot be reached.
 */
export function webSocketLink(
  url: string,
  open: (url: string) => SocketLike = (address) => new WebSocket(address),
): Promise<MatchLink> {
  return new Promise((resolve, reject) => {
    const socket = open(url);
    let opened = false;
    const link: MatchLink = {
      send: (message: ClientMessage) => {
        if (socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(message));
      },
      onMessage: () => undefined,
      onClose: () => undefined,
      close: () => socket.close(1000),
    };
    socket.addEventListener('open', () => {
      opened = true;
      resolve(link);
    });
    socket.addEventListener('message', (event) => {
      const message = readServerMessage(event.data);
      if (message !== null) link.onMessage(message);
    });
    socket.addEventListener('close', (event) => {
      if (opened) link.onClose(event.reason === '' ? 'the connection closed' : event.reason);
      else reject(new Error('The match server could not be reached.'));
    });
  });
}

/** A line whose greeting is done, ready to be handed to the game. */
export interface Joined {
  readonly link: MatchLink;
  readonly welcome: Welcome;
  /**
   * What the server sent after its welcome and before the game took the line.
   * It keeps filling until then, so hand the game this very list.
   */
  readonly early: ServerMessage[];
}

/**
 * Says `hello` on a fresh line and waits for the server's `welcome`. The
 * promise is broken, with the reason in plain words, when the server refuses,
 * hangs up or does not answer in time.
 */
export function joinMatch(
  link: MatchLink,
  match: { readonly matchId: string; readonly token: string },
  timeoutMs = 15_000,
): Promise<Joined> {
  return new Promise((resolve, reject) => {
    const early: ServerMessage[] = [];
    let welcomed = false;
    const timer = setTimeout(() => {
      if (welcomed) return;
      link.close();
      reject(new Error('The match server did not answer.'));
    }, timeoutMs);
    link.onMessage = (message) => {
      if (welcomed) {
        early.push(message);
      } else if (message.type === 'welcome') {
        welcomed = true;
        clearTimeout(timer);
        resolve({ link, welcome: message, early });
      } else if (message.type === 'error') {
        clearTimeout(timer);
        reject(new Error(message.reason));
      }
    };
    link.onClose = (reason) => {
      clearTimeout(timer);
      if (!welcomed) reject(new Error(reason));
    };
    link.send({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      matchId: match.matchId,
      token: match.token,
    });
  });
}
