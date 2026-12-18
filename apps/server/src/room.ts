/**
 * One live match: its lobby, its seats, and the simulation once it has started.
 *
 * A room knows nothing about sockets or clocks. Messages come in through
 * `join`, `rejoin` and `handle`, go out through each player's `Peer`, and the
 * match moves on one tick each time `tick` is called. So a test, or a script
 * with no browser, can play a whole match by calling it directly.
 *
 * The room is the authority. It decides which tick every command runs on,
 * fills in who sent it, runs the same simulation the browsers run, and sends
 * everyone the same list for every tick. Every so often it sends its checksum
 * along. A browser that answers with a different one gets the room's whole
 * state back as a snapshot and carries on from that.
 */
import { timingSafeEqual } from 'node:crypto';
import type { GameData } from '@shattersky/data';
import type {
  ClientMessage,
  Command,
  IslandId,
  LobbyView,
  MatchLength,
  MatchSetup,
  NetErrorReason,
  OnlineMode,
  PlayerCommand,
  PlayerId,
  SeatView,
  ServerMessage,
  Simulation,
  TeamPingKind,
  Vec2,
  WorldView,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { cleanChat } from './parse.ts';
import { clampExpeditionStage, createOnlineSetup, expeditionStageInfo, teamOf } from './setup.ts';

/** The room sends its checksum with every tick that divides by this: once a second. */
export const CHECKSUM_EVERY = 20;
/** How many ticks a connected human may go without reporting a checksum before resyncing. */
export const CHECKSUM_TIMEOUT_TICKS = 300;
/** Consecutive unacknowledged checksum timeout windows before disconnecting the silent client. */
export const MAX_CHECKSUM_TIMEOUTS = 2;
/** How many of its own checksums the room remembers, to compare late answers with. */
const CHECKSUMS_KEPT = 60;
/** The most commands of one seat that run in one tick. The rest wait for the next. */
const MAX_COMMANDS_PER_TICK = 32;
/** A seat with more commands waiting than this is flooding, and is cut off. */
const MAX_WAITING = 512;
/** A seat that falls out of step more often than this is cut off. */
const MAX_DESYNCS = 5;
/** Max team pings/chat lines one player may send within COMMS_WINDOW_MS. */
const MAX_COMMS_PER_WINDOW = 6;
const COMMS_WINDOW_MS = 10_000;
/** How long a seat in the lobby is kept for a player whose connection dropped. */
export const LOBBY_SEAT_GRACE_MS = 60_000;
/** How long a room is kept while nobody is connected to it. */
export const EMPTY_ROOM_MS = 180_000;
/** How long a room is kept after its match has ended. */
export const OVER_ROOM_MS = 300_000;
/** How long a quick-match lobby waits for more people before bots fill open seats. */
export const QUICK_MATCH_WAIT_MS = 15_000;
/** Bounds of server-recommended adaptive command lead ticks. */
export const MIN_ADAPTIVE_LEAD_TICKS = 2;
export const MAX_ADAPTIVE_LEAD_TICKS = 4;
/** Maximum read-only spectators allowed in one room at the same time. */
export const MAX_SPECTATORS_PER_ROOM = 32;
/** Number of recent RTT samples averaged per peer. */
const RTT_SAMPLE_WINDOW = 5;
/** Ignore checksum RTT outliers above this threshold (e.g. backgrounded browser tabs). */
const MAX_MEASURED_RTT_MS = 2000;

/** Maps measured round-trip latency in ms to adaptive command lead ticks clamped to 2..4. */
export function adaptiveLeadTicksForRtt(rttMs: number | null): number {
  if (rttMs === null || !Number.isFinite(rttMs) || rttMs <= 90) return MIN_ADAPTIVE_LEAD_TICKS;
  if (rttMs <= 180) return 3;
  return MAX_ADAPTIVE_LEAD_TICKS;
}

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** One player's connection, as the room sees it. */
export interface Peer {
  send(message: ServerMessage): void;
  /** Optional pre-serialized frame sender used by room broadcasts to avoid repeated JSON.stringify. */
  sendRaw?(text: string): void;
  /** Ends the connection. `reason` is a short sentence for the other end. */
  close(reason: string): void;
  /** Optional latest measured transport RTT in milliseconds (e.g. WebSocket ping/pong). */
  readonly rttMs?: number;
}

/** A team ping forwarded to a bot teammate so AI partners react to player calls. */
export interface TeamPingSignal {
  readonly from: PlayerId;
  readonly kind: TeamPingKind;
  readonly island: IslandId;
  readonly at: Vec2 | null;
  readonly target: PlayerId | null;
}

/** A Warden the server plays. It is asked once every tick what it does next. */
export interface SeatBot {
  act(world: WorldView): Command[];
  onTeamPing?(ping: TeamPingSignal): void;
}

/**
 * Makes the bot that plays a seat: one that is still open when the match
 * starts, or one whose Warden left a match under way.
 *
 * `standsIn` is true for a bot that only keeps the seat for a Warden whose
 * connection dropped and who may come back. It should fight and defend, and
 * change nothing the Warden would have to undo.
 */
export type BotMaker = (seat: number, seed: number, standsIn: boolean) => SeatBot;

/** A line for the server's log. No names and nothing else a player typed goes in it. */
export type Log = (event: string, details: Readonly<Record<string, string | number>>) => void;

export interface RoomOptions {
  readonly code: string;
  readonly mode: OnlineMode;
  readonly seats: number;
  readonly length: MatchLength;
  /** Optional custom match time limit in milliseconds (3–60 min). */
  readonly durationMs?: number;
  /** Optional starting Expedition stage (1..5) when mode is `'expedition'`. */
  readonly expeditionStage?: number;
  /** True when opened by quick-match matchmaking. */
  readonly quickMatch?: boolean;
  /** How long a quick-match lobby waits before auto-starting. */
  readonly quickStartMs?: number;
  /** Called once when the match reaches its natural end. */
  readonly onMatchEnded?: (
    world: WorldView,
    members: readonly Member[],
    abandonedUids: ReadonlySet<string>,
  ) => void;
  /** Seeds the match. A whole number from 0 to 4294967295. */
  readonly seed: number;
  readonly data: GameData;
  /** Makes a token nobody could guess. */
  readonly newToken: () => string;
  /** Null when the server has no bots: then every seat needs a person. */
  readonly createBot: BotMaker | null;
  /** How long a tick lasts on the clock of whoever calls `tick`. */
  readonly tickMs: number;
  readonly log: Log;
}

/** A person in the room. The connection that speaks for them holds on to this. */
export interface Member {
  /** The seat's number. It can change while the room is still a lobby. */
  seat: number;
  readonly name: string;
  readonly token: string;
  /** Verified online account id, when authenticated. */
  uid: string | null;
  /** True when authenticated with a non-guest account. */
  verified: boolean;
  /** Null while the connection is down. */
  peer: Peer | null;
  /** The number of the last command taken from this connection. */
  lastSeq: number;
  /** Commands that wait for a tick. */
  waiting: PlayerCommand[];
  /** Checksums up to this tick are not compared: the member got a snapshot there. */
  syncedAt: number;
  /** Last match tick for which this member reported a checksum (or was resynced). */
  lastChecksumTick: number;
  /** Consecutive unacknowledged checksum timeout windows. */
  checksumTimeouts: number;
  desyncs: number;
  /** When the connection dropped. Null while it is up. */
  droppedAt: number | null;
  /** True once they have left for good. Their token no longer works. */
  gone: boolean;
  /** True if they explicitly left mid-match or stayed disconnected past bot takeover. */
  abandoned: boolean;
  /** Timestamps of recent team pings/chat lines for per-seat rate limiting. */
  commsTimes: number[];
  /** Rolling window of recent measured RTT samples in milliseconds. */
  rttSamples: number[];
  /** Smoothed recent RTT in milliseconds, or null before any sample arrives. */
  rttMs: number | null;
}

/** A read-only spectator watching a lobby or live match. */
export interface Spectator {
  readonly name: string;
  readonly token: string;
  peer: Peer | null;
  gone: boolean;
  desyncs: number;
}

interface Seat {
  member: Member | null;
  /** Plays the seat for good: it was open at the start, or its Warden left. */
  bot: SeatBot | null;
  /** Plays the seat while its Warden's connection is down. Gone when they are back. */
  standIn: SeatBot | null;
  /** The running count of the bots' commands. */
  botSeq: number;
}

interface BossSeat {
  readonly seat: number;
  readonly name: string;
  bot: SeatBot | null;
  botSeq: number;
}

export type RoomState = 'lobby' | 'running' | 'over';

export class Room {
  readonly code: string;
  readonly quickMatch: boolean;
  /** When the next tick is due, on the clock of whoever calls `tick`. */
  nextTickAt = 0;

  readonly #options: RoomOptions;
  readonly #expeditionStage: number | undefined;
  #state: RoomState = 'lobby';
  #seats: Seat[];
  #bossSeat: BossSeat | null = null;
  #participants: readonly Member[] = [];
  #host: Member | null = null;
  #setup: MatchSetup | null = null;
  #sim: Simulation | null = null;
  readonly #spectators = new Set<Spectator>();
  readonly #checksums = new Map<number, number>();
  readonly #checksumSentAt = new Map<number, number>();
  #lastBroadcastLeadTicks = MIN_ADAPTIVE_LEAD_TICKS;
  /** Since when nobody has been connected. Null while somebody is. */
  #quietSince: number | null = null;
  #openedAt: number | null = null;
  #quickStartAt: number | null = null;
  #overAt: number | null = null;
  #closed = false;

  constructor(options: RoomOptions) {
    this.code = options.code;
    this.quickMatch = options.quickMatch === true;
    this.#options = options;
    this.#expeditionStage =
      options.mode === 'expedition' ? clampExpeditionStage(options.expeditionStage) : undefined;
    this.#seats = Array.from({ length: options.seats }, () => ({
      member: null,
      bot: null,
      standIn: null,
      botSeq: 0,
    }));
  }

  get state(): RoomState {
    return this.#state;
  }

  get closed(): boolean {
    return this.#closed;
  }

  get mode(): OnlineMode {
    return this.#options.mode;
  }

  get seatCount(): number {
    return this.#seats.length;
  }

  get length(): MatchLength {
    return this.#options.length;
  }

  get durationMs(): number | undefined {
    return this.#options.durationMs;
  }

  get expeditionStage(): number | undefined {
    return this.#expeditionStage;
  }

  /** Number of live read-only spectators watching this room. */
  get spectators(): number {
    return this.#spectators.size;
  }

  /** Recommended adaptive command lead ticks (2..4) derived from connected peers' RTT. */
  get adaptiveLeadTicks(): number {
    let worstRtt: number | null = null;
    for (const member of this.#members()) {
      if (member.gone || member.peer === null) continue;
      const sample =
        member.rttMs ??
        (typeof member.peer.rttMs === 'number' &&
        Number.isFinite(member.peer.rttMs) &&
        member.peer.rttMs >= 0
          ? member.peer.rttMs
          : null);
      if (sample !== null && (worstRtt === null || sample > worstRtt)) {
        worstRtt = sample;
      }
    }
    return adaptiveLeadTicksForRtt(worstRtt);
  }

  /** Records a measured round-trip latency sample (in ms) for a seated member. */
  recordRtt(member: Member, rttMs: number): void {
    if (member.gone || this.#closed || !Number.isFinite(rttMs) || rttMs < 0) return;
    const clamped = Math.min(5000, Math.round(rttMs));
    member.rttSamples.push(clamped);
    if (member.rttSamples.length > RTT_SAMPLE_WINDOW) member.rttSamples.shift();
    let total = 0;
    for (const sample of member.rttSamples) total += sample;
    member.rttMs = Math.round(total / member.rttSamples.length);
  }

  /** Timestamp when the first Warden joined this room, or null if nobody joined yet. */
  get openedAt(): number | null {
    return this.#openedAt;
  }

  /** Mean Elo rating across seated human members in the lobby, or baseline if empty. */
  averageRating(ratingOf: (uid: string | null) => number): number {
    const members = this.#members().filter((member) => !member.gone);
    if (members.length === 0) return ratingOf(null);
    let total = 0;
    for (const member of members) {
      total += ratingOf(member.verified ? member.uid : null);
    }
    return total / members.length;
  }

  hasOpenSeat(): boolean {
    return (
      !this.#closed &&
      this.#state === 'lobby' &&
      this.#seats.some((seat) => seat.member === null && seat.bot === null)
    );
  }

  /** The tick the match has reached. Zero in the lobby. */
  get tickNumber(): number {
    return this.#sim?.world.tick ?? 0;
  }

  /** The simulation's checksum now. Null in the lobby. */
  checksum(): number | null {
    return this.#sim?.checksum() ?? null;
  }

  /** The match as it stands, to read and never to change. Null in the lobby. */
  get world(): WorldView | null {
    return this.#sim?.world ?? null;
  }

  /** How many people are connected right now. */
  get connected(): number {
    return this.#members().filter((member) => member.peer !== null).length;
  }

  /** The lobby as every player sees it. */
  view(): LobbyView {
    const seats: SeatView[] = this.#seats.map((seat, index) => {
      const team = teamOf(this.#options.mode, index);
      if (seat.bot !== null) {
        // A bot that took the seat of a Warden who left keeps their name.
        const name = seat.member?.name ?? `Rival ${index + 1}`;
        return { seat: index, team, kind: 'bot', name, connected: true };
      }
      if (seat.member === null) {
        return { seat: index, team, kind: 'open', name: null, connected: false };
      }
      return {
        seat: index,
        team,
        kind: 'human',
        name: seat.member.name,
        connected: seat.member.peer !== null,
        ...(seat.member.verified ? { verified: true } : {}),
      };
    });
    if (this.#bossSeat !== null) {
      seats.push({
        seat: this.#bossSeat.seat,
        team: teamOf(this.#options.mode, this.#bossSeat.seat),
        kind: 'bot',
        name: this.#bossSeat.name,
        connected: true,
      });
    }
    return {
      code: this.code,
      mode: this.#options.mode,
      length: this.#options.length,
      ...(this.#options.durationMs === undefined ? {} : { durationMs: this.#options.durationMs }),
      ...(this.quickMatch ? { quickMatch: true } : {}),
      seats,
      host: this.#host?.seat ?? 0,
      started: this.#state !== 'lobby',
      ...(this.#spectators.size > 0 ? { spectators: this.#spectators.size } : {}),
      ...(this.#expeditionStage === undefined ? {} : { expeditionStage: this.#expeditionStage }),
    };
  }

  // -------------------------------------------------------------------------
  // Coming and going
  // -------------------------------------------------------------------------

  /** Seats a new player in the first open seat, or says why not. */
  join(name: string, peer: Peer, now = 0): Member | NetErrorReason {
    if (this.#closed || this.#state === 'over') return 'matchOver';
    if (this.#state !== 'lobby') return 'matchStarted';
    const index = this.#seats.findIndex((seat) => seat.member === null && seat.bot === null);
    const seat = this.#seats[index];
    if (seat === undefined) return 'matchFull';
    const initialRtt =
      typeof peer.rttMs === 'number' && Number.isFinite(peer.rttMs) && peer.rttMs >= 0
        ? Math.min(5000, Math.round(peer.rttMs))
        : null;
    const member: Member = {
      seat: index,
      name,
      token: this.#options.newToken(),
      uid: null,
      verified: false,
      peer,
      lastSeq: 0,
      waiting: [],
      syncedAt: 0,
      lastChecksumTick: 0,
      checksumTimeouts: 0,
      desyncs: 0,
      droppedAt: null,
      gone: false,
      abandoned: false,
      commsTimes: [],
      rttSamples: initialRtt === null ? [] : [initialRtt],
      rttMs: initialRtt,
    };
    seat.member = member;
    this.#host ??= member;
    this.#openedAt ??= now;
    this.#quietSince = null;
    peer.send({ type: 'seated', player: member.seat, token: member.token, lobby: this.view() });
    this.#tellLobby(member);
    if (this.quickMatch) {
      if (!this.hasOpenSeat()) {
        this.#quickStartAt = null;
        this.#start(now);
      } else {
        this.#quickStartAt ??= now + (this.#options.quickStartMs ?? QUICK_MATCH_WAIT_MS);
      }
    }
    return member;
  }

  /** Connects a read-only spectator to either a lobby or an in-progress match. */
  spectate(name: string, peer: Peer): Spectator | NetErrorReason {
    if (this.#closed || this.#state === 'over') return 'matchOver';
    if (this.#spectators.size >= MAX_SPECTATORS_PER_ROOM) return 'matchFull';
    const spectator: Spectator = {
      name,
      token: this.#options.newToken(),
      peer,
      gone: false,
      desyncs: 0,
    };
    this.#spectators.add(spectator);
    const lobby = this.view();
    if (this.#sim === null || this.#setup === null) {
      peer.send({
        type: 'seated',
        player: 0,
        token: spectator.token,
        lobby,
        spectating: true,
      });
    } else {
      peer.send({
        type: 'welcome',
        player: 0,
        setup: this.#setup,
        snapshot: this.#sim.snapshot(),
        spectating: true,
        adaptiveLeadTicks: this.adaptiveLeadTicks,
      });
      peer.send({ type: 'lobby', lobby });
    }
    this.#tellLobby(null, spectator);
    return spectator;
  }

  /** Marks a member's verified account identity once their token has been checked. */
  markVerified(member: Member, uid: string, verified: boolean): void {
    if (member.gone || this.#closed) return;
    if (this.#members().some((other) => other !== member && !other.gone && other.uid === uid)) {
      this.#options.log('duplicateAccount', { code: this.code, seat: member.seat });
      return;
    }
    member.uid = uid;
    if (member.verified === verified) return;
    member.verified = verified;
    if (this.#state === 'lobby' || this.#state === 'running') {
      this.#broadcast({ type: 'lobby', lobby: this.view() });
    }
  }

  /** Starts a quick-match lobby automatically once its wait window has elapsed. */
  advanceLobby(now: number): void {
    if (
      this.#closed ||
      this.#state !== 'lobby' ||
      !this.quickMatch ||
      this.#quickStartAt === null
    ) {
      return;
    }
    const waitMs = this.#options.quickStartMs ?? QUICK_MATCH_WAIT_MS;
    if (this.connected === 0) {
      this.#quickStartAt = now + waitMs;
      return;
    }
    if (now < this.#quickStartAt) return;
    this.#quickStartAt = null;
    const refused = this.#start(now);
    if (refused === 'needsPlayers') {
      this.#quickStartAt = now + waitMs;
    }
  }

  /** Gives a seat back to the player whose token it is, on a new connection. */
  rejoin(token: string, peer: Peer): Member | NetErrorReason {
    if (this.#closed) return 'matchOver';
    const member = this.#members().find((each) => !each.gone && sameToken(each.token, token));
    if (member === undefined) return 'badToken';
    if (member.peer !== null && member.peer !== peer) {
      member.peer.close('This seat was taken up from another connection.');
    }
    member.peer = peer;
    member.droppedAt = null;
    member.lastSeq = 0;
    member.waiting = [];
    member.desyncs = 0;
    member.checksumTimeouts = 0;
    const initialRtt =
      typeof peer.rttMs === 'number' && Number.isFinite(peer.rttMs) && peer.rttMs >= 0
        ? Math.min(5000, Math.round(peer.rttMs))
        : null;
    member.rttSamples = initialRtt === null ? [] : [initialRtt];
    member.rttMs = initialRtt;
    const seat = this.#seats[member.seat];
    if (seat?.standIn != null) {
      seat.standIn = null;
      this.#options.log('standInEnded', { code: this.code, seat: member.seat });
    }
    this.#quietSince = null;
    if (this.#sim === null || this.#setup === null) {
      member.lastChecksumTick = 0;
      peer.send({ type: 'seated', player: member.seat, token: member.token, lobby: this.view() });
    } else {
      member.syncedAt = this.#sim.world.tick;
      member.lastChecksumTick = this.#sim.world.tick;
      peer.send({
        type: 'welcome',
        player: member.seat,
        setup: this.#setup,
        snapshot: this.#sim.snapshot(),
        adaptiveLeadTicks: this.adaptiveLeadTicks,
      });
      peer.send({ type: 'lobby', lobby: this.view() });
    }
    this.#tellLobby(member);
    return member;
  }

  /** The connection of a member went away without a goodbye. They may come back. */
  drop(member: Member, peer: Peer, now: number): void {
    if (member.peer !== peer) return;
    member.peer = null;
    member.droppedAt = now;
    if (this.connected === 0) this.#quietSince = now;
    this.#tellLobby(null);
  }

  /** A spectator disconnected. Removes them and broadcasts the updated spectator count. */
  dropSpectator(spectator: Spectator, peer: Peer): void {
    if (spectator.peer !== peer) return;
    spectator.peer = null;
    spectator.gone = true;
    if (this.#spectators.delete(spectator) && !this.#closed) {
      this.#tellLobby(null);
    }
  }

  /** Takes one message from a read-only spectator. Mutating actions are strictly rejected. */
  handleSpectator(spectator: Spectator, message: ClientMessage): void {
    if (spectator.gone || this.#closed) return;
    switch (message.type) {
      case 'ping':
        spectator.peer?.send({ type: 'pong', sentAt: message.sentAt });
        return;
      case 'leave': {
        const peer = spectator.peer;
        spectator.gone = true;
        spectator.peer = null;
        if (this.#spectators.delete(spectator)) {
          this.#tellLobby(null);
        }
        peer?.close('You stopped watching the match.');
        return;
      }
      case 'checksum': {
        const sim = this.#sim;
        if (sim === null || this.#state !== 'running') return;
        const mine = this.#checksums.get(message.tick);
        if (mine === undefined || mine === message.checksum) return;
        spectator.desyncs += 1;
        if (spectator.desyncs > MAX_DESYNCS) {
          const peer = spectator.peer;
          spectator.gone = true;
          spectator.peer = null;
          if (this.#spectators.delete(spectator)) this.#tellLobby(null);
          peer?.close('This browser keeps falling out of step with the match.');
          return;
        }
        spectator.peer?.send({ type: 'desync', tick: sim.world.tick, snapshot: sim.snapshot() });
        return;
      }
      case 'command':
      case 'teamPing':
      case 'teamChat':
      case 'takeSeat':
      case 'startMatch':
      case 'createMatch':
      case 'findMatch':
      case 'joinMatch':
      case 'spectateMatch':
      case 'hello':
        spectator.peer?.send({ type: 'error', reason: 'badMessage' });
        return;
    }
  }

  /** Takes one message from a member who is seated here. */
  handle(member: Member, message: ClientMessage, now: number): void {
    if (member.gone || this.#closed) return;
    switch (message.type) {
      case 'createMatch':
      case 'findMatch':
      case 'joinMatch':
      case 'spectateMatch':
      case 'hello':
        // A connection has one seat. To take another, open another connection.
        this.#refuse(member, 'badMessage');
        return;
      case 'takeSeat':
        this.#takeSeat(member, message.seat);
        return;
      case 'startMatch': {
        if (this.#state === 'over') return this.#refuse(member, 'matchOver');
        if (this.#state !== 'lobby') return this.#refuse(member, 'matchStarted');
        if (this.#host !== member) return this.#refuse(member, 'notHost');
        const refused = this.#start(now);
        if (refused !== null) this.#refuse(member, refused);
        return;
      }
      case 'leave':
        this.#leave(member);
        return;
      case 'command':
        this.#takeCommand(member, message.seq, message.command, now);
        return;
      case 'checksum':
        this.#compare(member, message.tick, message.checksum, now);
        return;
      case 'ping':
        member.peer?.send({ type: 'pong', sentAt: message.sentAt });
        return;
      case 'teamPing':
        this.#relayTeamPing(member, message, now);
        return;
      case 'teamChat':
        this.#relayTeamChat(member, message.text, now);
        return;
    }
  }

  #allowComms(member: Member, now: number): boolean {
    const cutoff = now - COMMS_WINDOW_MS;
    member.commsTimes = member.commsTimes.filter((t) => t > cutoff);
    if (member.commsTimes.length >= MAX_COMMS_PER_WINDOW) return false;
    member.commsTimes.push(now);
    return true;
  }

  #teamOfSeat(seat: number): number {
    return this.#sim?.world.players[seat]?.team ?? teamOf(this.#options.mode, seat);
  }

  #relayTeamPing(
    member: Member,
    message: Extract<ClientMessage, { type: 'teamPing' }>,
    now: number,
  ): void {
    if (this.#state !== 'running') return;
    if (!this.#allowComms(member, now)) return;
    const senderTeam = this.#teamOfSeat(member.seat);
    const out: Extract<ServerMessage, { type: 'teamPing' }> = {
      type: 'teamPing',
      from: member.seat,
      kind: message.kind,
      island: message.island,
      at: message.at,
      target: message.target,
    };
    this.#seats.forEach((seat, idx) => {
      if (this.#teamOfSeat(idx) !== senderTeam) return;
      if (seat.member !== null && !seat.member.gone) seat.member.peer?.send(out);
      if (idx !== member.seat) {
        seat.bot?.onTeamPing?.(out);
        seat.standIn?.onTeamPing?.(out);
      }
    });
  }

  #relayTeamChat(member: Member, raw: string, now: number): void {
    if (this.#state === 'over') return;
    const text = cleanChat(raw);
    if (text === null) return;
    if (!this.#allowComms(member, now)) return;
    const senderTeam = this.#teamOfSeat(member.seat);
    const out: Extract<ServerMessage, { type: 'teamChat' }> = {
      type: 'teamChat',
      from: member.seat,
      text,
    };
    this.#seats.forEach((seat, idx) => {
      if (this.#teamOfSeat(idx) !== senderTeam) return;
      if (seat.member !== null && !seat.member.gone) seat.member.peer?.send(out);
    });
  }

  #takeSeat(member: Member, wanted: number): void {
    if (this.#state === 'over') return this.#refuse(member, 'matchOver');
    if (this.#state !== 'lobby') return this.#refuse(member, 'matchStarted');
    const from = this.#seats[member.seat];
    const to = this.#seats[wanted];
    const free = to?.member === null && to.bot === null;
    if (from === undefined || to === undefined || !free) {
      return this.#refuse(member, 'seatTaken');
    }
    from.member = null;
    to.member = member;
    member.seat = wanted;
    // The mover is told their new seat the same way they were told the first.
    member.peer?.send({
      type: 'seated',
      player: member.seat,
      token: member.token,
      lobby: this.view(),
    });
    this.#tellLobby(member);
  }

  #leave(member: Member): void {
    const peer = member.peer;
    member.gone = true;
    member.peer = null;
    member.waiting = [];
    const seat = this.#seats[member.seat];
    if (this.#state === 'lobby') {
      if (seat !== undefined) seat.member = null;
      if (this.#host === member) {
        const remaining = this.#members();
        this.#host = remaining.find((each) => each.peer !== null) ?? remaining[0] ?? null;
      }
    } else if (this.#state === 'running' && seat !== undefined) {
      // The Warden left a live match for good: mark abandoned and hand the seat to a bot.
      member.abandoned = true;
      seat.standIn = null;
      const bot = this.#makeBot(member.seat, false);
      if (bot !== null) {
        seat.bot = bot;
        this.#options.log('botTookSeat', { code: this.code, seat: member.seat });
      }
    }
    this.#tellLobby(null);
    peer?.close('You left the match.');
    if (this.#members().every((each) => each.gone)) {
      this.close('Everyone left the match.');
    }
  }

  // -------------------------------------------------------------------------
  // The match
  // -------------------------------------------------------------------------

  /** Starts the match, or says why it cannot start with the seats as they are. */
  #start(now: number): NetErrorReason | null {
    const { mode, length, durationMs, seed, data, createBot } = this.#options;
    const open = this.#seats.filter((seat) => seat.member === null);
    if (open.length > 0 && createBot === null) {
      // With no bots to fill in, a free-for-all is played by those who came.
      if (mode !== 'freeForAll' || this.#seats.length - open.length < 2) return 'needsPlayers';
      this.#seats = this.#seats.filter((seat) => seat.member !== null);
    }

    const setup = createOnlineSetup({
      mode,
      seats: this.#seats.length,
      length,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(this.#expeditionStage === undefined ? {} : { expeditionStage: this.#expeditionStage }),
      seed,
    });
    let sim: Simulation;
    try {
      sim = createSim(setup, data);
    } catch (error) {
      this.#options.log('simulationFailed', {
        code: this.code,
        tick: 0,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return 'matchOver';
    }

    this.#seats.forEach((seat, index) => {
      if (seat.member !== null) seat.member.seat = index;
      else if (createBot !== null) seat.bot = this.#makeBot(index, false);
    });
    if (mode === 'expedition') {
      const stageInfo = expeditionStageInfo(this.#expeditionStage);
      this.#bossSeat = {
        seat: 2,
        name: stageInfo.boss.name,
        bot: createBot !== null ? this.#makeBot(2, false) : null,
        botSeq: 0,
      };
    } else {
      this.#bossSeat = null;
    }

    this.#participants = this.#members();
    this.#setup = setup;
    this.#sim = sim;
    this.#state = 'running';
    this.nextTickAt = now + this.#options.tickMs;
    this.#options.log('matchStarted', { code: this.code, mode, seats: this.#seats.length });

    const lead = this.adaptiveLeadTicks;
    this.#lastBroadcastLeadTicks = lead;
    const lobby = this.view();
    for (const member of this.#members()) {
      member.lastSeq = 0;
      member.syncedAt = 0;
      member.lastChecksumTick = 0;
      member.checksumTimeouts = 0;
      member.desyncs = 0;
      member.abandoned = false;
      member.peer?.send({ type: 'lobby', lobby });
      member.peer?.send({
        type: 'welcome',
        player: member.seat,
        setup: this.#setup,
        snapshot: null,
        adaptiveLeadTicks: lead,
      });
    }
    for (const spectator of this.#spectators) {
      if (spectator.gone || spectator.peer === null) continue;
      spectator.peer.send({ type: 'lobby', lobby });
      spectator.peer.send({
        type: 'welcome',
        player: 0,
        setup: this.#setup,
        snapshot: null,
        spectating: true,
        adaptiveLeadTicks: lead,
      });
    }
    return null;
  }

  #makeBot(seat: number, standsIn: boolean): SeatBot | null {
    const { createBot, seed } = this.#options;
    if (createBot === null) return null;
    try {
      return createBot(seat, seed, standsIn);
    } catch (error) {
      this.#options.log('botFailed', {
        code: this.code,
        seat,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return { act: () => [] };
    }
  }

  #takeCommand(member: Member, seq: number, command: Command, now: number): void {
    if (this.#state !== 'running') return;
    // A number that does not rise is a repeat, or a command sent twice.
    if (seq <= member.lastSeq) return;
    member.lastSeq = seq;
    if (member.waiting.length >= MAX_WAITING) {
      this.#cutOff(member, 'Too many commands at once.', now);
      return;
    }
    member.waiting.push({ player: member.seat, seq, command });
  }

  #compare(member: Member, tick: number, checksum: number, now: number): void {
    const sim = this.#sim;
    if (sim === null || this.#state !== 'running') return;
    const sentAt = this.#checksumSentAt.get(tick);
    if (sentAt !== undefined && now >= sentAt) {
      const measured = now - sentAt;
      if (measured <= MAX_MEASURED_RTT_MS) this.recordRtt(member, measured);
    }
    if (tick <= sim.world.tick && tick > member.lastChecksumTick) {
      member.lastChecksumTick = tick;
    }
    if (tick <= member.syncedAt) return;
    const mine = this.#checksums.get(tick);
    if (mine === undefined) return;
    if (mine === checksum) {
      member.checksumTimeouts = 0;
      return;
    }
    member.desyncs += 1;
    this.#options.log('desync', { code: this.code, seat: member.seat, tick });
    if (member.desyncs > MAX_DESYNCS) {
      this.#cutOff(member, 'This browser keeps falling out of step with the match.', now);
      return;
    }
    member.syncedAt = sim.world.tick;
    member.lastChecksumTick = sim.world.tick;
    member.checksumTimeouts = 0;
    member.peer?.send({ type: 'desync', tick: sim.world.tick, snapshot: sim.snapshot() });
  }

  /**
   * Runs one tick: the bots' commands and the players' waiting ones go into
   * the simulation, and everyone is sent the same list.
   */
  tick(now: number): void {
    const sim = this.#sim;
    if (sim === null || this.#state !== 'running' || this.#closed) return;

    const commands: PlayerCommand[] = [];
    this.#seats.forEach((seat, index) => {
      this.#standInIfAway(seat, index, now);
      if (seat.bot !== null || seat.standIn !== null) {
        for (const command of this.#askBot(seat, index, sim.world)) {
          seat.botSeq += 1;
          commands.push({ player: index, seq: seat.botSeq, command });
        }
      } else {
        const waiting = seat.member?.waiting ?? [];
        if (waiting.length > 0) commands.push(...waiting.splice(0, MAX_COMMANDS_PER_TICK));
      }
    });
    if (this.#bossSeat !== null && this.#bossSeat.bot !== null) {
      for (const command of this.#askBossBot(this.#bossSeat, sim.world)) {
        this.#bossSeat.botSeq += 1;
        commands.push({ player: this.#bossSeat.seat, seq: this.#bossSeat.botSeq, command });
      }
    }

    try {
      sim.step(commands);
    } catch (error) {
      // The simulation refuses a bad command by itself. If it ever throws,
      // the match cannot be trusted any more, so it ends here.
      this.#options.log('simulationFailed', {
        code: this.code,
        tick: sim.world.tick,
        error: error instanceof Error ? error.message : 'unknown',
      });
      this.#end(now);
      this.#broadcast({ type: 'error', reason: 'matchOver' });
      return;
    }

    const tick = sim.world.tick;
    let checksum: number | null = null;
    if (tick % CHECKSUM_EVERY === 0) {
      checksum = sim.checksum();
      this.#checksums.set(tick, checksum);
      this.#checksumSentAt.set(tick, now);
      const expired = tick - CHECKSUM_EVERY * CHECKSUMS_KEPT;
      this.#checksums.delete(expired);
      this.#checksumSentAt.delete(expired);
    }
    const lead = this.adaptiveLeadTicks;
    const leadChanged = lead !== this.#lastBroadcastLeadTicks;
    if (leadChanged) this.#lastBroadcastLeadTicks = lead;
    this.#broadcast({
      type: 'tick',
      tick,
      commands,
      checksum,
      ...(leadChanged ? { adaptiveLeadTicks: lead } : {}),
    });

    if (sim.world.match.phase === 'ended') {
      this.#end(now);
      return;
    }

    if (tick % CHECKSUM_EVERY === 0) {
      this.#checkChecksumHeartbeats(sim, tick, now);
    }
  }

  /**
   * Verifies that every connected human member continues reporting checksums.
   * Sends a resync snapshot after a prolonged silent window and disconnects if
   * subsequent windows also go unacknowledged.
   */
  #checkChecksumHeartbeats(sim: Simulation, tick: number, now: number): void {
    for (const member of this.#members()) {
      if (member.gone || member.peer === null) continue;
      const silentTicks = tick - member.lastChecksumTick;
      if (silentTicks <= CHECKSUM_TIMEOUT_TICKS) continue;
      member.checksumTimeouts += 1;
      this.#options.log('checksumTimeout', {
        code: this.code,
        seat: member.seat,
        tick,
        silentTicks,
        count: member.checksumTimeouts,
      });
      if (member.checksumTimeouts >= MAX_CHECKSUM_TIMEOUTS) {
        this.#cutOff(member, 'This browser stopped confirming match state.', now);
      } else {
        member.syncedAt = tick;
        member.lastChecksumTick = tick;
        member.peer.send({ type: 'desync', tick, snapshot: sim.snapshot() });
      }
    }
  }

  /**
   * Puts a stand-in on the seat of a Warden whose connection has been down
   * for as long as the game's rules allow. It plays until they come back.
   */
  #standInIfAway(seat: Seat, index: number, now: number): void {
    const { createBot, data } = this.#options;
    const member = seat.member;
    if (createBot === null || member === null || seat.bot !== null || seat.standIn !== null) return;
    if (member.gone || member.peer !== null || member.droppedAt === null) return;
    if (now - member.droppedAt < data.rules.disconnect.botTakeoverMs) return;
    seat.standIn = this.#makeBot(index, true);
    this.#options.log('standInBegan', { code: this.code, seat: index });
  }

  #askBot(seat: Seat, index: number, world: WorldView): Command[] {
    try {
      return (seat.bot ?? seat.standIn)?.act(world) ?? [];
    } catch (error) {
      // A bot that breaks stops playing. The match goes on without it.
      if (seat.bot !== null) seat.bot = { act: () => [] };
      else seat.standIn = { act: () => [] };
      this.#options.log('botFailed', {
        code: this.code,
        seat: index,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return [];
    }
  }

  #askBossBot(bossSeat: BossSeat, world: WorldView): Command[] {
    try {
      return bossSeat.bot?.act(world) ?? [];
    } catch (error) {
      bossSeat.bot = { act: () => [] };
      this.#options.log('botFailed', {
        code: this.code,
        seat: bossSeat.seat,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return [];
    }
  }

  #end(now: number): void {
    this.#state = 'over';
    this.#overAt = now;
    this.#options.log('matchEnded', { code: this.code, tick: this.tickNumber });
    if (this.#sim?.world.match.phase === 'ended') {
      const participants = this.#participants.length > 0 ? this.#participants : this.#members();
      const abandonedUids = new Set<string>();
      const takeoverMs = this.#options.data.rules.disconnect.botTakeoverMs;
      for (const member of participants) {
        const seat = this.#seats[member.seat];
        const timedOutAway =
          member.peer === null &&
          member.droppedAt !== null &&
          (now - member.droppedAt >= takeoverMs || seat?.standIn != null);
        if (timedOutAway) member.abandoned = true;
        if (member.abandoned && member.uid !== null) {
          abandonedUids.add(member.uid);
        }
      }
      try {
        this.#options.onMatchEnded?.(this.#sim.world, participants, abandonedUids);
      } catch (error) {
        this.#options.log('standingsFailed', {
          code: this.code,
          error: error instanceof Error ? error.message : 'unknown',
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Housekeeping
  // -------------------------------------------------------------------------

  /**
   * Tidies up. Frees the seats of players who dropped out of the lobby and
   * never came back. Returns true when the room has no more use and should be
   * forgotten: everyone left, nobody has been connected for a while, or the
   * match ended some time ago.
   */
  sweep(now: number): boolean {
    if (this.#closed) {
      this.close('The match is over.');
      return true;
    }
    if (this.#state === 'lobby') {
      for (const member of this.#members()) {
        if (member.droppedAt !== null && now - member.droppedAt >= LOBBY_SEAT_GRACE_MS) {
          this.#leave(member);
        }
      }
      if (this.#closed) return true;
    }
    if (this.connected > 0) this.#quietSince = null;
    else this.#quietSince ??= now;
    const quiet = this.#quietSince !== null && now - this.#quietSince >= EMPTY_ROOM_MS;
    const stale = this.#overAt !== null && now - this.#overAt >= OVER_ROOM_MS;
    if (!quiet && !stale) return false;
    this.close('The match is over.');
    return true;
  }

  /** Ends every connection and the room with them. */
  close(reason: string): void {
    this.#closed = true;
    for (const seat of this.#seats) {
      seat.bot = null;
      seat.standIn = null;
      if (seat.member !== null) {
        const peer = seat.member.peer;
        seat.member.peer = null;
        seat.member.gone = true;
        seat.member.waiting = [];
        peer?.close(reason);
      }
    }
    this.#bossSeat = null;
    const spectators = [...this.#spectators];
    this.#spectators.clear();
    for (const spectator of spectators) {
      const peer = spectator.peer;
      spectator.peer = null;
      spectator.gone = true;
      peer?.close(reason);
    }
    this.#sim = null;
    this.#setup = null;
    this.#checksums.clear();
    this.#checksumSentAt.clear();
  }

  #members(): Member[] {
    const members: Member[] = [];
    for (const seat of this.#seats) if (seat.member !== null) members.push(seat.member);
    return members;
  }

  #broadcast(message: ServerMessage): void {
    let raw: string | null = null;
    for (const member of this.#members()) {
      const peer = member.peer;
      if (peer === null) continue;
      if (peer.sendRaw !== undefined) {
        raw ??= JSON.stringify(message);
        peer.sendRaw(raw);
      } else {
        peer.send(message);
      }
    }
    for (const spectator of this.#spectators) {
      if (spectator.gone) continue;
      const peer = spectator.peer;
      if (peer === null) continue;
      if (peer.sendRaw !== undefined) {
        raw ??= JSON.stringify(message);
        peer.sendRaw(raw);
      } else {
        peer.send(message);
      }
    }
  }

  /** Sends the lobby to everyone but `except`, who has just been sent it. */
  #tellLobby(except: Member | null, exceptSpectator: Spectator | null = null): void {
    const message: ServerMessage = { type: 'lobby', lobby: this.view() };
    let raw: string | null = null;
    for (const member of this.#members()) {
      if (member === except) continue;
      const peer = member.peer;
      if (peer === null) continue;
      if (peer.sendRaw !== undefined) {
        raw ??= JSON.stringify(message);
        peer.sendRaw(raw);
      } else {
        peer.send(message);
      }
    }
    for (const spectator of this.#spectators) {
      if (spectator === exceptSpectator || spectator.gone) continue;
      const peer = spectator.peer;
      if (peer === null) continue;
      if (peer.sendRaw !== undefined) {
        raw ??= JSON.stringify(message);
        peer.sendRaw(raw);
      } else {
        peer.send(message);
      }
    }
  }

  #refuse(member: Member, reason: NetErrorReason): void {
    member.peer?.send({ type: 'error', reason });
  }

  /** Ends the connection of a member who misbehaves. They keep their seat. */
  #cutOff(member: Member, reason: string, now: number): void {
    const peer = member.peer;
    member.peer = null;
    member.droppedAt = now;
    member.waiting = [];
    if (this.connected === 0) this.#quietSince = now;
    peer?.close(reason);
    this.#tellLobby(null);
  }
}
