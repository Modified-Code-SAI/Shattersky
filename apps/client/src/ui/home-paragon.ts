/**
 * The player's own Paragon as the stronghold panel shows it: where the hero
 * is, how hurt, and when a fallen one is back.
 *
 * Plain data over the readable state, like the rest of the model.
 */
import type { DataIndex } from '@shattersky/data';
import type { PlayerView, WorldView } from '@shattersky/protocol';
import { raidOn } from '../game/tools/warden.ts';
import { hasEconomy, secondsUntil } from './economy.ts';
import { clock } from './format.ts';

export interface HomeParagonModel {
  /** The Paragon's id in the game data, which names its picture. */
  readonly type: string;
  readonly name: string;
  /** At home, away on the player's raid, or fallen. */
  readonly state: 'home' | 'away' | 'fallen';
  /** Hit points while the Paragon is alive on an island. Both zero otherwise. */
  readonly hp: number;
  readonly maxHp: number;
  /** One line on where the Paragon is and what goes on there. */
  readonly line: string;
}

/** Said of a fallen Paragon whose wait stands still: the Sanctum brings it back. */
export const WAITS_FOR_SANCTUM = 'Fallen. Comes back once your Paragon Sanctum stands and works.';

/**
 * True while a seat has a Paragon Sanctum that stands and works. In a match a
 * fallen Paragon's wait only counts down while it does.
 */
function sanctumWorks(world: WorldView, data: DataIndex, seat: number): boolean {
  return world.structures.some(
    (structure) =>
      structure.owner === seat &&
      structure.state === 'active' &&
      data.structure(structure.type)?.role === 'homesParagon',
  );
}

/** The player's own Paragon. Null for a Warden who has none. */
export function homeParagonOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
): HomeParagonModel | null {
  const own = player.paragon;
  const def = own === null ? undefined : data.paragon(own.type);
  if (own === null || def === undefined) return null;
  const { name } = def;
  const type = def.id;

  if (own.revivesTick !== null) {
    const waits = hasEconomy(world) && !sanctumWorks(world, data, player.id);
    return {
      type,
      name,
      state: 'fallen',
      hp: 0,
      maxHp: 0,
      line: waits
        ? WAITS_FOR_SANCTUM
        : `Fallen. Back in ${clock(secondsUntil(world, own.revivesTick))}.`,
    };
  }
  const unit = own.unit === null ? undefined : world.units.find((entry) => entry.id === own.unit);
  // Falling to a raid as a comet, it is on no island.
  if (unit === undefined) {
    return { type, name, state: 'away', hp: 0, maxHp: 0, line: 'On the way down to your raid.' };
  }
  const { hp, maxHp } = unit;
  if (unit.island !== player.id) {
    return { type, name, state: 'away', hp, maxHp, line: 'Away on your raid.' };
  }
  const line =
    raidOn(world, player.id) !== undefined
      ? 'Defending your stronghold.'
      : hp < maxHp
        ? 'At home, healing.'
        : 'At home, ready to raid.';
  return { type, name, state: 'home', hp, maxHp, line };
}
