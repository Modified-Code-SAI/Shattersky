/**
 * The release checks: what must be true before a build goes to the public.
 *
 *   pnpm release:check              checks the repository, and the build if there is one
 *   pnpm release:check --built      also fails when the client has not been built
 *
 * It checks that every asset is in the licence log and cleared for release,
 * that no personal details or secrets are in the repository, that no secret
 * was packed into the built game, and that the built game is inside its size
 * budgets. The exit code is 1 when a check fails.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLicences, isAsset, parseLicenceLog } from './licences.ts';
import {
  isScanned,
  PUBLIC_KEY_FILES,
  publicKeysIn,
  scanText,
  secretFile,
  type PrivacyFinding,
} from './privacy.ts';
import { checkSize, megabytes, type SizedFile } from './size.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dist = join(root, 'apps/client/dist');
const mustBeBuilt = process.argv.includes('--built');

let failed = false;
/** Prints one check. The advice is printed once, under the problems, when there are any. */
function section(
  title: string,
  problems: readonly string[],
  fine: string,
  advice: readonly string[] = [],
): void {
  console.log(title);
  if (problems.length === 0) {
    console.log(`  OK. ${fine}`);
  } else {
    failed = true;
    for (const problem of problems) console.log(`  PROBLEM: ${problem}`);
    for (const line of advice) console.log(`  ${line}`);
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
const known = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\n')
  .filter((file) => file !== '' && existsSync(join(root, file)));
const tracked = known.filter(isScanned);

/** What to do about a secret. Printed once, under the problems. */
function adviceFor(found: readonly PrivacyFinding[]): string[] {
  const advice = [
    'What to do: "Secrets and personal details" in docs/testing.md. A key that was',
    'pushed must be replaced with a new one, not only deleted: the history keeps it,',
    'and the repository is public.',
  ];
  if (found.some((finding) => finding.what === 'a Google API key')) {
    advice.push(
      'If the Google API key is the web key of the Firebase project, which is public by',
      'design, name the file that holds it in PUBLIC_KEY_FILES in',
      'tools/quality/src/release/privacy.ts.',
    );
  }
  return advice;
}

// Files that are where keys are kept, whatever is in them today.
const problems: string[] = [];
for (const file of known) {
  const kind = secretFile(file);
  if (kind !== null) problems.push(`${file} is ${kind}. It must not be in the repository.`);
}

const findings: PrivacyFinding[] = [];
/** Keys that are public by design. The built game may hold these. */
const publicKeys = new Set<string>();
for (const file of tracked) {
  const bytes = readFileSync(join(root, file));
  // A zero byte means the file is not text.
  if (bytes.includes(0)) continue;
  const text = bytes.toString('utf8');
  findings.push(...scanText(file, text));
  if (PUBLIC_KEY_FILES.includes(file)) for (const key of publicKeysIn(text)) publicKeys.add(key);
}
for (const file of PUBLIC_KEY_FILES) {
  if (!known.includes(file)) {
    problems.push(
      `PUBLIC_KEY_FILES in tools/quality/src/release/privacy.ts names ${file}, which is not in the repository. Take it off the list.`,
    );
  }
}
problems.push(
  ...findings.map(
    (found) => `${found.file} line ${found.line} holds ${found.what} (${found.sample}).`,
  ),
);
section(
  'Personal details and secrets',
  problems,
  `Nothing found in ${tracked.length} files.`,
  adviceFor(findings),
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

  // A build can pack in a secret that no file of the repository holds: a
  // value the build server was given, or a file that git ignores. What is in
  // these files is what the public is sent.
  const packed: PrivacyFinding[] = [];
  const read = built.filter((file) => isScanned(file.path));
  for (const file of read) {
    const bytes = readFileSync(join(dist, file.path));
    if (bytes.includes(0)) continue;
    packed.push(
      ...scanText(`apps/client/dist/${file.path}`, bytes.toString('utf8'), {
        secretsOnly: true,
        publicKeys,
      }),
    );
  }
  section(
    'Secrets in the built game',
    packed.map(
      (found) => `${found.file} line ${found.line} holds ${found.what} (${found.sample}).`,
    ),
    `Nothing found in ${read.length} files.`,
    [
      'The build packed this in. Everything in the built game is sent to every player,',
      'so a secret must stay on the server.',
      ...adviceFor(packed),
    ],
  );
} else if (mustBeBuilt) {
  section(
    'Size of the built game',
    ['The client has not been built. Run npm run build first.'],
    '',
  );
} else {
  console.log('Size of the built game');
  console.log('  Skipped: the client has not been built. Run npm run build to include it.');
  console.log('');
}

console.log(failed ? 'The release checks FAILED.' : 'The release checks passed.');
process.exit(failed ? 1 : 0);
