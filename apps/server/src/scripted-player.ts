/**
 * A player with no browser, for tests and for scripts that play a live match.
 *
 * It does what the game does: it keeps its own copy of the simulation, steps
 * it once for every `tick` message with exactly the commands that message
 * carries, answers the server's checksums with its own, and takes a snapshot
 * when the server says the two have drifted apart.
 *
 * Give it a way to send text (`attach`) and hand it every message that
 * arrives (`take`). `ScriptedPlayer.at` does both for a `MatchHost`, with no
 * socket in between.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type Command,
  type LobbyView,
  type MatchLength,
  type NetErrorReason,
  type OnlineMode,
  type PlayerCommand,
  type ServerMessage,
  type Simulation,
} from '@shattersky/protocol';
import { createSim, restoreSim } from '@shattersky/sim';
import type { MatchHost } from './host.ts';

export class ScriptedPlayer {
  /** The seat the server gave. Null until it has. */
  seat: number | null = null;
  /** True when connected as a read-only spectator. */
  spectating = false;
  /** The token that takes the seat back on a new connection. */
  token: string | null = null;
  /** The lobby as the server last described it. */
  lobby: LobbyView | null = null;
  /** This player's own copy of the match. Null until the match starts. */
  sim: Simulation | null = null;
  /** Latest server-recommended adaptive command lead ticks (2..4), or null if unset. */
  adaptiveLeadTicks: number | null = null;
  /** Every adaptiveLeadTicks update received on tick messages, in order. */
  readonly leadUpdates: { readonly tick: number; readonly leadTicks: number }[] = [];
  /** Every refusal the server sent, in order. */
  readonly errors: NetErrorReason[] = [];
  /** Every confirmed command this player has run, in order. */
  readonly ran: PlayerCommand[] = [];
  /** Relayed team pings received. */
  readonly teamPings: Extract<ServerMessage, { type: 'teamPing' }>[] = [];
  /** Relayed team chat messages received. */
  readonly teamChats: Extract<ServerMessage, { type: 'teamChat' }>[] = [];
  /** How often the server found this player out of step and sent a snapshot. */
  desyncs = 0;
  /** How many `pong`s came back. */
  pongs = 0;
  /** Why the server ended the connection. Null while it is up. */
  closedBecause: string | null = null;
  /** While true, every checksum this player sends is wrong, as if it had drifted. */
  lying = false;

  readonly #data: GameData;
  #sendText: (text: string) => void = () => undefined;
  #hangUp: (() => void) | null = null;
  #recordRtt: ((rttMs: number) => void) | null = null;
  #connection = 0;
  #seq = 0;

  constructor(data: GameData = GAME_DATA) {
    this.#data = data;
  }

  /**
   * Connects a new player straight to a host, with no socket. `now` is the
   * clock both share.
   */
  static at(host: MatchHost, now: () => number, data?: GameData): ScriptedPlayer {
    const player = new ScriptedPlayer(data);
    player.connect(host, now);
    return player;
  }

  /** Opens a connection to the host, as a first one or as a new one after a drop. */
  connect(host: MatchHost, now: () => number): void {
    this.disconnect();
    this.closedBecause = null;
    // Each connection has a number, so that an old one can no longer speak.
    this.#connection += 1;
    const mine = this.#connection;
    const line = host.connect({
      send: (message) => {
        // A message crosses a real line as text, so it does here too.
        if (this.#connection === mine) {
          this.take(JSON.parse(JSON.stringify(message)) as ServerMessage);
        }
      },
      close: (reason) => {
        if (this.#connection !== mine) return;
        this.closedBecause = reason;
        this.disconnect();
      },
    });
    this.#sendText = (text) => line.receive(text, now());
    this.#hangUp = () => line.closed(now());
    this.#recordRtt = (rttMs) => line.recordRtt?.(rttMs);
  }

  /** Loses the connection without a goodbye, the way a network does. */
  disconnect(): void {
    const hangUp = this.#hangUp;
    if (hangUp === null) return;
    this.#hangUp = null;
    this.#recordRtt = null;
    this.#connection += 1;
    this.#sendText = () => undefined;
    hangUp();
  }

  /** Reports a simulated transport RTT sample on the current connection. */
  reportRtt(rttMs: number): void {
    this.#recordRtt?.(rttMs);
  }

  /** Sets the way this player sends text to the server. */
  attach(sendText: (text: string) => void): void {
    this.#sendText = sendText;
  }

  /** The tick this player's copy of the match has reached. */
  get tick(): number {
    return this.sim?.world.tick ?? 0;
  }

  // -------------------------------------------------------------------------
  // What the player says
  // -------------------------------------------------------------------------

  say(message: ClientMessage): void {
    this.#sendText(JSON.stringify(message));
  }

  /** Sends text as it is, for tests that send what no honest client would. */
  sayText(text: string): void {
    this.#sendText(text);
  }

  #versions(): { protocolVersion: number; contentVersion: number } {
    return { protocolVersion: PROTOCOL_VERSION, contentVersion: this.#data.contentVersion };
  }

  create(
    name: string,
    mode: OnlineMode,
    seats: number,
    length: MatchLength = 'quick',
    expeditionStage?: number,
  ): void {
    this.say({
      type: 'createMatch',
      ...this.#versions(),
      name,
      mode,
      seats,
      length,
      ...(expeditionStage === undefined ? {} : { expeditionStage }),
    });
  }

  join(name: string, code: string): void {
    this.say({ type: 'joinMatch', ...this.#versions(), name, code });
  }

  spectate(name: string, code: string): void {
    this.say({ type: 'spectateMatch', ...this.#versions(), name, code });
  }

  /** Takes the seat back on a new connection. */
  comeBack(code: string, token: string): void {
    this.#seq = 0;
    this.say({ type: 'hello', ...this.#versions(), matchId: code, token });
  }

  start(): void {
    this.say({ type: 'startMatch' });
  }

  /** Asks for a command. Returns the number it was sent with. */
  command(command: Command): number {
    this.#seq += 1;
    this.say({ type: 'command', seq: this.#seq, command });
    return this.#seq;
  }

  // -------------------------------------------------------------------------
  // What the player hears
  // -------------------------------------------------------------------------

  /** Takes one message from the server. */
  take(message: ServerMessage): void {
    switch (message.type) {
      case 'seated':
        this.seat = message.player;
        this.spectating = message.spectating === true;
        this.token = message.token;
        this.lobby = message.lobby;
        return;
      case 'lobby':
        this.lobby = message.lobby;
        return;
      case 'welcome':
        this.seat = message.player;
        this.spectating = message.spectating === true;
        if (message.adaptiveLeadTicks !== undefined) {
          this.adaptiveLeadTicks = message.adaptiveLeadTicks;
        }
        this.sim =
          message.snapshot === null
            ? createSim(message.setup, this.#data)
            : restoreSim(message.snapshot, this.#data);
        return;
      case 'tick': {
        const sim = this.sim;
        if (sim === null) throw new Error('A tick arrived before the match began.');
        if (message.adaptiveLeadTicks !== undefined) {
          this.adaptiveLeadTicks = message.adaptiveLeadTicks;
          this.leadUpdates.push({ tick: message.tick, leadTicks: message.adaptiveLeadTicks });
        }
        // A tick the snapshot already holds.
        if (message.tick <= sim.world.tick) return;
        if (message.tick !== sim.world.tick + 1) {
          throw new Error(`Tick ${message.tick} arrived after tick ${sim.world.tick}.`);
        }
        sim.step(message.commands);
        this.ran.push(...message.commands);
        if (message.checksum !== null) {
          const mine = sim.checksum();
          const sent = this.lying ? (mine + 1) % 0x1_0000_0000 : mine;
          this.say({ type: 'checksum', tick: message.tick, checksum: sent });
        }
        return;
      }
      case 'desync':
        this.desyncs += 1;
        this.sim = restoreSim(message.snapshot, this.#data);
        return;
      case 'pong':
        this.pongs += 1;
        return;
      case 'teamPing':
        this.teamPings.push(message);
        return;
      case 'teamChat':
        this.teamChats.push(message);
        return;
      case 'error':
        this.errors.push(message.reason);
        return;
    }
  }
}
