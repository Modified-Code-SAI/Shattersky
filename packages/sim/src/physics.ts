/**
 * Gameplay physics: thrown units, the fall past the rim, and units making room
 * for one another.
 *
 * It is deliberately simple, so that players can plan around it. A unit is a
 * disc with a mass. A knockback throws it in an arc: light units fly far and
 * heavy ones barely move. A structure taller than the unit is flying stops it
 * dead. A unit that comes down past the rim falls and is out of the raid. A
 * unit that flies of its own accord is thrown the same way, from the height it
 * flies at, and catches itself at that height again wherever it is.
 *
 * Debris, rubble and ragdolls are not here. They are for show, run in the
 * browser only, and never touch the game.
 */
import { TICK_RATE, fixedFromMilli, ticksFromMs, type Fixed } from '@shattersky/protocol';
import { bodyOf, leapsWalls, radiusOf, restHeightOf } from './bodies.ts';
import { removeUnit } from './combat.ts';
import { defendsIsland, findById, hasMutator, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { clampInsideRim } from './geometry.ts';
import { MAX_BODY, gridOf, pushOut, tileAt } from './nav.ts';
import type { SimIsland, SimUnit } from './state.ts';
import { lightstepped } from './zones.ts';

/** How much of an overlap two units close in one tick, in thousandths. */
const GIVE_PERMILLE = 500;
/** The most a unit is shoved by its neighbours in one tick. */
const MAX_SHOVE = fixedFromMilli(200);
/** A unit busy attacking stands its ground this many times more firmly. */
const PLANTED = 8;

/** How much speed gravity adds each tick. */
function gravityPerTick(ctx: Ctx): Fixed {
  const gravity = fixedFromMilli(ctx.index.data.rules.physics.gravityMilliPerSec2);
  const perTick = fx.scale(gravity, 1, TICK_RATE * TICK_RATE);
  return hasMutator(ctx.state, 'lowGravity') ? fx.scale(perTick, 650, 1000) : perTick;
}

export function pastRim(island: SimIsland, unit: SimUnit): boolean {
  const dx = unit.pos.x - island.centre.x;
  const dy = unit.pos.y - island.centre.y;
  if (dx * dx + dy * dy > island.rimRadius * island.rimRadius) return true;
  for (const crumble of island.rimCrumbles) {
    const cx = fx.sub(unit.pos.x, crumble.at.x);
    const cy = fx.sub(unit.pos.y, crumble.at.y);
    if (fx.lengthSq(cx, cy) <= crumble.radius * crumble.radius) return true;
  }
  return false;
}

/** One tick in the air for a thrown unit. */
function fly(ctx: Ctx, unit: SimUnit, island: SimIsland): void {
  const { state, index } = ctx;
  const grid = gridOf(ctx, unit.island);
  let x = fx.add(unit.pos.x, unit.vel.x);
  let y = fx.add(unit.pos.y, unit.vel.y);

  // A structure taller than the unit is flying stops it dead.
  if (grid !== undefined && x >= 0 && y >= 0) {
    const size = fixedFromMilli(grid.size * 1000);
    const blocker = x < size && y < size ? (grid.blocker[tileAt(grid, x, y)] ?? 0) : 0;
    const structure = blocker === 0 ? undefined : findById(state.structures, blocker);
    const def = structure === undefined ? undefined : index.structure(structure.type);
    const body = def?.category === 'wall' ? bodyOf(ctx, unit) : undefined;
    // Its own gate is open to it, friendly walls/buildings do not clip a
    // leaping defender, and no wall stops a unit that leaps walls or is in Lightstep.
    const defender = defendsIsland(state, unit);
    const open =
      defender ||
      (def?.passableByOwner === true && defender) ||
      (body !== undefined &&
        (leapsWalls(body) || (state.zones.length > 0 && lightstepped(ctx, unit, body))));
    if (def !== undefined && !open && unit.height < fixedFromMilli(def.heightMilli)) {
      x = unit.pos.x;
      y = unit.pos.y;
      unit.vel.x = fx.ZERO;
      unit.vel.y = fx.ZERO;
    }
  }
  unit.pos.x = x;
  unit.pos.y = y;
  unit.height = fx.add(unit.height, unit.climb);
  unit.climb = fx.sub(unit.climb, gravityPerTick(ctx));
  // A unit that flies is thrown from the height it flies at, and catches
  // itself there again. It needs no ground under it, so the rim is nothing to it.
  const rest = restHeightOf(bodyOf(ctx, unit));
  if (unit.height > rest) return;

  if (rest === 0 && pastRim(island, unit)) {
    // No ground under it: it keeps falling and is out of the raid.
    unit.state = 'falling';
    unit.target = null;
    unit.goneTick = state.tick + ticksFromMs(index.data.rules.physics.rimFallMs);
    return;
  }
  unit.height = rest;
  unit.climb = fx.ZERO;
  unit.vel.x = fx.ZERO;
  unit.vel.y = fx.ZERO;
  // A unit stunned in the air is still stunned when it comes down, from the
  // tick it lands, so that nobody reading the state sees it free for a tick.
  unit.state = state.tick < unit.stunnedUntilTick ? 'stunned' : 'idle';
}

/**
 * Sends a unit through the air to a spot, of its own accord: it sets off now
 * and comes down there `ticks` later, in an arc as high as the time allows.
 * Until then it is thrown like any other, and can do nothing. This is for the
 * unit's own turn, when it is not in the middle of a blow or a power.
 */
export function leap(
  ctx: Ctx,
  unit: SimUnit,
  to: { readonly x: Fixed; readonly y: Fixed },
  ticks: number,
): void {
  const flight = Math.max(1, ticks);
  unit.vel.x = fx.scale(fx.sub(to.x, unit.pos.x), 1, flight);
  unit.vel.y = fx.scale(fx.sub(to.y, unit.pos.y), 1, flight);
  // Rising at this rate, gravity brings it back to the ground on the last tick.
  unit.climb = fx.scale(gravityPerTick(ctx), flight - 1, 2);
  unit.state = 'airborne';
}

const _radius: number[] = [];
const _weight: number[] = [];
const _shoveX: number[] = [];
const _shoveY: number[] = [];
const _cellX: number[] = [];
const _cellY: number[] = [];
const _cells = new Map<number, number[]>();
const _bucketPool: number[][] = [];
const _groundStanding: SimUnit[] = [];
const _airStanding: SimUnit[] = [];

/** Units on the ground make room for each other. Light units give way to heavy ones. */
function makeRoom(ctx: Ctx, units: readonly SimUnit[]): void {
  const count = units.length;
  if (count < 2) return;
  _radius.length = count;
  _weight.length = count;
  _shoveX.length = count;
  _shoveY.length = count;
  let widest = 0;
  for (let i = 0; i < count; i++) {
    const unit = units[i]!;
    const body = bodyOf(ctx, unit);
    const r = body === undefined ? 0 : radiusOf(body);
    _radius[i] = r;
    _weight[i] = (body?.mass ?? 1) * (unit.state === 'attacking' ? PLANTED : 1);
    _shoveX[i] = 0;
    _shoveY[i] = 0;
    if (r > widest) widest = r;
  }

  // Sorted into square cells so that each unit is only checked against its neighbours.
  const cell = Math.max(fixedFromMilli(2000), widest * 2);
  _cells.clear();
  _cellX.length = count;
  _cellY.length = count;
  let bucketsUsed = 0;
  for (let i = 0; i < count; i++) {
    const unit = units[i]!;
    const cx = Math.floor(unit.pos.x / cell);
    const cy = Math.floor(unit.pos.y / cell);
    _cellX[i] = cx;
    _cellY[i] = cy;
    const key = cy * 4096 + cx;
    let list = _cells.get(key);
    if (list === undefined) {
      list = _bucketPool[bucketsUsed];
      if (list === undefined) {
        list = [];
        _bucketPool.push(list);
      } else {
        list.length = 0;
      }
      bucketsUsed += 1;
      _cells.set(key, list);
    }
    list.push(i);
  }

  for (let i = 0; i < count; i++) {
    const a = units[i]!;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const list = _cells.get((_cellY[i]! + oy) * 4096 + _cellX[i]! + ox);
        if (list === undefined) continue;
        for (const j of list) {
          // Each pair once.
          if (j <= i) continue;
          const b = units[j]!;
          const reach = _radius[i]! + _radius[j]!;
          let dx = b.pos.x - a.pos.x;
          let dy = b.pos.y - a.pos.y;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq >= reach * reach) continue;
          let distance = fx.isqrt(distanceSq);
          if (distance === 0) {
            // Standing on the very same spot: part them in a direction their ids pick.
            const angle = (Math.imul(a.id, 40503) ^ Math.imul(b.id, 9973)) & 65535;
            dx = fx.cos(angle);
            dy = fx.sin(angle);
            distance = fx.ONE;
          }
          const give = Math.trunc(((reach - distance) * GIVE_PERMILLE) / 1000);
          const total = _weight[i]! + _weight[j]!;
          // Each moves by the other's share of the weight.
          const forA = Math.trunc((give * _weight[j]!) / total);
          const forB = give - forA;
          _shoveX[i] = _shoveX[i]! - Math.trunc((dx * forA) / distance);
          _shoveY[i] = _shoveY[i]! - Math.trunc((dy * forA) / distance);
          _shoveX[j] = _shoveX[j]! + Math.trunc((dx * forB) / distance);
          _shoveY[j] = _shoveY[j]! + Math.trunc((dy * forB) / distance);
        }
      }
    }
  }

  // All shoves are worked out from where everyone stood, then applied together,
  // so the order units are looked at in cannot matter.
  for (let i = 0; i < count; i++) {
    let sx = _shoveX[i]!;
    let sy = _shoveY[i]!;
    if (sx === 0 && sy === 0) continue;
    const length = fx.isqrt(sx * sx + sy * sy);
    if (length > MAX_SHOVE) {
      sx = Math.trunc((sx * MAX_SHOVE) / length);
      sy = Math.trunc((sy * MAX_SHOVE) / length);
    }
    const unit = units[i]!;
    unit.pos.x = (unit.pos.x + sx + 0) as Fixed;
    unit.pos.y = (unit.pos.y + sy + 0) as Fixed;
  }
}

/** Keeps a unit on its feet out of structures and inside the rim. */
function keepOnGround(ctx: Ctx, unit: SimUnit, island: SimIsland): void {
  const body = bodyOf(ctx, unit);
  const grid = gridOf(ctx, unit.island);
  if (body === undefined || grid === undefined) return;
  const radius = radiusOf(body);
  pushOut(grid, defendsIsland(ctx.state, unit) ? 'defender' : 'raider', unit.pos, radius);
  // Nobody walks or is jostled off the edge. Only a throw does that.
  const edge = fx.sub(island.rimRadius, fx.min(radius, MAX_BODY));
  const kept = clampInsideRim(island, unit.pos, edge);
  unit.pos.x = kept.x;
  unit.pos.y = kept.y;
}

/** Runs the physics of one tick. */
export function advancePhysics(ctx: Ctx): void {
  const { state } = ctx;
  if (state.units.length === 0) return;
  const gravity = gravityPerTick(ctx);

  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const island = state.islands[unit.island];
    if (island === undefined) continue;
    if (unit.state === 'falling') {
      unit.pos.x = fx.add(unit.pos.x, unit.vel.x);
      unit.pos.y = fx.add(unit.pos.y, unit.vel.y);
      unit.height = fx.add(unit.height, unit.climb);
      unit.climb = fx.sub(unit.climb, gravity);
      if (unit.goneTick !== null && state.tick >= unit.goneTick) removeUnit(ctx, unit, 'fell');
    } else if (unit.state === 'airborne') {
      fly(ctx, unit, island);
    }
  }

  for (let islandId = 0; islandId < state.islands.length; islandId++) {
    const island = state.islands[islandId];
    const here = ctx.unitsOn[islandId];
    if (island === undefined || here === undefined || here.length === 0) continue;
    _groundStanding.length = 0;
    _airStanding.length = 0;
    for (const unit of here) {
      if (unit.hp <= 0 || unit.state === 'airborne' || unit.state === 'falling') continue;
      const layer = bodyOf(ctx, unit)?.layer;
      if (layer === 'ground') _groundStanding.push(unit);
      else if (layer === 'air') _airStanding.push(unit);
    }
    makeRoom(ctx, _groundStanding);
    for (const unit of _groundStanding) keepOnGround(ctx, unit, island);
    makeRoom(ctx, _airStanding);
  }
  _groundStanding.length = 0;
  _airStanding.length = 0;
}
