/**
 * Levels 2 to 5, by one rule.
 *
 * The balance runs tune everything at level 1. Until each higher level is
 * tuned by itself, every unit and every structure grows the same way, so a
 * raid between an army and a stronghold of the same level goes as it does at
 * level 1:
 *
 * - a tenth of the first level's hit points, damage and healing more for
 *   every level;
 * - a structure's level 2 costs what building it cost, and every level after
 *   that half as much again; a Wisp is busy half the first build time longer
 *   for every level;
 * - a squad costs the same to train at every level. Researching a level costs
 *   the Aether that fifteen points of army room of that troop cost, once for
 *   level 2, twice for level 3 and so on, and takes 30, 45, 60 and 75 seconds.
 *
 * What a level does besides (more Skystone a minute, more room in a store, a
 * skyship that is back sooner) is written out where the structure is.
 */
import {
  DATA_TICK_MS,
  type ResourceAmounts,
  type StructureLevel,
  type UnitLevel,
} from '../format.ts';

/** One level for each Ascension tier. */
const HIGHEST_LEVEL = 5;

/** A tenth of the first level more for every level above it, as a whole number. */
export function tenthMore(first: number, level: number): number {
  return Math.round((first * (9 + level)) / 10);
}

/** Every resource of a price, times a fraction, as whole numbers. */
function share(amounts: ResourceAmounts, times: number, over: number): ResourceAmounts {
  const out: { skystone?: number; aether?: number; starshards?: number } = {};
  if (amounts.skystone !== undefined) out.skystone = Math.round((amounts.skystone * times) / over);
  if (amounts.aether !== undefined) out.aether = Math.round((amounts.aether * times) / over);
  if (amounts.starshards !== undefined) {
    out.starshards = Math.round((amounts.starshards * times) / over);
  }
  return out;
}

/**
 * A structure's five levels from its first. `more` gives what else changes
 * at levels 2, 3, 4 and 5, in that order: production, storage and the like.
 */
export function grown(
  first: StructureLevel,
  more: readonly Partial<StructureLevel>[] = [],
): StructureLevel[] {
  const levels: StructureLevel[] = [first];
  for (let level = 2; level <= HIGHEST_LEVEL; level++) {
    const rawBuildMs = (first.buildMs * (level + 1)) / 2;
    const buildMs = Math.round(rawBuildMs / DATA_TICK_MS) * DATA_TICK_MS;
    levels.push({
      ...first,
      hp: tenthMore(first.hp, level),
      cost: share(first.cost, level, 2),
      buildMs,
      ...(first.damage === undefined ? {} : { damage: tenthMore(first.damage, level) }),
      ...more[level - 2],
    });
  }
  return levels;
}

/** How long researching levels 2, 3, 4 and 5 takes. */
const RESEARCH_MS = [30_000, 45_000, 60_000, 75_000];

/** How many points of army room of a troop one step of research costs. */
const RESEARCH_ROOM = 15;

/** To the nearest ten, so the prices read well. */
function toTen(value: number): number {
  return Math.round(value / 10) * 10;
}

/**
 * A unit's five levels from its first. `capacity` is the army room one squad
 * takes. A siege unit takes none, so its research costs one of it for every
 * step instead.
 */
export function researched(first: UnitLevel, capacity: number): UnitLevel[] {
  const levels: UnitLevel[] = [first];
  for (let level = 2; level <= HIGHEST_LEVEL; level++) {
    const steps = level - 1;
    const researchCost: ResourceAmounts =
      capacity > 0
        ? { aether: toTen(((first.cost.aether ?? 0) * RESEARCH_ROOM * steps) / capacity) }
        : share(first.cost, steps, 1);
    levels.push({
      ...first,
      hp: tenthMore(first.hp, level),
      damage: tenthMore(first.damage, level),
      ...(first.heal === undefined ? {} : { heal: tenthMore(first.heal, level) }),
      researchCost,
      researchMs: RESEARCH_MS[level - 2]!,
    });
  }
  return levels;
}
