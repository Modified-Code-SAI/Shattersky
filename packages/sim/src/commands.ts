/**
 * Commands: checking each one, then carrying it out.
 *
 * Building (`placeStructure`, `moveStructure`, `removeStructure`,
 * `upgradeStructure`, `rearmTraps`, `setStructureMode`), the army (`trainSquad`,
 * `prepareInvocation`, `startResearch`, `garrisonSquad`, `loadSquad`), raiding
 * (`startRaid`, `landSquad`, `landParagon`, `castInvocation`, `retreat`), the
 * Paragon (`orderParagon`, `useParagonPower`) and defending
 * (`useWardenPower`) are carried out. Every other command is refused with
 * `notImplemented` until its rules are built.
 *
 * A command's contents come from a player, so nothing in them is trusted.
 * Every value is checked before it is used, and only whole numbers ever reach
 * the state.
 */
import type { DataIndex, StructureDef, UnitDef } from '@shattersky/data';
import {
  MAX_BULK_STRUCTURES,
  ticksFromMs,
  type Command,
  type Facing,
  type LandSquadCommand,
  type MoveStructureCommand,
  type PlaceStructureCommand,
  type PlayerCommand,
  type RejectReason,
  type RemoveStructureCommand,
  type RemoveStructuresCommand,
  type StartRaidCommand,
  type TilePos,
} from '@shattersky/protocol';
import {
  applyCancelTraining,
  applyDismissSquad,
  applyTrain,
  checkCancelTraining,
  checkDismissSquad,
  checkTrain,
} from './army.ts';
import { isFacing, isPoint, isSquadTarget, isTile, isWhole } from './checks.ts';
import {
  activeRaidOn,
  findById,
  hasEconomy,
  hasWorking,
  invalidateSynergies,
  isTrap,
  newEntityId,
  raidOf,
  touchRoutes,
  type Ctx,
} from './context.ts';
import { countHoldings, newStructure, openRaid, tilesFree } from './create.ts';
import { applySetTargetPriority, checkSetTargetPriority } from './defenses.ts';
import { applyClaimSkyDrop, checkClaimSkyDrop } from './engagement.ts';
import {
  applyCancelWork,
  applyUpgrade,
  applyUpgradeMany,
  checkBuildCost,
  checkCancelWork,
  checkUpgrade,
  checkUpgradeMany,
  countWisps,
  startBuilding,
} from './economy.ts';
import {
  applyCancelInvocation,
  applyPrepare,
  checkCancelInvocation,
  checkPrepare,
} from './forge.ts';
import {
  applyGarrison,
  applyUnloadGarrison,
  checkGarrison,
  checkUnloadGarrison,
} from './garrison.ts';
import { distanceSqToCentre, footprintOf, inBuildArea, inLandingRing } from './geometry.ts';
import { applySetMode, checkSetMode } from './modes.ts';
import {
  applyLandParagon,
  applyOrderParagon,
  checkLandParagon,
  checkOrderParagon,
  evictOverlappedDefenders,
} from './paragons.ts';
import {
  applyInvocation,
  applyParagonPower,
  applyWardenPower,
  checkInvocation,
  checkParagonPower,
  checkWardenPower,
} from './powers.ts';
import { endRaid, leaveRaid } from './raids.ts';
import {
  applyCancelResearch,
  applyResearch,
  checkCancelResearch,
  checkResearch,
} from './research.ts';
import { applyLoad, applyUnloadSiege, checkLoad, checkUnloadSiege, takeAlong } from './siege.ts';
import type { SimIsland, SimPlayer } from './state.ts';
import {
  JOINT_RAID_CAP_PERMILLE,
  applyAidParagon,
  applyLendWisp,
  applyRecallAid,
  applyReinforceAlly,
  applySendResources,
  checkAidParagon,
  checkLendWisp,
  checkRecallAid,
  checkReinforceAlly,
  checkSendResources,
} from './team.ts';
import { applyDraftRelic, checkDraftRelic } from './expedition.ts';
import {
  applyQuickBlueprint,
  applyRallyFlare,
  checkQuickBlueprint,
  checkRallyFlare,
} from './parry-rally.ts';
import { applyRearm, checkRearm } from './traps.ts';
import { applyClaimWorldEvent, checkClaimWorldEvent } from './world-events.ts';

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

function checkFootprint(
  ctx: Ctx,
  island: SimIsland,
  def: StructureDef,
  tile: TilePos,
  facing: Facing,
  ignore: number | null,
): RejectReason | null {
  const size = footprintOf(def, facing);
  if (!inBuildArea(island, tile, size)) return 'outsideBuildArea';
  if (!tilesFree(ctx.state, ctx.index, island.id, tile, size, ignore)) return 'tileOccupied';
  return null;
}

function checkPlace(ctx: Ctx, player: SimPlayer, command: PlaceStructureCommand) {
  const { state, index } = ctx;
  if (typeof command.structureType !== 'string') return 'malformed';
  if (!isTile(command.tile) || !isFacing(command.facing)) return 'malformed';
  const def = index.structure(command.structureType);
  const island = state.islands[player.id];
  const tier = index.tier(player.tier);
  if (def === undefined || island === undefined || tier === undefined) return 'unknownType';
  if (player.raidedBy !== null) return 'underRaid';
  if (def.unlockTier > player.tier) return 'locked';

  // Walls and traps have only their own limit. Everything else also counts
  // toward the tier's structure limit.
  let sameType = 0;
  let counted = 0;
  for (const structure of state.structures) {
    if (structure.owner !== player.id) continue;
    if (structure.type === def.id) sameType += 1;
    const category = index.structure(structure.type)?.category;
    if (category !== 'wall' && category !== 'trap') counted += 1;
  }
  if (sameType >= (def.maxCount[player.tier - 1] ?? 0)) return 'limitReached';
  const limited = def.category !== 'wall' && def.category !== 'trap';
  if (limited && counted >= tier.structureLimit) return 'limitReached';

  const cost = checkBuildCost(ctx, player, def);
  if (cost !== null) return cost;
  return checkFootprint(ctx, island, def, command.tile, command.facing, null);
}

function applyPlace(ctx: Ctx, player: SimPlayer, command: PlaceStructureCommand): void {
  const { state, index, events } = ctx;
  const def = index.structure(command.structureType);
  if (def === undefined) return;
  const structure = newStructure(state, def, player.id, command.tile, command.facing, 1);
  state.structures.push(structure);
  // It is in the way from the moment it is placed, built or not.
  touchRoutes(state.islands[player.id]);
  evictOverlappedDefenders(ctx, player.id);
  // In a match it is paid for here, and a Wisp starts on it.
  startBuilding(ctx, player, structure, def);
  countHoldings(state, index, player);
  events.push({
    tick: state.tick,
    type: 'structurePlaced',
    structure: structure.id,
    structureType: def.id,
    owner: player.id,
    island: player.id,
    tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    facing: structure.facing,
  });
}

function checkMove(ctx: Ctx, player: SimPlayer, command: MoveStructureCommand) {
  const { state, index } = ctx;
  if (!isWhole(command.structure)) return 'malformed';
  if (!isTile(command.tile) || !isFacing(command.facing)) return 'malformed';
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  const def = index.structure(structure.type);
  const island = state.islands[structure.island];
  if (def === undefined || island === undefined) return 'unknownType';
  return checkFootprint(ctx, island, def, command.tile, command.facing, structure.id);
}

function applyMove(ctx: Ctx, command: MoveStructureCommand): void {
  const { state, events } = ctx;
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return;
  const from = { tx: structure.tile.tx, ty: structure.tile.ty };
  structure.tile = { tx: command.tile.tx, ty: command.tile.ty };
  structure.facing = command.facing;
  touchRoutes(state.islands[structure.island]);
  evictOverlappedDefenders(ctx, structure.island);
  events.push({
    tick: state.tick,
    type: 'structureMoved',
    structure: structure.id,
    island: structure.island,
    from,
    tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    facing: structure.facing,
  });
}

function checkRemove(ctx: Ctx, player: SimPlayer, command: RemoveStructureCommand) {
  const { state, index } = ctx;
  if (!isWhole(command.structure)) return 'malformed';
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  // The Starheart stays: a stronghold is never without one.
  if (index.structure(structure.type)?.category === 'core') return 'locked';
  return null;
}

function applyRemove(ctx: Ctx, player: SimPlayer, command: RemoveStructureCommand): void {
  const { state, index, events } = ctx;
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return;
  state.structures = state.structures.filter((other) => other !== structure);
  // Whatever was at work on it has nothing left to work on.
  state.zones = state.zones.filter((zone) => zone.structure !== structure.id);
  touchRoutes(state.islands[structure.island]);
  countHoldings(state, index, player);
  // A Wisp that was at work on it is free again. Nothing is paid back.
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
}

function checkRemoveMany(
  ctx: Ctx,
  player: SimPlayer,
  command: RemoveStructuresCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (!Array.isArray(command.structures) || command.structures.length === 0) return 'malformed';
  if (command.structures.length > MAX_BULK_STRUCTURES) return 'malformed';
  if (player.raidedBy !== null) return 'underRaid';
  let found = false;
  let firstError: RejectReason | null = null;
  for (const id of command.structures) {
    if (!isWhole(id)) return 'malformed';
    const structure = findById(state.structures, id);
    if (structure === undefined) {
      firstError ??= 'unknownTarget';
      continue;
    }
    if (structure.owner !== player.id) {
      firstError ??= 'notYours';
      continue;
    }
    if (index.structure(structure.type)?.category !== 'wall') {
      firstError ??= 'unknownType';
      continue;
    }
    found = true;
  }
  return found ? null : (firstError ?? 'unknownTarget');
}

function applyRemoveMany(ctx: Ctx, player: SimPlayer, command: RemoveStructuresCommand): void {
  const { state, index, events } = ctx;
  const toRemove = new Set<number>();
  for (const id of command.structures) {
    const structure = findById(state.structures, id);
    if (structure?.owner !== player.id) continue;
    if (index.structure(structure.type)?.category !== 'wall') continue;
    toRemove.add(structure.id);
  }
  if (toRemove.size === 0) return;

  const removed = state.structures.filter((s) => toRemove.has(s.id));
  state.structures = state.structures.filter((s) => !toRemove.has(s.id));
  state.zones = state.zones.filter(
    (zone) => zone.structure === null || !toRemove.has(zone.structure),
  );
  touchRoutes(state.islands[player.id]);
  invalidateSynergies(ctx, player.id);
  countHoldings(state, index, player);
  countWisps(state, player);
  for (const structure of removed) {
    events.push({
      tick: state.tick,
      type: 'structureRemoved',
      structure: structure.id,
      structureType: structure.type,
      owner: structure.owner,
      island: structure.island,
      tile: { tx: structure.tile.tx, ty: structure.tile.ty },
    });
  }
}

// ---------------------------------------------------------------------------
// Raiding
// ---------------------------------------------------------------------------

function checkStartRaid(ctx: Ctx, player: SimPlayer, command: StartRaidCommand) {
  const { state, index } = ctx;
  if (!isWhole(command.target)) return 'malformed';
  if (state.match.phase === 'founding') return 'truce';
  const target = state.players[command.target];
  if (target === undefined) return 'unknownPlayer';
  if (target.id === player.id || target.team === player.team) return 'unknownTarget';
  if (player.raid !== null) return 'alreadyRaiding';
  // In a match the skyship flies from a Sky Dock that stands and works.
  if (hasEconomy(state) && !hasWorking(state, index, player.id, 'launchesRaids')) {
    return 'needsStructure';
  }
  if (state.tick < player.skyshipReadyTick) return 'onCooldown';
  if (target.shieldEndsTick !== null) return 'targetShielded';
  const raid = activeRaidOn(state, target.id);
  if (raid !== undefined) {
    // A partner may join the raid of their own team.
    const sameTeam = raid.attackers.every((seat) => state.players[seat]?.team === player.team);
    return sameTeam ? null : 'targetUnderRaid';
  }
  // A stronghold is left alone until the Starheart has put it back together.
  // Otherwise a raid on the few structures already rebuilt would be an easy Ruin.
  // A trap that has gone off is not part of that: it waits for its Warden.
  for (const structure of state.structures) {
    if (structure.island !== target.id || structure.state !== 'destroyed') continue;
    if (!isTrap(index, structure)) return 'targetInRuins';
  }
  return null;
}

function applyStartRaid(ctx: Ctx, player: SimPlayer, command: StartRaidCommand): void {
  const { state, index, events } = ctx;
  const joined = activeRaidOn(state, command.target);
  if (joined !== undefined) {
    joined.attackers.push(player.id);
    joined.attackers.sort((a, b) => a - b);
    player.raid = joined.id;
    events.push({
      tick: state.tick,
      type: 'raidJoined',
      raid: joined.id,
      player: player.id,
      attackers: [...joined.attackers],
      island: joined.island,
    });
    return;
  }
  const raid = openRaid(state, index, player.id, command.target, 'scout');
  events.push({
    tick: state.tick,
    type: 'raidStarted',
    raid: raid.id,
    attackers: [...raid.attackers],
    defender: raid.defender,
    island: raid.island,
  });
}

/**
 * True when a squad of this unit would take a Warden past 70% of their army
 * capacity in what they have landed on a shared raid. A siege unit takes none
 * of the army's capacity, and is never over.
 */
function overJointCap(index: DataIndex, player: SimPlayer, def: UnitDef): boolean {
  if (def.slot !== 'army') return false;
  let landed = 0;
  for (const stock of player.squads) {
    const unit = index.unit(stock.unitType);
    if (unit?.slot === 'army') landed += stock.away * unit.capacity;
  }
  const tierCap = index.tier(player.tier)?.armyCapacity ?? 0;
  return (landed + def.capacity) * 1000 > tierCap * JOINT_RAID_CAP_PERMILLE;
}

function checkLandSquad(ctx: Ctx, player: SimPlayer, command: LandSquadCommand) {
  const { state, index } = ctx;
  if (typeof command.unitType !== 'string' || !isPoint(command.at)) return 'malformed';
  if (command.firstTarget !== null && !isSquadTarget(command.firstTarget)) return 'malformed';
  const def = index.unit(command.unitType);
  if (def === undefined) return 'unknownType';
  const raid = raidOf(state, player);
  if (raid?.phase !== 'assault') return 'notRaiding';
  const stock = player.squads.find((entry) => entry.unitType === def.id);
  if ((stock?.count ?? 0) < 1) return 'noSquadReady';
  if (raid.attackers.length > 1 && overJointCap(index, player, def)) return 'jointRaidLimit';
  const island = state.islands[raid.island];
  if (island === undefined) return 'notRaiding';
  if (!inLandingRing(island, command.at)) return 'outsideLandingRing';

  const first = command.firstTarget;
  if (first === null) return null;
  if (first.kind === 'structure') {
    const structure = findById(state.structures, first.structure);
    if (structure?.island !== raid.island) return 'unknownTarget';
    // A trap is refused the same way as a structure that is not there, hidden
    // or not: nothing can be aimed at one.
    if (structure.state === 'destroyed' || structure.hidden) return 'unknownTarget';
    if (isTrap(index, structure)) return 'unknownTarget';
  } else if (distanceSqToCentre(island, first.at) > island.rimRadius * island.rimRadius) {
    return 'unknownTarget';
  }
  return null;
}

function applyLandSquad(ctx: Ctx, player: SimPlayer, command: LandSquadCommand): void {
  const { state, index, events } = ctx;
  const def = index.unit(command.unitType);
  const raid = raidOf(state, player);
  const stock = player.squads.find((entry) => entry.unitType === command.unitType);
  if (def === undefined || raid === undefined || stock === undefined) return;
  // The squad keeps its place in the army until the raid ends.
  stock.count -= 1;
  stock.away += 1;

  const first = command.firstTarget;
  const landTick = state.tick + ticksFromMs(index.data.rules.raid.cometFallMs);
  const id = newEntityId(state);
  state.landings.push({
    id,
    owner: player.id,
    island: raid.island,
    unitType: def.id,
    at: { x: command.at.x, y: command.at.y },
    launchTick: state.tick,
    landTick,
    firstTarget:
      first === null
        ? null
        : first.kind === 'structure'
          ? { kind: 'structure', structure: first.structure }
          : { kind: 'point', at: { x: first.at.x, y: first.at.y } },
    passenger: null,
  });
  // A siege unit takes the squad aboard along.
  takeAlong(ctx, player, raid, def, id);
  events.push({
    tick: state.tick,
    type: 'squadLaunched',
    squad: id,
    unitType: def.id,
    owner: player.id,
    island: raid.island,
    at: { x: command.at.x, y: command.at.y },
    landTick,
  });
}

function checkRetreat(ctx: Ctx, player: SimPlayer): RejectReason | null {
  const raid = raidOf(ctx.state, player);
  if (raid === undefined) return 'notRaiding';
  return null;
}

// ---------------------------------------------------------------------------
// The two entry points
// ---------------------------------------------------------------------------

/** Says why a command would be refused right now. Null means it would be carried out. */
export function checkCommand(ctx: Ctx, playerCommand: PlayerCommand): RejectReason | null {
  const player = ctx.state.players[playerCommand.player];
  if (player === undefined) return 'unknownPlayer';
  if (ctx.state.match.phase === 'ended') return 'matchEnded';
  const command: Command = playerCommand.command;
  switch (command.type) {
    case 'placeStructure':
      return checkPlace(ctx, player, command);
    case 'moveStructure':
      return checkMove(ctx, player, command);
    case 'removeStructure':
      return checkRemove(ctx, player, command);
    case 'removeStructures':
      return checkRemoveMany(ctx, player, command);
    case 'upgradeStructure':
      return checkUpgrade(ctx, player, command);
    case 'upgradeStructures':
      return checkUpgradeMany(ctx, player, command);
    case 'rearmTraps':
      return checkRearm(ctx, player);
    case 'trainSquad':
      return checkTrain(ctx, player, command);
    case 'prepareInvocation':
      return checkPrepare(ctx, player, command);
    case 'startResearch':
      return checkResearch(ctx, player, command);
    case 'garrisonSquad':
      return checkGarrison(ctx, player, command);
    case 'loadSquad':
      return checkLoad(ctx, player, command);
    case 'startRaid':
      return checkStartRaid(ctx, player, command);
    case 'landSquad':
      return checkLandSquad(ctx, player, command);
    case 'landParagon':
      return checkLandParagon(ctx, player, command);
    case 'castInvocation':
      return checkInvocation(ctx, player, command);
    case 'orderParagon':
      return checkOrderParagon(ctx, player, command);
    case 'useParagonPower':
      return checkParagonPower(ctx, player, command);
    case 'retreat':
      return checkRetreat(ctx, player);
    case 'useWardenPower':
      return checkWardenPower(ctx, player, command);
    case 'setStructureMode':
      return checkSetMode(ctx, player, command);
    case 'setTargetPriority':
      return checkSetTargetPriority(ctx, player, command);
    case 'claimSkyDrop':
      return checkClaimSkyDrop(ctx, player, command);
    case 'cancelWork':
      return checkCancelWork(ctx, player, command);
    case 'cancelTraining':
      return checkCancelTraining(ctx, player, command);
    case 'cancelInvocation':
      return checkCancelInvocation(ctx, player, command);
    case 'cancelResearch':
      return checkCancelResearch(ctx, player);
    case 'dismissSquad':
      return checkDismissSquad(ctx, player, command);
    case 'unloadGarrison':
      return checkUnloadGarrison(ctx, player, command);
    case 'unloadSiege':
      return checkUnloadSiege(ctx, player, command);
    case 'sendResources':
      return checkSendResources(ctx, player, command);
    case 'lendWisp':
      return checkLendWisp(ctx, player, command);
    case 'aidParagon':
      return checkAidParagon(ctx, player, command);
    case 'reinforceAlly':
      return checkReinforceAlly(ctx, player, command);
    case 'recallAid':
      return checkRecallAid(ctx, player);
    case 'rallyFlare':
      return checkRallyFlare(ctx, player, command);
    case 'draftRelic':
      return checkDraftRelic(ctx, player, command);
    case 'quickBlueprint':
      return checkQuickBlueprint(ctx, player, command);
    case 'claimWorldEvent':
      return checkClaimWorldEvent(ctx, player, command);
    default:
      return 'notImplemented';
  }
}

/** Carries out a command that `checkCommand` has just accepted. */
export function applyCommand(ctx: Ctx, playerCommand: PlayerCommand): void {
  const player = ctx.state.players[playerCommand.player];
  if (player === undefined) return;
  const command: Command = playerCommand.command;
  switch (command.type) {
    case 'placeStructure':
      applyPlace(ctx, player, command);
      break;
    case 'moveStructure':
      applyMove(ctx, command);
      break;
    case 'removeStructure':
      applyRemove(ctx, player, command);
      break;
    case 'removeStructures':
      applyRemoveMany(ctx, player, command);
      break;
    case 'upgradeStructure':
      applyUpgrade(ctx, player, command);
      break;
    case 'upgradeStructures':
      applyUpgradeMany(ctx, player, command);
      break;
    case 'rearmTraps':
      applyRearm(ctx, player);
      break;
    case 'trainSquad':
      applyTrain(ctx, player, command);
      break;
    case 'prepareInvocation':
      applyPrepare(ctx, player, command);
      break;
    case 'startResearch':
      applyResearch(ctx, player, command);
      break;
    case 'garrisonSquad':
      applyGarrison(ctx, player, command);
      break;
    case 'loadSquad':
      applyLoad(ctx, player, command);
      break;
    case 'startRaid':
      applyStartRaid(ctx, player, command);
      break;
    case 'landSquad':
      applyLandSquad(ctx, player, command);
      break;
    case 'landParagon':
      applyLandParagon(ctx, player, command);
      break;
    case 'castInvocation':
      applyInvocation(ctx, player, command);
      break;
    case 'orderParagon':
      applyOrderParagon(ctx, player, command);
      break;
    case 'useParagonPower':
      applyParagonPower(ctx, player, command);
      break;
    case 'useWardenPower':
      applyWardenPower(ctx, player, command);
      break;
    case 'setStructureMode':
      applySetMode(ctx, command);
      break;
    case 'setTargetPriority':
      applySetTargetPriority(ctx, command);
      break;
    case 'claimSkyDrop':
      applyClaimSkyDrop(ctx, player, command);
      break;
    case 'cancelWork':
      applyCancelWork(ctx, player, command);
      break;
    case 'cancelTraining':
      applyCancelTraining(ctx, player, command);
      break;
    case 'cancelInvocation':
      applyCancelInvocation(ctx, player, command);
      break;
    case 'cancelResearch':
      applyCancelResearch(ctx, player);
      break;
    case 'dismissSquad':
      applyDismissSquad(ctx, player, command);
      break;
    case 'unloadGarrison':
      applyUnloadGarrison(ctx, player, command);
      break;
    case 'unloadSiege':
      applyUnloadSiege(ctx, player, command);
      break;
    case 'sendResources':
      applySendResources(ctx, player, command);
      break;
    case 'lendWisp':
      applyLendWisp(ctx, player, command);
      break;
    case 'aidParagon':
      applyAidParagon(ctx, player, command);
      break;
    case 'reinforceAlly':
      applyReinforceAlly(ctx, player, command);
      break;
    case 'recallAid':
      applyRecallAid(ctx, player);
      break;
    case 'rallyFlare':
      applyRallyFlare(ctx, player, command);
      break;
    case 'draftRelic':
      applyDraftRelic(ctx, player, command);
      break;
    case 'quickBlueprint':
      applyQuickBlueprint(ctx, player, command);
      break;
    case 'claimWorldEvent':
      applyClaimWorldEvent(ctx, player, command);
      break;
    case 'retreat': {
      // From a raid shared with a partner, a Warden leaves it alone.
      const raid = raidOf(ctx.state, player);
      if (raid === undefined) break;
      if (raid.attackers.length > 1) leaveRaid(ctx, raid, player);
      else endRaid(ctx, raid, 'retreat');
      break;
    }
    default:
      break;
  }
}
