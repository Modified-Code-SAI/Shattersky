/**
 * Warden powers: what a Warden does for their own stronghold while it is
 * raided, and for a partner's. Mend repairs a building, Ward keeps one from
 * harm for a moment, and Thunderclap stuns the raiders in a small circle.
 *
 * This file is the plain part: which raid is on, where an aim lands, and the
 * command that uses a power. The build tool aims them at home and the aid
 * tool on a partner's island, and `src/ui/defense.ts` puts them on cards.
 */
import type { DataIndex, WardenPowerDef } from '@shattersky/data';
import {
  TICK_RATE,
  type Command,
  type EntityId,
  type PlayerView,
  type RaidView,
  type RejectReason,
  type StructureView,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import { structureAt, toVec2 } from '../ground.ts';
import type { GroundPoint } from '../stage.ts';
import { rejectionText } from './tool.ts';

/** The raid on a seat's stronghold that is under way. Undefined while it is at peace. */
export function raidOn(world: WorldView, seat: number): RaidView | undefined {
  return world.raids.find((raid) => raid.defender === seat && raid.phase !== 'ended');
}

/** What a power is aimed at: one of the Warden's own structures, or a spot on their island. */
export type WardenTarget =
  | { readonly structure: EntityId; readonly at?: undefined }
  | { readonly at: Vec2; readonly structure?: undefined };

/** The command that uses a power on a seat's own stronghold. */
export function wardenCommand(def: WardenPowerDef, seat: number, target: WardenTarget): Command {
  return {
    type: 'useWardenPower',
    power: def.id,
    island: seat,
    at: target.at ?? null,
    structure: target.structure ?? null,
  };
}

/** A structure a power can be used on: one that stands, whatever state its work is in. */
export function canBeWarded(structure: StructureView): boolean {
  return structure.state !== 'destroyed';
}

/**
 * A use of a power that is surely aimed well: at the first structure of the
 * seat that stands, or at the middle of its island. Asking the simulation
 * about it tells whether the power is ready and paid for, apart from any aim.
 * Null when a power for structures has no structure left to be used on.
 */
export function wardenProbe(world: WorldView, def: WardenPowerDef, seat: number): Command | null {
  if (def.targeting === 'structure') {
    const standing = world.structures.find(
      (structure) => structure.island === seat && canBeWarded(structure),
    );
    return standing === undefined ? null : wardenCommand(def, seat, { structure: standing.id });
  }
  const island = world.islands[seat];
  if (island === undefined) return null;
  return wardenCommand(def, seat, { at: { x: island.centre.x, y: island.centre.y } });
}

/** A power's place in the game data, which is also its place among the keys. Minus one when unknown. */
export function wardenSlot(data: DataIndex, power: string): number {
  return data.data.wardenPowers.findIndex((entry) => entry.id === power);
}

/** Whole seconds until a seat may use a power again. Zero when it may now. */
export function wardenWait(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  power: string,
): number {
  const readyTick = player.wardenPowerReadyTicks[wardenSlot(data, power)] ?? 0;
  return Math.ceil(Math.max(0, readyTick - world.tick) / TICK_RATE);
}

/**
 * What to tell a Warden when a power cannot be used, with the power's own
 * name and wait. `partner` is true when it was aimed at a partner's
 * stronghold, whose buildings and island are then the ones spoken of.
 */
export function wardenRefusal(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  def: WardenPowerDef,
  reason: RejectReason,
  partner = false,
): string {
  if (reason === 'onCooldown') {
    const seconds = wardenWait(world, data, player, def.id);
    return `${def.name} is ready again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
  }
  if (reason === 'notEnoughResources') return `You cannot afford ${def.name} yet.`;
  if (reason === 'unknownTarget') {
    if (partner) {
      return def.targeting === 'structure'
        ? `Click one of your partner's buildings that still stands to use ${def.name} on it.`
        : `${def.name} can only strike on your partner's island from here.`;
    }
    return def.targeting === 'structure'
      ? `Click one of your buildings that still stands to use ${def.name} on it.`
      : `${def.name} can only strike on your own island.`;
  }
  return rejectionText(reason);
}

/** The partners of a seat: the other Wardens of its team, in seat order. */
export function partnersOf(world: WorldView, seat: number): number[] {
  const team = world.players[seat]?.team;
  if (team === undefined) return [];
  return world.players
    .filter((other) => other.id !== seat && other.team === team)
    .map((other) => other.id);
}

/**
 * Where a power's aim lands when the player clicks a spot on a stronghold: a
 * building of that seat near the spot for a power that is used on buildings,
 * and the spot itself for the others. Null when a power for buildings has no
 * building under it.
 */
export function wardenAim(
  world: WorldView,
  data: DataIndex,
  def: WardenPowerDef,
  seat: number,
  viewer: number,
  point: GroundPoint,
): WardenTarget | null {
  if (def.targeting !== 'structure') return { at: toVec2(point) };
  const structure = wardable(world, data, seat, viewer, point);
  return structure === null ? null : { structure: structure.id };
}

/** How near a building a click still counts as on it when a power is aimed, in tiles. */
const POWER_REACH = 0.6;

/** The building of a seat that a power would be used on from a spot. */
export function wardable(
  world: WorldView,
  data: DataIndex,
  seat: number,
  viewer: number,
  point: GroundPoint,
): StructureView | null {
  const structure = structureAt(world, data, seat, point, {
    viewer,
    standingOnly: true,
    reach: POWER_REACH,
  });
  return structure?.owner === seat && canBeWarded(structure) ? structure : null;
}

/** Said when a power is asked for while no raid is on. */
export const AT_PEACE =
  'Warden powers are for defending. They wake when your stronghold is raided.';

/**
 * Checks whether a Warden power can be armed right now on `islandId`.
 * Returns `true` when ready to arm, or reports the refusal reason via `say` and returns `false`.
 */
export function checkWardenPowerArm(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  def: WardenPowerDef,
  islandId: number,
  check: (command: Command) => RejectReason | null,
  say: (line: string) => void,
  partner = false,
): boolean {
  const probe = wardenProbe(world, def, islandId);
  const reason = probe === null ? 'unknownTarget' : check(probe);
  if (reason !== null) {
    say(wardenRefusal(world, data, player, def, reason, partner));
    return false;
  }
  return true;
}

/**
 * Attempts to execute a Warden power at `point` on `islandId`.
 * Returns `'used'` if sent, `'keep'` if the click missed a target, or `'clear'` if uncastable (cooldown/resources).
 */
export function executeWardenPower(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  def: WardenPowerDef,
  islandId: number,
  viewer: number,
  point: GroundPoint,
  check: (command: Command) => RejectReason | null,
  send: (command: Command) => void,
  say: (line: string) => void,
  partner = false,
): 'used' | 'keep' | 'clear' {
  const target = wardenAim(world, data, def, islandId, viewer, point);
  const reason = target === null ? 'unknownTarget' : check(wardenCommand(def, islandId, target));
  if (target === null || reason !== null) {
    say(wardenRefusal(world, data, player, def, reason ?? 'unknownTarget', partner));
    return reason !== 'unknownTarget' ? 'clear' : 'keep';
  }
  send(wardenCommand(def, islandId, target));
  return 'used';
}
