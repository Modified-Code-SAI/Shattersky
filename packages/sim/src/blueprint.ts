/**
 * The blueprint check: whether a stronghold layout a Warden saved can stand at
 * its Ascension tier, and if not, which pieces cannot and why.
 *
 * A blueprint comes from outside the simulation, from the browser's storage or
 * an account, and may be older than the game data, so nothing in it is
 * trusted. The check holds a blueprint to the rules a Warden builds by in a
 * match: only what the tier has unlocked, no more of a kind than the tier
 * allows, at a level the tier has, inside the build area and on free ground.
 * A blueprint it finds nothing wrong with can always start a match.
 */
import type { DataIndex } from '@shattersky/data';
import type { StructureSetup } from '@shattersky/protocol';
import { islandOf } from './create.ts';
import { footprintOf, inBuildArea } from './geometry.ts';

/** What can be wrong with a blueprint, in the order the check asks. */
export const BLUEPRINT_PROBLEMS = [
  /** The blueprint's tier is not one of the game's Ascension tiers. Nothing else is checked. */
  'unknownTier',
  /** A piece with no type, or a tile, facing or level that is not a whole number. */
  'malformed',
  /** A piece of a structure the game does not have. */
  'unknownType',
  /** A structure the blueprint's tier has not unlocked. */
  'locked',
  /** A level the structure does not have, or one above the blueprint's tier. */
  'badLevel',
  /** A mode the defense does not have. */
  'unknownMode',
  /** A piece that is not wholly inside the build area. */
  'outsideBuildArea',
  /** A piece on ground an earlier piece already stands on. */
  'tileOccupied',
  /** More of a kind than the tier allows, or more than the tier's structure limit. */
  'limitReached',
  /** The blueprint has no Starheart that can stand. */
  'noStarheart',
] as const;

export type BlueprintProblemKind = (typeof BLUEPRINT_PROBLEMS)[number];

export interface BlueprintProblem {
  /** The piece's place in the layout, from 0. Null for the blueprint as a whole. */
  readonly piece: number | null;
  readonly problem: BlueprintProblemKind;
}

/** A blueprint: the tier it is for and its pieces, as the game client saves it. */
export interface BlueprintToCheck {
  readonly tier: number;
  readonly layout: readonly StructureSetup[];
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * What is wrong with a blueprint, piece by piece in the layout's order, and
 * an empty list when nothing is. Each piece gets one problem at most: the
 * first it has. A piece with a problem is left out of the checks of the
 * pieces after it, so the pieces that have none can stand together, as they
 * are, with the problem pieces taken away.
 */
export function checkBlueprint(index: DataIndex, blueprint: BlueprintToCheck): BlueprintProblem[] {
  const tierDef = isWhole(blueprint.tier) ? index.tier(blueprint.tier) : undefined;
  if (tierDef === undefined) return [{ piece: null, problem: 'unknownTier' }];
  const tier = tierDef.tier;
  const island = islandOf(index.data.rules, 0);
  const size = island.sizeTiles;
  // The ground the pieces so far stand on, a tile at a time.
  const taken = new Array<boolean>(size * size).fill(false);
  const owned = new Map<string, number>();
  let counted = 0;
  let hasHeart = false;
  const problems: BlueprintProblem[] = [];

  const layout: readonly unknown[] = Array.isArray(blueprint.layout) ? blueprint.layout : [];
  layout.forEach((entry, piece) => {
    const problem = (kind: BlueprintProblemKind): void => {
      problems.push({ piece, problem: kind });
    };
    if (typeof entry !== 'object' || entry === null) return problem('malformed');
    const { type, tile, facing, level, mode } = entry as Partial<
      Record<keyof StructureSetup, unknown>
    >;
    const at = tile as { tx?: unknown; ty?: unknown } | null | undefined;
    if (typeof type !== 'string' || typeof at !== 'object' || at === null) {
      return problem('malformed');
    }
    const { tx, ty } = at;
    if (!isWhole(tx) || !isWhole(ty) || !isWhole(level)) return problem('malformed');
    if (facing !== 0 && facing !== 1 && facing !== 2 && facing !== 3) return problem('malformed');

    const def = index.structure(type);
    if (def === undefined) return problem('unknownType');
    if (def.unlockTier > tier) return problem('locked');
    // A Starheart stands at its Warden's tier, whatever level the piece names.
    const core = def.category === 'core';
    if (def.levels[level - 1] === undefined || (!core && level > tier)) return problem('badLevel');
    if (mode !== undefined && def.modes?.some((each) => each.id === mode) !== true) {
      return problem('unknownMode');
    }

    const footprint = footprintOf(def, facing);
    if (!inBuildArea(island, { tx, ty }, footprint)) return problem('outsideBuildArea');
    for (let y = ty; y < ty + footprint.h; y += 1) {
      for (let x = tx; x < tx + footprint.w; x += 1) {
        if (taken[y * size + x] === true) return problem('tileOccupied');
      }
    }

    // Walls and traps have only their own limit. Everything else also counts
    // toward the tier's structure limit, as when it is built in a match.
    const limited = def.category !== 'wall' && def.category !== 'trap';
    const already = owned.get(def.id) ?? 0;
    if (already >= (def.maxCount[tier - 1] ?? 0)) return problem('limitReached');
    if (limited && counted >= tierDef.structureLimit) return problem('limitReached');

    owned.set(def.id, already + 1);
    if (limited) counted += 1;
    if (core) hasHeart = true;
    for (let y = ty; y < ty + footprint.h; y += 1) {
      for (let x = tx; x < tx + footprint.w; x += 1) taken[y * size + x] = true;
    }
  });

  if (!hasHeart) problems.push({ piece: null, problem: 'noStarheart' });
  return problems;
}
