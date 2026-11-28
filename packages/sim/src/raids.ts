/**
 * Raid rules: damage to structures, Sigils, and how a raid ends.
 *
 * Skeleton only. Loot, rebuilding and survivors coming home are not here yet.
 */
import type { StructureDef } from '@shattersky/data';
import { ticksFromMs, type Angle, type RaidEndReason, type Sigil } from '@shattersky/protocol';
import { activeRaidOn, type Ctx } from './context.ts';
import type { SimRaid, SimStructure } from './state.ts';

/**
 * Takes hit points off a structure and destroys it when none are left.
 * `toppleToward` is the way the blow was travelling.
 */
export function damageStructure(
  ctx: Ctx,
  structure: SimStructure,
  def: StructureDef,
  amount: number,
  source: number | null,
  toppleToward: Angle,
): void {
  if (structure.state === 'destroyed' || amount <= 0) return;
  const { state, events } = ctx;
  structure.hp = Math.max(0, structure.hp - amount);
  events.push({
    tick: state.tick,
    type: 'structureDamaged',
    structure: structure.id,
    island: structure.island,
    amount,
    hp: structure.hp,
    source,
  });
  if (structure.hp > 0) return;

  structure.state = 'destroyed';
  structure.stateEndsTick = null;
  structure.target = null;
  events.push({
    tick: state.tick,
    type: 'structureDestroyed',
    structure: structure.id,
    structureType: structure.type,
    owner: structure.owner,
    island: structure.island,
    tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    toppleDirection: def.topples ? toppleToward : null,
  });

  const raid = activeRaidOn(state, structure.island);
  if (raid === undefined || !def.countsForDestruction) return;
  raid.destroyed += 1;
  const breachAt = raid.destructible * ctx.index.data.rules.sigils.breachPermille;
  if (raid.destroyed * 1000 >= breachAt) awardSigil(ctx, raid, 'breach');
  if (def.category === 'core') awardSigil(ctx, raid, 'heartfall');
  if (raid.destroyed >= raid.destructible) awardSigil(ctx, raid, 'ruin');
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

  // Squads still falling go back on the skyship.
  for (const landing of state.landings) {
    if (landing.island !== raid.island) continue;
    const owner = state.players[landing.owner];
    const stock = owner?.squads.find((entry) => entry.unitType === landing.unitType);
    const def = index.unit(landing.unitType);
    if (owner === undefined || stock === undefined || def === undefined) continue;
    stock.count += 1;
    owner.armyUsed += def.capacity;
  }
  state.landings = state.landings.filter((landing) => landing.island !== raid.island);
  state.projectiles = state.projectiles.filter((shot) => shot.island !== raid.island);

  for (const unit of state.units) {
    if (unit.island !== raid.island || unit.kind !== 'raider') continue;
    events.push({
      tick: state.tick,
      type: 'unitDied',
      unit: unit.id,
      unitType: unit.type,
      owner: unit.owner,
      island: unit.island,
      at: { x: unit.pos.x, y: unit.pos.y },
      cause: 'retreated',
    });
  }
  state.units = state.units.filter((unit) => unit.island !== raid.island || unit.kind !== 'raider');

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

/** True while the attackers have anything on the island, on its way, or ready to land. */
function hasRaiders(ctx: Ctx, raid: SimRaid): boolean {
  const { state } = ctx;
  for (const unit of state.units) {
    if (unit.island === raid.island && unit.kind !== 'defender') return true;
  }
  for (const landing of state.landings) {
    if (landing.island === raid.island) return true;
  }
  for (const seat of raid.attackers) {
    const player = state.players[seat];
    if (player?.squads.some((stock) => stock.count > 0) === true) return true;
  }
  return false;
}
