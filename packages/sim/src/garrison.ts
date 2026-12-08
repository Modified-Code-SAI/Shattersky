/**
 * The Garrison Hall: squads that wait inside a stronghold and come out to
 * fight for it.
 *
 * A Warden sends ready squads to their own hall or to their partner's. A squad
 * that goes in leaves its Warden's army for good and takes the hall's capacity
 * instead. During a raid the squads come out of the hall's door, all at once,
 * the moment a raider comes close, or when the hall falls with them inside.
 * Out there each one is a unit that guards the island: the fighting itself is
 * in `units.ts`. When the raid is over, whoever is still alive goes back in.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  type Fixed,
  type GarrisonSquadCommand,
  type RejectReason,
  type UnloadGarrisonCommand,
} from '@shattersky/protocol';
import { countArmy, stockOf } from './army.ts';
import { newUnit, restHeightOf } from './bodies.ts';
import { isWhole } from './checks.ts';
import {
  activeRaidOn,
  defendsIsland,
  holds,
  inTheFight,
  levelOf,
  researchLevel,
  unitLevelOf,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import { distanceSqToRect, frontOf, rectOf } from './geometry.ts';
import type { SimPlayer, SimStructure, SimUnit } from './state.ts';

/** Room left between two units as they come out, beyond their own widths. */
const ELBOW_ROOM = fixedFromMilli(100);
/** Room left between the hall's door and the nearest unit that comes out. */
const DOORSTEP = fixedFromMilli(250);

/** A Warden's Garrison Halls, in id order, each with its data entry. */
function hallsOf(ctx: Ctx, player: SimPlayer): { hall: SimStructure; def: StructureDef }[] {
  const halls: { hall: SimStructure; def: StructureDef }[] = [];
  for (const structure of ctx.state.structures) {
    if (structure.owner !== player.id) continue;
    const def = ctx.index.structure(structure.type);
    if (def?.role === 'holdsGarrison') halls.push({ hall: structure, def });
  }
  return halls;
}

/**
 * The army capacity a Warden's Garrison Halls hold. A hall that lies in ruins
 * or is still being built holds none. One that is being upgraded keeps what it
 * held before.
 */
export function garrisonCapacity(ctx: Ctx, player: SimPlayer): number {
  let capacity = 0;
  for (const { hall, def } of hallsOf(ctx, player)) {
    if (holds(hall)) capacity += levelOf(def, hall.level)?.garrisonCapacity ?? 0;
  }
  return capacity;
}

/**
 * The capacity the squads inside a Warden's hall take. The ones out fighting
 * need no counting: nothing goes in while the stronghold is under raid.
 */
export function garrisonUsed(index: DataIndex, player: SimPlayer): number {
  let used = 0;
  for (const stock of player.garrison) {
    used += stock.count * (index.unit(stock.unitType)?.capacity ?? 0);
  }
  return used;
}

// ---------------------------------------------------------------------------
// Sending a squad in / unloading back to army
// ---------------------------------------------------------------------------

export function checkGarrison(
  ctx: Ctx,
  player: SimPlayer,
  command: GarrisonSquadCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.unitType !== 'string' || !isWhole(command.host)) return 'malformed';
  const def = index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  const host = state.players[command.host];
  if (host === undefined) return 'unknownPlayer';
  // Your own hall, or your partner's.
  if (host.team !== player.team) return 'notYours';
  const stock = player.squads.find((entry) => entry.unitType === def.id);
  if ((stock?.count ?? 0) < 1) return 'noSquadReady';
  const capacity = garrisonCapacity(ctx, host);
  if (capacity === 0) return 'needsStructure';
  // A hall has no room for a siege unit, however empty it is.
  if (def.slot === 'siege') return 'garrisonFull';
  // Nothing goes in once the scout has begun: the stronghold is locked.
  if (host.raidedBy !== null) return 'underRaid';
  if (garrisonUsed(index, host) + def.capacity > capacity) return 'garrisonFull';
  return null;
}

export function applyGarrison(ctx: Ctx, player: SimPlayer, command: GarrisonSquadCommand): void {
  const { state, index, events } = ctx;
  const def = index.unit(command.unitType);
  const host = state.players[command.host];
  const stock = player.squads.find((entry) => entry.unitType === command.unitType);
  if (def === undefined || host === undefined || stock === undefined) return;
  // It leaves the army, and its army capacity is free again.
  stock.count -= 1;
  countArmy(index, player);
  let inside = host.garrison.find(
    (entry) => entry.owner === player.id && entry.unitType === def.id,
  );
  if (inside === undefined) {
    inside = { owner: player.id, unitType: def.id, count: 0, out: 0, spare: 0 };
    host.garrison.push(inside);
  }
  inside.count += 1;
  events.push({
    tick: state.tick,
    type: 'squadGarrisoned',
    player: player.id,
    host: host.id,
    unitType: def.id,
  });
}

export function checkUnloadGarrison(
  ctx: Ctx,
  player: SimPlayer,
  command: UnloadGarrisonCommand,
): RejectReason | null {
  if (typeof command.unitType !== 'string') return 'malformed';
  const def = ctx.index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  if (player.raidedBy !== null) return 'underRaid';
  const stock =
    player.garrison.find(
      (entry) => entry.owner === player.id && entry.unitType === def.id && entry.count >= 1,
    ) ?? player.garrison.find((entry) => entry.unitType === def.id && entry.count >= 1);
  if (stock === undefined) return 'noSquadReady';
  if (player.armyUsed + def.capacity > player.armyCapacity) return 'armyFull';
  return null;
}

export function applyUnloadGarrison(
  ctx: Ctx,
  player: SimPlayer,
  command: UnloadGarrisonCommand,
): void {
  const def = ctx.index.unit(command.unitType);
  if (def === undefined) return;
  const stock =
    player.garrison.find(
      (entry) => entry.owner === player.id && entry.unitType === def.id && entry.count >= 1,
    ) ?? player.garrison.find((entry) => entry.unitType === def.id && entry.count >= 1);
  if (stock === undefined) return;
  stock.count -= 1;
  stockOf(player, def.id).count += 1;
  countArmy(ctx.index, player);
}

// ---------------------------------------------------------------------------
// Coming out
// ---------------------------------------------------------------------------

/**
 * The hall a Warden's squads come out of this tick, if any: one that a raider
 * has come close to, or one that has fallen with them inside.
 */
function hallToLeave(ctx: Ctx, host: SimPlayer): { hall: SimStructure; def: StructureDef } | null {
  const { state, index } = ctx;
  const halls = hallsOf(ctx, host);
  for (const entry of halls) {
    if (entry.hall.state === 'destroyed') return entry;
  }
  const near = fixedFromMilli(index.data.rules.raid.sallyMilli);
  for (const unit of state.units) {
    if (unit.island !== host.id || !inTheFight(unit) || defendsIsland(state, unit)) continue;
    for (const entry of halls) {
      if (!holds(entry.hall)) continue;
      const rect = rectOf(entry.def, entry.hall.tile, entry.hall.facing);
      if (distanceSqToRect(rect, unit.pos) <= near * near) return entry;
    }
  }
  return null;
}

/**
 * Every squad in the hall comes out of its door. They stand in rings round a
 * spot in front of it, far enough out that the last ring clears the doorstep.
 */
function sally(ctx: Ctx, host: SimPlayer, hall: SimStructure, def: StructureDef): void {
  const { state, index, events } = ctx;
  const island = state.islands[host.id];
  if (island === undefined) return;

  // Who comes out, in the order the squads went in.
  const leaving: {
    owner: number;
    type: string;
    level: number;
    hp: number;
    radius: Fixed;
    height: Fixed;
  }[] = [];
  let widest = fx.ZERO;
  for (const stock of host.garrison) {
    const unit = index.unit(stock.unitType);
    if (unit === undefined || stock.count === 0) continue;
    // A squad fights at the level its own Warden has researched.
    const level = Math.min(researchLevel(state.players[stock.owner], unit.id), unit.levels.length);
    const hp = unitLevelOf(unit, level)?.hp ?? 1;
    const radius = fixedFromMilli(unit.radiusMilli);
    widest = fx.max(widest, radius);
    for (let i = 0; i < stock.count * unit.squadSize; i++) {
      leaving.push({
        owner: stock.owner,
        type: unit.id,
        level,
        hp,
        radius,
        height: restHeightOf(unit),
      });
    }
    stock.out += stock.count;
    stock.count = 0;
  }
  if (leaving.length === 0) return;

  // One in the middle, six round it, twelve round those, and so on.
  let rings = 0;
  for (let room = 1; room < leaving.length; room += 6 * rings) rings += 1;
  const spacing = fx.add(fx.scale(widest, 2, 1), ELBOW_ROOM);
  const front = frontOf(rectOf(def, hall.tile, hall.facing), hall.facing);
  const out = fx.add(fx.add(fx.scale(spacing, rings, 1), widest), DOORSTEP);
  const at = {
    x: fx.add(front.x, fx.mul(fx.cos(front.angle), out)),
    y: fx.add(front.y, fx.mul(fx.sin(front.angle), out)),
  };

  const ids: number[] = [];
  let ring = 0;
  let slot = 0;
  for (const one of leaving) {
    let x = at.x;
    let y = at.y;
    if (ring > 0) {
      const angle = front.angle + Math.trunc((ANGLE_TURN * slot) / (6 * ring));
      const distance = fx.scale(spacing, ring, 1);
      x = fx.add(x, fx.mul(fx.cos(angle), distance));
      y = fx.add(y, fx.mul(fx.sin(angle), distance));
    }
    slot += 1;
    if (ring === 0 || slot === 6 * ring) {
      ring += 1;
      slot = 0;
    }
    // Inside the rim. A unit on foot that comes out into something built in
    // front of the door is moved clear of it by the physics, this same tick.
    const edge = fx.sub(island.rimRadius, one.radius);
    const fromCentreX = fx.sub(x, island.centre.x);
    const fromCentreY = fx.sub(y, island.centre.y);
    const fromCentre = fx.length(fromCentreX, fromCentreY);
    if (fromCentre > edge) {
      x = fx.add(island.centre.x, fx.scale(fromCentreX, edge, fromCentre));
      y = fx.add(island.centre.y, fx.scale(fromCentreY, edge, fromCentre));
    }
    const unit = newUnit(state, {
      kind: 'defender',
      type: one.type,
      level: one.level,
      owner: one.owner,
      island: host.id,
      squad: null,
      x,
      y,
      height: one.height,
      facing: front.angle,
      hp: one.hp,
    });
    state.units.push(unit);
    ids.push(unit.id);
  }

  events.push({
    tick: state.tick,
    type: 'garrisonSallied',
    structure: hall.id,
    owner: host.id,
    island: host.id,
    at,
    units: ids,
  });
}

/**
 * Runs every Garrison Hall for one tick: during the assault on its island, the
 * squads inside come out when a raider comes close or the hall has fallen.
 */
export function advanceGarrisons(ctx: Ctx): void {
  const { state } = ctx;
  for (const host of state.players) {
    if (!host.garrison.some((stock) => stock.count > 0)) continue;
    if (activeRaidOn(state, host.id)?.phase !== 'assault') continue;
    const leave = hallToLeave(ctx, host);
    if (leave !== null) sally(ctx, host, leave.hall, leave.def);
  }
}

// ---------------------------------------------------------------------------
// Going back in
// ---------------------------------------------------------------------------

/**
 * A raid is over, and the squads that came out go back into the hall.
 * `defenders` are the units still standing on the island, which the caller
 * takes off it. Every full squad's worth of one Warden's units of one type is
 * a squad in the hall again, whole and healed. Survivors that do not fill a
 * squad wait inside and join the survivors of the next raid.
 */
export function garrisonGoesIn(ctx: Ctx, islandId: number, defenders: readonly SimUnit[]): void {
  const { state, index, events } = ctx;
  const alive = new Map<string, number>();
  for (const unit of defenders) {
    // One that was already over the rim when the horn sounded is lost.
    const lost = unit.state === 'falling';
    events.push({
      tick: state.tick,
      type: 'unitDied',
      unit: unit.id,
      unitType: unit.type,
      owner: unit.owner,
      island: unit.island,
      at: { x: unit.pos.x, y: unit.pos.y },
      cause: lost ? 'fell' : 'retreated',
    });
    if (lost) continue;
    const key = `${unit.owner}:${unit.type}`;
    alive.set(key, (alive.get(key) ?? 0) + 1);
  }

  const host = state.players[islandId];
  if (host === undefined) return;
  for (const stock of host.garrison) {
    const def = index.unit(stock.unitType);
    if (def === undefined) continue;
    const pool = stock.spare + (alive.get(`${stock.owner}:${stock.unitType}`) ?? 0);
    // No more squads go back in than came out.
    stock.count += Math.min(stock.out, Math.floor(pool / def.squadSize));
    stock.out = 0;
    stock.spare = pool % def.squadSize;
  }
}
