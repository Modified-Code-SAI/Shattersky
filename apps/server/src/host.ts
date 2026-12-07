/**
 * Every room of this server, and the way a new connection finds its room.
 *
 * Like a room, the host knows nothing about sockets or clocks. A connection
 * is a `Peer` to send through and a `Line` to feed what arrived, and time is
 * whatever number `advance` is given. The real server (server.ts) plugs in
 * WebSockets and the machine's clock. Tests and scripts plug in their own.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  MATCH_CODE_LENGTH,
  PROTOCOL_VERSION,
  TICK_MS,
  type ClientMessage,
  type MatchLength,
  type NetErrorReason,
  type OnlineMode,
  type WorldView,
} from '@shattersky/protocol';
import type { TokenVerifier } from './auth.ts';
import { cleanCode, cleanName, parseClientMessage } from './parse.ts';
import { Room, type BotMaker, type Log, type Member, type Peer } from './room.ts';
import { seatsAllowed } from './setup.ts';
import { StandingsBook } from './standings.ts';

/**
 * The letters of a match code. No vowels, so a code never spells a word, and
 * no letters that look alike when read out or typed from a phone.
 */
const CODE_LETTERS = 'BCDFGHJKMNPQRSTVWXZ';

/** The most ticks a room runs in one go when the server has fallen behind. */
const MAX_CATCH_UP_TICKS = 5;
/** A room further behind than this many ticks stops trying to catch up and runs late. */
const MAX_LAG_TICKS = 10;
/** How often rooms are tidied, in milliseconds. */
const SWEEP_EVERY_MS = 1000;
/** A connection that sends this many messages nobody understands is closed. */
const MAX_BAD_MESSAGES = 8;

export interface HostOptions {
  /** The game data matches are played with. The game's own by default. */
  readonly data?: GameData;
  /** Makes the bot for a seat left open. Leave it out and every seat needs a person. */
  readonly createBot?: BotMaker | null;
  /** How long a tick lasts on the caller's clock. 50 ms by default: 20 ticks a second. */
  readonly tickMs?: number;
  /** The most rooms at one time. */
  readonly maxRooms?: number;
  /** Optional wait before a quick-match lobby fills remaining seats with bots. */
  readonly quickStartMs?: number;
  /** Verifies Firebase ID tokens sent by signed-in Wardens. */
  readonly verifyToken?: TokenVerifier | null;
  /** Server-authoritative standings book for verified Wardens. */
  readonly standings?: StandingsBook;
  readonly log?: Log;
  /** For tests: the match code, the token and the seed to use instead of random ones. */
  readonly random?: {
    readonly code?: () => string;
    readonly token?: () => string;
    readonly seed?: () => number;
  };
}

/** The server's end of one connection. Feed it what arrives. */
export interface Line {
  /** One text frame from the browser. `now` is the caller's clock, in milliseconds. */
  receive(text: string, now: number): void;
  /** The connection is gone. */
  closed(now: number): void;
}

function randomCode(): string {
  let code = '';
  for (let i = 0; i < MATCH_CODE_LENGTH; i++) {
    code += CODE_LETTERS.charAt(randomInt(CODE_LETTERS.length));
  }
  return code;
}

/**
 * Every room of the server. The server keeps the hosts of older versions of
 * the game too, bundled from main's history by this class's name (see
 * older-builds.ts), so keep the name, and keep `new MatchHost({ log, createBot })`.
 */
export class MatchHost {
  readonly standings: StandingsBook;
  readonly #rooms = new Map<string, Room>();
  readonly #data: GameData;
  readonly #createBot: BotMaker | null;
  readonly #tickMs: number;
  readonly #maxRooms: number;
  readonly #quickStartMs: number | undefined;
  readonly #verifyToken: TokenVerifier | null;
  readonly #log: Log;
  readonly #newCode: () => string;
  readonly #newToken: () => string;
  readonly #newSeed: () => number;
  #nextSweepAt = 0;

  constructor(options: HostOptions = {}) {
    this.#data = options.data ?? GAME_DATA;
    this.#createBot = options.createBot ?? null;
    this.#tickMs = options.tickMs ?? TICK_MS;
    this.#maxRooms = options.maxRooms ?? 200;
    this.#quickStartMs = options.quickStartMs;
    this.#verifyToken = options.verifyToken ?? null;
    this.standings = options.standings ?? new StandingsBook();
    this.#log = options.log ?? (() => undefined);
    this.#newCode = options.random?.code ?? randomCode;
    this.#newToken = options.random?.token ?? (() => randomBytes(18).toString('base64url'));
    this.#newSeed = options.random?.seed ?? (() => randomInt(0x1_0000_0000));
  }

  /** How many rooms there are: lobbies, matches under way and ones just ended. */
  get rooms(): number {
    return this.#rooms.size;
  }

  /** How many people are connected to a room. */
  get players(): number {
    let players = 0;
    for (const room of this.#rooms.values()) players += room.connected;
    return players;
  }

  /** The room with this code, for tests and tools. */
  room(code: string): Room | undefined {
    return this.#rooms.get(cleanCode(code));
  }

  /** Takes a new connection. Feed what arrives on it to the line that comes back. */
  connect(peer: Peer): Line {
    let room: Room | null = null;
    let member: Member | null = null;
    let badMessages = 0;

    const refuse = (reason: NetErrorReason): void => peer.send({ type: 'error', reason });
    const countBad = (reason: NetErrorReason): void => {
      badMessages += 1;
      if (badMessages >= MAX_BAD_MESSAGES) {
        peer.close('Too many messages that make no sense.');
      } else {
        refuse(reason);
      }
    };

    const versionsMatch = (message: { protocolVersion: number; contentVersion: number }) =>
      message.protocolVersion === PROTOCOL_VERSION &&
      message.contentVersion === this.#data.contentVersion;

    const seat = (found: Room, result: Member | NetErrorReason, idToken?: string): void => {
      if (typeof result === 'string') {
        if (result === 'badToken' || result === 'noSuchMatch') countBad(result);
        else refuse(result);
        return;
      }
      room = found;
      member = result;
      this.#verify(found, result, idToken);
    };

    const first = (message: ClientMessage, now: number): void => {
      switch (message.type) {
        case 'ping':
          peer.send({ type: 'pong', sentAt: message.sentAt });
          return;
        case 'createMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          if (!seatsAllowed(message.mode, message.seats)) return refuse('badMessage');
          const created = this.#openRoom(message, false);
          if (created === null) return refuse('serverBusy');
          this.#log('matchCreated', {
            code: created.code,
            mode: message.mode,
            seats: message.seats,
          });
          seat(created, created.join(cleanName(message.name), peer, now), message.idToken);
          return;
        }
        case 'findMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          if (!seatsAllowed(message.mode, message.seats)) return refuse('badMessage');
          const waiting = this.#findQuickRoom(
            message.mode,
            message.seats,
            message.length,
            message.durationMs,
          );
          if (waiting !== undefined) {
            seat(waiting, waiting.join(cleanName(message.name), peer, now), message.idToken);
            return;
          }
          const created = this.#openRoom(message, true);
          if (created === null) return refuse('serverBusy');
          this.#log('quickMatchOpened', {
            code: created.code,
            mode: message.mode,
            seats: message.seats,
          });
          seat(created, created.join(cleanName(message.name), peer, now), message.idToken);
          return;
        }
        case 'joinMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          const found = this.#rooms.get(cleanCode(message.code));
          if (found === undefined || found.closed) return countBad('noSuchMatch');
          seat(found, found.join(cleanName(message.name), peer, now), message.idToken);
          return;
        }
        case 'hello': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          const found = this.#rooms.get(cleanCode(message.matchId));
          if (found === undefined || found.closed) return countBad('noSuchMatch');
          seat(found, found.rejoin(message.token, peer));
          return;
        }
        default:
          // Everything else needs a seat first.
          countBad('badMessage');
      }
    };

    return {
      receive: (text, now) => {
        const message = parseClientMessage(text);
        if (message === null) {
          countBad('badMessage');
          return;
        }
        // A member who left, or whose seat another connection took, starts over.
        if (member !== null && (member.gone || member.peer !== peer)) {
          room = null;
          member = null;
        }
        if (room === null || member === null) {
          first(message, now);
          return;
        }
        const current = room;
        current.handle(member, message, now);
        if (current.closed) {
          this.#evictClosed(current);
          room = null;
          member = null;
        }
      },
      closed: (now) => {
        if (room !== null && member !== null) {
          room.drop(member, peer, now);
          if (room.closed) this.#evictClosed(room);
        }
        room = null;
        member = null;
      },
    };
  }

  /**
   * Moves time on. Runs every tick that has come due in every match, and now
   * and then tidies the rooms. Call it often: several times a tick.
   */
  advance(now: number): void {
    for (const [code, room] of this.#rooms) {
      if (room.closed) {
        this.#rooms.delete(code);
        this.#log('roomClosed', { code });
        continue;
      }
      try {
        if (room.state === 'lobby') room.advanceLobby(now);
        if (room.state !== 'running') continue;
        // Nobody is watching: the match waits for someone to come back.
        if (room.connected === 0) {
          room.nextTickAt = now + this.#tickMs;
          continue;
        }
        let ran = 0;
        while (now >= room.nextTickAt && ran < MAX_CATCH_UP_TICKS && room.state === 'running') {
          room.tick(now);
          room.nextTickAt += this.#tickMs;
          ran += 1;
        }
        // Too far behind to catch up in bursts: let the match run late instead.
        if (now - room.nextTickAt > this.#tickMs * MAX_LAG_TICKS) room.nextTickAt = now;
      } catch (error) {
        this.#log('roomFailed', {
          code,
          error: error instanceof Error ? error.message : 'unknown',
        });
        room.close('This match encountered an error.');
        this.#rooms.delete(code);
        this.#log('roomClosed', { code });
      }
    }

    if (now < this.#nextSweepAt) return;
    this.#nextSweepAt = now + SWEEP_EVERY_MS;
    for (const [code, room] of this.#rooms) {
      if (room.sweep(now)) {
        this.#rooms.delete(code);
        this.#log('roomClosed', { code });
      }
    }
  }

  /** Closes every room, for when the server shuts down. */
  closeAll(reason: string): void {
    for (const room of this.#rooms.values()) room.close(reason);
    this.#rooms.clear();
  }

  #evictClosed(room: Room): void {
    if (this.#rooms.get(room.code) !== room) return;
    this.#rooms.delete(room.code);
    this.#log('roomClosed', { code: room.code });
  }

  #openRoom(
    spec: {
      readonly mode: OnlineMode;
      readonly seats: number;
      readonly length: MatchLength;
      readonly durationMs?: number;
    },
    quickMatch: boolean,
  ): Room | null {
    const code = this.#freeCode();
    if (code === null) return null;
    const created = new Room({
      code,
      mode: spec.mode,
      seats: spec.seats,
      length: spec.length,
      ...(spec.durationMs === undefined ? {} : { durationMs: spec.durationMs }),
      ...(quickMatch ? { quickMatch: true } : {}),
      ...(this.#quickStartMs === undefined ? {} : { quickStartMs: this.#quickStartMs }),
      onMatchEnded: (world, members) => this.#recordStandings(created, world, members),
      seed: this.#newSeed(),
      data: this.#data,
      newToken: this.#newToken,
      createBot: this.#createBot,
      tickMs: this.#tickMs,
      log: this.#log,
    });
    this.#rooms.set(code, created);
    return created;
  }

  #findQuickRoom(
    mode: OnlineMode,
    seats: number,
    length: MatchLength,
    durationMs: number | undefined,
  ): Room | undefined {
    for (const room of this.#rooms.values()) {
      if (!room.quickMatch || !room.hasOpenSeat()) continue;
      if (room.mode !== mode || room.seatCount !== seats || room.length !== length) continue;
      if (room.durationMs !== durationMs) continue;
      return room;
    }
    return undefined;
  }

  #verify(room: Room, member: Member, idToken: string | undefined): void {
    if (idToken === undefined || this.#verifyToken === null) return;
    let checked: ReturnType<TokenVerifier>;
    try {
      checked = this.#verifyToken(idToken);
    } catch (error) {
      this.#log('tokenVerifyFailed', {
        code: room.code,
        seat: member.seat,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return;
    }
    if (checked instanceof Promise) {
      void checked.then(
        (user) => {
          if (user !== null) room.markVerified(member, user.uid, !user.guest);
        },
        (error: unknown) => {
          this.#log('tokenVerifyFailed', {
            code: room.code,
            seat: member.seat,
            error: error instanceof Error ? error.message : 'unknown',
          });
        },
      );
      return;
    }
    if (checked !== null) room.markVerified(member, checked.uid, !checked.guest);
  }

  #recordStandings(room: Room, world: WorldView, members: readonly Member[]): void {
    // Only ranked quick-match games with verified opponents on opposing teams update Elo.
    if (!room.quickMatch) return;
    const uidBySeat = new Map<number, string>();
    const verifiedTeams = new Set<number>();
    for (const member of members) {
      if (member.verified && member.uid !== null) {
        uidBySeat.set(member.seat, member.uid);
        const player = world.players[member.seat];
        if (player !== undefined) verifiedTeams.add(player.team);
      }
    }
    if (uidBySeat.size < 2 || verifiedTeams.size < 2) return;
    const updated = this.standings.recordMatch(world, uidBySeat);
    for (const standing of updated.values()) {
      this.#log('standingUpdated', {
        rating: standing.rating,
        matches: standing.matches,
        won: standing.won,
      });
    }
  }

  /** A code no room has, or null when the server is full. */
  #freeCode(): string | null {
    if (this.#rooms.size >= this.#maxRooms) return null;
    for (let attempt = 0; attempt < 50; attempt++) {
      const code = cleanCode(this.#newCode());
      if (code !== '' && !this.#rooms.has(code)) return code;
    }
    return null;
  }
}
