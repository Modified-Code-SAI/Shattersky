/**
 * Commands: checking each one, then carrying it out.
 *
 * The skeleton carries out `placeStructure`, `moveStructure`, `startRaid`,
 * `landSquad` and `retreat`. Every other command is refused with
 * `notImplemented` until the simulation thread builds it.
 *
 * A command's contents come from a player, so nothing in them is trusted.
 * Every value is checked before it is used, and only whole numbers ever reach
 * the state.
 */
import type { StructureDef } from '@shattersky/data';
import {
  ticksFromMs,
  type Command,
  type Facing,
  type LandSquadCommand,
  type MoveStructureCommand,
  type PlaceStructureCommand,
  type PlayerCommand,
  type RejectReason,
  type SquadTarget,
  type StartRaidCommand,
  type TilePos,
  type Vec2,
} from '@shattersky/protocol';
import { activeRaidOn, findById, newEntityId, raidOf, type Ctx } from './context.ts';
import { openRaid, storageOf, tilesFree } from './create.ts';
import { distanceSqToCentre, footprintOf, inBuildArea, inLandingRing } from './geometry.ts';
import { endRaid } from './raids.ts';
import type { SimIsland, SimPlayer, SimStructure } from './state.ts';

// ---------------------------------------------------------------------------
// Checking the contents of a command
// ---------------------------------------------------------------------------

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPoint(value: unknown): value is Vec2 {
  return isRecord(value) && isWhole(value.x) && isWhole(value.y);
}

function isTile(value: unknown): value is TilePos {
  return isRecord(value) && isWhole(value.tx) && isWhole(value.ty);
}

function isFacing(value: unknown): value is Facing {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isSquadTarget(value: unknown): value is SquadTarget {
  if (!isRecord(value)) return false;
  if (value.kind === 'structure') return isWhole(value.structure);
  return value.kind === 'point' && isPoint(value.at);
}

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

  return checkFootprint(ctx, island, def, command.tile, command.facing, null);
}

function applyPlace(ctx: Ctx, player: SimPlayer, command: PlaceStructureCommand): void {
  const { state, index, events } = ctx;
  const def = index.structure(command.structureType);
  const level = def?.levels[0];
  if (def === undefined || level === undefined) return;
  // The skeleton builds at once and for free. Costs, Wisps and build times
  // come with the economy.
  const structure: SimStructure = {
    id: newEntityId(state),
    type: def.id,
    owner: player.id,
    island: player.id,
    tile: { tx: command.tile.tx, ty: command.tile.ty },
    facing: command.facing,
    level: 1,
    hp: level.hp,
    maxHp: level.hp,
    state: 'active',
    stateEndsTick: null,
    hidden: def.hiddenFromRaiders,
    target: null,
  };
  state.structures.push(structure);
  player.storage = storageOf(state, index, player.id);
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

// ---------------------------------------------------------------------------
// Raiding
// ---------------------------------------------------------------------------

function checkStartRaid(ctx: Ctx, player: SimPlayer, command: StartRaidCommand) {
  const { state } = ctx;
  if (!isWhole(command.target)) return 'malformed';
  if (state.match.phase === 'founding') return 'truce';
  const target = state.players[command.target];
  if (target === undefined) return 'unknownPlayer';
  if (target.id === player.id || target.team === player.team) return 'unknownTarget';
  if (player.raid !== null) return 'alreadyRaiding';
  if (state.tick < player.skyshipReadyTick) return 'onCooldown';
  if (target.shieldEndsTick !== null) return 'targetShielded';
  const raid = activeRaidOn(state, target.id);
  if (raid !== undefined) {
    // A partner may join the raid of their own team.
    const sameTeam = raid.attackers.every((seat) => state.players[seat]?.team === player.team);
    if (!sameTeam) return 'targetUnderRaid';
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
  const island = state.islands[raid.island];
  if (island === undefined) return 'notRaiding';
  if (!inLandingRing(island, command.at)) return 'outsideLandingRing';

  const first = command.firstTarget;
  if (first === null) return null;
  if (first.kind === 'structure') {
    const structure = findById(state.structures, first.structure);
    if (structure?.island !== raid.island) return 'unknownTarget';
    // A hidden trap is refused the same way as one that is not there.
    if (structure.state === 'destroyed' || structure.hidden) return 'unknownTarget';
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
  stock.count -= 1;
  player.armyUsed -= def.capacity;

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
  });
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
  // One partner leaving a shared raid comes with team play.
  if (raid.attackers.length > 1) return 'notImplemented';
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
    case 'startRaid':
      return checkStartRaid(ctx, player, command);
    case 'landSquad':
      return checkLandSquad(ctx, player, command);
    case 'retreat':
      return checkRetreat(ctx, player);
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
    case 'startRaid':
      applyStartRaid(ctx, player, command);
      break;
    case 'landSquad':
      applyLandSquad(ctx, player, command);
      break;
    case 'retreat': {
      const raid = raidOf(ctx.state, player);
      if (raid !== undefined) endRaid(ctx, raid, 'retreat');
      break;
    }
    default:
      break;
  }
}
