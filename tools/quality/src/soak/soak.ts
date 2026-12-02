/**
 * The determinism soak.
 *
 * It plays many raids, each fed random and hostile commands, and checks the
 * promises multiplayer rests on:
 *
 * - Nothing a player sends can make the simulation fall over.
 * - The same commands replayed from the start give the same checksums all the
 *   way through. That is what makes replays and lockstep work.
 * - A simulation restored from a snapshot carries on exactly as the original
 *   does. That is what lets a player rejoin a match.
 * - `check` tells the truth about what `step` then does, and changes nothing.
 * - The state stays plain whole-number data, with every list in id order.
 *
 * The run ends in one number, the digest, which sums up every checksum of
 * every raid. Two machines that get the same digest played every raid
 * identically. The nightly run compares digests between different processors,
 * operating systems and browsers.
 *
 * Nothing here uses Node or the browser, so the same code runs in both.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  PROTOCOL_VERSION,
  type MatchSetup,
  type PlayerCommand,
  type SimEvent,
  type Simulation,
  type Snapshot,
  type WorldView,
} from '@shattersky/protocol';
import { createSim, hashState, restoreSim } from '@shattersky/sim';
import { createCommandSource, DEFAULT_SOURCE } from './commands.ts';
import { createDice, fold } from './dice.ts';
import { scenarioFor, type Scenario } from './scenarios.ts';

export interface SoakOptions {
  /** The first raid's seed. Each raid after it uses the next number. */
  readonly firstSeed: number;
  /** How many raids to play. */
  readonly raids: number;
}

export interface SoakFailure {
  readonly scenario: string;
  readonly seed: number;
  readonly tick: number;
  readonly what: string;
}

export interface SoakReport {
  readonly firstSeed: number;
  readonly raids: number;
  readonly protocolVersion: number;
  readonly contentVersion: number;
  /** Sums up every checksum of every raid. Compare it between machines. */
  readonly digest: number;
  /** Ticks played, counting the first play of each raid only. */
  readonly ticks: number;
  readonly commands: number;
  readonly accepted: number;
  /** How many commands were refused, by reason. */
  readonly refused: Readonly<Record<string, number>>;
  /** How many events of each kind the raids produced. */
  readonly events: Readonly<Record<string, number>>;
  /** How the raids ended, by reason. Shows the soak reaches the end of a raid. */
  readonly endings: Readonly<Record<string, number>>;
  /**
   * How many units were lost, by cause. Tells one that fell past the rim or
   * was crushed under a falling structure from one that was slain: all are
   * one kind of event.
   */
  readonly losses: Readonly<Record<string, number>>;
  /** How many traps went off, by structure type. */
  readonly sprung: Readonly<Record<string, number>>;
  /**
   * How many squads landed, by unit type, Paragons among them. Shows which
   * units the raids had in them: a unit with a rule of its own has no event
   * that says so when the rule is about how it moves.
   */
  readonly landed: Readonly<Record<string, number>>;
  /**
   * How many shots were let fly, by the name of what they look like. Shows
   * that a defense with a shot of its own found something to shoot at: a
   * Stormpiercer has nothing to do in a raid with no flyer in it.
   */
  readonly shots: Readonly<Record<string, number>>;
  /**
   * How many attacks that are a cone struck, by the name of what they look
   * like. Tells a Skywhale's breath from a Gale Horn's wind and a Shard
   * Scatterer's burst, which are one kind of event.
   */
  readonly cones: Readonly<Record<string, number>>;
  /**
   * How many attacks that are a chain struck, by the name of what they look
   * like. Tells an Ambush Coil's lightning from a Prism Tower's beam.
   */
  readonly chains: Readonly<Record<string, number>>;
  /** How many Invocations were cast, by Invocation. */
  readonly casts: Readonly<Record<string, number>>;
  /** How many Paragon powers were begun, by power. */
  readonly powers: Readonly<Record<string, number>>;
  /**
   * How many times a Paragon streaked from one spot to another, by the power
   * that carried it: each Lightning Dash, and each leap of a Tempest Run.
   */
  readonly dashes: Readonly<Record<string, number>>;
  /**
   * How many waves went out from a structure, by the name of what they look
   * like. Tells a Repulsor Pylon's wave from a Starheart's pulse.
   */
  readonly pulses: Readonly<Record<string, number>>;
  readonly failureCount: number;
  /** The first few failures, each with the seed that brings it back. */
  readonly failures: readonly SoakFailure[];
}

/**
 * Where the soak gets its simulations from. It is always the real one, except
 * in the soak's own tests, which hand it a broken one to prove that the soak
 * notices.
 */
export interface SoakEngine {
  /** The game data is the game's own, or the match's own where it brings one. */
  create(setup: MatchSetup, data: GameData): Simulation;
  restore(snapshot: Snapshot, data: GameData): Simulation;
}

const REAL_ENGINE: SoakEngine = {
  create: (setup, data) => createSim(setup, data),
  restore: (snapshot, data) => restoreSim(snapshot, data),
};

// ---------------------------------------------------------------------------
// Checks on one moment of one raid
// ---------------------------------------------------------------------------

class Wrong extends Error {}

/**
 * How often the plays compare checksums, in ticks. A simulation that has
 * drifted stays drifted, so nothing is missed by not looking on every tick.
 * It only makes the tick in a failure report a little late.
 */
const COMPARE_EVERY = 8;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function checkOrder(world: WorldView): void {
  const lists = {
    structures: world.structures,
    units: world.units,
    landings: world.landings,
    projectiles: world.projectiles,
    zones: world.zones,
    skyDrops: world.skyDrops,
    raids: world.raids,
  };
  for (const [name, list] of Object.entries(lists)) {
    for (let i = 1; i < list.length; i++) {
      const here = list[i]?.id ?? 0;
      const before = list[i - 1]?.id ?? 0;
      if (here <= before) throw new Wrong(`${name} is out of id order at position ${i}`);
    }
  }
  world.players.forEach((player, seat) => {
    if (player.id !== seat) throw new Wrong(`players is out of seat order at position ${seat}`);
  });
}

/** The state must survive a trip through JSON unchanged, as a save or a snapshot would. */
function checkPlain(sim: Simulation): void {
  const copy: unknown = JSON.parse(JSON.stringify(sim.world));
  if (hashState(copy) !== sim.checksum()) {
    throw new Wrong('the state changes when it is saved as JSON and read back');
  }
}

function describe(error: unknown): string {
  if (error instanceof Wrong) return error.message;
  if (error instanceof Error) return `threw ${error.name}: ${error.message}`;
  return `threw ${String(error)}`;
}

// ---------------------------------------------------------------------------
// One raid
// ---------------------------------------------------------------------------

interface Tally {
  ticks: number;
  commands: number;
  accepted: number;
  refused: Map<string, number>;
  events: Map<string, number>;
  endings: Map<string, number>;
  losses: Map<string, number>;
  sprung: Map<string, number>;
  landed: Map<string, number>;
  shots: Map<string, number>;
  cones: Map<string, number>;
  chains: Map<string, number>;
  casts: Map<string, number>;
  powers: Map<string, number>;
  dashes: Map<string, number>;
  pulses: Map<string, number>;
}

function count(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Plays one raid three ways and returns its digest. Throws `Wrong` at the first broken promise. */
function playRaid(
  engine: SoakEngine,
  scenario: Scenario,
  seed: number,
  tally: Tally,
  at: { tick: number },
): number {
  // The setup and the commands come from separate dice, so that the same
  // setup can be built again for the replay.
  const setupSeed = fold(seed, 0x5e7);
  const dice = createDice(fold(seed, 0xc0de));
  const source = createCommandSource(
    dice,
    scenario.lean,
    scenario.aimAtUnits === true ? { ...DEFAULT_SOURCE, aimAtUnits: true } : DEFAULT_SOURCE,
  );
  const branchTick = 1 + dice.below(scenario.ticks - 1);
  const data = scenario.data ?? GAME_DATA;

  // First play: make up the commands as the raid goes, and write them down.
  const live = engine.create(scenario.setup(seed, createDice(setupSeed)), data);
  const script: PlayerCommand[][] = [];
  const checksums: number[] = [];
  let digest = fold(seed, live.checksum());

  for (let tick = 1; tick <= scenario.ticks; tick++) {
    at.tick = tick;
    const commands = source.next(live.world);
    script.push(commands);

    // `check` must agree with what `step` does next, and must change nothing.
    let verdict: string | null | undefined;
    if (commands.length === 1 && commands[0] !== undefined) {
      const before = live.checksum();
      verdict = live.check(clone(commands[0]));
      if (live.checksum() !== before) throw new Wrong('check changed the state');
    }

    const events: readonly SimEvent[] = live.step(commands.map(clone));
    if (events.length > 0) digest = fold(digest, hashState(events));
    if (tick % COMPARE_EVERY === 0 || tick === scenario.ticks) {
      const checksum = live.checksum();
      checksums.push(checksum);
      digest = fold(digest, checksum);
    }

    tally.ticks += 1;
    tally.commands += commands.length;
    let refusedNow = 0;
    for (const event of events) {
      count(tally.events, event.type);
      if (event.type === 'commandRejected') {
        refusedNow += 1;
        count(tally.refused, event.reason);
        if (verdict !== undefined && verdict !== event.reason) {
          throw new Wrong(
            `check said ${verdict ?? 'the command was fine'} but step refused it as ${event.reason}`,
          );
        }
      } else if (event.type === 'unitDied') {
        count(tally.losses, event.cause);
      } else if (event.type === 'trapSprung') {
        count(tally.sprung, event.structureType);
      } else if (event.type === 'raidEnded') {
        count(tally.endings, event.reason);
      } else if (event.type === 'squadLanded') {
        count(tally.landed, event.unitType);
      } else if (event.type === 'projectileFired') {
        count(tally.shots, event.visual);
      } else if (event.type === 'coneStruck') {
        count(tally.cones, event.visual);
      } else if (event.type === 'chainStruck') {
        count(tally.chains, event.visual);
      } else if (event.type === 'invocationCast') {
        count(tally.casts, event.invocation);
      } else if (event.type === 'paragonPowerUsed') {
        count(tally.powers, event.power);
      } else if (event.type === 'paragonDashed') {
        count(tally.dashes, event.power);
      } else if (event.type === 'pulseStruck') {
        count(tally.pulses, event.visual);
      }
    }
    tally.accepted += commands.length - refusedNow;
    if (typeof verdict === 'string' && refusedNow === 0) {
      throw new Wrong(`check refused the command as ${verdict} but step carried it out`);
    }

    if (tick % 16 === 0) checkOrder(live.world);
    if (tick === branchTick || tick === scenario.ticks) checkPlain(live);
  }

  // Second play: the same commands again, from the start. From one tick on, a
  // third simulation restored from a snapshot plays alongside.
  const replay = engine.create(scenario.setup(seed, createDice(setupSeed)), data);
  let restored: Simulation | null = null;
  let compared = 0;
  for (let tick = 1; tick <= scenario.ticks; tick++) {
    at.tick = tick;
    const commands = script[tick - 1] ?? [];
    replay.step(commands.map(clone));
    restored?.step(commands.map(clone));
    if (tick % COMPARE_EVERY === 0 || tick === scenario.ticks) {
      const expected = checksums[compared];
      compared += 1;
      if (replay.checksum() !== expected) throw new Wrong('the replay gave a different checksum');
      if (restored !== null && restored.checksum() !== expected) {
        throw new Wrong(`the simulation restored at tick ${branchTick} gave a different checksum`);
      }
    }
    if (tick === branchTick) {
      // Through JSON and back, as it would travel to a player who rejoins.
      const snapshot = JSON.parse(JSON.stringify(replay.snapshot())) as Snapshot;
      restored = engine.restore(snapshot, data);
      if (restored.checksum() !== replay.checksum()) throw new Wrong('the snapshot does not match');
    }
  }
  return digest;
}

// ---------------------------------------------------------------------------
// The whole run
// ---------------------------------------------------------------------------

function sorted(map: Map<string, number>): Record<string, number> {
  const record: Record<string, number> = {};
  for (const key of [...map.keys()].sort()) record[key] = map.get(key) ?? 0;
  return record;
}

const KEPT_FAILURES = 20;

export function runSoak(options: SoakOptions, engine: SoakEngine = REAL_ENGINE): SoakReport {
  const tally: Tally = {
    ticks: 0,
    commands: 0,
    accepted: 0,
    refused: new Map(),
    events: new Map(),
    endings: new Map(),
    losses: new Map(),
    sprung: new Map(),
    landed: new Map(),
    shots: new Map(),
    cones: new Map(),
    chains: new Map(),
    casts: new Map(),
    powers: new Map(),
    dashes: new Map(),
    pulses: new Map(),
  };
  const failures: SoakFailure[] = [];
  let failureCount = 0;
  let digest = fold(PROTOCOL_VERSION, GAME_DATA.contentVersion);

  for (let i = 0; i < options.raids; i++) {
    const seed = (options.firstSeed + i) >>> 0;
    const scenario = scenarioFor(seed);
    const at = { tick: 0 };
    try {
      digest = fold(digest, playRaid(engine, scenario, seed, tally, at));
    } catch (error) {
      failureCount += 1;
      // A failed raid still marks the digest, so two machines cannot agree by accident.
      digest = fold(digest, 0xdead0000 + at.tick);
      if (failures.length < KEPT_FAILURES) {
        failures.push({ scenario: scenario.name, seed, tick: at.tick, what: describe(error) });
      }
    }
  }

  return {
    firstSeed: options.firstSeed,
    raids: options.raids,
    protocolVersion: PROTOCOL_VERSION,
    contentVersion: GAME_DATA.contentVersion,
    digest,
    ticks: tally.ticks,
    commands: tally.commands,
    accepted: tally.accepted,
    refused: sorted(tally.refused),
    events: sorted(tally.events),
    endings: sorted(tally.endings),
    losses: sorted(tally.losses),
    sprung: sorted(tally.sprung),
    landed: sorted(tally.landed),
    shots: sorted(tally.shots),
    cones: sorted(tally.cones),
    chains: sorted(tally.chains),
    casts: sorted(tally.casts),
    powers: sorted(tally.powers),
    dashes: sorted(tally.dashes),
    pulses: sorted(tally.pulses),
    failureCount,
    failures,
  };
}
