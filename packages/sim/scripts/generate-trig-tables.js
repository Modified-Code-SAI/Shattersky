/**
 * Writes src/trig-tables.ts.
 *
 * The tables are whole numbers that every machine reads the same way. They
 * were worked out once and committed. Do not run this again without a good
 * reason: if a table value changed, every replay and every checksum would
 * change with it.
 *
 * Run from packages/sim: node scripts/generate-trig-tables.js
 */
import { writeFileSync } from 'node:fs';

const STEPS = 1024;

const sine = [];
for (let i = 0; i <= STEPS; i++) {
  sine.push(Math.round(Math.sin((i / STEPS) * (Math.PI / 2)) * 65536));
}

const arctangent = [];
for (let i = 0; i <= STEPS; i++) {
  arctangent.push(Math.round((Math.atan(i / STEPS) / (Math.PI * 2)) * 65536));
}

function rows(values) {
  const lines = [];
  for (let i = 0; i < values.length; i += 12) {
    lines.push('  ' + values.slice(i, i + 12).join(', ') + ',');
  }
  return lines.join('\n');
}

const text = `/**
 * Lookup tables for sine and arctangent, as whole numbers.
 *
 * Generated once by scripts/generate-trig-tables.js and committed. The
 * simulation reads these instead of calling Math.sin and Math.atan2, whose
 * last digits can differ from one machine to the next.
 */

/** sin of i/${STEPS} of a quarter turn, times 65536. ${STEPS + 1} entries. */
export const SINE_QUARTER: readonly number[] = [
${rows(sine)}
];

/** atan of i/${STEPS}, in angle units of 65536 to the turn. ${STEPS + 1} entries. */
export const ARCTANGENT: readonly number[] = [
${rows(arctangent)}
];
`;

writeFileSync(new URL('../src/trig-tables.ts', import.meta.url), text);
