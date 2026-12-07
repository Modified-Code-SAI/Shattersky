/**
 * Sol Maren's powers: Hardlight Wall, Radiance and Dawnbreak.
 *
 * She is a guardian of light. Her wall is a ring of hardlight that stops the
 * shots of her foes, her Radiance heals her side, and her Dawnbreak keeps her
 * side from harm for a moment and dazzles the defenses near her.
 */
import type { ParagonPowerDef } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type Fixed, type Vec3 } from '@shattersky/protocol';
import { bodyOf, radiusOf, type Body } from './bodies.ts';
import {
  defendsIsland,
  inTheFight,
  newEntityId,
  seatDefends,
  structuresOnIsland,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { distanceSqToRect, rectOf, type Rect } from './geometry.ts';
import { scaleParagonPower } from './paragons.ts';
import type { SimProjectile, SimUnit, SimZone } from './state.ts';
import { zoneReaches } from './zones.ts';

/** One whole, as a share of the way a shot has come. */
const WHOLE = fx.ONE;
/** How many halvings find the spot where a shot meets a wall: to a 65536th of its step. */
const HALVINGS = 16;

function param(power: ParagonPowerDef, key: string): number {
  return power.params[key] ?? 0;
}

/**
 * True while one of her zones works: from the tick she raised it to the tick
 * before it ends. On its last tick it is cleared away.
 */
function working(ctx: Ctx, zone: SimZone): boolean {
  return ctx.state.tick < zone.endTick;
}

/** A zone round a spot, of the size and for the time the power gives. */
function zoneOf(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): SimZone {
  const { state } = ctx;
  return {
    id: newEntityId(state),
    ability: power.id,
    owner: unit.owner,
    island: unit.island,
    at: { x: at.x, y: at.y },
    radius: fixedFromMilli(power.radiusMilli ?? 0),
    direction: null,
    startTick: state.tick,
    endTick: state.tick + ticksFromMs(power.durationMs ?? 0),
    behaviour: power.behaviour,
    structure: null,
    amount: 0,
  };
}

// ---------------------------------------------------------------------------
// Hardlight Wall
// ---------------------------------------------------------------------------

/** Hardlight Wall: a ring of hardlight round the spot she aimed at, for as long as the power lasts. */
export function raiseHardlightWall(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  ctx.state.zones.push(zoneOf(ctx, unit, power, at));
}

/** Where a shot is when it has come a share of its way, from 0 to `WHOLE`. */
function pointOf(shot: SimProjectile, share: Fixed): Vec3 {
  const { from, to } = shot;
  // An arc rises `apex` above the straight line at its middle.
  const rise = fx.mul(fx.scale(shot.apex, 4, 1), fx.mul(share, fx.sub(WHOLE, share)));
  return {
    x: fx.add(from.x, fx.mul(fx.sub(to.x, from.x), share)),
    y: fx.add(from.y, fx.mul(fx.sub(to.y, from.y), share)),
    z: fx.add(fx.add(from.z, fx.mul(fx.sub(to.z, from.z), share)), rise),
  };
}

/** True for a point on the ground inside a wall's ring. */
function inside(zone: SimZone, point: { readonly x: Fixed; readonly y: Fixed }): boolean {
  const dx = fx.sub(point.x, zone.at.x);
  const dy = fx.sub(point.y, zone.at.y);
  return fx.lengthSq(dx, dy) < zone.radius * zone.radius;
}

/**
 * How far along a shot's way it first meets a wall's ring, between two shares
 * of its way, or undefined when it does not. The ring stands as high as any
 * shot flies, and is open to the sky: what comes straight down inside it is
 * not stopped.
 */
function meets(shot: SimProjectile, zone: SimZone, from: Fixed, to: Fixed): Fixed | undefined {
  const start = pointOf(shot, from);
  const end = pointOf(shot, to);
  const startsInside = inside(zone, start);
  let far = to;
  if (inside(zone, end) === startsInside) {
    // Both ends on the same side. From outside, it may still pass through
    // the ring and out again: it meets it if it comes nearest inside.
    if (startsInside) return undefined;
    const dx = fx.sub(end.x, start.x);
    const dy = fx.sub(end.y, start.y);
    const lengthSq = fx.add(fx.mul(dx, dx), fx.mul(dy, dy));
    if (lengthSq <= 0) return undefined;
    const towards = fx.add(
      fx.mul(fx.sub(zone.at.x, start.x), dx),
      fx.mul(fx.sub(zone.at.y, start.y), dy),
    );
    const nearest = fx.add(
      from,
      fx.mul(fx.clamp(fx.div(towards, lengthSq), fx.ZERO, WHOLE), fx.sub(to, from)),
    );
    if (!inside(zone, pointOf(shot, nearest))) return undefined;
    far = nearest;
  }
  // Halve the way until the spot where it crosses is found.
  let low = from;
  let high = far;
  for (let i = 0; i < HALVINGS && high - low > 1; i += 1) {
    const middle = fx.scale(fx.add(low, high), 1, 2);
    if (inside(zone, pointOf(shot, middle)) === startsInside) low = middle;
    else high = middle;
  }
  return high;
}

/** The wall a shot meets first between two shares of its way, and where. */
export interface Stop {
  readonly zone: SimZone;
  readonly at: Vec3;
}

/**
 * The first Hardlight Wall of its foes that a shot meets between two shares
 * of its way, and the spot where it meets it. Undefined when it meets none.
 * Of two walls it meets at the same spot, the lower id stops it.
 */
export function wallStops(ctx: Ctx, shot: SimProjectile, from: Fixed, to: Fixed): Stop | undefined {
  const { state } = ctx;
  let best: { zone: SimZone; share: Fixed } | undefined;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'hardlightWall' || zone.island !== shot.island) continue;
    if (!working(ctx, zone)) continue;
    // Her own side's shots pass through it, both ways.
    if (seatDefends(state, zone.owner, zone.island) === shot.fromDefender) continue;
    const share = meets(shot, zone, from, to);
    if (share === undefined || (best !== undefined && share >= best.share)) continue;
    best = { zone, share };
  }
  return best === undefined ? undefined : { zone: best.zone, at: pointOf(shot, best.share) };
}

/** A wall stops a shot: it comes down where it met the wall and does no harm. */
export function stopShot(ctx: Ctx, shot: SimProjectile, stop: Stop): void {
  const { state, events } = ctx;
  events.push({
    tick: state.tick,
    type: 'projectileLanded',
    projectile: shot.id,
    visual: shot.visual,
    island: shot.island,
    at: { ...stop.at },
  });
  events.push({
    tick: state.tick,
    type: 'shotBlocked',
    projectile: shot.id,
    visual: shot.visual,
    island: shot.island,
    zone: stop.zone.id,
    at: { ...stop.at },
  });
}

/**
 * Every shot in flight that meets a Hardlight Wall of its foes on the way it
 * came since the last tick is stopped there. Runs before the shots land.
 */
export function stopShots(ctx: Ctx): void {
  const { state } = ctx;
  if (!state.zones.some((zone) => zone.behaviour === 'hardlightWall' && working(ctx, zone))) return;
  const stopped = new Set<SimProjectile>();
  for (const shot of state.projectiles) {
    const span = shot.landTick - shot.launchTick;
    if (span <= 0) continue;
    const came = state.tick - shot.launchTick;
    const from = fx.scale(WHOLE, Math.max(0, came - 1), span);
    const to = fx.scale(WHOLE, Math.min(span, came), span);
    if (to <= from) continue;
    const stop = wallStops(ctx, shot, from, to);
    if (stop === undefined) continue;
    stopShot(ctx, shot, stop);
    stopped.add(shot);
  }
  if (stopped.size > 0) state.projectiles = state.projectiles.filter((shot) => !stopped.has(shot));
}

// ---------------------------------------------------------------------------
// Radiance
// ---------------------------------------------------------------------------

/**
 * Radiance: a pulse of light round her. Every unit of her side that it
 * reaches, on the ground or in the air, she as well, gets hit points back at
 * once, up to full strength.
 */
export function pulseRadiance(ctx: Ctx, unit: SimUnit, power: ParagonPowerDef): void {
  const { state, events } = ctx;
  const amount = scaleParagonPower(ctx, unit, param(power, 'heal'));
  if (amount <= 0) return;
  const radius = fixedFromMilli(power.radiusMilli ?? 0);
  const side = defendsIsland(state, unit);
  const healed: number[] = [];
  for (const ally of ctx.unitsOn[unit.island] ?? []) {
    if (!inTheFight(ally) || ally.hp >= ally.maxHp) continue;
    if (defendsIsland(state, ally) !== side) continue;
    const body = bodyOf(ctx, ally);
    if (body === undefined) continue;
    const reach = radius + radiusOf(body);
    if (
      fx.lengthSq(fx.sub(ally.pos.x, unit.pos.x), fx.sub(ally.pos.y, unit.pos.y)) >
      reach * reach
    ) {
      continue;
    }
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
    target: unit.id,
    at: { x: unit.pos.x, y: unit.pos.y },
    units: healed,
  });
}

// ---------------------------------------------------------------------------
// Dawnbreak
// ---------------------------------------------------------------------------

/**
 * Dawnbreak: the dawn breaks round the spot where she stands, for as long as
 * the power lasts. The units of her side in it cannot be harmed, and the
 * defenses of her foes that it reaches are dazzled. At home the island's
 * buildings it reaches cannot be harmed either, as under a Ward.
 */
export function callDawnbreak(ctx: Ctx, unit: SimUnit, power: ParagonPowerDef): void {
  const { state, index } = ctx;
  const zone = zoneOf(ctx, unit, power, unit.pos);
  state.zones.push(zone);
  if (!defendsIsland(state, unit)) return;
  const radiusSq = zone.radius * zone.radius;
  for (const structure of structuresOnIsland(ctx, zone.island)) {
    if (structure.state === 'destroyed' || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    if (distanceSqToRect(rectOf(def, structure.tile, structure.facing), zone.at) > radiusSq) {
      continue;
    }
    structure.wardedUntilTick = Math.max(structure.wardedUntilTick, zone.endTick);
  }
}

/** True for a unit that stands in a Dawnbreak of its own side: it cannot be harmed. */
export function dawnlit(ctx: Ctx, unit: SimUnit, body: Body): boolean {
  const { state } = ctx;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'dawnbreak' || zone.island !== unit.island) continue;
    if (!working(ctx, zone)) continue;
    if (seatDefends(state, zone.owner, zone.island) !== defendsIsland(state, unit)) continue;
    if (zoneReaches(zone, unit.pos, body)) return true;
  }
  return false;
}

/**
 * True for a defense dazzled by a Dawnbreak of the island's foes: one whose
 * footprint it reaches. It does as one held by a Stasis does: nothing.
 */
export function dazzled(ctx: Ctx, islandId: number, rect: Rect): boolean {
  const { state } = ctx;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'dawnbreak' || zone.island !== islandId) continue;
    if (!working(ctx, zone) || seatDefends(state, zone.owner, islandId)) continue;
    if (distanceSqToRect(rect, zone.at) <= zone.radius * zone.radius) return true;
  }
  return false;
}
