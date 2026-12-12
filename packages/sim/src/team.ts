/**
 * Team cooperation rules: direct resource sharing, Wisp lending, active ally
 * defense (deploying your Champion and emergency reinforcement squads onto a
 * partner's raided island), and live Team Bond combat synergy + Combo Bursts
 * during joint raids.
 */
import { RESOURCES } from '@shattersky/data';
import {
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type AidParagonCommand,
  type Fixed,
  type LendWispCommand,
  type PlayerId,
  type ReinforceAllyCommand,
  type RejectReason,
  type SendResourcesCommand,
} from '@shattersky/protocol';
import { allyReinforcementsComeHome, stockOf } from './army.ts';
import { isPoint, isWhole } from './checks.ts';
import { activeRaidOn, hasEconomy, inTheFight, newEntityId, type Ctx } from './context.ts';
import { countWisps } from './economy.ts';
import * as fx from './fx.ts';
import { distanceSqToCentre } from './geometry.ts';
import { bringParagonHome, paragonUnit } from './paragons.ts';
import type { SimPlayer, SimRaid, SimUnit } from './state.ts';

/** Cooldown between direct resource transfers to a partner (10 seconds). */
export const RESOURCE_AID_COOLDOWN_TICKS = ticksFromMs(10_000);
/** Maximum single resource transfer chunk. */
export const MAX_RESOURCE_AID_AMOUNT = 1000;
/** Build/upgrade speed bonus granted by a teammate's lent Wisp (+50% = 500 permille). */
export const LENT_WISP_SPEED_PERMILLE = 500;
/** Max share of sender's tier army capacity that can reinforce a partner's raided island (35%). */
export const ALLY_DEFENSE_CAP_PERMILLE = 350;
/** Joint raid army capacity cap per teammate (70%). */
export const JOINT_RAID_CAP_PERMILLE = 700;

/** Team Bond proximity distance between teammates' units (6 tiles). */
const TEAM_BOND_RANGE = fixedFromInt(6);
const TEAM_BOND_RANGE_SQ = TEAM_BOND_RANGE * TEAM_BOND_RANGE;
/** Duration of Team Bond aura refreshed on participating units (2 seconds). */
const TEAM_BOND_DURATION_TICKS = ticksFromMs(2000);
/** Duration of bonus Team Bond surge after a Team Combo Burst (3 seconds). */
const TEAM_BOND_BURST_SURGE_TICKS = ticksFromMs(3000);
/** Cross-teammate Invocation combo window (6 seconds). */
const INVOCATION_COMBO_WINDOW_TICKS = ticksFromMs(6000);
/** Charge gained per tick while teammates are actively bonded in combat. */
const TEAM_BOND_CHARGE_PER_TICK = 6;
/** Charge decay per tick when teammates drift apart. */
const TEAM_BOND_DECAY_PER_TICK = 2;
/** Instant charge bonus when teammates chain Invocations within 6 seconds. */
const INVOCATION_COMBO_CHARGE = 350;
/** Charge threshold to trigger a Team Combo Burst. */
export const TEAM_BOND_BURST_THRESHOLD = 1000;
/** Heal share of maxHp granted on a Team Combo Burst (12%). */
const TEAM_BOND_HEAL_PERMILLE = 120;
/** Team Bond movement and attack speed multiplier (+15% = 1150 permille). */
export const TEAM_BOND_HASTE_PERMILLE = 1150;

function isPartner(a: SimPlayer, b: SimPlayer | undefined): b is SimPlayer {
  return b !== undefined && b.id !== a.id && b.team === a.team;
}

// ---------------------------------------------------------------------------
// Direct resource sharing
// ---------------------------------------------------------------------------

export function checkSendResources(
  ctx: Ctx,
  player: SimPlayer,
  command: SendResourcesCommand,
): RejectReason | null {
  const { state } = ctx;
  if (!isWhole(command.recipient) || !isWhole(command.amount)) return 'malformed';
  if (!(RESOURCES as readonly string[]).includes(command.resource)) return 'malformed';
  if (command.amount <= 0 || command.amount > MAX_RESOURCE_AID_AMOUNT) return 'malformed';
  if (!hasEconomy(state)) return 'locked';
  const recipient = state.players[command.recipient];
  if (recipient === undefined) return 'unknownPlayer';
  if (!isPartner(player, recipient)) return 'notPartner';
  if (state.tick < player.resourceAidReadyTick) return 'onCooldown';
  if (player.resources[command.resource] < command.amount) return 'notEnoughResources';
  const room = Math.max(
    0,
    recipient.storage[command.resource] - recipient.resources[command.resource],
  );
  if (room <= 0) return 'storageFull';
  return null;
}

export function applySendResources(
  ctx: Ctx,
  player: SimPlayer,
  command: SendResourcesCommand,
): void {
  const { state, events } = ctx;
  const recipient = state.players[command.recipient];
  if (recipient === undefined) return;
  const res = command.resource;
  const room = Math.max(0, recipient.storage[res] - recipient.resources[res]);
  const received = Math.min(command.amount, room, player.resources[res]);
  if (received <= 0) return;
  player.resources[res] -= received;
  recipient.resources[res] += received;
  player.resourceAidReadyTick = state.tick + RESOURCE_AID_COOLDOWN_TICKS;
  events.push({
    tick: state.tick,
    type: 'resourcesSent',
    from: player.id,
    to: recipient.id,
    resource: res,
    amount: command.amount,
    received,
  });
}

// ---------------------------------------------------------------------------
// Wisp lending (+50% build/upgrade speed for partner)
// ---------------------------------------------------------------------------

export function checkLendWisp(
  ctx: Ctx,
  player: SimPlayer,
  command: LendWispCommand,
): RejectReason | null {
  const { state } = ctx;
  if (command.recipient !== null && !isWhole(command.recipient)) return 'malformed';
  if (!hasEconomy(state)) return 'locked';
  if (command.recipient === null) {
    return player.lentWispTo === null ? 'notAiding' : null;
  }
  const recipient = state.players[command.recipient];
  if (recipient === undefined) return 'unknownPlayer';
  if (!isPartner(player, recipient)) return 'notPartner';
  if (player.lentWispTo !== null) return 'noWispFree';
  if (player.wispsBusy >= player.wisps) return 'noWispFree';
  // Partner needs at least one active build/upgrade to boost.
  const hasWork = state.structures.some((s) => s.owner === recipient.id && s.work !== null);
  if (!hasWork) return 'unknownTarget';
  return null;
}

export function applyLendWisp(ctx: Ctx, player: SimPlayer, command: LendWispCommand): void {
  const { state, events } = ctx;
  player.lentWispTo = command.recipient;
  countWisps(state, player);
  events.push({
    tick: state.tick,
    type: 'wispLent',
    from: player.id,
    to: command.recipient,
  });
}

// ---------------------------------------------------------------------------
// Active ally defense: Champion + emergency reinforcements + recall
// ---------------------------------------------------------------------------

/** How much army capacity `player` may deploy as emergency reinforcements onto a partner's island. */
export function allyDefenseCap(ctx: Ctx, player: SimPlayer): number {
  const cap = ctx.index.tier(player.tier)?.armyCapacity ?? 0;
  return Math.floor((cap * ALLY_DEFENSE_CAP_PERMILLE) / 1000);
}

/** How much army capacity `player` currently has deployed defending a partner's island. */
export function allyDefenseUsed(ctx: Ctx, player: SimPlayer): number {
  let used = 0;
  for (const stock of player.squads) {
    const unit = ctx.index.unit(stock.unitType);
    if (unit?.slot === 'army') used += stock.allyAway * unit.capacity;
  }
  return used;
}

export function checkAidParagon(
  ctx: Ctx,
  player: SimPlayer,
  command: AidParagonCommand,
): RejectReason | null {
  const { state } = ctx;
  if (!isWhole(command.island) || !isPoint(command.at)) return 'malformed';
  const partner = state.players[command.island];
  const island = state.islands[command.island];
  if (partner === undefined || island === undefined) return 'unknownPlayer';
  if (!isPartner(player, partner)) return 'notPartner';
  const raid = activeRaidOn(state, command.island);
  if (raid?.phase !== 'assault') return 'notRaiding';
  if (player.paragon === null) return 'unknownType';
  const unit = paragonUnit(state, player);
  if (unit === undefined || !inTheFight(unit) || unit.state === 'airborne') return 'onCooldown';
  if (unit.island !== player.id) return 'alreadyRaiding';
  if (state.tick < unit.stunnedUntilTick || unit.cast !== null) return 'onCooldown';
  if (distanceSqToCentre(island, command.at) > island.rimRadius * island.rimRadius) {
    return 'unknownTarget';
  }
  return null;
}

export function applyAidParagon(ctx: Ctx, player: SimPlayer, command: AidParagonCommand): void {
  const { state, index, events } = ctx;
  const unit = paragonUnit(state, player);
  const paragon = player.paragon;
  if (unit === undefined || paragon === null) return;

  state.units = state.units.filter((other) => other !== unit);
  paragon.unit = null;
  unit.state = 'idle';
  unit.target = null;
  unit.order = null;
  unit.goal = null;
  unit.foe = null;
  unit.strikeTick = null;
  unit.strikeTarget = null;

  const landTick = state.tick + ticksFromMs(index.data.rules.raid.cometFallMs);
  const id = newEntityId(state);
  state.landings.push({
    id,
    owner: player.id,
    island: command.island,
    unitType: unit.type,
    at: { x: command.at.x, y: command.at.y },
    launchTick: state.tick,
    landTick,
    firstTarget: null,
    passenger: unit,
    allyDefense: true,
  });
  events.push({
    tick: state.tick,
    type: 'squadLaunched',
    squad: id,
    unitType: unit.type,
    owner: player.id,
    island: command.island,
    at: { x: command.at.x, y: command.at.y },
    landTick,
  });
}

export function checkReinforceAlly(
  ctx: Ctx,
  player: SimPlayer,
  command: ReinforceAllyCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (!isWhole(command.island) || typeof command.unitType !== 'string' || !isPoint(command.at)) {
    return 'malformed';
  }
  const partner = state.players[command.island];
  const island = state.islands[command.island];
  if (partner === undefined || island === undefined) return 'unknownPlayer';
  if (!isPartner(player, partner)) return 'notPartner';
  const raid = activeRaidOn(state, command.island);
  if (raid?.phase !== 'assault') return 'notRaiding';
  const def = index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  if (def.slot !== 'army') return 'allyDefenseLimit';
  const stock = player.squads.find((entry) => entry.unitType === def.id);
  if ((stock?.count ?? 0) < 1) return 'noSquadReady';
  if (allyDefenseUsed(ctx, player) + def.capacity > allyDefenseCap(ctx, player)) {
    return 'allyDefenseLimit';
  }
  if (distanceSqToCentre(island, command.at) > island.rimRadius * island.rimRadius) {
    return 'unknownTarget';
  }
  return null;
}

export function applyReinforceAlly(
  ctx: Ctx,
  player: SimPlayer,
  command: ReinforceAllyCommand,
): void {
  const { state, index, events } = ctx;
  const def = index.unit(command.unitType);
  const stock = stockOf(player, command.unitType);
  if (def === undefined || stock.count < 1) return;
  stock.count -= 1;
  stock.allyAway += 1;

  const landTick = state.tick + ticksFromMs(index.data.rules.raid.cometFallMs);
  const id = newEntityId(state);
  state.landings.push({
    id,
    owner: player.id,
    island: command.island,
    unitType: def.id,
    at: { x: command.at.x, y: command.at.y },
    launchTick: state.tick,
    landTick,
    firstTarget: null,
    passenger: null,
    allyDefense: true,
  });
  events.push({
    tick: state.tick,
    type: 'allyReinforced',
    player: player.id,
    island: command.island,
    unitType: def.id,
    squad: id,
    at: { x: command.at.x, y: command.at.y },
    landTick,
  });
}

/** Finds the partner island this player is currently actively aiding (Paragon or reinforcements). */
function aidedIslandOf(ctx: Ctx, player: SimPlayer): number | null {
  const { state } = ctx;
  const hero = paragonUnit(state, player);
  if (hero !== undefined && hero.island !== player.id) {
    const host = state.players[hero.island];
    if (isPartner(player, host)) return hero.island;
  }
  for (const landing of state.landings) {
    if (landing.owner === player.id && landing.allyDefense === true) return landing.island;
  }
  for (const unit of state.units) {
    if (unit.owner === player.id && unit.kind === 'allyDefender') return unit.island;
  }
  return null;
}

export function checkRecallAid(ctx: Ctx, player: SimPlayer): RejectReason | null {
  return aidedIslandOf(ctx, player) === null ? 'notAiding' : null;
}

export function applyRecallAid(ctx: Ctx, player: SimPlayer): void {
  const { state, index, events } = ctx;
  const island = aidedIslandOf(ctx, player);
  if (island === null) return;
  const raid = activeRaidOn(state, island);

  // Return surviving ally reinforcements and in-flight reinforcement comets.
  allyReinforcementsComeHome(ctx, island, raid?.id ?? 0, player.id);

  // Return in-flight aiding Paragon comet, if any.
  const keepLandings = [];
  for (const landing of state.landings) {
    if (landing.owner === player.id && landing.island === island && landing.allyDefense === true) {
      if (landing.passenger !== null) bringParagonHome(state, index, landing.passenger);
      continue;
    }
    keepLandings.push(landing);
  }
  state.landings = keepLandings;

  // Return aiding Paragon unit and remove recalled allyDefender units from the field.
  const keepUnits: SimUnit[] = [];
  let recalledHero: SimUnit | null = null;
  for (const unit of state.units) {
    if (unit.owner === player.id && unit.island === island && unit.kind === 'allyDefender') {
      if (unit.hp > 0) {
        events.push({
          tick: state.tick,
          type: 'unitDied',
          unit: unit.id,
          unitType: unit.type,
          owner: unit.owner,
          island: unit.island,
          at: { x: unit.pos.x, y: unit.pos.y },
          cause: unit.state === 'falling' ? 'fell' : 'retreated',
        });
      }
      continue;
    }
    if (
      unit.owner === player.id &&
      unit.island === island &&
      unit.kind === 'paragon' &&
      unit.state !== 'falling'
    ) {
      recalledHero = unit;
      keepUnits.push(unit);
      continue;
    }
    keepUnits.push(unit);
  }
  state.units = keepUnits;
  if (recalledHero !== null) bringParagonHome(state, index, recalledHero);

  events.push({
    tick: state.tick,
    type: 'aidRecalled',
    player: player.id,
    island,
  });
}

// ---------------------------------------------------------------------------
// Joint-raid Team Bond synergy & Combo Burst
// ---------------------------------------------------------------------------

/** Records a teammate casting an Invocation during a joint raid to trigger Invocation combos. */
export function recordTeamInvocation(
  ctx: Ctx,
  raid: SimRaid,
  caster: PlayerId,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state } = ctx;
  if (raid.attackers.length < 2) {
    raid.lastInvocationBy = caster;
    raid.lastInvocationTick = state.tick;
    return;
  }
  const chained =
    raid.lastInvocationBy !== null &&
    raid.lastInvocationBy !== caster &&
    state.tick - raid.lastInvocationTick <= INVOCATION_COMBO_WINDOW_TICKS;
  raid.lastInvocationBy = caster;
  raid.lastInvocationTick = state.tick;
  if (!chained) return;

  raid.teamBondActive = true;
  raid.teamBondCharge = Math.min(
    TEAM_BOND_BURST_THRESHOLD,
    raid.teamBondCharge + INVOCATION_COMBO_CHARGE,
  );
  // Immediately grant Team Bond aura to allied raiders near the Invocation combo.
  const boostRadius = fixedFromMilli(8000);
  const boostSq = boostRadius * boostRadius;
  for (const unit of state.units) {
    if (unit.island !== raid.island || !inTheFight(unit)) continue;
    if (!raid.attackers.includes(unit.owner)) continue;
    const dx = fx.sub(unit.pos.x, at.x);
    const dy = fx.sub(unit.pos.y, at.y);
    if (dx * dx + dy * dy <= boostSq) {
      unit.bondUntilTick = Math.max(unit.bondUntilTick, state.tick + TEAM_BOND_BURST_SURGE_TICKS);
    }
  }
  if (raid.teamBondCharge >= TEAM_BOND_BURST_THRESHOLD) {
    triggerTeamBondBurst(ctx, raid, at);
  }
}

function triggerTeamBondBurst(
  ctx: Ctx,
  raid: SimRaid,
  centre: { readonly x: Fixed; readonly y: Fixed },
): void {
  const { state, events } = ctx;
  raid.teamBondCharge = Math.max(0, raid.teamBondCharge - TEAM_BOND_BURST_THRESHOLD);
  raid.teamComboCount += 1;

  const healedUnits: number[] = [];
  for (const unit of ctx.unitsOn[raid.island] ?? state.units) {
    if (unit.island !== raid.island || !inTheFight(unit)) continue;
    if (!raid.attackers.includes(unit.owner)) continue;
    unit.bondUntilTick = Math.max(unit.bondUntilTick, state.tick + TEAM_BOND_BURST_SURGE_TICKS);
    if (unit.hp < unit.maxHp) {
      const heal = Math.max(1, Math.trunc((unit.maxHp * TEAM_BOND_HEAL_PERMILLE) / 1000));
      unit.hp = Math.min(unit.maxHp, unit.hp + heal);
      healedUnits.push(unit.id);
    }
  }

  events.push({
    tick: state.tick,
    type: 'teamBondBurst',
    raid: raid.id,
    island: raid.island,
    at: { x: centre.x, y: centre.y },
    healedUnits,
    comboCount: raid.teamComboCount,
  });
}

/** Advances Team Bond proximity aura and combo charge on active joint raids. */
export function advanceTeamBond(ctx: Ctx): void {
  const { state } = ctx;
  for (const raid of state.raids) {
    if (raid.phase !== 'assault' || raid.attackers.length < 2) {
      raid.teamBondActive = false;
      continue;
    }
    const raiders = ctx.raidersOn[raid.island] ?? [];
    if (raiders.length < 2) {
      raid.teamBondActive = false;
      raid.teamBondCharge = Math.max(0, raid.teamBondCharge - TEAM_BOND_DECAY_PER_TICK);
      continue;
    }

    // Group active raiders by teammate owner (at most 2 teammates in 2v2).
    const firstOwner = raiders[0]!.owner;
    const groupA: SimUnit[] = [];
    const groupB: SimUnit[] = [];
    for (const unit of raiders) {
      if (!inTheFight(unit)) continue;
      if (unit.owner === firstOwner) groupA.push(unit);
      else groupB.push(unit);
    }

    if (groupA.length === 0 || groupB.length === 0) {
      raid.teamBondActive = false;
      raid.teamBondCharge = Math.max(0, raid.teamBondCharge - TEAM_BOND_DECAY_PER_TICK);
      continue;
    }

    let bondedCount = 0;
    let sumX = 0;
    let sumY = 0;
    for (const a of groupA) {
      let linked = false;
      for (const b of groupB) {
        const dx = fx.sub(b.pos.x, a.pos.x);
        const dy = fx.sub(b.pos.y, a.pos.y);
        if (dx * dx + dy * dy <= TEAM_BOND_RANGE_SQ) {
          linked = true;
          b.bondUntilTick = Math.max(b.bondUntilTick, state.tick + TEAM_BOND_DURATION_TICKS);
        }
      }
      if (linked) {
        a.bondUntilTick = Math.max(a.bondUntilTick, state.tick + TEAM_BOND_DURATION_TICKS);
        bondedCount += 1;
        sumX += a.pos.x;
        sumY += a.pos.y;
      }
    }

    if (bondedCount === 0) {
      raid.teamBondActive = false;
      raid.teamBondCharge = Math.max(0, raid.teamBondCharge - TEAM_BOND_DECAY_PER_TICK);
      continue;
    }

    raid.teamBondActive = true;
    raid.teamBondCharge += TEAM_BOND_CHARGE_PER_TICK;
    if (raid.teamBondCharge >= TEAM_BOND_BURST_THRESHOLD) {
      const centre = {
        x: Math.trunc(sumX / bondedCount) as Fixed,
        y: Math.trunc(sumY / bondedCount) as Fixed,
      };
      triggerTeamBondBurst(ctx, raid, centre);
    }
  }
}
