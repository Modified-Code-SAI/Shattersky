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
  ticksFromMs,
  type MatchSetup,
  type PlayerCommand,
  type RejectReason,
  type SimEvent,
  type Simulation,
  type Snapshot,
  type WorldView,
} from '@shattersky/protocol';
import { applyCommand, checkCommand } from './commands.ts';
import type { Ctx } from './context.ts';
import { createState } from './create.ts';
import { hashState } from './hash.ts';
import { endRaid, settleRaids } from './raids.ts';
import type { SimState } from './state.ts';
import { advanceLandings, advanceProjectiles, advanceUnits } from './units.ts';

/** A full, separate copy of a piece of plain data. */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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

/** Moves the match clock: Founding, Open war, Starfall, the end. */
function advanceMatch(ctx: Ctx): void {
  const { state, events, index } = ctx;
  const match = state.match;

  for (const player of state.players) {
    if (player.shieldEndsTick !== null && state.tick >= player.shieldEndsTick) {
      player.shieldEndsTick = null;
    }
  }

  if (match.phaseEndsTick === null || state.tick < match.phaseEndsTick) return;
  const lengths = index.data.rules.match[match.length];
  if (match.phase === 'founding') {
    match.phase = 'openWar';
    match.phaseEndsTick = state.tick + ticksFromMs(lengths.openWarMs);
  } else if (match.phase === 'openWar') {
    match.phase = 'starfall';
    match.phaseEndsTick = state.tick + ticksFromMs(lengths.starfallMs);
    // Starfall has no shields.
    for (const player of state.players) player.shieldEndsTick = null;
  } else {
    match.phase = 'ended';
    match.phaseEndsTick = null;
    for (const raid of state.raids) {
      if (raid.phase !== 'ended') endRaid(ctx, raid, 'timeUp');
    }
  }
  events.push({ tick: state.tick, type: 'matchPhaseChanged', phase: match.phase });
}

class Sim implements Simulation {
  readonly #ctx: Ctx;

  constructor(state: SimState, data: GameData) {
    this.#ctx = { state, index: indexGameData(data), events: [] };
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
    state.tick += 1;

    // By seat, then in the order each seat sent them. The same on every machine.
    const ordered = [...commands].sort((a, b) => a.player - b.player || a.seq - b.seq);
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
      advanceMatch(ctx);
      advanceLandings(ctx);
      advanceProjectiles(ctx);
      advanceUnits(ctx);
      settleRaids(ctx);
    }
    return events;
  }

  check(command: PlayerCommand): RejectReason | null {
    if (!isEnvelope(command)) return 'malformed';
    return checkCommand(this.#ctx, command);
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
export function createSim(setup: MatchSetup, data: GameData = GAME_DATA): Simulation {
  assertValidGameData(data);
  return new Sim(createState(setup, indexGameData(data)), data);
}

/** Carries on from a snapshot. `data` must be the game data the snapshot was made with. */
export function restoreSim(snapshot: Snapshot, data: GameData = GAME_DATA): Simulation {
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
  // Refuses anything that is not plain whole-number data before it can run.
  hashState(state);
  return new Sim(state, data);
}
