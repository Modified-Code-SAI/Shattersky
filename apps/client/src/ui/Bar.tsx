/** A thin bar that fills from left to right with a delayed trailing ghost layer. `share` runs from 0 to 1. */
export function Bar({ share }: { share: number }) {
  const pct = `${Math.max(0, Math.min(100, Math.round(share * 100)))}%`;
  return (
    <span class="bar" aria-hidden="true">
      <span class="bar-trail" style={{ width: pct }} />
      <span class="bar-fill" style={{ width: pct }} />
    </span>
  );
}
