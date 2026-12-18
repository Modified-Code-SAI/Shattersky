/**
 * A match played through the match server.
 *
 * It is the same simulation as a match on this machine, with one difference:
 * the server is its clock. The player's commands go to the server, the server
 * decides which tick each one runs on and sends every client the same list
 * for every tick, and this session runs exactly those ticks, in order, with
 * exactly those commands. It never runs ahead of the server, so every client
 * stays the same to the last number.
 *
 * It speaks the messages in `packages/protocol/src/net.ts` through a
 * `MatchLink`, which is a WebSocket in the game and a plain object in tests.
 */
import type { GameData } from '@shattersky/data';
import {
  TICK_MS,
  type ClientMessage,
  type Command,
  type LobbyView,
  type PlayerCommand,
  type PlayerId,
  type RejectReason,
  type ServerMessage,
  type Simulation,
  type TeamPingKind,
  type Vec2,
} from '@shattersky/protocol';
import { createSim, restoreSim, type TimedCommand } from '@shattersky/sim';
import { reasonInWords } from './reasons.ts';
import type { MatchSession, SessionListener } from './session.ts';

/**
 * The line to the match server. Whoever makes a link owns it: the owner sets
 * `onMessage` and `onClose`, and the link calls them. The lobby owns it
 * first, and hands it to the session of the match when the server's
 * `welcome` comes.
 */
export interface MatchLink {
  send(message: ClientMessage): void;
  /** Called with every message from the server, in the order they came. */
  onMessage: (message: ServerMessage) => void;
  /** Called once when the line is lost or closed, with a reason in plain words. */
  onClose: (reason: string) => void;
  close(): void;
}

/** The server's answer to `hello`. */
export type Welcome = Extract<ServerMessage, { type: 'welcome' }>;

/** How the line to the server is doing. */
export type LinkStatus =
  /** Ticks are coming in. */
  | { readonly state: 'live' }
  /** The simulation here had drifted from the server's and was set right. */
  | { readonly state: 'resynced'; readonly tick: number }
  /** The server refused something. The match goes on. */
  | { readonly state: 'error'; readonly reason: string }
  /** The line is gone. No more ticks will come on it. */
  | { readonly state: 'closed'; readonly reason: string };

/** Bounds of server-recommended adaptive command lead ticks. */
export const MIN_ADAPTIVE_LEAD_TICKS = 2;
export const MAX_ADAPTIVE_LEAD_TICKS = 4;

/** Clamps a server-reported adaptive lead tick count to 2..4 (defaulting to 2). */
export function clampAdaptiveLeadTicks(ticks: number | undefined): number {
  if (ticks === undefined || !Number.isFinite(ticks)) return MIN_ADAPTIVE_LEAD_TICKS;
  return Math.min(MAX_ADAPTIVE_LEAD_TICKS, Math.max(MIN_ADAPTIVE_LEAD_TICKS, Math.round(ticks)));
}

/** High-level category of an optimistic local command ghost for instant client feedback. */
export type OptimisticGhostKind =
  'landSquad' | 'landParagon' | 'ward' | 'wardenPower' | 'invocation' | 'rallyFlare' | 'command';

/** Optimistic local preview emitted immediately when a command is sent before server tick confirmation. */
export interface OptimisticGhost {
  readonly seq: number;
  readonly player: PlayerId;
  readonly kind: OptimisticGhostKind;
  readonly command: Command;
  /** Expected confirmation lead in ticks at the moment the command was sent. */
  readonly leadTicks: number;
}

/** Optional callback hooks for rendering instant landing/ward ghosts while awaiting server ticks. */
export interface OptimisticGhostHooks {
  readonly onGhost?: (ghost: OptimisticGhost) => void;
  readonly onConfirm?: (seq: number, tick: number) => void;
  readonly onExpire?: (seq: number) => void;
}

function ghostKindFor(command: Command): OptimisticGhostKind {
  switch (command.type) {
    case 'landSquad':
      return 'landSquad';
    case 'landParagon':
      return 'landParagon';
    case 'useWardenPower':
      return command.power === 'ward' ? 'ward' : 'wardenPower';
    case 'castInvocation':
      return 'invocation';
    case 'rallyFlare':
      return 'rallyFlare';
    default:
      return 'command';
  }
}

export interface LiveListener extends SessionListener {
  /** Called when the line to the server changes, or the server complains. */
  onLink(status: LinkStatus): void;
  /** Called when the server says who is in the match now, and whose line is down. */
  onLobby?(lobby: LobbyView): void;
  /** Called when a teammate (or self) drops a 3D tactical ping. */
  onTeamPing?(sender: PlayerId, kind: TeamPingKind, island: PlayerId, at: Vec2 | null): void;
  /** Called when a teammate (or self) sends a team chat message. */
  onTeamChat?(sender: PlayerId, text: string): void;
  /** Called when the server changes the recommended adaptive tick lead (2..4). */
  onAdaptiveLeadChange?(leadTicks: number): void;
  /** Called immediately on local command dispatch for instant landing/ward ghost visuals. */
  onOptimisticGhost?(ghost: OptimisticGhost): void;
  /** Called when a pending optimistic ghost is confirmed on a server tick. */
  onGhostConfirmed?(seq: number, tick: number): void;
  /** Called when a pending optimistic ghost expires or is cleared on resync/close. */
  onGhostExpired?(seq: number): void;
}

export interface LiveSessionOptions {
  readonly link: MatchLink;
  readonly welcome: Welcome;
  /**
   * What the server sent after its welcome and before this session was made.
   * They are taken first, in order.
   */
  readonly early?: readonly ServerMessage[];
  /** Game data other than the game's own, for tests. */
  readonly data?: GameData;
  /** Optional optimistic ghost callbacks attached from construction. */
  readonly ghostHooks?: OptimisticGhostHooks;
}

/** One tick as the server confirmed it. */
type TickMessage = Extract<ServerMessage, { type: 'tick' }>;

/** The most ticks one call runs while catching up, so that one frame never hangs. */
const MAX_TICKS_A_CALL = 100;

export class LiveSession implements MatchSession {
  readonly localPlayer: PlayerId;
  /** True when watching a match as a read-only spectator. */
  readonly spectating: boolean;
  /** A live match has no script to play by itself. */
  autoplay = false;
  /** True for a session that has been in the match since its first tick, so its record is whole. */
  readonly fromStart: boolean;

  readonly #link: MatchLink;
  readonly #listener: LiveListener;
  readonly #data: GameData | undefined;
  readonly #record: TimedCommand[] = [];
  readonly #pendingGhosts = new Map<
    number,
    { readonly ghost: OptimisticGhost; readonly sentAtTick: number }
  >();
  #ghostHooks: OptimisticGhostHooks | null;
  /** The ticks the server has confirmed and this session has not run yet, in order. */
  #waiting: TickMessage[] = [];
  /** Ticks that arrived after a gap, kept so a snapshot recovery can use any that follow it. */
  #afterGap: TickMessage[] = [];
  #gap = false;
  #sim: Simulation;
  #seq = 0;
  #owed = 0;
  #closed = false;
  #pingMs: number | null = null;
  #pendingPingAt: number | null = null;
  #adaptiveLeadTicks: number;

  constructor(options: LiveSessionOptions, listener: LiveListener) {
    const { welcome } = options;
    this.#data = options.data;
    this.#sim =
      welcome.snapshot === null
        ? createSim(welcome.setup, this.#data)
        : restoreSim(welcome.snapshot, this.#data);
    this.localPlayer = welcome.player;
    this.spectating = welcome.spectating === true;
    this.fromStart = welcome.snapshot === null;
    this.#adaptiveLeadTicks = clampAdaptiveLeadTicks(welcome.adaptiveLeadTicks);
    this.#ghostHooks = options.ghostHooks ?? null;
    this.#link = options.link;
    this.#listener = listener;
    this.#link.onMessage = (message) => this.#take(message);
    this.#link.onClose = (reason) => {
      if (this.#closed) return;
      this.#closed = true;
      this.#clearGhosts();
      this.#listener.onLink({ state: 'closed', reason });
    };
    for (const message of options.early ?? []) this.#take(message);
  }

  /** The simulation. After the server sets a drifted session right it is a new one. */
  get sim(): Simulation {
    return this.#sim;
  }

  /** A live match cannot be held: the other Wardens play on. */
  get paused(): boolean {
    return false;
  }

  set paused(_value: boolean) {
    // Nothing to do. The pause menu opens over a match that carries on.
  }

  /** True once the line to the server is gone. */
  get closed(): boolean {
    return this.#closed;
  }

  /** How many confirmed ticks are waiting to be run. */
  get behind(): number {
    return this.#waiting.length;
  }

  /** Server-recommended adaptive command lead ticks (2..4), also driving jitter buffer depth. */
  get adaptiveLeadTicks(): number {
    return this.#adaptiveLeadTicks;
  }

  /** Unconfirmed local commands currently displayed as optimistic client ghosts. */
  get pendingGhosts(): readonly OptimisticGhost[] {
    return Array.from(this.#pendingGhosts.values(), (entry) => entry.ghost);
  }

  /** Registers or clears dynamic callback hooks for instant optimistic landing/ward ghosts. */
  setGhostHooks(hooks: OptimisticGhostHooks | null): void {
    this.#ghostHooks = hooks;
  }

  /** Latest measured WebSocket round-trip latency in milliseconds, or null before first pong. */
  get pingMs(): number | null {
    return this.#pingMs;
  }

  /** Sends a lightweight latency probe to the match server. */
  ping(now = Date.now()): void {
    if (this.#closed) return;
    this.#pendingPingAt = now;
    this.#link.send({ type: 'ping', sentAt: now });
  }

  /** Sends an ephemeral 3D tactical map ping to teammates. */
  sendTeamPing(
    kind: TeamPingKind,
    island: PlayerId,
    at: Vec2 | null,
    target: PlayerId | null = null,
  ): void {
    if (this.#closed || this.spectating) return;
    this.#link.send({ type: 'teamPing', kind, island, at, target });
  }

  /** Sends an ephemeral team-only chat message to teammates. */
  sendTeamChat(text: string): void {
    if (this.#closed || this.spectating) return;
    this.#link.send({ type: 'teamChat', text });
  }

  /**
   * Every command the server confirmed, with its tick. It is the whole match
   * only for a session that was there from the first tick.
   */
  get record(): readonly TimedCommand[] {
    return this.#record;
  }

  /** Sends a command from the local player to the server. Returns its number. */
  send(command: Command): number {
    if (this.spectating) return this.#seq;
    this.#seq += 1;
    if (!this.#closed) {
      this.#link.send({ type: 'command', seq: this.#seq, command });
      const ghost: OptimisticGhost = {
        seq: this.#seq,
        player: this.localPlayer,
        kind: ghostKindFor(command),
        command,
        leadTicks: this.#adaptiveLeadTicks,
      };
      this.#pendingGhosts.set(this.#seq, { ghost, sentAtTick: this.#sim.world.tick });
      this.#listener.onOptimisticGhost?.(ghost);
      this.#ghostHooks?.onGhost?.(ghost);
    }
    return this.#seq;
  }

  /**
   * Says whether a command from the local player would be accepted as things
   * stand here. The server has the last word a moment later.
   */
  check(command: Command): RejectReason | null {
    return this.#sim.check({ player: this.localPlayer, seq: this.#seq + 1, command });
  }

  /**
   * Runs the confirmed ticks the elapsed time calls for, and no tick the
   * server has not sent. Returns how far the present moment is between the
   * last tick and the next, from 0 to 1, for blending movement.
   */
  advance(milliseconds: number): number {
    this.#owed += milliseconds;
    let ran = 0;
    while (this.#waiting.length > 0 && ran < MAX_TICKS_A_CALL) {
      // A session that has fallen behind runs what it missed without waiting.
      if (this.#owed < TICK_MS && this.#waiting.length <= this.#adaptiveLeadTicks) break;
      this.#owed = Math.max(0, this.#owed - TICK_MS);
      this.#step();
      ran += 1;
    }
    // With nothing left to run, time stands at the last tick until the next comes.
    if (this.#waiting.length === 0) this.#owed = Math.min(this.#owed, TICK_MS);
    return Math.min(1, this.#owed / TICK_MS);
  }

  /** What a held clock does in place of `advance`: runs every tick that has come, at once. */
  settle(): number {
    this.#owed = 0;
    this.skip(this.#waiting.length);
    return 0;
  }

  /** Runs so many of the waiting ticks at once. It cannot run ticks the server has not sent. */
  skip(ticks: number): void {
    for (let i = 0; i < ticks && this.#waiting.length > 0; i++) this.#step();
  }

  /**
   * Leaves the match for good: gives up the seat, closes the line and tells
   * the listener nothing, since the player asked for it.
   */
  leave(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#clearGhosts();
    this.#link.send({ type: 'leave' });
    this.#link.close();
  }

  /**
   * Detaches from the underlying link without sending `leave`, used when a
   * fresh reconnected session replaces this one.
   */
  detach(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#clearGhosts();
    this.#link.onMessage = () => undefined;
    this.#link.onClose = () => undefined;
    this.#link.close();
  }

  #take(message: ServerMessage): void {
    switch (message.type) {
      case 'tick': {
        if (message.adaptiveLeadTicks !== undefined) {
          const nextLead = clampAdaptiveLeadTicks(message.adaptiveLeadTicks);
          if (nextLead !== this.#adaptiveLeadTicks) {
            this.#adaptiveLeadTicks = nextLead;
            this.#listener.onAdaptiveLeadChange?.(nextLead);
          }
        }
        // The server sends every tick once, in order. One this session has
        // already run, or holds, is a stray and is dropped.
        const expected = this.#lastHeld() + 1;
        if (!this.#gap && message.tick === expected) {
          this.#waiting.push(message);
        } else if (message.tick > expected || this.#gap) {
          if (!this.#gap) {
            this.#gap = true;
            this.#listener.onLink({
              state: 'error',
              reason: `Tick ${expected} never came: waiting for the server to catch this game up.`,
            });
          }
          if (message.tick > expected) {
            this.#afterGap.push(message);
            if (this.#afterGap.length > 128) this.#afterGap.shift();
          }
          // Answering a checksum tick with a different value tells the server we fell behind
          // so it immediately sends a `desync` snapshot to rescue the session.
          if (message.checksum !== null && !this.#closed) {
            this.#link.send({
              type: 'checksum',
              tick: message.tick,
              checksum: (message.checksum ^ 1) >>> 0,
            });
          }
        }
        break;
      }
      case 'desync': {
        this.#sim = restoreSim(message.snapshot, this.#data);
        this.#gap = false;
        this.#clearGhosts();
        // Of what was waiting or buffered after a gap, keep the contiguous ticks after the snapshot.
        const candidates = [...this.#waiting, ...this.#afterGap].sort((a, b) => a.tick - b.tick);
        this.#afterGap = [];
        const kept: TickMessage[] = [];
        for (const entry of candidates) {
          if (entry.tick === message.snapshot.tick + kept.length + 1) kept.push(entry);
        }
        this.#waiting = kept;
        this.#listener.onLink({ state: 'resynced', tick: message.snapshot.tick });
        break;
      }
      case 'error':
        this.#listener.onLink({ state: 'error', reason: reasonInWords(message.reason) });
        break;
      // The lobby goes on reporting who is in the match and whose line is down.
      case 'lobby':
        this.#listener.onLobby?.(message.lobby);
        break;
      case 'seated':
      case 'welcome':
        break;
      case 'pong': {
        const base = this.#pendingPingAt ?? message.sentAt;
        const rtt = Math.max(1, Math.min(9999, Math.round(Date.now() - base)));
        this.#pingMs = this.#pingMs === null ? rtt : Math.round(this.#pingMs * 0.6 + rtt * 0.4);
        this.#pendingPingAt = null;
        break;
      }
      case 'teamPing':
        this.#listener.onTeamPing?.(message.from, message.kind, message.island, message.at);
        break;
      case 'teamChat':
        this.#listener.onTeamChat?.(message.from, message.text);
        break;
    }
  }

  /** The newest tick this session has run or holds. */
  #lastHeld(): number {
    const last = this.#waiting[this.#waiting.length - 1];
    return last === undefined ? this.#sim.world.tick : last.tick;
  }

  #clearGhosts(): void {
    if (this.#pendingGhosts.size === 0) return;
    const seqs = [...this.#pendingGhosts.keys()];
    this.#pendingGhosts.clear();
    for (const seq of seqs) {
      this.#listener.onGhostExpired?.(seq);
      this.#ghostHooks?.onExpire?.(seq);
    }
  }

  #step(): void {
    const next = this.#waiting.shift();
    if (next === undefined) return;
    const commands: readonly PlayerCommand[] = next.commands;
    for (const command of commands) {
      this.#record.push({ tick: next.tick, command });
      if (command.player === this.localPlayer && this.#pendingGhosts.delete(command.seq)) {
        this.#listener.onGhostConfirmed?.(command.seq, next.tick);
        this.#ghostHooks?.onConfirm?.(command.seq, next.tick);
      }
    }
    const maxAgeTicks = Math.max(20, this.#adaptiveLeadTicks * 5);
    for (const [seq, entry] of this.#pendingGhosts) {
      if (next.tick - entry.sentAtTick > maxAgeTicks) {
        this.#pendingGhosts.delete(seq);
        this.#listener.onGhostExpired?.(seq);
        this.#ghostHooks?.onExpire?.(seq);
      }
    }
    this.#listener.beforeStep(this.#sim);
    for (const event of this.#sim.step(commands)) this.#listener.onEvent(event);
    // The server asks for a checksum by sending its own with the tick.
    if (next.checksum !== null && !this.#closed) {
      this.#link.send({ type: 'checksum', tick: next.tick, checksum: this.#sim.checksum() });
    }
  }
}
