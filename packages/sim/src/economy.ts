/**
 * The economy of a stronghold: what its collectors make, what its Wisps build
 * and upgrade, Ascension, and how the Starheart knits back what a raid broke.
 *
 * Costs, Wisps, build times and production belong to a match that is played
 * for Renown (`hasEconomy`). In the Proving ground and the campaign, building
 * and upgrading are free and done at once. Rebuilding after a raid happens in
 * every mode.
 */
import { RESOURCES, type ResourceAmounts, type StructureDef } from '@shattersky/data';
import {
  ticksFromMs,
  type CancelWorkCommand,
  type PlayerId,
  type RejectReason,
  type UpgradeStructureCommand,
} from '@shattersky/protocol';
import { canPay, grantClamped, isWhole, pay } from './checks.ts';
import {
  findById,
  hasEconomy,
  hasMutator,
  invalidateSynergies,
  isTrap,
  levelOf,
  structureMaxHp,
  synergyFor,
  touchRoutes,
  works,
  type Ctx,
} from './context.ts';
import { countHoldings } from './create.ts';
import { upgradeParagon } from './paragons.ts';
import type { SimPlayer, SimState, SimStructure } from './state.ts';

/** A collector's rate is per minute, so its output is counted in this many parts of a unit. */
const TICKS_PER_MINUTE = ticksFromMs(60_000);
/** Build/upgrade speed bonus per operational Wisp Lodge level, in permille (+15%). */
const WISP_LODGE_SPEED_PER_LEVEL = 150;
/** Cap on total Wisp Lodge build/upgrade speed bonus, in permille (+75%). */
const WISP_LODGE_SPEED_CAP = 750;
/** Refund share when cancelling construction or an upgrade (75%). */
const CANCEL_WORK_REFUND_PERMILLE = 750;

/**
 * Total build/upgrade speed bonus (in permille, capped at 750 = +75%) granted
 * by a Warden's standing, operational Wisp Lodges.
 */
export function wispSpeedBonusPermille(state: SimState, owner: PlayerId): number {
  let bonus = 0;
  for (const structure of state.structures) {
    if (structure.owner !== owner || !works(structure)) continue;
    if (structure.type === 'wispLodge') bonus += WISP_LODGE_SPEED_PER_LEVEL * structure.level;
  }
  return Math.min(WISP_LODGE_SPEED_CAP, bonus);
}

/**
 * A clock that runs faster during Starfall: rebuilding, and the skyship's
 * recharge. Takes and gives ticks.
 */
export function starfallTicks(ctx: Ctx, ticks: number): number {
  if (ticks <= 0 || ctx.state.match.phase !== 'starfall') return ticks;
  const permille = ctx.index.data.rules.starfall.timersPermille;
  return Math.max(1, Math.floor((ticks * permille) / 1000));
}

/** Counts a Warden's busy Wisps again: one for every structure being built or upgraded. */
export function countWisps(state: SimState, player: SimPlayer): void {
  let busy = 0;
  for (const structure of state.structures) {
    if (structure.owner === player.id && structure.work !== null) busy += 1;
  }
  player.wispsBusy = busy;
}

// ---------------------------------------------------------------------------
// Building and upgrading
// ---------------------------------------------------------------------------

/** Why a new structure cannot be paid for or built just now. Null when it can. */
export function checkBuildCost(
  ctx: Ctx,
  player: SimPlayer,
  def: StructureDef,
): RejectReason | null {
  if (!hasEconomy(ctx.state)) return null;
  const level = levelOf(def, 1);
  if (level === undefined) return 'unknownType';
  if (!canPay(player, level.cost)) return 'notEnoughResources';
  if (level.buildMs > 0 && player.wispsBusy >= player.wisps) return 'noWispFree';
  return null;
}

/** Sets a Wisp to work on a structure for a number of ticks. */
function startWork(
  ctx: Ctx,
  structure: SimStructure,
  work: 'building' | 'upgrading',
  ticks: number,
): void {
  const { state } = ctx;
  structure.work = work;
  structure.workEndsTick = state.tick + ticks;
  structure.state = work;
  structure.stateEndsTick = structure.workEndsTick;
  // It does not work until the Wisp is done.
  structure.target = null;
  structure.strikeTick = null;
  invalidateSynergies(ctx, structure.island);
  const owner = state.players[structure.owner];
  if (owner === undefined) return;
  countWisps(state, owner);
  countHoldings(state, ctx.index, owner);
}

/**
 * Pays for a structure that has just been placed, and starts building it when
 * it has a build time. One with none, such as a wall, stands at once.
 */
export function startBuilding(
  ctx: Ctx,
  player: SimPlayer,
  structure: SimStructure,
  def: StructureDef,
): void {
  if (!hasEconomy(ctx.state)) return;
  const level = levelOf(def, 1);
  if (level === undefined) return;
  pay(player, level.cost);
  const ticks = ticksFromMs(level.buildMs);
  if (ticks > 0) startWork(ctx, structure, 'building', ticks);
}

/** What the next level, or the next Ascension tier, costs and how long it takes. */
interface Step {
  readonly cost: ResourceAmounts;
  readonly ticks: number;
}

function upgradeStep(
  ctx: Ctx,
  player: SimPlayer,
  structure: SimStructure,
  def: StructureDef,
): Step | 'limitReached' | 'locked' {
  // Raising the Starheart is Ascension, at the cost and time of the next tier.
  if (def.category === 'core') {
    const next = ctx.index.tier(player.tier + 1);
    if (next === undefined) return 'limitReached';
    return { cost: next.ascendCost, ticks: ticksFromMs(next.ascendMs) };
  }
  const next = def.levels[structure.level];
  if (next === undefined) return 'limitReached';
  // Structure levels run from 1 to the Warden's tier.
  if (structure.level + 1 > player.tier) return 'locked';
  return { cost: next.cost, ticks: ticksFromMs(next.buildMs) };
}

export function checkUpgrade(
  ctx: Ctx,
  player: SimPlayer,
  command: UpgradeStructureCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (!isWhole(command.structure)) return 'malformed';
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  const def = index.structure(structure.type);
  if (def === undefined) return 'unknownType';
  // In ruins, or a Wisp is at work on it already.
  if (structure.state !== 'active') return 'structureBusy';
  const step = upgradeStep(ctx, player, structure, def);
  if (typeof step === 'string') return step;
  if (!hasEconomy(state)) return null;
  if (!canPay(player, step.cost)) return 'notEnoughResources';
  if (step.ticks > 0 && player.wispsBusy >= player.wisps) return 'noWispFree';
  return null;
}

export function applyUpgrade(ctx: Ctx, player: SimPlayer, command: UpgradeStructureCommand): void {
  const { state, index, events } = ctx;
  const structure = findById(state.structures, command.structure);
  const def = structure === undefined ? undefined : index.structure(structure.type);
  if (structure === undefined || def === undefined) return;
  const step = upgradeStep(ctx, player, structure, def);
  if (typeof step === 'string') return;

  if (!hasEconomy(state) || step.ticks === 0) {
    if (hasEconomy(state)) pay(player, step.cost);
    structure.work = 'upgrading';
    finishWork(ctx, structure);
    return;
  }
  pay(player, step.cost);
  startWork(ctx, structure, 'upgrading', step.ticks);
  events.push({
    tick: state.tick,
    type: 'structureUpgradeStarted',
    structure: structure.id,
    structureType: structure.type,
    island: structure.island,
    level: structure.level + 1,
    endsTick: state.tick + step.ticks,
  });
}

export function checkCancelWork(
  ctx: Ctx,
  player: SimPlayer,
  command: CancelWorkCommand,
): RejectReason | null {
  const { state } = ctx;
  if (!isWhole(command.structure)) return 'malformed';
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  if (structure.work === null) return 'unknownTarget';
  return null;
}

export function applyCancelWork(ctx: Ctx, player: SimPlayer, command: CancelWorkCommand): void {
  const { state, index, events } = ctx;
  const structure = findById(state.structures, command.structure);
  const def = structure === undefined ? undefined : index.structure(structure.type);
  if (structure === undefined || def === undefined || structure.work === null) return;

  const wasBuilding = structure.work === 'building';
  const paidCost: ResourceAmounts = wasBuilding
    ? (levelOf(def, 1)?.cost ?? {})
    : def.category === 'core'
      ? (index.tier(player.tier + 1)?.ascendCost ?? {})
      : (def.levels[structure.level]?.cost ?? {});

  if (hasEconomy(state)) {
    grantClamped(player, paidCost, CANCEL_WORK_REFUND_PERMILLE);
  }

  if (wasBuilding) {
    state.structures = state.structures.filter((other) => other !== structure);
    state.zones = state.zones.filter((zone) => zone.structure !== structure.id);
    touchRoutes(state.islands[structure.island]);
    invalidateSynergies(ctx, structure.island);
    countHoldings(state, index, player);
    countWisps(state, player);
    events.push({
      tick: state.tick,
      type: 'structureRemoved',
      structure: structure.id,
      structureType: structure.type,
      owner: structure.owner,
      island: structure.island,
      tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    });
    return;
  }

  structure.work = null;
  structure.workEndsTick = null;
  if (structure.state !== 'destroyed') {
    structure.state = 'active';
    structure.stateEndsTick = null;
  }
  invalidateSynergies(ctx, structure.island);
  countHoldings(state, index, player);
  countWisps(state, player);
}

/**
 * A Wisp is done. A new structure starts to work, and an upgraded one goes up
 * a level. Work that ends on a structure in ruins still counts: it has its
 * new level when the Starheart rebuilds it.
 */
function finishWork(ctx: Ctx, structure: SimStructure): void {
  const { state, index, events } = ctx;
  const upgraded = structure.work === 'upgrading';
  structure.work = null;
  structure.workEndsTick = null;
  if (structure.state !== 'destroyed') {
    structure.state = 'active';
    structure.stateEndsTick = null;
  }
  const def = index.structure(structure.type);
  const owner = state.players[structure.owner];
  if (def === undefined || owner === undefined) return;

  let ascended = false;
  if (upgraded) {
    structure.level += 1;
    const hp = structureMaxHp(state, def, structure.level);
    // It keeps whatever damage it has taken.
    if (structure.state !== 'destroyed') {
      structure.hp = Math.max(1, structure.hp + hp - structure.maxHp);
    }
    structure.maxHp = hp;

    const tier = def.category === 'core' ? index.tier(owner.tier + 1) : undefined;
    if (tier !== undefined) {
      // The army's room goes up with the tier, when the holdings are counted below.
      owner.tier = tier.tier;
      owner.wisps = tier.wisps;
      upgradeParagon(state, index, owner);
      ascended = true;
    }
  }
  // Refresh the island synergy cache as soon as construction or an upgrade completes.
  invalidateSynergies(ctx, structure.island);
  countWisps(state, owner);
  countHoldings(state, index, owner);
  events.push({
    tick: state.tick,
    type: 'structureCompleted',
    structure: structure.id,
    structureType: structure.type,
    island: structure.island,
    level: structure.level,
  });
  if (ascended) {
    events.push({ tick: state.tick, type: 'ascended', player: owner.id, tier: owner.tier });
  }
}

// ---------------------------------------------------------------------------
// Rebuilding after a raid
// ---------------------------------------------------------------------------

/**
 * A structure that fell with no raid under way, such as one a toppling tower
 * landed on after the horn, is back as soon as a Starheart can manage.
 */
export function rebuildSoon(ctx: Ctx, structure: SimStructure): void {
  const ticks = ticksFromMs(ctx.index.data.rules.rebuild.minMs);
  structure.stateEndsTick = ctx.state.tick + Math.max(1, starfallTicks(ctx, ticks));
}

/**
 * The aftermath of a raid on an island. What still stands is whole again at
 * once. What fell is rebuilt free: the Starheart first, then the others one
 * by one in id order, evenly spaced up to the longest rebuild time. A trap
 * that went off is left as it is, for its Warden to re-arm.
 */
export function restoreAfterRaid(ctx: Ctx, islandId: number): void {
  const { state, index } = ctx;
  const rules = index.data.rules.rebuild;
  const first = ticksFromMs(rules.minMs);
  const last = ticksFromMs(rules.maxMs);

  let others = 0;
  let mended = false;
  for (const structure of state.structures) {
    if (structure.island !== islandId) continue;
    if (structure.state !== 'destroyed') {
      if (structure.hp < structure.maxHp) mended = true;
      structure.hp = structure.maxHp;
    } else if (
      structure.stateEndsTick === null &&
      index.structure(structure.type)?.category !== 'core' &&
      !isTrap(index, structure)
    ) {
      others += 1;
    }
  }
  if (mended) touchRoutes(state.islands[islandId]);

  let place = 0;
  for (const structure of state.structures) {
    if (structure.island !== islandId || structure.state !== 'destroyed') continue;
    // One that fell outside a raid has its time already.
    if (structure.stateEndsTick !== null || isTrap(index, structure)) continue;
    let ticks = first;
    if (index.structure(structure.type)?.category !== 'core') {
      place += 1;
      ticks += Math.floor(((last - first) * place) / others);
    }
    structure.stateEndsTick = state.tick + Math.max(1, starfallTicks(ctx, ticks));
  }
}

/** The Starheart puts a destroyed structure back, at full strength. */
function rebuild(ctx: Ctx, structure: SimStructure): void {
  const { state, index, events } = ctx;
  structure.hp = structure.maxHp;
  // A Wisp that was at work on it carries on.
  structure.state = structure.work ?? 'active';
  structure.stateEndsTick = structure.workEndsTick;
  // A defense that lies in wait is built back into its hiding place.
  if (index.structure(structure.type)?.ambush !== undefined) structure.hidden = true;
  touchRoutes(state.islands[structure.island]);
  const owner = state.players[structure.owner];
  if (owner !== undefined) countHoldings(state, index, owner);
  events.push({
    tick: state.tick,
    type: 'structureRebuilt',
    structure: structure.id,
    structureType: structure.type,
    island: structure.island,
  });
}

// ---------------------------------------------------------------------------
// Each tick
// ---------------------------------------------------------------------------

/**
 * Runs the economy for one tick: Wisps finish their work, the Starheart
 * rebuilds what is due, and collectors add to the stores.
 */
export function advanceEconomy(ctx: Ctx): void {
  const { state, index } = ctx;
  const produces = hasEconomy(state);
  const rapidAether = hasMutator(state, 'rapidAether');

  // Operational Wisp Lodges accelerate all active construction/upgrades on the island.
  for (const player of state.players) {
    if (player.wispsBusy === 0) {
      player.wispBonus = 0;
      continue;
    }
    const bonus = wispSpeedBonusPermille(state, player.id);
    if (bonus <= 0) continue;
    player.wispBonus += bonus;
    const extra = Math.floor(player.wispBonus / 1000);
    if (extra <= 0) continue;
    player.wispBonus -= extra * 1000;
    for (const structure of state.structures) {
      if (structure.owner !== player.id || structure.workEndsTick === null) continue;
      structure.workEndsTick = Math.max(state.tick, structure.workEndsTick - extra);
      if (structure.state === 'building' || structure.state === 'upgrading') {
        structure.stateEndsTick = structure.workEndsTick;
      }
    }
  }

  for (const structure of state.structures) {
    if (structure.workEndsTick !== null && state.tick >= structure.workEndsTick) {
      finishWork(ctx, structure);
    }
    if (
      structure.state === 'destroyed' &&
      structure.stateEndsTick !== null &&
      state.tick >= structure.stateEndsTick
    ) {
      rebuild(ctx, structure);
    }
    if (!produces || !works(structure)) continue;
    const def = index.structure(structure.type);
    const owner = state.players[structure.owner];
    if (def?.produces === undefined || owner === undefined) continue;
    const baseRate = levelOf(def, structure.level)?.producedPerMinute ?? 0;
    const yieldPermille = synergyFor(ctx, structure).yieldPermille;
    let rate = yieldPermille === 1000 ? baseRate : Math.trunc((baseRate * yieldPermille) / 1000);
    if (rapidAether && def.produces === 'aether') {
      rate = Math.trunc((rate * 1400) / 1000);
    }
    owner.produced[def.produces] += rate;
  }
  if (!produces) return;

  for (const player of state.players) {
    for (const resource of RESOURCES) {
      const whole = Math.floor(player.produced[resource] / TICKS_PER_MINUTE);
      if (whole === 0) continue;
      player.produced[resource] -= whole * TICKS_PER_MINUTE;
      // What does not fit in the stores is wasted.
      const room = Math.max(0, player.storage[resource] - player.resources[resource]);
      player.resources[resource] += Math.min(room, whole);
    }
  }
}
