/**
 * Warden powers: what a Warden does for their own stronghold while it is
 * raided. Mend repairs a building, Ward keeps one from harm for a moment, and
 * Thunderclap stuns the raiders in a small circle.
 *
 * This file is the plain part: which raid is on, and the command that uses a
 * power. The build tool aims them and `src/ui/defense.ts` puts them on cards.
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

/** What to tell a Warden when a power cannot be used, with the power's own name and wait. */
export function wardenRefusal(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  def: WardenPowerDef,
  reason: RejectReason,
): string {
  if (reason === 'onCooldown') {
    const seconds = wardenWait(world, data, player, def.id);
    return `${def.name} is ready again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
  }
  if (reason === 'notEnoughResources') return `You cannot afford ${def.name} yet.`;
  if (reason === 'unknownTarget') {
    return def.targeting === 'structure'
      ? `Click one of your buildings that still stands to use ${def.name} on it.`
      : `${def.name} can only strike on your own island.`;
  }
  return rejectionText(reason);
}

/** Said when a power is asked for while no raid is on. */
export const AT_PEACE =
  'Warden powers are for defending. They wake when your stronghold is raided.';
