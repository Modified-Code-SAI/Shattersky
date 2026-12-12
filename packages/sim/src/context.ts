/**
 * What every rule of the simulation works with: the state, the game data, and
 * the list of events of the tick being run.
 */
import type {
  DataIndex,
  ParagonDef,
  ResourceAmounts,
  StructureDef,
  StructureLevel,
  StructureRole,
  UnitDef,
  UnitLevel,
} from '@shattersky/data';
import type { CampaignMutatorId, MatchMode, ResourcesView, SimEvent } from '@shattersky/protocol';
import type { Mover, NavGrid } from './nav.ts';
import type { SimIsland, SimPlayer, SimRaid, SimState, SimStructure, SimUnit } from './state.ts';
import {
  NEUTRAL_SYNERGY,
  computeIslandSynergies,
  type IslandSynergies,
  type StructureSynergy,
} from './synergies.ts';

export interface Ctx {
  readonly state: SimState;
  readonly index: DataIndex;
  /** Events of the current tick, in the order they happened. */
  events: SimEvent[];
  /**
   * Worked-out answers that are kept to save time: the grid of each island,
   * the route maps over it and the way each unit type moves. None of it is
   * part of the state. Each is a pure function of the state and the game
   * data, so throwing it all away at any moment changes nothing.
   */
  readonly cache: {
    readonly grids: (NavGrid | undefined)[];
    readonly movers: Map<string, Mover>;
    /** A Paragon's changed form, such as Titanform, as a body of its own. By Paragon type. */
    readonly forms: Map<string, ParagonDef>;
    /** Cached adjacency synergy map per island, refreshed only when structures change. */
    readonly synergies: ({ readonly version: number; readonly map: IslandSynergies } | undefined)[];
    /** False makes every route be worked out afresh. Only tests switch it off. */
    keepRoutes: boolean;
  };
  /**
   * The units on each island, by island and in rising id order. Rebuilt at the
   * start of each tick's fighting, so it is only good within one tick, and it
   * is not there yet while the tick's commands are carried out.
   */
  unitsOn: SimUnit[][];
  /**
   * The attacking units (raiders) on each island, by island and in rising id
   * order. Allows defenses and traps to skip peaceful islands in O(1) even
   * while a defending Paragon stands at home.
   */
  raidersOn: SimUnit[][];
  /**
   * The structures on each island, by island and in rising id order. Rebuilt
   * alongside `unitsOn` at the start of each tick's fighting.
   */
  structuresOn: SimStructure[][];
  /** True when a unit has died this tick and still has to leave the list. */
  unitsLeft: boolean;
}

/** An empty set of worked-out answers. */
export function newCache(keepRoutes = true): Ctx['cache'] {
  return { grids: [], movers: new Map(), forms: new Map(), synergies: [], keepRoutes };
}

/** Returns the cached deterministic tactical synergies for one structure. */
export function synergyFor(ctx: Ctx, structure: SimStructure): StructureSynergy {
  const island = ctx.state.islands[structure.island];
  if (island === undefined) return NEUTRAL_SYNERGY;
  const cached = ctx.cache.synergies[structure.island];
  if (cached?.version === island.navRevision) {
    return cached.map.byId.get(structure.id) ?? NEUTRAL_SYNERGY;
  }
  const map = computeIslandSynergies(
    structuresOnIsland(ctx, structure.island),
    ctx.index,
    structure.island,
  );
  ctx.cache.synergies[structure.island] = { version: island.navRevision, map };
  return map.byId.get(structure.id) ?? NEUTRAL_SYNERGY;
}

/** Drops the cached synergy map for one island without disturbing pathfinding routes. */
export function invalidateSynergies(ctx: Ctx, islandId: number): void {
  ctx.cache.synergies[islandId] = undefined;
}

/**
 * Standing and destroyed structures on `islandId` in rising id order: uses the
 * per-tick index during `step()`, or filters `state.structures` in bare tests.
 */
export function structuresOnIsland(ctx: Ctx, islandId: number): readonly SimStructure[] {
  if (ctx.structuresOn.length > 0) return ctx.structuresOn[islandId] ?? [];
  return ctx.state.structures.filter((structure) => structure.island === islandId);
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

/** Puts an entity into a list kept in rising id order, at its place. */
export function insertById<T extends { id: number }>(list: T[], item: T): void {
  let at = list.length;
  while (at > 0 && (list[at - 1]?.id ?? 0) > item.id) at -= 1;
  list.splice(at, 0, item);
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

/**
 * The numbers of a structure at a level. A level past the last one in the
 * game data uses the last one, so a structure never stands without numbers.
 */
export function levelOf(def: StructureDef, level: number): StructureLevel | undefined {
  return def.levels[Math.min(level, def.levels.length) - 1];
}

/**
 * The level a Warden has researched a unit type or an Invocation to. Anything
 * they have not researched is at level 1.
 */
export function researchLevel(player: SimPlayer | undefined, subject: string): number {
  return player?.research.find((entry) => entry.subject === subject)?.level ?? 1;
}

/**
 * The numbers of a unit type at a level. A level past the last one in the game
 * data uses the last one.
 */
export function unitLevelOf(def: UnitDef, level: number): UnitLevel | undefined {
  return def.levels[Math.min(level, def.levels.length) - 1];
}

/**
 * True for a structure that does its job: it stands, and no Wisp is building
 * or upgrading it. Only such a defense fires, collector produces and War Hall
 * trains.
 */
export function works(structure: SimStructure): boolean {
  return structure.state === 'active';
}

/**
 * True for a structure that holds what it stores: it stands and has been
 * built. A store keeps what it holds while it is upgraded.
 */
export function holds(structure: SimStructure): boolean {
  return structure.state === 'active' || structure.state === 'upgrading';
}

/**
 * A Warden's structure with a role, whatever its state: built or not, standing
 * or in ruins. The one with the lowest id when they have more than one.
 */
export function structureWithRole(
  state: SimState,
  index: DataIndex,
  owner: number,
  role: StructureRole,
): SimStructure | undefined {
  for (const structure of state.structures) {
    if (structure.owner !== owner) continue;
    if (index.structure(structure.type)?.role === role) return structure;
  }
  return undefined;
}

/** True while a Warden has a structure with a role that stands and does its job. */
export function hasWorking(
  state: SimState,
  index: DataIndex,
  owner: number,
  role: StructureRole,
): boolean {
  for (const structure of state.structures) {
    if (structure.owner !== owner || !works(structure)) continue;
    if (index.structure(structure.type)?.role === role) return true;
  }
  return false;
}

/**
 * True for a trap. A trap is never harmed or aimed at: it waits, hidden, and
 * goes off. One that has gone off is `destroyed` until its Warden re-arms it,
 * and the Starheart does not rebuild it.
 */
export function isTrap(index: DataIndex, structure: SimStructure): boolean {
  return index.structure(structure.type)?.category === 'trap';
}

/**
 * True in a match that is played for Renown, where everything is paid for and
 * takes time. In the Proving ground and the campaign, building, upgrading and
 * training are free and done at once, and nothing is produced.
 */
export function hasEconomy(state: { readonly match: { readonly mode: MatchMode } }): boolean {
  return state.match.mode !== 'provingGround' && state.match.mode !== 'campaign';
}

/**
 * Says that routes on an island are out of date. Call it whenever a structure
 * there is placed, moved, destroyed or rebuilt, or crosses a quarter of its
 * hit points.
 */
export function touchRoutes(island: SimIsland | undefined): void {
  if (island !== undefined) island.navRevision += 1;
}

/** True when a unit belongs to the side that defends the island it stands on. */
export function defendsIsland(state: SimState, unit: SimUnit): boolean {
  if (unit.kind === 'defender' || unit.kind === 'allyDefender' || unit.kind === 'phantom') {
    return true;
  }
  if (unit.kind === 'raider') return false;
  // A Paragon defends at home and on a partner's island, and raids elsewhere.
  const host = state.players[unit.island];
  const owner = state.players[unit.owner];
  return host !== undefined && host.team === owner?.team;
}

/** True when a seat is on the side that defends an island: its owner, or the owner's partner. */
export function seatDefends(state: SimState, seat: number, island: number): boolean {
  const host = state.players[island];
  return host !== undefined && host.team === state.players[seat]?.team;
}

/** The army capacity of the squad a unit type can carry. Zero for one that carries none. */
export function carryRoomOf(def: UnitDef | undefined): number {
  for (const trait of def?.traits ?? []) {
    if (trait.kind === 'carriesSquad') return trait.capacity;
  }
  return 0;
}

/** True while a unit can be aimed at and hurt: alive, and not on its way over the rim. */
export function inTheFight(unit: SimUnit): boolean {
  return unit.hp > 0 && unit.state !== 'falling';
}

/** True when a deterministic campaign/match mutator is active in this match. */
export function hasMutator(
  state: { readonly mutators: readonly CampaignMutatorId[] },
  mutator: CampaignMutatorId,
): boolean {
  return state.mutators.includes(mutator);
}

/** Effective max HP of a structure at `level`, including active mutators (e.g. `reinforcedWalls`). */
export function structureMaxHp(state: SimState, def: StructureDef, level: number): number {
  const base = levelOf(def, level)?.hp ?? 1;
  if (def.category === 'wall' && hasMutator(state, 'reinforcedWalls')) {
    return Math.trunc((base * 1500) / 1000);
  }
  return base;
}
