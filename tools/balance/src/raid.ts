/**
 * Runs a raid with no graphics and reports what happened.
 *
 * The report is plain data and depends only on the setup, the script and the
 * game data. The same three always give the same report, on any machine.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  TICK_RATE,
  type MatchSetup,
  type PlayerCommand,
  type RaidEndReason,
  type ResourcesView,
  type Sigil,
  type SimEvent,
  type Simulation,
  type UnitDeathCause,
} from '@shattersky/protocol';
import { commandsForTick, createSim, type TimedCommand } from '@shattersky/sim';

/** What to run. */
export interface RaidRun {
  readonly setup: MatchSetup;
  /** The commands of every seat, with the ticks they run on. */
  readonly script: readonly TimedCommand[];
  /**
   * Called before every tick with the simulation as it stands. What it
   * returns runs on that tick, along with the script's commands. This is how
   * a bot plays a raid: it looks, then it sends its commands.
   */
  readonly drive?: (sim: Simulation) => readonly PlayerCommand[];
  /** The game data to play with. Defaults to the game's own. */
  readonly data?: GameData;
  /** Stops a raid that never ends. Defaults to five minutes of game time. */
  readonly maxTicks?: number;
  /** Called after every tick with that tick's events, for a tool that wants to watch. */
  readonly onTick?: (sim: Simulation, events: readonly SimEvent[]) => void;
}

/** One line of the story of a raid. */
export interface RaidMoment {
  readonly tick: number;
  readonly text: string;
}

/** What happened in the first raid of a run. */
export interface RaidReport {
  readonly ticks: number;
  readonly seconds: number;
  /** The checksum of the whole state after the last tick. */
  readonly checksum: number;
  /** False when the run hit `maxTicks` with the raid still going. */
  readonly ended: boolean;
  readonly endReason: RaidEndReason | null;
  readonly sigils: readonly Sigil[];
  /** The tick each Sigil was earned on. */
  readonly sigilTicks: Readonly<Partial<Record<Sigil, number>>>;
  readonly destroyed: number;
  readonly destructible: number;
  /** Destruction in thousandths: 1000 is everything that counts. */
  readonly destructionPermille: number;
  readonly loot: ResourcesView;
  /** Squads landed, by unit type. */
  readonly squadsLanded: Readonly<Record<string, number>>;
  readonly unitsLanded: number;
  /** Raiders that left the fight, by how: slain, fell, crushed or retreated. */
  readonly unitsLost: Readonly<Record<UnitDeathCause, number>>;
  /**
   * Units that defended the island and left the fight, by how: a Paragon at
   * home, or squads from a Garrison Hall. Those that outlive the raid go back
   * inside, which counts as `retreated`.
   */
  readonly guardsLost: Readonly<Record<UnitDeathCause, number>>;
  /** Structures that fell, in order, with the tick each fell on. */
  readonly structuresDestroyed: readonly { readonly tick: number; readonly type: string }[];
  /** Commands the simulation refused. A script with any of these has a mistake in it. */
  readonly rejected: readonly {
    readonly tick: number;
    readonly command: string;
    readonly reason: string;
  }[];
  /** How many events of each type there were. */
  readonly eventCounts: Readonly<Record<string, number>>;
  /** The raid as a list of plain sentences. */
  readonly story: readonly RaidMoment[];
}

function describe(event: SimEvent, paragons: ReadonlySet<string>): string | null {
  switch (event.type) {
    case 'commandRejected':
      return `seat ${event.player}: ${event.command} refused (${event.reason})`;
    case 'squadLanded':
      return paragons.has(event.unitType)
        ? `Paragon ${event.unitType} landed`
        : `${event.unitType} squad landed (${event.units.length})`;
    case 'paragonPowerUsed':
      return `seat ${event.player}: ${event.paragon} uses ${event.power}`;
    case 'invocationCast':
      return `seat ${event.player}: casts ${event.invocation}`;
    case 'wardenPowerUsed':
      return `seat ${event.player}: Warden power ${event.power}`;
    case 'paragonRevived':
      return `seat ${event.player}: ${event.paragon} is back on its feet`;
    case 'structureDestroyed':
      return event.toppleDirection === null
        ? `${event.structureType} destroyed`
        : `${event.structureType} destroyed, and topples`;
    case 'lootTaken':
      return `loot taken: ${event.amount} ${event.resource}`;
    case 'sigilEarned':
      return `Sigil earned: ${event.sigil}`;
    case 'squadsReturned':
      return `seat ${event.player}: ${event.count} ${event.unitType} ${event.count === 1 ? 'squad flies' : 'squads fly'} home`;
    case 'raidEnded':
      return `raid ended (${event.reason}) with ${event.sigils.length} Sigils`;
    default:
      return null;
  }
}

/** Runs a raid from start to finish and reports on it. */
export function runRaid(run: RaidRun): RaidReport {
  const steps = stepRaid(run, Infinity);
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/**
 * Runs a raid a few ticks at a time: it stops after every `ticksAStep` ticks,
 * and gives its report when the raid is over. For whoever must not keep the
 * game waiting while a whole raid is played, such as a bot that thinks during
 * a live match.
 */
export function* stepRaid(run: RaidRun, ticksAStep: number): Generator<void, RaidReport, void> {
  const data = run.data ?? GAME_DATA;
  const sim = createSim(run.setup, data);
  const paragons = new Set(data.paragons.map((def) => def.id));
  const maxTicks = run.maxTicks ?? 5 * 60 * TICK_RATE;
  const eventCounts: Record<string, number> = {};
  const squadsLanded: Record<string, number> = {};
  const unitsLost: Record<UnitDeathCause, number> = {
    slain: 0,
    fell: 0,
    crushed: 0,
    retreated: 0,
    faded: 0,
  };
  const guardsLost: Record<UnitDeathCause, number> = {
    slain: 0,
    fell: 0,
    crushed: 0,
    retreated: 0,
    faded: 0,
  };
  /** Everything that landed is a raider. What defends the island was there already. */
  const raiders = new Set<number>();
  const sigilTicks: Partial<Record<Sigil, number>> = {};
  const structuresDestroyed: { tick: number; type: string }[] = [];
  const rejected: { tick: number; command: string; reason: string }[] = [];
  const story: RaidMoment[] = [];
  let unitsLanded = 0;
  let died = 0;
  let diedTick = 0;
  let sinceStop = 0;

  /** Deaths are told in one line for each tick, or a rout would fill the page. */
  const tellDeaths = (): void => {
    if (died > 0)
      story.push({ tick: diedTick, text: died === 1 ? '1 unit lost' : `${died} units lost` });
    died = 0;
  };

  while (sim.world.tick < maxTicks && sim.world.raids.some((raid) => raid.phase !== 'ended')) {
    const commands = commandsForTick(run.script, sim.world.tick + 1);
    if (run.drive !== undefined) commands.push(...run.drive(sim));
    const events = sim.step(commands);
    for (const event of events) {
      eventCounts[event.type] = (eventCounts[event.type] ?? 0) + 1;
      if (event.type === 'unitDied') {
        const raider = raiders.has(event.unit);
        (raider ? unitsLost : guardsLost)[event.cause] += 1;
        if (paragons.has(event.unitType)) {
          tellDeaths();
          story.push({ tick: event.tick, text: `Paragon ${event.unitType} lost (${event.cause})` });
        } else if (raider && event.cause !== 'retreated') {
          if (died > 0 && diedTick !== event.tick) tellDeaths();
          died += 1;
          diedTick = event.tick;
        }
        continue;
      }
      if (event.type === 'squadLanded') {
        squadsLanded[event.unitType] = (squadsLanded[event.unitType] ?? 0) + 1;
        unitsLanded += event.units.length;
        for (const unit of event.units) raiders.add(unit);
      } else if (event.type === 'structureDestroyed') {
        structuresDestroyed.push({ tick: event.tick, type: event.structureType });
      } else if (event.type === 'sigilEarned') {
        sigilTicks[event.sigil] = event.tick;
      } else if (event.type === 'commandRejected') {
        rejected.push({ tick: event.tick, command: event.command, reason: event.reason });
      }
      const text = describe(event, paragons);
      if (text !== null) {
        tellDeaths();
        story.push({ tick: event.tick, text });
      }
    }
    run.onTick?.(sim, events);
    sinceStop += 1;
    if (sinceStop >= ticksAStep) {
      sinceStop = 0;
      yield;
    }
  }
  tellDeaths();

  const raid = sim.world.raids[0];
  const destroyed = raid?.destroyed ?? 0;
  const destructible = raid?.destructible ?? 0;
  return {
    ticks: sim.world.tick,
    seconds: sim.world.tick / TICK_RATE,
    checksum: sim.checksum(),
    ended: raid?.phase === 'ended',
    endReason: raid?.endReason ?? null,
    sigils: [...(raid?.sigils ?? [])],
    sigilTicks,
    destroyed,
    destructible,
    destructionPermille: destructible === 0 ? 0 : Math.floor((destroyed * 1000) / destructible),
    loot: { ...(raid?.loot ?? { skystone: 0, aether: 0, starshards: 0 }) },
    squadsLanded,
    unitsLanded,
    unitsLost,
    guardsLost,
    structuresDestroyed,
    rejected,
    eventCounts,
    story,
  };
}
