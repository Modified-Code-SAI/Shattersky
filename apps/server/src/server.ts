/**
 * The match server as a running program: WebSockets and the machine's clock,
 * plugged into the host.
 *
 * - `GET /` answers with a line of JSON, so a browser or a person can see that
 *   the server is up and which build it runs.
 * - A WebSocket on `/match` is one player's connection. Every message is one
 *   JSON object in one text frame (see net.ts in `@shattersky/protocol`).
 */
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION, TICK_MS, type ServerMessage } from '@shattersky/protocol';
import { WebSocketServer, type WebSocket } from 'ws';
import { MatchHost, type HostOptions } from './host.ts';
import { MAX_MESSAGE_LENGTH } from './parse.ts';
import type { Peer } from './room.ts';

/** The path a browser opens its WebSocket on. */
export const MATCH_PATH = '/match';

/** Where the game is published. A browser on any other site is turned away. */
export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = ['https://modified-code-sai.github.io'];

/** How often every connection is checked for signs of life, in milliseconds. */
const HEARTBEAT_MS = 25_000;
/** A connection with this much unsent data is too slow to keep up, and is dropped. */
const MAX_UNSENT_BYTES = 4_000_000;

export interface ServerOptions extends HostOptions {
  /** The port to listen on. Zero picks a free one. */
  readonly port: number;
  /**
   * The sites whose pages may connect. A page served from this machine itself
   * (localhost) always may, and so may a program that is not a browser.
   */
  readonly allowedOrigins?: readonly string[];
  /** The most connections at one time. */
  readonly maxConnections?: number;
}

export interface RunningServer {
  /** The port it listens on. */
  readonly port: number;
  readonly host: MatchHost;
  /** Stops listening and ends every connection. */
  close(): Promise<void>;
}

/** True for a page served from the machine the browser runs on: a developer's own. */
function isLocal(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

/** Starts the match server and resolves once it listens. */
export function startServer(options: ServerOptions): Promise<RunningServer> {
  const host = new MatchHost(options);
  const data = options.data ?? GAME_DATA;
  const allowed = options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const maxConnections = options.maxConnections ?? 1000;
  const tickMs = options.tickMs ?? TICK_MS;
  const alive = new WeakSet<WebSocket>();

  const http = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    // Ask at `/`. `/healthz` also answers on a developer's machine, but never on
    // Google Cloud Run, which keeps that path for itself and answers 404.
    if (request.method !== 'GET' || (path !== '/' && path !== '/healthz')) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    response
      .writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        // Any page may ask whether the server is up. It learns nothing private.
        'access-control-allow-origin': '*',
      })
      .end(
        JSON.stringify({
          name: 'shattersky-match',
          protocolVersion: PROTOCOL_VERSION,
          contentVersion: data.contentVersion,
          matches: host.rooms,
          players: host.players,
        }),
      );
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_LENGTH * 4 });

  const turnAway = (socket: Duplex, status: string): void => {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  http.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (request.url ?? '/').split('?')[0];
    if (path !== MATCH_PATH) return turnAway(socket, '404 Not Found');
    const origin = request.headers.origin;
    if (origin !== undefined && !allowed.includes(origin) && !isLocal(origin)) {
      return turnAway(socket, '403 Forbidden');
    }
    if (sockets.clients.size >= maxConnections) return turnAway(socket, '503 Service Unavailable');
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request));
  });

  sockets.on('connection', (ws: WebSocket) => {
    alive.add(ws);
    const peer: Peer = {
      send: (message: ServerMessage) => {
        if (ws.readyState !== ws.OPEN) return;
        if (ws.bufferedAmount > MAX_UNSENT_BYTES) {
          // It will come back with `hello` and get a snapshot.
          ws.terminate();
          return;
        }
        ws.send(JSON.stringify(message));
      },
      close: (reason: string) => {
        if (ws.readyState === ws.OPEN) ws.close(1000, reason.slice(0, 120));
      },
    };
    const line = host.connect(peer);
    ws.on('message', (frame, isBinary) => {
      if (isBinary) {
        ws.close(1003, 'Text only.');
        return;
      }
      const text = Array.isArray(frame)
        ? Buffer.concat(frame).toString('utf8')
        : Buffer.from(frame as ArrayBuffer).toString('utf8');
      line.receive(text, performance.now());
    });
    ws.on('pong', () => alive.add(ws));
    ws.on('close', () => line.closed(performance.now()));
    // A broken connection also closes, and that is where it is handled.
    ws.on('error', () => undefined);
  });

  // The clock. It looks several times a tick, so a tick is never far late.
  const clock = setInterval(
    () => host.advance(performance.now()),
    Math.max(1, Math.min(10, tickMs / 4)),
  );

  // A connection that did not answer the last ping is dead: end it, so the
  // seat shows as disconnected and the player can take it back.
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, () => {
      http.off('error', reject);
      resolve({
        port: (http.address() as AddressInfo).port,
        host,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(clock);
            clearInterval(heartbeat);
            host.closeAll('The match server is restarting.');
            for (const ws of sockets.clients) ws.terminate();
            sockets.close(() => http.close(() => done()));
            http.closeAllConnections();
          }),
      });
    });
  });
}
