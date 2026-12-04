/**
 * A Warden's live multiplayer standings, written by the match server to
 * `standings/{uid}` and read by the client when signed in.
 */

export interface LiveStandings {
  readonly rating: number;
  readonly league: string;
  readonly matches: number;
  readonly won: number;
  readonly renown: number;
}

export const DEFAULT_LIVE_RATING = 1200;
const MAX_RATING = 10_000;
const MAX_COUNT = 1_000_000_000;

/** Names the sky league that corresponds to a rating. */
export function leagueForRating(rating: number): string {
  if (rating < 1100) return 'Copper';
  if (rating < 1300) return 'Silver';
  if (rating < 1500) return 'Starsteel';
  if (rating < 1750) return 'Sunstone';
  return 'Astral';
}

function safeWhole(value: unknown, cap: number): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
  return Math.min(value, cap);
}

/**
 * Sanitises a standings document read from the online service. Returns null
 * when the document does not exist or holds no usable rating or match count.
 */
export function sanitiseStandings(saved: unknown): LiveStandings | null {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return null;
  const fields = saved as Record<string, unknown>;
  const rating = safeWhole(fields.rating, MAX_RATING);
  const matches = safeWhole(fields.matches, MAX_COUNT);
  if (rating === null && matches === null) return null;
  const cleanRating = rating ?? DEFAULT_LIVE_RATING;
  const cleanMatches = matches ?? 0;
  const rawWon = safeWhole(fields.won, MAX_COUNT) ?? 0;
  const won = Math.min(rawWon, cleanMatches);
  const renown = safeWhole(fields.renown, MAX_COUNT) ?? 0;
  const rawLeague = typeof fields.league === 'string' ? fields.league.trim().slice(0, 24) : '';
  const league = rawLeague === '' ? leagueForRating(cleanRating) : rawLeague;
  return { rating: cleanRating, league, matches: cleanMatches, won, renown };
}
