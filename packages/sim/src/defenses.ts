/**
 * Defenses: structures that fight back.
 *
 * A defense aims at the nearest raider it can reach and stays on it until it
 * falls or gets away, then picks the next. Its weapon runs the same cycle as a
 * unit's attack: a wind-up, the shot, and the rest of the cooldown.
 *
 * Two kinds of weapon do not aim. A cone that is fixed to the way its
 * structure faces waits for a raider to come into the cone, and then strikes
 * whoever is in it. A pulse waits for a raider to come within its reach, and
 * then strikes everyone round the structure.
 *
 * A defense that lies in wait does none of this while it is hidden. It wakes
 * when a raider comes close, takes a moment to rise, and is a defense like
 * any other from then until the raid is over.
 */
import type { AmbushDef, AttackDef, StructureDef } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type EntityId,
  type Fixed,
  type RejectReason,
  type SetTargetPriorityCommand,
} from '@shattersky/protocol';
import { bodyOf, radiusOf } from './bodies.ts';
import { isTargetPriority, isWhole } from './checks.ts';
import { strikeArea, strikeUnit } from './combat.ts';
import {
  defendsIsland,
  findById,
  hasMutator,
  inTheFight,
  levelOf,
  structuresOnIsland,
  synergyFor,
  touchRoutes,
  works,
  type Ctx,
} from './context.ts';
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
import { payForShot, weaponOf } from './modes.ts';
import { stilled } from './powers.ts';
import { dazzled } from './sol.ts';
import { staticSlowOf } from './vessa.ts';
import { veiled } from './zones.ts';
import { breathe, coneLength, fire } from './projectiles.ts';
import type { SimPlayer, SimStructure, SimUnit } from './state.ts';
import { rangeBonusPermilleAt } from './topologies.ts';

/** The ground a weapon that does not aim strikes: always the same, wherever the raiders are. */
type Sweep =
  | {
      readonly kind: 'cone';
      readonly cone: Cone;
      readonly direction: Angle;
      /** From the structure's middle to the side of it the cone leaves by. */
      readonly edge: Fixed;
    }
  | {
      readonly kind: 'pulse';
      readonly centre: { readonly x: Fixed; readonly y: Fixed };
      /** From the structure's middle to the end of the wave. */
      readonly radius: Fixed;
    };

/**
 * The ground a weapon that does not aim strikes. For a cone that is fixed to
 * the way its structure faces: from the structure's middle, with its range
 * counted from the side it faces. For a pulse: a circle round the structure's
 * middle, with its range counted from the nearer pair of its sides. Undefined
 * for every other weapon.
 */
function sweepOf(structure: SimStructure, weapon: AttackDef, rect: Rect): Sweep | undefined {
  const { delivery } = weapon;
  const wide = fx.sub(rect.x1, rect.x0);
  const deep = fx.sub(rect.y1, rect.y0);
  if (delivery.kind === 'pulse') {
    const edge = fx.scale(wide < deep ? wide : deep, 1, 2);
    const radius = fx.add(edge, fixedFromMilli(weapon.rangeMilli));
    return { kind: 'pulse', centre: rectCentre(rect), radius };
  }
  if (delivery.kind !== 'cone' || delivery.fixed !== true) return undefined;
  const direction = angleOfFacing(structure.facing);
  const edge = fx.scale(structure.facing % 2 === 0 ? wide : deep, 1, 2);
  const width = fixedFromMilli(delivery.widthMilli);
  const cone = coneFrom(rectCentre(rect), direction, coneLength(weapon, edge), width);
  return { kind: 'cone', cone, direction, edge };
}

/**
 * True when a weapon can reach a unit: the right layer, and neither too far
 * nor too near. For a weapon that does not aim: the right layer, and with its
 * body on the ground the weapon strikes.
 */
function inRange(
  ctx: Ctx,
  structure: SimStructure,
  weapon: AttackDef,
  rect: Rect,
  unit: SimUnit,
  sweep: Sweep | undefined,
): boolean {
  const body = bodyOf(ctx, unit);
  if (body === undefined) return false;
  if (weapon.hits !== 'both' && weapon.hits !== body.layer) return false;
  // No defense sees a raider under a Veil.
  if (ctx.state.zones.length > 0 && veiled(ctx, unit, body)) return false;
  if (sweep?.kind === 'cone') return coneReachesPoint(sweep.cone, unit.pos, radiusOf(body));
  if (sweep?.kind === 'pulse') {
    // As a blast counts it: from the middle to the unit's edge.
    const reach = sweep.radius + radiusOf(body);
    const dx = fx.sub(unit.pos.x, sweep.centre.x);
    const dy = fx.sub(unit.pos.y, sweep.centre.y);
    return fx.lengthSq(dx, dy) <= reach * reach;
  }
  // Range runs from the structure's edge to the unit's edge, boosted on elevated terraces.
  const island = ctx.state.islands[structure.island];
  const bonusPermille =
    island?.topology === 'terracedOverlook'
      ? rangeBonusPermilleAt(
          island.topology,
          island.sizeTiles,
          structure.tile.tx,
          structure.tile.ty,
        )
      : 1000;
  const effectiveRangeMilli =
    bonusPermille === 1000
      ? weapon.rangeMilli
      : Math.trunc((weapon.rangeMilli * bonusPermille) / 1000);
  const distanceSq = distanceSqToRect(rect, unit.pos);
  const far = fixedFromMilli(effectiveRangeMilli) + radiusOf(body);
  if (distanceSq > far * far) return false;
  if (weapon.minRangeMilli === undefined) return true;
  const near = fixedFromMilli(weapon.minRangeMilli) + radiusOf(body);
  return distanceSq >= near * near;
}

/** True when a structure aims at individual raiders and supports target priority. */
function supportsTargetPriority(def: StructureDef): boolean {
  const weapon = def.weapon;
  if (weapon === undefined || def.massWatch !== undefined) return false;
  if (weapon.delivery.kind === 'pulse') return false;
  if (weapon.delivery.kind === 'cone' && weapon.delivery.fixed === true) return false;
  return true;
}

export function checkSetTargetPriority(
  ctx: Ctx,
  player: SimPlayer,
  command: SetTargetPriorityCommand,
): RejectReason | null {
  if (!isWhole(command.structure) || !isTargetPriority(command.priority)) return 'malformed';
  const structure = findById(ctx.state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  const def = ctx.index.structure(structure.type);
  if (def === undefined || !supportsTargetPriority(def)) return 'unknownType';
  return null;
}

export function applySetTargetPriority(ctx: Ctx, command: SetTargetPriorityCommand): void {
  const structure = findById(ctx.state.structures, command.structure);
  if (structure === undefined) return;
  structure.targetPriority = command.priority;
}

/**
 * Picks a raider in range according to the structure's `targetPriority`:
 * - `'nearest'`: smallest squared distance (ties: lower id)
 * - `'strongest'`: highest current HP (ties: closest, then lower id)
 * - `'weakest'`: lowest current HP (ties: closest, then lower id)
 */
function acquire(
  ctx: Ctx,
  structure: SimStructure,
  weapon: AttackDef,
  rect: Rect,
  sweep: Sweep | undefined,
): SimUnit | undefined {
  const priority = sweep !== undefined ? 'nearest' : structure.targetPriority;
  let best: SimUnit | undefined;
  let bestDistance = 0;
  let bestHp = 0;
  for (const unit of ctx.unitsOn[structure.island] ?? []) {
    if (!inTheFight(unit) || defendsIsland(ctx.state, unit)) continue;
    if (!inRange(ctx, structure, weapon, rect, unit, sweep)) continue;
    const distance = distanceSqToRect(rect, unit.pos);
    const better =
      best === undefined
        ? true
        : priority === 'strongest'
          ? unit.hp > bestHp || (unit.hp === bestHp && distance < bestDistance)
          : priority === 'weakest'
            ? unit.hp < bestHp || (unit.hp === bestHp && distance < bestDistance)
            : distance < bestDistance;
    if (better) {
      best = unit;
      bestDistance = distance;
      bestHp = unit.hp;
    }
  }
  return best;
}

/** The army capacity of the raiders that stand on an island, in thousandths. */
function capacityOn(ctx: Ctx, islandId: number): number {
  let total = 0;
  for (const unit of ctx.unitsOn[islandId] ?? []) {
    if (!inTheFight(unit) || defendsIsland(ctx.state, unit)) continue;
    const def = ctx.index.unit(unit.type);
    // A Paragon and a siege unit take no army capacity.
    if (def === undefined || def.squadSize < 1) continue;
    total += Math.trunc((def.capacity * 1000) / def.squadSize);
  }
  return total;
}

/**
 * The raider in the thick of them: the one a weapon can reach with the most
 * such raiders within the weapon's blast of it, itself among them. A blast
 * counts from its middle to a unit's edge, and so does this. Equal numbers go
 * to the lower id.
 */
function densest(
  ctx: Ctx,
  structure: SimStructure,
  weapon: AttackDef,
  rect: Rect,
): SimUnit | undefined {
  const blast = fixedFromMilli(weapon.splashRadiusMilli ?? 0);
  const seen: SimUnit[] = [];
  const reach: number[] = [];
  for (const unit of ctx.raidersOn[structure.island] ?? []) {
    if (!inTheFight(unit)) continue;
    if (!inRange(ctx, structure, weapon, rect, unit, undefined)) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    seen.push(unit);
    reach.push(blast + radiusOf(body));
  }
  if (seen.length <= 1 || blast === 0) return seen[0];
  let best: SimUnit | undefined;
  let most = 0;
  for (const middle of seen) {
    let near = 0;
    for (let i = 0; i < seen.length; i++) {
      const other = seen[i]!;
      const far = reach[i]!;
      const dx = fx.sub(other.pos.x, middle.pos.x);
      const dy = fx.sub(other.pos.y, middle.pos.y);
      if (fx.lengthSq(dx, dy) <= far * far) near += 1;
    }
    if (near > most) {
      best = middle;
      most = near;
    }
  }
  return best;
}

/**
 * Aims a structure at a raider, or at nothing. A beam that grows on one
 * raider starts again from its own damage on any other.
 */
function aimAt(structure: SimStructure, target: EntityId | null): void {
  if (target !== structure.target) structure.focus = 0;
  structure.target = target;
}

/**
 * The damage of a strike on the raider the structure is aimed at. A beam that
 * grows on one raider does more for every strike in a row on it, up to its
 * most. This strike is counted for the next.
 */
function focused(structure: SimStructure, weapon: AttackDef, damage: number): number {
  const focus = weapon.focus;
  if (focus === undefined) return damage;
  const permille = Math.min(1000 + focus.stepPermille * structure.focus, focus.maxPermille);
  structure.focus++;
  return Math.trunc((damage * permille) / 1000);
}

/** The weapon lets fly at whatever the structure is aimed at. */
function shoot(
  ctx: Ctx,
  structure: SimStructure,
  def: StructureDef,
  weapon: AttackDef,
  rect: Rect,
  sweep: Sweep | undefined,
): void {
  const baseDamage = levelOf(def, structure.level)?.damage ?? 0;
  const damage = hasMutator(ctx.state, 'overchargedSpires')
    ? Math.trunc((baseDamage * 1250) / 1000)
    : baseDamage;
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
  // A weapon that does not aim goes off whoever is still there, or nobody.
  if (sweep?.kind === 'cone') {
    breathe(ctx, { ...shot, edge: sweep.edge }, sweep.direction);
    return;
  }
  if (sweep?.kind === 'pulse' && weapon.delivery.kind === 'pulse') {
    ctx.events.push({
      tick: ctx.state.tick,
      type: 'pulseStruck',
      visual: weapon.delivery.visual,
      island: structure.island,
      source: structure.id,
      at: { x: centre.x, y: centre.y },
      radius: sweep.radius,
    });
    const blow = {
      damage,
      bonus: [],
      knockback: weapon.knockback ?? 0,
      source: structure.id,
    };
    // A raider right on its middle, which only a flyer can be, goes the way it faces.
    const facing = angleOfFacing(structure.facing);
    strikeArea(ctx, structure.island, centre, sweep.radius, weapon.hits, blow, true, facing);
    return;
  }

  const target =
    structure.target === null ? undefined : findById(ctx.state.units, structure.target);
  const body = target === undefined ? undefined : bodyOf(ctx, target);
  // The raider fell or got away during the wind-up.
  if (target === undefined || body === undefined || !inTheFight(target)) return;
  if (!inRange(ctx, structure, weapon, rect, target, undefined)) return;
  const strength = focused(structure, weapon, damage);

  if (weapon.delivery.kind === 'melee') {
    const heading = fx.atan2(fx.sub(target.pos.y, centre.y), fx.sub(target.pos.x, centre.x));
    const blow = {
      damage: strength,
      bonus: [],
      knockback: weapon.knockback ?? 0,
      source: structure.id,
    };
    strikeUnit(ctx, target, blow, heading);
    return;
  }
  // A cone counts its range as the weapon does: from the side of the structure
  // that is nearest the raider.
  const side = closestPointOnRect(rect, target.pos);
  fire(ctx, {
    ...shot,
    damage: strength,
    aim: { kind: 'unit', unit: target, body },
    edge: fx.length(fx.sub(side.x, centre.x), fx.sub(side.y, centre.y)),
    facing: angleOfFacing(structure.facing),
  });
}

/**
 * True when a defense that lies in wait has cause to show itself: a raider
 * its weapon can harm has come close, or there are raiders on its island and
 * nothing else that counts toward destruction stands in sight for them.
 */
function disturbed(
  ctx: Ctx,
  structure: SimStructure,
  weapon: AttackDef,
  ambush: AmbushDef,
  rect: Rect,
): boolean {
  const { state, index } = ctx;
  const range = fixedFromMilli(ambush.wakeRangeMilli);
  let raiders = false;
  for (const unit of ctx.unitsOn[structure.island] ?? []) {
    if (!inTheFight(unit) || defendsIsland(state, unit)) continue;
    raiders = true;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (weapon.hits !== 'both' && weapon.hits !== body.layer) continue;
    // One under a Veil goes by unnoticed.
    if (state.zones.length > 0 && veiled(ctx, unit, body)) continue;
    // From its side to the raider's edge, as its weapon's range is counted.
    const reach = range + radiusOf(body);
    if (distanceSqToRect(rect, unit.pos) <= reach * reach) return true;
  }
  if (!raiders) return false;
  for (const other of structuresOnIsland(ctx, structure.island)) {
    if (other.state === 'destroyed' || other.hidden) continue;
    if (index.structure(other.type)?.countsForDestruction === true) return false;
  }
  return true;
}

/** A defense that lay in wait shows itself, and starts to rise. */
function wake(ctx: Ctx, structure: SimStructure, ambush: AmbushDef): void {
  const { state } = ctx;
  structure.hidden = false;
  const risen = state.tick + ticksFromMs(ambush.riseMs);
  if (structure.attackReadyTick < risen) structure.attackReadyTick = risen;
  // It takes up room from now on.
  touchRoutes(state.islands[structure.island]);
  ctx.events.push({
    tick: state.tick,
    type: 'structureWoke',
    structure: structure.id,
    structureType: structure.type,
    island: structure.island,
    readyTick: structure.attackReadyTick,
  });
}

/** Runs every defense for one tick, in rising id order. */
export function advanceDefenses(ctx: Ctx): void {
  const { state, index } = ctx;
  for (const structure of state.structures) {
    // One that lies in wait is woken whatever a Wisp is doing to it.
    const waits = structure.hidden && structure.state !== 'destroyed';
    if (!works(structure) && !waits) continue;
    const def = index.structure(structure.type);
    // One that can be switched fights with the weapon of the mode it is in.
    const weapon = def === undefined ? undefined : weaponOf(def, structure);
    if (def === undefined || weapon === undefined) continue;
    // One whose weapon comes with growth has none until then.
    if (structure.level < (def.weaponFromLevel ?? 1)) continue;
    // Nothing to do on an island with no raiders on it.
    if ((ctx.raidersOn[structure.island]?.length ?? 0) === 0) {
      aimAt(structure, null);
      structure.strikeTick = null;
      continue;
    }
    const rect = rectOf(def, structure.tile, structure.facing);
    // A Stasis holds it still: it does not look, wake, wind up or strike. A
    // Dawnbreak of the raiders dazzles it, and it does as little.
    if (
      state.zones.length > 0 &&
      (stilled(ctx, structure.island, rect) || dazzled(ctx, structure.island, rect))
    ) {
      aimAt(structure, null);
      structure.strikeTick = null;
      continue;
    }
    // One that watches for a mass landing sleeps until enough raiders stand
    // on the island, and loses the wind-up it had begun when they thin out.
    const watch = def.massWatch;
    if (watch !== undefined && capacityOn(ctx, structure.island) < watch.wakeCapacity * 1000) {
      aimAt(structure, null);
      structure.strikeTick = null;
      continue;
    }
    if (structure.hidden && def.ambush !== undefined) {
      if (!disturbed(ctx, structure, weapon, def.ambush, rect)) continue;
      wake(ctx, structure, def.ambush);
    }
    if (!works(structure)) continue;
    const sweep = sweepOf(structure, weapon, rect);

    if (structure.strikeTick !== null) {
      if (state.tick < structure.strikeTick) continue;
      structure.strikeTick = null;
      shoot(ctx, structure, def, weapon, rect, sweep);
    }

    // Stay on the same raider for as long as it is in reach. One that watches
    // for a mass landing looks for the thick of it anew before every shot.
    let target = structure.target === null ? undefined : findById(state.units, structure.target);
    const anew = watch !== undefined && state.tick >= structure.attackReadyTick;
    if (
      anew ||
      target === undefined ||
      !inTheFight(target) ||
      !inRange(ctx, structure, weapon, rect, target, sweep)
    ) {
      target =
        watch === undefined
          ? acquire(ctx, structure, weapon, rect, sweep)
          : densest(ctx, structure, weapon, rect);
    }
    aimAt(structure, target?.id ?? null);
    if (target === undefined || state.tick < structure.attackReadyTick) continue;
    // One that burns its Warden's stores holds its fire while they are dry.
    if (!payForShot(ctx, structure, def)) {
      aimAt(structure, null);
      continue;
    }

    // A Static Field slows reload; Forge Link, Garrison Watch & overchargedSpires speed it up.
    const reload = ticksFromMs(weapon.cooldownMs);
    const slow = state.zones.length > 0 ? staticSlowOf(ctx, structure.island, rect) : 1000;
    const synergyReload = synergyFor(ctx, structure).reloadPermille;
    let effectiveReload = Math.max(1, Math.trunc((reload * slow * synergyReload) / 1_000_000));
    if (hasMutator(state, 'overchargedSpires')) {
      effectiveReload = Math.max(1, Math.trunc((effectiveReload * 800) / 1000));
    }
    structure.attackReadyTick = state.tick + effectiveReload;
    const windup = ticksFromMs(weapon.windupMs);
    if (windup === 0) {
      shoot(ctx, structure, def, weapon, rect, sweep);
      continue;
    }
    structure.strikeTick = state.tick + windup;
    ctx.events.push({
      tick: state.tick,
      type: 'structureWindup',
      structure: structure.id,
      structureType: structure.type,
      island: structure.island,
      target: target.id,
      strikeTick: structure.strikeTick,
    });
  }
}
