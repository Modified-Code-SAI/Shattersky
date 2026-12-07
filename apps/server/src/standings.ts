/**
 * Server-authoritative multiplayer standings: computes Elo ratings, sky
 * leagues, wins, and Renown earned in finished matches for verified Wardens.
 */
import type { WorldView } from '@shattersky/protocol';
import { matchStandings } from '@shattersky/sim';

export interface ServerStanding {
  readonly uid: string;
  readonly rating: number;
  readonly league: string;
  readonly matches: number;
  readonly won: number;
  readonly renown: number;
}

export const DEFAULT_SERVER_RATING = 1200;
const MIN_RATING = 100;
const BASE_K = 32;
const MAX_RECORDS = 50_000;

export function serverLeagueFor(rating: number): string {
  if (rating < 1100) return 'Copper';
  if (rating < 1300) return 'Silver';
  if (rating < 1500) return 'Starsteel';
  if (rating < 1750) return 'Sunstone';
  return 'Astral';
}

export class StandingsBook {
  readonly #records = new Map<string, ServerStanding>();
  readonly #onUpdate: ((uid: string, standing: ServerStanding) => void) | null;

  constructor(
    initial: Readonly<Record<string, ServerStanding>> = {},
    onUpdate?: (uid: string, standing: ServerStanding) => void,
  ) {
    for (const [uid, standing] of Object.entries(initial)) {
      this.#records.set(uid, standing);
    }
    this.#onUpdate = onUpdate ?? null;
  }

  get(uid: string): ServerStanding | undefined {
    return this.#records.get(uid);
  }

  /**
   * Records a finished match for every verified human seat in `uidBySeat`
   * (`seat -> uid`). Unverified guests and bots contribute baseline team
   * strength (`1200`) without receiving a persistent standing record.
   */
  recordMatch(
    world: WorldView,
    uidBySeat: ReadonlyMap<number, string>,
  ): Map<string, ServerStanding> {
    const updated = new Map<string, ServerStanding>();
    if (world.match.phase !== 'ended' || uidBySeat.size === 0) return updated;

    const teams = matchStandings(world);
    if (teams.length < 2) return updated;

    const teamRating = new Map<number, number>();
    for (const standing of teams) {
      let sum = 0;
      for (const seat of standing.players) {
        const uid = uidBySeat.get(seat);
        const current = uid === undefined ? undefined : this.#records.get(uid);
        sum += current?.rating ?? DEFAULT_SERVER_RATING;
      }
      teamRating.set(
        standing.team,
        standing.players.length > 0 ? sum / standing.players.length : DEFAULT_SERVER_RATING,
      );
    }

    const firstPlaceTeams = teams.filter((standing) => standing.place === 1).length;
    const kPerRival = BASE_K / Math.max(1, teams.length - 1);
    const seenUids = new Set<string>();

    for (const standing of teams) {
      const myTeamRating = teamRating.get(standing.team) ?? DEFAULT_SERVER_RATING;
      let delta = 0;
      for (const rival of teams) {
        if (rival.team === standing.team) continue;
        const rivalRating = teamRating.get(rival.team) ?? DEFAULT_SERVER_RATING;
        const expected = 1 / (1 + 10 ** ((rivalRating - myTeamRating) / 400));
        const actual = standing.place < rival.place ? 1 : standing.place === rival.place ? 0.5 : 0;
        delta += kPerRival * (actual - expected);
      }
      const roundedDelta = Math.round(delta);
      const outrightWin = standing.place === 1 && firstPlaceTeams === 1;

      for (const seat of standing.players) {
        const uid = uidBySeat.get(seat);
        if (uid === undefined || seenUids.has(uid)) continue;
        seenUids.add(uid);
        const previous = this.#records.get(uid) ?? {
          uid,
          rating: DEFAULT_SERVER_RATING,
          league: serverLeagueFor(DEFAULT_SERVER_RATING),
          matches: 0,
          won: 0,
          renown: 0,
        };
        const player = world.players[seat];
        const rating = Math.max(MIN_RATING, previous.rating + roundedDelta);
        const next: ServerStanding = {
          uid,
          rating,
          league: serverLeagueFor(rating),
          matches: previous.matches + 1,
          won: previous.won + (outrightWin ? 1 : 0),
          renown: previous.renown + Math.max(0, player?.renown ?? 0),
        };
        // Evict oldest entry when bounded cache is full (Map preserves insertion order).
        if (this.#records.has(uid)) this.#records.delete(uid);
        else if (this.#records.size >= MAX_RECORDS) {
          const oldest = this.#records.keys().next().value;
          if (oldest !== undefined) this.#records.delete(oldest);
        }
        this.#records.set(uid, next);
        updated.set(uid, next);
        this.#onUpdate?.(uid, next);
      }
    }

    return updated;
  }
}
