/**
 * Isolde Wren's powers: Gravity Well, Hurl and Skyfall.
 *
 * She is a gravity mage. Her well draws her foes in to one point, and the
 * shots they have in flight as well. Her Hurl lifts the wreckage of a fallen
 * building near her and throws it, and her Skyfall pulls a floating boulder
 * down out of the sky.
 */
import type { ParagonPowerDef } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Fixed,
} from '@shattersky/protocol';
import { bodyOf } from './bodies.ts';
import {
  defendsIsland,
  inTheFight,
  isTrap,
  newEntityId,
  seatDefends,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { distanceSqToRect, rectCentre, rectOf, type Rect } from './geometry.ts';
import { scaleParagonPower } from './paragons.ts';
import { arcApex, flightTicksFor, launch } from './projectiles.ts';
import type { SimStructure, SimUnit, SimZone } from './state.ts';
import { drawIn } from './traps.ts';
import { zoneReaches } from './zones.ts';

/** How high above the ground a Skyfall's boulder floats before she pulls it down. */
const BOULDER_HEIGHT = fixedFromInt(30);

function param(power: ParagonPowerDef, key: string): number {
  return power.params[key] ?? 0;
}

// ---------------------------------------------------------------------------
// Gravity Well
// ---------------------------------------------------------------------------

/**
 * Gravity Well: a well round the spot she aimed at, for as long as the power
 * lasts. The zone keeps how fast it draws in, in thousandths of a tile a
 * second.
 */
export function raiseGravityWell(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state } = ctx;
  state.zones.push({
    id: newEntityId(state),
    ability: power.id,
    owner: unit.owner,
    island: unit.island,
    at: { x: at.x, y: at.y },
    radius: fixedFromMilli(power.radiusMilli ?? 0),
    direction: null,
    startTick: state.tick,
    endTick: state.tick + ticksFromMs(power.durationMs ?? 0),
    behaviour: 'gravityWell',
    structure: null,
    amount: param(power, 'pullMilliPerSec'),
  });
}

/**
 * One tick of a Gravity Well. Every foe of the side that raised it that it
 * reaches, on the ground or in the air, is drawn in towards its middle, as a
 * vortex draws: on the ground never into a wall or a building. One thrown
 * through the air passes over it. Every shot their side has in flight that
 * would come down inside the well comes down in its middle instead, at
 * whatever is there when it lands.
 */
export function gravitate(ctx: Ctx, zone: SimZone): void {
  const { state } = ctx;
  const casterDefends = seatDefends(state, zone.owner, zone.island);
  const step = fx.scale(fixedFromMilli(zone.amount), 1, TICK_RATE);
  // Her foes on the ground keep to their own side's gates.
  const foes = casterDefends ? 'raider' : 'defender';
  for (const unit of ctx.unitsOn[zone.island] ?? []) {
    if (!inTheFight(unit) || unit.state === 'airborne') continue;
    if (defendsIsland(state, unit) === casterDefends) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined || !zoneReaches(zone, unit.pos, body)) continue;
    drawIn(ctx, zone.at, unit, body, step, body.layer === 'air' ? null : foes);
  }
  const radiusSq = zone.radius * zone.radius;
  for (const shot of state.projectiles) {
    if (shot.island !== zone.island || shot.fromDefender === casterDefends) continue;
    const dx = fx.sub(shot.to.x, zone.at.x);
    const dy = fx.sub(shot.to.y, zone.at.y);
    if (fx.lengthSq(dx, dy) > radiusSq) continue;
    shot.to.x = zone.at.x;
    shot.to.y = zone.at.y;
    shot.to.z = fx.ZERO;
    // It no longer follows what it was fired at.
    shot.target = null;
  }
}

// ---------------------------------------------------------------------------
// Hurl
// ---------------------------------------------------------------------------

/** A fallen building, and the ground it lies on. */
export interface Wreckage {
  readonly structure: SimStructure;
  readonly rect: Rect;
}

/**
 * The wreckage Hurl lifts: the nearest fallen building on her island that
 * lies within the power's reach of her, the lower id first when two are as
 * near. Not a wall, and not a trap that has gone off. Undefined when there is
 * none, and then the power is refused.
 */
export function wreckageNear(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
): Wreckage | undefined {
  const { state, index } = ctx;
  const reach = fixedFromMilli(param(power, 'reachMilli'));
  let best: Wreckage | undefined;
  let bestSq = reach * reach;
  for (const structure of state.structures) {
    if (structure.island !== unit.island || structure.state !== 'destroyed') continue;
    if (structure.hidden || isTrap(index, structure)) continue;
    const def = index.structure(structure.type);
    if (def === undefined || def.category === 'wall') continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    const distanceSq = distanceSqToRect(rect, unit.pos);
    // In rising id order: one as near as the best so far comes later.
    if (distanceSq > bestSq || (distanceSq === bestSq && best !== undefined)) continue;
    best = { structure, rect };
    bestSq = distanceSq;
  }
  return best;
}

/**
 * Hurl: she lifts the wreckage nearest her and throws it in an arc at the
 * spot. Where it comes down it hurts and throws what is near, and hits walls
 * harder. When the wreckage was rebuilt during her wind-up, nothing is thrown.
 */
export function hurlWreckage(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const wreckage = wreckageNear(ctx, unit, power);
  if (wreckage === undefined) return;
  const from = rectCentre(wreckage.rect);
  const flightTicks = flightTicksFor(
    fx.length(fx.sub(at.x, from.x), fx.sub(at.y, from.y)),
    param(power, 'speedMilliPerSec'),
  );
  launch(ctx, {
    visual: power.id,
    owner: unit.owner,
    island: unit.island,
    source: unit.id,
    fromDefender: defendsIsland(ctx.state, unit),
    // From over the wreckage, where she lifted it.
    from: { x: from.x, y: from.y, z: fixedFromMilli(param(power, 'liftMilli')) },
    to: { x: at.x, y: at.y, z: fx.ZERO },
    flightTicks,
    apex: arcApex(ctx, flightTicks),
    target: null,
    damage: scaleParagonPower(ctx, unit, param(power, 'damage')),
    bonus: [{ category: 'wall', permille: param(power, 'wallDamagePermille') }],
    splash: fixedFromMilli(power.radiusMilli ?? 0),
    // Rubble that bursts on the ground.
    hits: 'ground',
    knockback: param(power, 'knockback'),
  });
}

// ---------------------------------------------------------------------------
// Skyfall
// ---------------------------------------------------------------------------

/**
 * Skyfall: a boulder that floats high over the spot falls on it. Where it
 * lands it hurts and throws her foes, on the ground and in the air, and
 * breaks what stands there, walls harder.
 */
export function callSkyfall(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  launch(ctx, {
    visual: power.id,
    owner: unit.owner,
    island: unit.island,
    source: unit.id,
    fromDefender: defendsIsland(ctx.state, unit),
    from: { x: at.x, y: at.y, z: BOULDER_HEIGHT },
    to: { x: at.x, y: at.y, z: fx.ZERO },
    // At least a tick, so that it lands among a tick's fighting.
    flightTicks: Math.max(1, ticksFromMs(param(power, 'fallMs'))),
    apex: fx.ZERO,
    target: null,
    damage: scaleParagonPower(ctx, unit, param(power, 'damage')),
    bonus: [{ category: 'wall', permille: param(power, 'wallDamagePermille') }],
    splash: fixedFromMilli(power.radiusMilli ?? 0),
    // It falls from the sky, through whatever flies in its way.
    hits: 'both',
    knockback: param(power, 'knockback'),
  });
}
