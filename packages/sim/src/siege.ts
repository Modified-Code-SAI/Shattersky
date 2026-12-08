/**
 * Siege units: the Siege Tortoise, and anything else that takes the siege slot.
 *
 * A Warden may have only so many siege units at a time, and they take none of
 * the army's capacity: `army.ts` counts them. One that carries can take a
 * squad aboard at home: its Warden's own, or their partner's. A squad that
 * goes aboard leaves its Warden's army for good, as with a Garrison Hall. The
 * siege unit takes it along when it lands on a raid, and where the siege unit
 * dies the squad comes out and fights on. When the raid is over, whoever is
 * still alive is aboard again at home: with the siege unit if that lived, and
 * waiting for the next one if it did not.
 */
import type { DataIndex, UnitDef } from '@shattersky/data';
import type {
  LoadSquadCommand,
  PlayerId,
  RejectReason,
  UnloadSiegeCommand,
} from '@shattersky/protocol';
import { countArmy, stockOf } from './army.ts';
import { newUnit, restHeightOf, squadSpot } from './bodies.ts';
import { isWhole } from './checks.ts';
import {
  activeRaidOn,
  carryRoomOf,
  findById,
  inTheFight,
  newEntityId,
  researchLevel,
  unitLevelOf,
  type Ctx,
} from './context.ts';
import type { SimCarriedStock, SimHold, SimPlayer, SimRaid, SimState, SimUnit } from './state.ts';

/** The squads of one Warden and one unit type aboard a host's siege units. Starts the entry when there is none. */
function carriedStock(host: SimPlayer, owner: PlayerId, unitType: string): SimCarriedStock {
  let stock = host.carried.find((entry) => entry.owner === owner && entry.unitType === unitType);
  if (stock === undefined) {
    stock = { owner, unitType, count: 0, spare: 0 };
    host.carried.push(stock);
  }
  return stock;
}

/**
 * The siege units of a Warden that stand ready at home and carry: how many
 * there are, and the largest squad one of them takes, in army capacity.
 */
export function carriersOf(
  index: DataIndex,
  host: SimPlayer,
): { readonly carriers: number; readonly largest: number } {
  let carriers = 0;
  let largest = 0;
  for (const stock of host.squads) {
    const room = carryRoomOf(index.unit(stock.unitType));
    if (room === 0 || stock.count === 0) continue;
    carriers += stock.count;
    largest = Math.max(largest, room);
  }
  return { carriers, largest };
}

/** How many squads are aboard a Warden's siege units at home. */
export function squadsAboard(host: SimPlayer): number {
  let squads = 0;
  for (const stock of host.carried) squads += stock.count;
  return squads;
}

// ---------------------------------------------------------------------------
// Sending a squad aboard / unloading back to army
// ---------------------------------------------------------------------------

export function checkLoad(
  ctx: Ctx,
  player: SimPlayer,
  command: LoadSquadCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.unitType !== 'string' || !isWhole(command.host)) return 'malformed';
  const def = index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  const host = state.players[command.host];
  if (host === undefined) return 'unknownPlayer';
  // Your own siege unit, or your partner's.
  if (host.team !== player.team) return 'notYours';
  const stock = player.squads.find((entry) => entry.unitType === def.id);
  if ((stock?.count ?? 0) < 1) return 'noSquadReady';
  // A Warden who is away on a raid has their siege units with them.
  if (host.raid !== null) return 'noSiegeUnit';
  const { carriers, largest } = carriersOf(index, host);
  if (carriers === 0) return 'noSiegeUnit';
  // One squad to a siege unit, and nothing that takes a siege slot itself.
  if (def.slot === 'siege' || def.capacity > largest) return 'siegeFull';
  if (squadsAboard(host) >= carriers) return 'siegeFull';
  return null;
}

export function applyLoad(ctx: Ctx, player: SimPlayer, command: LoadSquadCommand): void {
  const { state, index, events } = ctx;
  const def = index.unit(command.unitType);
  const host = state.players[command.host];
  const stock = player.squads.find((entry) => entry.unitType === command.unitType);
  if (def === undefined || host === undefined || stock === undefined) return;
  // It leaves the army, and its army capacity is free again.
  stock.count -= 1;
  countArmy(index, player);
  carriedStock(host, player.id, def.id).count += 1;
  events.push({
    tick: state.tick,
    type: 'squadLoaded',
    player: player.id,
    host: host.id,
    unitType: def.id,
  });
}

export function checkUnloadSiege(
  ctx: Ctx,
  player: SimPlayer,
  command: UnloadSiegeCommand,
): RejectReason | null {
  if (typeof command.unitType !== 'string') return 'malformed';
  const def = ctx.index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  if (player.raid !== null) return 'alreadyRaiding';
  const stock =
    player.carried.find(
      (entry) => entry.owner === player.id && entry.unitType === def.id && entry.count >= 1,
    ) ?? player.carried.find((entry) => entry.unitType === def.id && entry.count >= 1);
  if (stock === undefined) return 'noSquadReady';
  if (player.armyUsed + def.capacity > player.armyCapacity) return 'armyFull';
  return null;
}

export function applyUnloadSiege(ctx: Ctx, player: SimPlayer, command: UnloadSiegeCommand): void {
  const def = ctx.index.unit(command.unitType);
  if (def === undefined) return;
  const stock =
    player.carried.find(
      (entry) => entry.owner === player.id && entry.unitType === def.id && entry.count >= 1,
    ) ?? player.carried.find((entry) => entry.unitType === def.id && entry.count >= 1);
  if (stock === undefined) return;
  stock.count -= 1;
  stockOf(player, def.id).count += 1;
  countArmy(ctx.index, player);
}

// ---------------------------------------------------------------------------
// On the raid
// ---------------------------------------------------------------------------

/**
 * A siege unit sets out for the island as a comet, and takes along the first
 * squad aboard that it has room for. `carrier` is the id of its landing, which
 * the unit that lands carries in `squad`.
 */
export function takeAlong(
  ctx: Ctx,
  host: SimPlayer,
  raid: SimRaid,
  def: UnitDef,
  carrier: number,
): void {
  const room = carryRoomOf(def);
  if (room === 0) return;
  for (const stock of host.carried) {
    if (stock.count === 0) continue;
    if ((ctx.index.unit(stock.unitType)?.capacity ?? 0) > room) continue;
    stock.count -= 1;
    raid.holds.push({
      carrier,
      host: host.id,
      owner: stock.owner,
      unitType: stock.unitType,
      units: null,
    });
    return;
  }
}

/**
 * A unit has died on the island it was raiding. If it was a siege unit with a
 * squad aboard, the squad comes out where it stood, and fights on for the
 * Warden who sent it.
 */
export function releaseSquad(ctx: Ctx, carrier: SimUnit): void {
  const { state, index, events } = ctx;
  if (carrier.kind !== 'raider' || carrier.squad === null) return;
  const hold = activeRaidOn(state, carrier.island)?.holds.find(
    (entry) => entry.carrier === carrier.squad && entry.units === null,
  );
  if (hold === undefined) return;
  const def = index.unit(hold.unitType);
  const island = state.islands[carrier.island];
  if (def === undefined || island === undefined) return;
  // A squad fights at the level its own Warden has researched.
  const rank = Math.min(researchLevel(state.players[hold.owner], def.id), def.levels.length);
  const hp = unitLevelOf(def, rank)?.hp ?? 1;

  const squad = newEntityId(state);
  const ids: number[] = [];
  for (let i = 0; i < def.squadSize; i++) {
    const spot = squadSpot(state, island, def, carrier.pos, i);
    const unit = newUnit(state, {
      kind: 'raider',
      type: def.id,
      level: rank,
      owner: hold.owner,
      island: carrier.island,
      squad,
      x: spot.x,
      y: spot.y,
      height: restHeightOf(def),
      facing: carrier.facing,
      hp,
    });
    state.units.push(unit);
    ctx.unitsOn[unit.island]?.push(unit);
    ctx.raidersOn[unit.island]?.push(unit);
    ids.push(unit.id);
  }
  hold.units = ids;
  events.push({
    tick: state.tick,
    type: 'squadReleased',
    carrier: carrier.id,
    carrierType: carrier.type,
    squad,
    unitType: def.id,
    owner: hold.owner,
    island: carrier.island,
    at: { x: carrier.pos.x, y: carrier.pos.y },
    units: ids,
  });
}

// ---------------------------------------------------------------------------
// Going home
// ---------------------------------------------------------------------------

/** True while the siege unit that landed as `carrier` is alive on the island, or still falling to it. */
function carrierLives(state: SimState, carrier: number): boolean {
  for (const landing of state.landings) {
    if (landing.id === carrier) return true;
  }
  // Its landing is the squad it is in, and nobody else's.
  for (const unit of state.units) {
    if (unit.squad === carrier) return inTheFight(unit);
  }
  return false;
}

/**
 * A raid is over, and the squads that siege units brought along are aboard
 * again at home. Call it while the raiders and the comets are still on the
 * island.
 *
 * A squad that never came out is back whole if its siege unit lived or was
 * still falling as a comet, and is lost with a siege unit that went over the
 * rim. Of a squad that came out, whoever is alive goes back: every full
 * squad's worth is a squad aboard again, and the rest wait at home and join
 * the survivors of the next raid.
 *
 * Returns the units that came out of siege units. They go home this way, and
 * not with their Warden's army.
 *
 * With `onlyHost`, only the siege units of that Warden come home, with what
 * they brought, whoever's it is: that Warden is leaving a raid shared with a
 * partner. The partner's stay.
 */
export function carriedComeHome(
  ctx: Ctx,
  raid: SimRaid,
  onlyHost: PlayerId | null = null,
): ReadonlySet<number> {
  const { state, index } = ctx;
  const cameOut = new Set<number>();
  const staying: SimHold[] = [];
  for (const hold of raid.holds) {
    if (onlyHost !== null && hold.host !== onlyHost) {
      staying.push(hold);
      continue;
    }
    const host = state.players[hold.host];
    const def = index.unit(hold.unitType);
    if (host === undefined || def === undefined) continue;
    const stock = carriedStock(host, hold.owner, hold.unitType);
    if (hold.units === null) {
      if (carrierLives(state, hold.carrier)) stock.count += 1;
      continue;
    }
    let pool = stock.spare;
    for (const id of hold.units) {
      cameOut.add(id);
      const unit = findById(state.units, id);
      if (unit !== undefined && inTheFight(unit)) pool += 1;
    }
    stock.count += Math.floor(pool / def.squadSize);
    stock.spare = pool % def.squadSize;
  }
  raid.holds = staying;
  return cameOut;
}
