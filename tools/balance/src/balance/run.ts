/**
 * Playing the field: every raid of a balance run, and what is kept of each.
 */
import { GAME_DATA, indexGameData, type GameData } from '@shattersky/data';
import type { MatchSetup, ResourcesView } from '@shattersky/protocol';
import { createDefenseBot } from '../bots/defense-bot.ts';
import { driveBots } from '../bots/drive.ts';
import { createRaidBot, type Bot } from '../bots/raid-bot.ts';
import { buildStronghold } from '../layouts/patterns.ts';
import { runRaid } from '../raid.ts';
import { powerKitFor, type Job, type ParagonSides } from './field.ts';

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
  /** Whether Invocations and Warden powers were in play, and Paragons as `paragons` says. */
  readonly powers: boolean;
  /** Whose Paragon was in the raid. */
  readonly paragons: ParagonSides;
  /** How many times each power was used, by its id, on either side. */
  readonly powersUsed: Readonly<Record<string, number>>;
  readonly sigils: number;
  readonly destructionPermille: number;
  /**
   * The Skystone taken, in thousandths of the Skystone that was on offer. It
   * stands for all the loot: Aether is shared out the same way, but a
   * defender spends Aether on Warden powers while the raid is on.
   */
  readonly lootPermille: number;
  readonly seconds: number;
  readonly unitsLanded: number;
  /** Units that did not come home: slain, crushed or thrown off the rim. */
  readonly unitsLost: number;
  /** Damage done to structures, by the type of what did it: a squad's unit, or the Paragon. */
  readonly damageByUnit: Readonly<Record<string, number>>;
  /** Damage done to raiders, by the structure type that did it. */
  readonly damageByDefense: Readonly<Record<string, number>>;
  /** Commands the simulation refused. Any at all means a bot has a mistake in it. */
  readonly rejected: number;
}

/**
 * What the defender holds when the raid starts. It is the loot there is to
 * take, and its Aether pays for the Warden powers: enough here to use each
 * of the three once.
 */
const DEFENDER_HOLDS: ResourcesView = { skystone: 400, aether: 300, starshards: 10 };
const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };
/** What a raider holds for a Paragon power that costs Starshards: enough for two. */
const RAIDER_HOLDS: ResourcesView = { skystone: 0, aether: 0, starshards: 20 };

/** The match one raid of the field is played in: seat 0 raids seat 1 from the first tick. */
export function setupFor(job: Job, data: GameData = GAME_DATA): MatchSetup {
  const layout = buildStronghold({
    pattern: job.pattern,
    tier: job.tier,
    seed: job.seed,
    defenses: job.mix.counts,
    traps: job.traps,
    data,
  });
  const kit = job.powers ? powerKitFor(data, job.tier, job.seed, job.paragons) : null;
  return {
    // Kept apart from the seed that shapes the stronghold and the bot's own.
    seed: (job.seed * 7919 + job.tier * 104_729) >>> 0,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: job.tier,
        resources: kit === null ? NOTHING : RAIDER_HOLDS,
        layout: [],
        squads: job.army.squads,
        paragon: kit?.raider ?? null,
        invocations: kit?.invocations ?? [],
      },
      {
        team: 1,
        tier: job.tier,
        resources: DEFENDER_HOLDS,
        layout,
        squads: [],
        paragon: kit?.guard ?? null,
      },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/** Plays one raid of the field. */
export function playJob(job: Job, data: GameData = GAME_DATA): RaidRecord {
  const index = indexGameData(data);
  const setup = setupFor(job, data);
  const bots: Bot[] = [
    createRaidBot({
      seat: 0,
      difficulty: job.difficulty,
      seed: (job.seed * 31 + 17) >>> 0,
      data,
      // With no powers in play nobody is watching the stronghold.
      expectDefender: job.powers,
    }),
  ];
  // The defender plays as well as the raider does.
  if (job.powers) bots.push(createDefenseBot({ seat: 1, difficulty: job.difficulty, data }));
  const unitTypes = new Map<number, string>();
  const structureTypes = new Map<number, string>();
  const damageByUnit: Record<string, number> = {};
  const damageByDefense: Record<string, number> = {};
  const powersUsed: Record<string, number> = {};
  const used = (id: string): void => {
    powersUsed[id] = (powersUsed[id] ?? 0) + 1;
  };

  const report = runRaid({
    setup,
    script: [],
    data,
    drive: driveBots(bots),
    onTick: (sim, events) => {
      if (structureTypes.size === 0) {
        for (const structure of sim.world.structures)
          structureTypes.set(structure.id, structure.type);
      }
      for (const event of events) {
        if (event.type === 'squadLanded' || event.type === 'squadReleased') {
          for (const unit of event.units) unitTypes.set(unit, event.unitType);
        } else if (event.type === 'paragonPowerUsed' || event.type === 'wardenPowerUsed') {
          used(event.power);
        } else if (event.type === 'invocationCast') {
          used(event.invocation);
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
  const onOffer = Math.floor(
    (setup.players[1]!.resources.skystone * data.rules.loot.skystonePermille) / 1000,
  );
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
    powers: job.powers,
    paragons: job.paragons,
    powersUsed,
    sigils: report.sigils.length,
    destructionPermille: report.destructionPermille,
    lootPermille: onOffer <= 0 ? 0 : Math.round((report.loot.skystone * 1000) / onOffer),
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
