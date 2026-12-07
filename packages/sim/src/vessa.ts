/**
 * Vessa Kirin's powers: Lightning Dash, Static Field and Tempest Run.
 *
 * She is a speedster. Her dash takes her along a line in an instant and stuns
 * what it passes, her field slows the reload of the defenses round the spot
 * where she raised it, and her Tempest Run takes her from one target to the
 * next, striking each once.
 */
import type { ParagonPowerDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type EntityId,
  type Fixed,
} from '@shattersky/protocol';
import { bodyOf, radiusOf, type Body } from './bodies.ts';
import { standing, strikeStructure, strikeUnit, type Blow } from './combat.ts';
import {
  defendsIsland,
  inTheFight,
  isTrap,
  newEntityId,
  seatDefends,
  structuresOnIsland,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { closestPointOnRect, distanceSqToRect, rectCentre, rectOf, type Rect } from './geometry.ts';
import { MAX_BODY, gridOf, type NavGrid } from './nav.ts';
import { scaleParagonPower } from './paragons.ts';
import type { SimIsland, SimUnit } from './state.ts';
import { zoneReaches } from './zones.ts';

/** How far apart the spots are that a dash looks at on its way. */
const STEP = fixedFromMilli(250);
const ONE = fixedFromInt(1);
const HALF_TURN = ANGLE_TURN / 2;

function param(power: ParagonPowerDef, key: string): number {
  return power.params[key] ?? 0;
}

/** Tells of a dash: where she set off, where she stands now, and what she struck. */
function dashed(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  from: { readonly x: Fixed; readonly y: Fixed },
  struck: readonly EntityId[],
): void {
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'paragonDashed',
    player: unit.owner,
    paragon: unit.type,
    unit: unit.id,
    power: power.id,
    island: unit.island,
    from: { x: from.x, y: from.y },
    to: { x: unit.pos.x, y: unit.pos.y },
    struck: [...struck],
  });
}

/**
 * True when a body of this radius has room on its feet at a spot: inside the
 * rim, and touching no tile a structure blocks. The island's own side passes
 * its own gates, as when it walks.
 */
function roomFor(
  island: SimIsland,
  grid: NavGrid,
  defending: boolean,
  at: { readonly x: Fixed; readonly y: Fixed },
  radius: Fixed,
): boolean {
  const edge = fx.sub(island.rimRadius, radius);
  const fromCentreX = fx.sub(at.x, island.centre.x);
  const fromCentreY = fx.sub(at.y, island.centre.y);
  if (fx.lengthSq(fromCentreX, fromCentreY) > edge * edge) return false;
  const x0 = Math.floor((at.x - radius) / ONE);
  const x1 = Math.floor((at.x + radius) / ONE);
  const y0 = Math.floor((at.y - radius) / ONE);
  const y1 = Math.floor((at.y + radius) / ONE);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= grid.size || ty >= grid.size) return false;
      const tile = ty * grid.size + tx;
      if (grid.blocker[tile] === 0) continue;
      if (defending && grid.gate[tile] === 1) continue;
      const nearX = fx.clamp(at.x, (tx * ONE) as Fixed, ((tx + 1) * ONE) as Fixed);
      const nearY = fx.clamp(at.y, (ty * ONE) as Fixed, ((ty + 1) * ONE) as Fixed);
      if (fx.lengthSq(fx.sub(at.x, nearX), fx.sub(at.y, nearY)) < radius * radius) return false;
    }
  }
  return true;
}

/** The squared distance from a point to the line from `a` to `b`, along the ground. */
function distanceSqToLine(
  point: { readonly x: Fixed; readonly y: Fixed },
  a: { readonly x: Fixed; readonly y: Fixed },
  b: { readonly x: Fixed; readonly y: Fixed },
): number {
  const abx = fx.sub(b.x, a.x);
  const aby = fx.sub(b.y, a.y);
  const apx = fx.sub(point.x, a.x);
  const apy = fx.sub(point.y, a.y);
  const length = fx.length(abx, aby);
  if (length === 0) return fx.lengthSq(apx, apy);
  // How far along the line the point is, and how far to one side of it.
  const along = Math.trunc((apx * abx + apy * aby) / length);
  if (along <= 0) return fx.lengthSq(apx, apy);
  if (along >= length) return fx.lengthSq(fx.sub(point.x, b.x), fx.sub(point.y, b.y));
  const across = Math.trunc((apy * abx - apx * aby) / length);
  return across * across;
}

/** A Paragon's blow from one of these powers: the power's scaled damage, and no push. */
function blowOf(ctx: Ctx, unit: SimUnit, power: ParagonPowerDef): Blow {
  return {
    damage: scaleParagonPower(ctx, unit, param(power, 'damage')),
    bonus: [],
    knockback: 0,
    source: unit.id,
  };
}

// ---------------------------------------------------------------------------
// Lightning Dash
// ---------------------------------------------------------------------------

/**
 * Lightning Dash: she streaks in a straight line towards the spot, as far as
 * there is room for her on her feet, and stops short of the first structure
 * that stands in her way or of the rim. Every enemy on the ground near the
 * line she covered takes the power's damage and is stunned.
 */
export function lightningDash(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  to: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state } = ctx;
  const island = state.islands[unit.island];
  const grid = gridOf(ctx, unit.island);
  const body = bodyOf(ctx, unit);
  if (island === undefined || grid === undefined || body === undefined) return;
  const from = { x: unit.pos.x, y: unit.pos.y };
  const dx = fx.sub(to.x, from.x);
  const dy = fx.sub(to.y, from.y);
  const length = fx.length(dx, dy);
  const room = fx.min(radiusOf(body), MAX_BODY);
  const defending = defendsIsland(state, unit);

  // As far along the line as she has room, a step at a time.
  let reach = fx.ZERO;
  for (let along = STEP; reach < length; along = fx.add(along, STEP)) {
    const next = fx.min(along, length);
    const spot = {
      x: fx.add(from.x, fx.scale(dx, next, length)),
      y: fx.add(from.y, fx.scale(dy, next, length)),
    };
    if (!roomFor(island, grid, defending, spot, room)) break;
    reach = next;
  }
  if (length > 0) {
    unit.pos.x = fx.add(from.x, fx.scale(dx, reach, length));
    unit.pos.y = fx.add(from.y, fx.scale(dy, reach, length));
    unit.facing = fx.atan2(dy, dx);
  }
  const end = { x: unit.pos.x, y: unit.pos.y };

  // What she passed: every enemy on its feet that the line reaches.
  const width = fixedFromMilli(power.radiusMilli ?? 0);
  const until = state.tick + ticksFromMs(param(power, 'stunMs'));
  const blow = blowOf(ctx, unit, power);
  const struck: EntityId[] = [];
  for (const other of ctx.unitsOn[unit.island] ?? []) {
    if (!inTheFight(other) || defendsIsland(state, other) === defending) continue;
    const otherBody = bodyOf(ctx, other);
    if (otherBody?.layer !== 'ground') continue;
    const reachOf = width + radiusOf(otherBody);
    if (distanceSqToLine(other.pos, from, end) > reachOf * reachOf) continue;
    struck.push(other.id);
    strikeUnit(ctx, other, blow, unit.facing);
    if (!inTheFight(other)) continue;
    other.stunnedUntilTick = Math.max(other.stunnedUntilTick, until);
    other.strikeTick = null;
    other.strikeTarget = null;
    other.cast = null;
    // One that was thrown into the air is stunned from the moment it lands.
    if (other.state !== 'airborne') other.state = 'stunned';
  }
  dashed(ctx, unit, power, from, struck);
}

// ---------------------------------------------------------------------------
// Static Field
// ---------------------------------------------------------------------------

/**
 * Static Field: a field on the ground round the spot where she stands, for as
 * long as the power lasts. The zone keeps how many thousandths as long the
 * defenses in it take to reload.
 */
export function raiseStaticField(ctx: Ctx, unit: SimUnit, power: ParagonPowerDef): void {
  const { state } = ctx;
  state.zones.push({
    id: newEntityId(state),
    ability: power.id,
    owner: unit.owner,
    island: unit.island,
    at: { x: unit.pos.x, y: unit.pos.y },
    radius: fixedFromMilli(power.radiusMilli ?? 0),
    direction: null,
    startTick: state.tick,
    endTick: state.tick + ticksFromMs(power.durationMs ?? 0),
    behaviour: 'staticField',
    structure: null,
    amount: param(power, 'cooldownPermille'),
  });
}

/**
 * How many thousandths as long a defense takes to reload: 1000 for one in no
 * Static Field. A field slows the defenses whose footprint reaches into it,
 * when it was raised by the island's foes. Two fields do not add up: the
 * stronger one counts.
 */
export function staticSlowOf(ctx: Ctx, islandId: number, rect: Rect): number {
  const { state } = ctx;
  let most = 1000;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'staticField' || zone.island !== islandId) continue;
    if (seatDefends(state, zone.owner, islandId)) continue;
    if (distanceSqToRect(rect, zone.at) > zone.radius * zone.radius) continue;
    most = Math.max(most, zone.amount);
  }
  return most;
}

/**
 * How many thousandths as long an enemy unit's attack takes to cycle in an
 * opposing Static Field: 1000 for one in none. Lets a defending Vessa slow
 * enemy raiders' attack speed as well as slowing defenses on a raid.
 */
export function staticUnitSlowOf(ctx: Ctx, unit: SimUnit, body: Body): number {
  const { state } = ctx;
  const side = defendsIsland(state, unit);
  let most = 1000;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'staticField' || zone.island !== unit.island) continue;
    if (seatDefends(state, zone.owner, zone.island) === side) continue;
    if (!zoneReaches(zone, unit.pos, body)) continue;
    most = Math.max(most, zone.amount);
  }
  return most;
}

// ---------------------------------------------------------------------------
// Tempest Run
// ---------------------------------------------------------------------------

/** What a Tempest Run strikes next: the nearest it can reach and has not struck yet. */
interface Mark {
  readonly id: EntityId;
  /** Where she stands to strike it. */
  readonly stand: { readonly x: Fixed; readonly y: Fixed };
  /** The way she faces it from there. */
  readonly facing: Angle;
  readonly strike: () => void;
}

/** A spot `out` beyond `point`, on the way from `point` back to `towards`. */
function beside(
  point: { readonly x: Fixed; readonly y: Fixed },
  towards: { readonly x: Fixed; readonly y: Fixed },
  out: Fixed,
  otherwise: Angle,
): { x: Fixed; y: Fixed; facing: Angle } {
  const dx = fx.sub(towards.x, point.x);
  const dy = fx.sub(towards.y, point.y);
  // Right on it: she comes at it the way she was facing.
  const away = dx === 0 && dy === 0 ? (otherwise + HALF_TURN) % ANGLE_TURN : fx.atan2(dy, dx);
  return {
    x: fx.add(point.x, fx.mul(fx.cos(away), out)),
    y: fx.add(point.y, fx.mul(fx.sin(away), out)),
    facing: (away + HALF_TURN) % ANGLE_TURN,
  };
}

function nextMark(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  struck: readonly EntityId[],
): Mark | undefined {
  const { state, index } = ctx;
  const body = bodyOf(ctx, unit);
  if (body === undefined) return undefined;
  const reach = fixedFromMilli(param(power, 'reachMilli'));
  const defending = defendsIsland(state, unit);
  const own = radiusOf(body);
  const blow = blowOf(ctx, unit, power);
  let best: Mark | undefined;
  let bestSq = reach * reach;

  // Enemy units, on the ground or in the air: she strikes a flyer from under it.
  for (const other of ctx.unitsOn[unit.island] ?? []) {
    if (!inTheFight(other) || defendsIsland(state, other) === defending) continue;
    if (struck.includes(other.id)) continue;
    const otherBody = bodyOf(ctx, other);
    if (otherBody === undefined) continue;
    const distanceSq = fx.lengthSq(
      fx.sub(other.pos.x, unit.pos.x),
      fx.sub(other.pos.y, unit.pos.y),
    );
    if (
      distanceSq > bestSq ||
      (distanceSq === bestSq && best !== undefined && best.id < other.id)
    ) {
      continue;
    }
    const spot = beside(other.pos, unit.pos, fx.add(radiusOf(otherBody), own), unit.facing);
    bestSq = distanceSq;
    best = {
      id: other.id,
      stand: spot,
      facing: spot.facing,
      strike: () => strikeUnit(ctx, other, blow, spot.facing),
    };
  }

  // On a raid, the structures she can see as well: not walls, and not traps.
  if (!defending) {
    for (const structure of structuresOnIsland(ctx, unit.island)) {
      if (!standing(structure) || structure.hidden) continue;
      if (struck.includes(structure.id) || isTrap(index, structure)) continue;
      const def = index.structure(structure.type);
      if (def === undefined || def.category === 'wall') continue;
      const rect = rectOf(def, structure.tile, structure.facing);
      const distanceSq = distanceSqToRect(rect, unit.pos);
      if (
        distanceSq > bestSq ||
        (distanceSq === bestSq && best !== undefined && best.id < structure.id)
      ) {
        continue;
      }
      const edge = closestPointOnRect(rect, unit.pos);
      let spot: { x: Fixed; y: Fixed; facing: Angle };
      if (distanceSq === 0) {
        // Standing on its edge, or inside it: step outward from its middle and face back in.
        const centre = rectCentre(rect);
        const outX = fx.sub(edge.x, centre.x);
        const outY = fx.sub(edge.y, centre.y);
        const away =
          outX === 0 && outY === 0 ? (unit.facing + HALF_TURN) % ANGLE_TURN : fx.atan2(outY, outX);
        spot = {
          x: fx.add(edge.x, fx.mul(fx.cos(away), own)),
          y: fx.add(edge.y, fx.mul(fx.sin(away), own)),
          facing: (away + HALF_TURN) % ANGLE_TURN,
        };
      } else {
        spot = beside(edge, unit.pos, own, unit.facing);
      }
      bestSq = distanceSq;
      best = {
        id: structure.id,
        stand: spot,
        facing: spot.facing,
        strike: () => strikeStructure(ctx, structure, def, blow, spot.facing),
      };
    }
  }
  return best;
}

/**
 * One leap of a Tempest Run: she is beside the nearest enemy she can reach
 * and has not struck yet, and strikes it. Returns what she has struck so far
 * when the run goes on, and null when it is over: she has struck as many as
 * the power allows, or there is nothing left in her reach.
 */
export function tempestLeap(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  struck: readonly EntityId[],
): EntityId[] | null {
  const island = ctx.state.islands[unit.island];
  const body = bodyOf(ctx, unit);
  const mark = nextMark(ctx, unit, power, struck);
  if (mark === undefined || island === undefined || body === undefined) return null;
  const from = { x: unit.pos.x, y: unit.pos.y };
  let { x, y } = mark.stand;
  // She stays inside the rim.
  const edge = fx.sub(island.rimRadius, fx.min(radiusOf(body), MAX_BODY));
  const fromCentreX = fx.sub(x, island.centre.x);
  const fromCentreY = fx.sub(y, island.centre.y);
  const fromCentre = fx.length(fromCentreX, fromCentreY);
  if (fromCentre > edge) {
    x = fx.add(island.centre.x, fx.scale(fromCentreX, edge, fromCentre));
    y = fx.add(island.centre.y, fx.scale(fromCentreY, edge, fromCentre));
  }
  unit.pos.x = x;
  unit.pos.y = y;
  unit.facing = mark.facing;
  mark.strike();
  dashed(ctx, unit, power, from, [mark.id]);
  const done = [...struck, mark.id];
  return done.length < param(power, 'strikes') ? done : null;
}
