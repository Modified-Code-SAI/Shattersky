/**
 * Raid rules: destruction, Sigils, loot, and how a raid ends.
 *
 * Rebuilding and survivors coming home are not here yet. They come with the
 * economy.
 */
import { RESOURCES, type StructureDef } from '@shattersky/data';
import { ticksFromMs, type RaidEndReason, type Sigil } from '@shattersky/protocol';
import { activeRaidOn, defendsIsland, seatDefends, type Ctx } from './context.ts';
import { storageOf } from './create.ts';
import { bringParagonHome, paragonLost, paragonUnit } from './paragons.ts';
import type { SimRaid, SimStructure, SimUnit } from './state.ts';

/**
 * What a raid gains when a structure falls: destruction, Sigils and loot.
 * Called once for every structure that is destroyed.
 */
export function structureFell(ctx: Ctx, structure: SimStructure, def: StructureDef): void {
  const { state, index } = ctx;
  const owner = state.players[structure.owner];
  // What it stored is gone until the Starheart rebuilds it.
  if (owner !== undefined && def.stores !== undefined) {
    owner.storage = storageOf(state, index, owner.id);
  }

  const raid = activeRaidOn(state, structure.island);
  if (raid === undefined) return;
  takeLoot(ctx, raid, structure, def);
  if (!def.countsForDestruction) return;
  raid.destroyed += 1;
  const breachAt = raid.destructible * index.data.rules.sigils.breachPermille;
  if (raid.destroyed * 1000 >= breachAt) awardSigil(ctx, raid, 'breach');
  if (def.category === 'core') awardSigil(ctx, raid, 'heartfall');
  if (raid.destroyed >= raid.destructible) awardSigil(ctx, raid, 'ruin');
}

/**
 * A store that falls gives up its share of the loot on offer, and the share is
 * banked at once. Each store's share is its part of all the storage that stood
 * when the raid began, so a raid that fells every store takes all that was on
 * offer, to the last unit.
 */
function takeLoot(ctx: Ctx, raid: SimRaid, structure: SimStructure, def: StructureDef): void {
  const { state, events } = ctx;
  const storage = def.levels[structure.level - 1]?.storage;
  const defender = state.players[raid.defender];
  if (storage === undefined || defender === undefined) return;

  for (const resource of RESOURCES) {
    const held = storage[resource] ?? 0;
    const capacity = raid.storeCapacity[resource];
    if (held <= 0 || capacity <= 0) continue;
    raid.storeFallen[resource] = Math.min(capacity, raid.storeFallen[resource] + held);
    const due = Math.floor((raid.lootOnOffer[resource] * raid.storeFallen[resource]) / capacity);
    // The defender may have spent some of it since the raid began.
    const amount = Math.min(due - raid.loot[resource], defender.resources[resource]);
    if (amount <= 0) continue;
    defender.resources[resource] -= amount;
    raid.loot[resource] += amount;

    // Partners split it evenly. The first seat gets what does not divide.
    const share = Math.floor(amount / raid.attackers.length);
    let left = amount - share * raid.attackers.length;
    for (const seat of raid.attackers) {
      const attacker = state.players[seat];
      if (attacker === undefined) continue;
      const room = Math.max(0, attacker.storage[resource] - attacker.resources[resource]);
      // What will not fit in the attacker's own stores is lost.
      attacker.resources[resource] += Math.min(room, share + left);
      left = 0;
    }
    events.push({
      tick: state.tick,
      type: 'lootTaken',
      raid: raid.id,
      island: raid.island,
      structure: structure.id,
      resource,
      amount,
    });
  }
}

function awardSigil(ctx: Ctx, raid: SimRaid, sigil: Sigil): void {
  if (raid.sigils.includes(sigil)) return;
  const { state, events } = ctx;
  const rules = ctx.index.data.rules.renown;
  raid.sigils.push(sigil);
  events.push({
    tick: state.tick,
    type: 'sigilEarned',
    raid: raid.id,
    island: raid.island,
    sigil,
  });
  // Renown counts double during Starfall.
  const change =
    state.match.phase === 'starfall'
      ? Math.trunc((rules.perSigil * rules.starfallPermille) / 1000)
      : rules.perSigil;
  for (const seat of raid.attackers) {
    const player = state.players[seat];
    if (player === undefined) continue;
    player.renown += change;
    events.push({
      tick: state.tick,
      type: 'renownChanged',
      player: seat,
      change,
      renown: player.renown,
      reason: 'sigil',
    });
  }
}

/** Ends a raid: the raiders fly home, the skyship recharges, the shield goes up. */
export function endRaid(ctx: Ctx, raid: SimRaid, reason: RaidEndReason): void {
  const { state, events, index } = ctx;
  const rules = index.data.rules;
  raid.phase = 'ended';
  raid.phaseEndsTick = null;
  raid.endReason = reason;

  // Squads still falling go back on the skyship, and a Paragon still falling goes home.
  for (const landing of state.landings) {
    if (landing.island !== raid.island) continue;
    if (landing.passenger !== null) {
      bringParagonHome(state, index, landing.passenger);
      continue;
    }
    const owner = state.players[landing.owner];
    const stock = owner?.squads.find((entry) => entry.unitType === landing.unitType);
    const def = index.unit(landing.unitType);
    if (owner === undefined || stock === undefined || def === undefined) continue;
    stock.count += 1;
    owner.armyUsed += def.capacity;
  }
  state.landings = state.landings.filter((landing) => landing.island !== raid.island);
  state.projectiles = state.projectiles.filter((shot) => shot.island !== raid.island);
  // What the raiders cast goes with them. A Mend the defender paid for carries on.
  state.zones = state.zones.filter(
    (zone) => zone.island !== raid.island || seatDefends(state, zone.owner, zone.island),
  );

  const goingHome: SimUnit[] = [];
  const staying: SimUnit[] = [];
  for (const unit of state.units) {
    if (unit.island !== raid.island || defendsIsland(state, unit)) {
      staying.push(unit);
      continue;
    }
    if (unit.hp <= 0) continue;
    // A Paragon goes home as it is. One that is past the rim falls like anyone else.
    if (unit.kind === 'paragon' && unit.state !== 'falling') {
      goingHome.push(unit);
      staying.push(unit);
      continue;
    }
    events.push({
      tick: state.tick,
      type: 'unitDied',
      unit: unit.id,
      unitType: unit.type,
      owner: unit.owner,
      island: unit.island,
      at: { x: unit.pos.x, y: unit.pos.y },
      // One that was already over the rim when the horn sounded does not come home.
      cause: unit.state === 'falling' ? 'fell' : 'retreated',
    });
    if (unit.kind === 'paragon') paragonLost(state, index, unit);
  }
  state.units = staying;
  for (const unit of goingHome) bringParagonHome(state, index, unit);
  for (const structure of state.structures) {
    if (structure.island !== raid.island) continue;
    structure.target = null;
    structure.strikeTick = null;
  }

  for (const seat of raid.attackers) {
    const attacker = state.players[seat];
    if (attacker === undefined) continue;
    attacker.raid = null;
    attacker.skyshipReadyTick = state.tick + ticksFromMs(rules.raid.skyshipRechargeMs);
  }

  const defender = state.players[raid.defender];
  if (defender !== undefined) {
    defender.raidedBy = null;
    if (raid.sigils.length === 0) {
      defender.renown += rules.renown.cleanDefense;
      events.push({
        tick: state.tick,
        type: 'renownChanged',
        player: defender.id,
        change: rules.renown.cleanDefense,
        renown: defender.renown,
        reason: 'cleanDefense',
      });
    }
    // There are no shields during Starfall.
    if (state.match.phase === 'founding' || state.match.phase === 'openWar') {
      const shieldMs = Math.max(
        rules.shield.minimumMs,
        rules.shield.perSigilMs * raid.sigils.length,
      );
      defender.shieldEndsTick = state.tick + ticksFromMs(shieldMs);
      events.push({
        tick: state.tick,
        type: 'shieldRaised',
        player: defender.id,
        endsTick: defender.shieldEndsTick,
      });
    }
  }

  events.push({
    tick: state.tick,
    type: 'raidEnded',
    raid: raid.id,
    attackers: [...raid.attackers],
    defender: raid.defender,
    island: raid.island,
    reason,
    sigils: [...raid.sigils],
    loot: { ...raid.loot },
  });
}

/** Moves raids along: the scout gives way to the assault, and finished raids end. */
export function settleRaids(ctx: Ctx): void {
  const { state, events, index } = ctx;
  for (const raid of state.raids) {
    if (raid.phase === 'ended' || raid.phaseEndsTick === null) continue;

    if (raid.phase === 'scout') {
      if (state.tick < raid.phaseEndsTick) continue;
      raid.phase = 'assault';
      raid.phaseEndsTick = state.tick + ticksFromMs(index.data.rules.raid.assaultMs);
      events.push({
        tick: state.tick,
        type: 'raidAssaultStarted',
        raid: raid.id,
        island: raid.island,
      });
      continue;
    }

    if (raid.sigils.includes('ruin')) endRaid(ctx, raid, 'ruin');
    else if (state.tick >= raid.phaseEndsTick) endRaid(ctx, raid, 'timeUp');
    else if (!hasRaiders(ctx, raid)) endRaid(ctx, raid, 'noRaiders');
  }
}

/**
 * True while the attackers have anything on the island, on its way, or ready
 * to land. A Paragon that is alive at home counts as ready to land.
 */
function hasRaiders(ctx: Ctx, raid: SimRaid): boolean {
  const { state } = ctx;
  for (const unit of state.units) {
    if (unit.island === raid.island && unit.hp > 0 && !defendsIsland(state, unit)) return true;
  }
  for (const landing of state.landings) {
    if (landing.island === raid.island) return true;
  }
  for (const seat of raid.attackers) {
    const player = state.players[seat];
    if (player === undefined) continue;
    if (player.squads.some((stock) => stock.count > 0)) return true;
    // A Paragon standing at home can still be sent.
    if (paragonUnit(state, player)?.island === seat) return true;
  }
  return false;
}
