/**
 * Keeps a running tally of what dealt the damage, felled the buildings and
 * stopped the raiders during each raid, so the end-of-raid panel can show a
 * clear battle breakdown.
 */
import type { DataIndex } from '@shattersky/data';
import type { RaidView, SimEvent, WorldView } from '@shattersky/protocol';

export interface RaidContribution {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  readonly destroyed: number;
  readonly slain: number;
}

export interface RaidBreakdownModel {
  readonly attackers: readonly RaidContribution[];
  readonly defenders: readonly RaidContribution[];
}

type Side = 'attacker' | 'defender';

interface EntityLabel {
  readonly side: Side;
  readonly id: string;
  readonly name: string;
}

interface SourceLabel {
  readonly id: string;
  readonly name: string;
}

interface MutableContribution {
  readonly id: string;
  readonly name: string;
  damage: number;
  destroyed: number;
  slain: number;
}

interface PushNote {
  readonly tick: number;
  readonly label: EntityLabel;
}

interface CastNote {
  readonly tick: number;
  readonly label: SourceLabel;
}

interface RaidRecap {
  readonly raidId: number;
  readonly islandId: number;
  readonly attackers: Set<number>;
  readonly defender: number;
  readonly entities: Map<number, EntityLabel>;
  readonly lastHitStructure: Map<number, SourceLabel>;
  readonly lastHitUnit: Map<number, EntityLabel>;
  readonly attackerStats: Map<string, MutableContribution>;
  readonly defenderStats: Map<string, MutableContribution>;
  lastCastInvocation: CastNote | null;
  lastCastWardenPower: CastNote | null;
  lastPush: PushNote | null;
}

const TOP_CONTRIBUTORS = 3;
/** Max ticks after an invocation/warden cast that an unsourced hit may still be attributed to it (covers delayed fallMs like Starstrike). */
const CAST_CREDIT_WINDOW_TICKS = 60;

function createRaidRecap(
  raidId: number,
  islandId: number,
  attackers: readonly number[],
  defender: number,
): RaidRecap {
  return {
    raidId,
    islandId,
    attackers: new Set(attackers),
    defender,
    entities: new Map(),
    lastHitStructure: new Map(),
    lastHitUnit: new Map(),
    attackerStats: new Map(),
    defenderStats: new Map(),
    lastCastInvocation: null,
    lastCastWardenPower: null,
    lastPush: null,
  };
}

function latestRaidOn(world: WorldView, islandId: number): RaidView | undefined {
  for (let i = world.raids.length - 1; i >= 0; i--) {
    const raid = world.raids[i];
    if (raid?.island === islandId) return raid;
  }
  return undefined;
}

function unitLabelOf(unitType: string, data: DataIndex): SourceLabel {
  const hero = data.paragon(unitType);
  if (hero !== undefined) return { id: hero.id, name: hero.name };
  const unit = data.unit(unitType);
  return { id: unitType, name: unit?.name ?? unitType };
}

function structureLabelOf(structureType: string, data: DataIndex): SourceLabel {
  const def = data.structure(structureType);
  return { id: structureType, name: def?.name ?? structureType };
}

function zoneLabelOf(ability: string, data: DataIndex): SourceLabel {
  const invocation = data.invocation(ability);
  if (invocation !== undefined) return { id: invocation.id, name: invocation.name };
  const wardenPower = data.data.wardenPowers.find((entry) => entry.id === ability);
  if (wardenPower !== undefined) return { id: wardenPower.id, name: wardenPower.name };
  const structure = data.structure(ability);
  if (structure !== undefined) return { id: structure.id, name: structure.name };
  return { id: ability, name: ability };
}

function sideOfOwner(owner: number, recap: RaidRecap, world: WorldView): Side {
  if (recap.attackers.has(owner)) return 'attacker';
  if (owner === recap.defender) return 'defender';
  const defenderTeam = world.players[recap.defender]?.team;
  const ownerTeam = world.players[owner]?.team;
  return defenderTeam !== undefined && ownerTeam === defenderTeam ? 'defender' : 'attacker';
}

function entryIn(
  table: Map<string, MutableContribution>,
  source: SourceLabel,
): MutableContribution {
  let found = table.get(source.id);
  if (found === undefined) {
    found = { id: source.id, name: source.name, damage: 0, destroyed: 0, slain: 0 };
    table.set(source.id, found);
  }
  return found;
}

function topContributions(table: Map<string, MutableContribution>): RaidContribution[] {
  const items: RaidContribution[] = [];
  for (const item of table.values()) {
    if (item.damage <= 0 && item.destroyed <= 0 && item.slain <= 0) continue;
    items.push({
      id: item.id,
      name: item.name,
      damage: item.damage,
      destroyed: item.destroyed,
      slain: item.slain,
    });
  }
  items.sort((a, b) => b.damage - a.damage || b.destroyed - a.destroyed || b.slain - a.slain);
  return items.slice(0, TOP_CONTRIBUTORS);
}

function recentCast(note: CastNote | null, tick: number): SourceLabel | null {
  if (note === null || tick - note.tick > CAST_CREDIT_WINDOW_TICKS) return null;
  return note.label;
}

export class RaidRecapTracker {
  readonly #raids = new Map<number, RaidRecap>();
  readonly #islandRaid = new Map<number, number>();

  clear(): void {
    this.#raids.clear();
    this.#islandRaid.clear();
  }

  /**
   * Indexes structures, units and lasting zones on islands with an active raid
   * before a tick steps, so nothing is missed if a blow ends it on that tick.
   */
  capture(world: WorldView, data: DataIndex): void {
    let anyActive = false;
    for (const raid of world.raids) {
      if (raid.phase === 'ended') continue;
      anyActive = true;
      this.#ensureRaid(raid);
    }
    if (!anyActive) return;

    for (const structure of world.structures) {
      const raidId = this.#islandRaid.get(structure.island);
      if (raidId === undefined) continue;
      const recap = this.#raids.get(raidId);
      if (recap === undefined || recap.entities.has(structure.id)) continue;
      const label = structureLabelOf(structure.type, data);
      recap.entities.set(structure.id, { side: 'defender', ...label });
    }

    for (const unit of world.units) {
      const raidId = this.#islandRaid.get(unit.island);
      if (raidId === undefined) continue;
      const recap = this.#raids.get(raidId);
      if (recap === undefined || recap.entities.has(unit.id)) continue;
      const label = unitLabelOf(unit.type, data);
      recap.entities.set(unit.id, { side: sideOfOwner(unit.owner, recap, world), ...label });
    }

    for (const zone of world.zones) {
      const raidId = this.#islandRaid.get(zone.island);
      if (raidId === undefined) continue;
      const recap = this.#raids.get(raidId);
      if (recap === undefined || recap.entities.has(zone.id)) continue;
      const label = zoneLabelOf(zone.ability, data);
      recap.entities.set(zone.id, { side: sideOfOwner(zone.owner, recap, world), ...label });
    }
  }

  /** Records one simulation event against the raid on its island. */
  record(event: SimEvent, world: WorldView, data: DataIndex): void {
    if (event.type === 'raidStarted') {
      const recap = createRaidRecap(event.raid, event.island, event.attackers, event.defender);
      this.#raids.set(event.raid, recap);
      this.#islandRaid.set(event.island, event.raid);
      this.#seedIsland(recap, world, data);
      return;
    }

    if (event.type === 'raidEnded') {
      if (this.#islandRaid.get(event.island) === event.raid) {
        this.#islandRaid.delete(event.island);
      }
      return;
    }

    if (event.type === 'raidJoined') {
      const recap = this.#raids.get(event.raid);
      if (recap !== undefined) {
        for (const seat of event.attackers) recap.attackers.add(seat);
      }
      return;
    }

    if (!('island' in event)) return;
    const recap = this.#recapForIsland(event.island, world, data);
    if (recap === undefined) return;

    switch (event.type) {
      case 'squadLanded':
      case 'squadReleased': {
        const label = unitLabelOf(event.unitType, data);
        const side = sideOfOwner(event.owner, recap, world);
        for (const unitId of event.units) {
          recap.entities.set(unitId, { side, ...label });
        }
        break;
      }
      case 'paragonRevived': {
        const label = unitLabelOf(event.paragon, data);
        recap.entities.set(event.unit, {
          side: sideOfOwner(event.player, recap, world),
          ...label,
        });
        break;
      }
      case 'garrisonSallied': {
        for (const unitId of event.units) {
          if (recap.entities.has(unitId)) continue;
          const unit = world.units.find((entry) => entry.id === unitId);
          if (unit !== undefined) {
            recap.entities.set(unitId, {
              side: 'defender',
              ...unitLabelOf(unit.type, data),
            });
          }
        }
        break;
      }
      case 'structurePlaced':
      case 'structureWoke': {
        const label = structureLabelOf(event.structureType, data);
        recap.entities.set(event.structure, { side: 'defender', ...label });
        break;
      }
      case 'trapSprung': {
        const label: EntityLabel = {
          side: 'defender',
          ...structureLabelOf(event.structureType, data),
        };
        recap.entities.set(event.structure, label);
        recap.lastPush = { tick: event.tick, label };
        break;
      }
      case 'coneStruck':
      case 'pulseStruck': {
        const source = recap.entities.get(event.source);
        if (source !== undefined) {
          recap.lastPush = { tick: event.tick, label: source };
        }
        break;
      }
      case 'unitAttacked': {
        if (!recap.entities.has(event.unit)) {
          const unit = world.units.find((entry) => entry.id === event.unit);
          const side = unit === undefined ? 'attacker' : sideOfOwner(unit.owner, recap, world);
          recap.entities.set(event.unit, { side, ...unitLabelOf(event.unitType, data) });
        }
        break;
      }
      case 'invocationCast': {
        const def = data.invocation(event.invocation);
        recap.lastCastInvocation = {
          tick: event.tick,
          label: {
            id: event.invocation,
            name: def?.name ?? event.invocation,
          },
        };
        break;
      }
      case 'wardenPowerUsed': {
        const def = data.data.wardenPowers.find((entry) => entry.id === event.power);
        recap.lastCastWardenPower = {
          tick: event.tick,
          label: {
            id: event.power,
            name: def?.name ?? event.power,
          },
        };
        break;
      }
      case 'structureDamaged': {
        if (event.amount <= 0) break;
        const fromEntity = event.source === null ? undefined : recap.entities.get(event.source);
        const attackerSource: SourceLabel | null =
          fromEntity !== undefined
            ? fromEntity.side === 'attacker'
              ? fromEntity
              : null
            : event.source === null
              ? recentCast(recap.lastCastInvocation, event.tick)
              : null;
        if (attackerSource !== null) {
          entryIn(recap.attackerStats, attackerSource).damage += event.amount;
          recap.lastHitStructure.set(event.structure, attackerSource);
        }
        break;
      }
      case 'structureDestroyed': {
        const hitter = recap.lastHitStructure.get(event.structure);
        if (hitter !== undefined) {
          entryIn(recap.attackerStats, hitter).destroyed += 1;
        }
        break;
      }
      case 'unitDamaged': {
        if (event.amount <= 0) break;
        const target = this.#unitEntity(recap, event.unit, world, data);
        if (target === undefined) break;
        const fromEntity = event.source === null ? undefined : recap.entities.get(event.source);
        if (target.side === 'attacker') {
          const defenderSource: SourceLabel | null =
            fromEntity !== undefined
              ? fromEntity.side === 'defender'
                ? fromEntity
                : null
              : event.source === null
                ? recentCast(recap.lastCastWardenPower, event.tick)
                : null;
          if (defenderSource !== null) {
            entryIn(recap.defenderStats, defenderSource).damage += event.amount;
            recap.lastHitUnit.set(event.unit, { side: 'defender', ...defenderSource });
          }
        } else {
          const attackerSource: SourceLabel | null =
            fromEntity !== undefined
              ? fromEntity.side === 'attacker'
                ? fromEntity
                : null
              : event.source === null
                ? recentCast(recap.lastCastInvocation, event.tick)
                : null;
          if (attackerSource !== null) {
            entryIn(recap.attackerStats, attackerSource).damage += event.amount;
            recap.lastHitUnit.set(event.unit, { side: 'attacker', ...attackerSource });
          }
        }
        break;
      }
      case 'unitKnockedBack': {
        if (recap.lastPush?.tick === event.tick) {
          const target = this.#unitEntity(recap, event.unit, world, data);
          if (target !== undefined && target.side !== recap.lastPush.label.side) {
            recap.lastHitUnit.set(event.unit, recap.lastPush.label);
          }
        }
        break;
      }
      case 'unitDied': {
        if (event.cause !== 'slain' && event.cause !== 'fell' && event.cause !== 'crushed') {
          break;
        }
        const killer = recap.lastHitUnit.get(event.unit);
        if (killer === undefined) break;
        const table = killer.side === 'attacker' ? recap.attackerStats : recap.defenderStats;
        entryIn(table, killer).slain += 1;
        break;
      }
      default:
        break;
    }
  }

  /** Top attacker and defender standouts for `raidId`, or null when neither dealt a blow. */
  breakdownFor(raidId: number): RaidBreakdownModel | null {
    const recap = this.#raids.get(raidId);
    if (recap === undefined) return null;
    const attackers = topContributions(recap.attackerStats);
    const defenders = topContributions(recap.defenderStats);
    if (attackers.length === 0 && defenders.length === 0) return null;
    return { attackers, defenders };
  }

  #ensureRaid(raid: RaidView): RaidRecap {
    let recap = this.#raids.get(raid.id);
    if (recap === undefined) {
      recap = createRaidRecap(raid.id, raid.island, raid.attackers, raid.defender);
      this.#raids.set(raid.id, recap);
    } else {
      for (const seat of raid.attackers) recap.attackers.add(seat);
    }
    this.#islandRaid.set(raid.island, raid.id);
    return recap;
  }

  #recapForIsland(islandId: number, world: WorldView, data: DataIndex): RaidRecap | undefined {
    const knownId = this.#islandRaid.get(islandId);
    if (knownId !== undefined) {
      const known = this.#raids.get(knownId);
      if (known !== undefined) return known;
    }
    const raid = latestRaidOn(world, islandId);
    if (raid === undefined) return undefined;
    const recap = this.#ensureRaid(raid);
    this.#seedIsland(recap, world, data);
    return recap;
  }

  #seedIsland(recap: RaidRecap, world: WorldView, data: DataIndex): void {
    for (const structure of world.structures) {
      if (structure.island !== recap.islandId || recap.entities.has(structure.id)) continue;
      recap.entities.set(structure.id, {
        side: 'defender',
        ...structureLabelOf(structure.type, data),
      });
    }
    for (const unit of world.units) {
      if (unit.island !== recap.islandId || recap.entities.has(unit.id)) continue;
      recap.entities.set(unit.id, {
        side: sideOfOwner(unit.owner, recap, world),
        ...unitLabelOf(unit.type, data),
      });
    }
  }

  #unitEntity(
    recap: RaidRecap,
    unitId: number,
    world: WorldView,
    data: DataIndex,
  ): EntityLabel | undefined {
    const known = recap.entities.get(unitId);
    if (known !== undefined) return known;
    const unit = world.units.find((entry) => entry.id === unitId);
    if (unit === undefined) return undefined;
    const created: EntityLabel = {
      side: sideOfOwner(unit.owner, recap, world),
      ...unitLabelOf(unit.type, data),
    };
    recap.entities.set(unitId, created);
    return created;
  }
}
