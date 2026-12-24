/**
 * Interactive SVG Sky-Conquest Constellation Map (F26).
 *
 * Decorative starfield, nebula tint, and curved sky-routes render in an
 * `aria-hidden="true"` inline SVG layer, while the 5 island nodes are native
 * keyboard-focusable `<button type="button">` overlays so locked islands remain
 * inspectable and Modal Tab/Shift+Tab focus traps work cleanly.
 */
import { useId } from 'preact/hooks';
import type { CampaignMission, CampaignProgress } from '../game/campaign.ts';
import type { BiomeProfile } from '../render/biomes.ts';
import { MAP_VIEWBOX_HEIGHT, MAP_VIEWBOX_WIDTH, buildConstellationLayout } from './campaign-map.ts';
import { LockIcon } from './Icons.tsx';

const STAR_SLOTS = [1, 2, 3] as const;

/** Gilded crown emblem for Boss Fortress nodes (decorative, aria-hidden). */
function BossCrownIcon() {
  return (
    <svg class="node-crown" viewBox="0 0 24 18" aria-hidden="true" focusable="false">
      <path
        d="M2.5 14.5L4 5.5L8.8 9.2L12 3L15.2 9.2L20 5.5L21.5 14.5Z"
        fill="#f4cd78"
        stroke="#fff3d2"
        stroke-width="1.2"
        stroke-linejoin="round"
      />
      <rect x="3.5" y="14.5" width="17" height="2" rx="1" fill="#d8a245" />
    </svg>
  );
}

export function CampaignMap({
  biome,
  missions,
  progress,
  heroicStars,
  mythicStars,
  selectedId,
  onSelect,
}: {
  biome: BiomeProfile;
  missions: readonly CampaignMission[];
  progress: CampaignProgress;
  heroicStars?: Readonly<Record<string, number>>;
  mythicStars?: Readonly<Record<string, number>>;
  selectedId: string;
  onSelect: (missionId: string) => void;
}) {
  const uid = useId();
  const layout = buildConstellationLayout(biome.id, missions, progress);
  const nebulaId = `map-nebula-${uid}`;
  const routeGlowId = `map-route-${uid}`;

  return (
    <div
      class="campaign-map"
      data-testid="campaign-map"
      data-biome={biome.id}
      style={{ '--biome-accent': biome.accentHex }}
    >
      <svg
        class="campaign-map-svg"
        viewBox={`0 0 ${MAP_VIEWBOX_WIDTH} ${MAP_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={nebulaId} cx="50%" cy="48%" r="58%">
            <stop offset="0%" stop-color={biome.accentHex} stop-opacity="0.24" />
            <stop offset="55%" stop-color={biome.accentHex} stop-opacity="0.08" />
            <stop offset="100%" stop-color="#0b1019" stop-opacity="0" />
          </radialGradient>
          <linearGradient id={routeGlowId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#f4cd78" stop-opacity="0.95" />
            <stop offset="100%" stop-color={biome.accentHex} stop-opacity="0.95" />
          </linearGradient>
        </defs>
        <rect
          x="0"
          y="0"
          width={MAP_VIEWBOX_WIDTH}
          height={MAP_VIEWBOX_HEIGHT}
          fill={`url(#${nebulaId})`}
        />
        <ellipse
          cx={MAP_VIEWBOX_WIDTH / 2}
          cy={MAP_VIEWBOX_HEIGHT / 2}
          rx="255"
          ry="82"
          fill="none"
          stroke="#e8c882"
          stroke-opacity="0.1"
          stroke-width="1"
          stroke-dasharray="4 6"
        />
        {layout.stars.map((star, idx) => (
          <circle
            key={idx}
            cx={star.x}
            cy={star.y}
            r={star.r}
            fill="#fff4d2"
            fill-opacity={star.opacity}
          />
        ))}
        {layout.routes.map((route) => (
          <g key={route.id}>
            {route.state !== 'locked' ? (
              <path
                d={route.pathD}
                fill="none"
                stroke={`url(#${routeGlowId})`}
                stroke-width={route.state === 'cleared' ? '4.5' : '3'}
                stroke-opacity="0.22"
                stroke-linecap="round"
              />
            ) : null}
            <path
              d={route.pathD}
              fill="none"
              stroke={
                route.state === 'cleared'
                  ? `url(#${routeGlowId})`
                  : route.state === 'available'
                    ? '#f4cd78'
                    : '#9eb0c8'
              }
              stroke-width={route.state === 'cleared' ? '2.2' : '1.6'}
              stroke-opacity={
                route.state === 'cleared' ? '0.92' : route.state === 'available' ? '0.72' : '0.32'
              }
              stroke-dasharray={route.state === 'cleared' ? undefined : '6 5'}
              stroke-linecap="round"
            />
          </g>
        ))}
        {layout.nodes.map((node) => (
          <circle
            key={`halo-${node.mission.id}`}
            cx={node.svgX}
            cy={node.svgY}
            r={node.mission.isBoss ? 24 : 18}
            fill={biome.accentHex}
            fill-opacity={node.mission.id === selectedId ? '0.24' : node.unlocked ? '0.12' : '0.04'}
          />
        ))}
      </svg>

      <div class="campaign-map-nodes" role="group" aria-label={`${biome.name} islands`}>
        {layout.nodes.map((node) => {
          const selected = node.mission.id === selectedId;
          const mythic = (mythicStars?.[node.mission.id] ?? 0) > 0;
          const heroic = (heroicStars?.[node.mission.id] ?? 0) > 0;
          const masteryClass = mythic ? ' tier-mythic' : heroic ? ' tier-heroic' : '';
          return (
            <button
              key={node.mission.id}
              type="button"
              class={`campaign-node status-${node.status}${node.mission.isBoss ? ' boss' : ''}${masteryClass}${selected ? ' selected' : ''}`}
              style={{ left: `${node.xPct}%`, top: `${node.yPct}%` }}
              aria-pressed={selected}
              aria-label={
                mythic
                  ? `${node.ariaLabel} (Mythic Mastered)`
                  : heroic
                    ? `${node.ariaLabel} (Heroic Mastered)`
                    : node.ariaLabel
              }
              onClick={() => onSelect(node.mission.id)}
              data-testid={`campaign-node-${node.mission.id}`}
            >
              <span class="campaign-node-disc" aria-hidden="true">
                {node.mission.isBoss ? (
                  <BossCrownIcon />
                ) : (
                  <span class="campaign-node-num">{node.mission.index}</span>
                )}
                {mythic ? (
                  <span class="campaign-node-mastery mythic" title="Mythic Cleared">
                    ✦
                  </span>
                ) : heroic ? (
                  <span class="campaign-node-mastery heroic" title="Heroic Cleared">
                    ◆
                  </span>
                ) : null}
              </span>
              <span class="campaign-node-stars" aria-hidden="true">
                {STAR_SLOTS.map((slot) => (
                  <span key={slot} class={slot <= node.earned ? 'star lit' : 'star'}>
                    ★
                  </span>
                ))}
              </span>
              <span class="campaign-node-label">
                {node.status === 'locked' ? <LockIcon /> : null}
                {node.mission.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
