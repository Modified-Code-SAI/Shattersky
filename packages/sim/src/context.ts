/**
 * What every rule of the simulation works with: the state, the game data, and
 * the list of events of the tick being run.
 */
import type { DataIndex, ResourceAmounts } from '@shattersky/data';
import type { ResourcesView, SimEvent } from '@shattersky/protocol';
import type { SimPlayer, SimRaid, SimState } from './state.ts';

export interface Ctx {
  readonly state: SimState;
  readonly index: DataIndex;
  /** Events of the current tick, in the order they happened. */
  events: SimEvent[];
}

/**
 * Finds an entity by id in a list kept in rising id order. Returns undefined
 * when there is none.
 */
export function findById<T extends { id: number }>(list: readonly T[], id: number): T | undefined {
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const item = list[middle];
    if (item === undefined) return undefined;
    if (item.id === id) return item;
    if (item.id < id) low = middle + 1;
    else high = middle - 1;
  }
  return undefined;
}

/** Hands out the next entity id. */
export function newEntityId(state: SimState): number {
  const id = state.nextEntityId;
  state.nextEntityId += 1;
  return id;
}

/** The raid that is under way on an island, if any. */
export function activeRaidOn(state: SimState, island: number): SimRaid | undefined {
  for (const raid of state.raids) {
    if (raid.island === island && raid.phase !== 'ended') return raid;
  }
  return undefined;
}

/** The raid a player is attacking in, if any. */
export function raidOf(state: SimState, player: SimPlayer): SimRaid | undefined {
  return player.raid === null ? undefined : findById(state.raids, player.raid);
}

/** Game data leaves out resources that are zero. The state always spells out all three. */
export function fullAmounts(amounts: ResourceAmounts): ResourcesView {
  return {
    skystone: amounts.skystone ?? 0,
    aether: amounts.aether ?? 0,
    starshards: amounts.starshards ?? 0,
  };
}
