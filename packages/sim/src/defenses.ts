/**
 * Defenses: structures that fight back.
 *
 * A defense aims at the nearest raider it can reach and stays on it until it
 * falls or gets away, then picks the next. Its weapon runs the same cycle as a
 * unit's attack: a wind-up, the shot, and the rest of the cooldown.
 */
import type { AttackDef, StructureDef } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs } from '@shattersky/protocol';
import { bodyOf, radiusOf } from './bodies.ts';
import { strikeUnit } from './combat.ts';
import { defendsIsland, findById, inTheFight, levelOf, works, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { distanceSqToRect, rectCentre, rectOf, type Rect } from './geometry.ts';
import { fire } from './projectiles.ts';
import type { SimStructure, SimUnit } from './state.ts';

/** True when a weapon can reach a unit: the right layer, and neither too far nor too near. */
function inRange(ctx: Ctx, weapon: AttackDef, rect: Rect, unit: SimUnit): boolean {
  const body = bodyOf(ctx, unit);
  if (body === undefined) return false;
  if (weapon.hits !== 'both' && weapon.hits !== body.layer) return false;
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
): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestDistance = 0;
  for (const unit of ctx.unitsOn[structure.island] ?? []) {
    if (!inTheFight(unit) || defendsIsland(ctx.state, unit)) continue;
    if (!inRange(ctx, weapon, rect, unit)) continue;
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
): void {
  const target =
    structure.target === null ? undefined : findById(ctx.state.units, structure.target);
  const body = target === undefined ? undefined : bodyOf(ctx, target);
  // The raider fell or got away during the wind-up.
  if (target === undefined || body === undefined || !inTheFight(target)) return;
  if (!inRange(ctx, weapon, rect, target)) return;
  const damage = levelOf(def, structure.level)?.damage ?? 0;
  const centre = rectCentre(rect);

  if (weapon.delivery.kind === 'melee') {
    const heading = fx.atan2(fx.sub(target.pos.y, centre.y), fx.sub(target.pos.x, centre.x));
    const blow = { damage, bonus: [], knockback: weapon.knockback ?? 0, source: structure.id };
    strikeUnit(ctx, target, blow, heading);
    return;
  }
  fire(ctx, {
    attack: weapon,
    damage,
    owner: structure.owner,
    island: structure.island,
    source: structure.id,
    fromDefender: true,
    // Shots leave from near the top.
    from: { x: centre.x, y: centre.y, z: fx.scale(fixedFromMilli(def.heightMilli), 4, 5) },
    aim: { kind: 'unit', unit: target, body },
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

    if (structure.strikeTick !== null) {
      if (state.tick < structure.strikeTick) continue;
      structure.strikeTick = null;
      shoot(ctx, structure, def, weapon, rect);
    }

    // Stay on the same raider for as long as it is in reach.
    let target = structure.target === null ? undefined : findById(state.units, structure.target);
    if (target === undefined || !inTheFight(target) || !inRange(ctx, weapon, rect, target)) {
      target = acquire(ctx, structure, weapon, rect);
    }
    structure.target = target?.id ?? null;
    if (target === undefined || state.tick < structure.attackReadyTick) continue;

    structure.attackReadyTick = state.tick + ticksFromMs(weapon.cooldownMs);
    const windup = ticksFromMs(weapon.windupMs);
    if (windup === 0) shoot(ctx, structure, def, weapon, rect);
    else structure.strikeTick = state.tick + windup;
  }
}
