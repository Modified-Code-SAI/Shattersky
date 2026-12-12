/**
 * The army at home: squads trained at the War Hall, and survivors of a raid
 * flying home to heal.
 *
 * A squad takes its army capacity from the moment it is queued for training
 * until it is lost. Squads away on a raid keep their place, and when the raid
 * ends only the ones that come home still take theirs.
 */
import type { DataIndex } from '@shattersky/data';
import {
  ticksFromMs,
  type CancelTrainingCommand,
  type DismissSquadCommand,
  type PlayerId,
  type RejectReason,
  type TrainSquadCommand,
} from '@shattersky/protocol';
import { canPay, grantClamped, isWhole, pay } from './checks.ts';
import {
  carryRoomOf,
  hasEconomy,
  hasWorking,
  inTheFight,
  researchLevel,
  unitLevelOf,
  works,
  type Ctx,
} from './context.ts';
import type { SimPlayer, SimRaid, SimSquadStock } from './state.ts';

/** Counts the army capacity a Warden uses again: squads ready, away, in training and healing. */
export function countArmy(index: DataIndex, player: SimPlayer): void {
  const capacity = (unitType: string): number => index.unit(unitType)?.capacity ?? 0;
  let used = 0;
  for (const stock of player.squads) {
    used += (stock.count + stock.away + (stock.allyAway ?? 0)) * capacity(stock.unitType);
  }
  for (const squad of player.training) used += capacity(squad.unitType);
  for (const squads of player.healing) used += squads.count * capacity(squads.unitType);
  player.armyUsed = used;
}

/**
 * The siege units a Warden has: the ones ready, away on a raid, in training
 * and healing. They take a siege slot each, and none of the army's capacity.
 */
export function siegeUnitsOf(index: DataIndex, player: SimPlayer): number {
  const isSiege = (unitType: string): boolean => index.unit(unitType)?.slot === 'siege';
  let units = 0;
  for (const stock of player.squads) {
    if (isSiege(stock.unitType)) units += stock.count + stock.away + (stock.allyAway ?? 0);
  }
  for (const squad of player.training) {
    if (isSiege(squad.unitType)) units += 1;
  }
  for (const squads of player.healing) {
    if (isSiege(squads.unitType)) units += squads.count;
  }
  return units;
}

/** A Warden's squads of one unit type. Starts the entry when they have had none yet. */
export function stockOf(player: SimPlayer, unitType: string): SimSquadStock {
  let stock = player.squads.find((entry) => entry.unitType === unitType);
  if (stock === undefined) {
    stock = { unitType, count: 0, away: 0, allyAway: 0, spare: 0 };
    player.squads.push(stock);
  }
  return stock;
}

/** True while a Warden has a building that trains squads, standing and at work. */
function canTrain(ctx: Ctx, player: SimPlayer): boolean {
  return hasWorking(ctx.state, ctx.index, player.id, 'trainsSquads');
}

/**
 * The highest tier of troops a Warden's War Halls can train: the level of the
 * highest one standing and at work. 0 when none is.
 */
export function trainsUpTo(ctx: Ctx, player: SimPlayer): number {
  let level = 0;
  for (const structure of ctx.state.structures) {
    if (structure.owner !== player.id || !works(structure)) continue;
    if (ctx.index.structure(structure.type)?.role !== 'trainsSquads') continue;
    level = Math.max(level, structure.level);
  }
  return level;
}

export function checkTrain(
  ctx: Ctx,
  player: SimPlayer,
  command: TrainSquadCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.unitType !== 'string') return 'malformed';
  const def = index.unit(command.unitType);
  // A squad costs what the level its Warden has researched costs.
  const level = def === undefined ? undefined : unitLevelOf(def, researchLevel(player, def.id));
  if (def === undefined || level === undefined) return 'unknownType';
  if (def.unlockTier > player.tier) return 'locked';
  if (hasEconomy(state) && !canTrain(ctx, player)) return 'needsStructure';
  // A War Hall's level sets which troops it trains: those of its tier and below.
  if (hasEconomy(state) && trainsUpTo(ctx, player) < def.unlockTier) return 'needsUpgrade';
  if (def.slot === 'siege') {
    // A siege unit takes a siege slot, and none of the army's capacity.
    if (siegeUnitsOf(index, player) >= index.data.rules.raid.siegeSlots) return 'siegeSlotTaken';
  } else if (player.armyUsed + def.capacity > player.armyCapacity) {
    return 'armyFull';
  }
  if (hasEconomy(state) && !canPay(player, level.cost)) return 'notEnoughResources';
  return null;
}

export function applyTrain(ctx: Ctx, player: SimPlayer, command: TrainSquadCommand): void {
  const { state, index, events } = ctx;
  const def = index.unit(command.unitType);
  const level = def === undefined ? undefined : unitLevelOf(def, researchLevel(player, def.id));
  if (def === undefined || level === undefined) return;
  if (hasEconomy(state)) {
    pay(player, level.cost);
    player.training.push({ unitType: def.id, ticksLeft: Math.max(1, ticksFromMs(def.trainMs)) });
  } else {
    // Outside a match a squad is free and stands ready at once.
    stockOf(player, def.id).count += 1;
    events.push({ tick: state.tick, type: 'squadTrained', player: player.id, unitType: def.id });
  }
  countArmy(index, player);
}

export function checkCancelTraining(
  _ctx: Ctx,
  player: SimPlayer,
  command: CancelTrainingCommand,
): RejectReason | null {
  const idx = command.index;
  if (idx !== null && (!isWhole(idx) || idx < 0)) return 'malformed';
  if (player.training.length === 0) return 'unknownTarget';
  const target = idx ?? player.training.length - 1;
  if (target < 0 || target >= player.training.length) return 'unknownTarget';
  return null;
}

export function applyCancelTraining(
  ctx: Ctx,
  player: SimPlayer,
  command: CancelTrainingCommand,
): void {
  const { state, index } = ctx;
  const target = command.index ?? player.training.length - 1;
  const entry = player.training[target];
  if (entry === undefined) return;
  player.training.splice(target, 1);
  if (hasEconomy(state)) {
    const def = index.unit(entry.unitType);
    const level = def === undefined ? undefined : unitLevelOf(def, researchLevel(player, def.id));
    if (level !== undefined) grantClamped(player, level.cost, 1000);
  }
  countArmy(index, player);
}

export function checkDismissSquad(
  ctx: Ctx,
  player: SimPlayer,
  command: DismissSquadCommand,
): RejectReason | null {
  const { index } = ctx;
  if (typeof command.unitType !== 'string') return 'malformed';
  const def = index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  if (player.raid !== null) return 'alreadyRaiding';
  const stock = player.squads.find((entry) => entry.unitType === def.id);
  if ((stock?.count ?? 0) < 1) return 'noSquadReady';
  // Do not dismiss the last ready siege carrier while a squad is still aboard it.
  if (carryRoomOf(def) > 0) {
    let carriers = 0;
    for (const s of player.squads) {
      if (carryRoomOf(index.unit(s.unitType)) > 0) carriers += s.count;
    }
    const aboard = player.carried.reduce((sum, s) => sum + s.count, 0);
    if (aboard > carriers - 1) return 'siegeFull';
  }
  return null;
}

export function applyDismissSquad(ctx: Ctx, player: SimPlayer, command: DismissSquadCommand): void {
  const stock = player.squads.find((entry) => entry.unitType === command.unitType);
  if (stock === undefined || stock.count < 1) return;
  stock.count -= 1;
  countArmy(ctx.index, player);
}

/** Runs every Warden's army at home for one tick: healing, and the training queue. */
export function advanceArmy(ctx: Ctx): void {
  const { state, events } = ctx;
  for (const player of state.players) {
    // Healed squads stand ready again. The list is in the order they heal.
    let healed = 0;
    for (const squads of player.healing) {
      if (state.tick < squads.readyTick) break;
      stockOf(player, squads.unitType).count += squads.count;
      healed += 1;
    }
    if (healed > 0) player.healing.splice(0, healed);

    // Squads are trained one after another, and only while a War Hall works.
    const first = player.training[0];
    if (first === undefined || !canTrain(ctx, player)) continue;
    first.ticksLeft -= 1;
    if (first.ticksLeft > 0) continue;
    player.training.shift();
    stockOf(player, first.unitType).count += 1;
    events.push({
      tick: state.tick,
      type: 'squadTrained',
      player: player.id,
      unitType: first.unitType,
    });
  }
}

/**
 * The raiders' squads go home as a raid ends. Call it before the raiders
 * leave the island.
 *
 * A squad still falling as a comet goes straight back on the skyship. Of the
 * squads that landed, the units still alive fly home, and every full squad's
 * worth of one unit type heals and stands ready again later. Survivors that
 * do not fill a squad wait at home and join the survivors of the next raid.
 *
 * `cameOut` are the units that came out of siege units. They are not their
 * Warden's army any more, and go home another way: see `siege.ts`.
 *
 * `seats` are the Wardens whose squads come home: all the raiders when the
 * raid ends, and one alone when they leave a raid shared with a partner.
 */
export function squadsComeHome(
  ctx: Ctx,
  raid: SimRaid,
  cameOut: ReadonlySet<number>,
  seats: readonly PlayerId[] = raid.attackers,
): void {
  const { state, index, events } = ctx;
  const alive = new Map<string, number>();
  for (const unit of state.units) {
    if (unit.island !== raid.island || unit.kind !== 'raider' || !inTheFight(unit)) continue;
    if (cameOut.has(unit.id)) continue;
    const key = `${unit.owner}:${unit.type}`;
    alive.set(key, (alive.get(key) ?? 0) + 1);
  }
  for (const landing of state.landings) {
    if (landing.island !== raid.island || landing.passenger !== null) continue;
    if (landing.allyDefense === true) continue;
    if (!seats.includes(landing.owner)) continue;
    const owner = state.players[landing.owner];
    if (owner === undefined) continue;
    const stock = stockOf(owner, landing.unitType);
    stock.count += 1;
    stock.away = Math.max(0, stock.away - 1);
  }

  const readyTick = state.tick + ticksFromMs(index.data.rules.raid.survivorHealMs);
  for (const seat of seats) {
    const player = state.players[seat];
    if (player === undefined) continue;
    for (const stock of player.squads) {
      const def = index.unit(stock.unitType);
      if (def === undefined) continue;
      const pool = stock.spare + (alive.get(`${seat}:${stock.unitType}`) ?? 0);
      // No more squads come home than went out.
      const count = Math.min(stock.away, Math.floor(pool / def.squadSize));
      stock.away = 0;
      stock.spare = pool % def.squadSize;
      if (count === 0) continue;
      player.healing.push({ unitType: stock.unitType, count, readyTick });
      events.push({
        tick: state.tick,
        type: 'squadsReturned',
        player: seat,
        raid: raid.id,
        unitType: stock.unitType,
        count,
        readyTick,
      });
    }
    countArmy(index, player);
  }
}

/**
 * Returns surviving emergency ally-reinforcement squads (and any still-falling
 * ally-defense comets) on `islandId` back to their senders' armies.
 */
export function allyReinforcementsComeHome(
  ctx: Ctx,
  islandId: number,
  raidId: number,
  onlyOwner?: PlayerId,
): void {
  const { state, index, events } = ctx;
  const alive = new Map<string, number>();
  const owners = new Set<PlayerId>();

  for (const unit of state.units) {
    if (unit.island !== islandId || unit.kind !== 'allyDefender' || !inTheFight(unit)) continue;
    if (onlyOwner !== undefined && unit.owner !== onlyOwner) continue;
    owners.add(unit.owner);
    const key = `${unit.owner}:${unit.type}`;
    alive.set(key, (alive.get(key) ?? 0) + 1);
  }

  for (const landing of state.landings) {
    if (landing.island !== islandId || landing.passenger !== null || landing.allyDefense !== true) {
      continue;
    }
    if (onlyOwner !== undefined && landing.owner !== onlyOwner) continue;
    const owner = state.players[landing.owner];
    if (owner === undefined) continue;
    owners.add(landing.owner);
    const stock = stockOf(owner, landing.unitType);
    stock.count += 1;
    stock.allyAway = Math.max(0, stock.allyAway - 1);
  }

  for (const player of state.players) {
    if (onlyOwner !== undefined && player.id !== onlyOwner) continue;
    if (player.squads.some((s) => s.allyAway > 0)) {
      if (player.id !== islandId && state.players[islandId]?.team === player.team) {
        owners.add(player.id);
      }
    }
  }

  const readyTick = state.tick + ticksFromMs(index.data.rules.raid.survivorHealMs);
  for (const seat of [...owners].sort((a, b) => a - b)) {
    const player = state.players[seat];
    if (player === undefined) continue;
    for (const stock of player.squads) {
      if (stock.allyAway <= 0) continue;
      const def = index.unit(stock.unitType);
      if (def === undefined) {
        stock.allyAway = 0;
        continue;
      }
      const pool = stock.spare + (alive.get(`${seat}:${stock.unitType}`) ?? 0);
      const count = Math.min(stock.allyAway, Math.floor(pool / def.squadSize));
      stock.allyAway = 0;
      stock.spare = pool % def.squadSize;
      if (count === 0) continue;
      player.healing.push({ unitType: stock.unitType, count, readyTick });
      events.push({
        tick: state.tick,
        type: 'squadsReturned',
        player: seat,
        raid: raidId,
        unitType: stock.unitType,
        count,
        readyTick,
      });
    }
    countArmy(index, player);
  }
}
