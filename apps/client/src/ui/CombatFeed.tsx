/**
 * Compact 3-line top-right tactical combat feed during active raids & aid (F25).
 * Strictly `pointer-events: none` and bounded to <= 3 live entries.
 */
import { feedToneClass, visibleCombatFeed } from './combat-feed.ts';
import type { CombatFeedItem } from './model.ts';

export function CombatFeed({ items }: { items: readonly CombatFeedItem[] }) {
  const shown = visibleCombatFeed(items);
  if (shown.length === 0) return null;
  return (
    <aside
      class="combat-feed"
      data-testid="combat-feed"
      aria-label="Tactical combat feed"
      aria-live="polite"
    >
      <ul class="combat-feed-list">
        {shown.map((item) => (
          <li key={item.id} class={`combat-feed-item ${feedToneClass(item.tone)}`}>
            <span class="combat-feed-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span class="combat-feed-text">{item.text}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
