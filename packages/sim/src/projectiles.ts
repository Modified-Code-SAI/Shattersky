/**
 * Shots: letting them fly, moving them, and landing them.
 *
 * There are five ways an attack that is not a blow reaches its target, and the
 * game data picks one in `delivery`:
 *
 * - A straight shot follows what it was fired at and always arrives, unless
 *   the target leaves the fight first.
 * - An arcing shot is aimed at the ground where the target stood. It takes its
 *   time and hits whatever is there when it lands, so a fast unit outruns it.
 * - An instant bolt or beam lands on the tick it is fired.
 * - A cone fans out towards the target and strikes everything in its way on
 *   the tick it is let go. It is no shot, and never joins the list of them.
 * - A chain is lightning that strikes the unit it was aimed at and leaps on to
 *   those near it, all on the tick it is let go. It is no shot either.
 */
import type { AttackDef, StructureDef, TargetLayers } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromMilli,
  type Angle,
  type Fixed,
  type PlayerId,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, radiusOf, type Body } from './bodies.ts';
import {
  standing,
  strikeArea,
  strikeCone,
  strikeStructure,
  strikeUnit,
  type Blow,
} from './combat.ts';
import { defendsIsland, findById, inTheFight, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { closestPointOnRect, coneFrom, coneReachesPoint, rectCentre, rectOf } from './geometry.ts';
import { stopShot, stopShots, wallStops } from './sol.ts';
import type { SimBonus, SimProjectile, SimStructure, SimUnit } from './state.ts';
import { bendShots } from './wind.ts';
import { veiled } from './zones.ts';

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
  /**
   * How far the shooter's own edge is from `from`, along the ground. A cone
   * counts its range from there, as the attack's range is counted. Left out,
   * it is nothing.
   */
  readonly edge?: Fixed;
  /** The way the shooter faces: where a cone goes when its target is right under it. */
  readonly facing?: Angle;
}

/**
 * Added to a cone's length, so that what it was aimed at from the very end of
 * its range is in it whatever the rounding does.
 */
const CONE_SLACK = fixedFromMilli(100);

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

/**
 * A shot spelt out in full, for one that no weapon in the game data describes:
 * a boulder a Paragon throws, a shard an Invocation calls down.
 */
export interface Launch {
  readonly visual: string;
  readonly owner: PlayerId;
  readonly island: number;
  /** The unit or structure that fires. 0 when neither does. */
  readonly source: number;
  readonly fromDefender: boolean;
  readonly from: { readonly x: Fixed; readonly y: Fixed; readonly z: Fixed };
  readonly to: { readonly x: Fixed; readonly y: Fixed; readonly z: Fixed };
  /** How long it flies. Zero lands it on the tick it is fired. */
  readonly flightTicks: number;
  readonly apex: Fixed;
  /** The unit or structure it follows or flies at. Null for a spot on the ground. */
  readonly target: number | null;
  readonly damage: number;
  readonly bonus: readonly SimBonus[];
  readonly splash: Fixed;
  /** Which units its blast can harm. See `strikeArea`. */
  readonly hits: TargetLayers;
  readonly knockback: number;
}

/** How many ticks a shot at this speed takes to cover a distance. Never less than one. */
export function flightTicksFor(distance: Fixed, speedMilliPerSec: number): number {
  const perTick = fx.scale(fixedFromMilli(speedMilliPerSec), 1, TICK_RATE);
  return Math.max(1, Math.ceil(distance / Math.max(1, perTick)));
}

/** The height of a true arc under gravity: g times the flight time squared, over 8. */
export function arcApex(ctx: Ctx, flightTicks: number): Fixed {
  const gravity = fixedFromMilli(ctx.index.data.rules.physics.gravityMilliPerSec2);
  return fx.scale(gravity, flightTicks * flightTicks, 8 * TICK_RATE * TICK_RATE);
}

/** Lets a shot fly. */
export function launch(ctx: Ctx, shot: Launch): void {
  const { state, events } = ctx;
  const projectile: SimProjectile = {
    id: newEntityId(state),
    visual: shot.visual,
    owner: shot.owner,
    island: shot.island,
    from: { x: shot.from.x, y: shot.from.y, z: shot.from.z },
    to: { x: shot.to.x, y: shot.to.y, z: shot.to.z },
    launchTick: state.tick,
    landTick: state.tick + shot.flightTicks,
    apex: shot.apex,
    target: shot.target,
    source: shot.source,
    fromDefender: shot.fromDefender,
    damage: shot.damage,
    bonus: shot.bonus.map((bonus) => ({ category: bonus.category, permille: bonus.permille })),
    splash: shot.splash,
    hits: shot.hits,
    knockback: shot.knockback,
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
  // An instant bolt is fired and lands in the same breath. It never joins the
  // list. A Hardlight Wall in its way stops it.
  if (shot.flightTicks === 0) {
    const stop = state.zones.length > 0 ? wallStops(ctx, projectile, fx.ZERO, fx.ONE) : undefined;
    if (stop === undefined) land(ctx, projectile);
    else stopShot(ctx, projectile, stop);
  } else {
    state.projectiles.push(projectile);
  }
}

/** A cone about to be let go: what a shot has, less a target. */
export type Breath = Pick<
  Shot,
  'attack' | 'damage' | 'island' | 'source' | 'fromDefender' | 'from' | 'edge'
>;

/**
 * How far a cone reaches from where it starts: the attack's range, counted
 * from the attacker's edge, and a little to spare.
 */
export function coneLength(attack: AttackDef, edge: Fixed): Fixed {
  return fx.add(fx.add(edge, fixedFromMilli(attack.rangeMilli)), CONE_SLACK);
}

/**
 * Lets a cone go: towards a unit, or towards the nearest part of a structure,
 * and from right above a structure towards its middle.
 */
function fan(ctx: Ctx, shot: Shot): void {
  const { aim, from } = shot;
  let to: { readonly x: Fixed; readonly y: Fixed } = aim.kind === 'unit' ? aim.unit.pos : from;
  if (aim.kind === 'structure') {
    const rect = rectOf(aim.def, aim.structure.tile, aim.structure.facing);
    to = closestPointOnRect(rect, from);
    if (to.x === from.x && to.y === from.y) to = rectCentre(rect);
  }
  const dx = fx.sub(to.x, from.x);
  const dy = fx.sub(to.y, from.y);
  breathe(ctx, shot, dx === 0 && dy === 0 ? (shot.facing ?? 0) : fx.atan2(dy, dx));
}

/**
 * A cone goes one way and strikes everything in it, now. Nothing happens for
 * an attack that is no cone.
 */
export function breathe(ctx: Ctx, breath: Breath, direction: Angle): void {
  const { state, events } = ctx;
  const { attack, from } = breath;
  if (attack.delivery.kind !== 'cone') return;
  const length = coneLength(attack, breath.edge ?? fx.ZERO);
  const width = fixedFromMilli(attack.delivery.widthMilli);
  events.push({
    tick: state.tick,
    type: 'coneStruck',
    visual: attack.delivery.visual,
    island: breath.island,
    source: breath.source,
    from: { x: from.x, y: from.y, z: from.z },
    direction,
    length,
    width,
  });
  const blow: Blow = {
    damage: breath.damage,
    bonus: attack.bonusAgainst ?? [],
    knockback: attack.knockback ?? 0,
    source: breath.source === 0 ? null : breath.source,
  };
  const cone = coneFrom(from, direction, length, width);
  strikeCone(ctx, breath.island, cone, attack.hits, blow, breath.fromDefender, direction);
  // A wind that reaches the air takes the shots of the foes it throws, too,
  // straight away from where it starts, as it throws them.
  if (attack.delivery.wind === true && attack.hits !== 'ground') {
    const reaches = (point: Vec2): boolean => coneReachesPoint(cone, point, fx.ZERO);
    const away = (point: Vec2): Angle => {
      const dx = fx.sub(point.x, cone.x);
      const dy = fx.sub(point.y, cone.y);
      return dx === 0 && dy === 0 ? direction : fx.atan2(dy, dx);
    };
    bendShots(ctx, breath.island, reaches, blow.knockback, away, !breath.fromDefender);
  }
}

/**
 * Lightning that leaps: it strikes the unit it was aimed at, and from each one
 * it strikes it leaps on to the nearest unit of that side it has not struck
 * yet, as long as one is near enough and the weapon has leaps left. A beam
 * that forks leaps from the first unit every time. Equal distances go to the
 * lower id. Who it strikes is settled first, and then each takes the blow, in
 * the order it reached them. Nothing happens for an attack that is no chain,
 * or for one aimed at a structure.
 */
function leap(ctx: Ctx, shot: Shot): void {
  const { state, events } = ctx;
  const { attack, aim } = shot;
  if (attack.delivery.kind !== 'chain' || aim.kind !== 'unit') return;
  const range = fixedFromMilli(attack.delivery.jumpRangeMilli);
  const fork = attack.delivery.fork === true;
  /** Each one struck, and the place in this list of the one the lightning came from. */
  const struck: { unit: SimUnit; body: Body; came: number }[] = [
    { unit: aim.unit, body: aim.body, came: -1 },
  ];
  for (let leaps = 0; leaps < attack.delivery.jumps; leaps++) {
    const came = fork ? 0 : struck.length - 1;
    const last = struck[came]?.unit ?? aim.unit;
    let next: { unit: SimUnit; body: Body; came: number } | undefined;
    let nextDistance = 0;
    for (const unit of ctx.unitsOn[shot.island] ?? []) {
      if (!inTheFight(unit) || defendsIsland(state, unit) === shot.fromDefender) continue;
      if (struck.some((link) => link.unit === unit)) continue;
      const body = bodyOf(ctx, unit);
      if (body === undefined) continue;
      if (attack.hits !== 'both' && attack.hits !== body.layer) continue;
      // Lightning does not find a unit under a Veil.
      if (state.zones.length > 0 && veiled(ctx, unit, body)) continue;
      // As a blast counts it: along the ground, from the middle to the unit's edge.
      const reach = range + radiusOf(body);
      const distance = fx.lengthSq(fx.sub(unit.pos.x, last.pos.x), fx.sub(unit.pos.y, last.pos.y));
      if (distance > reach * reach) continue;
      if (next === undefined || distance < nextDistance) {
        next = { unit, body, came };
        nextDistance = distance;
      }
    }
    if (next === undefined) break;
    struck.push(next);
  }

  const tip = { x: shot.from.x, y: shot.from.y, z: shot.from.z };
  const points = struck.map(({ unit, body }) => aimPoint({ kind: 'unit', unit, body }));
  events.push({
    tick: state.tick,
    type: 'chainStruck',
    visual: attack.delivery.visual,
    island: shot.island,
    source: shot.source,
    links: struck.map(({ unit, came }, i) => ({
      unit: unit.id,
      from: { ...(points[came] ?? tip) },
      at: { ...(points[i] ?? tip) },
    })),
  });
  const blow: Blow = {
    damage: shot.damage,
    bonus: attack.bonusAgainst ?? [],
    knockback: attack.knockback ?? 0,
    source: shot.source === 0 ? null : shot.source,
  };
  // Each is pushed the way the lightning came at it.
  let heading = shot.facing ?? 0;
  struck.forEach(({ unit, came }, i) => {
    const from = points[came] ?? tip;
    const at = points[i] ?? tip;
    const dx = fx.sub(at.x, from.x);
    const dy = fx.sub(at.y, from.y);
    const linkHeading =
      dx !== 0 || dy !== 0 ? fx.atan2(dy, dx) : fork ? (shot.facing ?? 0) : heading;
    if (!fork) heading = linkHeading;
    strikeUnit(ctx, unit, blow, linkHeading);
  });
}

/** Carries out an attack that is not a blow at arm's length. */
export function fire(ctx: Ctx, shot: Shot): void {
  const { attack, aim } = shot;
  // A pulse has no target to be fired at. A structure lets it go by itself.
  if (attack.delivery.kind === 'melee' || attack.delivery.kind === 'pulse') return;
  if (attack.delivery.kind === 'cone') {
    fan(ctx, shot);
    return;
  }
  if (attack.delivery.kind === 'chain') {
    leap(ctx, shot);
    return;
  }
  const arc = attack.delivery.kind === 'projectile' && attack.delivery.arc;
  const to = aimPoint(aim);
  // An arcing shot at a unit comes down on the ground under it. At a unit
  // that flies, it comes down to where that unit is in the air.
  if (arc && aim.kind === 'unit' && aim.body.layer !== 'air') to.z = fx.ZERO;
  const dx = fx.sub(to.x, shot.from.x);
  const dy = fx.sub(to.y, shot.from.y);
  const flightTicks =
    attack.delivery.kind === 'projectile'
      ? flightTicksFor(fx.length(dx, dy), attack.delivery.speedMilliPerSec)
      : 0;
  launch(ctx, {
    visual: attack.delivery.visual,
    owner: shot.owner,
    island: shot.island,
    source: shot.source,
    fromDefender: shot.fromDefender,
    from: shot.from,
    to,
    flightTicks,
    apex: arc ? arcApex(ctx, flightTicks) : fx.ZERO,
    // Only a shot that follows a unit, or flies at a structure, has a target.
    target: aim.kind === 'structure' ? aim.structure.id : arc ? null : aim.unit.id,
    damage: shot.damage,
    bonus: attack.bonusAgainst ?? [],
    splash: fixedFromMilli(attack.splashRadiusMilli ?? 0),
    hits: attack.hits,
    knockback: attack.knockback ?? 0,
  });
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
    source: shot.source === 0 ? null : shot.source,
  };
  const heading = fx.atan2(fx.sub(shot.to.y, shot.from.y), fx.sub(shot.to.x, shot.from.x));

  if (shot.splash > 0 || shot.target === null) {
    strikeArea(ctx, shot.island, shot.to, shot.splash, shot.hits, blow, shot.fromDefender, heading);
    return;
  }
  const unit = findById(state.units, shot.target);
  if (unit?.island === shot.island) {
    strikeUnit(ctx, unit, blow, heading);
    return;
  }
  const structure = findById(state.structures, shot.target);
  const def = structure === undefined ? undefined : index.structure(structure.type);
  if (standing(structure) && structure.island === shot.island && def !== undefined) {
    strikeStructure(ctx, structure, def, blow, heading);
  }
}

/** Lands every shot that has arrived. */
export function advanceProjectiles(ctx: Ctx): void {
  const { state } = ctx;
  if (state.projectiles.length === 0) return;
  // A Hardlight Wall stops what meets it on the way, before anything lands.
  if (state.zones.length > 0) stopShots(ctx);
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
    if (unit?.island !== shot.island || !inTheFight(unit)) continue;
    const half = fx.scale(fixedFromMilli(bodyOf(ctx, unit)?.heightMilli ?? 0), 1, 2);
    shot.to.x = unit.pos.x;
    shot.to.y = unit.pos.y;
    shot.to.z = fx.add(unit.height, half);
  }
}
