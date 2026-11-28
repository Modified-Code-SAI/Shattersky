/**
 * The Invocation Forge: preparing the Invocations a Warden casts on a raid.
 *
 * A Warden carries only so many Invocations, and the level of their Forge
 * says how many. Preparing one is paid for at once and takes its place in the
 * Forge's queue, where Invocations are prepared one after another, the way
 * squads are trained at the War Hall. Ones still in the queue count as carried.
 *
 * In the Proving ground and the campaign, preparing is free, done at once and
 * needs no Forge, and a Warden may carry what a Forge of their tier would allow.
 */
import {
  ticksFromMs,
  type PrepareInvocationCommand,
  type RejectReason,
} from '@shattersky/protocol';
import { canPay, pay } from './checks.ts';
import { hasEconomy, levelOf, works, type Ctx } from './context.ts';
import type { SimPlayer } from './state.ts';

/**
 * How many Invocations a Warden's own Forge lets them carry. Zero when they
 * have none that stands and works.
 */
function forgeSlots(ctx: Ctx, player: SimPlayer): number {
  const { state, index } = ctx;
  let slots = 0;
  for (const structure of state.structures) {
    if (structure.owner !== player.id || !works(structure)) continue;
    const def = index.structure(structure.type);
    if (def?.role !== 'preparesInvocations') continue;
    slots = Math.max(slots, levelOf(def, structure.level)?.invocationSlots ?? 0);
  }
  return slots;
}

/** How many a Forge raised as far as the Warden's tier allows would let them carry. */
function tierSlots(ctx: Ctx, player: SimPlayer): number {
  let slots = 0;
  for (const def of ctx.index.data.structures) {
    if (def.role !== 'preparesInvocations' || def.unlockTier > player.tier) continue;
    slots = Math.max(slots, levelOf(def, player.tier)?.invocationSlots ?? 0);
  }
  return slots;
}

/** Invocations a Warden carries: the ones ready to cast, and the ones in the queue. */
function carried(player: SimPlayer): number {
  let count = player.preparing.length;
  for (const stock of player.invocations) count += stock.count;
  return count;
}

/** Adds one prepared Invocation to a Warden's stock, and says so. */
function addPrepared(ctx: Ctx, player: SimPlayer, invocation: string): void {
  const stock = player.invocations.find((entry) => entry.invocation === invocation);
  if (stock === undefined) player.invocations.push({ invocation, count: 1 });
  else stock.count += 1;
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'invocationPrepared',
    player: player.id,
    invocation,
  });
}

export function checkPrepare(
  ctx: Ctx,
  player: SimPlayer,
  command: PrepareInvocationCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.invocation !== 'string') return 'malformed';
  const def = index.invocation(command.invocation);
  if (def === undefined) return 'unknownType';
  if (def.unlockTier > player.tier) return 'locked';
  const paying = hasEconomy(state);
  const slots = paying ? forgeSlots(ctx, player) : tierSlots(ctx, player);
  if (slots === 0) return paying ? 'needsStructure' : 'locked';
  if (carried(player) >= slots) return 'invocationsFull';
  if (paying && !canPay(player, def.cost)) return 'notEnoughResources';
  return null;
}

export function applyPrepare(ctx: Ctx, player: SimPlayer, command: PrepareInvocationCommand): void {
  const def = ctx.index.invocation(command.invocation);
  if (def === undefined) return;
  if (!hasEconomy(ctx.state)) {
    addPrepared(ctx, player, def.id);
    return;
  }
  pay(player, def.cost);
  player.preparing.push({
    invocation: def.id,
    ticksLeft: Math.max(1, ticksFromMs(def.prepareMs)),
  });
}

/** Runs every Warden's Forge for one tick: the first Invocation in the queue comes along. */
export function advanceForges(ctx: Ctx): void {
  for (const player of ctx.state.players) {
    const first = player.preparing[0];
    // Only while a Forge stands and works. A queue with no Forge waits.
    if (first === undefined || forgeSlots(ctx, player) === 0) continue;
    first.ticksLeft -= 1;
    if (first.ticksLeft > 0) continue;
    player.preparing.shift();
    addPrepared(ctx, player, first.invocation);
  }
}
