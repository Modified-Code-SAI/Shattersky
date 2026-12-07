/**
 * Runs the determinism soak and prints what it found.
 *
 *   pnpm soak                      300 raids from seed 1
 *   pnpm soak --raids 5000         a long run, as the nightly check does
 *   pnpm soak --seed 4242 --raids 1    one raid again, to look into a failure
 *   pnpm soak --json report.json   also writes the report to a file
 *
 * It ends with the digest. The same options must print the same digest on any
 * machine. The exit code is 1 when any raid broke a promise.
 */
import { writeFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { parseArgs } from 'node:util';
import { runSoak, type SoakReport } from './soak.ts';

/** A soak report with a note of the machine that made it. */
export interface MachineReport extends SoakReport {
  readonly machine: string;
}

const { values } = parseArgs({
  options: {
    raids: { type: 'string', default: '300' },
    seed: { type: 'string', default: '1' },
    json: { type: 'string' },
    label: { type: 'string' },
  },
});

const raids = Number(values.raids);
const firstSeed = Number(values.seed);
if (!Number.isSafeInteger(raids) || raids < 1) {
  console.error('--raids must be a whole number, 1 or more.');
  process.exit(2);
}
if (!Number.isSafeInteger(firstSeed) || firstSeed < 0 || firstSeed > 4294967295) {
  console.error('--seed must be a whole number from 0 to 4294967295.');
  process.exit(2);
}

function table(title: string, counts: Readonly<Record<string, number>>): void {
  const names = Object.keys(counts);
  if (names.length === 0) return;
  console.log(title);
  for (const name of names) console.log(`  ${name.padEnd(22)} ${counts[name]}`);
}

const machine =
  values.label ?? `${platform()} ${arch()} ${release()}, Node ${process.versions.node}`;
const started = process.hrtime.bigint();
const report = runSoak({ firstSeed, raids });
const seconds = Number(process.hrtime.bigint() - started) / 1e9;

console.log(`Determinism soak: ${raids} raids from seed ${firstSeed}, on ${machine}`);
console.log(`  ${report.ticks} ticks, each played twice, in ${seconds.toFixed(1)} s`);
console.log(`  ${report.commands} commands sent, ${report.accepted} carried out`);
table('Commands refused, by reason:', report.refused);
table('How the raids ended:', report.endings);
table('Units lost, by cause:', report.losses);
table('Traps sprung, by trap:', report.sprung);
table('Squads landed, by unit:', report.landed);
table('Shots let fly, by what they look like:', report.shots);
table('Cones struck, by what they look like:', report.cones);
table('Chains struck, by what they look like:', report.chains);
table('Invocations cast, by Invocation:', report.casts);
table('Paragon powers begun, by power:', report.powers);
table('Paragons streaking from spot to spot, by power:', report.dashes);
table('Waves sent out, by what they look like:', report.pulses);
table('Events:', report.events);
console.log('');

if (report.failureCount > 0) {
  console.log(`${report.failureCount} raids broke a promise. The first ${report.failures.length}:`);
  for (const failure of report.failures) {
    console.log(
      `  seed ${failure.seed} (${failure.scenario}), tick ${failure.tick}: ${failure.what}`,
    );
  }
  const first = report.failures[0];
  if (first !== undefined) {
    console.log(`Play one again with: npm run soak -- --seed ${first.seed} --raids 1`);
  }
  console.log('');
}

console.log(`Digest: ${report.digest}`);

if (values.json !== undefined) {
  const full: MachineReport = { ...report, machine };
  writeFileSync(values.json, `${JSON.stringify(full, null, 2)}\n`);
}
process.exit(report.failureCount > 0 ? 1 : 0);
