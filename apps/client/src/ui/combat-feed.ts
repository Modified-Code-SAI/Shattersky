/**
 * Pure clamping and tone helpers for the Compact Tactical Combat Feed (F25).
 */
import type { CombatFeedItem, CombatFeedTone } from './model.ts';

/** Hard ceiling matching `MAX_FEED_ITEMS` in `game.ts` and the E2E contract (`<= 3`). */
export const MAX_VISIBLE_FEED = 3;

/**
 * Clamps combat feed entries to the most recent `MAX_VISIBLE_FEED` unique non-empty items.
 */
export function visibleCombatFeed(
  items: readonly CombatFeedItem[],
  limit: number = MAX_VISIBLE_FEED,
): readonly CombatFeedItem[] {
  const cap = Math.max(0, Math.min(MAX_VISIBLE_FEED, Math.floor(limit)));
  if (cap === 0 || items.length === 0) return [];
  const seen = new Set<number>();
  const filtered: CombatFeedItem[] = [];
  for (const item of items) {
    if (item.text.trim().length === 0 || seen.has(item.id)) continue;
    seen.add(item.id);
    filtered.push(item);
  }
  return filtered.length <= cap ? filtered : filtered.slice(filtered.length - cap);
}

/** CSS modifier class for each combat feed tone. */
export function feedToneClass(tone: CombatFeedTone): string {
  return `feed-tone-${tone}`;
}
