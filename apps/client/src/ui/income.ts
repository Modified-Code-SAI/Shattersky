/**
 * Live per-minute resource income calculation and local match simulation speed
 * controls (`1x`, `1.5x`, `2x`). Pure functions with zero browser dependencies.
 */
import type { DataIndex } from '@shattersky/data';
import type { WorldView } from '@shattersky/protocol';

export interface ResourceIncome {
  readonly skystone: number;
  readonly aether: number;
  readonly starshards: number;
}

export const SIM_SPEEDS = [1, 1.5, 2, 0.5] as const;

export type SimSpeed = (typeof SIM_SPEEDS)[number];

/** Cycles local match simulation speed: 1x -> 1.5x -> 2x -> 0.5x -> 1x. */
export function nextSimSpeed(current: SimSpeed): SimSpeed {
  const index = SIM_SPEEDS.indexOf(current);
  return SIM_SPEEDS[(index + 1) % SIM_SPEEDS.length] ?? 1;
}

/**
 * Sums the per-minute resource generation of every active producing structure
 * owned by `playerId` (Quarries, Aether Wells, Starheart Starshard trickle).
 */
export function incomePerMinute(
  world: WorldView,
  playerId: number,
  data: DataIndex,
): ResourceIncome {
  let skystone = 0;
  let aether = 0;
  let starshards = 0;

  for (const structure of world.structures) {
    if (structure.owner !== playerId || structure.state !== 'active') continue;
    const def = data.structure(structure.type);
    if (def?.produces === undefined) continue;
    const levelIndex = Math.max(0, Math.min(def.levels.length - 1, structure.level - 1));
    const rate = def.levels[levelIndex]?.producedPerMinute ?? 0;
    if (rate <= 0) continue;
    if (def.produces === 'skystone') skystone += rate;
    else if (def.produces === 'aether') aether += rate;
    else if (def.produces === 'starshards') starshards += rate;
  }

  return { skystone, aether, starshards };
}
