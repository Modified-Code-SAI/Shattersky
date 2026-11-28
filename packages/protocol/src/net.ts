/**
 * Network messages: a first draft.
 *
 * Multiplayer works by command lockstep. Each client sends its commands to the
 * server. The server checks them, decides which tick each one runs on, and
 * sends every client the same confirmed list for every tick. All clients and
 * the server then run the same simulation and compare checksums.
 *
 * Nothing sends these messages yet. The multiplayer thread owns this file and
 * may reshape it freely until the first live match (milestone 3).
 */
import type { Command, PlayerCommand } from './commands.ts';
import type { PlayerId } from './ids.ts';
import type { MatchSetup, Snapshot } from './simulation.ts';

/** What a client sends to the match server. */
export type ClientMessage =
  /** First message on a new connection. */
  | {
      readonly type: 'hello';
      readonly protocolVersion: number;
      readonly contentVersion: number;
      readonly matchId: string;
      /** Proves who the player is. Issued by the accounts service. */
      readonly token: string;
    }
  /** Ask for a command to be run. */
  | { readonly type: 'command'; readonly seq: number; readonly command: Command }
  /** The client's checksum after running `tick`. */
  | { readonly type: 'checksum'; readonly tick: number; readonly checksum: number }
  /** Measures the delay to the server. `sentAt` is the client's own clock. */
  | { readonly type: 'ping'; readonly sentAt: number };

/** What the match server sends to a client. */
export type ServerMessage =
  /** Answer to `hello`: the seat, the match, and where it stands. */
  | {
      readonly type: 'welcome';
      readonly player: PlayerId;
      readonly setup: MatchSetup;
      /** Null at the start of a match. Set when joining one that is under way. */
      readonly snapshot: Snapshot | null;
    }
  /** The confirmed commands of one tick. Sent for every tick, in order. */
  | {
      readonly type: 'tick';
      readonly tick: number;
      readonly commands: readonly PlayerCommand[];
      /** The server's checksum after this tick. Null on ticks it does not send one. */
      readonly checksum: number | null;
    }
  /** The client's state no longer matches the server's. A fresh snapshot follows. */
  | { readonly type: 'desync'; readonly tick: number; readonly snapshot: Snapshot }
  | { readonly type: 'pong'; readonly sentAt: number }
  | { readonly type: 'error'; readonly reason: string };
