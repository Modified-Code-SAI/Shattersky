/**
 * Runs the balance field and prints who wins too often.
 *
 *   pnpm balance                    tiers I and II, 4 variations of each stronghold
 *   pnpm balance --seeds 12         more variations, for a steadier answer
 *   pnpm balance --tiers 2          one tier only
 *   pnpm balance --patterns keep,corner
 *                                   only some of the stronghold patterns
 *   pnpm balance --bot master       a stronger raider (much slower)
 *   pnpm balance --troops-only      no Paragons, Invocations or Warden powers
 *   pnpm balance --paragons home    every raid with the stronghold's Paragon only
 *                                   (or both, raider, neither). The default is an
 *                                   even share of all four
 *   pnpm balance --paragon vessaKirin
 *                                   every Paragon in the field is this one, on
 *                                   both sides, to judge one Paragon against another
 *   pnpm balance --invocations starstrike,stasis
 *                                   only these Invocations are in the game, so the
 *                                   raiders bring only these, to judge one pair
 *   pnpm balance --no-traps         strongholds without any traps
 *   pnpm balance --no-duels         leave out the defense duels: quicker, and enough
 *                                   to judge units and patterns
 *   pnpm balance --without thunderManta
 *                                   leave a unit out of every army, to judge the others
 *                                   while it is not tuned yet (several: a,b)
 *   pnpm balance --set units.glintshot.levels.0.hp=40
 *                                   try a number without editing the data
 *   pnpm balance --json             the whole report as JSON and nothing else
 *   pnpm balance --gate             exit with an error when anything breaks the 55% limit
 *   pnpm balance --threads 1        play the raids one after another
 *
 * The same options always print the same report, on any machine.
 */
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { GAME_DATA, type GameData } from '@shattersky/data';
import { analyse, breaksTheRule } from './balance/analyse.ts';
import { buildField, PARAGON_SIDES, type Job, type ParagonSides } from './balance/field.ts';
import { PARAGON_SIDES_NAMES, writeReport } from './balance/report.ts';
import { playJob, type RaidRecord } from './balance/run.ts';
import { withChanges } from './balance/what-if.ts';
import { DIFFICULTIES, type Difficulty } from './bots/raid-bot.ts';
import { PATTERN_IDS, type PatternId } from './layouts/patterns.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

let parsed: ReturnType<typeof parseArgs>;
try {
  parsed = parseArgs({
    strict: true,
    allowPositionals: false,
    options: {
      tiers: { type: 'string' },
      patterns: { type: 'string' },
      seeds: { type: 'string' },
      'first-seed': { type: 'string' },
      threads: { type: 'string' },
      bot: { type: 'string' },
      paragons: { type: 'string' },
      paragon: { type: 'string' },
      invocations: { type: 'string', multiple: true },
      without: { type: 'string', multiple: true },
      set: { type: 'string', multiple: true },
      json: { type: 'boolean', default: false },
      gate: { type: 'boolean', default: false },
      'troops-only': { type: 'boolean', default: false },
      'no-traps': { type: 'boolean', default: false },
      'no-duels': { type: 'boolean', default: false },
    },
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const opt = parsed.values as {
  tiers?: string;
  patterns?: string;
  seeds?: string;
  'first-seed'?: string;
  threads?: string;
  bot?: string;
  paragons?: string;
  paragon?: string;
  invocations?: string[];
  without?: string[];
  set?: string[];
  json: boolean;
  gate: boolean;
  'troops-only': boolean;
  'no-traps': boolean;
  'no-duels': boolean;
};

function wholeNumber(
  name: string,
  text: string | undefined,
  fallback: number,
  least: number,
): number {
  if (text === undefined) return fallback;
  const trimmed = text.trim();
  const value = Number(trimmed);
  if (trimmed === '' || !Number.isSafeInteger(value) || value < least) {
    fail(`${name} takes a whole number of at least ${least}.`);
  }
  return value;
}

const tiers = (opt.tiers ?? '1,2').split(',').map(Number);
if (tiers.some((tier) => !Number.isSafeInteger(tier) || tier < 1 || tier > 5)) {
  fail('--tiers takes Ascension tiers from 1 to 5, for example --tiers 1,2.');
}
const patterns = (opt.patterns?.split(',') ?? [...PATTERN_IDS]) as PatternId[];
if (patterns.some((pattern) => !PATTERN_IDS.includes(pattern))) {
  fail(`--patterns takes any of: ${PATTERN_IDS.join(', ')}.`);
}
const seeds = wholeNumber('--seeds', opt.seeds, 4, 1);
const firstSeed = wholeNumber('--first-seed', opt['first-seed'], 1, 0);
const threads = wholeNumber('--threads', opt.threads, Math.max(1, availableParallelism() - 1), 1);
const difficulty = (opt.bot ?? 'veteran') as Difficulty;
if (!DIFFICULTIES.includes(difficulty)) fail(`--bot takes one of: ${DIFFICULTIES.join(', ')}.`);
const asJson = opt.json;
const gate = opt.gate;
const powers = !opt['troops-only'];
const traps = !opt['no-traps'];
const duels = !opt['no-duels'];
const paragons = opt.paragons as ParagonSides | undefined;
if (paragons !== undefined && !PARAGON_SIDES.includes(paragons)) {
  fail(`--paragons takes one of: ${PARAGON_SIDES.join(', ')}.`);
}
if (paragons !== undefined && !powers) fail('--troops-only leaves no Paragon to place.');

const setChanges = opt.set ?? [];
let data: GameData;
try {
  data = withChanges(GAME_DATA, setChanges);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const onlyParagon = opt.paragon;
if (onlyParagon !== undefined) {
  if (!data.paragons.some((paragon) => paragon.id === onlyParagon)) {
    fail(`--paragon takes a Paragon id, and there is no Paragon "${onlyParagon}".`);
  }
  data = { ...data, paragons: data.paragons.filter((paragon) => paragon.id === onlyParagon) };
}

const onlyInvocations = (opt.invocations ?? []).flatMap((value) => value.split(','));
if (onlyInvocations.length > 0) {
  for (const id of onlyInvocations) {
    if (!data.invocations.some((invocation) => invocation.id === id)) {
      fail(`--invocations takes Invocation ids, and there is no Invocation "${id}".`);
    }
  }
  data = {
    ...data,
    invocations: data.invocations.filter((invocation) => onlyInvocations.includes(invocation.id)),
  };
}

const without = (opt.without ?? []).flatMap((value) => value.split(','));
for (const id of without) {
  if (!data.units.some((unit) => unit.id === id)) {
    fail(`--without takes unit ids, and there is no unit "${id}".`);
  }
}

/** Plays the field on several processors. The records come back in the field's own order. */
async function play(jobs: readonly Job[]): Promise<RaidRecord[]> {
  const records = new Array<RaidRecord>(jobs.length);
  const showProgress = !asJson && process.stderr.isTTY;
  let done = 0;
  const tell = (): void => {
    done += 1;
    if (showProgress && (done % 10 === 0 || done === jobs.length)) {
      process.stderr.write(`\r  ${done} of ${jobs.length} raids`);
      if (done === jobs.length) process.stderr.write('\n');
    }
  };
  if (threads === 1 || jobs.length < threads * 4) {
    jobs.forEach((job, at) => {
      records[at] = playJob(job, data);
      tell();
    });
    return records;
  }
  await Promise.all(
    Array.from({ length: threads }, (_, worker) => {
      const share = jobs
        .map((job, at) => ({ at, job }))
        .filter((entry) => entry.at % threads === worker);
      return new Promise<void>((resolve, reject) => {
        const helper = new Worker(new URL('./balance/worker.ts', import.meta.url), {
          workerData: { jobs: share, data },
        });
        helper.on('message', (message: { at: number; record: RaidRecord }) => {
          records[message.at] = message.record;
          tell();
        });
        helper.on('error', reject);
        helper.on('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`A helper stopped with code ${code}`));
        });
      });
    }),
  );
  return records;
}

const jobs = buildField(data, {
  tiers,
  seeds,
  firstSeed,
  difficulty,
  powers,
  patterns,
  paragons,
  traps,
  duels,
  without,
});
const records = await play(jobs);
const costs: Record<string, number> = {};
for (const def of data.structures) costs[def.id] = def.levels[0]?.cost.skystone ?? 0;
const looters = data.units.filter((unit) => unit.seeks === 'resources').map((unit) => unit.id);
const report = analyse(records, costs, looters);

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const changed = setChanges;
  const title =
    `Balance run: ${records.length} raids, ${difficulty} bot, tiers ${tiers.join(' and ')}, ` +
    `${seeds} variations of each stronghold, content version ${data.contentVersion}` +
    (patterns.length === PATTERN_IDS.length
      ? ''
      : `\nOnly these patterns: ${patterns.join(', ')}`) +
    (powers ? '' : '\nTroops only: no Paragons, no Invocations and no Warden powers') +
    (traps ? '' : '\nNo traps in any stronghold') +
    (duels ? '' : '\nNo defense duels: the defenses are not judged') +
    (without.length === 0 ? '' : `\nLeft out of every army: ${without.join(', ')}`) +
    (paragons === undefined
      ? ''
      : `\nEvery raid with a Paragon on ${PARAGON_SIDES_NAMES[paragons]}`) +
    (onlyParagon === undefined ? '' : `\nEvery Paragon is ${onlyParagon}`) +
    (onlyInvocations.length === 0
      ? ''
      : `\nThe only Invocations in the game: ${onlyInvocations.join(', ')}`) +
    (changed.length === 0 ? '' : `\nWith these numbers changed: ${changed.join(', ')}`);
  console.log(writeReport(report, title));
}
if (gate && breaksTheRule(report)) process.exit(1);
