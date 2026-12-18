/**
 * Squads landing, and what each unit decides to do on its turn: choose a
 * target, find the way to it, and attack.
 *
 * A raider thinks in two steps. Its `goal` is the structure it has set out to
 * destroy: the one the player pointed at, or the nearest of the kind its type
 * looks for. Its `target` is what it is dealing with right now. That is the
 * goal itself, unless the cheapest way there runs through a wall, in which
 * case it is the wall.
 *
 * Units fight each other too. A unit that guards the island, which is a
 * Paragon at home or a defending squad, goes for raiders that come near. A
 * raider leaves buildings alone for as long as a unit that attacked it is
 * close, and fights that instead: its `foe`.
 *
 * A Paragon does all of this on its own, on whichever side it is, until its
 * Warden gives it an order. An order comes first.
 */
import {
  sumRelicModifiers,
  type AttackDef,
  type StructureDef,
  type TargetPreference,
} from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type Fixed } from '@shattersky/protocol';
import {
  blowDamage,
  bodyOf,
  canFight,
  chargeOf,
  crushesWalls,
  defenderWallCrossingOf,
  DEFENDER_WALL_LEAP_MS,
  healOf,
  mendingOf,
  moverOf,
  newUnit,
  radiusOf,
  restHeightOf,
  squadSpot,
  stepOf,
  type Body,
  type Mending,
  type WallCrossing,
} from './bodies.ts';
import { damageStructure, standing, strikeArea, strikeStructure, strikeUnit } from './combat.ts';
import {
  defendsIsland,
  findById,
  hasMutator,
  inTheFight,
  researchLevel,
  structuresOnIsland,
  unitLevelOf,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { closestPointOnRect, distanceSqToRect, rectCentre, rectOf, type Rect } from './geometry.ts';
import {
  clearLeap,
  findCrossing,
  findPocketEscape,
  findRoute,
  gridOf,
  tileAt,
  type Crossing,
  type Goal,
  type Mover,
  type NavGrid,
} from './nav.ts';
import { landParagon } from './paragons.ts';
import { leap } from './physics.ts';
import { finishCast, hymnOf } from './powers.ts';
import { fire } from './projectiles.ts';
import type { SimLanding, SimStructure, SimUnit } from './state.ts';
import { TEAM_BOND_HASTE_PERMILLE } from './team.ts';
import { staticUnitSlowOf } from './vessa.ts';
import { lightstepOver, lightstepSpeedOf } from './zones.ts';

/** Close enough to count as arrived: about a thousandth of a tile. */
const NEAR = 64 as Fixed;
/** How near a spot a unit has to come, beyond its own radius, to have reached it. */
const SPOT_REACH = fixedFromMilli(500);
/** How far past its reach a blow still lands on a unit that moved during the wind-up. */
const BLOW_SLACK = fixedFromMilli(500);
/** How near the middle of a tile a unit has to stand to leap or blink from it. */
const TAKE_OFF = fixedFromMilli(300);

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
    else if (landing.passenger !== null) landParagon(ctx, landing);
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
  if (def === undefined || island === undefined) return;
  // A squad lands at the level its Warden has researched.
  const rank = Math.min(researchLevel(state.players[landing.owner], def.id), def.levels.length);
  const level = unitLevelOf(def, rank);
  if (level === undefined) return;

  const ids: number[] = [];

  // Pointing at a spot that a structure stands on means: go for that
  // structure. A unit that cannot fight has no use for one and keeps the spot:
  // a healer flies there.
  let first = landing.firstTarget;
  if (first?.kind === 'point' && canFight(def)) {
    const pointedAt = structureAt(ctx, landing.island, first.at);
    if (pointedAt !== undefined) first = { kind: 'structure', structure: pointedAt.id };
  }

  const unitKind = landing.allyDefense === true ? 'allyDefender' : 'raider';
  for (let i = 0; i < def.squadSize; i++) {
    const { x, y } = squadSpot(state, island, def, landing.at, i);
    const unit = newUnit(state, {
      kind: unitKind,
      type: def.id,
      level: rank,
      owner: landing.owner,
      island: landing.island,
      squad: landing.id,
      x,
      y,
      height: restHeightOf(def),
      // Facing the middle of the island.
      facing: fx.atan2(fx.sub(island.centre.y, y), fx.sub(island.centre.x, x)),
      hp: level.hp,
    });
    unit.order =
      first === null
        ? null
        : first.kind === 'structure'
          ? { kind: 'structure', structure: first.structure }
          : { kind: 'point', at: { x: first.at.x, y: first.at.y } };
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
  const { index } = ctx;
  let best: SimStructure | undefined;
  let bestDistance = 0;
  for (const structure of structuresOnIsland(ctx, unit.island)) {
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

/**
 * How much the Battle Hymns a unit stands in raise one of its numbers, in
 * thousandths: the damage of a blow, the length of a step, or attack speed.
 */
function hymn(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  what: 'damagePermille' | 'speedPermille' | 'attackSpeedPermille',
): number {
  // Nearly always there is no zone at all.
  return ctx.state.zones.length === 0 ? 1000 : hymnOf(ctx, unit, body, what);
}

/** Expedition Relic damage multiplier in permille for non-defending raiders. */
function relicDamagePermille(ctx: Ctx, unit: SimUnit): number {
  const expedition = ctx.state.expedition;
  if (expedition === null || expedition.activeRelics.length === 0) return 1000;
  if (defendsIsland(ctx.state, unit)) return 1000;
  return 1000 + sumRelicModifiers(expedition.activeRelics).raiderDamagePermille;
}

/** How far a unit walks this tick: its own step, boosted by Battle Hymn, Lightstep, Team Bond, and Relics. */
function stepFor(ctx: Ctx, unit: SimUnit, body: Body): Fixed {
  const base = stepOf(body);
  let speed = 1000;
  if (ctx.state.zones.length > 0) {
    speed = Math.trunc(
      (hymnOf(ctx, unit, body, 'speedPermille') * lightstepSpeedOf(ctx, unit, body)) / 1000,
    );
  }
  if (ctx.state.tick < unit.bondUntilTick) {
    speed = Math.trunc((speed * TEAM_BOND_HASTE_PERMILLE) / 1000);
  }
  if (
    ctx.state.expedition !== null &&
    ctx.state.expedition.activeRelics.length > 0 &&
    !defendsIsland(ctx.state, unit)
  ) {
    const relicSpeed = sumRelicModifiers(ctx.state.expedition.activeRelics).raiderSpeedPermille;
    if (relicSpeed > 0) speed = Math.trunc((speed * (1000 + relicSpeed)) / 1000);
  }
  return speed === 1000 ? base : fx.scale(base, speed, 1000);
}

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

function distanceSq(a: SimUnit, b: SimUnit): number {
  return fx.lengthSq(fx.sub(b.pos.x, a.pos.x), fx.sub(b.pos.y, a.pos.y));
}

/**
 * Attacks something in reach, a structure or a unit: starts the next swing or
 * shot as soon as the last is over. `at` is where the target is.
 */
function attack(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  target: number,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state, events } = ctx;
  unit.target = target;
  unit.state = 'attacking';
  const weapon = body.attack;
  if (weapon === undefined || state.tick < unit.attackReadyTick) return;
  const dx = fx.sub(at.x, unit.pos.x);
  const dy = fx.sub(at.y, unit.pos.y);
  // Right on the spot, which only a flyer can be, there is nowhere to turn to.
  if (dx !== 0 || dy !== 0) unit.facing = fx.atan2(dy, dx);
  let cooldown = ticksFromMs(weapon.cooldownMs);
  if (state.zones.length > 0) {
    const haste = hymnOf(ctx, unit, body, 'attackSpeedPermille');
    if (haste > 1000) cooldown = Math.max(1, Math.trunc((cooldown * 1000) / haste));
    const slow = staticUnitSlowOf(ctx, unit, body);
    if (slow > 1000) cooldown = Math.trunc((cooldown * slow) / 1000);
  }
  if (state.tick < unit.bondUntilTick) {
    cooldown = Math.max(1, Math.trunc((cooldown * 1000) / TEAM_BOND_HASTE_PERMILLE));
  }
  unit.attackReadyTick = state.tick + cooldown;
  unit.strikeTarget = target;
  events.push({
    tick: state.tick,
    type: 'unitAttacked',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    target,
  });
  const windup = ticksFromMs(weapon.windupMs);
  if (windup === 0) strike(ctx, unit, body);
  else unit.strikeTick = state.tick + windup;
}

/** The moment an attack lands: a blow strikes, or a shot leaves. */
function strike(ctx: Ctx, unit: SimUnit, body: Body): void {
  const { state, index } = ctx;
  const weapon = body.attack;
  const id = unit.strikeTarget;
  unit.strikeTick = null;
  unit.strikeTarget = null;
  const mending = mendingOf(body);
  if (mending !== undefined) {
    if (id !== null) mendAround(ctx, unit, body, mending, id);
    return;
  }
  if (weapon === undefined || id === null) return;
  const foe = findById(state.units, id);
  if (foe !== undefined) {
    strikeFoe(ctx, unit, body, weapon, foe);
    return;
  }
  const target = findById(state.structures, id);
  if (!standing(target)) return;
  const def = index.structure(target.type);
  if (def === undefined) return;
  let damage = Math.trunc(
    (blowDamage(unit, body) * hymn(ctx, unit, body, 'damagePermille')) / 1000,
  );
  const relicDmg = relicDamagePermille(ctx, unit);
  if (relicDmg !== 1000) damage = Math.max(1, Math.trunc((damage * relicDmg) / 1000));
  const fromDefender = defendsIsland(state, unit);

  if (weapon.delivery.kind !== 'melee') {
    fire(ctx, {
      attack: weapon,
      damage,
      owner: unit.owner,
      island: unit.island,
      source: unit.id,
      fromDefender,
      from: muzzleOf(unit, body),
      aim: { kind: 'structure', structure: target, def },
      edge: radiusOf(body),
      facing: unit.facing,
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
    strikeArea(ctx, unit.island, at, radius, weapon.hits, blow, fromDefender, heading);
  }
}

/** Where a unit's shots leave from: three quarters of the way up its body. */
function muzzleOf(unit: SimUnit, body: Body): { x: Fixed; y: Fixed; z: Fixed } {
  return {
    x: unit.pos.x,
    y: unit.pos.y,
    z: fx.add(unit.height, fx.scale(fixedFromMilli(body.heightMilli), 3, 4)),
  };
}

/** An attack on a unit lands: a shot leaves for it, or a blow strikes it if it is still near. */
function strikeFoe(ctx: Ctx, unit: SimUnit, body: Body, weapon: AttackDef, foe: SimUnit): void {
  const { state } = ctx;
  const foeBody = bodyOf(ctx, foe);
  if (foeBody === undefined || !inTheFight(foe) || foe.island !== unit.island) return;
  const fromDefender = defendsIsland(state, unit);
  const relicDmg = relicDamagePermille(ctx, unit);

  if (weapon.delivery.kind !== 'melee') {
    let damage = Math.trunc(
      (blowDamage(unit, body) * hymn(ctx, unit, body, 'damagePermille')) / 1000,
    );
    if (relicDmg !== 1000) damage = Math.max(1, Math.trunc((damage * relicDmg) / 1000));
    fire(ctx, {
      attack: weapon,
      damage,
      owner: unit.owner,
      island: unit.island,
      source: unit.id,
      fromDefender,
      from: muzzleOf(unit, body),
      aim: { kind: 'unit', unit: foe, body: foeBody },
      edge: radiusOf(body),
      facing: unit.facing,
    });
    return;
  }

  // A blow misses a unit that got clear of it during the wind-up (keep any charge).
  const reach = radiusOf(body) + fixedFromMilli(weapon.rangeMilli) + radiusOf(foeBody) + BLOW_SLACK;
  if (distanceSq(unit, foe) > reach * reach) return;
  let damage = Math.trunc(
    (blowDamage(unit, body) * hymn(ctx, unit, body, 'damagePermille')) / 1000,
  );
  if (relicDmg !== 1000) damage = Math.max(1, Math.trunc((damage * relicDmg) / 1000));
  const dx = fx.sub(foe.pos.x, unit.pos.x);
  const dy = fx.sub(foe.pos.y, unit.pos.y);
  const heading = dx === 0 && dy === 0 ? unit.facing : fx.atan2(dy, dx);
  const blow = { damage, bonus: [], knockback: weapon.knockback ?? 0, source: unit.id };
  if (weapon.splashRadiusMilli === undefined) {
    strikeUnit(ctx, foe, blow, heading);
  } else {
    const at = { x: foe.pos.x, y: foe.pos.y };
    strikeArea(
      ctx,
      unit.island,
      at,
      fixedFromMilli(weapon.splashRadiusMilli),
      weapon.hits,
      blow,
      fromDefender,
      heading,
    );
  }
}

/**
 * Takes a unit past the walls (or an enclosing friendly building pocket) in
 * its way without breaking them. It walks to the middle of the last open tile
 * first, so that it goes straight across. From there a leap carries it over in
 * an arc, and a blink has it on the far side at once.
 */
function crossWalls(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  grid: NavGrid,
  side: Mover['side'],
  how: WallCrossing,
  crossing: Readonly<Crossing>,
  ignoreObstacles = false,
): void {
  const { state, events } = ctx;
  const from = { x: crossing.fromX, y: crossing.fromY };
  const to = { x: crossing.toX, y: crossing.toY };
  const start = { x: unit.pos.x, y: unit.pos.y };
  const dx = fx.sub(from.x, start.x);
  const dy = fx.sub(from.y, start.y);
  // A leap from a little off the middle must not clip the corner of a building,
  // except during a defender pocket escape over friendly buildings.
  const ready =
    fx.lengthSq(dx, dy) <= TAKE_OFF * TAKE_OFF &&
    (how.way === 'blink' || ignoreObstacles || clearLeap(grid, side, start.x, start.y, to.x, to.y));
  if (!ready) {
    walkToward(unit, from.x, from.y, stepFor(ctx, unit, body));
    return;
  }
  let ticks = ticksFromMs(how.ms);
  if (how.way === 'leap' && hasMutator(state, 'lowGravity')) {
    ticks = Math.max(1, Math.trunc((ticks * 1250) / 1000));
  }
  unit.facing = fx.atan2(fx.sub(to.y, start.y), fx.sub(to.x, start.x));
  if (how.way === 'leap') {
    leap(ctx, unit, to, ticks);
  } else {
    unit.pos.x = to.x;
    unit.pos.y = to.y;
    unit.state = 'moving';
    unit.attackReadyTick = Math.max(unit.attackReadyTick, state.tick + ticks);
  }
  events.push({
    tick: state.tick,
    type: 'unitCrossedWall',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    way: how.way,
    from: start,
    to,
    // The first tick in the air is this one.
    landTick: how.way === 'leap' ? state.tick + Math.max(1, ticks) - 1 : state.tick,
  });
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
  const step = stepFor(ctx, unit, body);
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
      // A unit that leaps or blinks (including any ground defender vaulting a
      // friendly wall) leaves the wall standing and goes past it.
      // In a Lightstep any unit bounds over, but for one that walls fall before.
      const own = defenderWallCrossingOf(ctx, unit, body);
      const light = own === undefined && state.zones.length > 0 && !mover.crushesWalls;
      const crossing =
        own !== undefined || light
          ? findCrossing(ctx, grid, mover, goal, unit.pos, own?.way !== 'blink')
          : undefined;
      const how =
        own ??
        (light && crossing !== undefined
          ? lightstepOver(ctx, unit, body, { x: crossing.toX, y: crossing.toY })
          : undefined);
      if (how !== undefined && crossing !== undefined) {
        unit.target = goal.kind === 'structure' ? goal.id : unit.target;
        crossWalls(ctx, unit, body, grid, mover.side, how, crossing);
        return;
      }
      // The island's own side never turns on its own walls.
      if (mover.side === 'defender') {
        if (wayX !== unit.pos.x || wayY !== unit.pos.y) {
          walkToward(unit, wayX, wayY, step);
          return;
        }
        const escape = findPocketEscape(grid, goal, unit.pos);
        if (escape !== undefined) {
          crossWalls(
            ctx,
            unit,
            body,
            grid,
            mover.side,
            { way: 'leap', ms: DEFENDER_WALL_LEAP_MS },
            escape,
            true,
          );
          return;
        }
        walkToward(unit, fallback.x, fallback.y, step);
        return;
      }
      const rect = rectOf(def, obstacle.tile, obstacle.facing);
      // A wall falls of itself in front of a unit that walks through walls.
      const crushed = mover.crushesWalls && def.category === 'wall';
      if (!crushed && inReach(unit, rect, mover.reach)) {
        attack(ctx, unit, body, obstacle.id, rectCentre(rect));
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
  // If a defender is completely sealed inside a non-wall building courtyard, leap cleanly out!
  if (route.kind === 'lost' && mover.side === 'defender') {
    const escape = findPocketEscape(grid, goal, unit.pos);
    if (escape !== undefined) {
      crossWalls(
        ctx,
        unit,
        body,
        grid,
        mover.side,
        { way: 'leap', ms: DEFENDER_WALL_LEAP_MS },
        escape,
        true,
      );
      return;
    }
  }
  // As close as the map can bring it, or no map at all: make straight for it.
  walkToward(unit, fallback.x, fallback.y, step);
}

/** Everything a unit's turn works with. */
interface Turn {
  readonly unit: SimUnit;
  readonly body: Body;
  readonly grid: NavGrid;
  readonly mover: Mover;
}

/**
 * Walks to the spot the player sent the unit to, which comes before anything
 * else. True while it is still on its way.
 */
function headForSpot(ctx: Ctx, turn: Turn): boolean {
  const { unit, body, grid, mover } = turn;
  if (unit.order?.kind !== 'point') return false;
  const spot = unit.order.at;
  const reach = radiusOf(body) + SPOT_REACH;
  const dx = fx.sub(spot.x, unit.pos.x);
  const dy = fx.sub(spot.y, unit.pos.y);
  if (fx.lengthSq(dx, dy) <= reach * reach) {
    unit.order = null;
    return false;
  }
  unit.target = null;
  const goal: Goal = {
    kind: 'spot',
    key: `p${tileAt(grid, spot.x, spot.y)}`,
    x: spot.x,
    y: spot.y,
  };
  advance(ctx, unit, body, grid, mover, goal, spot);
  return true;
}

/** The enemy unit with this id, if `unit` can still fight it. */
function enemyOf(ctx: Ctx, unit: SimUnit, body: Body, id: number): SimUnit | undefined {
  const { state } = ctx;
  const foe = findById(state.units, id);
  if (foe === undefined || !inTheFight(foe) || foe.island !== unit.island) return undefined;
  if (defendsIsland(state, foe) === defendsIsland(state, unit)) return undefined;
  const weapon = body.attack;
  const layer = bodyOf(ctx, foe)?.layer;
  if (weapon === undefined || layer === undefined) return undefined;
  return weapon.hits === 'both' || weapon.hits === layer ? foe : undefined;
}

/** The foe a unit is fighting, for as long as it stays near. Further off, it is let go. */
function heldFoe(ctx: Ctx, unit: SimUnit, body: Body): SimUnit | undefined {
  if (unit.foe === null) return undefined;
  const foe = enemyOf(ctx, unit, body, unit.foe);
  const limit = fixedFromMilli(ctx.index.data.rules.raid.engageMilli);
  if (foe !== undefined && distanceSq(unit, foe) <= limit * limit) return foe;
  unit.foe = null;
  return undefined;
}

/** The nearest enemy unit that is near enough to go for. Equal distances go to the lower id. */
function nearestEnemy(ctx: Ctx, unit: SimUnit, body: Body): SimUnit | undefined {
  const limit = fixedFromMilli(ctx.index.data.rules.raid.engageMilli);
  let best: SimUnit | undefined;
  let bestDistance = limit * limit;
  for (const other of ctx.unitsOn[unit.island] ?? []) {
    if (other === unit) continue;
    const distance = distanceSq(unit, other);
    if (distance > bestDistance || (best !== undefined && distance === bestDistance)) continue;
    if (enemyOf(ctx, unit, body, other.id) === undefined) continue;
    best = other;
    bestDistance = distance;
  }
  return best;
}

/** Goes for an enemy unit: attacks it when it is in reach, and closes in on it otherwise. */
function fight(ctx: Ctx, turn: Turn, foe: SimUnit): void {
  const { unit, body, grid, mover } = turn;
  const foeBody = bodyOf(ctx, foe);
  const reach = mover.reach + (foeBody === undefined ? 0 : radiusOf(foeBody)) + NEAR;
  if (distanceSq(unit, foe) <= reach * reach) {
    attack(ctx, unit, body, foe.id, foe.pos);
    return;
  }
  unit.target = foe.id;
  const goal: Goal = {
    kind: 'spot',
    key: `p${tileAt(grid, foe.pos.x, foe.pos.y)}`,
    x: foe.pos.x,
    y: foe.pos.y,
  };
  advance(ctx, unit, body, grid, mover, goal, foe.pos);
}

/** Carries on with an order to attack a unit. True while that unit is still there to fight. */
function obeyAttackOrder(ctx: Ctx, turn: Turn): boolean {
  const { unit, body } = turn;
  if (unit.order?.kind !== 'unit') return false;
  const ordered = enemyOf(ctx, unit, body, unit.order.unit);
  if (ordered === undefined) {
    unit.order = null;
    return false;
  }
  fight(ctx, turn, ordered);
  return true;
}

function standDown(unit: SimUnit): void {
  unit.state = 'idle';
  unit.goal = null;
  unit.target = null;
}

/** The turn of a unit that attacks the island it stands on: a raider, or a Paragon on a raid. */
function raiderTurn(ctx: Ctx, turn: Turn): void {
  const { state, index } = ctx;
  const { unit, body, grid, mover } = turn;
  if (headForSpot(ctx, turn) || obeyAttackOrder(ctx, turn)) return;

  // A Paragon told to attack a structure keeps at it whatever attacks it.
  // Anything else turns on a unit that attacked it for as long as it is near.
  const told =
    unit.kind === 'paragon' &&
    unit.order?.kind === 'structure' &&
    standing(findById(state.structures, unit.order.structure));
  if (!told) {
    const foe = heldFoe(ctx, unit, body);
    if (foe !== undefined) {
      fight(ctx, turn, foe);
      return;
    }
  }

  const goal = chooseGoal(ctx, unit, body);
  const def = goal === undefined ? undefined : index.structure(goal.type);
  if (goal === undefined || def === undefined || body.attack === undefined) {
    standDown(unit);
    return;
  }
  unit.goal = goal.id;
  const rect = rectOf(def, goal.tile, goal.facing);
  if (inReach(unit, rect, mover.reach)) {
    attack(ctx, unit, body, goal.id, rectCentre(rect));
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

/**
 * The turn of a unit that guards the island it stands on: a Paragon at home,
 * or a defending squad. It goes for the nearest raider that comes near and
 * stays on it until it falls or gets away.
 */
function guardTurn(ctx: Ctx, turn: Turn): void {
  const { unit, body } = turn;
  if (headForSpot(ctx, turn) || obeyAttackOrder(ctx, turn)) return;
  // There is nothing on its own island to be told to break.
  unit.order = null;
  const foe = heldFoe(ctx, unit, body) ?? nearestEnemy(ctx, unit, body);
  if (foe === undefined) {
    standDown(unit);
    return;
  }
  unit.foe = foe.id;
  fight(ctx, turn, foe);
}

// ---------------------------------------------------------------------------
// Mending
// ---------------------------------------------------------------------------

/**
 * The nearest wounded ally on the ground, or the nearest whole ally on the
 * ground when nobody is wounded. Equal distances go to the lower id.
 */
function nearestAlly(ctx: Ctx, unit: SimUnit): SimUnit | undefined {
  const { state } = ctx;
  const side = defendsIsland(state, unit);
  let bestWounded: SimUnit | undefined;
  let bestWoundedDist = 0;
  let bestWhole: SimUnit | undefined;
  let bestWholeDist = 0;
  for (const other of ctx.unitsOn[unit.island] ?? []) {
    if (other === unit || !inTheFight(other) || defendsIsland(state, other) !== side) continue;
    if (bodyOf(ctx, other)?.layer !== 'ground') continue;
    const distance = distanceSq(unit, other);
    if (other.hp < other.maxHp) {
      if (bestWounded === undefined || distance < bestWoundedDist) {
        bestWounded = other;
        bestWoundedDist = distance;
      }
    } else if (bestWounded === undefined) {
      if (bestWhole === undefined || distance < bestWholeDist) {
        bestWhole = other;
        bestWholeDist = distance;
      }
    }
  }
  return bestWounded ?? bestWhole;
}

/**
 * The turn of a unit that heals, on whichever side it is. It keeps by the
 * nearest wounded ally on the ground and mends it whenever it can. While
 * nobody is wounded it keeps by the nearest ally on the ground, to be there
 * when somebody is. It attacks nothing, so the only order it takes is to go
 * to a spot.
 */
function mendTurn(ctx: Ctx, turn: Turn, mending: Mending): void {
  const { state, events } = ctx;
  const { unit, body, grid, mover } = turn;
  if (headForSpot(ctx, turn)) return;
  unit.order = null;
  unit.goal = null;
  unit.foe = null;
  const ally = nearestAlly(ctx, unit);
  const allyBody = ally === undefined ? undefined : bodyOf(ctx, ally);
  if (ally === undefined || allyBody === undefined) {
    standDown(unit);
    return;
  }
  const reach = radiusOf(body) + mending.range + radiusOf(allyBody) + NEAR;
  if (distanceSq(unit, ally) > reach * reach) {
    unit.target = ally.id;
    const goal: Goal = {
      kind: 'spot',
      key: `p${tileAt(grid, ally.pos.x, ally.pos.y)}`,
      x: ally.pos.x,
      y: ally.pos.y,
    };
    advance(ctx, unit, body, grid, mover, goal, ally.pos);
    return;
  }
  if (ally.hp >= ally.maxHp) {
    // Beside one that needs nothing: it waits.
    unit.state = 'idle';
    unit.target = null;
    return;
  }

  // Like an attack: it starts now, and takes effect after the wind-up.
  unit.target = ally.id;
  unit.state = 'attacking';
  if (state.tick < unit.attackReadyTick) return;
  const dx = fx.sub(ally.pos.x, unit.pos.x);
  const dy = fx.sub(ally.pos.y, unit.pos.y);
  if (dx !== 0 || dy !== 0) unit.facing = fx.atan2(dy, dx);
  unit.attackReadyTick = state.tick + mending.cooldownTicks;
  unit.strikeTarget = ally.id;
  events.push({
    tick: state.tick,
    type: 'unitAttacked',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    target: ally.id,
  });
  if (mending.windupTicks === 0) strike(ctx, unit, body);
  else unit.strikeTick = state.tick + mending.windupTicks;
}

/**
 * The moment a mend takes effect: every wounded ally on the ground near the
 * one the healer tends gets hit points back, up to full strength. Nothing
 * happens if that ally is gone, or got clear of the healer during the wind-up.
 */
function mendAround(ctx: Ctx, unit: SimUnit, body: Body, mending: Mending, id: number): void {
  const { state, events } = ctx;
  const tended = findById(state.units, id);
  if (tended === undefined || !inTheFight(tended) || tended.island !== unit.island) return;
  const tendedBody = bodyOf(ctx, tended);
  if (tendedBody === undefined) return;
  const reach = radiusOf(body) + mending.range + radiusOf(tendedBody) + BLOW_SLACK;
  if (distanceSq(unit, tended) > reach * reach) return;
  const amount = healOf(body, unit.level);
  if (amount <= 0) return;

  const side = defendsIsland(state, unit);
  const healed: number[] = [];
  for (const ally of ctx.unitsOn[unit.island] ?? []) {
    if (!inTheFight(ally) || ally.hp >= ally.maxHp) continue;
    if (defendsIsland(state, ally) !== side) continue;
    const allyBody = bodyOf(ctx, ally);
    if (allyBody?.layer !== 'ground') continue;
    const within = mending.radius + radiusOf(allyBody);
    if (distanceSq(tended, ally) > within * within) continue;
    ally.hp = Math.min(ally.maxHp, ally.hp + amount);
    healed.push(ally.id);
  }
  if (healed.length === 0) return;
  events.push({
    tick: state.tick,
    type: 'unitMended',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    target: tended.id,
    at: { x: tended.pos.x, y: tended.pos.y },
    units: healed,
  });
}

/** Every wall that a unit which walks through walls has walked into comes down. */
function crushWalls(ctx: Ctx, unit: SimUnit, body: Body): void {
  const { index } = ctx;
  const radius = radiusOf(body);
  for (const structure of structuresOnIsland(ctx, unit.island)) {
    if (structure.state === 'destroyed') continue;
    const def = index.structure(structure.type);
    if (def?.category !== 'wall') continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    if (distanceSqToRect(rect, unit.pos) > radius * radius) continue;
    damageStructure(ctx, structure, def, structure.hp, unit.id, unit.facing);
  }
}

function updateUnit(ctx: Ctx, unit: SimUnit): void {
  const { state } = ctx;
  // Gone this tick, or in the air: nothing to decide. A throw ends a run-up.
  if (unit.hp <= 0) return;
  if (unit.state === 'airborne' || unit.state === 'falling') {
    unit.run = fx.ZERO;
    return;
  }
  if (state.tick < unit.stunnedUntilTick) {
    unit.state = 'stunned';
    unit.run = fx.ZERO;
    unit.strikeTick = null;
    unit.strikeTarget = null;
    unit.cast = null;
    return;
  }

  // A power that has been started holds the Paragon in place until it takes effect.
  if (unit.cast !== null) {
    if (state.tick < unit.cast.tick) {
      unit.state = 'attacking';
      return;
    }
    finishCast(ctx, unit);
    // A power that goes on, such as a Tempest Run, holds it for its next step.
    if (unit.cast !== null) {
      unit.state = 'attacking';
      return;
    }
  }
  const body = bodyOf(ctx, unit);
  if (body === undefined) return;

  // So does an attack that has started, until it lands.
  if (unit.strikeTick !== null) {
    if (state.tick < unit.strikeTick) return;
    strike(ctx, unit, body);
  }

  const grid = gridOf(ctx, unit.island);
  if (grid === undefined) return;
  const defending = defendsIsland(state, unit);
  // The island's own side leaves its own walls standing.
  if (!defending && crushesWalls(body)) crushWalls(ctx, unit, body);
  const turn: Turn = { unit, body, grid, mover: moverOf(ctx, unit, body) };
  const fromX = unit.pos.x;
  const fromY = unit.pos.y;
  const mending = mendingOf(body);
  if (mending !== undefined) mendTurn(ctx, turn, mending);
  else if (defending) guardTurn(ctx, turn);
  else raiderTurn(ctx, turn);

  // A unit whose blows grow with its charge counts the ground it covered.
  const charge = chargeOf(body);
  if (charge !== undefined) {
    const covered = fx.length(fx.sub(unit.pos.x, fromX), fx.sub(unit.pos.y, fromY));
    unit.run = fx.min(charge.fullRun, fx.add(unit.run, covered));
  }
}

/** Gives every unit its turn, in rising id order. */
export function advanceUnits(ctx: Ctx): void {
  for (const unit of ctx.state.units) updateUnit(ctx, unit);
}
