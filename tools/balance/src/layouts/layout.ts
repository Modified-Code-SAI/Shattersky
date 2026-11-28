/**
 * Stronghold layouts: checking one against the rules of the game, turning it
 * round, and drawing it as text.
 *
 * A layout is the list of structures a stronghold starts with, the same list
 * a `MatchSetup` takes. The bots build from layouts, the balance runs raid
 * them, and the campaign's strongholds are layouts written by hand.
 */
import {
  GAME_DATA,
  indexGameData,
  type DataIndex,
  type GameData,
  type StructureDef,
} from '@shattersky/data';
import type { Facing, StructureSetup } from '@shattersky/protocol';

/** A stronghold as it stands when a match starts. */
export type Layout = readonly StructureSetup[];

/** One thing wrong with a layout. */
export interface LayoutIssue {
  /** Which entry of the layout, or -1 when it is about the layout as a whole. */
  readonly index: number;
  readonly message: string;
}

/** A structure's size on the grid. Facing north or south turns it a quarter turn. */
export function footprint(def: StructureDef, facing: Facing): { w: number; h: number } {
  const { w, h } = def.footprint;
  return facing === 1 || facing === 3 ? { w: h, h: w } : { w, h };
}

/**
 * True when a footprint lies on the grid and inside the build area. The same
 * test the simulation makes: all four corners within the build radius.
 */
export function insideBuildArea(
  data: GameData,
  tx: number,
  ty: number,
  w: number,
  h: number,
): boolean {
  const { sizeTiles, buildRadiusMilli } = data.rules.island;
  if (tx < 0 || ty < 0 || tx + w > sizeTiles || ty + h > sizeTiles) return false;
  // In thousandths of a tile, so the comparison is in whole numbers.
  const centre = sizeTiles * 500;
  const limit = buildRadiusMilli * buildRadiusMilli;
  for (const x of [tx, tx + w]) {
    for (const y of [ty, ty + h]) {
      const dx = x * 1000 - centre;
      const dy = y * 1000 - centre;
      if (dx * dx + dy * dy > limit) return false;
    }
  }
  return true;
}

/**
 * Lists everything about a layout that the game would not allow a Warden of
 * this Ascension tier to build. An empty list means the layout is legal.
 *
 * The simulation itself only checks that a starting layout fits on the
 * island. The limits are checked here, so that a bot's stronghold or a
 * campaign stronghold is one a player could have built too.
 */
export function checkLayout(
  layout: Layout,
  tier: number,
  data: GameData = GAME_DATA,
): LayoutIssue[] {
  const index = indexGameData(data);
  const issues: LayoutIssue[] = [];
  const tierDef = index.tier(tier);
  if (tierDef === undefined) return [{ index: -1, message: `there is no Ascension tier ${tier}` }];

  const size = data.rules.island.sizeTiles;
  const taken = new Int32Array(size * size).fill(-1);
  const counts = new Map<string, number>();
  let counted = 0;
  let cores = 0;

  layout.forEach((entry, i) => {
    const def = index.structure(entry.type);
    if (def === undefined) {
      issues.push({ index: i, message: `"${entry.type}" is not a structure` });
      return;
    }
    const where = `${def.id} at (${entry.tile.tx}, ${entry.tile.ty})`;
    if (def.levels[entry.level - 1] === undefined) {
      issues.push({ index: i, message: `${where} has no level ${entry.level}` });
    }
    if (entry.level > tier) {
      issues.push({ index: i, message: `${where} is level ${entry.level}, above tier ${tier}` });
    }
    if (def.unlockTier > tier) {
      issues.push({ index: i, message: `${where} unlocks at tier ${def.unlockTier}` });
    }
    const { w, h } = footprint(def, entry.facing);
    if (!insideBuildArea(data, entry.tile.tx, entry.tile.ty, w, h)) {
      issues.push({ index: i, message: `${where} is outside the build area` });
      return;
    }
    const under = new Set<number>();
    for (let ty = entry.tile.ty; ty < entry.tile.ty + h; ty++) {
      for (let tx = entry.tile.tx; tx < entry.tile.tx + w; tx++) {
        const other = taken[ty * size + tx]!;
        if (other >= 0) under.add(other);
        else taken[ty * size + tx] = i;
      }
    }
    for (const other of under) {
      issues.push({ index: i, message: `${where} stands on top of entry ${other}` });
    }
    counts.set(def.id, (counts.get(def.id) ?? 0) + 1);
    if (def.category === 'core') cores += 1;
    if (def.category !== 'wall' && def.category !== 'trap') counted += 1;
  });

  for (const def of data.structures) {
    const count = counts.get(def.id) ?? 0;
    const limit = def.maxCount[tier - 1] ?? 0;
    if (count > limit) {
      issues.push({
        index: -1,
        message: `${count} of ${def.id}, and tier ${tier} allows ${limit}`,
      });
    }
  }
  if (counted > tierDef.structureLimit) {
    issues.push({
      index: -1,
      message: `${counted} structures, and tier ${tier} allows ${tierDef.structureLimit}`,
    });
  }
  if (cores !== 1) issues.push({ index: -1, message: `${cores} core structures, must be 1` });
  return issues;
}

/** Throws with a readable list when a layout is not legal. */
export function assertLegalLayout(
  layout: Layout,
  tier: number,
  data: GameData = GAME_DATA,
  name = 'The layout',
): void {
  const issues = checkLayout(layout, tier, data);
  if (issues.length === 0) return;
  throw new Error(
    `${name} is not legal:\n${issues.map((issue) => `  ${issue.message}`).join('\n')}`,
  );
}

/**
 * The same stronghold turned a number of quarter turns anticlockwise about the
 * middle of the island. Raids on a layout and on its turned copies should go
 * the same way, which is what makes turning a fair way to vary a layout.
 */
export function turnLayout(
  layout: Layout,
  quarterTurns: number,
  data: GameData = GAME_DATA,
): Layout {
  const index = indexGameData(data);
  const size = data.rules.island.sizeTiles;
  let turned: StructureSetup[] = layout.map((entry) => ({ ...entry }));
  const turns = ((quarterTurns % 4) + 4) % 4;
  for (let i = 0; i < turns; i++) {
    turned = turned.map((entry) => {
      const def = index.structure(entry.type);
      const { h } = def === undefined ? { h: 1 } : footprint(def, entry.facing);
      // The point (x, y) goes to (size - y, x).
      return {
        ...entry,
        tile: { tx: size - entry.tile.ty - h, ty: entry.tile.tx },
        facing: ((entry.facing + 1) % 4) as Facing,
      };
    });
  }
  return turned;
}

/** The same stronghold with east and west swapped. */
export function mirrorLayout(layout: Layout, data: GameData = GAME_DATA): Layout {
  const index = indexGameData(data);
  const size = data.rules.island.sizeTiles;
  return layout.map((entry) => {
    const def = index.structure(entry.type);
    const { w } = def === undefined ? { w: 1 } : footprint(def, entry.facing);
    const facing: Facing = entry.facing === 0 ? 2 : entry.facing === 2 ? 0 : entry.facing;
    return { ...entry, tile: { tx: size - entry.tile.tx - w, ty: entry.tile.ty }, facing };
  });
}

/** How many of each structure type a layout holds. */
export function countByType(layout: Layout): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of layout) counts[entry.type] = (counts[entry.type] ?? 0) + 1;
  return counts;
}

/** What a layout cost to build, in Skystone. */
export function layoutCost(layout: Layout, index: DataIndex): number {
  let cost = 0;
  for (const entry of layout) {
    const def = index.structure(entry.type);
    for (let level = 1; level <= entry.level; level++) {
      cost += def?.levels[level - 1]?.cost.skystone ?? 0;
    }
  }
  return cost;
}

/**
 * A layout as lines of text, one character a tile, with north at the top:
 * a capital letter for a structure, # for a wall, = for a gate, a dot for
 * the landing ring and a comma for open ground in the build area.
 */
export function drawLayout(layout: Layout, data: GameData = GAME_DATA): string {
  const index = indexGameData(data);
  const { sizeTiles, rimRadiusMilli, buildRadiusMilli } = data.rules.island;
  const centre = sizeTiles * 500;
  const rows: string[][] = [];
  for (let ty = 0; ty < sizeTiles; ty++) {
    const row: string[] = [];
    for (let tx = 0; tx < sizeTiles; tx++) {
      const dx = tx * 1000 + 500 - centre;
      const dy = ty * 1000 + 500 - centre;
      const distanceSq = dx * dx + dy * dy;
      row.push(
        distanceSq > rimRadiusMilli * rimRadiusMilli
          ? ' '
          : distanceSq > buildRadiusMilli * buildRadiusMilli
            ? '.'
            : ',',
      );
    }
    rows.push(row);
  }
  for (const entry of layout) {
    const def = index.structure(entry.type);
    if (def === undefined) continue;
    const { w, h } = footprint(def, entry.facing);
    const mark =
      def.passableByOwner === true
        ? '='
        : def.category === 'wall'
          ? '#'
          : entry.type.charAt(0).toUpperCase();
    for (let ty = entry.tile.ty; ty < entry.tile.ty + h; ty++) {
      for (let tx = entry.tile.tx; tx < entry.tile.tx + w; tx++) {
        const row = rows[ty];
        if (row !== undefined && tx >= 0 && tx < sizeTiles) row[tx] = mark;
      }
    }
  }
  return rows
    .reverse()
    .map((row) => row.join('').trimEnd())
    .join('\n');
}
