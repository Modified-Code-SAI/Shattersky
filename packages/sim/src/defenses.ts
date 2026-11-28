/**
 * Defenses: structures that fight back.
 *
 * A defense aims at the nearest raider it can reach and stays on it until it
 * falls or gets away, then picks the next. Its weapon runs the same cycle as a
 * unit's attack: a wind-up, the shot, and the rest of the cooldown.
 *
 * One kind of weapon does not aim: a cone that is fixed to the way its
 * structure faces. It waits for a raider to come into the cone, and then
 * strikes whoever is in it.
 */
import type { AttackDef, StructureDef } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type Angle, type Fixed } from '@shattersky/protocol';
import { bodyOf, radiusOf } from './bodies.ts';
import { strikeUnit } from './combat.ts';
import { defendsIsland, findById, inTheFight, levelOf, works, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import {
  angleOfFacing,
  closestPointOnRect,
  coneFrom,
  coneReachesPoint,
  distanceSqToRect,
  rectCentre,
  rectOf,
  type Cone,
  type Rect,
} from './geometry.ts';
import { breathe, coneLength, fire } from './projectiles.ts';
import type { SimStructure, SimUnit } from './state.ts';

/** The cone of a weapon that does not turn. */
interface FixedCone {
  readonly cone: Cone;
  readonly direction: Angle;
  /** From the structure's middle to the side of it the cone leaves by. */
  readonly edge: Fixed;
}

/**
 * The cone of a weapon that is fixed to the way its structure faces: from the
 * structure's middle, with its range counted from the side it faces.
 * Undefined for every other weapon.
 */
function fixedConeOf(
  structure: SimStructure,
  weapon: AttackDef,
  rect: Rect,
): FixedCone | undefined {
  if (weapon.delivery.kind !== 'cone' || weapon.delivery.fixed !== true) return undefined;
  const direction = angleOfFacing(structure.facing);
  const across = structure.facing % 2 === 0 ? fx.sub(rect.x1, rect.x0) : fx.sub(rect.y1, rect.y0);
  const edge = fx.scale(across, 1, 2);
  const width = fixedFromMilli(weapon.delivery.widthMilli);
  const cone = coneFrom(rectCentre(rect), direction, coneLength(weapon, edge), width);
  return { cone, direction, edge };
}

/**
 * True when a weapon can reach a unit: the right layer, and neither too far
 * nor too near. For a weapon that does not turn: the right layer, and in its cone.
 */
function inRange(
  ctx: Ctx,
  weapon: AttackDef,
  rect: Rect,
  unit: SimUnit,
  fixed: FixedCone | undefined,
): boolean {
  const body = bodyOf(ctx, unit);
  if (body === undefined) return false;
  if (weapon.hits !== 'both' && weapon.hits !== body.layer) return false;
  if (fixed !== undefined) return coneReachesPoint(fixed.cone, unit.pos, radiusOf(body));
  // Range runs from the structure's edge to the unit's edge.
  const distanceSq = distanceSqToRect(rect, unit.pos);
  const far = fixedFromMilli(weapon.rangeMilli) + radiusOf(body);
  if (distanceSq > far * far) return false;
  if (weapon.minRangeMilli === undefined) return true;
  const near = fixedFromMilli(weapon.minRangeMilli) + radiusOf(body);
  return distanceSq >= near * near;
}

/** The nearest raider a weapon can reach. Equal distances go to the lower id. */
function acquire(
  ctx: Ctx,
  structure: SimStructure,
  weapon: AttackDef,
  rect: Rect,
  fixed: FixedCone | undefined,
): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestDistance = 0;
  for (const unit of ctx.unitsOn[structure.island] ?? []) {
    if (!inTheFight(unit) || defendsIsland(ctx.state, unit)) continue;
    if (!inRange(ctx, weapon, rect, unit, fixed)) continue;
    const distance = distanceSqToRect(rect, unit.pos);
    if (best === undefined || distance < bestDistance) {
      best = unit;
      bestDistance = distance;
    }
  }
  return best;
}

/** The weapon lets fly at whatever the structure is aimed at. */
function shoot(
  ctx: Ctx,
  structure: SimStructure,
  def: StructureDef,
  weapon: AttackDef,
  rect: Rect,
  fixed: FixedCone | undefined,
): void {
  const damage = levelOf(def, structure.level)?.damage ?? 0;
  const centre = rectCentre(rect);
  // Shots leave from near the top.
  const from = { x: centre.x, y: centre.y, z: fx.scale(fixedFromMilli(def.heightMilli), 4, 5) };
  const shot = {
    attack: weapon,
    damage,
    owner: structure.owner,
    island: structure.island,
    source: structure.id,
    fromDefender: true,
    from,
  };
  // A weapon that does not turn goes off whoever is still there, or nobody.
  if (fixed !== undefined) {
    breathe(ctx, { ...shot, edge: fixed.edge }, fixed.direction);
    return;
  }

  const target =
    structure.target === null ? undefined : findById(ctx.state.units, structure.target);
  const body = target === undefined ? undefined : bodyOf(ctx, target);
  // The raider fell or got away during the wind-up.
  if (target === undefined || body === undefined || !inTheFight(target)) return;
  if (!inRange(ctx, weapon, rect, target, undefined)) return;

  if (weapon.delivery.kind === 'melee') {
    const heading = fx.atan2(fx.sub(target.pos.y, centre.y), fx.sub(target.pos.x, centre.x));
    const blow = { damage, bonus: [], knockback: weapon.knockback ?? 0, source: structure.id };
    strikeUnit(ctx, target, blow, heading);
    return;
  }
  // A cone counts its range as the weapon does: from the side of the structure
  // that is nearest the raider.
  const side = closestPointOnRect(rect, target.pos);
  fire(ctx, {
    ...shot,
    aim: { kind: 'unit', unit: target, body },
    edge: fx.length(fx.sub(side.x, centre.x), fx.sub(side.y, centre.y)),
    facing: angleOfFacing(structure.facing),
  });
}

/** Runs every defense for one tick, in rising id order. */
export function advanceDefenses(ctx: Ctx): void {
  const { state, index } = ctx;
  for (const structure of state.structures) {
    if (!works(structure)) continue;
    const def = index.structure(structure.type);
    const weapon = def?.weapon;
    if (def === undefined || weapon === undefined) continue;
    // Nothing to do on an island with no raiders on it.
    if ((ctx.unitsOn[structure.island]?.length ?? 0) === 0) {
      structure.target = null;
      structure.strikeTick = null;
      continue;
    }
    const rect = rectOf(def, structure.tile, structure.facing);
    const fixed = fixedConeOf(structure, weapon, rect);

    if (structure.strikeTick !== null) {
      if (state.tick < structure.strikeTick) continue;
      structure.strikeTick = null;
      shoot(ctx, structure, def, weapon, rect, fixed);
    }

    // Stay on the same raider for as long as it is in reach.
    let target = structure.target === null ? undefined : findById(state.units, structure.target);
    if (target === undefined || !inTheFight(target) || !inRange(ctx, weapon, rect, target, fixed)) {
      target = acquire(ctx, structure, weapon, rect, fixed);
    }
    structure.target = target?.id ?? null;
    if (target === undefined || state.tick < structure.attackReadyTick) continue;

    structure.attackReadyTick = state.tick + ticksFromMs(weapon.cooldownMs);
    const windup = ticksFromMs(weapon.windupMs);
    if (windup === 0) shoot(ctx, structure, def, weapon, rect, fixed);
    else structure.strikeTick = state.tick + windup;
  }
}
