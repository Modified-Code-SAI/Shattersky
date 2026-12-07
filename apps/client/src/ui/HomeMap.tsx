/**
 * The small live map of the player's stronghold on the call home: the island
 * from above, its buildings, the raiders in red and the troops that guard it
 * in blue. See `home-map.ts`.
 */
import type { HomeMapModel } from './home-map.ts';

/** How big a unit's dot is drawn, in tiles. */
const RAIDER_DOT = 1.15;
const GUARD_DOT = 0.95;

export function HomeMap({ map }: { map: HomeMapModel }) {
  const { centreX: cx, centreY: cy } = map;
  return (
    <span class="home-map" data-testid="home-map">
      <svg
        viewBox={`${cx - map.rimRadius - 1} ${cy - map.rimRadius - 1} ${map.rimRadius * 2 + 2} ${map.rimRadius * 2 + 2}`}
        role="img"
        aria-label={`Your stronghold: ${map.raiders.length} raiders, ${map.guards.length} of your troops`}
      >
        <g transform={`rotate(${map.turn} ${cx} ${cy})`}>
          <circle class="rim" cx={cx} cy={cy} r={map.rimRadius} />
          <circle class="ground" cx={cx} cy={cy} r={map.buildRadius} />
          {map.pieces.map((piece) => (
            <rect
              key={`${piece.x},${piece.y},${piece.w},${piece.h}`}
              class={piece.wall ? `piece wall ${piece.look}` : `piece ${piece.look}`}
              x={piece.x}
              y={piece.y}
              width={piece.w}
              height={piece.h}
              rx={piece.wall ? 0 : 0.3}
            />
          ))}
          {map.guards.map((dot, index) => (
            <circle key={`g${index}`} class="guard" cx={dot.x} cy={dot.y} r={GUARD_DOT} />
          ))}
          {map.raiders.map((dot, index) => (
            <circle key={`r${index}`} class="raider" cx={dot.x} cy={dot.y} r={RAIDER_DOT} />
          ))}
        </g>
      </svg>
      <span class="legend dim">
        <span class="raider-key" data-testid="home-map-raiders">
          {map.raiders.length} {map.raiders.length === 1 ? 'raider' : 'raiders'}
        </span>
        <span class="guard-key" data-testid="home-map-guards">
          {map.guards.length} of your troops
        </span>
      </span>
    </span>
  );
}
