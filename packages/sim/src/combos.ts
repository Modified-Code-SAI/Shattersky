/**
 * Shattersky 2.0: Deterministic Elemental Cross-Ability Combos.
 *
 * Three core elemental reactions:
 * - `singularity`: Starstrike + Gravity Well within 2.5s (50 ticks) & overlapping radius
 *   -> pulls nearby enemy units inward, deals bonus area damage, applies +60% rim knockback.
 * - `arcOverload`: Lightning Dash or Stormpiercer hitting inside/near Static Field
 *   -> chains 1.2s (24 ticks) stun + bonus damage across up to 4 enemy units/structures.
 * - `firestormSweep`: Gust sweeping across Flarecaster / Sunlance / magmaFissure
 *   -> widening scorching lane dealing bonus damage and stripping Ward shields.
 *
 * Strictly whole-number / Fixed-point math only (zero Math.random, zero floats).
 */
import { sumRelicModifiers } from '@shattersky/data';
import {
  fixedFromMilli,
  type Angle,
  type ComboKind,
  type EntityId,
  type Fixed,
  type IslandId,
  type PlayerId,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, radiusOf } from './bodies.ts';
import { damageStructure, damageUnit, knockBack, standing, trySpawnRimCrumble } from './combat.ts';
import {
  defendsIsland,
  inTheFight,
  isTrap,
  seatDefends,
  structuresOnIsland,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import {
  coneFrom,
  coneReachesPoint,
  coneReachesRect,
  distanceSqToRect,
  rectCentre,
  rectOf,
} from './geometry.ts';
import type { SimStructure, SimUnit, SimZone } from './state.ts';
import { drawIn } from './traps.ts';

/** Maximum time window between Gravity Well and Starstrike for Singularity (2.5s = 50 ticks). */
export const SINGULARITY_WINDOW_TICKS = 50;
/** Base bonus damage dealt by Singularity before relic `comboDamagePermille`. */
export const SINGULARITY_BONUS_DAMAGE = 120;
/** Starstrike baseline knockback push used for Singularity's +60% rim knockback. */
export const SINGULARITY_BASE_KNOCKBACK = 400_000;
/** Rim knockback multiplier in permille for Singularity (+60% = 1600). */
export const SINGULARITY_KNOCKBACK_PERMILLE = 1600;
/** Inward gravitational pull step applied to nearby enemies on Singularity detonation. */
export const SINGULARITY_PULL_STEP = fixedFromMilli(1500);
/** Minimum Singularity combo blast radius. */
export const SINGULARITY_MIN_RADIUS = fixedFromMilli(3500);

/** Stun duration chained by Arc Overload (1.2s = 24 ticks). */
export const ARC_OVERLOAD_STUN_TICKS = 24;
/** Maximum enemy units/structures chained by Arc Overload. */
export const ARC_OVERLOAD_MAX_TARGETS = 4;
/** Base bonus damage dealt by Arc Overload before relic `comboDamagePermille`. */
export const ARC_OVERLOAD_BONUS_DAMAGE = 95;
/** Proximity margin ("near") around Static Field for Arc Overload detection. */
export const ARC_OVERLOAD_NEAR_MARGIN = fixedFromMilli(1500);
/** Minimum chain search radius for Arc Overload. */
export const ARC_OVERLOAD_CHAIN_RADIUS = fixedFromMilli(5500);

/** Base bonus damage dealt by Firestorm Sweep before relic `comboDamagePermille`. */
export const FIRESTORM_BONUS_DAMAGE = 120;
/** Length of Firestorm Sweep's widening scorching lane. */
export const FIRESTORM_LANE_LENGTH = fixedFromMilli(8000);
/** Far-end width of Firestorm Sweep's widening scorching lane. */
export const FIRESTORM_LANE_WIDTH = fixedFromMilli(6000);

function unitsOnIsland(ctx: Ctx, islandId: IslandId): readonly SimUnit[] {
  if (ctx.unitsOn.length > 0) return ctx.unitsOn[islandId] ?? [];
  return ctx.state.units.filter((unit) => unit.island === islandId);
}

function circlesOverlap(a: Vec2, radiusA: Fixed, b: Vec2, radiusB: Fixed): boolean {
  const reach = radiusA + radiusB;
  return fx.lengthSq(fx.sub(a.x, b.x), fx.sub(a.y, b.y)) <= reach * reach;
}

function relicModifiersOf(ctx: Ctx) {
  return sumRelicModifiers(ctx.state.expedition?.activeRelics ?? []);
}

function scaleComboDamage(ctx: Ctx, baseDamage: number): number {
  const mods = relicModifiersOf(ctx);
  return Math.max(1, Math.trunc((baseDamage * (1000 + mods.comboDamagePermille)) / 1000));
}

function applyStun(unit: SimUnit, untilTick: number): void {
  unit.stunnedUntilTick = Math.max(unit.stunnedUntilTick, untilTick);
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  if (unit.state !== 'airborne') unit.state = 'stunned';
}

function stripWardShield(ctx: Ctx, structure: SimStructure): void {
  const { state } = ctx;
  if (state.tick < structure.wardedUntilTick) {
    structure.wardedUntilTick = 0;
    structure.wardParried = false;
  }
  for (const zone of state.zones) {
    if (zone.behaviour === 'ward' && zone.structure === structure.id && zone.endTick > state.tick) {
      zone.endTick = state.tick;
    }
  }
}

// ---------------------------------------------------------------------------
// Combo 1: Singularity (Starstrike + Gravity Well)
// ---------------------------------------------------------------------------

function findSingularityPartnerRadius(
  ctx: Ctx,
  triggerAbility: string,
  owner: PlayerId,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
): Fixed | null {
  const { state } = ctx;
  const casterDefends = seatDefends(state, owner, island);

  if (triggerAbility === 'starstrike') {
    for (const zone of state.zones) {
      if (zone.island !== island) continue;
      if (zone.behaviour !== 'gravityWell' && zone.ability !== 'gravityWell') continue;
      if (seatDefends(state, zone.owner, island) !== casterDefends) continue;
      if (state.tick < zone.startTick || state.tick > zone.endTick) continue;
      if (state.tick - zone.startTick > SINGULARITY_WINDOW_TICKS) continue;
      if (circlesOverlap(at, radius, zone.at, zone.radius)) return zone.radius;
    }
    return null;
  }

  if (triggerAbility === 'gravityWell') {
    for (const shot of state.projectiles) {
      if (shot.island !== island || shot.visual !== 'starstrike') continue;
      if (seatDefends(state, shot.owner, island) !== casterDefends) continue;
      if (state.tick < shot.launchTick) continue;
      if (state.tick - shot.launchTick > SINGULARITY_WINDOW_TICKS) continue;
      if (circlesOverlap(at, radius, shot.to, shot.splash)) return shot.splash;
    }
    return null;
  }

  return null;
}

function triggerSingularity(
  ctx: Ctx,
  owner: PlayerId,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
  partnerRadius: Fixed,
): void {
  const { state, index, events } = ctx;
  const islandObj = state.islands[island];
  const casterDefends = seatDefends(state, owner, island);
  const comboRadius = fx.max(fx.max(radius, partnerRadius), SINGULARITY_MIN_RADIUS);
  const damage = scaleComboDamage(ctx, SINGULARITY_BONUS_DAMAGE);
  const mods = relicModifiersOf(ctx);
  const baseRimPush = Math.trunc(
    (SINGULARITY_BASE_KNOCKBACK * SINGULARITY_KNOCKBACK_PERMILLE) / 1000,
  );
  const knockbackPush =
    mods.knockbackPermille > 0
      ? Math.trunc((baseRimPush * (1000 + mods.knockbackPermille)) / 1000)
      : baseRimPush;
  const enemySide = casterDefends ? 'raider' : 'defender';

  const affected: EntityId[] = [];
  for (const unit of unitsOnIsland(ctx, island)) {
    if (!inTheFight(unit) || defendsIsland(state, unit) === casterDefends) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const reach = comboRadius + radiusOf(body);
    if (fx.lengthSq(fx.sub(unit.pos.x, at.x), fx.sub(unit.pos.y, at.y)) > reach * reach) continue;

    affected.push(unit.id);
    // Compress nearby enemies inward toward the singularity core first.
    drawIn(ctx, at, unit, body, SINGULARITY_PULL_STEP, body.layer === 'air' ? null : enemySide);
    // Apply bonus area damage.
    damageUnit(ctx, unit, damage, null);
    if (!inTheFight(unit)) continue;
    // Fling surviving enemies outward toward the island rim with +60% rim knockback.
    let rimDir: Angle = 0;
    if (islandObj !== undefined) {
      const rx = fx.sub(unit.pos.x, islandObj.centre.x);
      const ry = fx.sub(unit.pos.y, islandObj.centre.y);
      if (rx !== 0 || ry !== 0) {
        rimDir = fx.atan2(ry, rx);
      } else {
        const ax = fx.sub(at.x, islandObj.centre.x);
        const ay = fx.sub(at.y, islandObj.centre.y);
        rimDir = ax !== 0 || ay !== 0 ? fx.atan2(ay, ax) : 0;
      }
    }
    knockBack(ctx, unit, body, knockbackPush, rimDir);
  }

  if (!casterDefends) {
    const radiusSq = comboRadius * comboRadius;
    for (const structure of structuresOnIsland(ctx, island)) {
      if (!standing(structure) || structure.hidden || isTrap(index, structure)) continue;
      const def = index.structure(structure.type);
      if (def === undefined) continue;
      const rect = rectOf(def, structure.tile, structure.facing);
      if (distanceSqToRect(rect, at) > radiusSq) continue;
      affected.push(structure.id);
      const centre = rectCentre(rect);
      const away = fx.atan2(fx.sub(centre.y, at.y), fx.sub(centre.x, at.x));
      damageStructure(ctx, structure, def, damage, null, away);
    }
  }

  trySpawnRimCrumble(ctx, island, at);

  events.push({
    tick: state.tick,
    type: 'comboTriggered',
    kind: 'singularity',
    owner,
    island,
    at: { x: at.x, y: at.y },
    radius: comboRadius,
    affected: affected.sort((a, b) => a - b),
  });
}

// ---------------------------------------------------------------------------
// Combo 2: Arc Overload (Lightning Dash / Stormpiercer + Static Field)
// ---------------------------------------------------------------------------

function findOverloadedStaticField(
  ctx: Ctx,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
): SimZone | undefined {
  const { state } = ctx;
  const searchRadius = fx.add(radius, ARC_OVERLOAD_NEAR_MARGIN);
  for (const zone of state.zones) {
    if (zone.island !== island) continue;
    if (zone.behaviour !== 'staticField' && zone.ability !== 'staticField') continue;
    if (state.tick < zone.startTick || state.tick > zone.endTick) continue;
    if (circlesOverlap(at, searchRadius, zone.at, zone.radius)) return zone;
  }
  return undefined;
}

type ChainCandidate =
  | {
      readonly kind: 'unit';
      readonly id: EntityId;
      readonly distSq: number;
      readonly unit: SimUnit;
    }
  | {
      readonly kind: 'structure';
      readonly id: EntityId;
      readonly distSq: number;
      readonly structure: SimStructure;
    };

function triggerArcOverload(
  ctx: Ctx,
  owner: PlayerId,
  island: IslandId,
  at: Vec2,
  field: SimZone,
): void {
  const { state, index, events } = ctx;
  const casterDefends = seatDefends(state, owner, island);
  const chainRadius = fx.max(
    fx.add(field.radius, ARC_OVERLOAD_NEAR_MARGIN),
    ARC_OVERLOAD_CHAIN_RADIUS,
  );
  const damage = scaleComboDamage(ctx, ARC_OVERLOAD_BONUS_DAMAGE);
  const stunUntil = state.tick + ARC_OVERLOAD_STUN_TICKS;

  const candidates: ChainCandidate[] = [];
  for (const unit of unitsOnIsland(ctx, island)) {
    if (!inTheFight(unit) || defendsIsland(state, unit) === casterDefends) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const reach = chainRadius + radiusOf(body);
    const distSq = fx.lengthSq(fx.sub(unit.pos.x, at.x), fx.sub(unit.pos.y, at.y));
    if (distSq > reach * reach) continue;
    candidates.push({ kind: 'unit', id: unit.id, distSq, unit });
  }

  if (!casterDefends) {
    const chainRadiusSq = chainRadius * chainRadius;
    for (const structure of structuresOnIsland(ctx, island)) {
      if (!standing(structure) || structure.hidden || isTrap(index, structure)) continue;
      const def = index.structure(structure.type);
      if (def === undefined) continue;
      const rect = rectOf(def, structure.tile, structure.facing);
      const distSq = distanceSqToRect(rect, at);
      if (distSq > chainRadiusSq) continue;
      candidates.push({ kind: 'structure', id: structure.id, distSq, structure });
    }
  }

  candidates.sort((a, b) => a.distSq - b.distSq || a.id - b.id);
  const chosen = candidates.slice(0, ARC_OVERLOAD_MAX_TARGETS);
  const affected: EntityId[] = [];

  for (const target of chosen) {
    affected.push(target.id);
    if (target.kind === 'unit') {
      damageUnit(ctx, target.unit, damage, null);
      if (inTheFight(target.unit)) applyStun(target.unit, stunUntil);
    } else {
      const def = index.structure(target.structure.type);
      if (def === undefined) continue;
      const centre = rectCentre(rectOf(def, target.structure.tile, target.structure.facing));
      const away = fx.atan2(fx.sub(centre.y, at.y), fx.sub(centre.x, at.x));
      damageStructure(ctx, target.structure, def, damage, null, away);
      if (standing(target.structure)) {
        target.structure.attackReadyTick = Math.max(target.structure.attackReadyTick, stunUntil);
        target.structure.strikeTick = null;
      }
    }
  }

  events.push({
    tick: state.tick,
    type: 'comboTriggered',
    kind: 'arcOverload',
    owner,
    island,
    at: { x: at.x, y: at.y },
    radius: chainRadius,
    affected: affected.sort((a, b) => a - b),
  });
}

// ---------------------------------------------------------------------------
// Combo 3: Firestorm Sweep (Gust + Flarecaster / Sunlance / magmaFissure)
// ---------------------------------------------------------------------------

function resolveSweepDirection(
  ctx: Ctx,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
  explicitDir: Angle | null | undefined,
): Angle {
  if (explicitDir !== undefined && explicitDir !== null) return explicitDir;
  const { state } = ctx;
  for (const zone of state.zones) {
    if (zone.island !== island) continue;
    if (zone.behaviour !== 'gust' && zone.ability !== 'gust') continue;
    if (zone.direction === null) continue;
    if (state.tick < zone.startTick || state.tick > zone.endTick) continue;
    if (circlesOverlap(at, radius, zone.at, zone.radius)) return zone.direction;
  }
  const islandObj = state.islands[island];
  if (islandObj !== undefined) {
    const dx = fx.sub(islandObj.centre.x, at.x);
    const dy = fx.sub(islandObj.centre.y, at.y);
    if (dx !== 0 || dy !== 0) return fx.atan2(dy, dx);
  }
  return 0;
}

function hasFireSourceInSweep(
  ctx: Ctx,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
  laneDir: Angle,
): boolean {
  const { state, index } = ctx;
  const cone = coneFrom(at, laneDir, FIRESTORM_LANE_LENGTH, FIRESTORM_LANE_WIDTH);
  const radiusSq = radius * radius;

  // 1. Living, active (non-stunned) Flarecaster unit in the Gust origin or sweep cone.
  for (const unit of unitsOnIsland(ctx, island)) {
    if (
      !inTheFight(unit) ||
      unit.type !== 'flarecaster' ||
      unit.state === 'stunned' ||
      state.tick < unit.stunnedUntilTick
    ) {
      continue;
    }
    const body = bodyOf(ctx, unit);
    const unitR = body === undefined ? fx.ZERO : radiusOf(body);
    if (circlesOverlap(at, radius, unit.pos, unitR) || coneReachesPoint(cone, unit.pos, unitR)) {
      return true;
    }
  }

  // 2. In-flight Flarecaster projectile in the Gust origin or sweep cone.
  for (const shot of state.projectiles) {
    if (shot.island !== island || shot.visual !== 'flareShot') continue;
    if (
      circlesOverlap(at, radius, shot.to, shot.splash) ||
      coneReachesPoint(cone, shot.to, shot.splash) ||
      coneReachesPoint(cone, shot.from, fx.ZERO)
    ) {
      return true;
    }
  }

  // 3. Standing Sunlance structure in the Gust origin or sweep cone.
  for (const structure of structuresOnIsland(ctx, island)) {
    if (!standing(structure) || structure.type !== 'sunlance') continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    if (distanceSqToRect(rect, at) <= radiusSq || coneReachesRect(cone, rect)) {
      return true;
    }
  }

  // 4. Active magmaFissure biome hazard in the Gust origin or sweep cone.
  for (const hazard of state.hazards) {
    if (hazard.island !== island || hazard.kind !== 'magmaFissure') continue;
    if (state.tick > hazard.activeUntilTick) continue;
    if (
      circlesOverlap(at, radius, hazard.at, hazard.radius) ||
      coneReachesPoint(cone, hazard.at, hazard.radius)
    ) {
      return true;
    }
  }

  return false;
}

function findOverlappingGustZone(
  ctx: Ctx,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
): SimZone | undefined {
  const { state } = ctx;
  for (const zone of state.zones) {
    if (zone.island !== island) continue;
    if (zone.behaviour !== 'gust' && zone.ability !== 'gust') continue;
    if (state.tick < zone.startTick || state.tick > zone.endTick) continue;
    if (circlesOverlap(at, radius, zone.at, zone.radius)) return zone;
  }
  return undefined;
}

function triggerFirestormSweep(
  ctx: Ctx,
  owner: PlayerId,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
  laneDir: Angle,
): void {
  const { state, index, events } = ctx;
  const casterDefends = seatDefends(state, owner, island);
  const damage = scaleComboDamage(ctx, FIRESTORM_BONUS_DAMAGE);
  const cone = coneFrom(at, laneDir, FIRESTORM_LANE_LENGTH, FIRESTORM_LANE_WIDTH);
  const radiusSq = radius * radius;
  const affected: EntityId[] = [];

  for (const unit of unitsOnIsland(ctx, island)) {
    if (!inTheFight(unit) || defendsIsland(state, unit) === casterDefends) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const unitR = radiusOf(body);
    if (!circlesOverlap(at, radius, unit.pos, unitR) && !coneReachesPoint(cone, unit.pos, unitR)) {
      continue;
    }
    affected.push(unit.id);
    damageUnit(ctx, unit, damage, null);
  }

  if (!casterDefends) {
    for (const structure of structuresOnIsland(ctx, island)) {
      if (!standing(structure) || structure.hidden || isTrap(index, structure)) continue;
      const def = index.structure(structure.type);
      if (def === undefined) continue;
      const rect = rectOf(def, structure.tile, structure.facing);
      if (distanceSqToRect(rect, at) > radiusSq && !coneReachesRect(cone, rect)) continue;
      affected.push(structure.id);
      // Strip active Ward shields before scorching damage hits.
      stripWardShield(ctx, structure);
      damageStructure(ctx, structure, def, damage, null, laneDir);
    }
  }

  events.push({
    tick: state.tick,
    type: 'comboTriggered',
    kind: 'firestormSweep',
    owner,
    island,
    at: { x: at.x, y: at.y },
    radius: fx.max(radius, fx.scale(FIRESTORM_LANE_LENGTH, 1, 2)),
    affected: affected.sort((a, b) => a - b),
  });
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

/**
 * Evaluates whether casting or impacting `triggerAbility` at `(at, radius)` on
 * `island` completes one of the 3 deterministic Elemental Ability Combos.
 * Returns the triggered `ComboKind`, or `null` if no combo reacted.
 */
export function checkAndTriggerCombo(
  ctx: Ctx,
  triggerAbility: string,
  owner: PlayerId,
  island: IslandId,
  at: Vec2,
  radius: Fixed,
  direction?: Angle | null,
): ComboKind | null {
  // 1. Singularity: Starstrike + Gravity Well within 50 ticks & overlapping radius.
  if (triggerAbility === 'starstrike' || triggerAbility === 'gravityWell') {
    const partnerRadius = findSingularityPartnerRadius(
      ctx,
      triggerAbility,
      owner,
      island,
      at,
      radius,
    );
    if (partnerRadius !== null) {
      triggerSingularity(ctx, owner, island, at, radius, partnerRadius);
      return 'singularity';
    }
    return null;
  }

  // 2. Arc Overload: Lightning Dash or Stormpiercer inside/near Static Field.
  if (
    triggerAbility === 'lightningDash' ||
    triggerAbility === 'stormpiercer' ||
    triggerAbility === 'stormBolt'
  ) {
    const field = findOverloadedStaticField(ctx, island, at, radius);
    if (field !== undefined) {
      triggerArcOverload(ctx, owner, island, at, field);
      return 'arcOverload';
    }
    return null;
  }

  // 3. Firestorm Sweep: Gust sweeping across Flarecaster / Sunlance / magmaFissure.
  if (triggerAbility === 'gust') {
    const laneDir = resolveSweepDirection(ctx, island, at, radius, direction);
    if (hasFireSourceInSweep(ctx, island, at, radius, laneDir)) {
      triggerFirestormSweep(ctx, owner, island, at, radius, laneDir);
      return 'firestormSweep';
    }
    return null;
  }

  if (
    triggerAbility === 'flarecaster' ||
    triggerAbility === 'flareShot' ||
    triggerAbility === 'sunlance' ||
    triggerAbility === 'magmaFissure'
  ) {
    const gust = findOverlappingGustZone(ctx, island, at, radius);
    if (gust !== undefined) {
      const laneDir = resolveSweepDirection(ctx, island, at, radius, direction ?? gust.direction);
      triggerFirestormSweep(ctx, gust.owner, island, at, fx.max(radius, gust.radius), laneDir);
      return 'firestormSweep';
    }
    return null;
  }

  return null;
}
