/**
 * Network messages: what a browser and the match server say to each other.
 *
 * Multiplayer works by command lockstep. Each client sends its commands to the
 * server. The server checks them, decides which tick each one runs on, and
 * sends every client the same confirmed list for every tick. All clients and
 * the server then run the same simulation and compare checksums.
 *
 * One connection carries both the lobby and the match. Every message is one
 * JSON object in one text frame.
 *
 * 1. The first message a client sends is `createMatch`, `joinMatch`, or
 *    `hello` to take back a seat it already has.
 * 2. The server answers with `seated`: the seat, a token that proves it, and
 *    the lobby. After that it sends `lobby` whenever the lobby changes.
 * 3. The player who created the match sends `startMatch`. Every client then
 *    gets `welcome` with the setup, and one `tick` message for every tick.
 * 4. A client whose connection drops opens a new one and sends `hello` with
 *    the match code and its token. It gets `welcome` with a snapshot and
 *    carries on from there.
 *
 * The multiplayer thread owns this file.
 */
import type { Command, PlayerCommand } from './commands.ts';
import type { IslandId, PlayerId, TeamId } from './ids.ts';
import type { MatchSetup, Snapshot } from './simulation.ts';
import type { Vec2 } from './space.ts';
import type { MatchLength } from './state.ts';

// ---------------------------------------------------------------------------
// The lobby
// ---------------------------------------------------------------------------

/** The kinds of match that can be played live. */
export type OnlineMode = 'duel' | 'freeForAll' | 'teams' | 'expedition';

/** The modes a live match can have, as a list. */
export const ONLINE_MODES: readonly OnlineMode[] = ['duel', 'freeForAll', 'teams', 'expedition'];

/** How many letters a match code has. */
export const MATCH_CODE_LENGTH = 5;

/** The longest name a player can show. A longer one is cut to this. */
export const MAX_NAME_LENGTH = 16;

/** Maximum length of one team chat line, in characters. */
export const MAX_CHAT_LENGTH = 160;

/** Tactical ping kinds teammates can send on the 3D map or via quick callouts. */
export type TeamPingKind = 'attack' | 'defend' | 'rally' | 'warning' | 'needResources' | 'onMyWay';

/** Every tactical ping kind, in a fixed order. */
export const TEAM_PING_KINDS = [
  'attack',
  'defend',
  'rally',
  'warning',
  'needResources',
  'onMyWay',
] as const satisfies readonly TeamPingKind[];

/**
 * Who sits in a seat. A person, a Warden the server plays, or nobody yet. A
 * seat that is still open when the match starts is played by the server. So
 * is the seat of a person who leaves a match under way: it turns into `bot`
 * and keeps their name. A person whose connection only dropped stays `human`,
 * with `connected` false, and may come back.
 */
export type SeatKind = 'human' | 'bot' | 'open';

/** One seat of a match, as everyone in the lobby sees it. */
export interface SeatView {
  /** The seat's number: its place in `MatchSetup.players`. */
  readonly seat: PlayerId;
  readonly team: TeamId;
  readonly kind: SeatKind;
  /** The name to show. Null for an open seat. */
  readonly name: string | null;
  /** False while a person's connection is down. Always true for a bot. */
  readonly connected: boolean;
  /** True when the Warden signed in with a verified account. Omitted otherwise. */
  readonly verified?: boolean;
}

/** A match before and while it is played, as every player in it sees it. */
export interface LobbyView {
  /** The code another player types to join. Capital letters. */
  readonly code: string;
  readonly mode: OnlineMode;
  readonly length: MatchLength;
  /** The match time limit in milliseconds (3–60 min). Omitted on legacy lobbies. */
  readonly durationMs?: number;
  /** True when this lobby was opened for quick-match matchmaking. Omitted otherwise. */
  readonly quickMatch?: boolean;
  /** One entry per seat, in seat order. */
  readonly seats: readonly SeatView[];
  /** The seat that may start the match. */
  readonly host: PlayerId;
  /** True once the match is under way. */
  readonly started: boolean;
  /** Count of live spectators currently watching this match. Omitted when 0. */
  readonly spectators?: number;
  /** Starting stage (1..5) for 2-player Co-op Sky-Expedition lobbies. */
  readonly expeditionStage?: number;
}

/** Why the server refused something. A word the client can explain. */
export type NetErrorReason =
  /** The message was not one the server understands. */
  | 'badMessage'
  /** The client's build and the server's differ. Reloading the page fixes it. */
  | 'wrongVersion'
  | 'noSuchMatch'
  | 'matchFull'
  /** The match is under way and cannot be joined, only come back to. */
  | 'matchStarted'
  /** The token does not belong to a seat of that match. */
  | 'badToken'
  /** Only the player who created the match may do that. */
  | 'notHost'
  /** The match cannot start with the seats as they are. */
  | 'needsPlayers'
  /** That seat is taken, or is not a seat of this match. */
  | 'seatTaken'
  /** The server holds as many matches or players as it can. */
  | 'serverBusy'
  /** The match has ended. */
  | 'matchOver';

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** What every first message carries, so that two different builds never meet. */
interface Versions {
  readonly protocolVersion: number;
  /** The `contentVersion` of the client's game data. */
  readonly contentVersion: number;
}

/** What a client sends to the match server. */
export type ClientMessage =
  /** First message: open a new match and take its first seat. */
  | ({
      readonly type: 'createMatch';
      /** The name to show the other players. */
      readonly name: string;
      readonly mode: OnlineMode;
      /** 2 for a duel or expedition, 2 to 4 for a free-for-all, 4 for teams. */
      readonly seats: number;
      readonly length: MatchLength;
      /** Optional custom match time limit in milliseconds (3–60 min). */
      readonly durationMs?: number;
      /** Optional Firebase ID token proving a signed-in Warden account. */
      readonly idToken?: string;
      /** Optional starting Expedition stage (1..5) when mode is `'expedition'`. */
      readonly expeditionStage?: number;
    } & Versions)
  /** First message: join an open quick-match queue or open one for others to join. */
  | ({
      readonly type: 'findMatch';
      readonly name: string;
      readonly mode: OnlineMode;
      readonly seats: number;
      readonly length: MatchLength;
      readonly durationMs?: number;
      readonly idToken?: string;
      readonly expeditionStage?: number;
    } & Versions)
  /** First message: take a seat in a match somebody else opened. */
  | ({
      readonly type: 'joinMatch';
      readonly name: string;
      /** The match code. Small letters are read as capitals. */
      readonly code: string;
      /** Optional Firebase ID token proving a signed-in Warden account. */
      readonly idToken?: string;
    } & Versions)
  /** First message: join a live or lobby match as a read-only spectator. */
  | ({
      readonly type: 'spectateMatch';
      readonly name: string;
      readonly code: string;
    } & Versions)
  /**
   * First message: take back a seat after the connection dropped. `matchId`
   * is the match code and `token` the one `seated` gave.
   */
  | ({
      readonly type: 'hello';
      readonly matchId: string;
      readonly token: string;
    } & Versions)
  /** In the lobby: move to another open seat, which is how teams are chosen. */
  | { readonly type: 'takeSeat'; readonly seat: PlayerId }
  /** In the lobby, from the host: start the match. */
  | { readonly type: 'startMatch' }
  /** Give up the seat for good. In a match, the Warden plays no more. */
  | { readonly type: 'leave' }
  /** Ask for a command to be run. `seq` rises with every command. */
  | { readonly type: 'command'; readonly seq: number; readonly command: Command }
  /** The client's checksum after running `tick`. */
  | { readonly type: 'checksum'; readonly tick: number; readonly checksum: number }
  /** Measures the delay to the server. `sentAt` is the client's own clock. */
  | { readonly type: 'ping'; readonly sentAt: number }
  /** Ephemeral team-only tactical ping (not recorded in deterministic sim state). */
  | {
      readonly type: 'teamPing';
      readonly kind: TeamPingKind;
      readonly island: IslandId;
      readonly at: Vec2 | null;
      readonly target: PlayerId | null;
    }
  /** Ephemeral team-only chat message. */
  | { readonly type: 'teamChat'; readonly text: string };

/** What the match server sends to a client. */
export type ServerMessage =
  /**
   * Answer to `createMatch`, `joinMatch`, `spectateMatch`, and `hello` while the match
   * has not started: the seat, and the token that takes it back later.
   */
  | {
      readonly type: 'seated';
      readonly player: PlayerId;
      readonly token: string;
      readonly lobby: LobbyView;
      /** True when connected as a read-only spectator. */
      readonly spectating?: boolean;
    }
  /** The lobby changed: somebody came, went, moved, or lost their connection. */
  | { readonly type: 'lobby'; readonly lobby: LobbyView }
  /** The match begins, or goes on for a player who came back. */
  | {
      readonly type: 'welcome';
      readonly player: PlayerId;
      readonly setup: MatchSetup;
      /** Null at the start of a match. Set when joining one that is under way. */
      readonly snapshot: Snapshot | null;
      /** True when connected as a read-only spectator. */
      readonly spectating?: boolean;
      /** Server-recommended adaptive command lead ticks (2..4) derived from RTT. */
      readonly adaptiveLeadTicks?: number;
    }
  /** The confirmed commands of one tick. Sent for every tick, in order. */
  | {
      readonly type: 'tick';
      readonly tick: number;
      readonly commands: readonly PlayerCommand[];
      /** The server's checksum after this tick. Null on ticks it does not send one. */
      readonly checksum: number | null;
      /** Optional updated adaptive command lead ticks when RTT shifts. */
      readonly adaptiveLeadTicks?: number;
    }
  /**
   * The client's state no longer matches the server's. The snapshot is the
   * server's state after `tick`, and the ticks that follow carry on from it.
   */
  | { readonly type: 'desync'; readonly tick: number; readonly snapshot: Snapshot }
  | { readonly type: 'pong'; readonly sentAt: number }
  /** Relayed team-only tactical ping from a teammate (or self echo). */
  | {
      readonly type: 'teamPing';
      readonly from: PlayerId;
      readonly kind: TeamPingKind;
      readonly island: IslandId;
      readonly at: Vec2 | null;
      readonly target: PlayerId | null;
    }
  /** Relayed team-only chat line from a teammate (or self echo). */
  | { readonly type: 'teamChat'; readonly from: PlayerId; readonly text: string }
  | { readonly type: 'error'; readonly reason: NetErrorReason };
