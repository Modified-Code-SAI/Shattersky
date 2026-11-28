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
 */
import type { StructureDef, TrapDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type Fixed,
  type RejectReason,
} from '@shattersky/protocol';
import { bodyOf, radiusOf, type Body } from './bodies.ts';
import { canPay, pay } from './checks.ts';
import { knockBack, strikeUnit } from './combat.ts';
import { defendsIsland, hasEconomy, inTheFight, levelOf, works, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { rectCentre, rectOf } from './geometry.ts';
import type { SimPlayer, SimStructure, SimUnit } from './state.ts';

/** The middle of a trap's tile: where it listens from, and where it goes off. */
function middleOf(structure: SimStructure, def: StructureDef): { x: Fixed; y: Fixed } {
  return rectCentre(rectOf(def, structure.tile, structure.facing));
}

/** The way a trap faces, as an angle. */
function facingOf(structure: SimStructure): Angle {
  return structure.facing * (ANGLE_TURN / 4);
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

  if (effect.kind === 'blast') {
    const blow = {
      damage: levelOf(def, structure.level)?.damage ?? 0,
      bonus: [],
      knockback: effect.knockback ?? 0,
      source: structure.id,
    };
    for (const { unit } of reached) {
      const dx = fx.sub(unit.pos.x, at.x);
      const dy = fx.sub(unit.pos.y, at.y);
      // Pushed straight away from the trap. One right on top of it goes the way it faces.
      strikeUnit(ctx, unit, blow, dx === 0 && dy === 0 ? facing : fx.atan2(dy, dx));
    }
  } else {
    for (const { unit, body } of reached) {
      // It flings what stands on it. A unit already in the air passes over.
      if (unit.state === 'airborne') continue;
      if (body.traits.some((trait) => trait.kind === 'immuneToLaunch')) continue;
      knockBack(ctx, unit, body, effect.push, facing);
    }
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

/**
 * Runs every trap for one tick: a waiting trap looks for a raider that has
 * come close, and one whose fuse has run out goes off.
 */
export function advanceTraps(ctx: Ctx): void {
  const { state, index } = ctx;
  for (const structure of state.structures) {
    // Only an island with units on it has anything to do. Most have none.
    if (structure.fuseTick === null && (ctx.unitsOn[structure.island]?.length ?? 0) === 0) continue;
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
