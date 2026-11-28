/**
 * The release checks: what must be true before a build goes to the public.
 *
 *   pnpm release:check              checks the repository, and the build if there is one
 *   pnpm release:check --built      also fails when the client has not been built
 *
 * It checks that every asset is in the licence log and cleared for release,
 * that no personal details or secrets are in the repository, and that the
 * built game is inside its size budgets. The exit code is 1 when a check fails.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLicences, isAsset, parseLicenceLog } from './licences.ts';
import { isScanned, scanText, type PrivacyFinding } from './privacy.ts';
import { checkSize, megabytes, type SizedFile } from './size.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dist = join(root, 'apps/client/dist');
const mustBeBuilt = process.argv.includes('--built');

let failed = false;
function section(title: string, problems: readonly string[], fine: string): void {
  console.log(title);
  if (problems.length === 0) {
    console.log(`  OK. ${fine}`);
  } else {
    failed = true;
    for (const problem of problems) console.log(`  PROBLEM: ${problem}`);
  }
  console.log('');
}

/** Every file under a folder, as paths from that folder with forward slashes. */
function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replace(/\\/g, '/'))
    .filter((name) => statSync(join(folder, name)).isFile())
    .sort();
}

// ---------------------------------------------------------------------------
// Licences
// ---------------------------------------------------------------------------

const rows = parseLicenceLog(readFileSync(join(root, 'docs/licences.md'), 'utf8'));
const clientFiles = filesUnder(join(root, 'apps/client'))
  .filter((name) => !name.startsWith('dist/') && !name.includes('node_modules/'))
  .map((name) => `apps/client/${name}`);
const assets = clientFiles.filter(isAsset);
section(
  'Licence log',
  checkLicences(rows, clientFiles).map((issue) => issue.message),
  `All ${assets.length} asset files are in docs/licences.md and cleared for release.`,
);

// ---------------------------------------------------------------------------
// Personal details and secrets
// ---------------------------------------------------------------------------

// The files git knows about, plus new ones not yet committed. Ignored files
// such as node_modules are left out.
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\n')
  .filter((file) => file !== '' && isScanned(file) && existsSync(join(root, file)));

const findings: PrivacyFinding[] = [];
for (const file of tracked) {
  const bytes = readFileSync(join(root, file));
  // A zero byte means the file is not text.
  if (bytes.includes(0)) continue;
  findings.push(...scanText(file, bytes.toString('utf8')));
}
section(
  'Personal details and secrets',
  findings.map(
    (found) => `${found.file} line ${found.line} holds ${found.what} (${found.sample}).`,
  ),
  `Nothing found in ${tracked.length} files.`,
);

// ---------------------------------------------------------------------------
// Size of the build
// ---------------------------------------------------------------------------

if (existsSync(dist)) {
  const built: SizedFile[] = filesUnder(dist).map((path) => ({
    path,
    bytes: statSync(join(dist, path)).size,
  }));
  const size = checkSize(built);
  section(
    'Size of the built game',
    size.issues,
    `${megabytes(size.totalBytes)} in ${size.fileCount} files. The budget is 400 MB.`,
  );
  console.log('  By folder:');
  for (const folder of size.byFolder) {
    console.log(`    ${megabytes(folder.bytes).padStart(10)}  ${folder.path}`);
  }
  console.log('  Largest files:');
  for (const file of size.largest) {
    console.log(`    ${megabytes(file.bytes).padStart(10)}  ${file.path}`);
  }
  console.log('');
} else if (mustBeBuilt) {
  section('Size of the built game', ['The client has not been built. Run pnpm build first.'], '');
} else {
  console.log('Size of the built game');
  console.log('  Skipped: the client has not been built. Run pnpm build to include it.');
  console.log('');
}

console.log(failed ? 'The release checks FAILED.' : 'The release checks passed.');
process.exit(failed ? 1 : 0);
