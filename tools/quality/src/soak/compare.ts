/**
 * Compares soak reports from different machines.
 *
 *   pnpm soak:compare reports/
 *   pnpm soak:compare linux.json windows.json mac.json
 *
 * Every report must come from the same run (same first seed, same number of
 * raids, same build of the game) and must end on the same digest. If one
 * machine disagrees, the simulation is not deterministic and multiplayer
 * would drift apart. The exit code is 1 when anything differs.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { MachineReport } from './run.ts';

function filesOf(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(path, name));
}

const files = process.argv.slice(2).flatMap(filesOf);
if (files.length < 2) {
  console.error('Give at least two soak reports to compare.');
  process.exit(2);
}

const reports = files.map((file) => JSON.parse(readFileSync(file, 'utf8')) as MachineReport);
const first = reports[0];
if (first === undefined) process.exit(2);

let agreed = true;
console.log(`Soak of ${first.raids} raids from seed ${first.firstSeed}:`);
for (const report of reports) {
  const sameRun =
    report.raids === first.raids &&
    report.firstSeed === first.firstSeed &&
    report.protocolVersion === first.protocolVersion &&
    report.contentVersion === first.contentVersion;
  const notes: string[] = [];
  if (!sameRun) notes.push('a different run, cannot be compared');
  if (report.digest !== first.digest) notes.push('DIFFERENT DIGEST');
  if (report.failureCount > 0) notes.push(`${report.failureCount} raids broke a promise`);
  if (notes.length > 0) agreed = false;
  console.log(
    `  ${String(report.digest).padStart(10)}  ${report.machine}${notes.length > 0 ? `  <-- ${notes.join(', ')}` : ''}`,
  );
}

console.log('');
if (agreed) {
  console.log(`All ${reports.length} machines agree.`);
} else {
  console.log('The machines do not agree. The simulation is not deterministic across them.');
  console.log('Find the cause before anything else merges: see "Determinism" in CLAUDE.md.');
}
process.exit(agreed ? 0 : 1);
