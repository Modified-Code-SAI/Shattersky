/**
 * Turning what the pointer touches into what the game means: tiles,
 * footprints, structures, landing spots.
 *
 * Everything here works in ordinary numbers, in tiles, as the stage reports
 * them (`x` east, `z` north). It is for reading the player's hand only. The
 * simulation still checks every command for itself, in its own exact maths.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import {
  fixedFromFloat,
  fixedToFloat,
  type Facing,
  type IslandView,
  type PlayerId,
  type StructureView,
  type TilePos,
  type UnitView,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import { weaponOf } from './modes.ts';
import type { GroundPoint } from './stage.ts';

/** An island's measurements in ordinary numbers. */
export interface IslandShape {
  readonly centreX: number;
  readonly centreZ: number;
  readonly buildRadius: number;
  readonly rimRadius: number;
}

export function shapeOf(island: IslandView): IslandShape {
  return {
    centreX: fixedToFloat(island.centre.x),
    centreZ: fixedToFloat(island.centre.y),
    buildRadius: fixedToFloat(island.buildRadius),
    rimRadius: fixedToFloat(island.rimRadius),
  };
}

/** A spot on the ground as the simulation writes it. */
export function toVec2(point: GroundPoint): Vec2 {
  return { x: fixedFromFloat(point.x), y: fixedFromFloat(point.z) };
}

export function fromVec2(point: Vec2): GroundPoint {
  return { x: fixedToFloat(point.x), z: fixedToFloat(point.y) };
}

export function distance(a: GroundPoint, b: GroundPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function distanceFromCentre(shape: IslandShape, point: GroundPoint): number {
  return Math.hypot(point.x - shape.centreX, point.z - shape.centreZ);
}

/** The tile a spot lies on. */
export function tileAt(point: GroundPoint): TilePos {
  return { tx: Math.floor(point.x), ty: Math.floor(point.z) };
}

export function sameTile(a: TilePos, b: TilePos): boolean {
  return a.tx === b.tx && a.ty === b.ty;
}

/** A structure's size on the grid. Facing north or south turns it a quarter turn. */
export function footprintOf(def: StructureDef, facing: Facing): { w: number; h: number } {
  const { w, h } = def.footprint;
  return facing === 1 || facing === 3 ? { w: h, h: w } : { w, h };
}

/**
 * The corner tile that puts a footprint's middle under the pointer. A 3 by 3
 * building is held by its centre tile, a 2 by 2 by its middle crossing.
 */
export function anchorTile(def: StructureDef, facing: Facing, point: GroundPoint): TilePos {
  const size = footprintOf(def, facing);
  return { tx: Math.round(point.x - size.w / 2), ty: Math.round(point.z - size.h / 2) };
}

/** The middle of a footprint. */
export function footprintCentre(tile: TilePos, size: { w: number; h: number }): GroundPoint {
  return { x: tile.tx + size.w / 2, z: tile.ty + size.h / 2 };
}

/**
 * The middle of the side a structure faces: where a Garrison Hall's door is,
 * and the side a Launch Plate throws towards. Facing 0 looks along x, and
 * each step is a quarter turn towards z, as in the simulation.
 */
export function frontOf(def: StructureDef, tile: TilePos, facing: Facing): GroundPoint {
  const size = footprintOf(def, facing);
  const centre = footprintCentre(tile, size);
  if (facing === 0) return { x: tile.tx + size.w, z: centre.z };
  if (facing === 1) return { x: centre.x, z: tile.ty + size.h };
  if (facing === 2) return { x: tile.tx, z: centre.z };
  return { x: centre.x, z: tile.ty };
}

/** The ground a weapon that never turns can reach, as a wedge from the structure's middle. */
export interface FixedReach {
  readonly x: number;
  readonly z: number;
  /** From the middle to the far end, and the width there, in tiles. */
  readonly length: number;
  readonly width: number;
}

/**
 * Where a weapon reaches that is fixed to the way its structure faces, such
 * as a Gale Horn's wind: a wedge from the structure's middle, with the
 * weapon's range counted from the side the structure faces, as the simulation
 * counts it. Null for every other piece: its weapon turns, or it has none.
 */
export function fixedReachOf(
  def: StructureDef,
  tile: TilePos,
  facing: Facing,
  mode: string | null = null,
): FixedReach | null {
  const weapon = weaponOf(def, mode);
  if (weapon?.delivery.kind !== 'cone' || weapon.delivery.fixed !== true) return null;
  const size = footprintOf(def, facing);
  const centre = footprintCentre(tile, size);
  const across = facing % 2 === 0 ? size.w : size.h;
  return {
    x: centre.x,
    z: centre.z,
    length: across / 2 + weapon.rangeMilli / 1000,
    width: weapon.delivery.widthMilli / 1000,
  };
}

/** The ground a weapon that turns to its target can reach, around its structure. */
export interface Reach {
  /** The middle of the structure, and its size as it stands, in tiles. */
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  /** How far from the structure's edge the weapon reaches, in tiles. */
  readonly range: number;
  /** Its blind spot: nothing closer to its edge than this is hit. Zero for most. */
  readonly blind: number;
}

/**
 * Where a defense's weapon reaches: everything within its range of the edge
 * of the structure, as the simulation counts it, so the shape is the
 * footprint grown by the range, with round corners. Null for a piece with no
 * weapon, and for a weapon that never turns, which has `fixedReachOf`.
 */
export function reachOf(
  def: StructureDef,
  tile: TilePos,
  facing: Facing,
  mode: string | null = null,
): Reach | null {
  const weapon = weaponOf(def, mode);
  if (weapon === undefined || fixedReachOf(def, tile, facing, mode) !== null) return null;
  // The Starheart's wave, which comes only with growth, has no line drawn, and
  // neither has a weapon that reaches the whole island, such as the Star Orrery's.
  if (def.weaponFromLevel !== undefined || def.massWatch !== undefined) return null;
  const size = footprintOf(def, facing);
  const centre = footprintCentre(tile, size);
  return {
    x: centre.x,
    z: centre.z,
    w: size.w,
    h: size.h,
    range: weapon.rangeMilli / 1000,
    blind: (weapon.minRangeMilli ?? 0) / 1000,
  };
}

/**
 * The tiles from one tile to another, each sharing an edge with the next, so
 * a wall painted along them has no gaps at the corners.
 */
export function tileLine(from: TilePos, to: TilePos): TilePos[] {
  const tiles: TilePos[] = [{ tx: from.tx, ty: from.ty }];
  let tx = from.tx;
  let ty = from.ty;
  const dx = Math.abs(to.tx - from.tx);
  const dy = Math.abs(to.ty - from.ty);
  const stepX = to.tx > from.tx ? 1 : -1;
  const stepY = to.ty > from.ty ? 1 : -1;
  // Walks the straight line and takes whichever step, across or up, keeps
  // closest to it.
  let across = 0;
  let up = 0;
  while (across < dx || up < dy) {
    if (up >= dy || (across < dx && (across + 0.5) * dy < (up + 0.5) * dx)) {
      tx += stepX;
      across += 1;
    } else {
      ty += stepY;
      up += 1;
    }
    tiles.push({ tx, ty });
  }
  return tiles;
}

/** True when a seat may see a structure: its own, its partner's, or one that is not hidden. */
export function canSee(world: WorldView, viewer: PlayerId, structure: StructureView): boolean {
  if (!structure.hidden) return true;
  const owner = world.players[structure.owner];
  const self = world.players[viewer];
  if (owner === undefined || self === undefined) return false;
  return owner.team === self.team;
}

export interface PickOptions {
  /** The seat doing the looking. Hidden traps of other teams are skipped. */
  readonly viewer: PlayerId;
  /** Skip rubble. */
  readonly standingOnly: boolean;
  /** How far outside a footprint still counts, in tiles. */
  readonly reach: number;
}

/** The structure on an island whose footprint is under a spot, or nearest within reach. */
export function structureAt(
  world: WorldView,
  data: DataIndex,
  island: number,
  point: GroundPoint,
  options: PickOptions,
): StructureView | null {
  let best: StructureView | null = null;
  let bestGap = options.reach;
  for (const structure of world.structures) {
    if (structure.island !== island) continue;
    if (options.standingOnly && structure.state === 'destroyed') continue;
    if (!canSee(world, options.viewer, structure)) continue;
    const def = data.structure(structure.type);
    if (def === undefined) continue;
    const size = footprintOf(def, structure.facing);
    const gapX = Math.max(structure.tile.tx - point.x, 0, point.x - (structure.tile.tx + size.w));
    const gapZ = Math.max(structure.tile.ty - point.z, 0, point.z - (structure.tile.ty + size.h));
    const gap = Math.hypot(gapX, gapZ);
    if (gap === 0) return structure;
    if (gap < bestGap) {
      best = structure;
      bestGap = gap;
    }
  }
  return best;
}

/** The unit on an island nearest a spot, within reach of its body. */
export function unitAt(
  world: WorldView,
  data: DataIndex,
  island: number,
  point: GroundPoint,
  reach: number,
): UnitView | null {
  let best: UnitView | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const unit of world.units) {
    if (unit.island !== island) continue;
    const radius =
      (data.unit(unit.type)?.radiusMilli ?? data.paragon(unit.type)?.radiusMilli ?? 400) / 1000;
    const gap = distance(fromVec2(unit.pos), point) - radius;
    if (gap <= reach && gap < bestGap) {
      best = unit;
      bestGap = gap;
    }
  }
  return best;
}

/** Where a spot lies: on the build area, on the landing ring, or off the island. */
export function zoneOf(shape: IslandShape, point: GroundPoint): 'build' | 'ring' | 'off' {
  const away = distanceFromCentre(shape, point);
  if (away < shape.buildRadius) return 'build';
  return away <= shape.rimRadius ? 'ring' : 'off';
}

/** Moves a spot straight toward or away from the centre until it is this far from it. */
function atRadius(shape: IslandShape, point: GroundPoint, low: number, high: number): GroundPoint {
  const dx = point.x - shape.centreX;
  const dz = point.z - shape.centreZ;
  const away = Math.hypot(dx, dz);
  if (away >= low && away <= high) return point;
  if (away === 0) return { x: shape.centreX + low, z: shape.centreZ };
  const wanted = Math.min(high, Math.max(low, away));
  return { x: shape.centreX + (dx / away) * wanted, z: shape.centreZ + (dz / away) * wanted };
}

/** The nearest spot that is safely on the landing ring. */
export function clampToRing(shape: IslandShape, point: GroundPoint, margin = 0.4): GroundPoint {
  return atRadius(shape, point, shape.buildRadius + margin, shape.rimRadius - margin);
}

/** The nearest spot that is on the island at all. */
export function clampToIsland(shape: IslandShape, point: GroundPoint, margin = 0.4): GroundPoint {
  return atRadius(shape, point, 0, shape.rimRadius - margin);
}

/** How far apart squads land when several are placed in one drag, in tiles. */
export const LINE_SPACING = 2.5;

/**
 * Landing spots for several squads placed with one drag: evenly spaced from
 * where the drag began to where it is now, each nudged onto the landing ring.
 * A straight drag across the ring therefore bends around it.
 */
export function landingLine(
  shape: IslandShape,
  from: GroundPoint,
  to: GroundPoint,
  squads: number,
): GroundPoint[] {
  if (squads <= 0) return [];
  const length = distance(from, to);
  const count = Math.max(1, Math.min(squads, Math.floor(length / LINE_SPACING) + 1));
  const spots: GroundPoint[] = [];
  for (let i = 0; i < count; i++) {
    const along = count === 1 ? 0 : i / (count - 1);
    spots.push(
      clampToRing(shape, {
        x: from.x + (to.x - from.x) * along,
        z: from.z + (to.z - from.z) * along,
      }),
    );
  }
  return spots;
}
