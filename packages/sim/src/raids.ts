/**
 * Raid rules: destruction, Sigils, loot, Renown, and how a raid ends.
 */
import { RESOURCES, type StructureDef } from '@shattersky/data';
import {
  ticksFromMs,
  type RaidEndReason,
  type RenownReason,
  type Sigil,
} from '@shattersky/protocol';
import { allyReinforcementsComeHome, squadsComeHome } from './army.ts';
import { bodyOf, canFight } from './bodies.ts';
import {
  activeRaidOn,
  defendsIsland,
  levelOf,
  seatDefends,
  structureWithRole,
  touchRoutes,
  type Ctx,
} from './context.ts';
import { countHoldings } from './create.ts';
import { rebuildSoon, restoreAfterRaid, starfallTicks } from './economy.ts';
import { offerExpeditionRelics } from './expedition.ts';
import { garrisonGoesIn } from './garrison.ts';
import { bringParagonHome, paragonLost, paragonUnit } from './paragons.ts';
import { carriedComeHome } from './siege.ts';
import { PHANTOMS } from './traps.ts';
import type { SimPlayer, SimRaid, SimStructure, SimUnit } from './state.ts';
import { updateBountyStreak } from './world-events.ts';

/** Gives a Warden Renown. It counts for more during Starfall. */
function giveRenown(ctx: Ctx, player: SimPlayer, amount: number, reason: RenownReason): void {
  const { state, events } = ctx;
  const rules = ctx.index.data.rules.renown;
  const change =
    state.match.phase === 'starfall'
      ? Math.trunc((amount * rules.starfallPermille) / 1000)
      : amount;
  player.renown += change;
  events.push({
    tick: state.tick,
    type: 'renownChanged',
    player: player.id,
    change,
    renown: player.renown,
    reason,
  });
}

/**
 * How long a Warden's skyship recharges after a raid, in ticks: as long as
 * the level of their Sky Dock says, or as long as the match rules say for a
 * Warden with no dock. Starfall shortens it.
 */
function rechargeTicks(ctx: Ctx, player: SimPlayer): number {
  const { state, index } = ctx;
  const dock = structureWithRole(state, index, player.id, 'launchesRaids');
  const def = dock === undefined ? undefined : index.structure(dock.type);
  const level = dock === undefined || def === undefined ? undefined : levelOf(def, dock.level);
  const ms = level?.skyshipRechargeMs ?? index.data.rules.raid.skyshipRechargeMs;
  return starfallTicks(ctx, ticksFromMs(ms));
}

/**
 * What a raid gains when a structure falls: destruction, Sigils and loot.
 * Called once for every structure that is destroyed.
 */
export function structureFell(ctx: Ctx, structure: SimStructure, def: StructureDef): void {
  const { state, index } = ctx;
  const owner = state.players[structure.owner];
  // What it stored is gone until the Starheart rebuilds it, and so is the
  // army's room when it was the Muster Field.
  if (owner !== undefined && (def.stores !== undefined || def.role === 'mustersArmy')) {
    countHoldings(state, index, owner);
  }

  const raid = activeRaidOn(state, structure.island);
  if (raid === undefined) {
    rebuildSoon(ctx, structure);
    return;
  }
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
  // A store that was still being built held nothing. One that was finished or
  // upgraded after the raid began counts for what it holds now, and the loot
  // on offer still caps what the raid can take.
  if (structure.work === 'building') return;
  const storage = levelOf(def, structure.level)?.storage;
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
  // Against a stronghold that was barely built, the Sigils past the first
  // one or two earn no Renown, and no leader bonus either.
  const pays = raid.sigils.length <= raid.renownSigils;
  // Two Sigils or more against the Warden in the lead are worth a bonus.
  const bonus = pays && raid.againstLeader && raid.sigils.length === rules.leaderBonusMinSigils;
  const shards = ctx.index.data.rules.sigils.starshards;
  for (const seat of raid.attackers) {
    const player = state.players[seat];
    if (player === undefined) continue;
    if (pays) giveRenown(ctx, player, rules.perSigil, 'sigil');
    if (bonus) giveRenown(ctx, player, rules.leaderBonus, 'leaderBonus');
    // Every Sigil brings a few Starshards, as far as there is room for them.
    const room = Math.max(0, player.storage.starshards - player.resources.starshards);
    player.resources.starshards += Math.min(room, shards);
  }
}

/** Ends a raid: the raiders fly home, the skyship recharges, the shield goes up. */
export function endRaid(ctx: Ctx, raid: SimRaid, reason: RaidEndReason): void {
  const { state, events, index } = ctx;
  const rules = index.data.rules;
  raid.phase = 'ended';
  raid.phaseEndsTick = null;
  raid.endReason = reason;

  // Squads go home: the ones still falling straight back on the skyship, and
  // of the ones that landed, whoever is still alive. A Paragon still falling
  // goes home too. The squads that siege units brought along go back aboard.
  squadsComeHome(ctx, raid, carriedComeHome(ctx, raid));
  allyReinforcementsComeHome(ctx, raid.island, raid.id);
  for (const landing of state.landings) {
    if (landing.island !== raid.island || landing.passenger === null) continue;
    bringParagonHome(state, index, landing.passenger);
  }
  state.landings = state.landings.filter((landing) => landing.island !== raid.island);
  state.projectiles = state.projectiles.filter((shot) => shot.island !== raid.island);
  // What the raiders cast goes with them. A Mend the defender paid for carries
  // on. The phantoms of a Phantom Cage fade, below, and their zone with them.
  state.zones = state.zones.filter(
    (zone) =>
      zone.island !== raid.island ||
      (seatDefends(state, zone.owner, zone.island) && zone.behaviour !== PHANTOMS),
  );

  const goingHome: SimUnit[] = [];
  const goingIn: SimUnit[] = [];
  const staying: SimUnit[] = [];
  for (const unit of state.units) {
    if (unit.island !== raid.island) {
      staying.push(unit);
      continue;
    }
    // The squads that came out of the Garrison Hall go back into it.
    if (unit.kind === 'defender') {
      if (unit.hp > 0) goingIn.push(unit);
      continue;
    }
    // Emergency reinforcements from a partner return to their owner's army.
    if (unit.kind === 'allyDefender') {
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
    if (unit.kind === 'phantom') {
      if (unit.hp > 0) {
        events.push({
          tick: state.tick,
          type: 'unitDied',
          unit: unit.id,
          unitType: unit.type,
          owner: unit.owner,
          island: unit.island,
          at: { x: unit.pos.x, y: unit.pos.y },
          cause: unit.state === 'falling' ? 'fell' : 'faded',
        });
      }
      continue;
    }
    // A partner's Paragon that came to defend this island returns home when the raid ends.
    if (unit.kind === 'paragon' && unit.owner !== raid.defender && defendsIsland(state, unit)) {
      if (unit.hp > 0 && unit.state !== 'falling') {
        goingHome.push(unit);
        staying.push(unit);
      } else if (unit.hp > 0) {
        paragonLost(state, index, unit);
      }
      continue;
    }
    if (defendsIsland(state, unit)) {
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
  garrisonGoesIn(ctx, raid.island, goingIn);
  let hid = false;
  for (const structure of state.structures) {
    if (structure.island !== raid.island) continue;
    structure.target = null;
    structure.focus = 0;
    structure.strikeTick = null;
    const def = index.structure(structure.type);
    // A trap whose fuse was lit when the raid ended cools down and hides again.
    if (structure.fuseTick !== null) {
      structure.fuseTick = null;
      if (structure.state !== 'destroyed' && def?.hiddenFromRaiders === true) {
        structure.hidden = true;
      }
    }
    // A defense that lay in wait and was woken goes back into hiding.
    if (structure.state === 'destroyed' || structure.hidden) continue;
    if (def?.ambush === undefined) continue;
    structure.hidden = true;
    hid = true;
  }
  // What hides takes up no room.
  if (hid) touchRoutes(state.islands[raid.island]);

  for (const seat of raid.attackers) {
    const attacker = state.players[seat];
    if (attacker === undefined) continue;
    attacker.raid = null;
    attacker.skyshipReadyTick = state.tick + rechargeTicks(ctx, attacker);
  }
  // What stands is whole again, and the Starheart starts on what fell.
  restoreAfterRaid(ctx, raid.island);

  const defender = state.players[raid.defender];
  if (defender !== undefined) {
    defender.raidedBy = null;
    if (raid.sigils.length === 0) {
      giveRenown(ctx, defender, rules.renown.cleanDefense, 'cleanDefense');
    }
    if (state.enableWorldEvents) {
      for (const seat of raid.attackers) {
        updateBountyStreak(ctx, seat, defender.id, raid.sigils.length);
      }
    }
    if (
      state.match.mode === 'expedition' &&
      state.expedition !== null &&
      raid.sigils.length > 0 &&
      !state.expedition.stageCleared
    ) {
      state.expedition.stageCleared = true;
      offerExpeditionRelics(state);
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

/**
 * A Warden sounds the retreat from a raid shared with a partner, and leaves it
 * alone. Everything their skyship brought goes home with them, as if the raid
 * had ended for them: their squads still falling and the ones that landed,
 * their Paragon, their siege units and every squad those carry, whoever's it
 * is, and the Invocations they cast. A shot already in the air still lands.
 * The raid goes on for the partners still on it, with what their own skyships
 * brought, until it ends in the usual way. The Warden keeps the loot they
 * were given, and their skyship recharges from now.
 */
export function leaveRaid(ctx: Ctx, raid: SimRaid, player: SimPlayer): void {
  const { state, events, index } = ctx;
  const seat = player.id;
  // Units that came out of a partner's siege unit stay on with that partner.
  const othersCarried = new Set<number>();
  for (const hold of raid.holds) {
    if (hold.host === seat || hold.units === null) continue;
    for (const id of hold.units) othersCarried.add(id);
  }
  const ownCarried = carriedComeHome(ctx, raid, seat);
  squadsComeHome(ctx, raid, new Set([...ownCarried, ...othersCarried]), [seat]);
  for (const landing of state.landings) {
    if (landing.island !== raid.island || landing.owner !== seat) continue;
    if (landing.passenger !== null) bringParagonHome(state, index, landing.passenger);
  }
  state.landings = state.landings.filter(
    (landing) => landing.island !== raid.island || landing.owner !== seat,
  );
  state.zones = state.zones.filter((zone) => zone.island !== raid.island || zone.owner !== seat);

  const goingHome: SimUnit[] = [];
  const staying: SimUnit[] = [];
  for (const unit of state.units) {
    const leaving =
      unit.island === raid.island &&
      (ownCarried.has(unit.id) ||
        (unit.owner === seat && unit.kind !== 'defender' && !othersCarried.has(unit.id)));
    if (!leaving) {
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
      cause: unit.state === 'falling' ? 'fell' : 'retreated',
    });
    if (unit.kind === 'paragon') paragonLost(state, index, unit);
  }
  state.units = staying;
  for (const unit of goingHome) bringParagonHome(state, index, unit);

  raid.attackers = raid.attackers.filter((attacker) => attacker !== seat);
  player.raid = null;
  player.skyshipReadyTick = state.tick + rechargeTicks(ctx, player);
  events.push({
    tick: state.tick,
    type: 'raidLeft',
    raid: raid.id,
    player: seat,
    attackers: [...raid.attackers],
    island: raid.island,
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
 * True while the attackers have anything that can fight on the island, or
 * anything on its way, or a squad that can fight ready to land. A Paragon that
 * is alive at home counts as ready to land. A unit that only heals keeps no
 * raid going: when the last one that fights is gone, there is nobody left for
 * it to tend.
 */
function hasRaiders(ctx: Ctx, raid: SimRaid): boolean {
  const { state, index } = ctx;
  for (const unit of state.units) {
    if (unit.island !== raid.island || unit.hp <= 0 || defendsIsland(state, unit)) continue;
    if (canFight(bodyOf(ctx, unit))) return true;
  }
  for (const landing of state.landings) {
    if (landing.island === raid.island) return true;
  }
  for (const seat of raid.attackers) {
    const player = state.players[seat];
    if (player === undefined) continue;
    if (player.squads.some((stock) => stock.count > 0 && canFight(index.unit(stock.unitType)))) {
      return true;
    }
    // A Paragon standing at home can still be sent.
    if (paragonUnit(state, player)?.island === seat) return true;
  }
  return false;
}
