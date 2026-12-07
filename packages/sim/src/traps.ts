/**
 * Traps: hidden until a raider comes close, then they go off, and they stay
 * sprung until their Warden re-arms them.
 *
 * A trap waits only while it works, which means built and not sprung. A raider
 * that comes within its trigger radius sets it off: from that moment raiders
 * can see it, and after its fuse it goes off. What it does then is in the game
 * data as its `effect`, one rule here for each kind.
 *
 * A trap that has gone off is `destroyed`, like rubble, but the Starheart does
 * not rebuild it. Its Warden re-arms it with `rearmTraps`, for a little
 * Skystone, once the raid is over.
 *
 * A trap whose effect is a vortex leaves a zone behind it when it goes off,
 * in `zones` with the trap's type as its `ability`, for as long as the vortex
 * lasts. The zone does the vortex's work, tick by tick, here as well.
 *
 * A trap that releases phantoms leaves a zone too, for as long as they last.
 * The phantoms are a squad whose id is the zone's, and they fade when it ends.
 */
import type { StructureDef, TrapDef, TrapEffect } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type Fixed,
  type RejectReason,
} from '@shattersky/protocol';
import {
  bodyOf,
  knockbackResistOf,
  newUnit,
  radiusOf,
  restHeightOf,
  squadSpot,
  type Body,
} from './bodies.ts';
import { canPay, pay } from './checks.ts';
import { knockBack, removeUnit, strikeUnit } from './combat.ts';
import {
  defendsIsland,
  hasEconomy,
  hasMutator,
  inTheFight,
  levelOf,
  newEntityId,
  researchLevel,
  unitLevelOf,
  works,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { angleOfFacing, rectCentre, rectOf } from './geometry.ts';
import { clearLine, gridOf, type Side } from './nav.ts';
import type { SimPlayer, SimStructure, SimUnit, SimZone } from './state.ts';
import { zoneReaches } from './zones.ts';

/** The name of the rule that runs a vortex's zone. */
const VORTEX = 'vortex';

/** The name of the rule of the zone that keeps a Phantom Cage's phantoms. */
export const PHANTOMS = 'phantoms';

/** The middle of a trap's tile: where it listens from, and where it goes off. */
function middleOf(structure: SimStructure, def: StructureDef): { x: Fixed; y: Fixed } {
  return rectCentre(rectOf(def, structure.tile, structure.facing));
}

/** The way a trap faces, as an angle. */
function facingOf(structure: SimStructure): Angle {
  return angleOfFacing(structure.facing);
}

/**
 * The raiders on a trap's island that are on a layer it reaches and within
 * `radius` of its middle, each with its body. With `edges`, a raider counts
 * as soon as its edge is that close, and otherwise only when its middle is.
 */
function raidersNear(
  ctx: Ctx,
  structure: SimStructure,
  trap: TrapDef,
  at: { readonly x: Fixed; readonly y: Fixed },
  radius: Fixed,
  edges: boolean,
): { unit: SimUnit; body: Body }[] {
  const { state } = ctx;
  const near: { unit: SimUnit; body: Body }[] = [];
  for (const unit of ctx.unitsOn[structure.island] ?? []) {
    if (!inTheFight(unit) || defendsIsland(state, unit)) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (trap.hits !== 'both' && trap.hits !== body.layer) continue;
    const reach = edges ? radius + radiusOf(body) : radius;
    if (fx.lengthSq(fx.sub(unit.pos.x, at.x), fx.sub(unit.pos.y, at.y)) > reach * reach) continue;
    near.push({ unit, body });
  }
  return near;
}

/** The trap goes off, on whoever is within its reach at that moment. */
function goOff(ctx: Ctx, structure: SimStructure, def: StructureDef, trap: TrapDef): void {
  const { state, events } = ctx;
  const at = middleOf(structure, def);
  const facing = facingOf(structure);
  const reached = raidersNear(ctx, structure, trap, at, fixedFromMilli(trap.radiusMilli), true);
  const effect = trap.effect;
  const volatile = hasMutator(state, 'volatileTraps');

  if (effect.kind === 'blast') {
    const baseDamage = levelOf(def, structure.level)?.damage ?? 0;
    const baseKnockback = effect.knockback ?? 0;
    const blow = {
      damage: volatile ? Math.trunc((baseDamage * 1500) / 1000) : baseDamage,
      bonus: [],
      knockback: volatile ? Math.trunc((baseKnockback * 1500) / 1000) : baseKnockback,
      source: structure.id,
    };
    for (const { unit } of reached) {
      const dx = fx.sub(unit.pos.x, at.x);
      const dy = fx.sub(unit.pos.y, at.y);
      // Pushed straight away from the trap. One right on top of it goes the way it faces.
      strikeUnit(ctx, unit, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
    }
  } else if (effect.kind === 'launch') {
    const push = volatile ? Math.trunc((effect.push * 1500) / 1000) : effect.push;
    for (const { unit, body } of reached) {
      // It flings what stands on it. A unit already in the air passes over.
      if (unit.state === 'airborne') continue;
      if (body.traits.some((trait) => trait.kind === 'immuneToLaunch')) continue;
      knockBack(ctx, unit, body, push, facing);
    }
  } else if (effect.kind === 'vortex') {
    const zone = leaveZone(ctx, structure, trap, at, effect.holdMs, VORTEX);
    // It holds whoever it reaches from this very tick. The pull begins on the next.
    whirl(ctx, zone, false);
  } else {
    release(ctx, structure, trap, effect, at);
  }

  structure.state = 'destroyed';
  structure.stateEndsTick = null;
  structure.hp = 0;
  structure.fuseTick = null;
  structure.hidden = false;
  events.push({
    tick: state.tick,
    type: 'trapSprung',
    structure: structure.id,
    structureType: structure.type,
    island: structure.island,
    at: { x: at.x, y: at.y },
  });
}

/** The zone a trap leaves where it went off, for `ms`, worked by the rule `behaviour`. */
function leaveZone(
  ctx: Ctx,
  structure: SimStructure,
  trap: TrapDef,
  at: { readonly x: Fixed; readonly y: Fixed },
  ms: number,
  behaviour: string,
): SimZone {
  const { state } = ctx;
  const zone: SimZone = {
    id: newEntityId(state),
    ability: structure.type,
    owner: structure.owner,
    island: structure.island,
    at: { x: at.x, y: at.y },
    radius: fixedFromMilli(trap.radiusMilli),
    direction: null,
    startTick: state.tick,
    endTick: state.tick + Math.max(1, ticksFromMs(ms)),
    behaviour,
    structure: null,
    amount: 0,
  };
  state.zones.push(zone);
  return zone;
}

/**
 * Runs every trap for one tick: a waiting trap looks for a raider that has
 * come close, and one whose fuse has run out goes off. Before that, the
 * phantoms whose time is up fade.
 */
export function advanceTraps(ctx: Ctx): void {
  const { state, index } = ctx;
  fadePhantoms(ctx);
  for (const zone of state.zones) if (zone.behaviour === VORTEX) whirl(ctx, zone, true);
  for (const structure of state.structures) {
    // Only an island with raiders on it has anything to do. Most have none.
    if (structure.fuseTick === null && (ctx.raidersOn[structure.island]?.length ?? 0) === 0) {
      continue;
    }
    const def = index.structure(structure.type);
    const trap = def?.trap;
    if (def === undefined || trap === undefined) continue;

    if (structure.fuseTick === null) {
      if (!works(structure)) continue;
      const at = middleOf(structure, def);
      const trigger = fixedFromMilli(trap.triggerRadiusMilli);
      // A unit thrown through the air sets nothing off.
      const stepped = raidersNear(ctx, structure, trap, at, trigger, false).some(
        ({ unit }) => unit.state !== 'airborne',
      );
      if (!stepped) continue;
      // Raiders can see it from now on.
      structure.hidden = false;
      structure.fuseTick = state.tick + ticksFromMs(trap.fuseMs);
    }
    if (state.tick >= structure.fuseTick) goOff(ctx, structure, def, trap);
  }
}

// ---------------------------------------------------------------------------
// Vortices
// ---------------------------------------------------------------------------

/**
 * A raider caught in a vortex is stunned until the vortex is over, and can do
 * nothing. Its own turn, later in the tick, stops the blow or the power it had
 * begun. A longer stun it already had is kept.
 */
function hold(unit: SimUnit, until: number): void {
  unit.stunnedUntilTick = Math.max(unit.stunnedUntilTick, until);
}

/**
 * Draws a unit one tick's way in towards a point, `step` at most, and no
 * farther than the point: into a vortex, or a Gravity Well. A unit that takes
 * part of a knockback comes that much slower, and one that takes none stays
 * where it is. On the ground it is never drawn into a wall or a building, and
 * passes only its own side's gates: `side` is the side it is on. Null leaves
 * the ground out of it, for a unit that flies.
 */
export function drawIn(
  ctx: Ctx,
  at: { readonly x: Fixed; readonly y: Fixed },
  unit: SimUnit,
  body: Body,
  step: Fixed,
  side: Side | null,
): void {
  const grid = gridOf(ctx, unit.island);
  if (grid === undefined) return;
  const pull = fx.scale(step, 1000 - knockbackResistOf(body), 1000);
  const dx = fx.sub(at.x, unit.pos.x);
  const dy = fx.sub(at.y, unit.pos.y);
  const distance = fx.length(dx, dy);
  if (pull <= 0 || distance === 0) return;
  const move = fx.min(pull, distance);
  const x = fx.add(unit.pos.x, fx.scale(dx, move, distance));
  const y = fx.add(unit.pos.y, fx.scale(dy, move, distance));
  if (side !== null && !clearLine(grid, side, unit.pos.x, unit.pos.y, x, y)) return;
  unit.pos.x = x;
  unit.pos.y = y;
}

/**
 * One tick of a vortex: every raider it reaches on a layer its trap reaches
 * is held, and with `pull` drawn in. A unit thrown through the air passes
 * over it. The island's own troops are left alone. A vortex that is over has
 * been cleared away with the other zones before the traps' turn.
 */
function whirl(ctx: Ctx, zone: SimZone, pull: boolean): void {
  const { index } = ctx;
  const trap = index.structure(zone.ability)?.trap;
  if (trap?.effect.kind !== 'vortex') return;
  const step = pull ? fx.scale(fixedFromMilli(trap.effect.pullMilliPerSec), 1, TICK_RATE) : fx.ZERO;
  for (const unit of ctx.raidersOn[zone.island] ?? []) {
    if (!inTheFight(unit) || unit.state === 'airborne') continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (trap.hits !== 'both' && trap.hits !== body.layer) continue;
    if (!zoneReaches(zone, unit.pos, body)) continue;
    hold(unit, zone.endTick);
    if (step > 0) drawIn(ctx, zone.at, unit, body, step, body.layer === 'air' ? null : 'raider');
  }
}

// ---------------------------------------------------------------------------
// Phantoms
// ---------------------------------------------------------------------------

type PhantomsEffect = Extract<TrapEffect, { kind: 'phantoms' }>;

/**
 * Releases a trap's phantoms in a ring round it, with the zone that keeps
 * them. They guard the island for the trap's Warden, at the level that Warden
 * has researched for the unit, and fight from the next tick.
 */
function release(
  ctx: Ctx,
  structure: SimStructure,
  trap: TrapDef,
  effect: PhantomsEffect,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state, index } = ctx;
  const def = index.unit(effect.unitType);
  const island = state.islands[structure.island];
  if (def === undefined || island === undefined) return;
  const zone = leaveZone(ctx, structure, trap, at, effect.lifeMs, PHANTOMS);
  const level = Math.min(researchLevel(state.players[structure.owner], def.id), def.levels.length);
  const hp = unitLevelOf(def, level)?.hp ?? 1;
  const facing = facingOf(structure);
  for (let i = 0; i < effect.count; i++) {
    const spot = squadSpot(state, island, def, at, i, effect.count);
    const unit = newUnit(state, {
      kind: 'phantom',
      type: def.id,
      level,
      owner: structure.owner,
      island: structure.island,
      squad: zone.id,
      x: spot.x,
      y: spot.y,
      height: restHeightOf(def),
      facing,
      hp,
    });
    state.units.push(unit);
    ctx.unitsOn[unit.island]?.push(unit);
  }
}

/**
 * A phantom fades when the zone that keeps it has ended: its time is up, or
 * its raid is over. One that is on its way over the rim falls as it is.
 */
function fadePhantoms(ctx: Ctx): void {
  const { state } = ctx;
  for (const unit of state.units) {
    if (unit.kind !== 'phantom' || !inTheFight(unit)) continue;
    if (state.zones.some((zone) => zone.id === unit.squad)) continue;
    removeUnit(ctx, unit, 'faded');
  }
}

// ---------------------------------------------------------------------------
// Re-arming
// ---------------------------------------------------------------------------

/** The rules of a trap that has gone off and waits to be re-armed. Undefined for anything else. */
function sprungTrap(ctx: Ctx, player: SimPlayer, structure: SimStructure): TrapDef | undefined {
  if (structure.owner !== player.id || structure.state !== 'destroyed') return undefined;
  return ctx.index.structure(structure.type)?.trap;
}

export function checkRearm(ctx: Ctx, player: SimPlayer): RejectReason | null {
  const { state } = ctx;
  if (player.raidedBy !== null) return 'underRaid';
  let sprung = false;
  for (const structure of state.structures) {
    const trap = sprungTrap(ctx, player, structure);
    if (trap === undefined) continue;
    if (!hasEconomy(state) || canPay(player, trap.rearmCost)) return null;
    sprung = true;
  }
  return sprung ? 'notEnoughResources' : 'nothingToRearm';
}

/**
 * Re-arms every sprung trap the Warden can pay for, in id order, which is the
 * order they were built in. One that cannot be paid for is passed over, so a
 * cheaper one after it is still re-armed. Outside a match it costs nothing.
 */
export function applyRearm(ctx: Ctx, player: SimPlayer): void {
  const { state, index, events } = ctx;
  const paying = hasEconomy(state);
  const cost = { skystone: 0, aether: 0, starshards: 0 };
  const rearmed: number[] = [];
  for (const structure of state.structures) {
    const trap = sprungTrap(ctx, player, structure);
    if (trap === undefined) continue;
    if (paying) {
      if (!canPay(player, trap.rearmCost)) continue;
      pay(player, trap.rearmCost);
      cost.skystone += trap.rearmCost.skystone ?? 0;
      cost.aether += trap.rearmCost.aether ?? 0;
      cost.starshards += trap.rearmCost.starshards ?? 0;
    }
    structure.state = 'active';
    structure.stateEndsTick = null;
    structure.hp = structure.maxHp;
    structure.hidden = index.structure(structure.type)?.hiddenFromRaiders ?? true;
    rearmed.push(structure.id);
  }
  if (rearmed.length === 0) return;
  events.push({
    tick: state.tick,
    type: 'trapsRearmed',
    player: player.id,
    island: player.id,
    structures: rearmed,
    cost,
  });
}
