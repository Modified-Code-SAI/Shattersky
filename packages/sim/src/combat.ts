/**
 * Harm: what happens when a blow, a blast or a falling tower reaches a unit
 * or a structure.
 */
import { sumRelicModifiers, type StructureDef, type TargetLayers } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type Fixed,
  type IslandId,
  type UnitDeathCause,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, knockbackResistOf, radiusOf, type Body } from './bodies.ts';
import {
  defendsIsland,
  findById,
  hasMutator,
  inTheFight,
  newEntityId,
  structuresOnIsland,
  synergyFor,
  touchRoutes,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import {
  clampInsideRim,
  coneReachesPoint,
  coneReachesRect,
  distanceSqToRect,
  footprintOf,
  rectCentre,
  rectOf,
  type Cone,
} from './geometry.ts';
import { quarterOf } from './nav.ts';
import { paragonLost } from './paragons.ts';
import { tryPerfectWardParry } from './parry-rally.ts';
import { hymnOf } from './powers.ts';
import { structureFell } from './raids.ts';
import { releaseSquad } from './siege.ts';
import { dawnlit } from './sol.ts';
import type { SimBonus, SimRimCrumble, SimStructure, SimUnit } from './state.ts';

/** Topple reach multiplier in permille when a falling tower triggers a Domino Chain-Topple (1.15x). */
export const CHAIN_TOPPLE_REACH_PERMILLE = 1150;
/** Maximum sheared rim crumble hazard notches allowed per island. */
export const MAX_RIM_CRUMBLES_PER_ISLAND = 4;
/** Distance within `island.rimRadius` where heavy blasts or topples shear the cliff rim (3 tiles). */
export const RIM_CRUMBLE_PROXIMITY = fixedFromInt(3);
/** Default radius of a destructible rim crumble gap circle (2 tiles). */
export const RIM_CRUMBLE_RADIUS = fixedFromMilli(2000);
/** Minimum area blast damage required to trigger a destructible rim crumble. */
export const RIM_CRUMBLE_HEAVY_BLAST_DAMAGE = 120;

/** What a blow carries with it. */
export interface Blow {
  readonly damage: number;
  /** Damage multipliers against structure categories. */
  readonly bonus: readonly SimBonus[];
  /** Push given to a unit that is hit. */
  readonly knockback: number;
  /** The unit or structure behind it. Null when there is none. */
  readonly source: number | null;
}

/** True while a structure can be aimed at and harmed. */
export function standing(structure: SimStructure | undefined): structure is SimStructure {
  return structure !== undefined && structure.state !== 'destroyed';
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * Takes a unit out of the fight. It stays in the list, marked by zero hit
 * points, until the end of the tick, so nothing that is walking the list
 * trips over the gap.
 */
export function removeUnit(ctx: Ctx, unit: SimUnit, cause: UnitDeathCause): void {
  if (unit.hp <= 0) return;
  unit.hp = 0;
  unit.target = null;
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  ctx.unitsLeft = true;
  // A fallen Paragon comes back at home after a while.
  if (unit.kind === 'paragon') paragonLost(ctx.state, ctx.index, unit);
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'unitDied',
    unit: unit.id,
    unitType: unit.type,
    owner: unit.owner,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    cause,
  });
  // A siege unit that dies on the island lets out the squad it carried. One
  // that went over the rim takes the squad down with it.
  if (cause !== 'fell') releaseSquad(ctx, unit);
}

/** Takes hit points off a unit. It dies of `cause` when none are left. */
export function damageUnit(
  ctx: Ctx,
  unit: SimUnit,
  amount: number,
  source: number | null,
  cause: UnitDeathCause = 'slain',
): void {
  if (!inTheFight(unit) || amount <= 0) return;
  // In a Dawnbreak of its own side nothing harms it; in a Battle Hymn it takes less harm.
  if (ctx.state.zones.length > 0) {
    const body = bodyOf(ctx, unit);
    if (body !== undefined) {
      if (dawnlit(ctx, unit, body)) return;
      const taken = hymnOf(ctx, unit, body, 'damageTakenPermille');
      if (taken < 1000) amount = Math.max(1, Math.trunc((amount * taken) / 1000));
    }
  }
  const left = Math.max(0, unit.hp - amount);
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'unitDamaged',
    unit: unit.id,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    amount,
    hp: left,
    source,
  });
  if (left === 0) {
    removeUnit(ctx, unit, cause);
    return;
  }
  unit.hp = left;
  drawAttention(ctx, unit, source);
}

/**
 * A unit that is hit by an enemy unit turns on it, unless it already has one
 * to fight. This is how a Paragon or a defending squad draws raiders off the
 * buildings they came for.
 */
function drawAttention(ctx: Ctx, unit: SimUnit, source: number | null): void {
  if (source === null) return;
  const { state } = ctx;
  const current = unit.foe === null ? undefined : findById(state.units, unit.foe);
  if (current !== undefined && inTheFight(current) && current.island === unit.island) return;
  const attacker = findById(state.units, source);
  if (attacker === undefined || attacker === unit || !inTheFight(attacker)) return;
  if (attacker.island !== unit.island) return;
  if (defendsIsland(state, attacker) === defendsIsland(state, unit)) return;
  unit.foe = attacker.id;
}

/**
 * Throws a unit. Its speed is the push divided by its mass, less whatever it
 * resists. It flies in an arc, cannot act until it lands, and is out of the
 * raid if it comes down past the rim.
 */
export function knockBack(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  push: number,
  direction: Angle,
): void {
  if (!inTheFight(unit) || push <= 0) return;
  const physics = ctx.index.data.rules.physics;
  const kept = 1000 - knockbackResistOf(body);
  let effectivePush = hasMutator(ctx.state, 'lowGravity') ? Math.trunc((push * 1300) / 1000) : push;
  if (
    ctx.state.expedition !== null &&
    ctx.state.expedition.activeRelics.length > 0 &&
    defendsIsland(ctx.state, unit)
  ) {
    const kbBonus = sumRelicModifiers(ctx.state.expedition.activeRelics).knockbackPermille;
    if (kbBonus > 0) effectivePush = Math.trunc((effectivePush * (1000 + kbBonus)) / 1000);
  }
  const speedMilli = Math.trunc((effectivePush * kept) / (body.mass * 1000));
  if (speedMilli <= 0 || speedMilli < physics.knockbackMinMilliPerSec) return;

  const speed = fixedFromMilli(speedMilli);
  const perTick = fx.scale(speed, 1, TICK_RATE);
  unit.vel.x = fx.add(unit.vel.x, fx.mul(fx.cos(direction), perTick));
  unit.vel.y = fx.add(unit.vel.y, fx.mul(fx.sin(direction), perTick));
  unit.climb = fx.max(unit.climb, fx.scale(perTick, physics.knockUpPermille, 1000));
  unit.state = 'airborne';
  // Whatever it was in the middle of is lost.
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'unitKnockedBack',
    unit: unit.id,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    direction,
    speed,
  });
}

/** Lands a blow on a unit: the damage, then the push if it lived. */
export function strikeUnit(ctx: Ctx, unit: SimUnit, blow: Blow, direction: Angle): void {
  if (!inTheFight(unit)) return;
  damageUnit(ctx, unit, blow.damage, blow.source);
  if (blow.knockback <= 0 || !inTheFight(unit)) return;
  const body = bodyOf(ctx, unit);
  if (body !== undefined) knockBack(ctx, unit, body, blow.knockback, direction);
}

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

/**
 * Takes hit points off a structure and destroys it when none are left.
 * `toppleToward` is the way the blow was travelling.
 */
export function damageStructure(
  ctx: Ctx,
  structure: SimStructure,
  def: StructureDef,
  amount: number,
  source: number | null,
  toppleToward: Angle,
): void {
  if (structure.state === 'destroyed' || amount <= 0) return;
  // A trap is never harmed: it goes off, or it waits.
  if (def.category === 'trap') return;
  const { state, events } = ctx;
  // A Ward lets nothing through, and a heavy hit inside the 5-tick window triggers a Perfect-Ward Parry.
  if (state.tick < structure.wardedUntilTick) {
    const attacker = source === null ? undefined : findById(state.units, source);
    const attackerPos = attacker === undefined ? null : { x: attacker.pos.x, y: attacker.pos.y };
    tryPerfectWardParry(ctx, structure, amount, attackerPos);
    return;
  }
  const quarter = quarterOf(structure);
  structure.hp = Math.max(0, structure.hp - amount);
  events.push({
    tick: state.tick,
    type: 'structureDamaged',
    structure: structure.id,
    island: structure.island,
    amount,
    hp: structure.hp,
    source,
  });
  if (structure.hp > 0) {
    // A structure that is a quarter weaker is that much quicker to break through.
    if (quarterOf(structure) !== quarter) touchRoutes(state.islands[structure.island]);
    return;
  }

  structure.state = 'destroyed';
  structure.stateEndsTick = null;
  structure.target = null;
  structure.focus = 0;
  structure.strikeTick = null;
  touchRoutes(state.islands[structure.island]);
  events.push({
    tick: state.tick,
    type: 'structureDestroyed',
    structure: structure.id,
    structureType: structure.type,
    owner: structure.owner,
    island: structure.island,
    tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    toppleDirection: def.topples ? toppleToward : null,
  });
  if (def.topples) startTopple(ctx, structure, def, toppleToward);
  structureFell(ctx, structure, def);
}

/** Lands a blow on a structure, with any bonus the blow has against its category. */
export function strikeStructure(
  ctx: Ctx,
  structure: SimStructure,
  def: StructureDef,
  blow: Blow,
  direction: Angle,
): void {
  let amount = blow.damage;
  for (const bonus of blow.bonus) {
    if (bonus.category === def.category) amount = Math.trunc((amount * bonus.permille) / 1000);
  }
  const armorPermille = synergyFor(ctx, structure).damageTakenPermille;
  if (amount > 0 && armorPermille < 1000) {
    amount = Math.max(1, Math.trunc((amount * armorPermille) / 1000));
  }
  damageStructure(ctx, structure, def, amount, blow.source, direction);
}

// ---------------------------------------------------------------------------
// Blasts
// ---------------------------------------------------------------------------

/**
 * Lands a blow on everything within `radius` of a point that the blow is
 * meant for. A defender's blast hits raiders. A raider's blast hits structures
 * and the island's own units. Units are pushed straight away from the point.
 *
 * `reaches` says which units it can harm at all: those on the ground, those
 * that fly, or both. Distance is measured along the ground, so a blast that
 * reaches the air harms a flyer above the spot, and one that does not leaves
 * it alone however near it is. Structures stand on the ground.
 */
export function strikeArea(
  ctx: Ctx,
  islandId: number,
  at: { readonly x: Fixed; readonly y: Fixed },
  radius: Fixed,
  reaches: TargetLayers,
  blow: Blow,
  fromDefender: boolean,
  facing: Angle,
): void {
  const { state, index } = ctx;
  for (const unit of ctx.unitsOn[islandId] ?? []) {
    if (!inTheFight(unit) || defendsIsland(state, unit) === fromDefender) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (reaches !== 'both' && reaches !== body.layer) continue;
    const dx = fx.sub(unit.pos.x, at.x);
    const dy = fx.sub(unit.pos.y, at.y);
    const reach = radius + radiusOf(body);
    if (fx.lengthSq(dx, dy) > reach * reach) continue;
    // A unit standing right on the spot is pushed the way the blow was going.
    strikeUnit(ctx, unit, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
  }
  if (reaches !== 'air' && radius > 0 && blow.damage >= RIM_CRUMBLE_HEAVY_BLAST_DAMAGE) {
    trySpawnRimCrumble(ctx, islandId, at);
  }
  if (fromDefender || reaches === 'air') return;
  for (const structure of structuresOnIsland(ctx, islandId)) {
    if (structure.state === 'destroyed' || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    if (distanceSqToRect(rect, at) > radius * radius) continue;
    const centre = rectCentre(rect);
    const dx = fx.sub(centre.x, at.x);
    const dy = fx.sub(centre.y, at.y);
    strikeStructure(ctx, structure, def, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
  }
}

/**
 * A cone strikes: a breath or a wave that fans out from a point. Everything of
 * the other side that it reaches takes the blow, each thrown away from where
 * the cone starts. Like a blast it harms the layers `reaches` names and no
 * others, measured along the ground, and one made for the air alone leaves
 * the structures be. `facing` is the way a unit right at its start is pushed.
 */
export function strikeCone(
  ctx: Ctx,
  islandId: number,
  cone: Cone,
  reaches: TargetLayers,
  blow: Blow,
  fromDefender: boolean,
  facing: Angle,
): void {
  const { state, index } = ctx;
  for (const unit of ctx.unitsOn[islandId] ?? []) {
    if (!inTheFight(unit) || defendsIsland(state, unit) === fromDefender) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (reaches !== 'both' && reaches !== body.layer) continue;
    if (!coneReachesPoint(cone, unit.pos, radiusOf(body))) continue;
    const dx = fx.sub(unit.pos.x, cone.x);
    const dy = fx.sub(unit.pos.y, cone.y);
    strikeUnit(ctx, unit, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
  }
  if (fromDefender || reaches === 'air') return;
  for (const structure of structuresOnIsland(ctx, islandId)) {
    if (structure.state === 'destroyed' || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    if (!coneReachesRect(cone, rect)) continue;
    const centre = rectCentre(rect);
    const dx = fx.sub(centre.x, cone.x);
    const dy = fx.sub(centre.y, cone.y);
    strikeStructure(ctx, structure, def, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
  }
}

// ---------------------------------------------------------------------------
// Destructible Rim Crumbles
// ---------------------------------------------------------------------------

/**
 * Shears a notch off the outer cliff rim when a heavy blast or toppling tower
 * lands within 3 tiles of `island.rimRadius`. Capped at 4 crumbles per island.
 */
export function trySpawnRimCrumble(
  ctx: Ctx,
  islandId: IslandId,
  at: Vec2,
  radius: Fixed = RIM_CRUMBLE_RADIUS,
): SimRimCrumble | null {
  const { state, events } = ctx;
  const island = state.islands[islandId];
  if (island === undefined) return null;
  if (island.rimCrumbles.length >= MAX_RIM_CRUMBLES_PER_ISLAND) return null;

  const dist = fx.length(fx.sub(at.x, island.centre.x), fx.sub(at.y, island.centre.y));
  const inner = fx.sub(island.rimRadius, RIM_CRUMBLE_PROXIMITY);
  const outer = fx.add(island.rimRadius, RIM_CRUMBLE_PROXIMITY);
  if (dist < inner || dist > outer) return null;

  const spot = clampInsideRim(island, at, island.rimRadius);
  const crumble: SimRimCrumble = {
    id: newEntityId(state),
    island: island.id,
    at: { x: spot.x, y: spot.y },
    radius,
    createdTick: state.tick,
  };
  island.rimCrumbles.push(crumble);
  events.push({
    tick: state.tick,
    type: 'rimCrumble',
    crumble: crumble.id,
    island: island.id,
    at: { x: crumble.at.x, y: crumble.at.y },
    radius: crumble.radius,
  });
  return crumble;
}

// ---------------------------------------------------------------------------
// Toppling
// ---------------------------------------------------------------------------

/** A tall structure starts to fall, away from the blow that destroyed it. */
function startTopple(ctx: Ctx, structure: SimStructure, def: StructureDef, direction: Angle): void {
  const { state, index } = ctx;
  const physics = index.data.rules.physics;
  const { w, h } = footprintOf(def, structure.facing);
  const centre = rectCentre(rectOf(def, structure.tile, structure.facing));
  // It pivots on the edge of its base, so its top comes down its own height away.
  const clear = fx.scale(fixedFromInt(Math.max(w, h)), 1, 2);
  state.topples.push({
    id: newEntityId(state),
    island: structure.island,
    structure: structure.id,
    owner: structure.owner,
    from: { x: centre.x, y: centre.y },
    direction,
    clear,
    reach: fx.add(clear, fixedFromMilli(def.heightMilli)),
    halfWidth: fx.scale(fixedFromInt(Math.min(w, h)), 1, 2),
    landTick: state.tick + ticksFromMs(physics.toppleMs),
    damage: Math.trunc((structure.maxHp * physics.toppleDamagePermille) / 1000),
  });
}

/** Brings down every structure whose fall ends this tick, onto whatever is under it. */
export function advanceTopples(ctx: Ctx): void {
  const { state, index } = ctx;
  if (state.topples.length === 0) return;
  const landing = state.topples.filter((topple) => state.tick >= topple.landTick);
  if (landing.length === 0) return;
  state.topples = state.topples.filter((topple) => state.tick < topple.landTick);

  for (const topple of landing) {
    const along = { x: fx.cos(topple.direction), y: fx.sin(topple.direction) };
    /** True when a disc at (x, y) touches the ground the structure lands on. */
    const under = (x: Fixed, y: Fixed, radius: Fixed): boolean => {
      const dx = fx.sub(x, topple.from.x);
      const dy = fx.sub(y, topple.from.y);
      const forward = fx.mul(dx, along.x) + fx.mul(dy, along.y);
      const sideways = Math.abs(fx.mul(dy, along.x) - fx.mul(dx, along.y));
      return (
        forward >= topple.clear - radius &&
        forward <= topple.reach + radius &&
        sideways <= topple.halfWidth + radius
      );
    };

    // Units of either side, as long as they are on the ground.
    for (const unit of ctx.unitsOn[topple.island] ?? []) {
      if (!inTheFight(unit)) continue;
      const body = bodyOf(ctx, unit);
      if (body?.layer !== 'ground') continue;
      if (!under(unit.pos.x, unit.pos.y, radiusOf(body))) continue;
      damageUnit(ctx, unit, topple.damage, topple.structure, 'crushed');
    }
    // Walls and tall structures (Domino Chain-Topples).
    for (const structure of state.structures) {
      if (structure.island !== topple.island || structure.state === 'destroyed') continue;
      const def = index.structure(structure.type);
      if (def === undefined || (def.category !== 'wall' && !def.topples)) continue;
      const { w, h } = footprintOf(def, structure.facing);
      const centre = rectCentre(rectOf(def, structure.tile, structure.facing));
      const bodyRadius =
        def.category === 'wall' ? fx.ZERO : fx.scale(fixedFromInt(Math.min(w, h)), 1, 2);
      if (!under(centre.x, centre.y, bodyRadius)) continue;
      const topplesBefore = state.topples.length;
      damageStructure(ctx, structure, def, topple.damage, topple.structure, topple.direction);
      if (def.topples && state.topples.length > topplesBefore) {
        for (let i = state.topples.length - 1; i >= topplesBefore; i--) {
          const chained = state.topples[i];
          if (chained?.structure === structure.id) {
            chained.reach = fx.scale(chained.reach, CHAIN_TOPPLE_REACH_PERMILLE, 1000);
            break;
          }
        }
        ctx.events.push({
          tick: state.tick,
          type: 'chainTopple',
          fromStructure: topple.structure,
          toStructure: structure.id,
          island: topple.island,
          at: { x: centre.x, y: centre.y },
          direction: topple.direction,
        });
      }
    }

    // Falling towers impacting within 3 tiles of the outer cliff rim shear a Rim Crumble notch.
    const tip: Vec2 = {
      x: fx.add(topple.from.x, fx.mul(along.x, topple.reach)),
      y: fx.add(topple.from.y, fx.mul(along.y, topple.reach)),
    };
    if (trySpawnRimCrumble(ctx, topple.island, tip) === null) {
      const midReach = fx.scale(fx.add(topple.clear, topple.reach), 1, 2);
      const mid: Vec2 = {
        x: fx.add(topple.from.x, fx.mul(along.x, midReach)),
        y: fx.add(topple.from.y, fx.mul(along.y, midReach)),
      };
      trySpawnRimCrumble(ctx, topple.island, mid);
    }
  }
}
