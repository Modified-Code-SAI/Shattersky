/**
 * Laying traps: where a careful Warden hides the Snapmines, Launch Plates and
 * Skyburst Mines the tier allows, once the buildings and walls of a stronghold
 * stand.
 *
 * Raiders land on the ring around the stronghold and walk in to the nearest
 * building, so the first buildings they reach are the ones farthest out. A
 * trap goes on open ground right beside one of those, where a squad bunches up
 * to attack it. A Launch Plate goes where its throw carries light troops over
 * the rim of the island, and faces that way.
 *
 * Traps do not count toward the structure limit, and a raider cannot see them
 * until one is set off.
 */
import type { GameData, StructureDef, UnitDef } from '@shattersky/data';
import type { Facing, StructureSetup } from '@shattersky/protocol';
import { nextInt, type RngState } from '@shattersky/sim';
import type { Plot } from './plot.ts';

/** Open ground beside a building: a place a trap could lie. */
interface TrapSpot {
  readonly tx: number;
  readonly ty: number;
  /** The building it lies beside. */
  readonly beside: StructureSetup;
  /** How far out it is from the middle of the island, in tiles. */
  readonly out: number;
}

/** The way each facing points on the grid: east, north, west, south. */
const FACING_STEPS: readonly { readonly dx: number; readonly dy: number }[] = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];

/** The length of a line. A square root gives the same answer on every machine. */
function distance(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/** Two traps are never laid closer together than this, in tiles. */
const TRAPS_APART = 3;

/**
 * What a spot beside a defense is worth to a trap against flyers, over a spot
 * beside any other building. More than any island is wide, so that every such
 * spot comes first.
 */
const BESIDE_A_DEFENSE = 100;

/**
 * How far a trap's push throws one kind of unit, in tiles: nothing when the
 * unit flies, cannot be launched, or is too heavy to be moved. The same sums
 * as the simulation's knockback: the speed is the push over the mass, part of
 * it goes upward, and gravity brings the unit down.
 */
export function throwOf(data: GameData, push: number, unit: UnitDef): number {
  const { gravityMilliPerSec2, knockUpPermille, knockbackMinMilliPerSec } = data.rules.physics;
  if (unit.layer !== 'ground') return 0;
  if (unit.traits.some((trait) => trait.kind === 'immuneToLaunch')) return 0;
  let resist = 0;
  for (const trait of unit.traits) {
    if (trait.kind === 'knockbackResist') resist = Math.max(resist, trait.permille);
  }
  const speed = Math.trunc((push * (1000 - resist)) / (unit.mass * 1000));
  if (speed < knockbackMinMilliPerSec) return 0;
  // Up at a share of its speed, so it is in the air for twice that over gravity.
  const airMs = (2 * speed * knockUpPermille) / gravityMilliPerSec2;
  return (speed * airMs) / 1_000_000;
}

/** How far a trap's push throws each kind of troop it can move, in tiles, the farthest first. */
export function throwDistances(data: GameData, push: number): number[] {
  return data.units
    .map((unit) => throwOf(data, push, unit))
    .filter((reach) => reach > 0)
    .sort((a, b) => b - a);
}

/**
 * Every bare tile beside a building. With `onFoot`, only those that raiders
 * can walk to from the landing ring: a trap for troops on foot is wasted
 * behind a wall, and a trap for flyers is not.
 */
function spotsBesideBuildings(plot: Plot, onFoot: boolean): TrapSpot[] {
  const open = plot.openGround();
  const middle = plot.size / 2;
  const spots: TrapSpot[] = [];
  const seen = new Set<number>();
  for (const entry of plot.entries) {
    const category = plot.index.structure(entry.type)?.category;
    if (category === undefined || category === 'wall' || category === 'trap') continue;
    const box = plot.boxOf(entry);
    const ring: { tx: number; ty: number }[] = [];
    for (let tx = box.x0; tx <= box.x1; tx++) {
      ring.push({ tx, ty: box.y0 - 1 }, { tx, ty: box.y1 + 1 });
    }
    for (let ty = box.y0; ty <= box.y1; ty++) {
      ring.push({ tx: box.x0 - 1, ty }, { tx: box.x1 + 1, ty });
    }
    for (const { tx, ty } of ring) {
      const key = ty * plot.size + tx;
      if (seen.has(key) || !plot.bare(tx, ty) || (onFoot && open[key] !== 1)) continue;
      seen.add(key);
      spots.push({ tx, ty, beside: entry, out: distance(tx + 0.5 - middle, ty + 0.5 - middle) });
    }
  }
  return spots;
}

/**
 * Every bare tile, beside a building or not, as a spot by the Starheart. With
 * `onFoot`, only those that raiders can walk to from the landing ring. For a
 * crowded stronghold whose buildings have no bare tile left beside them that
 * is far enough from every other trap.
 */
function spotsInTheOpen(plot: Plot, onFoot: boolean): TrapSpot[] {
  const core = plot.entries[0];
  if (core === undefined) return [];
  const open = plot.openGround();
  const middle = plot.size / 2;
  const spots: TrapSpot[] = [];
  for (let ty = 0; ty < plot.size; ty++) {
    for (let tx = 0; tx < plot.size; tx++) {
      if (!plot.bare(tx, ty) || (onFoot && open[ty * plot.size + tx] !== 1)) continue;
      spots.push({ tx, ty, beside: core, out: distance(tx + 0.5 - middle, ty + 0.5 - middle) });
    }
  }
  return spots;
}

/**
 * Lays up to `count` traps of one type on the best of the spots, one at a
 * time. `worth` says how good a spot is and which way a trap there should
 * face. Equal spots are told apart by the seed.
 */
function lay(
  plot: Plot,
  type: string,
  spots: readonly TrapSpot[],
  rng: RngState,
  worth: (spot: TrapSpot) => { readonly score: number; readonly facing: Facing },
): void {
  const judged = spots.map((spot) => {
    const { score, facing } = worth(spot);
    // A little chance, so that two Wardens with the same idea differ.
    return { spot, facing, score: score + nextInt(rng, 1000) / 1000 };
  });
  judged.sort((a, b) => b.score - a.score);
  const guarded = new Set<StructureSetup>();
  // First one trap to a building, then wherever is left.
  for (const sharing of [false, true]) {
    for (const { spot, facing } of judged) {
      if (plot.left(type) < 1) return;
      if (!sharing && guarded.has(spot.beside)) continue;
      const crowded = plot.entries.some(
        (entry) =>
          plot.index.structure(entry.type)?.category === 'trap' &&
          Math.max(Math.abs(entry.tile.tx - spot.tx), Math.abs(entry.tile.ty - spot.ty)) <
            TRAPS_APART,
      );
      if (crowded) continue;
      if (plot.place(type, spot.tx, spot.ty, 0, facing)) guarded.add(spot.beside);
    }
  }
}

/**
 * The last bare tile inside the build area on the way out from the middle of
 * the island through each building: the edge of the stronghold, where raiders
 * who landed to attack that building walk in.
 */
function spotsAtTheEdge(plot: Plot, type: string): TrapSpot[] {
  const open = plot.openGround();
  const middle = plot.size / 2;
  const spots: TrapSpot[] = [];
  const seen = new Set<number>();
  for (const entry of plot.entries) {
    const category = plot.index.structure(entry.type)?.category;
    if (category === undefined || category === 'wall' || category === 'trap') continue;
    const box = plot.boxOf(entry);
    const dx = (box.x0 + box.x1 + 1) / 2 - middle;
    const dy = (box.y0 + box.y1 + 1) / 2 - middle;
    const length = distance(dx, dy);
    // The Starheart in the middle of the island points nowhere.
    if (length < 1) continue;
    // Walked in half tiles from the rim inward, so the first that fits is the farthest out.
    for (let out = plot.size; out > length; out -= 0.5) {
      const tx = Math.floor(middle + (dx * out) / length);
      const ty = Math.floor(middle + (dy * out) / length);
      const key = ty * plot.size + tx;
      if (!plot.fits(type, tx, ty) || open[key] !== 1) continue;
      if (!seen.has(key)) {
        seen.add(key);
        spots.push({ tx, ty, beside: entry, out: length });
      }
      break;
    }
  }
  return spots;
}

/**
 * Lays every trap the tier allows on a plot whose buildings and walls already
 * stand. Launch Plates first, since few places suit them.
 */
export function layTraps(plot: Plot, rng: RngState): void {
  const middle = plot.size / 2;
  const rim = plot.data.rules.island.rimRadiusMilli / 1000;
  const traps = plot.data.structures.filter(
    (def): def is StructureDef & { trap: NonNullable<StructureDef['trap']> } =>
      def.trap !== undefined && plot.left(def.id) > 0,
  );
  const launchers = traps.filter((def) => def.trap.effect.kind === 'launch');
  const others = traps.filter((def) => def.trap.effect.kind !== 'launch');

  for (const def of [...launchers, ...others]) {
    const effect = def.trap.effect;
    if (effect.kind !== 'launch') {
      // Beside a building, where a squad bunches up to attack it. The farther
      // out the building, the sooner raiders come to it. A trap that only
      // reaches flyers lies beside a defense before anything else: defenses
      // are what a Thunder Manta makes for, and a flock gathers over one. No
      // wall keeps a flyer from it, so it may lie inside the walls too.
      const forFlyers = def.trap.hits === 'air';
      lay(plot, def.id, spotsBesideBuildings(plot, !forFlyers), rng, (spot) => {
        const guards = plot.index.structure(spot.beside.type)?.category === 'defense';
        return { score: spot.out + (forFlyers && guards ? BESIDE_A_DEFENSE : 0), facing: 0 };
      });
      // On a crowded stronghold, out in the open, the farther out the better.
      if (plot.left(def.id) > 0) {
        lay(plot, def.id, spotsInTheOpen(plot, !forFlyers), rng, (spot) => ({
          score: spot.out,
          facing: 0,
        }));
      }
      continue;
    }
    // At the edge of the stronghold, on the way in to a building. From there
    // the throw can carry light troops over the rim.
    const reaches = throwDistances(plot.data, effect.push);
    const farthest = reaches[0] ?? 0;
    lay(plot, def.id, spotsAtTheEdge(plot, def.id), rng, (spot) => {
      const landsAt = (step: { readonly dx: number; readonly dy: number }, reach: number): number =>
        distance(
          spot.tx + 0.5 + step.dx * reach - middle,
          spot.ty + 0.5 + step.dy * reach - middle,
        );
      // It faces whichever way throws a raider farthest from the middle of the island.
      let facing: Facing = 0;
      let lands = 0;
      FACING_STEPS.forEach((step, i) => {
        const at = landsAt(step, farthest);
        if (at > lands) {
          lands = at;
          facing = i as Facing;
        }
      });
      // Every kind of troop it throws over the rim is worth far more than a
      // longer throw that stays on the island. Among equals, the plate goes
      // before the building raiders reach first.
      const over = reaches.filter((reach) => landsAt(FACING_STEPS[facing]!, reach) > rim).length;
      return { score: over > 0 ? 100 * over + spot.out : lands, facing };
    });
  }
}
