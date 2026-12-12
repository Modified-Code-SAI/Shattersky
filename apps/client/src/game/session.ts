/**
 * One match running in this browser: the simulation, the fixed
 * 20-ticks-a-second clock that drives it, and the commands waiting to go in.
 *
 * This is the solo path, with no server: a command goes straight into the next
 * tick. A live match has the same shape with the server in the middle
 * (`LiveSession` in `live-session.ts`), so the controls and the interface
 * only ever talk to a `MatchSession`.
 */
import {
  TICK_MS,
  type Command,
  type MatchSetup,
  type PlayerCommand,
  type PlayerId,
  type RejectReason,
  type SimEvent,
  type Simulation,
  type TeamPingKind,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import type { GameData } from '@shattersky/data';
import { createSim, type TimedCommand } from '@shattersky/sim';

export interface SessionListener {
  /** Called just before the simulation steps, while the old positions still stand. */
  beforeStep(sim: Simulation): void;
  onEvent(event: SimEvent): void;
}

/**
 * A computer player at a seat. It has the shape of the bots in
 * `@shattersky/balance`, which can be seated as they are.
 */
export interface SeatBot {
  readonly seat: PlayerId;
  /**
   * Looks at the world as of the latest tick and returns what the seat does
   * next. Called once every tick. `check` says whether the game would take a
   * command from this seat right now: null means yes.
   */
  act(world: WorldView, check: (command: Command) => RejectReason | null): Command[];
  /** Optional hook so team-aware bots react to a teammate's tactical pings. */
  onTeamPing?(ping: {
    readonly from: PlayerId;
    readonly kind: TeamPingKind;
    readonly island: PlayerId;
    readonly at: Vec2 | null;
    readonly target: PlayerId | null;
  }): void;
}

export interface SessionOptions {
  readonly setup: MatchSetup;
  /** The seat the person at the keyboard plays. */
  readonly localPlayer: PlayerId;
  /** Commands that play by themselves while `autoplay` is on. */
  readonly script: readonly TimedCommand[];
  readonly autoplay: boolean;
  /** Commands from the other seats, which play whatever the local player does. */
  readonly rivals?: readonly TimedCommand[];
  /** Computer players. Each is asked every tick what its seat does. */
  readonly bots?: readonly SeatBot[];
  /** Game data other than the game's own. For tests that need content the game does not ship yet. */
  readonly data?: GameData;
}

/**
 * A match as the controls and the interface see it, wherever its clock is: on
 * this machine (`Session`) or on the match server (`LiveSession`).
 */
export interface MatchSession {
  /**
   * The simulation. Read it afresh each time and keep no reference to it: a
   * live match that drifted from the server gets a new one.
   */
  readonly sim: Simulation;
  /** The seat the person at the keyboard plays. */
  readonly localPlayer: PlayerId;
  /** While true, a script plays. A command from the player turns it off. */
  autoplay: boolean;
  /** While true, time stands still. A live match never stands still. */
  paused: boolean;
  /** Every command the simulation has been given, from every seat, with its tick. */
  readonly record: readonly TimedCommand[];
  /** Hands on a command from the local player. Returns its number. */
  send(command: Command): number;
  /** Says whether a command from the local player would be accepted right now. Null means yes. */
  check(command: Command): RejectReason | null;
  /** Moves the match on by the time that has passed. Returns the blend between two ticks, 0 to 1. */
  advance(milliseconds: number): number;
  /** What a held clock does in place of `advance`. */
  settle(): number;
  /** Runs so many ticks at once, for tests and scripts. */
  skip(ticks: number): void;
}

/**
 * The most ticks one call may run: five seconds' worth. A machine that draws
 * a frame every second or two still plays the match in real time, and only a
 * longer pause is cut short instead of being replayed in a burst.
 */
export const MAX_CATCH_UP_TICKS = 100;

/** Where the numbers of a bot's commands start. */
const BOT_SEQ_START = 1_000_000;

export class Session implements MatchSession {
  readonly sim: Simulation;
  readonly localPlayer: PlayerId;
  /** While true, the script plays. A command from the player turns it off. */
  autoplay: boolean;
  /** While true, time stands still. */
  paused = false;

  readonly #script: readonly TimedCommand[];
  readonly #rivals: readonly TimedCommand[];
  readonly #bots: readonly SeatBot[];
  /** The number of the last command each bot's seat sent. */
  readonly #botSeqs = new Map<PlayerId, number>();
  readonly #listener: SessionListener;
  readonly #record: TimedCommand[] = [];
  #scriptCursor = 0;
  #rivalsCursor = 0;
  #queue: PlayerCommand[] = [];
  // The player's own commands count from here, clear of any script's numbers.
  #seq = 1000;
  #owed = 0;

  constructor(options: SessionOptions, listener: SessionListener) {
    this.sim = createSim(options.setup, options.data);
    this.localPlayer = options.localPlayer;
    this.autoplay = options.autoplay;
    this.#script = [...options.script].sort((a, b) => a.tick - b.tick);
    this.#rivals = [...(options.rivals ?? [])].sort((a, b) => a.tick - b.tick);
    this.#bots = options.bots ?? [];
    this.#listener = listener;
  }

  /**
   * Every command the simulation has been given, from every seat, with the
   * tick it went in on. With the setup that is the whole match: played again
   * from the start as `rivals`, it comes out the same. That is what a replay is.
   */
  get record(): readonly TimedCommand[] {
    return this.#record;
  }

  /** Queues a command from the local player for the next tick. Returns its number. */
  send(command: Command): number {
    this.autoplay = false;
    this.#seq += 1;
    this.#queue.push({ player: this.localPlayer, seq: this.#seq, command });
    return this.#seq;
  }

  /** Notifies local bot teammates of a tactical ping from the local player. */
  notifyTeamPing(
    kind: TeamPingKind,
    island: PlayerId,
    at: Vec2 | null,
    target: PlayerId | null = null,
  ): void {
    const localTeam = this.sim.world.players[this.localPlayer]?.team;
    if (localTeam === undefined) return;
    for (const bot of this.#bots) {
      if (this.sim.world.players[bot.seat]?.team !== localTeam) continue;
      bot.onTeamPing?.({ from: this.localPlayer, kind, island, at, target });
    }
  }

  /**
   * Says whether a command from the local player would be accepted right now.
   * Null means yes. For showing what is allowed before the player commits.
   */
  check(command: Command): RejectReason | null {
    return this.sim.check({ player: this.localPlayer, seq: this.#seq + 1, command });
  }

  /**
   * Moves the simulation on by however many ticks the elapsed time calls for.
   * Returns how far the present moment is between the last tick and the next,
   * from 0 to 1, for blending movement.
   */
  advance(milliseconds: number): number {
    if (this.paused) return this.#owed / TICK_MS;
    this.#owed = Math.min(this.#owed + milliseconds, TICK_MS * MAX_CATCH_UP_TICKS);
    while (this.#owed >= TICK_MS) {
      this.#owed -= TICK_MS;
      this.#step();
    }
    return this.#owed / TICK_MS;
  }

  /**
   * What a held clock does in place of `advance`: no time passes by itself.
   * A command that is waiting still gets the one tick that takes it, so a
   * click has its answer at once. Returns the blend, which is always zero.
   */
  settle(): number {
    this.#owed = 0;
    if (!this.paused && this.#queue.length > 0) this.#step();
    return 0;
  }

  /**
   * Runs so many ticks at once, with no waiting. For tests and scripts, which
   * have no patience for a truce.
   */
  skip(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.#step();
  }

  /** What a bot's seat does this tick, numbered as that seat's commands. */
  #ask(bot: SeatBot): PlayerCommand[] {
    // A bot's commands count from here, clear of any script's numbers and of the player's.
    let seq = this.#botSeqs.get(bot.seat) ?? BOT_SEQ_START;
    const check = (command: Command): RejectReason | null =>
      this.sim.check({ player: bot.seat, seq: seq + 1, command });
    const commands = bot.act(this.sim.world, check).map((command) => {
      seq += 1;
      return { player: bot.seat, seq, command };
    });
    this.#botSeqs.set(bot.seat, seq);
    return commands;
  }

  #step(): void {
    const commands = this.#queue;
    this.#queue = [];
    const tick = this.sim.world.tick + 1;
    if (this.autoplay) {
      while (this.#scriptCursor < this.#script.length) {
        const entry = this.#script[this.#scriptCursor]!;
        if (entry.tick < tick) {
          this.#scriptCursor += 1;
          continue;
        }
        if (entry.tick > tick) break;
        commands.push(entry.command);
        this.#scriptCursor += 1;
      }
    }
    while (this.#rivalsCursor < this.#rivals.length) {
      const entry = this.#rivals[this.#rivalsCursor]!;
      if (entry.tick < tick) {
        this.#rivalsCursor += 1;
        continue;
      }
      if (entry.tick > tick) break;
      commands.push(entry.command);
      this.#rivalsCursor += 1;
    }
    for (const bot of this.#bots) commands.push(...this.#ask(bot));
    for (const command of commands) this.#record.push({ tick, command });
    this.#listener.beforeStep(this.sim);
    for (const event of this.sim.step(commands)) this.#listener.onEvent(event);
  }
}
