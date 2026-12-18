/**
 * The lobby of a live match: making a match or joining one with its code,
 * seeing who has which seat, and starting.
 *
 * One line to the match server carries the lobby and then the match. The
 * client's first message makes a match, joins one, or comes back to a seat it
 * had. The server answers with the seat and from then on sends the lobby as
 * it changes. When the match starts the server sends `welcome` on the same
 * line, and the line is handed to the game.
 *
 * The messages are in `packages/protocol/src/net.ts`, which the multiplayer
 * work owns.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  MATCH_CODE_LENGTH,
  MAX_NAME_LENGTH,
  MS_PER_MINUTE,
  PROTOCOL_VERSION,
  matchLengthForMinutes,
  type ClientMessage,
  type LobbyView,
  type NetErrorReason,
  type OnlineMode,
  type ServerMessage,
} from '@shattersky/protocol';
import type { MatchLink, Welcome } from './live-session.ts';
import { reasonInWords } from './reasons.ts';

/** The kinds of match a lobby can make, as the menu offers them. */
export const ONLINE_KINDS = ['duel', 'freeForAll3', 'freeForAll4', 'teams', 'expedition'] as const;
export type OnlineKind = (typeof ONLINE_KINDS)[number];

const KINDS: Record<OnlineKind, { mode: OnlineMode; seats: number }> = {
  duel: { mode: 'duel', seats: 2 },
  freeForAll3: { mode: 'freeForAll', seats: 3 },
  freeForAll4: { mode: 'freeForAll', seats: 4 },
  teams: { mode: 'teams', seats: 4 },
  expedition: { mode: 'expedition', seats: 2 },
};

function clampExpeditionStage(stage?: number): number | undefined {
  if (stage === undefined || !Number.isFinite(stage)) return undefined;
  return Math.min(5, Math.max(1, Math.trunc(stage)));
}

/** A name as the server will keep it. An empty one becomes "Warden". */
export function tidyName(name: string): string {
  const tidy = name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return tidy === '' ? 'Warden' : tidy;
}

/** A code as it is typed: capital letters only, five at the most. */
export function tidyCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, MATCH_CODE_LENGTH);
}

/** Where the lobby stands. */
export type LobbyState =
  /**
   * Nothing asked for yet, or the last try failed: `error` says why, and
   * `reason` is the server's own word when it was the server that refused.
   */
  | {
      readonly stage: 'idle';
      readonly error: string | null;
      readonly reason: NetErrorReason | null;
    }
  /** The line is being opened, or the server has not answered yet. */
  | { readonly stage: 'connecting' }
  /** Seated in a match that has not started. `error` is the server's last refusal. */
  | {
      readonly stage: 'lobby';
      readonly lobby: LobbyView;
      readonly seat: number;
      readonly token: string;
      readonly error: string | null;
      /** True when connected to this lobby as a read-only spectator. */
      readonly spectating?: boolean;
    }
  /** The match has started and the game has the line. */
  | { readonly stage: 'playing' };

/** The seat a player holds, kept so that a dropped line can come back to it. */
export interface SavedSeat {
  readonly code: string;
  readonly token: string;
}

export interface LobbyListener {
  /** Called whenever the lobby's state changes. */
  onChange(state: LobbyState): void;
  /** The seat the server gave, to keep for coming back. */
  onSeat(saved: SavedSeat): void;
  /**
   * The match has started, or is under way: the line is the game's from here.
   * `lobby` is the lobby as last seen, for the Wardens' names. Null when the
   * line came back straight into a running match.
   */
  onWelcome(
    link: MatchLink,
    welcome: Welcome,
    early: readonly ServerMessage[],
    lobby: LobbyView | null,
  ): void;
}

/** Said when no line to the match server can be opened. */
export const UNREACHABLE = 'The match server could not be reached. Try again in a minute.';

/** The versions this page speaks. A match server must have the same ones. */
export const VERSIONS = {
  protocolVersion: PROTOCOL_VERSION,
  contentVersion: GAME_DATA.contentVersion,
};

export class Lobby {
  readonly #open: () => Promise<MatchLink>;
  readonly #listener: LobbyListener;
  #state: LobbyState = { stage: 'idle', error: null, reason: null };
  #link: MatchLink | null = null;
  /** Counts the tries, so that the answer to an old one is not taken for the newest. */
  #attempt = 0;

  /** `open` opens a fresh line to the match server. */
  constructor(open: () => Promise<MatchLink>, listener: LobbyListener) {
    this.#open = open;
    this.#listener = listener;
  }

  get state(): LobbyState {
    return this.#state;
  }

  /** Makes a match and takes its first seat. */
  create(
    name: string,
    kind: OnlineKind,
    durationMs?: number,
    idToken?: string,
    expeditionStage?: number,
  ): void {
    const { mode, seats } = KINDS[kind];
    const length =
      durationMs === undefined ? 'quick' : matchLengthForMinutes(durationMs / MS_PER_MINUTE);
    const stage = mode === 'expedition' ? clampExpeditionStage(expeditionStage) : undefined;
    this.#begin({
      type: 'createMatch',
      ...VERSIONS,
      name: tidyName(name),
      mode,
      seats,
      length,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(stage === undefined ? {} : { expeditionStage: stage }),
      ...(idToken === undefined ? {} : { idToken }),
    });
  }

  /** Enters the quick-match queue for `kind`, pairing with waiting Wardens or starting shortly. */
  quickMatch(
    name: string,
    kind: OnlineKind,
    durationMs?: number,
    idToken?: string,
    expeditionStage?: number,
  ): void {
    const { mode, seats } = KINDS[kind];
    const length =
      durationMs === undefined ? 'quick' : matchLengthForMinutes(durationMs / MS_PER_MINUTE);
    const stage = mode === 'expedition' ? clampExpeditionStage(expeditionStage) : undefined;
    this.#begin({
      type: 'findMatch',
      ...VERSIONS,
      name: tidyName(name),
      mode,
      seats,
      length,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(stage === undefined ? {} : { expeditionStage: stage }),
      ...(idToken === undefined ? {} : { idToken }),
    });
  }

  /** Joins the match with this code. */
  join(name: string, code: string, idToken?: string): void {
    this.#begin({
      type: 'joinMatch',
      ...VERSIONS,
      name: tidyName(name),
      code: tidyCode(code),
      ...(idToken === undefined ? {} : { idToken }),
    });
  }

  /** Connects to the lobby or live match with this code as a read-only spectator. */
  spectate(name: string, code: string): void {
    this.#begin({
      type: 'spectateMatch',
      ...VERSIONS,
      name: tidyName(name),
      code: tidyCode(code),
    });
  }

  /** Comes back to a seat after the line dropped, in the lobby or in the match. */
  rejoin(saved: SavedSeat): void {
    this.#begin({ type: 'hello', ...VERSIONS, matchId: saved.code, token: saved.token });
  }

  /** Starts the match. Only the Warden who made it may. */
  start(): void {
    if (this.#state.stage === 'lobby' && this.#state.spectating !== true) {
      this.#link?.send({ type: 'startMatch' });
    }
  }

  /** Moves to another seat that is open, which in a team match changes sides. */
  takeSeat(seat: number): void {
    if (this.#state.stage === 'lobby' && this.#state.spectating !== true) {
      this.#link?.send({ type: 'takeSeat', seat });
    }
  }

  /** Leaves the lobby, or gives up a try that has not been answered. */
  leave(): void {
    this.#attempt += 1;
    const link = this.#link;
    this.#link = null;
    if (link !== null) {
      link.send({ type: 'leave' });
      link.close();
    }
    this.#set({ stage: 'idle', error: null, reason: null });
  }

  #set(state: LobbyState): void {
    this.#state = state;
    this.#listener.onChange(state);
  }

  /** Lets go of the line and says why. */
  #fail(reason: NetErrorReason): void {
    const link = this.#link;
    this.#link = null;
    link?.close();
    this.#set({ stage: 'idle', error: reasonInWords(reason), reason });
  }

  #begin(first: ClientMessage): void {
    this.#attempt += 1;
    const attempt = this.#attempt;
    this.#link?.close();
    this.#link = null;
    this.#set({ stage: 'connecting' });
    this.#open().then(
      (link) => {
        if (attempt !== this.#attempt) {
          link.close();
          return;
        }
        this.#link = link;
        link.onMessage = (message) => this.#take(link, message);
        link.onClose = (reason) => {
          if (this.#link !== link) return;
          this.#link = null;
          this.#set({
            stage: 'idle',
            error: `The line to the match server was lost: ${reason}.`,
            reason: null,
          });
        };
        link.send(first);
      },
      () => {
        if (attempt !== this.#attempt) return;
        // Why a line cannot be opened is the browser's business, and not said in plain words.
        this.#set({ stage: 'idle', error: UNREACHABLE, reason: null });
      },
    );
  }

  #take(link: MatchLink, message: ServerMessage): void {
    if (this.#link !== link) return;
    switch (message.type) {
      case 'seated':
        if (message.spectating !== true) {
          this.#listener.onSeat({ code: message.lobby.code, token: message.token });
        }
        this.#set({
          stage: 'lobby',
          lobby: message.lobby,
          seat: message.player,
          token: message.token,
          error: null,
          ...(message.spectating === true ? { spectating: true } : {}),
        });
        break;
      case 'lobby':
        if (this.#state.stage === 'lobby') {
          this.#set({ ...this.#state, lobby: message.lobby, error: null });
        }
        break;
      case 'welcome': {
        const lobby = this.#state.stage === 'lobby' ? this.#state.lobby : null;
        // What comes between now and the game taking the line is kept for it.
        const early: ServerMessage[] = [];
        link.onMessage = (later) => early.push(later);
        link.onClose = () => undefined;
        this.#link = null;
        this.#set({ stage: 'playing' });
        this.#listener.onWelcome(link, message, early, lobby);
        break;
      }
      case 'error':
        // In the lobby a refusal is shown and the lobby stays. Before it, the try is over.
        if (this.#state.stage === 'lobby') {
          this.#set({ ...this.#state, error: reasonInWords(message.reason) });
        } else {
          this.#fail(message.reason);
        }
        break;
      default:
        break;
    }
  }
}
