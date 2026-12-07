/**
 * A match server in miniature, in this page: it does what the real match
 * server does to a client, with no network in between. It confirms each
 * command it is sent on its next tick and sends every seat's link the same
 * list for every tick.
 *
 * It is for tests, and for trying the live path of the game on one machine
 * (`?live=loopback` in the address bar). It is not how people play together.
 */
import type { GameData } from '@shattersky/data';
import {
  TICK_MS,
  type ClientMessage,
  type MatchSetup,
  type PlayerCommand,
  type ServerMessage,
  type Simulation,
} from '@shattersky/protocol';
import { createSim, createSkirmishSetup } from '@shattersky/sim';
import type { MatchLink, Welcome } from './live-session.ts';

export interface Loopback {
  /** The server's own simulation, which every client must match. */
  readonly sim: Simulation;
  /** Seats a client. Returns its link and the welcome the server gives it. */
  join(seat: number): { link: MatchLink; welcome: Welcome };
  /** Runs one tick on the server and sends it to every seat. */
  tick(): void;
}

/** How often the loopback sends its checksum with a tick, in ticks. */
const CHECKSUM_EVERY = 20;

export function createLoopback(setup: MatchSetup, data?: GameData): Loopback {
  const sim = createSim(setup, data);
  const links: MatchLink[] = [];
  let waiting: PlayerCommand[] = [];

  const take = (seat: number, message: ClientMessage): void => {
    // A command runs on the next tick, as the seat that sent it and no other.
    if (message.type === 'command') {
      waiting.push({ player: seat, seq: message.seq, command: message.command });
    }
  };

  return {
    sim,
    join(seat) {
      let open = true;
      const link: MatchLink = {
        send: (message) => {
          if (open) take(seat, message);
        },
        onMessage: () => undefined,
        onClose: () => undefined,
        close: () => {
          open = false;
          const at = links.indexOf(link);
          if (at >= 0) links.splice(at, 1);
        },
      };
      links.push(link);
      const joinedLate = sim.world.tick > 0;
      return {
        link,
        welcome: {
          type: 'welcome',
          player: seat,
          setup,
          snapshot: joinedLate ? sim.snapshot() : null,
        },
      };
    },
    tick() {
      const commands = waiting;
      waiting = [];
      sim.step(commands);
      const tick = sim.world.tick;
      const message: ServerMessage = {
        type: 'tick',
        tick,
        commands,
        checksum: tick % CHECKSUM_EVERY === 0 ? sim.checksum() : null,
      };
      for (const link of [...links]) link.onMessage(message);
    },
  };
}

/** The part of the game a loopback match needs. */
export interface LivePlayer {
  playLive(link: MatchLink, welcome: Welcome): void;
}

/**
 * Starts the skirmish as a live match against a server in this page, for
 * `?live=loopback`. `?seat=1` takes the second seat, to see the game from a
 * seat other than the first. Nobody plays the other seat.
 */
export function playLoopback(game: LivePlayer, query: URLSearchParams): void {
  const setup = createSkirmishSetup(1);
  const asked = Number(query.get('seat') ?? '0');
  const seat = Number.isInteger(asked) && asked >= 0 && asked < setup.players.length ? asked : 0;
  const server = createLoopback(setup);
  const { link, welcome } = server.join(seat);
  // The server keeps the match's time: twenty ticks a second.
  const timer = window.setInterval(() => server.tick(), TICK_MS);
  const closeLink = link.close.bind(link);
  link.close = () => {
    window.clearInterval(timer);
    closeLink();
  };
  game.playLive(link, welcome);
}
