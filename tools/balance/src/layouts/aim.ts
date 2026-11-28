/**
 * Aiming: which way a careful Warden turns a weapon that does not turn by
 * itself.
 *
 * A Gale Horn blows the way its structure faces, so it is aimed when it is
 * built. Its wind is worth the most over ground where raiders stand still:
 * in front of a building they are attacking. And it must push them away from
 * the stronghold, never further in. So a horn faces outward, over as many
 * buildings as its cone can cover, defenses before anything else.
 */
import type { Facing, StructureSetup } from '@shattersky/protocol';
import type { Plot } from './plot.ts';

/** The way each facing points on the grid: east, north, west, south. */
const FACING_STEPS: readonly { readonly dx: number; readonly dy: number }[] = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];

/** What a defense in the wind is worth, against one for any other building. */
const DEFENSE_WORTH = 2;

/** The middle of a structure on a plot, in tiles. */
function middleOf(plot: Plot, entry: StructureSetup): { x: number; y: number } {
  const box = plot.boxOf(entry);
  return { x: (box.x0 + box.x1 + 1) / 2, y: (box.y0 + box.y1 + 1) / 2 };
}

/**
 * What a facing is worth to a weapon whose cone is `length` long from the
 * structure's middle and `width` wide at its far end: the buildings whose
 * middle the cone covers. Nothing at all for a facing that points back
 * toward the middle of the island.
 */
export function worthOfFacing(
  plot: Plot,
  entry: StructureSetup,
  facing: Facing,
  length: number,
  width: number,
): number {
  const step = FACING_STEPS[facing]!;
  const from = middleOf(plot, entry);
  const outward = step.dx * (from.x - plot.size / 2) + step.dy * (from.y - plot.size / 2);
  if (outward < 0) return -1;
  let covered = 0;
  for (const other of plot.entries) {
    if (other === entry) continue;
    const category = plot.index.structure(other.type)?.category;
    if (category === undefined || category === 'wall' || category === 'trap') continue;
    const at = middleOf(plot, other);
    const along = (at.x - from.x) * step.dx + (at.y - from.y) * step.dy;
    const aside = Math.abs((at.y - from.y) * step.dx - (at.x - from.x) * step.dy);
    if (along <= 0 || along > length) continue;
    // The cone starts at a point and widens evenly to its far end.
    if (aside > (width / 2) * (along / length)) continue;
    covered += category === 'defense' ? DEFENSE_WORTH : 1;
  }
  // Between two facings that cover the same, the one that points further out.
  return covered * 1000 + outward;
}

/**
 * Turns every structure whose weapon is fixed to the way it faces. Only a
 * structure with a square base can be turned where it stands, and every such
 * weapon in the game has one.
 */
export function aimFixedWeapons(plot: Plot): void {
  plot.entries.forEach((entry, at) => {
    const def = plot.index.structure(entry.type);
    const weapon = def?.weapon;
    if (def === undefined || weapon === undefined) return;
    if (weapon.delivery.kind !== 'cone' || weapon.delivery.fixed !== true) return;
    if (def.footprint.w !== def.footprint.h) return;
    // The range is counted from the side the cone leaves by.
    const length = def.footprint.w / 2 + weapon.rangeMilli / 1000;
    const width = weapon.delivery.widthMilli / 1000;
    let best: Facing = entry.facing;
    let bestWorth = -Infinity;
    for (const facing of [0, 1, 2, 3] as const) {
      const worth = worthOfFacing(plot, entry, facing, length, width);
      if (worth <= bestWorth) continue;
      best = facing;
      bestWorth = worth;
    }
    plot.entries[at] = { ...entry, facing: best };
  });
}
