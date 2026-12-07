/**
 * Runs the soak of a live match and prints what it found.
 *
 *   pnpm soak:live                       100 matches from seed 1
 *   pnpm soak:live --matches 1000        a long run
 *   pnpm soak:live --seed 42 --matches 1 one match again, to look into a failure
 *
 * It ends with the digest. The same options must print the same digest on any
 * machine. The exit code is 1 when any match broke a promise.
 */
import { arch, platform, release } from 'node:os';
import { parseArgs } from 'node:util';
import { runLiveSoak } from './live.ts';

const { values } = parseArgs({
  options: {
    matches: { type: 'string', default: '100' },
    seed: { type: 'string', default: '1' },
    ticks: { type: 'string' },
  },
});

const matches = Number(values.matches);
const firstSeed = Number(values.seed);
const ticks = values.ticks === undefined ? undefined : Number(values.ticks);
if (!Number.isSafeInteger(matches) || matches < 1) {
  console.error('--matches must be a whole number, 1 or more.');
  process.exit(2);
}
if (!Number.isSafeInteger(firstSeed) || firstSeed < 0 || firstSeed > 4294967295) {
  console.error('--seed must be a whole number from 0 to 4294967295.');
  process.exit(2);
}
if (ticks !== undefined && (!Number.isSafeInteger(ticks) || ticks < 1)) {
  console.error('--ticks must be a whole number, 1 or more.');
  process.exit(2);
}

function table(title: string, counts: Readonly<Record<string, number>>): void {
  const names = Object.keys(counts);
  if (names.length === 0) return;
  console.log(title);
  for (const name of names) console.log(`  ${String(counts[name]).padStart(6)}  ${name}`);
}

const machine = `${platform()} ${arch()} ${release()}, Node ${process.versions.node}`;
const started = process.hrtime.bigint();
const report = runLiveSoak({
  firstSeed,
  matches,
  ...(ticks === undefined ? {} : { ticks }),
});
const seconds = Number(process.hrtime.bigint() - started) / 1e9;

console.log(`Live match soak: ${matches} matches from seed ${firstSeed}, on ${machine}`);
console.log(`  ${report.ticks} ticks on the server, in ${seconds.toFixed(1)} s`);
console.log(`  ${report.sent} commands sent by players, ${report.ran} put into a tick`);
console.log(
  `  ${report.built} structures built, ${report.trained} squads trained, ${report.raids} raids`,
);
console.log(`  ${report.drops} connections lost, ${report.comebacks} seats taken back`);
console.log(`  ${report.waits} moments with nobody connected`);
console.log(`  ${report.lies} wrong checksums found out`);
console.log(
  `  ${report.bots} seats played by a bot from the start, ${report.leavers} players who left`,
);
console.log(`  ${report.standIns} times a bot stood in for a player who stayed away`);
console.log(
  `  ${report.botCommands} commands from the bots, ${report.standInCommands} from the stand-ins`,
);
table('Matches, by mode:', report.modes);
table('Refused by the server, by reason:', report.refused);
table('Connections the server ended, by reason:', report.closed);
console.log('');

if (report.failureCount > 0) {
  console.log(
    `${report.failureCount} matches broke a promise. The first ${report.failures.length}:`,
  );
  for (const failure of report.failures) {
    console.log(`  seed ${failure.seed} (${failure.mode}), tick ${failure.tick}: ${failure.what}`);
  }
  const first = report.failures[0];
  if (first !== undefined) {
    console.log(`To play the first again: npm run soak:live -- --seed ${first.seed} --matches 1`);
  }
} else {
  console.log('Every player stayed in step with the server in every match.');
}
console.log(`Digest: ${report.digest}`);
process.exit(report.failureCount > 0 ? 1 : 0);
