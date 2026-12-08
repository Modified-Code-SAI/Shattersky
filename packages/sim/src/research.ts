/**
 * The Research Spire: raising a unit type or an Invocation one level at a
 * time.
 *
 * Research is paid for at once and takes a while, and only one thing is
 * researched at a time. Its clock runs only while a Research Spire stands and
 * works. A level can go no higher than the Warden's Ascension tier, nor higher
 * than the game data has numbers for.
 *
 * What a level does is read where it matters: a squad lands, and comes out of
 * a Garrison Hall, at the level its Warden has researched, a new squad costs
 * what that level costs, and an Invocation is cast at its level.
 *
 * In the Proving ground and the campaign, research is free, done at once and
 * needs no Spire.
 */
import type { InvocationDef, ResourceAmounts } from '@shattersky/data';
import { ticksFromMs, type RejectReason, type StartResearchCommand } from '@shattersky/protocol';
import { canPay, grantClamped, pay } from './checks.ts';
import { hasEconomy, hasWorking, researchLevel, type Ctx } from './context.ts';
import type { SimPlayer } from './state.ts';

/** Refund share when cancelling active research (75%). */
const CANCEL_RESEARCH_REFUND_PERMILLE = 750;

/** True while a Warden has a building that researches, standing and at work. */
function canResearch(ctx: Ctx, player: SimPlayer): boolean {
  return hasWorking(ctx.state, ctx.index, player.id, 'researches');
}

/** What can be researched: a unit type or an Invocation, by the tier that unlocks it. */
function subjectOf(ctx: Ctx, id: string): { unlockTier: number } | undefined {
  return ctx.index.unit(id) ?? ctx.index.invocation(id);
}

/** What researching a level costs and how long it takes. */
interface Step {
  readonly cost: ResourceAmounts;
  readonly ticks: number;
}

/**
 * The step up to a level of a unit type or an Invocation. Undefined when the
 * game data has no such level.
 */
function stepTo(ctx: Ctx, subject: string, level: number): Step | undefined {
  const unit = ctx.index.unit(subject);
  if (unit !== undefined) {
    const numbers = unit.levels[level - 1];
    if (numbers?.researchCost === undefined) return undefined;
    return { cost: numbers.researchCost, ticks: ticksFromMs(numbers.researchMs ?? 0) };
  }
  // An Invocation's first upgrade is its level 2.
  const upgrade = ctx.index.invocation(subject)?.upgrades?.[level - 2];
  if (upgrade === undefined) return undefined;
  return { cost: upgrade.researchCost, ticks: ticksFromMs(upgrade.researchMs) };
}

/** Sets the level a Warden has researched something to, and says so. */
function reach(ctx: Ctx, player: SimPlayer, subject: string, level: number): void {
  const entry = player.research.find((known) => known.subject === subject);
  if (entry === undefined) player.research.push({ subject, level });
  else entry.level = level;
  ctx.events.push({
    tick: ctx.state.tick,
    type: 'researchCompleted',
    player: player.id,
    subject,
    level,
  });
}

export function checkResearch(
  ctx: Ctx,
  player: SimPlayer,
  command: StartResearchCommand,
): RejectReason | null {
  const { state } = ctx;
  if (typeof command.subject !== 'string') return 'malformed';
  const subject = subjectOf(ctx, command.subject);
  if (subject === undefined) return 'unknownType';
  if (subject.unlockTier > player.tier) return 'locked';
  const paying = hasEconomy(state);
  if (paying && !canResearch(ctx, player)) return 'needsStructure';
  if (player.researching !== null) return 'alreadyResearching';
  const next = researchLevel(player, command.subject) + 1;
  const step = stepTo(ctx, command.subject, next);
  if (step === undefined) return 'limitReached';
  // Levels run from 1 to the Warden's tier.
  if (next > player.tier) return 'locked';
  if (paying && !canPay(player, step.cost)) return 'notEnoughResources';
  return null;
}

export function applyResearch(ctx: Ctx, player: SimPlayer, command: StartResearchCommand): void {
  const next = researchLevel(player, command.subject) + 1;
  const step = stepTo(ctx, command.subject, next);
  if (step === undefined) return;
  if (!hasEconomy(ctx.state)) {
    reach(ctx, player, command.subject, next);
    return;
  }
  pay(player, step.cost);
  player.researching = {
    subject: command.subject,
    level: next,
    ticksLeft: Math.max(1, step.ticks),
  };
}

export function checkCancelResearch(_ctx: Ctx, player: SimPlayer): RejectReason | null {
  if (player.researching === null) return 'unknownTarget';
  return null;
}

export function applyCancelResearch(ctx: Ctx, player: SimPlayer): void {
  const current = player.researching;
  if (current === null) return;
  player.researching = null;
  if (hasEconomy(ctx.state)) {
    const step = stepTo(ctx, current.subject, current.level);
    if (step !== undefined) grantClamped(player, step.cost, CANCEL_RESEARCH_REFUND_PERMILLE);
  }
}

/** Runs every Warden's research for one tick. */
export function advanceResearch(ctx: Ctx): void {
  for (const player of ctx.state.players) {
    const current = player.researching;
    // Only while a Research Spire stands and works. Without one the research waits.
    if (current === null || !canResearch(ctx, player)) continue;
    current.ticksLeft -= 1;
    if (current.ticksLeft > 0) continue;
    player.researching = null;
    reach(ctx, player, current.subject, current.level);
  }
}

/**
 * An Invocation as it is cast at a level: the numbers of that level's upgrade
 * take the place of the ones it starts with. Level 1, or a level the game data
 * does not have, is the Invocation as it stands.
 */
export function invocationAt(def: InvocationDef, level: number): InvocationDef {
  const upgrades = def.upgrades ?? [];
  const upgrade = upgrades[Math.min(level, upgrades.length + 1) - 2];
  if (upgrade === undefined) return def;
  return {
    ...def,
    params: { ...def.params, ...upgrade.params },
    radiusMilli: upgrade.radiusMilli ?? def.radiusMilli,
    durationMs: upgrade.durationMs ?? def.durationMs,
  };
}
