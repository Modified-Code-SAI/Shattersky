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
import type { TokenVerifier, VerifiedUser } from './auth.ts';
import { cleanCode, cleanName, parseClientMessage } from './parse.ts';
import {
  QUICK_MATCH_WAIT_MS,
  Room,
  type BotMaker,
  type Log,
  type Member,
  type Peer,
  type Spectator,
} from './room.ts';
import { clampExpeditionStage, seatsAllowed } from './setup.ts';
import { DEFAULT_SERVER_RATING, StandingsBook } from './standings.ts';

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
/** Starting Elo gap accepted for a freshly opened quick-match lobby. */
const INITIAL_ELO_GAP = 150;
/** Expanded Elo gap accepted before the final open-matching fallback window. */
const WIDE_ELO_GAP = 800;

export interface HostOptions {
  /** The game data matches are played with. The game's own by default. */
  readonly data?: GameData;
  /** Makes the bot for a seat left open. Leave it out and every seat needs a person. */
  readonly createBot?: BotMaker | null;
  /** How long a tick lasts on the caller's clock. 50 ms by default: 20 ticks a second. */
  readonly tickMs?: number;
  /** The most rooms at one time. */
  readonly maxRooms?: number;
  /** Optional wait before a quick-match lobby fills remaining seats with bots (default 15_000 ms). */
  readonly quickMatchWaitMs?: number;
  /** Alias for `quickMatchWaitMs`, kept for backwards compatibility. */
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
  /** Optional transport RTT sample in milliseconds (e.g. WebSocket ping/pong). */
  recordRtt?(rttMs: number): void;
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
  readonly #quickMatchWaitMs: number;
  readonly #verifyToken: TokenVerifier | null;
  readonly #log: Log;
  readonly #newCode: () => string;
  readonly #newToken: () => string;
  readonly #newSeed: () => number;
  #nextSweepAt = 0;
  #draining = false;

  constructor(options: HostOptions = {}) {
    this.#data = options.data ?? GAME_DATA;
    this.#createBot = options.createBot ?? null;
    this.#tickMs = options.tickMs ?? TICK_MS;
    this.#maxRooms = options.maxRooms ?? 200;
    this.#quickMatchWaitMs =
      options.quickMatchWaitMs ?? options.quickStartMs ?? QUICK_MATCH_WAIT_MS;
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

  /** How many rooms are still in lobby or actively running (excludes ended/closed rooms). */
  get activeRooms(): number {
    let active = 0;
    for (const room of this.#rooms.values()) {
      if (!room.closed && room.state !== 'over') active += 1;
    }
    return active;
  }

  /** True while the host is draining and refusing new matches. */
  get draining(): boolean {
    return this.#draining;
  }

  /** Toggles draining mode: refuses new matches while letting live ones finish. */
  setDraining(draining: boolean): void {
    this.#draining = draining;
  }

  /** How many people are connected to a room. */
  get players(): number {
    let players = 0;
    for (const room of this.#rooms.values()) players += room.connected;
    return players;
  }

  /** How many live read-only spectators are watching rooms on this host. */
  get spectators(): number {
    let spectators = 0;
    for (const room of this.#rooms.values()) spectators += room.spectators;
    return spectators;
  }

  /** The room with this code, for tests and tools. */
  room(code: string): Room | undefined {
    return this.#rooms.get(cleanCode(code));
  }

  /** Takes a new connection. Feed what arrives on it to the line that comes back. */
  connect(peer: Peer): Line {
    let room: Room | null = null;
    let member: Member | null = null;
    let spectator: Spectator | null = null;
    let latestRttMs: number | null = null;
    let badMessages = 0;
    let disconnected = false;
    let pendingMatch = false;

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

    const seat = (
      found: Room,
      result: Member | NetErrorReason,
      idToken?: string,
      verifiedUser?: VerifiedUser | null,
    ): void => {
      if (typeof result === 'string') {
        if (result === 'badToken' || result === 'noSuchMatch') countBad(result);
        else refuse(result);
        return;
      }
      room = found;
      member = result;
      spectator = null;
      if (latestRttMs !== null) found.recordRtt(result, latestRttMs);
      if (verifiedUser !== undefined) {
        if (verifiedUser !== null) {
          found.markVerified(result, verifiedUser.uid, !verifiedUser.guest);
          if (!verifiedUser.guest) void this.standings.load(verifiedUser.uid);
        }
      } else {
        this.#verify(found, result, idToken);
      }
    };

    const enterQuickMatch = (
      message: Extract<ClientMessage, { type: 'findMatch' }>,
      verifiedUser: VerifiedUser | null,
      now: number,
    ): void => {
      if (disconnected || room !== null) return;
      if (this.#draining) {
        refuse('serverBusy');
        return;
      }
      const playerRating =
        verifiedUser !== null && !verifiedUser.guest
          ? (this.standings.get(verifiedUser.uid)?.rating ?? DEFAULT_SERVER_RATING)
          : DEFAULT_SERVER_RATING;
      const waiting = this.#findQuickRoom(
        message.mode,
        message.seats,
        message.length,
        message.durationMs,
        message.expeditionStage,
        playerRating,
        now,
      );
      if (waiting !== undefined) {
        seat(waiting, waiting.join(cleanName(message.name), peer, now), undefined, verifiedUser);
        return;
      }
      const created = this.#openRoom(message, true);
      if (created === null) {
        refuse('serverBusy');
        return;
      }
      this.#log('quickMatchOpened', {
        code: created.code,
        mode: message.mode,
        seats: message.seats,
      });
      seat(created, created.join(cleanName(message.name), peer, now), undefined, verifiedUser);
    };

    const first = (message: ClientMessage, now: number): void => {
      if (pendingMatch && message.type !== 'ping') {
        countBad('badMessage');
        return;
      }
      switch (message.type) {
        case 'ping':
          peer.send({ type: 'pong', sentAt: message.sentAt });
          return;
        case 'createMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          if (!seatsAllowed(message.mode, message.seats)) return refuse('badMessage');
          if (this.#draining) return refuse('serverBusy');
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
          if (this.#draining) return refuse('serverBusy');
          if (message.idToken === undefined || this.#verifyToken === null) {
            enterQuickMatch(message, null, now);
            return;
          }
          let checked: ReturnType<TokenVerifier>;
          try {
            checked = this.#verifyToken(message.idToken);
          } catch (error) {
            this.#log('tokenVerifyFailed', {
              error: error instanceof Error ? error.message : 'unknown',
            });
            enterQuickMatch(message, null, now);
            return;
          }
          if (checked instanceof Promise) {
            pendingMatch = true;
            void checked
              .then(
                async (user) => {
                  if (user !== null && !user.guest && this.standings.hasStore) {
                    await this.standings.load(user.uid);
                  }
                  return user;
                },
                (error: unknown) => {
                  this.#log('tokenVerifyFailed', {
                    error: error instanceof Error ? error.message : 'unknown',
                  });
                  return null;
                },
              )
              .then((user) => {
                pendingMatch = false;
                enterQuickMatch(message, user, now);
              });
            return;
          }
          if (
            checked !== null &&
            !checked.guest &&
            this.standings.hasStore &&
            this.standings.get(checked.uid) === undefined
          ) {
            pendingMatch = true;
            void this.standings.load(checked.uid).then(() => {
              pendingMatch = false;
              enterQuickMatch(message, checked, now);
            });
            return;
          }
          enterQuickMatch(message, checked, now);
          return;
        }
        case 'joinMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          const found = this.#rooms.get(cleanCode(message.code));
          if (found === undefined || found.closed) return countBad('noSuchMatch');
          seat(found, found.join(cleanName(message.name), peer, now), message.idToken);
          return;
        }
        case 'spectateMatch': {
          if (!versionsMatch(message)) return refuse('wrongVersion');
          const found = this.#rooms.get(cleanCode(message.code));
          if (found === undefined || found.closed) return countBad('noSuchMatch');
          const result = found.spectate(cleanName(message.name), peer);
          if (typeof result === 'string') {
            refuse(result);
            return;
          }
          room = found;
          member = null;
          spectator = result;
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
        if (spectator !== null && (spectator.gone || spectator.peer !== peer)) {
          room = null;
          spectator = null;
        }
        if (room !== null && spectator !== null) {
          const current = room;
          current.handleSpectator(spectator, message);
          if (current.closed) {
            this.#evictClosed(current);
            room = null;
            spectator = null;
          }
          return;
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
        disconnected = true;
        pendingMatch = false;
        if (room !== null && spectator !== null) {
          room.dropSpectator(spectator, peer);
          if (room.closed) this.#evictClosed(room);
        } else if (room !== null && member !== null) {
          room.drop(member, peer, now);
          if (room.closed) this.#evictClosed(room);
        }
        room = null;
        member = null;
        spectator = null;
      },
      recordRtt: (rttMs) => {
        if (!Number.isFinite(rttMs) || rttMs < 0) return;
        latestRttMs = rttMs;
        if (room !== null && member !== null && !member.gone) {
          room.recordRtt(member, rttMs);
        }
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
      readonly expeditionStage?: number;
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
      ...(spec.expeditionStage === undefined ? {} : { expeditionStage: spec.expeditionStage }),
      ...(quickMatch ? { quickMatch: true } : {}),
      quickStartMs: this.#quickMatchWaitMs,
      onMatchEnded: (world, members, abandonedUids) =>
        this.#recordStandings(created, world, members, abandonedUids),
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

  /**
   * Picks the best waiting quick-match room for a player at `playerRating`.
   * Prefers the smallest Elo difference and widens the acceptable gap as a
   * room waits longer before bot-fill.
   */
  #findQuickRoom(
    mode: OnlineMode,
    seats: number,
    length: MatchLength,
    durationMs: number | undefined,
    expeditionStage: number | undefined,
    playerRating: number,
    now: number,
  ): Room | undefined {
    const widenWindow = Math.max(1, this.#quickMatchWaitMs * 0.8);
    const wantedStage = mode === 'expedition' ? clampExpeditionStage(expeditionStage) : undefined;
    const ratingOf = (uid: string | null): number =>
      uid === null
        ? DEFAULT_SERVER_RATING
        : (this.standings.get(uid)?.rating ?? DEFAULT_SERVER_RATING);

    let bestRoom: Room | undefined;
    let bestGap = Number.POSITIVE_INFINITY;
    let bestOpenedAt = Number.POSITIVE_INFINITY;

    for (const room of this.#rooms.values()) {
      if (!room.quickMatch || !room.hasOpenSeat()) continue;
      if (room.mode !== mode || room.seatCount !== seats || room.length !== length) continue;
      if (room.durationMs !== durationMs) continue;
      if (wantedStage !== undefined && room.expeditionStage !== wantedStage) continue;

      const roomRating = room.averageRating(ratingOf);
      const eloGap = Math.abs(roomRating - playerRating);
      const openedAt = room.openedAt ?? now;
      const waitMs = Math.max(0, now - openedAt);
      const maxGap =
        waitMs >= widenWindow
          ? Number.POSITIVE_INFINITY
          : INITIAL_ELO_GAP + Math.floor((waitMs / widenWindow) * (WIDE_ELO_GAP - INITIAL_ELO_GAP));
      if (eloGap > maxGap) continue;

      if (eloGap < bestGap || (eloGap === bestGap && openedAt < bestOpenedAt)) {
        bestRoom = room;
        bestGap = eloGap;
        bestOpenedAt = openedAt;
      }
    }
    return bestRoom;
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
          if (user !== null) {
            room.markVerified(member, user.uid, !user.guest);
            if (!user.guest) void this.standings.load(user.uid);
          }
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
    if (checked !== null) {
      room.markVerified(member, checked.uid, !checked.guest);
      if (!checked.guest) void this.standings.load(checked.uid);
    }
  }

  #recordStandings(
    room: Room,
    world: WorldView,
    members: readonly Member[],
    abandonedUids: ReadonlySet<string>,
  ): void {
    // Only ranked quick-match PvP games with verified opponents on opposing teams update Elo.
    if (!room.quickMatch || room.mode === 'expedition') return;
    const uidBySeat = new Map<number, string>();
    const nameByUid = new Map<string, string>();
    const verifiedTeams = new Set<number>();
    for (const member of members) {
      if (member.verified && member.uid !== null) {
        uidBySeat.set(member.seat, member.uid);
        nameByUid.set(member.uid, member.name);
        const player = world.players[member.seat];
        if (player !== undefined) verifiedTeams.add(player.team);
      }
    }
    if (uidBySeat.size < 2 || verifiedTeams.size < 2) return;
    const updated = this.standings.recordMatch(world, uidBySeat, abandonedUids, nameByUid);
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
