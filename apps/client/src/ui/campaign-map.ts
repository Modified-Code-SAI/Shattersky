/**
 * Pure constellation map geometry, route curve generation, and mission selection
 * helpers for the Sky-Conquest Archipelago map (F26).
 */
import { BOSS_CALLOUTS } from '../audio/callouts.ts';
import {
  isMissionUnlocked,
  type CampaignMission,
  type CampaignProgress,
} from '../game/campaign.ts';
import type { BiomeId } from '../render/biomes.ts';

export const MAP_VIEWBOX_WIDTH = 600;
export const MAP_VIEWBOX_HEIGHT = 210;

export type NodeStatus = 'cleared' | 'available' | 'locked';

export interface PointPct {
  readonly x: number;
  readonly y: number;
}

export interface ConstellationNode {
  readonly mission: CampaignMission;
  readonly xPct: number;
  readonly yPct: number;
  readonly svgX: number;
  readonly svgY: number;
  readonly earned: number;
  readonly unlocked: boolean;
  readonly status: NodeStatus;
  readonly ariaLabel: string;
}

export interface ConstellationRoute {
  readonly id: string;
  readonly pathD: string;
  readonly state: NodeStatus;
}

export interface StarSpec {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly opacity: number;
}

export interface ConstellationLayout {
  readonly nodes: readonly ConstellationNode[];
  readonly routes: readonly ConstellationRoute[];
  readonly stars: readonly StarSpec[];
}

/**
 * Distinct, balanced 5-island constellation silhouettes per biome, kept inside
 * `[11..89]%` X and `[26..74]%` Y so overlay node buttons and labels never clip.
 */
const BIOME_COORDS: Readonly<Record<BiomeId, readonly PointPct[]>> = {
  highmeadow: [
    { x: 11, y: 62 },
    { x: 30, y: 34 },
    { x: 50, y: 64 },
    { x: 70, y: 36 },
    { x: 89, y: 54 },
  ],
  suncrest: [
    { x: 11, y: 38 },
    { x: 30, y: 68 },
    { x: 50, y: 36 },
    { x: 70, y: 66 },
    { x: 89, y: 44 },
  ],
  frostspire: [
    { x: 11, y: 66 },
    { x: 29, y: 44 },
    { x: 50, y: 28 },
    { x: 71, y: 58 },
    { x: 89, y: 36 },
  ],
  stormpeak: [
    { x: 11, y: 54 },
    { x: 30, y: 28 },
    { x: 50, y: 58 },
    { x: 70, y: 30 },
    { x: 89, y: 62 },
  ],
};

const FALLBACK_COORDS: readonly PointPct[] = BIOME_COORDS.highmeadow;

function biomeStars(biome: BiomeId): readonly StarSpec[] {
  const seedBase =
    biome === 'highmeadow' ? 17 : biome === 'suncrest' ? 41 : biome === 'frostspire' ? 73 : 109;
  const stars: StarSpec[] = [];
  for (let i = 0; i < 22; i += 1) {
    const h1 = ((i + 1) * 97 + seedBase * 31) % 576;
    const h2 = ((i + 3) * 53 + seedBase * 19) % 186;
    const r = 0.8 + ((i + seedBase) % 3) * 0.45;
    const opacity = 0.25 + ((i * 7 + seedBase) % 5) * 0.12;
    stars.push({
      x: 12 + h1,
      y: 12 + h2,
      r: Number(r.toFixed(2)),
      opacity: Number(opacity.toFixed(2)),
    });
  }
  return stars;
}

/** Builds a graceful quadratic Bezier SVG path connecting two island nodes. */
export function curvedRoutePath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  bendSign: 1 | -1,
): string {
  const midX = (fromX + toX) * 0.5;
  const midY = (fromY + toY) * 0.5;
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy) || 1;
  const lift = Math.min(28, len * 0.22) * bendSign;
  const ctrlX = midX - (dy / len) * lift;
  const ctrlY = midY + (dx / len) * lift;
  return `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${toX.toFixed(1)} ${toY.toFixed(1)}`;
}

/**
 * Computes all constellation nodes, glowing curved sky-routes, and decorative stars
 * for one biome region in `CampaignMap.tsx`.
 */
export function buildConstellationLayout(
  biome: BiomeId,
  missions: readonly CampaignMission[],
  progress: CampaignProgress,
): ConstellationLayout {
  const coords = BIOME_COORDS[biome] ?? FALLBACK_COORDS;
  const nodes: ConstellationNode[] = missions.map((mission, index) => {
    const point = coords[index] ?? {
      x: Math.round(12 + (index / Math.max(1, missions.length - 1)) * 76),
      y: 50,
    };
    const unlocked = isMissionUnlocked(mission.id, progress);
    const earned = Math.max(0, Math.min(3, Math.floor(progress.stars[mission.id] ?? 0)));
    const status: NodeStatus = !unlocked ? 'locked' : earned > 0 ? 'cleared' : 'available';
    const roleTag = mission.isBoss ? 'Boss Fortress' : `Island ${mission.index}`;
    const stateLabel =
      status === 'locked'
        ? 'Locked, inspect briefing'
        : status === 'cleared'
          ? `Cleared, ${earned} of 3 Sigils`
          : 'Unlocked, ready to assault';
    return {
      mission,
      xPct: point.x,
      yPct: point.y,
      svgX: (point.x / 100) * MAP_VIEWBOX_WIDTH,
      svgY: (point.y / 100) * MAP_VIEWBOX_HEIGHT,
      earned,
      unlocked,
      status,
      ariaLabel: `${roleTag}: ${mission.name}, commanded by ${mission.commander}. ${stateLabel}.`,
    };
  });

  const routes: ConstellationRoute[] = [];
  for (let i = 0; i < nodes.length - 1; i += 1) {
    const from = nodes[i];
    const to = nodes[i + 1];
    if (from === undefined || to === undefined) continue;
    const state: NodeStatus =
      from.status === 'cleared' && to.status === 'cleared'
        ? 'cleared'
        : to.unlocked
          ? 'available'
          : 'locked';
    routes.push({
      id: `${from.mission.id}-${to.mission.id}`,
      pathD: curvedRoutePath(from.svgX, from.svgY, to.svgX, to.svgY, i % 2 === 0 ? -1 : 1),
      state,
    });
  }

  return {
    nodes,
    routes,
    stars: biomeStars(biome),
  };
}

/**
 * Picks the best default mission to highlight when opening a biome tab:
 * first unlocked uncleared island, else the furthest unlocked island, else first island.
 */
export function defaultSelectedMissionId(
  missions: readonly CampaignMission[],
  progress: CampaignProgress,
): string {
  const nextUncleared = missions.find(
    (mission) => isMissionUnlocked(mission.id, progress) && (progress.stars[mission.id] ?? 0) === 0,
  );
  if (nextUncleared !== undefined) return nextUncleared.id;
  for (let i = missions.length - 1; i >= 0; i -= 1) {
    const mission = missions[i];
    if (mission !== undefined && isMissionUnlocked(mission.id, progress)) {
      return mission.id;
    }
  }
  return missions[0]?.id ?? 'hm-1';
}

/** Returns the Boss commander's opening taunt quote for Boss Fortresses, else null. */
export function briefingCommanderQuote(mission: CampaignMission): string | null {
  if (mission.bossId === undefined || mission.bossId === null) return null;
  return BOSS_CALLOUTS[mission.bossId]?.intro ?? null;
}
