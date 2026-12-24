/**
 * Building the state a match starts from.
 */
import { RESOURCES, type DataIndex, type MatchRules, type StructureDef } from '@shattersky/data';
import {
  CAMPAIGN_MUTATORS,
  MAX_MATCH_MINUTES,
  MAX_PLAYERS,
  MIN_MATCH_MINUTES,
  MS_PER_MINUTE,
  TARGET_PRIORITIES,
  fixedFromMilli,
  matchTimingsFor,
  renownTargetFor,
  ticksFromMs,
  type CampaignMutatorId,
  type Facing,
  type IslandTopologyId,
  type MatchSetup,
  type PlayerId,
  type RaidPhase,
  type TilePos,
} from '@shattersky/protocol';
import { spawnBossTitan } from './bosses.ts';
import {
  carryRoomOf,
  findById,
  fullAmounts,
  hasEconomy,
  holds,
  levelOf,
  newEntityId,
  structureMaxHp,
} from './context.ts';
import { FIRST_SKY_DROP_TICK, initialWarOrder } from './engagement.ts';
import { footprintOf, inBuildArea, tilesOverlap } from './geometry.ts';
import { firstMode } from './modes.ts';
import { placeParagons } from './paragons.ts';
import { seedRng } from './rng.ts';
import { renownSigilsAgainst } from './standings.ts';
import type {
  SimCarriedStock,
  SimGarrisonStock,
  SimIsland,
  SimPlayer,
  SimRaid,
  SimState,
  SimStructure,
} from './state.ts';

function fail(message: string): never {
  throw new Error(`Bad match setup: ${message}`);
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * How much a player's structures can hold. One that lies in ruins or is still
 * being built holds nothing.
 */
export function storageOf(state: SimState, index: DataIndex, player: PlayerId) {
  const total = { skystone: 0, aether: 0, starshards: 0 };
  for (const structure of state.structures) {
    if (structure.owner !== player || !holds(structure)) continue;
    const def = index.structure(structure.type);
    const level = def === undefined ? undefined : levelOf(def, structure.level);
    if (level?.storage === undefined) continue;
    const storage = fullAmounts(level.storage);
    total.skystone += storage.skystone;
    total.aether += storage.aether;
    total.starshards += storage.starshards;
  }
  return total;
}

/**
 * How much army a Warden has room for: what their tier gives. In a match that
 * is played for Renown they have it only while a Muster Field of theirs
 * stands, and none without one. Like a store, a field counts once it has been
 * built, and still counts while it is upgraded.
 */
export function armyCapacityOf(
  state: SimState,
  index: DataIndex,
  player: PlayerId,
  tier: number,
): number {
  const capacity = index.tier(tier)?.armyCapacity ?? 0;
  if (!hasEconomy(state)) return capacity;
  for (const structure of state.structures) {
    if (structure.owner !== player || !holds(structure)) continue;
    if (index.structure(structure.type)?.role === 'mustersArmy') return capacity;
  }
  return 0;
}

/**
 * Counts again what a Warden's structures give them: room in the stores and
 * room for an army. Call it whenever one of their structures is placed,
 * finished, removed, destroyed or rebuilt, and when they ascend.
 */
export function countHoldings(state: SimState, index: DataIndex, player: SimPlayer): void {
  player.storage = storageOf(state, index, player.id);
  player.armyCapacity = armyCapacityOf(state, index, player.id, player.tier);
}

/** True when a footprint is free of every other structure on the island. */
export function tilesFree(
  state: SimState,
  index: DataIndex,
  island: number,
  tile: { tx: number; ty: number },
  size: { w: number; h: number },
  ignore: number | null,
): boolean {
  for (const other of state.structures) {
    if (other.island !== island || other.id === ignore) continue;
    const def = index.structure(other.type);
    if (def === undefined) continue;
    if (tilesOverlap(tile, size, other.tile, footprintOf(def, other.facing))) return false;
  }
  return true;
}

/** The Renown of a team: partners share theirs. */
export function teamRenown(state: SimState, team: number): number {
  let renown = 0;
  for (const player of state.players) {
    if (player.team === team) renown += player.renown;
  }
  return renown;
}

/**
 * True when no team has more Renown than a seat's team, and the team of the
 * seat that asks has less. Two teams level at the top both lead.
 */
function leads(state: SimState, seat: PlayerId, asking: PlayerId): boolean {
  const team = state.players[seat]?.team;
  const askingTeam = state.players[asking]?.team;
  if (team === undefined || askingTeam === undefined) return false;
  const renown = teamRenown(state, team);
  if (renown <= teamRenown(state, askingTeam)) return false;
  return state.players.every((player) => teamRenown(state, player.team) <= renown);
}

/**
 * Starts a raid and links it to its players. The caller has already checked
 * that the raid is allowed.
 */
export function openRaid(
  state: SimState,
  index: DataIndex,
  attacker: PlayerId,
  defender: PlayerId,
  phase: Exclude<RaidPhase, 'ended'>,
): SimRaid {
  const rules = index.data.rules.raid;
  const loot = index.data.rules.loot;
  let destructible = 0;
  const storeCapacity = { skystone: 0, aether: 0, starshards: 0 };
  for (const structure of state.structures) {
    if (structure.island !== defender || structure.state === 'destroyed') continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    if (def.countsForDestruction) destructible += 1;
    // A store that is still being built holds nothing to take.
    const storage = holds(structure) ? levelOf(def, structure.level)?.storage : undefined;
    if (storage === undefined) continue;
    for (const resource of RESOURCES) storeCapacity[resource] += storage[resource] ?? 0;
  }
  // The loot on offer is a share of what the target holds as the raid begins.
  const held = state.players[defender]?.resources ?? { skystone: 0, aether: 0, starshards: 0 };
  const raid: SimRaid = {
    id: state.nextRaidId,
    attackers: [attacker],
    defender,
    island: defender,
    phase,
    phaseEndsTick: state.tick + ticksFromMs(phase === 'scout' ? rules.scoutMs : rules.assaultMs),
    sigils: [],
    renownSigils: renownSigilsAgainst(state, index, defender),
    destroyed: 0,
    destructible,
    loot: { skystone: 0, aether: 0, starshards: 0 },
    endReason: null,
    teamBondCharge: 0,
    teamBondActive: false,
    teamComboCount: 0,
    lastInvocationBy: null,
    lastInvocationTick: -1000,
    rallyFlareUsed: false,
    rallyTarget: null,
    rallyExpiresTick: null,
    lootOnOffer: {
      skystone: Math.trunc((held.skystone * loot.skystonePermille) / 1000),
      aether: Math.trunc((held.aether * loot.aetherPermille) / 1000),
      starshards: Math.trunc((held.starshards * loot.starshardsPermille) / 1000),
    },
    storeCapacity,
    storeFallen: { skystone: 0, aether: 0, starshards: 0 },
    againstLeader: leads(state, defender, attacker),
    holds: [],
  };
  state.nextRaidId += 1;
  state.raids.push(raid);
  const attackingPlayer = state.players[attacker];
  const defendingPlayer = state.players[defender];
  if (attackingPlayer !== undefined) attackingPlayer.raid = raid.id;
  if (defendingPlayer !== undefined) defendingPlayer.raidedBy = raid.id;
  return raid;
}

/** A new structure, standing and at full strength. */
export function newStructure(
  state: SimState,
  def: StructureDef,
  owner: PlayerId,
  tile: TilePos,
  facing: Facing,
  level: number,
): SimStructure {
  const hp = structureMaxHp(state, def, level);
  return {
    id: newEntityId(state),
    type: def.id,
    owner,
    island: owner,
    tile: { tx: tile.tx, ty: tile.ty },
    facing,
    level,
    hp,
    maxHp: hp,
    state: 'active',
    stateEndsTick: null,
    hidden: def.hiddenFromRaiders,
    target: null,
    mode: firstMode(def),
    focus: 0,
    targetPriority: 'nearest',
    attackReadyTick: 0,
    strikeTick: null,
    wardedUntilTick: 0,
    wardStartTick: 0,
    wardParried: false,
    work: null,
    workEndsTick: null,
    fuseTick: null,
  };
}

/** Builds the state of a match at tick 0. Throws when the setup makes no sense. */
/** A Warden's island, as every match starts it: the same size and shape for every seat. */
export function islandOf(
  rules: MatchRules,
  seat: PlayerId,
  topology: IslandTopologyId = 'plateau',
): SimIsland {
  return {
    id: seat,
    owner: seat,
    sizeTiles: rules.island.sizeTiles,
    centre: {
      x: fixedFromMilli(rules.island.sizeTiles * 500),
      y: fixedFromMilli(rules.island.sizeTiles * 500),
    },
    buildRadius: fixedFromMilli(rules.island.buildRadiusMilli),
    rimRadius: fixedFromMilli(rules.island.rimRadiusMilli),
    topology,
    rimCrumbles: [],
    navRevision: 0,
  };
}

export function createState(setup: MatchSetup, index: DataIndex): SimState {
  const rules = index.data.rules;
  if (!Number.isSafeInteger(setup.seed) || setup.seed < 0 || setup.seed > 4294967295) {
    fail(`the seed must be a whole number from 0 to 4294967295, got ${setup.seed}`);
  }
  if (setup.players.length < 1 || setup.players.length > MAX_PLAYERS) {
    fail(`a match has 1 to ${MAX_PLAYERS} players, got ${setup.players.length}`);
  }

  if (setup.durationMs !== undefined) {
    const minMs = MIN_MATCH_MINUTES * MS_PER_MINUTE;
    const maxMs = MAX_MATCH_MINUTES * MS_PER_MINUTE;
    if (
      !Number.isSafeInteger(setup.durationMs) ||
      setup.durationMs < minMs ||
      setup.durationMs > maxMs ||
      setup.durationMs % 50 !== 0
    ) {
      fail(
        `durationMs must be a multiple of 50 between ${minMs} and ${maxMs}, got ${setup.durationMs}`,
      );
    }
  }
  if (
    setup.renownTarget !== undefined &&
    setup.renownTarget !== null &&
    (!Number.isSafeInteger(setup.renownTarget) || setup.renownTarget < 1)
  ) {
    fail(`renownTarget must be a positive whole number or null, got ${setup.renownTarget}`);
  }

  const mutators: CampaignMutatorId[] = [];
  if (setup.mutators !== undefined) {
    if (!Array.isArray(setup.mutators)) fail('mutators must be a list');
    for (const entry of setup.mutators as readonly unknown[]) {
      if (typeof entry !== 'string' || !(CAMPAIGN_MUTATORS as readonly string[]).includes(entry)) {
        fail(`unknown mutator "${String(entry)}"`);
      }
    }
    for (const known of CAMPAIGN_MUTATORS) {
      if (setup.mutators.includes(known)) mutators.push(known);
    }
  }

  const timed =
    setup.mode !== 'provingGround' && setup.mode !== 'campaign' && setup.mode !== 'expedition';
  const timings = timed
    ? setup.durationMs !== undefined
      ? matchTimingsFor(setup.length, setup.durationMs)
      : rules.match[setup.length]
    : null;
  const totalMs =
    timings === null ? 0 : timings.foundingMs + timings.openWarMs + timings.starfallMs;
  const matchEndsTick =
    timings === null
      ? null
      : ticksFromMs(timings.foundingMs) +
        ticksFromMs(timings.openWarMs) +
        ticksFromMs(timings.starfallMs);
  const renownTarget = timed
    ? setup.renownTarget !== undefined
      ? setup.renownTarget
      : renownTargetFor(setup.mode, totalMs)
    : null;
  const biomeId = setup.biomeId ?? 'highmeadow';
  const topology: IslandTopologyId = setup.islandTopology ?? 'plateau';
  const state: SimState = {
    tick: 0,
    match: {
      mode: setup.mode,
      length: setup.length,
      // The Proving ground, campaign, and expedition have no match clock: raids are always open.
      phase: timed ? 'founding' : 'openWar',
      phaseEndsTick: timings === null ? null : ticksFromMs(timings.foundingMs),
      durationMs: timed ? (setup.durationMs ?? null) : null,
      matchEndsTick,
      renownTarget,
      endReason: null,
    },
    mutators,
    players: [],
    islands: [],
    structures: [],
    units: [],
    landings: [],
    projectiles: [],
    zones: [],
    skyDrops: [],
    raids: [],
    bosses: [],
    hazards: [],
    worldEvents: [],
    expedition:
      setup.mode === 'expedition' ||
      (setup.mode === 'campaign' && (setup.relicIds?.length ?? 0) > 0)
        ? {
            stage: setup.expeditionStage ?? 1,
            maxStages: 5,
            activeRelics: [...(setup.relicIds ?? [])],
            pendingChoices: [],
            stageCleared: false,
          }
        : null,
    biomeId,
    enableWorldEvents: setup.enableWorldEvents ?? false,
    enableBiomeHazards: setup.enableBiomeHazards ?? false,
    nextHazardTick: 400,
    nextWorldEventTick: 1600,
    topples: [],
    nextSkyDropTick: FIRST_SKY_DROP_TICK,
    rng: seedRng(setup.seed),
    nextEntityId: 1,
    nextRaidId: 1,
  };

  setup.players.forEach((player, seat) => {
    const tier = index.tier(player.tier);
    if (tier === undefined) fail(`seat ${seat} has tier ${player.tier}`);
    if (!Number.isSafeInteger(player.team) || player.team < 0) fail(`seat ${seat} has a bad team`);
    const resources = player.resources;
    if (![resources.skystone, resources.aether, resources.starshards].every(isCount)) {
      fail(`seat ${seat} has resources that are not whole numbers`);
    }

    const island = islandOf(rules, seat, topology);
    state.islands.push(island);

    for (const entry of player.layout) {
      const def = index.structure(entry.type);
      if (def === undefined) fail(`seat ${seat} has an unknown structure "${entry.type}"`);
      // A Starheart's level is its Warden's tier, whatever the layout says.
      const level = def.category === 'core' ? player.tier : entry.level;
      if (def.levels[entry.level - 1] === undefined) {
        fail(`seat ${seat} has ${def.id} at level ${entry.level}`);
      }
      if (level > player.tier) {
        fail(`seat ${seat} has ${def.id} at level ${level}, above its tier ${player.tier}`);
      }
      if (![0, 1, 2, 3].includes(entry.facing)) fail(`seat ${seat} has ${def.id} facing nowhere`);
      if (!Number.isSafeInteger(entry.tile.tx) || !Number.isSafeInteger(entry.tile.ty)) {
        fail(`seat ${seat} has ${def.id} on a tile that is not a whole number`);
      }
      const size = footprintOf(def, entry.facing);
      const where = `${def.id} at (${entry.tile.tx}, ${entry.tile.ty})`;
      if (!inBuildArea(island, entry.tile, size)) {
        fail(`seat ${seat} has ${where}, outside the build area`);
      }
      if (!tilesFree(state, index, seat, entry.tile, size, null)) {
        fail(`seat ${seat} has ${where}, on top of another structure`);
      }
      const structure = newStructure(state, def, seat, entry.tile, entry.facing, level);
      if (entry.mode !== undefined) {
        const mode = def.modes?.find((each) => each.id === entry.mode);
        if (mode === undefined) fail(`seat ${seat} has ${where} in a mode it does not have`);
        structure.mode = mode.id;
      }
      if (entry.targetPriority !== undefined) {
        if (!(TARGET_PRIORITIES as readonly string[]).includes(entry.targetPriority)) {
          fail(
            `seat ${seat} has ${where} with unknown target priority "${String(entry.targetPriority)}"`,
          );
        }
        structure.targetPriority = entry.targetPriority;
      }
      state.structures.push(structure);
    }

    let armyUsed = 0;
    let siegeUnits = 0;
    // The siege units that carry a squad, and the largest squad one of them takes.
    let carriers = 0;
    let largest = 0;
    const seen = new Set<string>();
    const squads = player.squads.map((stock) => {
      const def = index.unit(stock.unitType);
      if (def === undefined) fail(`seat ${seat} has squads of an unknown unit "${stock.unitType}"`);
      if (!isCount(stock.count)) fail(`seat ${seat} has a bad number of ${def.id} squads`);
      if (seen.has(def.id)) fail(`seat ${seat} lists ${def.id} squads twice`);
      seen.add(def.id);
      armyUsed += stock.count * def.capacity;
      if (def.slot === 'siege') siegeUnits += stock.count;
      if (stock.count > 0 && carryRoomOf(def) > 0) {
        carriers += stock.count;
        largest = Math.max(largest, carryRoomOf(def));
      }
      return { unitType: def.id, count: stock.count, away: 0, allyAway: 0, spare: 0 };
    });
    if (armyUsed > tier.armyCapacity) {
      fail(`seat ${seat} has an army of ${armyUsed}, over its capacity of ${tier.armyCapacity}`);
    }
    const siegeSlots = index.data.rules.raid.siegeSlots;
    if (siegeUnits > siegeSlots) {
      fail(`seat ${seat} has ${siegeUnits} siege units, and ${siegeSlots} siege slots`);
    }

    // The Warden's own squads aboard their siege units: one to a siege unit.
    let aboard = 0;
    const riding = new Set<string>();
    const carried: SimCarriedStock[] = (player.carried ?? []).map((stock) => {
      const def = index.unit(stock.unitType);
      if (def === undefined) {
        fail(`seat ${seat} has an unknown unit "${stock.unitType}" aboard its siege units`);
      }
      if (!isCount(stock.count)) {
        fail(`seat ${seat} has a bad number of ${def.id} squads aboard its siege units`);
      }
      if (riding.has(def.id)) fail(`seat ${seat} lists ${def.id} twice aboard its siege units`);
      riding.add(def.id);
      if (stock.count > 0 && (def.slot === 'siege' || def.capacity > largest)) {
        fail(`seat ${seat} has ${def.id} aboard, and no siege unit that has room for it`);
      }
      aboard += stock.count;
      return { owner: seat, unitType: def.id, count: stock.count, spare: 0 };
    });
    if (aboard > carriers) {
      fail(`seat ${seat} has ${aboard} squads aboard, and ${carriers} siege units to carry them`);
    }

    if (player.paragon !== null && index.paragon(player.paragon) === undefined) {
      fail(`seat ${seat} has an unknown Paragon "${player.paragon}"`);
    }

    const prepared = new Set<string>();
    const invocations = (player.invocations ?? []).map((stock) => {
      const def = index.invocation(stock.invocation);
      if (def === undefined) {
        fail(`seat ${seat} has an unknown Invocation "${stock.invocation}"`);
      }
      if (!isCount(stock.count)) fail(`seat ${seat} has a bad number of ${def.id} Invocations`);
      if (prepared.has(def.id)) fail(`seat ${seat} lists the Invocation ${def.id} twice`);
      prepared.add(def.id);
      return { invocation: def.id, count: stock.count };
    });

    // The Warden's own squads in their Garrison Hall, which must have room for them.
    let garrisonUsed = 0;
    let garrisonRoom = 0;
    for (const structure of state.structures) {
      if (structure.owner !== seat) continue;
      const def = index.structure(structure.type);
      if (def?.role === 'holdsGarrison') {
        garrisonRoom += levelOf(def, structure.level)?.garrisonCapacity ?? 0;
      }
    }
    const inHall = new Set<string>();
    const garrison: SimGarrisonStock[] = (player.garrison ?? []).map((stock) => {
      const def = index.unit(stock.unitType);
      if (def === undefined) {
        fail(`seat ${seat} has a garrison of an unknown unit "${stock.unitType}"`);
      }
      if (def.slot === 'siege') {
        fail(`seat ${seat} cannot garrison siege unit "${def.id}"`);
      }
      if (!isCount(stock.count))
        fail(`seat ${seat} has a bad number of ${def.id} squads in its garrison`);
      if (inHall.has(def.id)) fail(`seat ${seat} lists ${def.id} twice in its garrison`);
      inHall.add(def.id);
      garrisonUsed += stock.count * def.capacity;
      return { owner: seat, unitType: def.id, count: stock.count, out: 0, spare: 0 };
    });
    if (garrisonUsed > garrisonRoom) {
      fail(`seat ${seat} has a garrison of ${garrisonUsed}, and room for ${garrisonRoom}`);
    }

    const researched = new Set<string>();
    const research = (player.research ?? []).map((entry) => {
      const unit = index.unit(entry.subject);
      const invocation = index.invocation(entry.subject);
      if (unit === undefined && invocation === undefined) {
        fail(`seat ${seat} has researched "${entry.subject}", which is no unit or Invocation`);
      }
      const highest = unit?.levels.length ?? 1 + (invocation?.upgrades?.length ?? 0);
      if (!Number.isSafeInteger(entry.level) || entry.level < 2 || entry.level > highest) {
        fail(`seat ${seat} has ${entry.subject} researched to level ${entry.level}`);
      }
      if (entry.level > player.tier) {
        fail(
          `seat ${seat} has ${entry.subject} at level ${entry.level}, above its tier ${player.tier}`,
        );
      }
      if (researched.has(entry.subject)) fail(`seat ${seat} lists ${entry.subject} research twice`);
      researched.add(entry.subject);
      return { subject: entry.subject, level: entry.level };
    });

    const simPlayer: SimPlayer = {
      id: seat,
      team: player.team,
      renown: 0,
      tier: player.tier,
      resources: {
        skystone: resources.skystone,
        aether: resources.aether,
        starshards: resources.starshards,
      },
      storage: storageOf(state, index, seat),
      armyCapacity: armyCapacityOf(state, index, seat, tier.tier),
      armyUsed,
      squads,
      training: [],
      healing: [],
      invocations,
      preparing: [],
      research,
      researching: null,
      garrison,
      carried,
      paragon:
        player.paragon === null
          ? null
          : { type: player.paragon, unit: null, revivesTick: null, powerReadyTicks: [0, 0, 0] },
      wardenPowerReadyTicks: index.data.wardenPowers.map(() => 0),
      wisps: tier.wisps,
      wispsBusy: 0,
      shieldEndsTick: null,
      skyshipReadyTick: 0,
      raid: null,
      raidedBy: null,
      warOrder: initialWarOrder(state),
      resourceAidReadyTick: 0,
      lentWispTo: null,
      produced: { skystone: 0, aether: 0, starshards: 0 },
      wispBonus: 0,
      bountyStreak: 0,
      blueprintQuickDeployed: false,
    };
    state.players.push(simPlayer);
  });

  // Every Paragon starts at home, beside its Starheart.
  placeParagons(state, index);

  if (setup.bossId !== undefined && setup.bossId !== null && state.islands.length > 0) {
    const bossIsland = state.islands.length - 1;
    spawnBossTitan(state, setup.bossId, bossIsland);
  }

  for (const opening of setup.openingRaids) {
    const attacker = state.players[opening.attacker];
    const defender = state.players[opening.defender];
    if (attacker === undefined || defender === undefined || attacker === defender) {
      fail(`an opening raid names seats ${opening.attacker} and ${opening.defender}`);
    }
    if (attacker.raid !== null) fail(`seat ${attacker.id} starts in two raids`);
    if (defender.raidedBy !== null) {
      // A second raider on the same stronghold is on that raid with a partner.
      const raid = state.raids.find((entry) => entry.id === defender.raidedBy);
      const partners = raid?.attackers.every((seat) => state.players[seat]?.team === attacker.team);
      if (raid === undefined || partners !== true || attacker.team === defender.team) {
        fail(`seat ${defender.id} starts under two raids`);
      }
      raid.attackers.push(attacker.id);
      raid.attackers.sort((a, b) => a - b);
      attacker.raid = raid.id;
      continue;
    }
    if (attacker.team === defender.team) {
      fail(`seat ${attacker.id} cannot open a raid on teammate seat ${defender.id}`);
    }
    openRaid(state, index, attacker.id, defender.id, 'assault');
  }

  // Looked up once more so a broken list order is caught at the start, not mid-match.
  for (const structure of state.structures) {
    if (findById(state.structures, structure.id) !== structure)
      fail('structure ids are out of order');
  }
  return state;
}
