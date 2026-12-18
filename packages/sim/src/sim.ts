/**
 * The simulation: the one implementation of `Simulation` from
 * `@shattersky/protocol`.
 *
 * It runs in fixed steps of one tick, 20 a second. It has no graphics and no
 * networking, never looks at a clock, and takes every random number from its
 * own seeded generator. So the same setup and the same commands always give
 * the same result, on every machine.
 */
import { GAME_DATA, assertValidGameData, indexGameData, type GameData } from '@shattersky/data';
import {
  COMMAND_TYPES,
  PROTOCOL_VERSION,
  matchTimingsFor,
  ticksFromMs,
  type MatchEndReason,
  type MatchSetup,
  type PlayerCommand,
  type RejectReason,
  type SimEvent,
  type Simulation,
  type Snapshot,
  type WorldView,
} from '@shattersky/protocol';
import { advanceArmy } from './army.ts';
import { advanceBossTitans } from './bosses.ts';
import { advanceTopples } from './combat.ts';
import { applyCommand, checkCommand } from './commands.ts';
import { defendsIsland, newCache, type Ctx } from './context.ts';
import { createState, teamRenown } from './create.ts';
import { advanceDefenses } from './defenses.ts';
import { advanceEconomy } from './economy.ts';
import { advanceEngagement } from './engagement.ts';
import { advanceForges } from './forge.ts';
import { advanceGarrisons } from './garrison.ts';
import { hashState } from './hash.ts';
import { advanceBiomeHazards } from './hazards.ts';
import { advanceParagons } from './paragons.ts';
import { advancePhysics } from './physics.ts';
import { advanceZones } from './powers.ts';
import { advanceProjectiles, aimProjectiles } from './projectiles.ts';
import { endRaid, settleRaids } from './raids.ts';
import { advanceResearch } from './research.ts';
import type { SimState, SimStructure, SimUnit } from './state.ts';
import { advanceTeamBond } from './team.ts';
import { advanceTraps } from './traps.ts';
import { advanceLandings, advanceUnits } from './units.ts';
import { advanceHighWinds } from './wind.ts';
import { advanceWorldEvents } from './world-events.ts';

/** A full, separate copy of a piece of plain data. */
function clone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item: unknown) => clone(item)) as unknown as T;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    out[key] = clone(record[key]);
  }
  return out as T;
}

/** True when a command has a whole-number seat and count, and a type the game knows. */
function isEnvelope(command: PlayerCommand): boolean {
  return (
    Number.isSafeInteger(command.player) &&
    Number.isSafeInteger(command.seq) &&
    typeof command.command === 'object' &&
    command.command !== null &&
    (COMMAND_TYPES as readonly string[]).includes(command.command.type)
  );
}

/** Ends the match cleanly, closes any open raids, and records why it ended. */
function endMatch(ctx: Ctx, reason: MatchEndReason): void {
  const { state, events } = ctx;
  if (state.match.phase === 'ended') return;
  state.match.phase = 'ended';
  state.match.phaseEndsTick = null;
  state.match.endReason = reason;
  for (const raid of state.raids) {
    if (raid.phase !== 'ended') endRaid(ctx, raid, 'timeUp');
  }
  events.push({ tick: state.tick, type: 'matchPhaseChanged', phase: 'ended' });
}

/** Ends the match immediately when any player or team reaches the Renown victory target. */
function checkRenownVictory(ctx: Ctx): void {
  const { state } = ctx;
  const target = state.match.renownTarget;
  if (state.match.phase === 'ended' || target === null) return;
  const checked = new Set<number>();
  for (const player of state.players) {
    if (checked.has(player.team)) continue;
    checked.add(player.team);
    if (teamRenown(state, player.team) >= target) {
      endMatch(ctx, 'renownTarget');
      return;
    }
  }
}

/** Moves the match clock: Founding, Open war, Starfall, the end. Returns true if the match ended. */
function advanceMatch(ctx: Ctx): boolean {
  const { state, events, index } = ctx;
  const match = state.match;

  for (const player of state.players) {
    if (player.shieldEndsTick !== null && state.tick >= player.shieldEndsTick) {
      player.shieldEndsTick = null;
    }
  }

  if (match.phaseEndsTick === null || state.tick < match.phaseEndsTick) return false;
  const lengths =
    match.durationMs !== null
      ? matchTimingsFor(match.length, match.durationMs)
      : index.data.rules.match[match.length];
  if (match.phase === 'founding') {
    match.phase = 'openWar';
    match.phaseEndsTick = state.tick + ticksFromMs(lengths.openWarMs);
  } else if (match.phase === 'openWar') {
    match.phase = 'starfall';
    match.phaseEndsTick = state.tick + ticksFromMs(lengths.starfallMs);
    // Starfall has no shields.
    for (const player of state.players) player.shieldEndsTick = null;
  } else {
    endMatch(ctx, 'timeUp');
    return true;
  }
  events.push({ tick: state.tick, type: 'matchPhaseChanged', phase: match.phase });
  return false;
}

/** Sorts the units and structures by the island they stand on, for the rules that look around them. */
function gatherUnits(ctx: Ctx): void {
  const { state } = ctx;
  const unitsByIsland: SimUnit[][] = state.islands.map(() => []);
  const raidersByIsland: SimUnit[][] = state.islands.map(() => []);
  for (const unit of state.units) {
    unitsByIsland[unit.island]?.push(unit);
    if (!defendsIsland(state, unit)) raidersByIsland[unit.island]?.push(unit);
  }
  ctx.unitsOn = unitsByIsland;
  ctx.raidersOn = raidersByIsland;

  const structuresByIsland: SimStructure[][] = state.islands.map(() => []);
  for (const structure of state.structures) structuresByIsland[structure.island]?.push(structure);
  ctx.structuresOn = structuresByIsland;
}

/** Units that left the fight this tick leave the list, all at once. */
function sweepUnits(ctx: Ctx): void {
  if (!ctx.unitsLeft) return;
  ctx.unitsLeft = false;
  ctx.state.units = ctx.state.units.filter((unit) => unit.hp > 0);
}

/** Options for tools and tests. The game itself passes none. */
export interface SimOptions {
  /**
   * False makes the simulation work out every route afresh instead of keeping
   * route maps between ticks. Much slower, and the result must be exactly the
   * same: a test uses it to prove that.
   */
  readonly keepRoutes?: boolean;
}

class Sim implements Simulation {
  readonly #ctx: Ctx;

  constructor(state: SimState, data: GameData, options: SimOptions) {
    this.#ctx = {
      state,
      index: indexGameData(data),
      events: [],
      cache: newCache(options.keepRoutes ?? true),
      unitsOn: [],
      raidersOn: [],
      structuresOn: [],
      unitsLeft: false,
    };
  }

  get world(): WorldView {
    return this.#ctx.state;
  }

  step(commands: readonly PlayerCommand[]): readonly SimEvent[] {
    const ctx = this.#ctx;
    const state = ctx.state;
    for (const command of commands) {
      if (!isEnvelope(command)) {
        // The server builds the envelope, so a broken one is a bug, not a bad player.
        throw new TypeError('A command needs a whole-number player and seq, and a known type.');
      }
    }

    const events: SimEvent[] = [];
    ctx.events = events;
    // Clear previous tick's per-island indices before commands or economy can
    // read structuresOnIsland() and stamp stale synergies onto a new navRevision.
    ctx.unitsOn = [];
    ctx.raidersOn = [];
    ctx.structuresOn = [];
    state.tick += 1;

    // By seat, then in the order each seat sent them. The same on every machine.
    const ordered =
      commands.length <= 1
        ? commands
        : [...commands].sort((a, b) => a.player - b.player || a.seq - b.seq);
    for (const command of ordered) {
      const reason = checkCommand(ctx, command);
      if (reason === null) {
        applyCommand(ctx, command);
      } else {
        events.push({
          tick: state.tick,
          type: 'commandRejected',
          player: command.player,
          seq: command.seq,
          command: command.command.type,
          reason,
        });
      }
    }

    if (state.match.phase !== 'ended') {
      if (advanceMatch(ctx)) return events;
      advanceEconomy(ctx);
      advanceArmy(ctx);
      advanceForges(ctx);
      advanceResearch(ctx);
      advanceParagons(ctx);
      advanceLandings(ctx);
      // Before the units are sorted, so that squads that come out fight this tick.
      advanceGarrisons(ctx);
      gatherUnits(ctx);
      advanceTeamBond(ctx);
      // Harm first, so that what happens next sees who is still standing.
      advanceProjectiles(ctx);
      advanceTopples(ctx);
      advanceZones(ctx);
      advanceBiomeHazards(ctx);
      advanceHighWinds(ctx);
      advanceTraps(ctx);
      advanceDefenses(ctx);
      advanceBossTitans(ctx);
      advanceUnits(ctx);
      advancePhysics(ctx);
      aimProjectiles(ctx);
      sweepUnits(ctx);
      settleRaids(ctx);
      advanceEngagement(ctx);
      advanceWorldEvents(ctx);
      checkRenownVictory(ctx);
    }
    return events;
  }

  check(command: PlayerCommand): RejectReason | null {
    if (!isEnvelope(command)) return 'malformed';
    // A command that is sent now runs on the coming tick, and `step` counts
    // that tick before it looks at the command. So the question is asked as of
    // the coming tick: a wait that ends on it is over.
    const state = this.#ctx.state;
    state.tick += 1;
    try {
      return checkCommand(this.#ctx, command);
    } finally {
      state.tick -= 1;
    }
  }

  checksum(): number {
    return hashState(this.#ctx.state);
  }

  snapshot(): Snapshot {
    const { state, index } = this.#ctx;
    return {
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: index.data.contentVersion,
      tick: state.tick,
      state: clone(state),
    };
  }
}

/**
 * Starts a match. `data` defaults to the game's own content; tests and the
 * balance tools may pass their own.
 */
export function createSim(
  setup: MatchSetup,
  data: GameData = GAME_DATA,
  options: SimOptions = {},
): Simulation {
  assertValidGameData(data);
  return new Sim(createState(setup, indexGameData(data)), data, options);
}

/** Carries on from a snapshot. `data` must be the game data the snapshot was made with. */
export function restoreSim(
  snapshot: Snapshot,
  data: GameData = GAME_DATA,
  options: SimOptions = {},
): Simulation {
  if (snapshot.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(
      `Snapshot is from protocol version ${snapshot.protocolVersion}, this build is ${PROTOCOL_VERSION}`,
    );
  }
  if (snapshot.contentVersion !== data.contentVersion) {
    throw new Error(
      `Snapshot is from content version ${snapshot.contentVersion}, this data is ${data.contentVersion}`,
    );
  }
  assertValidGameData(data);
  const state = clone(snapshot.state) as SimState;
  if (snapshot.tick !== state.tick) {
    throw new Error(`Snapshot tick ${snapshot.tick} does not match state tick ${state.tick}`);
  }
  // Refuses anything that is not plain whole-number data before it can run.
  hashState(state);
  return new Sim(state, data, options);
}
