/**
 * The match server as a running program: WebSockets and the machine's clock,
 * plugged into the host.
 *
 * - `GET /` answers with a line of JSON, so a browser or a person can see that
 *   the server is up and which build it runs.
 * - A WebSocket on `/match` is one player's connection. Every message is one
 *   JSON object in one text frame (see net.ts in `@shattersky/protocol`).
 *
 * The server can also keep older builds of the game (`olderBuilds`). The game
 * on the play link is published some time after the server is rebuilt, so for
 * a while a player's page is a build behind. The first message of every
 * connection names the build the page plays, and the connection is handed to
 * the matches of that build.
 */
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION, TICK_MS, type ServerMessage } from '@shattersky/protocol';
import { WebSocketServer, type WebSocket } from 'ws';
import { MatchHost, type HostOptions, type Line } from './host.ts';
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
/** The most messages kept for a connection while the build it asked for is loaded. */
const MAX_EARLY_MESSAGES = 16;

/**
 * What the server needs from whatever holds the matches of one build of the
 * game. `MatchHost` is one. The host of an older build, bundled from main's
 * history (see older-builds.ts), is another.
 */
export interface Engine {
  connect(peer: Peer): Line;
  advance(now: number): void;
  readonly rooms: number;
  readonly players: number;
  closeAll(reason: string): void;
}

/** Loads the matches of an older build. Called once, when its first player connects. */
export type EngineLoader = () => Promise<Engine>;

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
  /** The most connections from one network address at one time. */
  readonly maxConnectionsPerIp?: number;
  /**
   * Older builds of the game this server still plays, by their content
   * version. A player whose page is one of these builds plays with others on
   * the same build.
   */
  readonly olderBuilds?: ReadonlyMap<number, EngineLoader>;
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

/** The client's network address, behind a proxy or straight from the socket. */
function clientAddress(request: IncomingMessage): string {
  const forwarded = request.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first && first !== '' ? first : (request.socket.remoteAddress ?? 'unknown');
}

/**
 * The content version a connection's first message names, or null when it
 * names none. Only read to choose the build: the build itself checks the rest.
 */
function askedVersion(text: string): number | null {
  if (text.length > MAX_MESSAGE_LENGTH) return null;
  try {
    const message: unknown = JSON.parse(text);
    if (typeof message !== 'object' || message === null) return null;
    const version = (message as Record<string, unknown>).contentVersion;
    return typeof version === 'number' && Number.isSafeInteger(version) ? version : null;
  } catch {
    return null;
  }
}

/** Starts the match server and resolves once it listens. */
export function startServer(options: ServerOptions): Promise<RunningServer> {
  const host = new MatchHost(options);
  const data = options.data ?? GAME_DATA;
  const allowed = options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const maxConnections = options.maxConnections ?? 1000;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 32;
  const tickMs = options.tickMs ?? TICK_MS;
  const log = options.log ?? (() => undefined);
  const alive = new WeakSet<WebSocket>();
  const perIp = new Map<string, number>();

  // Older builds, each loaded when its first player connects.
  const older = options.olderBuilds ?? new Map<number, EngineLoader>();
  const loading = new Map<number, Promise<Engine>>();
  const running = new Map<number, Engine>();
  const broken = new Set<number>();

  /** The matches a connection belongs to, from the build its first message names. */
  const engineFor = (version: number | null): Engine | Promise<Engine> => {
    if (version === null || version === data.contentVersion || broken.has(version)) return host;
    const load = older.get(version);
    // A build this server does not keep: its own host says `wrongVersion`.
    if (load === undefined) return host;
    let engine = loading.get(version);
    if (engine === undefined) {
      engine = load().then(
        (loaded) => {
          if (broken.has(version)) {
            loaded.closeAll('This version of the game is no longer played here. Reload the page.');
            return host;
          }
          running.set(version, loaded);
          log('olderBuildLoaded', { contentVersion: version });
          return loaded;
        },
        (error: unknown) => {
          loading.delete(version);
          broken.add(version);
          log('olderBuildFailed', {
            contentVersion: version,
            error: error instanceof Error ? error.message : 'unknown',
          });
          return host;
        },
      );
      loading.set(version, engine);
    }
    return engine;
  };

  const everyEngine = (): Engine[] => [host, ...running.values()];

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
          // The older builds of the game this server still plays, newest first.
          alsoPlays: [...older.keys()].filter((v) => !broken.has(v)).sort((a, b) => b - a),
          matches: everyEngine().reduce((sum, engine) => sum + engine.rooms, 0),
          players: everyEngine().reduce((sum, engine) => sum + engine.players, 0),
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
    const ip = clientAddress(request);
    const activeFromIp = perIp.get(ip) ?? 0;
    if (activeFromIp >= maxConnectionsPerIp) return turnAway(socket, '429 Too Many Requests');
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request));
  });

  sockets.on('connection', (ws: WebSocket, request: IncomingMessage) => {
    const ip = clientAddress(request);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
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
    // The first message names the build of the game the page plays. Until it
    // has arrived, and that build is loaded, what the page sends is kept here.
    let line: Line | null = null;
    let early: string[] = [];
    let gone = false;
    const handTo = (engine: Engine): void => {
      if (gone) return;
      const mine = engine.connect(peer);
      line = mine;
      const now = performance.now();
      for (const text of early) mine.receive(text, now);
      early = [];
    };
    ws.on('message', (frame, isBinary) => {
      if (isBinary) {
        ws.close(1003, 'Text only.');
        return;
      }
      const text = Array.isArray(frame)
        ? Buffer.concat(frame).toString('utf8')
        : Buffer.from(frame as ArrayBuffer).toString('utf8');
      if (line !== null) {
        line.receive(text, performance.now());
        return;
      }
      early.push(text);
      if (early.length > MAX_EARLY_MESSAGES) {
        ws.close(1008, 'Too much before the match was found.');
        return;
      }
      if (early.length > 1) return;
      const engine = engineFor(askedVersion(text));
      if (engine instanceof Promise) void engine.then(handTo);
      else handTo(engine);
    });
    ws.on('pong', () => alive.add(ws));
    ws.on('close', () => {
      gone = true;
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left <= 0) perIp.delete(ip);
      else perIp.set(ip, left);
      line?.closed(performance.now());
    });
    // A broken connection also closes, and that is where it is handled.
    ws.on('error', () => undefined);
  });

  // The clock. It looks several times a tick, so a tick is never far late.
  const clock = setInterval(
    () => {
      const now = performance.now();
      host.advance(now);
      for (const [version, engine] of running) {
        try {
          engine.advance(now);
        } catch (error) {
          // An older build that breaks is let go. It must not stop the others.
          broken.add(version);
          running.delete(version);
          loading.delete(version);
          log('olderBuildFailed', {
            contentVersion: version,
            error: error instanceof Error ? error.message : 'unknown',
          });
          engine.closeAll('This version of the game is no longer played here. Reload the page.');
        }
      }
    },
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
            for (const engine of everyEngine()) engine.closeAll('The match server is restarting.');
            for (const ws of sockets.clients) ws.terminate();
            sockets.close(() => http.close(() => done()));
            http.closeAllConnections();
          }),
      });
    });
  });
}
