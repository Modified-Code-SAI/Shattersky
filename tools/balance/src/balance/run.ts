/**
 * Playing the field: every raid of a balance run, and what is kept of each.
 */
import { GAME_DATA, indexGameData, type GameData } from '@shattersky/data';
import type { MatchSetup, ResourcesView } from '@shattersky/protocol';
import { driveBots } from '../bots/drive.ts';
import { createRaidBot } from '../bots/raid-bot.ts';
import { buildStronghold } from '../layouts/patterns.ts';
import { runRaid } from '../raid.ts';
import type { Job } from './field.ts';

/** What a balance run keeps of one raid. */
export interface RaidRecord {
  readonly tier: number;
  readonly pattern: string;
  readonly mix: string;
  /** What the stronghold's defenses cost, in Skystone. */
  readonly mixCost: number;
  /** How many of each defense the stronghold was built with. */
  readonly defenses: Readonly<Record<string, number>>;
  readonly army: string;
  readonly armyCapacity: number;
  /** The share of the army's capacity each unit type took, in thousandths. */
  readonly shares: Readonly<Record<string, number>>;
  readonly seed: number;
  readonly difficulty: string;
  readonly sigils: number;
  readonly destructionPermille: number;
  readonly seconds: number;
  readonly unitsLanded: number;
  /** Units that did not come home: slain, crushed or thrown off the rim. */
  readonly unitsLost: number;
  /** Damage done to structures, by the unit type that did it. */
  readonly damageByUnit: Readonly<Record<string, number>>;
  /** Damage done to raiders, by the structure type that did it. */
  readonly damageByDefense: Readonly<Record<string, number>>;
  /** Commands the simulation refused. Any at all means a bot has a mistake in it. */
  readonly rejected: number;
}

/** What the defender holds when the raid starts, so that there is loot to take. */
const DEFENDER_HOLDS: ResourcesView = { skystone: 400, aether: 300, starshards: 10 };
const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

/** The match one raid of the field is played in: seat 0 raids seat 1 from the first tick. */
export function setupFor(job: Job, data: GameData = GAME_DATA): MatchSetup {
  const layout = buildStronghold({
    pattern: job.pattern,
    tier: job.tier,
    seed: job.seed,
    defenses: job.mix.counts,
    data,
  });
  return {
    // Kept apart from the seed that shapes the stronghold and the bot's own.
    seed: (job.seed * 7919 + job.tier * 104_729) >>> 0,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: job.tier,
        resources: NOTHING,
        layout: [],
        squads: job.army.squads,
        paragon: null,
      },
      {
        team: 1,
        tier: job.tier,
        resources: DEFENDER_HOLDS,
        layout,
        squads: [],
        paragon: null,
      },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/** Plays one raid of the field. */
export function playJob(job: Job, data: GameData = GAME_DATA): RaidRecord {
  const index = indexGameData(data);
  const setup = setupFor(job, data);
  const bot = createRaidBot({
    seat: 0,
    difficulty: job.difficulty,
    seed: (job.seed * 31 + 17) >>> 0,
    data,
  });
  const unitTypes = new Map<number, string>();
  const structureTypes = new Map<number, string>();
  const damageByUnit: Record<string, number> = {};
  const damageByDefense: Record<string, number> = {};

  const report = runRaid({
    setup,
    script: [],
    data,
    drive: driveBots([bot]),
    onTick: (sim, events) => {
      if (structureTypes.size === 0) {
        for (const structure of sim.world.structures)
          structureTypes.set(structure.id, structure.type);
      }
      for (const event of events) {
        if (event.type === 'squadLanded') {
          for (const unit of event.units) unitTypes.set(unit, event.unitType);
        } else if (event.type === 'structureDamaged' && event.source !== null) {
          const type = unitTypes.get(event.source);
          if (type !== undefined) damageByUnit[type] = (damageByUnit[type] ?? 0) + event.amount;
        } else if (event.type === 'unitDamaged' && event.source !== null) {
          const type = structureTypes.get(event.source);
          if (type !== undefined) {
            damageByDefense[type] = (damageByDefense[type] ?? 0) + event.amount;
          }
        }
      }
    },
  });

  const defenses: Record<string, number> = {};
  for (const entry of setup.players[1]!.layout) {
    if (index.structure(entry.type)?.category !== 'defense') continue;
    defenses[entry.type] = (defenses[entry.type] ?? 0) + 1;
  }
  const lost = report.unitsLost;
  return {
    tier: job.tier,
    pattern: job.pattern,
    mix: job.mix.id,
    mixCost: job.mix.cost,
    defenses,
    army: job.army.id,
    armyCapacity: job.army.capacity,
    shares: job.army.shares,
    seed: job.seed,
    difficulty: job.difficulty,
    sigils: report.sigils.length,
    destructionPermille: report.destructionPermille,
    seconds: report.seconds,
    unitsLanded: report.unitsLanded,
    unitsLost: lost.slain + lost.crushed + lost.fell,
    damageByUnit,
    damageByDefense,
    rejected: report.rejected.length,
  };
}

/** Plays a list of raids in order. `onProgress` is told after each one. */
export function playField(
  jobs: readonly Job[],
  data: GameData = GAME_DATA,
  onProgress?: (done: number, total: number) => void,
): RaidRecord[] {
  const records: RaidRecord[] = [];
  jobs.forEach((job, i) => {
    records.push(playJob(job, data));
    onProgress?.(i + 1, jobs.length);
  });
  return records;
}
