/**
 * 4-Layer Combat Health & Progress Bar (`/design-game` Vol 05 Ch 02):
 * 1. Dark keylined track  2. Delayed ghost trail (150ms/250ms)
 * 3. Active fill  4. Optional segmented notches & CVD diagonal shield hatch.
 */
export function Bar({
  share,
  notched = false,
  shield = 0,
}: {
  share: number;
  notched?: boolean;
  shield?: number;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(share * 100)));
  const shieldPct = Math.max(0, Math.min(100 - clamped, Math.round(shield * 100)));
  const pct = `${clamped}%`;
  return (
    <span class="bar" aria-hidden="true">
      <span class="bar-trail" style={{ width: pct }} />
      <span class="bar-fill" style={{ width: pct }} />
      {shieldPct > 0 ? (
        <span class="bar-shield" style={{ left: pct, width: `${shieldPct}%` }} />
      ) : null}
      {notched ? <span class="bar-notches" /> : null}
    </span>
  );
}
