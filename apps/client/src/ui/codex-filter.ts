/**
 * Pure filtering helpers and complete Invocation descriptions for the Field Codex.
 */

export const INVOCATION_NOTES: Readonly<Record<string, string>> = {
  starstrike:
    'Calls down a blazing meteor shard that blasts structures and knocks troops back in a wide crater.',
  mendingLight:
    'Bathes an area in golden light, steadily healing your ground squads inside for the duration.',
  battleHymn:
    'Inspires nearby allied troops inside the ring, boosting both their attack damage and movement speed.',
  stasis:
    'Freezes enemy stronghold defenses inside the target zone, halting their fire for 4 seconds.',
  tremor:
    'Shakes the island bedrock, ripping away a massive share of remaining structure health and shattering walls.',
  lightstep:
    'Lowers gravity in a zone so your ground troops can bound cleanly over stronghold walls.',
  veil: 'Shrouds your squads inside the ring in shimmering mist, hiding them from every defense tower.',
  gust: 'Sends a directional gale across the island, repeatedly shoving units along its wind corridor.',
};

export const WARDEN_NOTES: Readonly<Record<string, string>> = {
  mend: 'Repairs a chosen structure on your island by 40% over 5 seconds while under raid.',
  ward: 'Wraps one stronghold structure in aegis light so it takes no damage for 4 seconds.',
  thunderclap:
    'Strikes a spot on your island with thunder, stunning nearby raiders for 1.5 seconds.',
};

/** Normalizes a search string into lowercase whitespace-separated tokens. */
export function queryTokens(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

/** True when every token in `query` appears across the provided searchable text fields. */
export function matchesCodexQuery(
  fields: readonly (string | null | undefined)[],
  query: string,
): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const haystack = fields
    .filter((value): value is string => value !== null && value !== undefined && value.length > 0)
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** True when an entry's unlock tier matches the chosen tier filter (or no filter is active). */
export function matchesCodexTier(tier: number | null, selectedTier: number | null): boolean {
  if (selectedTier === null) return true;
  return tier === selectedTier;
}
