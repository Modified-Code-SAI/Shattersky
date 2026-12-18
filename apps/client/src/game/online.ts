/**
 * Playing online, as the game keeps it: where the match server is, the
 * Warden's name, the code being typed, the lobby, and the seat that is kept
 * so that a dropped line can come back to it.
 *
 * The name is the Warden's own, from their account, once they have chosen one.
 * Until then it is the one typed here, which stays in the browser from one visit
 * to the next. The seat stays only as long as the tab does, which is as long as
 * it is any use.
 */
import type { LobbyView, NetErrorReason, ServerMessage } from '@shattersky/protocol';
import { onlineOf, type OnlineModel } from '../ui/online.ts';
import type { MatchLink, Welcome } from './live-session.ts';
import { Lobby, VERSIONS, tidyCode, type OnlineKind, type SavedSeat } from './lobby.ts';
import { createLoopbackLobby } from './loopback-lobby.ts';
import { webSocketLink, type SocketLike } from './match-link.ts';
import { ServerWatch, type Ask } from './server-status.ts';
import type { KeyValueStore } from './settings.ts';

const NAME_KEY = 'shattersky.name.v1';
const SEAT_KEY = 'shattersky.seat.v1';

/**
 * The match server of the published game, with its path. A build can name
 * another with `VITE_MATCH_SERVER`, and an address with `?server=`.
 */
export const MATCH_SERVER = 'wss://shattersky-match-1042613800890.us-east1.run.app/match';

/**
 * How long a line may take to open, in milliseconds. The server sleeps when
 * nobody plays, and the first call after a quiet spell waits while it wakes.
 */
export const OPEN_TIMEOUT_MS = 15000;

/** The word that stands for the stand-in lobby inside the page, in `?server=`. */
export const LOOPBACK_SERVER = 'loopback';

/** The longest a name may be while it is typed. The server cuts it to its own length. */
const MAX_TYPED_NAME = 32;

/** How long to wait before each new try to come back to a match, in milliseconds. */
const RETRY_AFTER_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000];

/** The server's words that mean the seat is gone for good. */
const SEAT_GONE: readonly NetErrorReason[] = ['noSuchMatch', 'badToken', 'matchOver'];

/**
 * Where the match server is: `?server=` in the address bar, or else the
 * address the game was built with. Null when there is neither, or when the
 * address is not one a line can be opened to, such as `?server=off`.
 */
export function serverAddress(query: URLSearchParams, built: string | undefined): string | null {
  const asked = query.get('server');
  const address = (asked !== null && asked !== '' ? asked : (built ?? '')).trim();
  if (address === LOOPBACK_SERVER) return address;
  return /^wss?:\/\/[^\s]+$/.test(address) ? address : null;
}

export interface DeepLink {
  readonly kind: 'join' | 'spectate';
  readonly code: string;
}

/**
 * Parses `?join=CODE`, `?spectate=CODE`, and legacy `?match=CODE` / `?code=CODE`
 * query parameters from the page URL.
 */
export function parseDeepLink(query: URLSearchParams): DeepLink | null {
  const spectate = query.get('spectate');
  if (spectate !== null && tidyCode(spectate) !== '') {
    return { kind: 'spectate', code: tidyCode(spectate) };
  }
  for (const key of ['join', 'match', 'code'] as const) {
    const raw = query.get(key);
    if (raw !== null && tidyCode(raw) !== '') {
      return { kind: 'join', code: tidyCode(raw) };
    }
  }
  if (query.has('spectate')) return { kind: 'spectate', code: '' };
  if (query.has('join') || query.has('match') || query.has('code')) {
    return { kind: 'join', code: '' };
  }
  return null;
}

function defaultPageUrl(): string | null {
  return typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : null;
}

/** Builds a shareable `?join=CODE` invite URL, or null when no page address or code is available. */
export function inviteUrl(
  code: string,
  page: string | null = defaultPageUrl(),
  server?: string | null,
): string | null {
  const tidy = tidyCode(code);
  if (page === null || page === '' || tidy === '') return null;
  const query = new URLSearchParams({ join: tidy });
  if (server !== undefined && server !== null && server !== '' && server !== LOOPBACK_SERVER) {
    query.set('server', server);
  }
  return `${page}?${query.toString()}`;
}

/** Builds a shareable `?spectate=CODE` spectator URL, or null when no page address or code is available. */
export function spectateUrl(
  code: string,
  page: string | null = defaultPageUrl(),
  server?: string | null,
): string | null {
  const tidy = tidyCode(code);
  if (page === null || page === '' || tidy === '') return null;
  const query = new URLSearchParams({ spectate: tidy });
  if (server !== undefined && server !== null && server !== '' && server !== LOOPBACK_SERVER) {
    query.set('server', server);
  }
  return `${page}?${query.toString()}`;
}

function read(store: KeyValueStore | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(store: KeyValueStore | null, key: string, value: string | null): void {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
  } catch {
    // A browser that refuses to keep things loses the name or the seat, and nothing else.
  }
}

function readSeat(store: KeyValueStore | null): SavedSeat | null {
  const text = read(store, SEAT_KEY);
  if (text === null) return null;
  try {
    const saved = JSON.parse(text) as unknown;
    if (typeof saved !== 'object' || saved === null) return null;
    const { code, token } = saved as Record<string, unknown>;
    return typeof code === 'string' && typeof token === 'string' ? { code, token } : null;
  } catch {
    return null;
  }
}

export interface OnlineOptions {
  /** The page's address parameters: `server`, `join`, `spectate`, `match`, or `code`. */
  readonly query: URLSearchParams;
  /** The match server's address the game was built with, if it was built with one. */
  readonly built: string | undefined;
  /** Where the name is kept. */
  readonly store: KeyValueStore | null;
  /**
   * The name the Warden chose for their account, or null while they have not
   * chosen one. Left out, the name typed here is the only one.
   */
  readonly wardenName?: () => string | null;
  /** Optional proof of a signed-in Warden account, attached to lobby messages. */
  readonly idToken?: () => Promise<string | null> | string | null;
  /** True when the Warden has a saved stronghold blueprint ready to use in matches. */
  readonly hasBlueprint?: () => boolean;
  /** Where the seat is kept: the tab's own storage. */
  readonly tabStore: KeyValueStore | null;
  /** The page's own address with nothing after the path, for the link a friend opens. */
  readonly page: string | null;
  /** Called when what the window shows has changed. */
  changed(): void;
  /** The match has started, or the line came back into it: the line is the game's. */
  onWelcome(
    link: MatchLink,
    welcome: Welcome,
    early: readonly ServerMessage[],
    lobby: LobbyView | null,
  ): void;
  /** Called when the tries to come back to a running match have all failed. */
  onGaveUp(): void;
  /** For tests: opens a line. The default is a WebSocket, or the stand-in. */
  readonly open?: () => Promise<MatchLink>;
  /** For tests: makes the socket of a line. The default is the browser's own. */
  readonly socket?: (url: string) => SocketLike;
  /** For tests: runs `callback` later. The default is the page's own timer. */
  readonly later?: (callback: () => void, milliseconds: number) => void;
  /** For tests: asks the match server how it is. The default is the browser's `fetch`. */
  readonly ask?: Ask;
}

export class Online {
  readonly #options: OnlineOptions;
  readonly #later: (callback: () => void, milliseconds: number) => void;
  readonly #deepLink: DeepLink | null;
  #server: string | null;
  /** What is known of the match server: whether it answers, and with the same game. */
  #watch: ServerWatch;
  #lobby: Lobby;
  /** The name typed here on an earlier visit, or in this one. */
  #kept: string;
  /** True once a name was typed here in this visit: it then comes before the account's. */
  #typed = false;
  #code: string;
  #saved: SavedSeat | null;
  /** How many tries to come back have failed in a row. Null while nobody is trying by itself. */
  #retries: number | null = null;
  /** Monotonic counter invalidating stale async idToken lookups after leave/forget/new action. */
  #tokenAttempt = 0;

  constructor(options: OnlineOptions) {
    this.#options = options;
    this.#later =
      options.later ?? ((callback, milliseconds) => void window.setTimeout(callback, milliseconds));
    this.#server = serverAddress(options.query, options.built);
    this.#watch = this.#createWatch();
    this.#kept = (read(options.store, NAME_KEY) ?? '').slice(0, MAX_TYPED_NAME);
    this.#deepLink = parseDeepLink(options.query);
    this.#code = this.#deepLink?.code ?? '';
    this.#saved = readSeat(options.tabStore);
    this.#lobby = this.#createLobby();
  }

  /** True when the address asked to join or spectate a match, so the window opens by itself. */
  get asked(): boolean {
    return this.#deepLink !== null;
  }

  /** True when the address asked specifically to spectate a match (`?spectate=CODE`). */
  get askedSpectate(): boolean {
    return this.#deepLink?.kind === 'spectate';
  }

  /** Parsed deep-link target from the page URL (`?join=`, `?spectate=`, `?match=`, or `?code=`). */
  get deepLink(): DeepLink | null {
    return this.#deepLink;
  }

  /** The tidied match code from `?spectate=CODE`, or null when not spectating via URL. */
  get spectateCode(): string | null {
    return this.#deepLink?.kind === 'spectate' && this.#deepLink.code !== ''
      ? this.#deepLink.code
      : null;
  }

  /** True while a seat is kept that a dropped line can come back to. */
  get hasSeat(): boolean {
    return this.#saved !== null;
  }

  /** Builds a shareable `?join=CODE` link for this page and active match server. */
  inviteUrl(code: string): string | null {
    const server = this.#server;
    if (server === null || server === LOOPBACK_SERVER) return null;
    return inviteUrl(code, this.#options.page, this.#options.query.has('server') ? server : null);
  }

  /** Builds a shareable `?spectate=CODE` link for this page and active match server. */
  spectateUrl(code: string): string | null {
    const server = this.#server;
    if (server === null || server === LOOPBACK_SERVER) return null;
    return spectateUrl(code, this.#options.page, this.#options.query.has('server') ? server : null);
  }

  /**
   * Asks the match server how it is, as the window opens. The question also
   * wakes a server that sleeps, before the player has made a match.
   */
  wake(): void {
    this.#watch.ask();
  }

  #createWatch(): ServerWatch {
    return new ServerWatch(
      this.#server,
      VERSIONS,
      () => this.#options.changed(),
      this.#options.ask,
    );
  }

  /**
   * The name the player goes by online. A player has one name: the window starts
   * from the one their account holds, and follows it until another is typed here.
   */
  get #name(): string {
    if (this.#typed) return this.#kept;
    const warden = this.#options.wardenName?.() ?? null;
    return warden === null ? this.#kept : warden.slice(0, MAX_TYPED_NAME);
  }

  model(): OnlineModel {
    const server = this.#server;
    const page = this.#options.page;
    return onlineOf(this.#lobby.state, {
      available: server !== null,
      standIn: server === LOOPBACK_SERVER,
      server: this.#watch.status,
      name: this.#name,
      code: this.#code,
      saved: this.#saved?.code ?? null,
      ...(this.#options.hasBlueprint?.() === true ? { hasBlueprint: true } : {}),
      linkFor:
        page === null || server === null || server === LOOPBACK_SERVER
          ? null
          : (code) => this.inviteUrl(code) ?? '',
      spectateLinkFor:
        page === null || server === null || server === LOOPBACK_SERVER
          ? null
          : (code) => this.spectateUrl(code) ?? '',
    });
  }

  setName(name: string): void {
    this.#kept = name.slice(0, MAX_TYPED_NAME);
    this.#typed = true;
    write(this.#options.store, NAME_KEY, this.#kept);
    this.#options.changed();
  }

  setCode(code: string): void {
    this.#code = tidyCode(code);
    this.#options.changed();
  }

  /**
   * With no match server to call, lets the player see the lobby with a
   * stand-in inside the page: a Warden called Brindle, who does nothing.
   */
  tryStandIn(): void {
    if (this.#server !== null) return;
    this.#server = LOOPBACK_SERVER;
    this.#watch = this.#createWatch();
    this.#lobby = this.#createLobby();
    this.#options.changed();
  }

  create(kind: OnlineKind, durationMs?: number, expeditionStage?: number): void {
    if (this.#server === null) return;
    this.#retries = null;
    const name = this.#name;
    this.#withToken((token) => this.#lobby.create(name, kind, durationMs, token, expeditionStage));
  }

  quickMatch(kind: OnlineKind, durationMs?: number, expeditionStage?: number): void {
    if (this.#server === null) return;
    this.#retries = null;
    const name = this.#name;
    this.#withToken((token) =>
      this.#lobby.quickMatch(name, kind, durationMs, token, expeditionStage),
    );
  }

  join(): void {
    if (this.#server === null) return;
    this.#retries = null;
    const name = this.#name;
    const code = this.#code;
    this.#withToken((token) => this.#lobby.join(name, code, token));
  }

  /** Connects to a lobby or running match as a read-only spectator. */
  spectate(code?: string): void {
    if (this.#server === null) return;
    this.#retries = null;
    this.#tokenAttempt += 1;
    const target = code !== undefined ? tidyCode(code) : this.#code;
    if (target === '') return;
    this.#code = target;
    this.#lobby.spectate(this.#name, target);
  }

  #withToken(run: (idToken?: string) => void): void {
    const attempt = ++this.#tokenAttempt;
    const getToken = this.#options.idToken;
    if (getToken === undefined) {
      run(undefined);
      return;
    }
    const maybe = getToken();
    if (maybe === null || typeof maybe === 'string') {
      run(maybe ?? undefined);
      return;
    }
    void maybe.then(
      (token) => {
        if (this.#tokenAttempt === attempt) run(token ?? undefined);
      },
      () => {
        if (this.#tokenAttempt === attempt) run(undefined);
      },
    );
  }

  start(): void {
    this.#lobby.start();
  }

  takeSeat(seat: number): void {
    this.#lobby.takeSeat(seat);
  }

  /** Goes back to the seat that is kept, in the lobby or in the match. */
  comeBack(): void {
    if (this.#server === null || this.#saved === null) return;
    this.#tokenAttempt += 1;
    this.#retries = null;
    this.#lobby.rejoin(this.#saved);
  }

  /**
   * Goes back to a running match whose line dropped, and keeps trying for a
   * while when the server cannot be reached. Returns false with no seat to go
   * back to.
   */
  comeBackByItself(): boolean {
    if (this.#server === null || this.#saved === null) return false;
    this.#tokenAttempt += 1;
    this.#retries = 0;
    this.#lobby.rejoin(this.#saved);
    return true;
  }

  /** Leaves the lobby and gives up the seat, or gives up a try. */
  leave(): void {
    this.#tokenAttempt += 1;
    this.#retries = null;
    // Leaving a lobby gives the seat up for good. A try given up or leaving spectate leaves a kept seat alone.
    if (this.#lobby.state.stage === 'lobby' && this.#lobby.state.spectating !== true) {
      this.#keep(null);
    }
    this.#lobby.leave();
  }

  /** The player walked out of a match for good: its seat is not kept. */
  forget(): void {
    this.#tokenAttempt += 1;
    this.#retries = null;
    this.#keep(null);
    if (this.#lobby.state.stage !== 'idle') this.#lobby.leave();
  }

  /** Tears down any in-flight lobby attempts or reconnect timers. */
  dispose(): void {
    this.#tokenAttempt += 1;
    this.#retries = null;
    this.#lobby.leave();
  }

  #keep(saved: SavedSeat | null): void {
    this.#saved = saved;
    // A seat with the stand-in is gone with the page, so it is not written down.
    if (saved !== null && this.#server === LOOPBACK_SERVER) return;
    write(this.#options.tabStore, SEAT_KEY, saved === null ? null : JSON.stringify(saved));
  }

  #open(): Promise<MatchLink> {
    const server = this.#server;
    if (server === null) return Promise.reject(new Error('There is no match server to call.'));
    return new Promise((resolve, reject) => {
      let waiting = true;
      let closedSocket = false;
      let rawSocket: SocketLike | null = null;
      const makeSocket = (url: string): SocketLike => {
        const socket =
          this.#options.socket !== undefined
            ? this.#options.socket(url)
            : (new WebSocket(url) as unknown as SocketLike);
        rawSocket = socket;
        return socket;
      };
      // A line that takes too long is given up, and the pending socket is closed immediately.
      this.#later(() => {
        if (!waiting) return;
        waiting = false;
        if (rawSocket !== null) {
          closedSocket = true;
          try {
            rawSocket.close();
          } catch {
            // Ignore close errors on an aborted socket.
          }
        }
        reject(new Error('The match server took too long to answer.'));
      }, OPEN_TIMEOUT_MS);
      webSocketLink(server, makeSocket).then(
        (link) => {
          if (waiting) resolve(link);
          else if (!closedSocket) link.close();
          waiting = false;
        },
        (error: unknown) => {
          // Also an address the browser will not open a line to, such as a plain one from a secure page.
          if (waiting)
            reject(error instanceof Error ? error : new Error('No line could be opened.'));
          waiting = false;
        },
      );
    });
  }

  #createLobby(): Lobby {
    const open =
      this.#options.open ??
      (this.#server === LOOPBACK_SERVER ? createLoopbackLobby() : () => this.#open());
    return new Lobby(open, {
      onSeat: (saved) => this.#keep(saved),
      onWelcome: (link, welcome, early, lobby) => {
        this.#retries = null;
        this.#options.onWelcome(link, welcome, early, lobby);
      },
      onChange: (state) => {
        if (state.stage === 'idle' && state.error !== null) this.#failed(state.reason);
        this.#options.changed();
      },
    });
  }

  /** A try has failed: with the server's own word when it was the server that refused. */
  #failed(reason: NetErrorReason | null): void {
    if (reason !== null && SEAT_GONE.includes(reason)) this.#keep(null);
    const tries = this.#retries;
    if (tries === null) return;
    const wait = RETRY_AFTER_MS[tries];
    // The server's refusal is its last word. A line that would not open is tried again.
    if (reason !== null || wait === undefined || this.#saved === null) {
      this.#retries = null;
      this.#options.onGaveUp();
      return;
    }
    this.#retries = tries + 1;
    this.#later(() => {
      // Only if nothing else was asked for in the meantime.
      if (this.#retries !== tries + 1 || this.#saved === null) return;
      if (this.#lobby.state.stage !== 'idle') return;
      this.#lobby.rejoin(this.#saved);
    }, wait);
  }
}
