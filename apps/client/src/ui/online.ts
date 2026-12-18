/**
 * What the "Play online" window shows: the Warden's name, the code being
 * typed, and the lobby of a match with its seats.
 */
import {
  MATCH_CODE_LENGTH,
  MS_PER_MINUTE,
  matchTimingsFor,
  renownTargetFor,
  type LobbyView,
  type SeatKind,
} from '@shattersky/protocol';
import type { LobbyState } from '../game/lobby.ts';
import { reasonInWords } from '../game/reasons.ts';
import type { ServerStatus } from '../game/server-status.ts';

/** One seat of the lobby. */
export interface OnlineSeatModel {
  readonly seat: number;
  /** The side in a team match, 1 or 2. Null where every Warden plays for themselves. */
  readonly side: number | null;
  readonly kind: SeatKind;
  /** The Warden's name, or what an empty seat is waiting for. */
  readonly name: string;
  readonly you: boolean;
  /** True for the Warden who made the match and starts it. */
  readonly host: boolean;
  /** True for a person whose line to the server is down. */
  readonly away: boolean;
  /** True for an empty seat the player can move to. */
  readonly canTake: boolean;
  /** True when signed in with a verified Warden account. Omitted otherwise. */
  readonly verified?: boolean;
}

export interface OnlineLobbyModel {
  readonly code: string;
  /** The kind of match, such as "Duel". */
  readonly title: string;
  /** Human-readable time limit and Renown victory goal for the lobby. */
  readonly rulesSummary: string;
  readonly seats: readonly OnlineSeatModel[];
  /** True when the player made the match, and so starts it. */
  readonly host: boolean;
  /** True when this lobby was opened for quick-match matchmaking. Omitted otherwise. */
  readonly quickMatch?: boolean;
  /** What the lobby is waiting for, in a sentence. */
  readonly waiting: string;
  /** An address that brings a friend straight to this match. Null where the page has none. */
  readonly link: string | null;
  /** Shareable `?spectate=CODE` address for live read-only spectators. */
  readonly spectateLink?: string | null;
  /** Live count of connected spectators in this lobby. Omitted when 0. */
  readonly spectators?: number;
  /** True when the local client is connected to this lobby as a read-only spectator. */
  readonly spectating?: boolean;
  /** Starting stage (1..5) for 2P Co-op Sky-Expedition lobbies. */
  readonly expeditionStage?: number;
}

export interface OnlineModel {
  /** False when the game knows no match server to call. */
  readonly available: boolean;
  /** True while the lobby is the stand-in inside the page, with no server and no other people. */
  readonly standIn: boolean;
  readonly name: string;
  /** The code as typed so far. */
  readonly code: string;
  /** True when the code is whole. */
  readonly canJoin: boolean;
  /** True while the server has been asked and has not answered. */
  readonly busy: boolean;
  /** Why the last try failed, or what the server last refused. */
  readonly error: string | null;
  /** The lobby the player is seated in. Null before one. */
  readonly lobby: OnlineLobbyModel | null;
  /** The code of a match the player holds a seat in and can go back to. Null with none. */
  readonly comeBack: string | null;
  /** True when the Warden has a saved stronghold blueprint ready to use in matches. */
  readonly hasBlueprint?: boolean;
  /**
   * How the match server is, in a sentence, before a match is made. `bad` is
   * true when no match can be made as things are. Null when there is nothing
   * to say.
   */
  readonly server: { readonly text: string; readonly bad: boolean } | null;
}

/** What is known of the match server, as the window says it. */
export function serverLine(status: ServerStatus): OnlineModel['server'] {
  switch (status.state) {
    case 'unknown':
      return null;
    case 'asking':
      return { text: 'Waking the match server. That takes a few seconds.', bad: false };
    case 'updating':
      return { text: reasonInWords('wrongVersion'), bad: true };
    case 'silent':
      return {
        text: 'The match server has not answered yet. Making a match tries again.',
        bad: false,
      };
    case 'up': {
      if (status.players === 0) {
        return { text: 'The match server is awake. Nobody is playing right now.', bad: false };
      }
      const wardens = status.players === 1 ? '1 Warden is' : `${status.players} Wardens are`;
      const matches = status.matches === 1 ? '1 match' : `${status.matches} matches`;
      return { text: `The match server is awake. ${wardens} playing, in ${matches}.`, bad: false };
    }
  }
}

/** The kind of match a lobby is for, in words. */
export function lobbyTitle(lobby: LobbyView): string {
  if (lobby.mode === 'teams') return 'Team match, two against two';
  if (lobby.mode === 'freeForAll') return `Free-for-all, ${lobby.seats.length} Wardens`;
  if (lobby.mode === 'expedition') {
    return lobby.expeditionStage !== undefined
      ? `2P Co-op Sky-Expedition · Stage ${lobby.expeditionStage}/5`
      : '2P Co-op Sky-Expedition';
  }
  return 'Duel';
}

function seatName(kind: SeatKind, name: string | null): string {
  if (kind === 'open') return 'Open seat';
  if (name !== null && name !== '') return name;
  return kind === 'bot' ? 'A Warden of the server' : 'Warden';
}

/** Derives a `?spectate=CODE` share URL from a `?join=CODE` invite URL when no explicit builder is provided. */
export function deriveSpectateLink(inviteLink: string | null): string | null {
  if (inviteLink === null || inviteLink === '') return null;
  try {
    const url = new URL(inviteLink);
    const code =
      url.searchParams.get('join') ?? url.searchParams.get('match') ?? url.searchParams.get('code');
    if (code === null || code === '') return null;
    url.searchParams.delete('join');
    url.searchParams.delete('match');
    url.searchParams.delete('code');
    url.searchParams.set('spectate', code);
    return url.toString();
  } catch {
    return inviteLink.replace(/([?&])(join|match|code)=/, '$1spectate=');
  }
}

/** What the lobby is waiting for, as the player in `seat` is told. */
export function waitingLine(lobby: LobbyView, seat: number, spectating = false): string {
  if (spectating) {
    return 'Spectating this lobby. The match view opens automatically once the host begins.';
  }
  const open = lobby.seats.filter((entry) => entry.kind === 'open').length;
  if (lobby.quickMatch === true) {
    if (open === 0) return 'Match found. Starting now.';
    return open === 1
      ? 'Searching for 1 more Warden — starting shortly even if nobody else joins.'
      : `Searching for ${open} more Wardens — starting shortly even if nobody else joins.`;
  }
  if (lobby.host === seat) {
    if (open === 0) return 'Everyone is here. Start the match when you are ready.';
    // The match server plays a seat nobody took, so the match can start at any time.
    return open === 1
      ? 'Give the code to the Warden you want to play. One seat is open: start now and the match server plays it.'
      : `Give the code to the Wardens you want to play. ${open} seats are open: start now and the match server plays them.`;
  }
  const host = lobby.seats.find((entry) => entry.seat === lobby.host);
  const name = host === undefined ? 'the host' : seatName(host.kind, host.name);
  return `Waiting for ${name} to start the match.`;
}

export interface OnlineExtras {
  readonly available: boolean;
  readonly standIn: boolean;
  readonly name: string;
  readonly code: string;
  /** What a friend opens to join, given the code. Null where the page has no address to give. */
  readonly linkFor: ((code: string) => string) | null;
  /** Optional custom builder for `?spectate=CODE` share URLs. Falls back to deriving from `linkFor`. */
  readonly spectateLinkFor?: ((code: string) => string) | null;
  /** The code of a match the player holds a seat in. */
  readonly saved: string | null;
  /** True when the Warden has a saved stronghold blueprint. */
  readonly hasBlueprint?: boolean;
  /** What is known of the match server. */
  readonly server: ServerStatus;
}

/** The window's model, from where the lobby stands. */
export function onlineOf(state: LobbyState, extras: OnlineExtras): OnlineModel {
  let lobby: OnlineLobbyModel | null = null;
  if (state.stage === 'lobby') {
    const view = state.lobby;
    const teams = view.mode === 'teams';
    const spectating = state.spectating === true;
    const timings = matchTimingsFor(view.length, view.durationMs);
    const totalMs = timings.foundingMs + timings.openWarMs + timings.starfallMs;
    const minutes = Math.round(totalMs / MS_PER_MINUTE);
    const goal = renownTargetFor(view.mode, totalMs);
    const rulesSummary =
      view.mode === 'expedition'
        ? '2-Player Co-op · 5 escalating Boss Titan stages & Relic drafts'
        : goal === null
          ? `${minutes} min time limit`
          : `${minutes} min time limit · First to ${goal} Renown wins early`;
    const inviteLink = extras.linkFor === null ? null : extras.linkFor(view.code);
    const spectateLink =
      extras.spectateLinkFor !== undefined
        ? extras.spectateLinkFor === null
          ? null
          : extras.spectateLinkFor(view.code)
        : deriveSpectateLink(inviteLink);
    lobby = {
      code: view.code,
      title: lobbyTitle(view),
      rulesSummary,
      host: !spectating && view.host === state.seat,
      ...(view.quickMatch === true ? { quickMatch: true } : {}),
      waiting: waitingLine(view, state.seat, spectating),
      link: inviteLink,
      ...(spectateLink !== null && spectateLink !== '' ? { spectateLink } : {}),
      ...(view.spectators !== undefined && view.spectators > 0
        ? { spectators: view.spectators }
        : {}),
      ...(spectating ? { spectating: true } : {}),
      ...(view.mode === 'expedition' && view.expeditionStage !== undefined
        ? { expeditionStage: view.expeditionStage }
        : {}),
      seats: view.seats.map((entry) => ({
        seat: entry.seat,
        side: teams ? entry.team + 1 : null,
        kind: entry.kind,
        name: seatName(entry.kind, entry.name),
        you: !spectating && entry.seat === state.seat,
        host: entry.seat === view.host,
        away: entry.kind === 'human' && !entry.connected,
        canTake: !spectating && entry.kind === 'open',
        ...(entry.verified === true ? { verified: true } : {}),
      })),
    };
  }
  return {
    available: extras.available,
    standIn: extras.standIn,
    name: extras.name,
    code: extras.code,
    canJoin: extras.code.length === MATCH_CODE_LENGTH,
    busy: state.stage === 'connecting',
    error: state.stage === 'idle' || state.stage === 'lobby' ? state.error : null,
    lobby,
    // In the lobby the seat on offer is the one the player sits in.
    comeBack: state.stage === 'idle' ? extras.saved : null,
    ...(extras.hasBlueprint === true ? { hasBlueprint: true } : {}),
    // Said at the door only: in a lobby the server has plainly answered.
    server: state.stage === 'idle' ? serverLine(extras.server) : null,
  };
}
