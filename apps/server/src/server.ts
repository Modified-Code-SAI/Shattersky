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
/** How long an unseated connection may linger before sending its opening message. */
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 15_000;
/** Maximum incoming text frames accepted from one connection per second. */
const MAX_MESSAGES_PER_SECOND = 200;
/** A connection with this much unsent data is too slow to keep up, and is dropped. */
const MAX_UNSENT_BYTES = 4_000_000;
/** The most messages kept for a connection while the build it asked for is loaded. */
const MAX_EARLY_MESSAGES = 16;
/** Brief window for close frames to flush during shutdown before terminating sockets. */
const SHUTDOWN_FLUSH_MS = 200;
/** Default graceful drain timeout before forcing remaining matches closed. */
export const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;
/** How often graceful drain checks whether active rooms have finished. */
const DRAIN_POLL_MS = 20;

/**
 * What the server needs from whatever holds the matches of one build of the
 * game. `MatchHost` is one. The host of an older build, bundled from main's
 * history (see older-builds.ts), is another.
 */
export interface Engine {
  connect(peer: Peer): Line;
  advance(now: number): void;
  readonly rooms: number;
  readonly activeRooms?: number;
  readonly players: number;
  readonly spectators?: number;
  setDraining?(draining: boolean): void;
  closeAll(reason: string): void;
}

/** Loads the matches of an older build. Called once, when its first player connects. */
export type EngineLoader = () => Promise<Engine>;

export interface ServerOptions extends HostOptions {
  /** The port to listen on. Zero picks a free one. */
  readonly port: number;
  /**
   * The sites whose pages may connect. A page served from this machine itself
   * (localhost) may connect when `allowLocalOrigins` is true, and so may a
   * program that is not a browser. When `allowLocalOrigins` is false and
   * `allowedOrigins` is non-empty, requests omitting `Origin` are also rejected.
   */
  readonly allowedOrigins?: readonly string[];
  /** Whether localhost / 127.0.0.1 / [::1] origins bypass `allowedOrigins`. Defaults to true. */
  readonly allowLocalOrigins?: boolean;
  /**
   * Number of trusted reverse-proxy hops in front of this server (e.g. 1 on
   * Cloud Run). When 0 (default), `X-Forwarded-For` is ignored to prevent IP
   * spoofing.
   */
  readonly trustedProxyHops?: number;
  /** Maximum time an unseated connection may wait before its first match message. */
  readonly handshakeTimeoutMs?: number;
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
  /**
   * Marks the server as draining (refusing new room creation / quick-match
   * joins while letting existing matches finish cleanly), waiting up to
   * `timeoutMs` for active rooms to reach 0 before closing.
   */
  beginDrain(timeoutMs?: number): Promise<void>;
  /** Stops listening and ends every connection immediately. */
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

/** The client's network address, respecting only the configured number of trusted proxy hops. */
function clientAddress(request: IncomingMessage, trustedProxyHops: number): string {
  if (trustedProxyHops > 0) {
    const forwarded = request.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? '');
    const hops = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    if (hops.length > 0) {
      return hops[Math.max(0, hops.length - trustedProxyHops)] ?? 'unknown';
    }
  }
  return request.socket.remoteAddress ?? 'unknown';
}

/**
 * Inspects an opening frame before binding a connection to a build engine.
 * Answers versionless `ping` directly and extracts `contentVersion` otherwise.
 */
function inspectOpening(text: string): { pingSentAt: number | null; version: number | null } {
  if (text.length > MAX_MESSAGE_LENGTH) return { pingSentAt: null, version: null };
  try {
    const message: unknown = JSON.parse(text);
    if (typeof message !== 'object' || message === null) return { pingSentAt: null, version: null };
    const record = message as Record<string, unknown>;
    if (
      record.type === 'ping' &&
      typeof record.sentAt === 'number' &&
      Number.isFinite(record.sentAt)
    ) {
      return { pingSentAt: record.sentAt, version: null };
    }
    const version = record.contentVersion;
    return {
      pingSentAt: null,
      version: typeof version === 'number' && Number.isSafeInteger(version) ? version : null,
    };
  } catch {
    return { pingSentAt: null, version: null };
  }
}

/** Starts the match server and resolves once it listens. */
export function startServer(options: ServerOptions): Promise<RunningServer> {
  const host = new MatchHost(options);
  const data = options.data ?? GAME_DATA;
  const allowed = options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const allowLocalOrigins = options.allowLocalOrigins ?? true;
  const trustedProxyHops = Math.max(0, Math.floor(options.trustedProxyHops ?? 0));
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
  const maxConnections = options.maxConnections ?? 1000;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 32;
  const tickMs = options.tickMs ?? TICK_MS;
  const log = options.log ?? (() => undefined);
  const alive = new WeakSet<WebSocket>();
  const pingSentAt = new WeakMap<WebSocket, number>();
  const perIp = new Map<string, number>();

  // Older builds, each loaded when its first player connects.
  const older = options.olderBuilds ?? new Map<number, EngineLoader>();
  const loading = new Map<number, Promise<Engine>>();
  const running = new Map<number, Engine>();
  const broken = new Set<number>();
  const startedAt = performance.now();
  let draining = false;
  let shuttingDown = false;

  const retireOlderBuild = (version: number, engine: Engine, error: unknown): void => {
    broken.add(version);
    running.delete(version);
    loading.delete(version);
    log('olderBuildFailed', {
      contentVersion: version,
      error: error instanceof Error ? error.message : 'unknown',
    });
    try {
      engine.closeAll('This version of the game is no longer played here. Reload the page.');
    } catch {
      // Ignore secondary cleanup failure from a broken older build.
    }
  };

  /** The matches a connection belongs to, from the build its first message names. */
  const engineFor = (
    version: number | null,
  ): { engine: Engine | Promise<Engine>; version: number | null } => {
    if (version === null || version === data.contentVersion || broken.has(version)) {
      return { engine: host, version: null };
    }
    const load = older.get(version);
    // A build this server does not keep: its own host says `wrongVersion`.
    if (load === undefined) return { engine: host, version: null };
    let engine = loading.get(version);
    if (engine === undefined) {
      engine = load().then(
        (loaded) => {
          if (broken.has(version) || draining) {
            try {
              loaded.closeAll(
                'This version of the game is no longer played here. Reload the page.',
              );
            } catch {
              // Ignore secondary cleanup failure.
            }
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
    return { engine, version };
  };

  const everyEngine = (): Engine[] => [host, ...running.values()];
  const totalActiveRooms = (): number =>
    everyEngine().reduce((sum, engine) => sum + (engine.activeRooms ?? engine.rooms), 0);

  const http = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    if (request.method === 'GET' && path === '/metrics') {
      response
        .writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        })
        .end(
          JSON.stringify({
            ok: !draining,
            draining,
            activeRooms: totalActiveRooms(),
            spectators: everyEngine().reduce((sum, engine) => sum + (engine.spectators ?? 0), 0),
            connections: sockets.clients.size,
            protocolVersion: PROTOCOL_VERSION,
            contentVersion: data.contentVersion,
            uptimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
          }),
        );
      return;
    }
    // Ask at `/`, `/health`, or `/healthz` (Cloud Run reserves `/healthz` itself).
    if (request.method !== 'GET' || (path !== '/' && path !== '/health' && path !== '/healthz')) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    if (draining) {
      response
        .writeHead(503, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        })
        .end(JSON.stringify({ name: 'shattersky-match', status: 'draining' }));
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
    if (shuttingDown || (draining && totalActiveRooms() === 0)) {
      return turnAway(socket, '503 Service Unavailable');
    }
    const origin = request.headers.origin;
    if (origin === undefined) {
      // In production (allowLocalOrigins: false) with an explicit allowlist,
      // reject omitted Origin headers so non-browser scripts cannot bypass origin checks.
      if (!allowLocalOrigins && allowed.length > 0) {
        return turnAway(socket, '403 Forbidden');
      }
    } else if (!allowed.includes(origin) && !(allowLocalOrigins && isLocal(origin))) {
      return turnAway(socket, '403 Forbidden');
    }
    if (sockets.clients.size >= maxConnections) return turnAway(socket, '503 Service Unavailable');
    const ip = clientAddress(request, trustedProxyHops);
    const activeFromIp = perIp.get(ip) ?? 0;
    if (activeFromIp >= maxConnectionsPerIp) return turnAway(socket, '429 Too Many Requests');
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request));
  });

  sockets.on('connection', (ws: WebSocket, request: IncomingMessage) => {
    const ip = clientAddress(request, trustedProxyHops);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    alive.add(ws);

    let line: Line | null = null;
    let boundVersion: number | null = null;
    let boundEngine: Engine | null = null;
    let peerRttMs: number | undefined;
    let early: string[] = [];
    let gone = false;
    let closedByServer = false;
    let windowStart = performance.now();
    let windowCount = 0;

    const clearHandshakeTimer = (): void => {
      if (handshakeTimer !== null) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
    };

    let handshakeTimer: ReturnType<typeof setTimeout> | null =
      handshakeTimeoutMs > 0
        ? setTimeout(() => {
            handshakeTimer = null;
            if (!gone && line === null && early.length === 0) {
              closedByServer = true;
              if (ws.readyState === ws.OPEN) ws.close(1008, 'Timed out waiting for match request.');
            }
          }, handshakeTimeoutMs)
        : null;

    const sendRaw = (payload: string): void => {
      if (ws.readyState !== ws.OPEN || closedByServer) return;
      if (ws.bufferedAmount > MAX_UNSENT_BYTES) {
        // It will come back with `hello` and get a snapshot.
        closedByServer = true;
        ws.terminate();
        return;
      }
      ws.send(payload, (error) => {
        if (error != null && !gone) {
          log('sendFailed', { error: error.message });
        }
      });
    };

    const peer: Peer = {
      send: (message: ServerMessage) => sendRaw(JSON.stringify(message)),
      sendRaw,
      close: (reason: string) => {
        closedByServer = true;
        early = [];
        clearHandshakeTimer();
        if (ws.readyState === ws.OPEN) ws.close(1000, reason.slice(0, 120));
      },
      get rttMs() {
        return peerRttMs;
      },
    };

    const handTo = (engine: Engine, version: number | null): void => {
      if (gone || closedByServer) return;
      clearHandshakeTimer();
      try {
        const mine = engine.connect(peer);
        line = mine;
        boundEngine = engine;
        boundVersion = engine === host ? null : version;
        if (peerRttMs !== undefined) mine.recordRtt?.(peerRttMs);
        const now = performance.now();
        const queued = early;
        early = [];
        for (const text of queued) {
          if (gone || closedByServer) break;
          mine.receive(text, now);
        }
      } catch (error) {
        if (engine !== host && version !== null) {
          retireOlderBuild(version, engine, error);
        } else {
          log('connectionFailed', { error: error instanceof Error ? error.message : 'unknown' });
        }
        peer.close('This match encountered an error.');
      }
    };

    ws.on('message', (frame, isBinary) => {
      if (gone || closedByServer) return;
      if (isBinary) {
        closedByServer = true;
        clearHandshakeTimer();
        ws.close(1003, 'Text only.');
        return;
      }
      const now = performance.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        windowCount = 1;
      } else {
        windowCount += 1;
        if (windowCount > MAX_MESSAGES_PER_SECOND) {
          closedByServer = true;
          clearHandshakeTimer();
          ws.close(1008, 'Too many messages too quickly.');
          return;
        }
      }

      const text = Buffer.isBuffer(frame)
        ? frame.toString('utf8')
        : Array.isArray(frame)
          ? Buffer.concat(frame).toString('utf8')
          : Buffer.from(frame).toString('utf8');

      if (line !== null) {
        try {
          line.receive(text, now);
        } catch (error) {
          if (boundEngine !== null && boundVersion !== null) {
            retireOlderBuild(boundVersion, boundEngine, error);
          } else {
            log('receiveFailed', { error: error instanceof Error ? error.message : 'unknown' });
          }
          peer.close('This match encountered an error.');
        }
        return;
      }

      if (early.length === 0) {
        const opening = inspectOpening(text);
        if (opening.pingSentAt !== null) {
          peer.send({ type: 'pong', sentAt: opening.pingSentAt });
          return;
        }
        clearHandshakeTimer();
        early.push(text);
        const target = engineFor(opening.version);
        if (target.engine instanceof Promise) {
          void target.engine.then(
            (loaded) => handTo(loaded, target.version),
            (error: unknown) => {
              log('olderBuildFailed', {
                contentVersion: target.version ?? 0,
                error: error instanceof Error ? error.message : 'unknown',
              });
              handTo(host, null);
            },
          );
        } else {
          handTo(target.engine, target.version);
        }
        return;
      }

      early.push(text);
      if (early.length > MAX_EARLY_MESSAGES) {
        closedByServer = true;
        early = [];
        ws.close(1008, 'Too much before the match was found.');
      }
    });

    ws.on('pong', () => {
      alive.add(ws);
      const sent = pingSentAt.get(ws);
      if (sent !== undefined) {
        pingSentAt.delete(ws);
        const rttMs = Math.max(0, Math.round(performance.now() - sent));
        peerRttMs = rttMs;
        line?.recordRtt?.(rttMs);
      }
    });
    if (ws.readyState === ws.OPEN) {
      pingSentAt.set(ws, performance.now());
      ws.ping();
    }
    ws.on('close', () => {
      gone = true;
      early = [];
      pingSentAt.delete(ws);
      clearHandshakeTimer();
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left <= 0) perIp.delete(ip);
      else perIp.set(ip, left);
      if (line !== null) {
        try {
          line.closed(performance.now());
        } catch (error) {
          if (boundEngine !== null && boundVersion !== null) {
            retireOlderBuild(boundVersion, boundEngine, error);
          } else {
            log('closeFailed', { error: error instanceof Error ? error.message : 'unknown' });
          }
        }
      }
    });
    ws.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ECONNRESET' && error.code !== 'EPIPE') {
        log('socketError', { error: error.message });
      }
    });
  });

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, () => {
      http.off('error', reject);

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
              retireOlderBuild(version, engine, error);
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
          pingSentAt.set(ws, performance.now());
          ws.ping();
        }
      }, HEARTBEAT_MS);

      let closing: Promise<void> | null = null;
      let drainPromise: Promise<void> | null = null;
      let drainTimer: ReturnType<typeof setInterval> | null = null;

      const clearDrainTimer = (): void => {
        if (drainTimer !== null) {
          clearInterval(drainTimer);
          drainTimer = null;
        }
      };

      const close = (): Promise<void> => {
        if (closing !== null) return closing;
        draining = true;
        shuttingDown = true;
        clearDrainTimer();
        clearInterval(clock);
        clearInterval(heartbeat);
        for (const engine of everyEngine()) {
          try {
            engine.setDraining?.(true);
            engine.closeAll('The match server is restarting.');
          } catch {
            // Ignore secondary failure during shutdown.
          }
        }
        closing = new Promise<void>((done) => {
          const finish = (): void => {
            for (const ws of sockets.clients) ws.terminate();
            sockets.close(() => http.close(() => done()));
            http.closeAllConnections();
          };
          if (sockets.clients.size === 0) {
            finish();
            return;
          }
          const flush = setTimeout(finish, SHUTDOWN_FLUSH_MS);
          flush.unref();
        });
        return closing;
      };

      const beginDrain = (timeoutMs = DEFAULT_DRAIN_TIMEOUT_MS): Promise<void> => {
        if (closing !== null) return closing;
        if (drainPromise !== null) return drainPromise;
        draining = true;
        for (const engine of everyEngine()) {
          try {
            engine.setDraining?.(true);
          } catch {
            // Ignore secondary failure from an older build.
          }
        }
        const safeTimeoutMs = Math.max(0, Math.floor(timeoutMs));
        const active = totalActiveRooms();
        log('draining', { activeRooms: active, timeoutMs: safeTimeoutMs });
        if (active === 0 || safeTimeoutMs === 0) {
          drainPromise = close();
          return drainPromise;
        }
        const deadline = performance.now() + safeTimeoutMs;
        drainPromise = new Promise<void>((resolve, reject) => {
          const finishDrain = (): void => {
            clearDrainTimer();
            log('drainFinished', { remainingRooms: totalActiveRooms() });
            close().then(resolve, reject);
          };
          drainTimer = setInterval(() => {
            if (closing !== null) {
              clearDrainTimer();
              closing.then(resolve, reject);
              return;
            }
            if (totalActiveRooms() === 0 || performance.now() >= deadline) {
              finishDrain();
            }
          }, DRAIN_POLL_MS);
          drainTimer.unref();
        });
        return drainPromise;
      };

      resolve({
        port: (http.address() as AddressInfo).port,
        host,
        beginDrain,
        close,
      });
    });
  });
}
