/**
 * What an Invocation that lies on the ground does to a unit that stands in it,
 * for the rules that have to ask: the defenses, which do not see a unit under
 * a Veil, and the rules for walking and for flight, which carry a unit in a
 * Lightstep over walls.
 *
 * A unit stands in a zone when its body reaches into the zone's circle, as a
 * blast counts it. Both zones are for the side that cast them only.
 */
import { ticksFromMs, type Fixed } from '@shattersky/protocol';
import { radiusOf, type Body, type WallCrossing } from './bodies.ts';
import { defendsIsland, researchLevel, seatDefends, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { invocationAt } from './research.ts';
import type { SimUnit, SimZone } from './state.ts';

/** True when a disc of a body's width round a point reaches into a zone's circle. */
export function zoneReaches(
  zone: SimZone,
  at: { readonly x: Fixed; readonly y: Fixed },
  body: Body,
): boolean {
  const reach = zone.radius + radiusOf(body);
  return fx.lengthSq(fx.sub(at.x, zone.at.x), fx.sub(at.y, zone.at.y)) <= reach * reach;
}

/** True for a zone of one kind that lies on a unit's island and was cast by its side. */
function ownZone(ctx: Ctx, zone: SimZone, unit: SimUnit, behaviour: string): boolean {
  if (zone.behaviour !== behaviour || zone.island !== unit.island) return false;
  return defendsIsland(ctx.state, unit) === seatDefends(ctx.state, zone.owner, zone.island);
}

/**
 * True for a unit under a Veil of its own side. No defense takes aim at it,
 * lets a weapon go off for it, wakes for it, or picks it for a leap of its
 * lightning. What is already in the air still comes down, and a blast, a
 * breath or a wave that goes off for another unit harms it as well.
 */
export function veiled(ctx: Ctx, unit: SimUnit, body: Body): boolean {
  for (const zone of ctx.state.zones) {
    if (ownZone(ctx, zone, unit, 'veil') && zoneReaches(zone, unit.pos, body)) return true;
  }
  return false;
}

/**
 * True for a unit of the ground in a Lightstep of its own side. In the air no
 * wall stops it.
 */
export function lightstepped(ctx: Ctx, unit: SimUnit, body: Body): boolean {
  if (body.layer !== 'ground') return false;
  for (const zone of ctx.state.zones) {
    if (ownZone(ctx, zone, unit, 'lightstep') && zoneReaches(zone, unit.pos, body)) return true;
  }
  return false;
}

/**
 * How a unit of the ground bounds from where it stands over to a spot, when a
 * Lightstep of its own side carries it all the way: the zone covers both ends,
 * and lies there until the unit is down again. Undefined when none does.
 */
export function lightstepOver(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  to: { readonly x: Fixed; readonly y: Fixed },
): WallCrossing | undefined {
  const { state, index } = ctx;
  if (body.layer !== 'ground') return undefined;
  for (const zone of state.zones) {
    if (!ownZone(ctx, zone, unit, 'lightstep')) continue;
    if (!zoneReaches(zone, unit.pos, body) || !zoneReaches(zone, to, body)) continue;
    const known = index.invocation(zone.ability);
    if (known === undefined) continue;
    // As its Warden has researched it, read as the unit sets off.
    const def = invocationAt(known, researchLevel(state.players[zone.owner], known.id));
    const ms = def.params.leapMs ?? 0;
    if (state.tick + Math.max(1, ticksFromMs(ms)) > zone.endTick) continue;
    return { way: 'leap', ms };
  }
  return undefined;
}

/**
 * Movement speed multiplier in thousandths from allied Lightstep zones for
 * ground units: 1000 when in none.
 */
export function lightstepSpeedOf(ctx: Ctx, unit: SimUnit, body: Body): number {
  const { state, index } = ctx;
  if (body.layer !== 'ground') return 1000;
  let most = 1000;
  for (const zone of state.zones) {
    if (!ownZone(ctx, zone, unit, 'lightstep') || !zoneReaches(zone, unit.pos, body)) continue;
    const known = index.invocation(zone.ability);
    if (known === undefined) continue;
    const def = invocationAt(known, researchLevel(state.players[zone.owner], known.id));
    most = Math.max(most, def.params.speedPermille ?? 1000);
  }
  return most;
}
