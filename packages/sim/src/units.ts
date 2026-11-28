/**
 * Squads landing, units choosing targets, walking and attacking, and shots in
 * flight.
 *
 * Skeleton only. Units walk in straight lines with no pathfinding, do not
 * bump into each other, and nothing shoots back at them yet.
 */
import type { AttackDef, StructureDef, TargetPreference, UnitDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  TICK_RATE,
  fixedFromMilli,
  ticksFromMs,
  type Fixed,
} from '@shattersky/protocol';
import { findById, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { closestPointOnRect, distanceSqToRect, rectCentre, rectOf } from './geometry.ts';
import { damageStructure } from './raids.ts';
import { nextRange } from './rng.ts';
import type { SimLanding, SimStructure, SimUnit } from './state.ts';

/** Close enough to count as arrived: about a thousandth of a tile. */
const NEAR = 64 as Fixed;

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

    const first = landing.firstTarget;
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
      attackReadyTick: state.tick,
      strikeTick: null,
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
// Choosing a target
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

function chooseTarget(ctx: Ctx, unit: SimUnit, def: UnitDef): SimStructure | undefined {
  const { state } = ctx;
  // The player's order comes first, for as long as that structure stands.
  if (unit.order?.kind === 'structure') {
    const ordered = findById(state.structures, unit.order.structure);
    if (ordered !== undefined && ordered.state !== 'destroyed') return ordered;
    unit.order = null;
  }
  // Then stay on the current target until it falls.
  if (unit.target !== null) {
    const current = findById(state.structures, unit.target);
    if (current !== undefined && current.state !== 'destroyed') return current;
  }
  // Then what this unit type looks for, or failing that, anything that counts.
  return seek(ctx, unit, def.seeks) ?? seek(ctx, unit, 'nearest');
}

// ---------------------------------------------------------------------------
// Walking and attacking
// ---------------------------------------------------------------------------

/**
 * Walks a unit toward a point, stopping `reach` short of it. Returns true when
 * it was already within reach and did not need to move.
 */
function approach(
  unit: SimUnit,
  target: { x: Fixed; y: Fixed },
  reach: Fixed,
  step: Fixed,
): boolean {
  const dx = fx.sub(target.x, unit.pos.x);
  const dy = fx.sub(target.y, unit.pos.y);
  const distance = fx.length(dx, dy);
  if (distance <= reach + NEAR) return true;
  const travel = fx.min(step, fx.sub(distance, reach));
  unit.facing = fx.atan2(dy, dx);
  unit.pos.x = fx.add(unit.pos.x, fx.scale(dx, travel, distance));
  unit.pos.y = fx.add(unit.pos.y, fx.scale(dy, travel, distance));
  return false;
}

function damageAgainst(attack: AttackDef, damage: number, def: StructureDef): number {
  const bonus = attack.bonusAgainst?.find((entry) => entry.category === def.category);
  return bonus === undefined ? damage : Math.trunc((damage * bonus.permille) / 1000);
}

/** The moment an attack lands: a blow strikes, or a shot leaves. */
function strike(ctx: Ctx, unit: SimUnit, def: UnitDef, attack: AttackDef): void {
  const { state, index, events } = ctx;
  const target = unit.target === null ? undefined : findById(state.structures, unit.target);
  if (target === undefined || target.state === 'destroyed') return;
  const targetDef = index.structure(target.type);
  if (targetDef === undefined) return;
  const damage = damageAgainst(attack, def.levels[unit.level - 1]?.damage ?? 0, targetDef);
  const centre = rectCentre(rectOf(targetDef, target.tile, target.facing));
  const dx = fx.sub(centre.x, unit.pos.x);
  const dy = fx.sub(centre.y, unit.pos.y);
  const direction = fx.atan2(dy, dx);

  if (attack.delivery.kind !== 'projectile') {
    damageStructure(ctx, target, targetDef, damage, unit.id, direction);
    return;
  }

  const perTick = fx.scale(fixedFromMilli(attack.delivery.speedMilliPerSec), 1, TICK_RATE);
  const flightTicks = Math.max(1, Math.ceil(fx.length(dx, dy) / Math.max(1, perTick)));
  const from = {
    x: unit.pos.x,
    y: unit.pos.y,
    z: fx.scale(fixedFromMilli(def.heightMilli), 3, 4),
  };
  const to = { x: centre.x, y: centre.y, z: fx.scale(fixedFromMilli(targetDef.heightMilli), 1, 2) };
  const id = newEntityId(state);
  state.projectiles.push({
    id,
    visual: attack.delivery.visual,
    owner: unit.owner,
    island: unit.island,
    from,
    to,
    launchTick: state.tick,
    landTick: state.tick + flightTicks,
    apex: fx.ZERO,
    source: unit.id,
    target: target.id,
    damage,
  });
  events.push({
    tick: state.tick,
    type: 'projectileFired',
    projectile: id,
    visual: attack.delivery.visual,
    island: unit.island,
    source: unit.id,
    from: { ...from },
    to: { ...to },
    landTick: state.tick + flightTicks,
  });
}

function updateUnit(ctx: Ctx, unit: SimUnit): void {
  const { state, index, events } = ctx;
  // Paragons and defenders come with the simulation thread.
  const def = unit.kind === 'raider' ? index.unit(unit.type) : undefined;
  if (def === undefined) return;
  const attack = def.attack;

  // An attack that has started always finishes.
  if (unit.strikeTick !== null) {
    if (state.tick < unit.strikeTick) return;
    unit.strikeTick = null;
    if (attack !== undefined) strike(ctx, unit, def, attack);
  }

  const step = fx.scale(fixedFromMilli(def.speedMilliPerSec), 1, TICK_RATE);

  if (unit.order?.kind === 'point') {
    if (!approach(unit, unit.order.at, fx.ZERO, step)) {
      unit.state = 'moving';
      unit.target = null;
      return;
    }
    unit.order = null;
  }

  const target = chooseTarget(ctx, unit, def);
  const targetDef = target === undefined ? undefined : index.structure(target.type);
  if (target === undefined || targetDef === undefined || attack === undefined) {
    unit.state = 'idle';
    unit.target = null;
    return;
  }
  unit.target = target.id;

  const rect = rectOf(targetDef, target.tile, target.facing);
  const reach = fixedFromMilli(def.radiusMilli + attack.rangeMilli);
  if (!approach(unit, closestPointOnRect(rect, unit.pos), reach, step)) {
    unit.state = 'moving';
    return;
  }

  unit.state = 'attacking';
  if (state.tick < unit.attackReadyTick) return;
  const centre = rectCentre(rect);
  unit.facing = fx.atan2(fx.sub(centre.y, unit.pos.y), fx.sub(centre.x, unit.pos.x));
  unit.attackReadyTick = state.tick + ticksFromMs(attack.cooldownMs);
  events.push({
    tick: state.tick,
    type: 'unitAttacked',
    unit: unit.id,
    unitType: unit.type,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    target: target.id,
  });
  const windup = ticksFromMs(attack.windupMs);
  if (windup === 0) strike(ctx, unit, def, attack);
  else unit.strikeTick = state.tick + windup;
}

/** Runs every unit for one tick, in rising id order. */
export function advanceUnits(ctx: Ctx): void {
  for (const unit of ctx.state.units) updateUnit(ctx, unit);
}

// ---------------------------------------------------------------------------
// Shots in flight
// ---------------------------------------------------------------------------

/** Lands every shot that has reached its target. */
export function advanceProjectiles(ctx: Ctx): void {
  const { state, index, events } = ctx;
  if (state.projectiles.length === 0) return;
  const landed = state.projectiles.filter((shot) => state.tick >= shot.landTick);
  if (landed.length === 0) return;
  state.projectiles = state.projectiles.filter((shot) => state.tick < shot.landTick);
  for (const shot of landed) {
    events.push({
      tick: state.tick,
      type: 'projectileLanded',
      projectile: shot.id,
      visual: shot.visual,
      island: shot.island,
      at: { ...shot.to },
    });
    const target = findById(state.structures, shot.target);
    const def = target === undefined ? undefined : index.structure(target.type);
    if (target === undefined || def === undefined) continue;
    const direction = fx.atan2(fx.sub(shot.to.y, shot.from.y), fx.sub(shot.to.x, shot.from.x));
    damageStructure(ctx, target, def, shot.damage, shot.source, direction);
  }
}
