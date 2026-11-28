/**
 * Squads landing, and what each unit decides to do on its turn: choose a
 * target, find the way to it, and attack.
 *
 * A raider thinks in two steps. Its `goal` is the structure it has set out to
 * destroy: the one the player pointed at, or the nearest of the kind its type
 * looks for. Its `target` is what it is dealing with right now. That is the
 * goal itself, unless the cheapest way there runs through a wall, in which
 * case it is the wall.
 */
import type { StructureDef, TargetPreference } from '@shattersky/data';
import { ANGLE_TURN, fixedFromMilli, ticksFromMs, type Fixed } from '@shattersky/protocol';
import { bodyOf, damageOf, moverOf, radiusOf, stepOf, type Body } from './bodies.ts';
import { standing, strikeArea, strikeStructure } from './combat.ts';
import { defendsIsland, findById, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { closestPointOnRect, distanceSqToRect, rectCentre, rectOf, type Rect } from './geometry.ts';
import { findRoute, gridOf, tileAt, type Goal, type Mover, type NavGrid } from './nav.ts';
import { fire } from './projectiles.ts';
import { nextRange } from './rng.ts';
import type { SimLanding, SimStructure, SimUnit } from './state.ts';

/** Close enough to count as arrived: about a thousandth of a tile. */
const NEAR = 64 as Fixed;
/** How near a spot a unit has to come, beyond its own radius, to have reached it. */
const SPOT_REACH = fixedFromMilli(500);

// ---------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------

/** Lands every squad whose comet has reached the ground. */
export function advanceLandings(ctx: Ctx): void {
  const { state } = ctx;
  if (state.landings.length === 0) return;
  const stillFalling: SimLanding[] = [];
  for (const landing of state.landings) {
    if (state.tick < landing.landTick) stillFalling.push(landing);
    else landSquad(ctx, landing);
  }
  state.landings = stillFalling;
}

/** The structure that covers a point, if a standing one that raiders can see does. */
function structureAt(
  ctx: Ctx,
  island: number,
  at: { x: Fixed; y: Fixed },
): SimStructure | undefined {
  const grid = gridOf(ctx, island);
  if (grid === undefined) return undefined;
  const id = grid.blocker[tileAt(grid, at.x, at.y)] ?? 0;
  const structure = id === 0 ? undefined : findById(ctx.state.structures, id);
  return structure === undefined || structure.hidden ? undefined : structure;
}

function landSquad(ctx: Ctx, landing: SimLanding): void {
  const { state, index, events } = ctx;
  const def = index.unit(landing.unitType);
  const island = state.islands[landing.island];
  const level = def?.levels[0];
  if (def === undefined || island === undefined || level === undefined) return;

  const radius = fixedFromMilli(def.radiusMilli);
  const spread = fx.scale(radius, 5, 2);
  // Units must stand inside the rim.
  const edge = fx.sub(island.rimRadius, radius);
  const ids: number[] = [];

  // Pointing at a spot that a structure stands on means: go for that structure.
  let first = landing.firstTarget;
  if (first?.kind === 'point') {
    const pointedAt = structureAt(ctx, landing.island, first.at);
    if (pointedAt !== undefined) first = { kind: 'structure', structure: pointedAt.id };
  }

  for (let i = 0; i < def.squadSize; i++) {
    let x = landing.at.x;
    let y = landing.at.y;
    if (def.squadSize > 1) {
      // A loose ring around the landing spot, a little different every time.
      const slot = Math.trunc((ANGLE_TURN * i) / def.squadSize);
      const angle = slot + nextRange(state.rng, -2048, 2048);
      const distance = fx.scale(spread, nextRange(state.rng, 80, 120), 100);
      x = fx.add(x, fx.mul(fx.cos(angle), distance));
      y = fx.add(y, fx.mul(fx.sin(angle), distance));
    }
    const fromCentreX = fx.sub(x, island.centre.x);
    const fromCentreY = fx.sub(y, island.centre.y);
    const fromCentre = fx.length(fromCentreX, fromCentreY);
    if (fromCentre > edge) {
      x = fx.add(island.centre.x, fx.scale(fromCentreX, edge, fromCentre));
      y = fx.add(island.centre.y, fx.scale(fromCentreY, edge, fromCentre));
    }

    const unit: SimUnit = {
      id: newEntityId(state),
      kind: 'raider',
      type: def.id,
      level: 1,
      owner: landing.owner,
      island: landing.island,
      squad: landing.id,
      pos: { x, y },
      height: fx.ZERO,
      // Facing the middle of the island.
      facing: fx.atan2(fx.sub(island.centre.y, y), fx.sub(island.centre.x, x)),
      hp: level.hp,
      maxHp: level.hp,
      state: 'idle',
      target: null,
      order:
        first === null
          ? null
          : first.kind === 'structure'
            ? { kind: 'structure', structure: first.structure }
            : { kind: 'point', at: { x: first.at.x, y: first.at.y } },
      goal: null,
      attackReadyTick: state.tick,
      strikeTick: null,
      strikeTarget: null,
      vel: { x: fx.ZERO, y: fx.ZERO },
      climb: fx.ZERO,
      stunnedUntilTick: 0,
      goneTick: null,
    };
    state.units.push(unit);
    ids.push(unit.id);
  }

  events.push({
    tick: state.tick,
    type: 'squadLanded',
    squad: landing.id,
    unitType: def.id,
    owner: landing.owner,
    island: landing.island,
    at: { x: landing.at.x, y: landing.at.y },
    units: ids,
  });
}

// ---------------------------------------------------------------------------
// Choosing a goal
// ---------------------------------------------------------------------------

function wants(preference: TargetPreference, def: StructureDef): boolean {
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

/** The nearest standing structure the unit prefers. Equal distances go to the lower id. */
function seek(ctx: Ctx, unit: SimUnit, preference: TargetPreference): SimStructure | undefined {
  const { state, index } = ctx;
  let best: SimStructure | undefined;
  let bestDistance = 0;
  for (const structure of state.structures) {
    if (structure.island !== unit.island) continue;
    if (structure.state === 'destroyed' || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined || !wants(preference, def)) continue;
    const distance = distanceSqToRect(rectOf(def, structure.tile, structure.facing), unit.pos);
    if (best === undefined || distance < bestDistance) {
      best = structure;
      bestDistance = distance;
    }
  }
  return best;
}

function chooseGoal(ctx: Ctx, unit: SimUnit, body: Body): SimStructure | undefined {
  const { state } = ctx;
  // The player's order comes first, for as long as that structure stands.
  if (unit.order?.kind === 'structure') {
    const ordered = findById(state.structures, unit.order.structure);
    if (standing(ordered)) return ordered;
    unit.order = null;
  }
  // Then stay on the current goal until it falls.
  if (unit.goal !== null) {
    const current = findById(state.structures, unit.goal);
    if (standing(current)) return current;
  }
  // Then what this unit type looks for, or failing that, anything that counts.
  const seeks = 'seeks' in body ? body.seeks : 'nearest';
  return seek(ctx, unit, seeks) ?? seek(ctx, unit, 'nearest');
}

// ---------------------------------------------------------------------------
// Walking and attacking
// ---------------------------------------------------------------------------

/** Walks a unit one step toward a point, without overshooting it. */
function walkToward(unit: SimUnit, x: Fixed, y: Fixed, step: Fixed): void {
  const dx = fx.sub(x, unit.pos.x);
  const dy = fx.sub(y, unit.pos.y);
  const distance = fx.length(dx, dy);
  unit.state = 'moving';
  if (distance <= NEAR) return;
  const travel = fx.min(step, distance);
  unit.facing = fx.atan2(dy, dx);
  unit.pos.x = fx.add(unit.pos.x, fx.scale(dx, travel, distance));
  unit.pos.y = fx.add(unit.pos.y, fx.scale(dy, travel, distance));
}

/** True when a unit stands close enough to a structure to attack it. */
function inReach(unit: SimUnit, rect: Rect, reach: Fixed): boolean {
  const limit = reach + NEAR;
  return distanceSqToRect(rect, unit.pos) <= limit * limit;
}

/** Attacks a structure in reach: starts the next swing or shot as soon as the last is over. */
function attack(ctx: Ctx, unit: SimUnit, body: Body, target: SimStructure, rect: Rect): void {
  const { state, events } = ctx;
  unit.target = target.id;
  unit.state = 'attacking';
  const weapon = body.attack;
  if (weapon === undefined || state.tick < unit.attackReadyTick) return;
  const centre = rectCentre(rect);
  unit.facing = fx.atan2(fx.sub(centre.y, unit.pos.y), fx.sub(centre.x, unit.pos.x));
  unit.attackReadyTick = state.tick + ticksFromMs(weapon.cooldownMs);
  unit.strikeTarget = target.id;
  events.push({
    tick: state.tick,
    type: 'unitAttacked',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    target: target.id,
  });
  const windup = ticksFromMs(weapon.windupMs);
  if (windup === 0) strike(ctx, unit, body);
  else unit.strikeTick = state.tick + windup;
}

/** The moment an attack lands: a blow strikes, or a shot leaves. */
function strike(ctx: Ctx, unit: SimUnit, body: Body): void {
  const { state, index } = ctx;
  const weapon = body.attack;
  const target =
    unit.strikeTarget === null ? undefined : findById(state.structures, unit.strikeTarget);
  unit.strikeTick = null;
  unit.strikeTarget = null;
  if (weapon === undefined || !standing(target)) return;
  const def = index.structure(target.type);
  if (def === undefined) return;
  const damage = damageOf(body, unit.level);
  const fromDefender = defendsIsland(state, unit);

  if (weapon.delivery.kind !== 'melee') {
    fire(ctx, {
      attack: weapon,
      damage,
      owner: unit.owner,
      island: unit.island,
      source: unit.id,
      fromDefender,
      from: {
        x: unit.pos.x,
        y: unit.pos.y,
        z: fx.add(unit.height, fx.scale(fixedFromMilli(body.heightMilli), 3, 4)),
      },
      aim: { kind: 'structure', structure: target, def },
    });
    return;
  }

  const rect = rectOf(def, target.tile, target.facing);
  const centre = rectCentre(rect);
  const heading = fx.atan2(fx.sub(centre.y, unit.pos.y), fx.sub(centre.x, unit.pos.x));
  const blow = {
    damage,
    bonus: weapon.bonusAgainst ?? [],
    knockback: weapon.knockback ?? 0,
    source: unit.id,
  };
  if (weapon.splashRadiusMilli === undefined) {
    strikeStructure(ctx, target, def, blow, heading);
  } else {
    // A sweeping blow lands where it meets the target and catches what is near.
    const at = closestPointOnRect(rect, unit.pos);
    const radius = fixedFromMilli(weapon.splashRadiusMilli);
    strikeArea(ctx, unit.island, at, radius, blow, fromDefender, heading);
  }
}

/**
 * One step on the way to a goal: a step along the route, or an attack on the
 * structure that stands in the way when the cheapest route runs through one.
 * `fallback` is where to head when the route map has no more to say.
 */
function advance(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  grid: NavGrid,
  mover: Mover,
  goal: Goal,
  fallback: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state, index } = ctx;
  const step = stepOf(body);
  // Nothing on the ground is in the way of a unit that flies.
  if (body.layer === 'air') {
    walkToward(unit, fallback.x, fallback.y, step);
    return;
  }
  const route = findRoute(ctx, grid, mover, goal, unit.pos);
  if (route.kind === 'walk') {
    walkToward(unit, route.x, route.y, step);
    return;
  }
  if (route.kind === 'break') {
    const wayX = route.x;
    const wayY = route.y;
    const obstacle = findById(state.structures, route.obstacle);
    const def = obstacle === undefined ? undefined : index.structure(obstacle.type);
    if (standing(obstacle) && def !== undefined) {
      const rect = rectOf(def, obstacle.tile, obstacle.facing);
      if (inReach(unit, rect, mover.reach)) {
        attack(ctx, unit, body, obstacle, rect);
        return;
      }
      unit.target = obstacle.id;
      // Up to the last open tile first, then right up to the obstacle.
      if (wayX !== unit.pos.x || wayY !== unit.pos.y) {
        walkToward(unit, wayX, wayY, step);
      } else {
        const near = closestPointOnRect(rect, unit.pos);
        walkToward(unit, near.x, near.y, step);
      }
      return;
    }
  }
  // As close as the map can bring it, or no map at all: make straight for it.
  walkToward(unit, fallback.x, fallback.y, step);
}

function raiderTurn(ctx: Ctx, unit: SimUnit, body: Body): void {
  const { index } = ctx;
  const grid = gridOf(ctx, unit.island);
  if (grid === undefined) return;
  const mover = moverOf(ctx, unit, body);

  // A spot the player sent the squad to comes before anything else.
  if (unit.order?.kind === 'point') {
    const spot = unit.order.at;
    const reach = radiusOf(body) + SPOT_REACH;
    const dx = fx.sub(spot.x, unit.pos.x);
    const dy = fx.sub(spot.y, unit.pos.y);
    if (fx.lengthSq(dx, dy) <= reach * reach) {
      unit.order = null;
    } else {
      unit.target = null;
      const goal: Goal = {
        kind: 'spot',
        key: `p${tileAt(grid, spot.x, spot.y)}`,
        x: spot.x,
        y: spot.y,
      };
      advance(ctx, unit, body, grid, mover, goal, spot);
      return;
    }
  }

  const goal = chooseGoal(ctx, unit, body);
  const def = goal === undefined ? undefined : index.structure(goal.type);
  if (goal === undefined || def === undefined || body.attack === undefined) {
    unit.state = 'idle';
    unit.goal = null;
    unit.target = null;
    return;
  }
  unit.goal = goal.id;
  const rect = rectOf(def, goal.tile, goal.facing);
  if (inReach(unit, rect, mover.reach)) {
    attack(ctx, unit, body, goal, rect);
    return;
  }
  unit.target = goal.id;
  advance(
    ctx,
    unit,
    body,
    grid,
    mover,
    { kind: 'structure', key: `s${goal.id}`, rect, id: goal.id },
    closestPointOnRect(rect, unit.pos),
  );
}

function updateUnit(ctx: Ctx, unit: SimUnit): void {
  const { state } = ctx;
  // Gone this tick, or in the air: nothing to decide.
  if (unit.hp <= 0 || unit.state === 'airborne' || unit.state === 'falling') return;
  const body = bodyOf(ctx, unit);
  if (body === undefined) return;
  if (state.tick < unit.stunnedUntilTick) {
    unit.state = 'stunned';
    unit.strikeTick = null;
    unit.strikeTarget = null;
    return;
  }

  // An attack that has started holds the unit in place until it lands.
  if (unit.strikeTick !== null) {
    if (state.tick < unit.strikeTick) return;
    strike(ctx, unit, body);
  }

  // Paragons and defending squads get their turn with the next step of the build.
  if (unit.kind === 'raider') raiderTurn(ctx, unit, body);
  else unit.state = 'idle';
}

/** Gives every unit its turn, in rising id order. */
export function advanceUnits(ctx: Ctx): void {
  for (const unit of ctx.state.units) updateUnit(ctx, unit);
}
