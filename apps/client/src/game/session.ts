/**
 * One Proving ground raid: the simulation, the fixed 20-ticks-a-second clock
 * that drives it, and the commands waiting to go in.
 *
 * In a real match the commands will go to the server and come back confirmed.
 * Here there is no server, so they go straight into the next tick.
 */
import {
  TICK_MS,
  type Command,
  type PlayerCommand,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { commandsForTick, createDemoScript, createDemoSetup, createSim } from '@shattersky/sim';

/** The seat the person at the keyboard plays. */
export const LOCAL_PLAYER = 0;
/** The seat whose island is under raid, and on screen. */
export const DEFENDER = 1;

export interface SessionListener {
  /** Called just before the simulation steps, while the old positions still stand. */
  beforeStep(sim: Simulation): void;
  onEvent(event: SimEvent): void;
}

export class Session {
  readonly seed: number;
  readonly sim: Simulation;
  /** While true, the raid plays itself by script. A command from the player turns it off. */
  autoplay: boolean;

  readonly #script = createDemoScript();
  readonly #listener: SessionListener;
  #queue: PlayerCommand[] = [];
  #seq = 1000;
  #owed = 0;

  constructor(seed: number, autoplay: boolean, listener: SessionListener) {
    this.seed = seed;
    this.autoplay = autoplay;
    this.sim = createSim(createDemoSetup(seed));
    this.#listener = listener;
  }

  /** Queues a command from the local player for the next tick. */
  send(command: Command): void {
    this.autoplay = false;
    this.#seq += 1;
    this.#queue.push({ player: LOCAL_PLAYER, seq: this.#seq, command });
  }

  /**
   * Moves the simulation on by however many ticks the elapsed time calls for.
   * Returns how far the present moment is between the last tick and the next,
   * from 0 to 1, for blending movement.
   */
  advance(milliseconds: number): number {
    // After a long pause, such as a hidden tab, do not try to catch up.
    this.#owed = Math.min(this.#owed + milliseconds, TICK_MS * 5);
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
