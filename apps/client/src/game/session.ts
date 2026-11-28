/**
 * One match running in this browser: the simulation, the fixed
 * 20-ticks-a-second clock that drives it, and the commands waiting to go in.
 *
 * This is the solo path, with no server: a command goes straight into the next
 * tick. A live match will use the same shape with the server in the middle,
 * so the controls and the interface only ever talk to a `Session`.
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
} from '@shattersky/protocol';
import { commandsForTick, createSim, type TimedCommand } from '@shattersky/sim';

export interface SessionListener {
  /** Called just before the simulation steps, while the old positions still stand. */
  beforeStep(sim: Simulation): void;
  onEvent(event: SimEvent): void;
}

export interface SessionOptions {
  readonly setup: MatchSetup;
  /** The seat the person at the keyboard plays. */
  readonly localPlayer: PlayerId;
  /** Commands that play by themselves while `autoplay` is on. */
  readonly script: readonly TimedCommand[];
  readonly autoplay: boolean;
}

/** The most ticks one frame may run, so a long pause is not replayed in a burst. */
const MAX_CATCH_UP_TICKS = 5;

export class Session {
  readonly sim: Simulation;
  readonly localPlayer: PlayerId;
  /** While true, the script plays. A command from the player turns it off. */
  autoplay: boolean;
  /** While true, time stands still. */
  paused = false;

  readonly #script: readonly TimedCommand[];
  readonly #listener: SessionListener;
  #queue: PlayerCommand[] = [];
  // The player's own commands count from here, clear of any script's numbers.
  #seq = 1000;
  #owed = 0;

  constructor(options: SessionOptions, listener: SessionListener) {
    this.sim = createSim(options.setup);
    this.localPlayer = options.localPlayer;
    this.autoplay = options.autoplay;
    this.#script = options.script;
    this.#listener = listener;
  }

  /** Queues a command from the local player for the next tick. Returns its number. */
  send(command: Command): number {
    this.autoplay = false;
    this.#seq += 1;
    this.#queue.push({ player: this.localPlayer, seq: this.#seq, command });
    return this.#seq;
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
    // After a long pause, such as a hidden tab, do not try to catch up.
    this.#owed = Math.min(this.#owed + milliseconds, TICK_MS * MAX_CATCH_UP_TICKS);
    while (this.#owed >= TICK_MS) {
      this.#owed -= TICK_MS;
      this.#step();
    }
    return this.#owed / TICK_MS;
  }

  #step(): void {
    const commands = this.#queue;
    this.#queue = [];
    if (this.autoplay) commands.push(...commandsForTick(this.#script, this.sim.world.tick + 1));
    this.#listener.beforeStep(this.sim);
    for (const event of this.sim.step(commands)) this.#listener.onEvent(event);
  }
}
