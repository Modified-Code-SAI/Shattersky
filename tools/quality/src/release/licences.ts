/**
 * Checks the game's assets against the licence log, docs/licences.md.
 *
 * The rule is that nothing ships unless the log says where it came from and
 * what its licence allows. This check makes the rule hold by itself:
 *
 * - Every asset file must be covered by a row of the log.
 * - No asset file may be covered by a row marked "Not cleared for public
 *   release".
 * - Every row must say what the asset was made with and what its licence is.
 * - A row that names a tool whose licence sets conditions must record the
 *   owner's decision to use it, in words that start "Owner's decision".
 *
 * The log stays an ordinary table that people read and edit. A row covers the
 * paths written in its Files column inside backticks: a file, a folder (which
 * covers everything in it), or a pattern with `*`.
 */

/**
 * Tools that are free to use but whose licence sets conditions on what they
 * make. Their terms are written out under "Licences with conditions" in the
 * log. Using one is the owner's call, so a row that names one has to record
 * his decision. Add a tool here when its licence is anything but
 * free-for-any-use.
 */
export const SOURCES_WITH_CONDITIONS: readonly {
  readonly name: string;
  readonly pattern: RegExp;
}[] = [{ name: 'Hunyuan 3D', pattern: /hunyuan/i }];

/** How a row records that the owner accepted a licence's conditions. */
const OWNER_DECISION = /owner['’]?s decision/i;

/** File names under the public folder that are lists of assets, not assets. */
const NOT_ASSETS = new Set(['manifest.json']);

/** Kinds of file that count as an asset wherever they sit in the client's source. */
const ASSET_EXTENSIONS = new Set([
  'avif',
  'bin',
  'exr',
  'flac',
  'gif',
  'glb',
  'gltf',
  'hdr',
  'jpeg',
  'jpg',
  'ktx2',
  'm4a',
  'mp3',
  'mp4',
  'ogg',
  'opus',
  'otf',
  'png',
  'svg',
  'ttf',
  'wav',
  'webm',
  'webp',
  'woff',
  'woff2',
]);

export interface LicenceRow {
  /** The line of the log the row is on, counted from 1. */
  readonly line: number;
  readonly asset: string;
  /** The paths in the Files column, from the top of the repository. */
  readonly paths: readonly string[];
  readonly source: string;
  readonly licence: string;
  /** True when the row is marked "Not cleared for public release". */
  readonly notCleared: boolean;
  /**
   * The tool with licence conditions that the row names without recording the
   * owner's decision. Null when there is none, or the decision is recorded.
   */
  readonly undecided: string | null;
}

export interface LicenceIssue {
  readonly kind: 'unlisted' | 'notCleared' | 'incomplete' | 'undecided';
  readonly message: string;
}

function cells(line: string): string[] {
  // A table row: | a | b | c |. A bar inside a cell is written \|.
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

function isTableLine(line: string): boolean {
  return line.trim().startsWith('|');
}

function isDivider(line: string): boolean {
  return /^\|[\s:|-]+\|$/.test(line.trim());
}

function normalise(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Reads every table of the log that has a Files column and a Licence column. */
export function parseLicenceLog(markdown: string): LicenceRow[] {
  const rows: LicenceRow[] = [];
  const lines = markdown.split(/\r?\n/);
  let columns: { asset: number; files: number; source: number; licence: number } | null = null;

  lines.forEach((line, i) => {
    if (!isTableLine(line)) {
      columns = null;
      return;
    }
    if (isDivider(line)) return;
    const row = cells(line);
    if (columns === null) {
      // The first line of a table is its header.
      const names = row.map((cell) => cell.toLowerCase());
      const files = names.indexOf('files');
      const licence = names.indexOf('licence');
      if (files === -1 || licence === -1) {
        // Some other table, such as the list of code libraries.
        columns = { asset: -1, files: -1, source: -1, licence: -1 };
        return;
      }
      columns = {
        asset: names.indexOf('asset'),
        files,
        source: names.findIndex((name) => name.startsWith('made with')),
        licence,
      };
      return;
    }
    if (columns.files === -1) return;

    const source = row[columns.source] ?? '';
    const licence = row[columns.licence] ?? '';
    const paths = [...(row[columns.files] ?? '').matchAll(/`([^`]+)`/g)].map((match) =>
      normalise(match[1] ?? ''),
    );
    const named = SOURCES_WITH_CONDITIONS.find(
      (tool) => tool.pattern.test(source) || tool.pattern.test(licence),
    );
    rows.push({
      line: i + 1,
      asset: row[columns.asset] ?? '',
      paths,
      source,
      licence,
      notCleared: /not\s+cleared/i.test(licence),
      undecided: named !== undefined && !OWNER_DECISION.test(licence) ? named.name : null,
    });
  });
  return rows;
}

/** True when a path written in the log covers a file. */
export function covers(listed: string, file: string): boolean {
  if (listed.includes('*')) {
    const pattern = listed
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    return new RegExp(`^${pattern}$`).test(file);
  }
  const folder = listed.endsWith('/') ? listed : `${listed}/`;
  return file === listed || file.startsWith(folder);
}

/** True when a file of the repository is an asset that needs a row in the log. */
export function isAsset(file: string): boolean {
  const path = normalise(file);
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (path.startsWith('apps/client/public/')) return !NOT_ASSETS.has(name);
  if (!path.startsWith('apps/client/src/')) return false;
  return ASSET_EXTENSIONS.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
}

/**
 * Compares the log with the asset files that exist. `files` are paths from
 * the top of the repository, with forward slashes.
 */
export function checkLicences(
  rows: readonly LicenceRow[],
  files: readonly string[],
): LicenceIssue[] {
  const issues: LicenceIssue[] = [];

  for (const row of rows) {
    const missing: string[] = [];
    if (row.paths.length === 0) missing.push('which files it covers, in backticks');
    if (row.source === '') missing.push('what it was made with or taken from');
    if (row.licence === '') missing.push('its licence');
    if (missing.length > 0) {
      issues.push({
        kind: 'incomplete',
        message: `Line ${row.line} of the licence log ("${row.asset}") does not say ${missing.join(' or ')}.`,
      });
    }
    if (row.undecided !== null) {
      issues.push({
        kind: 'undecided',
        message:
          `Line ${row.line} of the licence log ("${row.asset}") names ${row.undecided}, whose licence sets ` +
          `conditions. Its Licence column must record the owner's decision to use it, in words that ` +
          `start "Owner's decision". See "Licences with conditions" in docs/licences.md.`,
      });
    }
  }

  // Report by folder, so that sixty models in one folder make one line.
  const unlisted = new Map<string, number>();
  const blocked = new Map<string, { count: number; line: number }>();
  for (const file of files.map(normalise).filter(isAsset).sort()) {
    const covering = rows.filter((row) => row.paths.some((path) => covers(path, file)));
    const folder = file.slice(0, file.lastIndexOf('/') + 1);
    if (covering.length === 0) {
      unlisted.set(file, 1);
      continue;
    }
    const bad = covering.find((row) => row.notCleared);
    if (bad !== undefined) {
      const entry = blocked.get(folder) ?? { count: 0, line: bad.line };
      entry.count += 1;
      blocked.set(folder, entry);
    }
  }

  for (const file of unlisted.keys()) {
    issues.push({
      kind: 'unlisted',
      message: `${file} is not in the licence log. Add a row for it to docs/licences.md.`,
    });
  }
  for (const [folder, entry] of blocked) {
    issues.push({
      kind: 'notCleared',
      message:
        `${entry.count} file${entry.count === 1 ? '' : 's'} in ${folder} may not go into a public build: ` +
        `line ${entry.line} of the licence log marks ${entry.count === 1 ? 'it' : 'them'} "Not cleared for public release".`,
    });
  }
  return issues;
}
