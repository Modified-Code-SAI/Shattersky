/**
 * Helpers shared by the simulation's tests. Nothing in the game uses them.
 */
import {
  GAME_DATA,
  indexGameData,
  type GameData,
  type InvocationDef,
  type StructureDef,
  type UnitDef,
} from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type InvocationStockView,
  type LandSquadCommand,
  type MatchSetup,
  type PlayerCommand,
  type PlayerSetup,
  type ResearchLevelView,
  type ResourcesView,
  type SimEvent,
  type SimEventOf,
  type SimEventType,
  type Simulation,
  type SquadStockView,
  type StructureSetup,
  type UnitView,
  type Vec2,
} from '@shattersky/protocol';
import { newUnit, restHeightOf } from './bodies.ts';
import { defendsIsland, newCache, type Ctx } from './context.ts';
import { createState } from './create.ts';
import type { SimState, SimUnit } from './state.ts';

export const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

/** A level 1 structure with its near corner on a tile. */
export function at(type: string, tx: number, ty: number): StructureSetup {
  return { type, tile: { tx, ty }, facing: 0, level: 1 };
}

/** A ring of one structure type, one tile thick, around the tiles (x0, y0) to (x1, y1). */
export function ring(
  type: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): StructureSetup[] {
  const pieces: StructureSetup[] = [];
  for (let tx = x0 - 1; tx <= x1 + 1; tx++) {
    pieces.push(at(type, tx, y0 - 1), at(type, tx, y1 + 1));
  }
  for (let ty = y0; ty <= y1; ty++) {
    pieces.push(at(type, x0 - 1, ty), at(type, x1 + 1, ty));
  }
  return pieces;
}

/**
 * Seat 0 raids seat 1 from the first tick. Seat 1's stronghold is `layout`,
 * so its structures get the ids 1, 2, 3 and so on, in that order.
 */
export function raidSetup(
  layout: readonly StructureSetup[],
  squads: readonly SquadStockView[] = [{ unitType: 'kindling', count: 1 }],
  defenderResources: ResourcesView = NOTHING,
): MatchSetup {
  return {
    seed: 1,
    mode: 'provingGround',
    length: 'standard',
    players: [
      { team: 0, tier: 1, resources: NOTHING, layout: [], squads, paragon: null },
      { team: 1, tier: 1, resources: defenderResources, layout, squads: [], paragon: null },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/** What a test may say about one seat of a `duel`. Everything left out is empty. */
export interface SeatOptions {
  readonly tier?: number;
  readonly resources?: ResourcesView;
  readonly layout?: readonly StructureSetup[];
  readonly squads?: readonly SquadStockView[];
  readonly paragon?: string | null;
  readonly invocations?: readonly InvocationStockView[];
  readonly garrison?: readonly SquadStockView[];
  readonly carried?: readonly SquadStockView[];
  readonly research?: readonly ResearchLevelView[];
}

function seat(team: number, options: SeatOptions): PlayerSetup {
  return {
    team,
    tier: options.tier ?? 1,
    resources: options.resources ?? NOTHING,
    layout: options.layout ?? [],
    squads: options.squads ?? [],
    paragon: options.paragon ?? null,
    invocations: options.invocations ?? [],
    garrison: options.garrison ?? [],
    carried: options.carried ?? [],
    research: options.research ?? [],
  };
}

/**
 * Seat 0 raids seat 1 from the first tick, with whatever each seat is given.
 * Seat 1's structures get the ids 1, 2, 3 and so on, since seat 0 has none
 * unless it is given a layout of its own.
 */
export function duel(raider: SeatOptions, defender: SeatOptions): MatchSetup {
  return {
    seed: 1,
    mode: 'provingGround',
    length: 'standard',
    players: [seat(0, raider), seat(1, defender)],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/**
 * A quick match played for Renown, with whatever each seat is given: a duel
 * for two seats, a free-for-all for more. Everything costs what it costs and
 * takes the time it takes. Nobody is raiding yet, and the truce of the
 * Founding lasts 1200 ticks.
 */
export function matchOf(...seats: readonly SeatOptions[]): MatchSetup {
  return {
    seed: 1,
    mode: seats.length === 2 ? 'duel' : 'freeForAll',
    length: 'quick',
    players: seats.map((options, team) => seat(team, options)),
    openingRaids: [],
  };
}

/** A point, given in thousandths of a tile. */
export function spot(x: number, y: number): Vec2 {
  return { x: fixedFromMilli(x), y: fixedFromMilli(y) };
}

/** A seat's Paragon, while it stands on an island. */
export function paragonOf(sim: Simulation, owner: number): UnitView | undefined {
  return sim.world.units.find((unit) => unit.kind === 'paragon' && unit.owner === owner);
}

let seq = 0;
/** Wraps a command as the server would. */
export function from(player: number, command: Command): PlayerCommand {
  seq += 1;
  return { player, seq, command };
}

/** A landing order. Positions are in thousandths of a tile. */
export function land(
  unitType: string,
  x: number,
  y: number,
  structure: number | null = null,
): LandSquadCommand {
  return {
    type: 'landSquad',
    unitType,
    at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
    firstTarget: structure === null ? null : { kind: 'structure', structure },
  };
}

/** Runs until the first raid ends, or for `limit` ticks. Returns every event. */
export function runRaid(
  sim: Simulation,
  first: readonly PlayerCommand[],
  limit = 4000,
): SimEvent[] {
  const events = [...sim.step(first)];
  while (sim.world.raids[0]?.phase !== 'ended' && sim.world.tick < limit) {
    events.push(...sim.step([]));
  }
  return events;
}

/** Runs a number of ticks with no commands. Returns every event. */
export function runTicks(sim: Simulation, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step([]));
  return events;
}

export function ofType<T extends SimEventType>(
  events: readonly SimEvent[],
  type: T,
): SimEventOf<T>[] {
  return events.filter((event): event is SimEventOf<T> => event.type === type);
}

/**
 * The simulation's own state, open for a test to rearrange. `world` is that
 * same object, only typed as read-only.
 */
export function stateOf(sim: Simulation): SimState {
  return sim.world as unknown as SimState;
}

/**
 * The game data with some structures, units and Invocations changed. Each
 * change is merged over the original.
 */
export function dataWith(changes: {
  readonly structures?: Readonly<Record<string, Partial<StructureDef>>>;
  readonly units?: Readonly<Record<string, Partial<UnitDef>>>;
  readonly invocations?: Readonly<Record<string, Partial<InvocationDef>>>;
}): GameData {
  return {
    ...GAME_DATA,
    structures: GAME_DATA.structures.map((def) => ({ ...def, ...changes.structures?.[def.id] })),
    units: GAME_DATA.units.map((def) => ({ ...def, ...changes.units?.[def.id] })),
    invocations: GAME_DATA.invocations.map((def) => ({
      ...def,
      ...changes.invocations?.[def.id],
    })),
  };
}

/**
 * The game data with every Sigil earning Renown, however few buildings the
 * stronghold has: for a test of Renown on a stronghold of two or three
 * structures, which the rules would count as barely built.
 */
export const EVERY_SIGIL_PAYS: GameData = {
  ...GAME_DATA,
  rules: { ...GAME_DATA.rules, renown: { ...GAME_DATA.rules.renown, builtUpPermille: 0 } },
};

/** What the rules work with, for a test that calls one of them directly. */
export function ctxFor(setup: MatchSetup, data: GameData = GAME_DATA): Ctx {
  const index = indexGameData(data);
  return {
    state: createState(setup, index),
    index,
    events: [],
    cache: newCache(),
    unitsOn: [],
    raidersOn: [],
    structuresOn: [],
    unitsLeft: false,
  };
}

/** A raider of seat 0 standing on seat 1's island, for a test that needs one in the state. */
export function raiderAt(ctx: Ctx, type: string, x: number, y: number): SimUnit {
  const unit = newUnit(ctx.state, {
    kind: 'raider',
    type,
    level: 1,
    owner: 0,
    island: 1,
    squad: 0,
    x: fixedFromMilli(x),
    y: fixedFromMilli(y),
    height: restHeightOf(ctx.index.unit(type)),
    facing: 0,
    hp: ctx.index.unit(type)?.levels[0]?.hp ?? 1,
  });
  unit.attackReadyTick = 0;
  ctx.state.units.push(unit);
  return unit;
}

/** The same, put straight into a running simulation. */
export function raiderIn(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  return raiderAt({ state, index: indexGameData(GAME_DATA) } as Ctx, type, x, y);
}

/** Sorts the units by island, as the simulation does at the start of each tick's fighting. */
export function gather(ctx: Ctx): void {
  ctx.unitsOn = ctx.state.islands.map((island) =>
    ctx.state.units.filter((unit) => unit.island === island.id),
  );
  ctx.raidersOn = ctx.state.islands.map((island) =>
    ctx.state.units.filter((unit) => unit.island === island.id && !defendsIsland(ctx.state, unit)),
  );
}
