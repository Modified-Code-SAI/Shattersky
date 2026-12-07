/**
 * The match a live game starts from.
 *
 * Every match starts fair: each Warden gets exactly what the skirmish gives
 * its player. That is a Starheart, a Muster Field, a Sky Dock, a Paragon
 * Sanctum, Orrin Vale and the means to build. Nobody starts with a stronghold
 * the others lack.
 */
import {
  MAX_PLAYERS,
  type MatchLength,
  type MatchSetup,
  type OnlineMode,
  type PlayerSetup,
  type TeamId,
} from '@shattersky/protocol';
import { createSkirmishSetup } from '@shattersky/sim';

/** True when a match of this mode can have this many seats. */
export function seatsAllowed(mode: OnlineMode, seats: number): boolean {
  if (!Number.isSafeInteger(seats)) return false;
  if (mode === 'duel') return seats === 2;
  if (mode === 'teams') return seats === MAX_PLAYERS;
  return seats >= 2 && seats <= MAX_PLAYERS;
}

/**
 * The team a seat plays for. In a team match the first two seats play the
 * last two. Everywhere else each Warden is their own team.
 */
export function teamOf(mode: OnlineMode, seat: number): TeamId {
  if (mode === 'teams') return seat < 2 ? 0 : 1;
  return seat;
}

export interface OnlineSetupOptions {
  readonly mode: OnlineMode;
  /** How many Wardens play. */
  readonly seats: number;
  readonly length: MatchLength;
  /** Optional custom match time limit in milliseconds (3–60 min). */
  readonly durationMs?: number;
  /** A whole number from 0 to 4294967295. */
  readonly seed: number;
}

/** Builds the setup of a live match: the same start for every seat. */
export function createOnlineSetup(options: OnlineSetupOptions): MatchSetup {
  if (!seatsAllowed(options.mode, options.seats)) {
    throw new Error(`A ${options.mode} match cannot have ${options.seats} seats.`);
  }
  const start = createSkirmishSetup(options.seed).players[0];
  if (start === undefined) throw new Error('The skirmish has no first Warden to copy.');
  const players: PlayerSetup[] = [];
  for (let seat = 0; seat < options.seats; seat++) {
    players.push({ ...structuredClone(start), team: teamOf(options.mode, seat) });
  }
  return {
    seed: options.seed,
    mode: options.mode,
    length: options.length,
    ...(options.durationMs === undefined ? {} : { durationMs: options.durationMs }),
    players,
    openingRaids: [],
  };
}
