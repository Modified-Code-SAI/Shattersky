/**
 * Shots: letting them fly, moving them, and landing them.
 *
 * There are three ways an attack reaches its target, and the game data picks
 * one in `delivery`:
 *
 * - A straight shot follows what it was fired at and always arrives, unless
 *   the target leaves the fight first.
 * - An arcing shot is aimed at the ground where the target stood. It takes its
 *   time and hits whatever is there when it lands, so a fast unit outruns it.
 * - An instant bolt or beam lands on the tick it is fired.
 */
import type { AttackDef, StructureDef } from '@shattersky/data';
import { TICK_RATE, fixedFromMilli, type Fixed, type PlayerId } from '@shattersky/protocol';
import { bodyOf, type Body } from './bodies.ts';
import { standing, strikeArea, strikeStructure, strikeUnit, type Blow } from './combat.ts';
import { findById, inTheFight, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { rectCentre, rectOf } from './geometry.ts';
import type { SimProjectile, SimStructure, SimUnit } from './state.ts';

/** What a shot is aimed at. */
export type Aim =
  | { readonly kind: 'unit'; readonly unit: SimUnit; readonly body: Body }
  | { readonly kind: 'structure'; readonly structure: SimStructure; readonly def: StructureDef };

/** Everything needed to let a shot fly. */
export interface Shot {
  readonly attack: AttackDef;
  readonly damage: number;
  readonly owner: PlayerId;
  readonly island: number;
  /** The unit or structure that fires. */
  readonly source: number;
  /** True when the island's own side fires, so the shot is meant for raiders. */
  readonly fromDefender: boolean;
  /** Where the shot leaves from. */
  readonly from: { readonly x: Fixed; readonly y: Fixed; readonly z: Fixed };
  readonly aim: Aim;
}

/** The point a shot flies at: the middle of a unit's body or of a structure. */
function aimPoint(aim: Aim): { x: Fixed; y: Fixed; z: Fixed } {
  if (aim.kind === 'unit') {
    const half = fx.scale(fixedFromMilli(aim.body.heightMilli), 1, 2);
    return { x: aim.unit.pos.x, y: aim.unit.pos.y, z: fx.add(aim.unit.height, half) };
  }
  const { structure, def } = aim;
  const centre = rectCentre(rectOf(def, structure.tile, structure.facing));
  return { x: centre.x, y: centre.y, z: fx.scale(fixedFromMilli(def.heightMilli), 1, 2) };
}

/** Carries out an attack that is not a blow at arm's length. */
export function fire(ctx: Ctx, shot: Shot): void {
  const { state, events, index } = ctx;
  const { attack, aim } = shot;
  if (attack.delivery.kind === 'melee') return;
  const arc = attack.delivery.kind === 'projectile' && attack.delivery.arc;
  const to = aimPoint(aim);
  // An arcing shot at a unit comes down on the ground under it.
  if (arc && aim.kind === 'unit') to.z = fx.ZERO;
  const dx = fx.sub(to.x, shot.from.x);
  const dy = fx.sub(to.y, shot.from.y);

  let flightTicks = 0;
  if (attack.delivery.kind === 'projectile') {
    const perTick = fx.scale(fixedFromMilli(attack.delivery.speedMilliPerSec), 1, TICK_RATE);
    flightTicks = Math.max(1, Math.ceil(fx.length(dx, dy) / Math.max(1, perTick)));
  }
  // The height of a true arc under gravity: g times the flight time squared, over 8.
  const gravity = fixedFromMilli(index.data.rules.physics.gravityMilliPerSec2);
  const apex = arc
    ? fx.scale(gravity, flightTicks * flightTicks, 8 * TICK_RATE * TICK_RATE)
    : fx.ZERO;

  const projectile: SimProjectile = {
    id: newEntityId(state),
    visual: attack.delivery.visual,
    owner: shot.owner,
    island: shot.island,
    from: { x: shot.from.x, y: shot.from.y, z: shot.from.z },
    to,
    launchTick: state.tick,
    landTick: state.tick + flightTicks,
    apex,
    // Only a shot that follows a unit, or flies at a structure, has a target.
    target: aim.kind === 'structure' ? aim.structure.id : arc ? null : aim.unit.id,
    source: shot.source,
    fromDefender: shot.fromDefender,
    damage: shot.damage,
    bonus: (attack.bonusAgainst ?? []).map((bonus) => ({
      category: bonus.category,
      permille: bonus.permille,
    })),
    splash: fixedFromMilli(attack.splashRadiusMilli ?? 0),
    knockback: attack.knockback ?? 0,
  };
  events.push({
    tick: state.tick,
    type: 'projectileFired',
    projectile: projectile.id,
    visual: projectile.visual,
    island: projectile.island,
    source: projectile.source,
    from: { ...projectile.from },
    to: { ...projectile.to },
    landTick: projectile.landTick,
  });
  // An instant bolt is fired and lands in the same breath. It never joins the list.
  if (flightTicks === 0) land(ctx, projectile);
  else state.projectiles.push(projectile);
}

/** The moment a shot arrives. */
function land(ctx: Ctx, shot: SimProjectile): void {
  const { state, events, index } = ctx;
  events.push({
    tick: state.tick,
    type: 'projectileLanded',
    projectile: shot.id,
    visual: shot.visual,
    island: shot.island,
    at: { ...shot.to },
  });
  const blow: Blow = {
    damage: shot.damage,
    bonus: shot.bonus,
    knockback: shot.knockback,
    source: shot.source,
  };
  const heading = fx.atan2(fx.sub(shot.to.y, shot.from.y), fx.sub(shot.to.x, shot.from.x));

  if (shot.splash > 0 || shot.target === null) {
    strikeArea(ctx, shot.island, shot.to, shot.splash, blow, shot.fromDefender, heading);
    return;
  }
  const unit = findById(state.units, shot.target);
  if (unit !== undefined) {
    strikeUnit(ctx, unit, blow, heading);
    return;
  }
  const structure = findById(state.structures, shot.target);
  const def = structure === undefined ? undefined : index.structure(structure.type);
  if (standing(structure) && def !== undefined) strikeStructure(ctx, structure, def, blow, heading);
}

/** Lands every shot that has arrived. */
export function advanceProjectiles(ctx: Ctx): void {
  const { state } = ctx;
  if (state.projectiles.length === 0) return;
  if (!state.projectiles.some((shot) => state.tick >= shot.landTick)) return;
  // Taken off the list first, so that what a landing sets off sees a tidy list.
  const arrived = state.projectiles.filter((shot) => state.tick >= shot.landTick);
  state.projectiles = state.projectiles.filter((shot) => state.tick < shot.landTick);
  for (const shot of arrived) land(ctx, shot);
}

/**
 * Keeps every straight shot pointed at the unit it was fired at, for as long
 * as that unit is in the fight. Runs once everyone has moved, so that a shot
 * ends exactly where its target stands.
 */
export function aimProjectiles(ctx: Ctx): void {
  const { state } = ctx;
  for (const shot of state.projectiles) {
    if (shot.target === null) continue;
    const unit = findById(state.units, shot.target);
    if (unit === undefined || !inTheFight(unit)) continue;
    const half = fx.scale(fixedFromMilli(bodyOf(ctx, unit)?.heightMilli ?? 0), 1, 2);
    shot.to.x = unit.pos.x;
    shot.to.y = unit.pos.y;
    shot.to.z = fx.add(unit.height, half);
  }
}
