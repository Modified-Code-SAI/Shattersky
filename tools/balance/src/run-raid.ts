/**
 * Runs the Proving ground raid with no graphics and prints what happened.
 *
 *   pnpm raid              the scripted raid with seed 1
 *   pnpm raid 42           the same raid with another seed
 *   pnpm raid 42 --map     also draws the island every five seconds
 *   pnpm raid 42 --map=20  the same, every 20 ticks (one second)
 *   pnpm raid 42 --json    prints the whole report as JSON and nothing else
 *   pnpm raid --showcase   the raid with a Paragon on each side, Invocations
 *                          and Warden powers
 *
 * The last line is the final checksum. The same seed must always print the
 * same checksum, on any machine.
 */
import { TICK_RATE } from '@shattersky/protocol';
import {
  createDemoScript,
  createDemoSetup,
  createShowcaseScript,
  createShowcaseSetup,
} from '@shattersky/sim';
import { MAP_KEY, drawIsland } from './map.ts';
import { runRaid } from './raid.ts';

const args = process.argv.slice(2);
const seed = Number(args.find((arg) => !arg.startsWith('--')) ?? 1);
if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
  console.error('The seed must be a whole number from 0 to 4294967295.');
  process.exit(1);
}
const asJson = args.includes('--json');
const showcase = args.includes('--showcase');
const mapArg = args.find((arg) => arg === '--map' || arg.startsWith('--map='));
const mapEvery = mapArg === undefined ? 0 : Number(mapArg.split('=')[1] ?? 5 * TICK_RATE);
if (!Number.isSafeInteger(mapEvery) || mapEvery < 0) {
  console.error('--map takes a whole number of ticks, for example --map=20.');
  process.exit(1);
}

function clock(tick: number): string {
  return `${(tick / TICK_RATE).toFixed(2).padStart(6)}s`;
}

const maps: string[] = [];
const report = runRaid({
  setup: showcase ? createShowcaseSetup(seed) : createDemoSetup(seed),
  script: showcase ? createShowcaseScript() : createDemoScript(),
  onTick: (sim) => {
    if (mapEvery === 0 || sim.world.tick % mapEvery !== 0) return;
    maps.push(`--- ${clock(sim.world.tick).trim()} ---\n${drawIsland(sim.world, 1)}`);
  },
});

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

console.log(`${showcase ? 'Showcase' : 'Proving ground'} raid, seed ${seed}`);
for (const moment of report.story) console.log(`${clock(moment.tick)}  ${moment.text}`);

if (maps.length > 0) {
  console.log('');
  console.log(MAP_KEY);
  for (const map of maps) console.log(`\n${map}`);
}

const lost = report.unitsLost;
console.log('');
console.log('Result:');
console.log(`  Ended:        ${report.ended ? (report.endReason ?? '') : 'no, still going'}`);
console.log(`  Sigils:       ${report.sigils.length} (${report.sigils.join(', ') || 'none'})`);
console.log(
  `  Destruction:  ${report.destroyed} of ${report.destructible} ` +
    `(${(report.destructionPermille / 10).toFixed(1)}%)`,
);
console.log(
  `  Loot:         ${report.loot.skystone} Skystone, ${report.loot.aether} Aether, ` +
    `${report.loot.starshards} Starshards`,
);
console.log(
  `  Units:        ${report.unitsLanded} landed, ${lost.slain} slain, ${lost.crushed} crushed, ` +
    `${lost.fell} fell off the rim, ${lost.retreated} went home`,
);
console.log('');
console.log('Events:');
for (const [type, count] of Object.entries(report.eventCounts).sort((a, b) =>
  a[0].localeCompare(b[0]),
)) {
  console.log(`  ${type.padEnd(20)} ${count}`);
}
console.log('');
console.log(`Ticks run: ${report.ticks}`);
console.log(`Checksum:  ${report.checksum}`);
