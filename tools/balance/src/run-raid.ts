/**
 * Runs the Proving ground raid with no graphics and prints what happened.
 *
 *   pnpm raid            the scripted raid with seed 1
 *   pnpm raid 42         the same raid with another seed
 *
 * The last line is the final checksum. The same seed must always print the
 * same checksum, on any machine.
 */
import { TICK_RATE, type SimEvent } from '@shattersky/protocol';
import { commandsForTick, createDemoScript, createDemoSetup, createSim } from '@shattersky/sim';

const seed = Number(process.argv[2] ?? 1);
if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
  console.error('The seed must be a whole number from 0 to 4294967295.');
  process.exit(1);
}

const sim = createSim(createDemoSetup(seed));
const script = createDemoScript();
const counts = new Map<string, number>();
const maxTicks = 5 * 60 * TICK_RATE;

function clock(tick: number): string {
  const seconds = tick / TICK_RATE;
  return `${seconds.toFixed(2).padStart(6)}s`;
}

function describe(event: SimEvent): string | null {
  switch (event.type) {
    case 'commandRejected':
      return `seat ${event.player}: ${event.command} refused (${event.reason})`;
    case 'squadLanded':
      return `${event.unitType} squad landed (${event.units.length} units)`;
    case 'structureDestroyed':
      return `${event.structureType} destroyed`;
    case 'sigilEarned':
      return `Sigil earned: ${event.sigil}`;
    case 'raidEnded':
      return `raid ended (${event.reason}) with ${event.sigils.length} Sigils`;
    default:
      return null;
  }
}

console.log(`Proving ground raid, seed ${seed}`);
while (sim.world.tick < maxTicks && sim.world.raids.some((raid) => raid.phase !== 'ended')) {
  const events = sim.step(commandsForTick(script, sim.world.tick + 1));
  for (const event of events) {
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
    const line = describe(event);
    if (line !== null) console.log(`${clock(event.tick)}  ${line}`);
  }
}

console.log('');
console.log('Events:');
for (const [type, count] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`  ${type.padEnd(20)} ${count}`);
}
console.log('');
console.log(`Ticks run: ${sim.world.tick}`);
console.log(`Checksum:  ${sim.checksum()}`);
