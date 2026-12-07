/**
 * Builds the match engines of the last few content versions, for the
 * container. See `older-builds.ts` for why and how.
 *
 *   npm run --workspace=@shattersky/server older-builds
 *
 * Options, all with a default:
 *   --repository <address or folder>   where main's history is read from
 *   --keep <number>                    how many older versions to keep (5)
 *   --out <folder>                     where the engine files go (dist/engines)
 *
 * It ends with an error only when main's history could not be read. A version
 * that cannot be built is left out and named.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAME_DATA } from '@shattersky/data';
import { buildOlderEngines } from './older-builds.ts';

let repository = 'https://github.com/Modified-Code-SAI/Shattersky.git';
let keep = 5;
let out = 'dist/engines';

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i] ?? '';
  const value = args[i + 1];
  if (arg === '--') continue;
  if (value === undefined || !['--repository', '--keep', '--out'].includes(arg)) {
    console.error(`Not an option, or an option with nothing after it: ${arg}`);
    process.exit(2);
  }
  if (arg === '--repository') repository = value;
  else if (arg === '--out') out = value;
  else {
    const parsed = Number(value);
    if (value.trim() === '' || !Number.isInteger(parsed) || parsed < 0) {
      console.error(`--keep needs a whole number, 0 or more: ${value}`);
      process.exit(2);
    }
    keep = parsed;
  }
  i += 1;
}

console.log(
  `This build plays content version ${GAME_DATA.contentVersion}. ` +
    `Looking in main's history for the ${keep} versions before it.`,
);
const written = await buildOlderEngines({
  repository,
  current: GAME_DATA.contentVersion,
  keep,
  out,
  work: join(tmpdir(), `shattersky-older-builds-${process.pid}`),
  say: (line) => console.log(line),
});
console.log(
  written.length > 0
    ? `Kept ${written.length} older versions: ${written.join(', ')}.`
    : 'No older version is kept.',
);
