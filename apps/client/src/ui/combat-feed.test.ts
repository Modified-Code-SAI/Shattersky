import { describe, expect, it } from 'vitest';
import type { CombatFeedItem } from './model.ts';
import { MAX_VISIBLE_FEED, feedToneClass, visibleCombatFeed } from './combat-feed.ts';

describe('combat-feed', () => {
  it('clamps items to the latest 3 unique non-empty entries', () => {
    const items: CombatFeedItem[] = [
      { id: 1, text: 'First hit', tone: 'kill', icon: '✦' },
      { id: 2, text: 'Second hit', tone: 'power', icon: '✧' },
      { id: 2, text: 'Duplicate id', tone: 'power', icon: '✧' },
      { id: 3, text: '   ', tone: 'loot', icon: '◆' },
      { id: 4, text: 'Breach Sigil earned', tone: 'sigil', icon: '★' },
      { id: 5, text: 'Titanform unleashed', tone: 'alert', icon: '!' },
    ];
    const shown = visibleCombatFeed(items);
    expect(shown).toHaveLength(MAX_VISIBLE_FEED);
    expect(shown.map((entry) => entry.id)).toEqual([2, 4, 5]);
  });

  it('returns empty array for empty input or zero limit', () => {
    expect(visibleCombatFeed([])).toEqual([]);
    expect(visibleCombatFeed([{ id: 1, text: 'One', tone: 'kill', icon: '✦' }], 0)).toEqual([]);
  });

  it('maps each tone to its CSS modifier class', () => {
    expect(feedToneClass('kill')).toBe('feed-tone-kill');
    expect(feedToneClass('power')).toBe('feed-tone-power');
    expect(feedToneClass('sigil')).toBe('feed-tone-sigil');
    expect(feedToneClass('loot')).toBe('feed-tone-loot');
    expect(feedToneClass('alert')).toBe('feed-tone-alert');
  });
});
