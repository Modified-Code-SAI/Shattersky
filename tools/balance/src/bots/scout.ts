/**
 * Scouting: what a raider can see of a stronghold, worked into a form a bot
 * can plan with.
 *
 * A bot reads the same readable state a player's screen is drawn from, and
 * nothing a player could not see: hidden traps are left out here, so no bot
 * can plan around them.
 *
 * The numbers here are ordinary fractions of a tile, for judging distances
 * and danger. They never reach the simulation: a bot only ever sends
 * commands. Only sums, products and square roots are used, which give the
 * same answer on every machine, so a bot plays a raid the same way everywhere.
 */
import type {
  AttackDef,
  DataIndex,
  StructureDef,
  TargetPreference,
  UnitDef,
} from '@shattersky/data';
import {
  ANGLE_TURN,
  FIXED_ONE,
  type Angle,
  type Facing,
  type Fixed,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import { fx } from '@shattersky/sim';

/** A point on the ground, in tiles. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A standing structure as a raider sees it. */
export interface SeenStructure {
  readonly id: number;
  readonly type: string;
  readonly def: StructureDef;
  readonly level: number;
  readonly facing: Facing;
  readonly mode: string | null;
  readonly weapon: AttackDef | undefined;
  readonly hp: number;
  /** The ground it covers, in tiles. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Its middle. */
  readonly cx: number;
  readonly cy: number;
  /**
   * Damage a second from its weapon, to a squad: a shot that bursts is counted
   * as hitting several of them. Zero when it has no weapon.
   */
  readonly dps: number;
  /** How far its weapon reaches from its edge, in tiles. Zero when it has none. */
  readonly range: number;
  /** Its weapon's blind spot, in tiles. */
  readonly minRange: number;
}

/** A stronghold as scouted. */
export interface Scouted {
  readonly island: number;
  readonly centre: Point;
  readonly buildRadius: number;
  readonly rimRadius: number;
  /** Every standing structure a raider can see, by rising id. */
  readonly structures: readonly SeenStructure[];
  readonly defenses: readonly SeenStructure[];
  /** The Starheart, while it stands. */
  readonly core: SeenStructure | undefined;
  /** The Paragon that guards the island, when its Warden's Paragon is at home. */
  readonly guard: string | null;
}

export function toTiles(value: Fixed): number {
  return value / FIXED_ONE;
}

/** A point in tiles as a position the simulation takes. */
export function toVec(point: Point): Vec2 {
  return {
    x: Math.round(point.x * FIXED_ONE) as Fixed,
    y: Math.round(point.y * FIXED_ONE) as Fixed,
  };
}

/** Looks over an island as a raider would. */
/**
 * How many of a squad one shot is taken to hit. Troops of a squad stand about
 * half a tile apart, so a burst a tile and a half wide catches four or so.
 */
function squadHits(weapon: AttackDef): number {
  return 1 + (2 * (weapon.splashRadiusMilli ?? 0)) / 1000;
}

export function scout(world: WorldView, islandId: number, index: DataIndex): Scouted {
  const island = world.islands[islandId];
  if (island === undefined) throw new Error(`There is no island ${islandId}`);
  const structures: SeenStructure[] = [];
  for (const structure of world.structures) {
    if (structure.island !== islandId) continue;
    if (structure.state === 'destroyed' || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    const turned = structure.facing === 1 || structure.facing === 3;
    const w = turned ? def.footprint.h : def.footprint.w;
    const h = turned ? def.footprint.w : def.footprint.h;
    const modeWeapon =
      structure.mode === null
        ? undefined
        : def.modes?.find((entry) => entry.id === structure.mode)?.weapon;
    const weapon = structure.state === 'active' ? (modeWeapon ?? def.weapon) : undefined;
    const damage = def.levels[structure.level - 1]?.damage ?? 0;
    structures.push({
      id: structure.id,
      type: structure.type,
      def,
      level: structure.level,
      facing: structure.facing,
      mode: structure.mode,
      weapon,
      hp: structure.hp,
      x0: structure.tile.tx,
      y0: structure.tile.ty,
      x1: structure.tile.tx + w,
      y1: structure.tile.ty + h,
      cx: structure.tile.tx + w / 2,
      cy: structure.tile.ty + h / 2,
      dps: weapon === undefined ? 0 : (damage * squadHits(weapon) * 1000) / weapon.cooldownMs,
      range: weapon === undefined ? 0 : weapon.rangeMilli / 1000,
      minRange: weapon === undefined ? 0 : (weapon.minRangeMilli ?? 0) / 1000,
    });
  }
  return {
    island: islandId,
    centre: { x: toTiles(island.centre.x), y: toTiles(island.centre.y) },
    buildRadius: toTiles(island.buildRadius),
    rimRadius: toTiles(island.rimRadius),
    structures,
    defenses: structures.filter((structure) => structure.dps > 0),
    core: structures.find((structure) => structure.def.category === 'core'),
    guard:
      world.units.find(
        (unit) =>
          unit.kind === 'paragon' &&
          unit.island === islandId &&
          unit.owner === island.owner &&
          unit.hp > 0,
      )?.type ?? null,
  };
}

export function distance(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/** Distance from a point to the nearest edge of a structure. Zero inside it. */
export function distanceTo(structure: SeenStructure, point: Point): number {
  const dx = point.x - Math.max(structure.x0, Math.min(structure.x1, point.x));
  const dy = point.y - Math.max(structure.y0, Math.min(structure.y1, point.y));
  return Math.sqrt(dx * dx + dy * dy);
}

/** True when a defense can shoot at a unit of this kind standing at a point. */
export function covers(defense: SeenStructure, point: Point, unit: UnitDef): boolean {
  const weapon = defense.weapon;
  if (weapon === undefined || defense.dps <= 0) return false;
  if (weapon.hits !== 'both' && weapon.hits !== unit.layer) return false;
  const reach = distanceTo(defense, point) - unit.radiusMilli / 1000;
  return reach <= defense.range && reach >= defense.minRange;
}

/** The damage a second that the defenses can bring to bear on a point. */
export function dangerAt(scouted: Scouted, point: Point, unit: UnitDef): number {
  let total = 0;
  for (const defense of scouted.defenses) {
    if (covers(defense, point, unit)) total += defense.dps;
  }
  return total;
}

/**
 * The damage a unit would take walking in a straight line from one point to
 * another with every defense in reach shooting at it the whole way.
 */
export function dangerAlong(scouted: Scouted, from: Point, to: Point, unit: UnitDef): number {
  const length = distance(from, to);
  const steps = Math.max(1, Math.ceil(length * 2));
  const speed = unit.speedMilliPerSec / 1000;
  let total = 0;
  for (let i = 0; i <= steps; i++) {
    const at = {
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
    };
    total += dangerAt(scouted, at, unit);
  }
  return (total / (steps + 1)) * (length / speed);
}

/** The hit points of the walls and gates a straight line crosses. */
export function wallsAlong(scouted: Scouted, from: Point, to: Point): number {
  const length = distance(from, to);
  const steps = Math.max(1, Math.ceil(length * 3));
  const crossed = new Set<number>();
  let total = 0;
  for (let i = 0; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    for (const structure of scouted.structures) {
      if (structure.def.category !== 'wall' || crossed.has(structure.id)) continue;
      if (x < structure.x0 || x >= structure.x1 || y < structure.y0 || y >= structure.y1) continue;
      crossed.add(structure.id);
      total += structure.hp;
    }
  }
  return total;
}

/** True when a unit that seeks this kind of thing would go for a structure. */
export function wanted(preference: TargetPreference, def: StructureDef): boolean {
  switch (preference) {
    case 'nearest':
      return def.countsForDestruction;
    case 'defenses':
      return def.category === 'defense';
    case 'resources':
      return def.category === 'resource';
    case 'walls':
      return def.category === 'wall';
    case 'core':
      return def.category === 'core';
    case 'woundedAllies':
      return false;
  }
}

/**
 * The structure a unit of this type would walk to from a point, left to
 * itself: the nearest of the kind it seeks, or failing that the nearest that
 * counts. The same rule the simulation follows.
 */
export function firstChoice(
  scouted: Scouted,
  from: Point,
  unit: UnitDef,
): SeenStructure | undefined {
  for (const preference of [unit.seeks, 'nearest'] as const) {
    let best: SeenStructure | undefined;
    let bestDistance = Infinity;
    for (const structure of scouted.structures) {
      if (!wanted(preference, structure.def)) continue;
      const far = distanceTo(structure, from);
      if (far < bestDistance) {
        best = structure;
        bestDistance = far;
      }
    }
    if (best !== undefined) return best;
  }
  return undefined;
}

/** The point at an angle from the middle of the island, `radius` tiles out. */
export function onRing(scouted: Scouted, angle: Angle, radius: number): Point {
  const turn = ((Math.trunc(angle) % ANGLE_TURN) + ANGLE_TURN) % ANGLE_TURN;
  return {
    x: scouted.centre.x + (radius * fx.cos(turn)) / FIXED_ONE,
    y: scouted.centre.y + (radius * fx.sin(turn)) / FIXED_ONE,
  };
}

/** The direction of a point as seen from the middle of the island. */
export function angleOf(scouted: Scouted, point: Point): Angle {
  return fx.atan2(
    Math.round((point.y - scouted.centre.y) * FIXED_ONE) as Fixed,
    Math.round((point.x - scouted.centre.x) * FIXED_ONE) as Fixed,
  );
}

/**
 * How far out a squad should land: just outside the build area, where the
 * walk in is shortest and the whole squad still comes down inside the rim.
 */
export function landingRadius(scouted: Scouted): number {
  return Math.min(scouted.buildRadius + 1, (scouted.buildRadius + scouted.rimRadius) / 2);
}
