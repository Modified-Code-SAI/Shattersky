/**
 * Older builds of the game, kept on the server.
 *
 * Why: Google rebuilds the server a few minutes after every change to main.
 * The game on the play link is published later, after all of main's checks,
 * so for a while a player's page is a build behind the server. Client and
 * server must play the same game data, or their simulations part ways. So
 * the server keeps the match engine of the last few content versions too,
 * and hands every connection to the engine of the build its page plays.
 *
 * How: when the container is built, `buildOlderEngines` reads main's history
 * for the last commit of each of the previous content versions, and bundles
 * the match host of each into one file, `engines/v<version>.mjs`. When the
 * server starts, `findOlderBuilds` lists those files. One is loaded the first
 * time a player of that build connects.
 *
 * `build-older.ts` runs the build from the command line.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TokenVerifier } from './auth.ts';
import type { Log } from './room.ts';
import type { Engine, EngineLoader } from './server.ts';
import type { StandingsBook } from './standings.ts';

/** The file whose `contentVersion` names a build of the game. */
export const VERSION_FILE = 'packages/data/src/content/index.ts';

/**
 * What of the repository a match engine is built from: the server, the
 * packages it shares with the game, the bots, and the compiler's settings.
 */
const ENGINE_SOURCES = [
  '/apps/server/src/',
  '/packages/',
  '/tools/balance/',
  '/tsconfig.base.json',
  '/tsconfig.json',
];

/** How far back in main's history to look, in commits. */
const HISTORY_DEPTH = 600;
/** The most commits whose version is read before giving up. */
const MAX_CANDIDATES = 60;

/** Extra host options forwarded to older build engines when supported. */
export interface OlderEngineOptions {
  readonly verifyToken?: TokenVerifier | null;
  readonly standings?: StandingsBook;
  readonly quickStartMs?: number;
}

/** What an engine file gives: the version it plays and a way to start its host. */
interface EngineModule {
  contentVersion: number;
  createEngine(options: { log: Log } & OlderEngineOptions): Engine;
}

/** A commit of main and the content version the game had there. */
export interface BuildAt {
  readonly commit: string;
  readonly version: number;
}

/** The content version written in the text of the version file. Null if none is. */
export function versionIn(source: string): number | null {
  const found = /\bcontentVersion:\s*(\d+)/.exec(source);
  return found?.[1] === undefined ? null : Number(found[1]);
}

/**
 * Picks the builds to keep. `candidates` are commits of main, newest first.
 * For each version older than `current`, the newest commit that has it is
 * kept, until there are `keep` of them.
 */
export function chooseBuilds(
  candidates: readonly BuildAt[],
  current: number,
  keep: number,
): BuildAt[] {
  const kept: BuildAt[] = [];
  for (const candidate of candidates) {
    if (kept.length >= keep) break;
    if (candidate.version >= current) continue;
    if (kept.some((each) => each.version === candidate.version)) continue;
    kept.push(candidate);
  }
  return kept;
}

/** The name of the engine file for a content version. */
export function engineFile(version: number): string {
  return `v${version}.mjs`;
}

/**
 * The file an engine is bundled from: the match host of that build, with its
 * bots if that build had them.
 */
export function engineEntry(serverSource: string, hasBots: boolean): string {
  const from = (file: string): string =>
    JSON.stringify(join(serverSource, file).replaceAll('\\', '/'));
  return [
    `import { GAME_DATA } from '@shattersky/data';`,
    `import { MatchHost } from ${from('host.ts')};`,
    hasBots ? `import { wardenBots } from ${from('bots.ts')};` : '',
    `export const contentVersion = GAME_DATA.contentVersion;`,
    `export function createEngine(options) {`,
    `  return new MatchHost({`,
    `    log: options.log,`,
    `    createBot: ${hasBots ? 'wardenBots()' : 'null'},`,
    `    ...(options.verifyToken === undefined ? {} : { verifyToken: options.verifyToken }),`,
    `    ...(options.standings === undefined ? {} : { standings: options.standings }),`,
    `    ...(options.quickStartMs === undefined ? {} : { quickStartMs: options.quickStartMs }),`,
    `  });`,
    `}`,
    '',
  ].join('\n');
}

/**
 * Lists the older builds in a folder of engine files. Each is loaded when it
 * is first asked for. A folder that is not there holds none.
 */
export function findOlderBuilds(
  folder: string,
  log: Log,
  options: OlderEngineOptions = {},
): Map<number, EngineLoader> {
  const builds = new Map<number, EngineLoader>();
  let files: string[];
  try {
    files = readdirSync(folder);
  } catch {
    return builds;
  }
  for (const file of files) {
    const found = /^v(\d+)\.mjs$/.exec(file);
    if (found?.[1] === undefined) continue;
    const version = Number(found[1]);
    if (!Number.isSafeInteger(version) || file !== engineFile(version)) continue;
    builds.set(version, () => loadEngine(join(folder, file), version, log, options));
  }
  return builds;
}

/** Loads one engine file and starts its host. Its log lines name the build. */
export async function loadEngine(
  file: string,
  version: number,
  log: Log,
  options: OlderEngineOptions = {},
): Promise<Engine> {
  const loaded = (await import(pathToFileURL(file).href)) as EngineModule;
  if (loaded.contentVersion !== version) {
    throw new Error(`${file} plays content version ${loaded.contentVersion}, not ${version}.`);
  }
  return loaded.createEngine({
    ...options,
    log: (event, details) => log(event, { ...details, build: version }),
  });
}

export interface BuildOlderOptions {
  /** Where main's history is read from: the repository's address, or a folder. */
  readonly repository: string;
  /** The content version of the build being made now. Only older ones are kept. */
  readonly current: number;
  /** How many older versions to keep. */
  readonly keep: number;
  /** The folder the engine files are written to. */
  readonly out: string;
  /** A folder to work in. It is emptied first and removed when finished. */
  readonly work: string;
  /** Is given a line for each thing that happens. */
  readonly say?: (line: string) => void;
}

/**
 * Bundles the match engine of each of the last few content versions from
 * main's history. Returns the versions it wrote, newest first.
 *
 * It fetches as little as it can: the commits, and only the files of the
 * folders an engine is built from. A version whose engine cannot be bundled
 * or does not start is left out, and said so.
 */
export async function buildOlderEngines(options: BuildOlderOptions): Promise<number[]> {
  const say = options.say ?? (() => undefined);
  const work = resolve(options.work);
  const history = join(work, 'history');
  const out = resolve(options.out);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(out, { recursive: true });

  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', history, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });

  try {
    // 1. Main's history, with no files yet. The network gets three tries.
    for (let attempt = 1; ; attempt += 1) {
      try {
        rmSync(history, { recursive: true, force: true });
        execFileSync(
          'git',
          [
            'clone',
            '--quiet',
            '--filter=blob:none',
            '--no-checkout',
            '--single-branch',
            '--branch',
            'main',
            `--depth=${HISTORY_DEPTH}`,
            '--',
            options.repository,
            history,
          ],
          { stdio: ['ignore', 'inherit', 'inherit'] },
        );
        break;
      } catch (error) {
        if (attempt >= 3) throw error;
        say(`Main's history could not be fetched. Trying again.`);
      }
    }

    // 2. The newest commit of each older version. A version ends where the
    //    version file next changes, so only those places are looked at.
    const changes = git('log', '--first-parent', '--format=%H', 'main', '--', VERSION_FILE)
      .split('\n')
      .filter((line) => line !== '');
    const places = ['main', ...changes.map((commit) => `${commit}^`)].slice(0, MAX_CANDIDATES);
    const candidates: BuildAt[] = [];
    for (const place of places) {
      let version: number | null;
      try {
        version = versionIn(git('show', `${place}:${VERSION_FILE}`));
      } catch {
        // History ends here, or the file was somewhere else then.
        break;
      }
      if (version === null) break;
      candidates.push({ commit: git('rev-parse', place).trim(), version });
      if (chooseBuilds(candidates, options.current, options.keep).length >= options.keep) break;
    }
    const builds = chooseBuilds(candidates, options.current, options.keep);
    if (builds.length === 0) {
      say(`Main's history holds no content version older than ${options.current}.`);
      return [];
    }

    // 3. Bundle each one from its own source.
    const { build } = await import('esbuild');
    git('sparse-checkout', 'set', '--no-cone', ...ENGINE_SOURCES);
    const written: number[] = [];
    for (const { commit, version } of builds) {
      const file = join(out, engineFile(version));
      try {
        git('checkout', '--quiet', '--force', '--detach', commit);
        const serverSource = join(history, 'apps/server/src');
        if (!existsSync(join(serverSource, 'host.ts'))) {
          // Nothing older has a match server either.
          say(`Version ${version} and those before it are from before the match server.`);
          break;
        }
        const entry = join(work, `entry-v${version}.mjs`);
        writeFileSync(entry, engineEntry(serverSource, existsSync(join(serverSource, 'bots.ts'))));
        await build({
          entryPoints: [entry],
          outfile: file,
          bundle: true,
          platform: 'node',
          format: 'esm',
          target: 'node22',
          logLevel: 'warning',
          alias: workspaceEntries(history),
        });
        // Start it once, to be sure the server will be able to.
        const engine = await loadEngine(file, version, () => undefined);
        engine.advance(0);
        engine.closeAll('Only a try.');
        written.push(version);
        say(`Version ${version}: built from ${commit.slice(0, 7)}.`);
      } catch (error) {
        rmSync(file, { force: true });
        say(
          `Version ${version} (${commit.slice(0, 7)}) could not be built, and is left out: ` +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    }
    return written;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Where each of the repository's own packages starts, by its name, in a copy
 * of the repository: what a bundler needs to follow `@shattersky/...` there.
 */
export function workspaceEntries(root: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const group of ['packages', 'tools', 'apps']) {
    let names: string[];
    try {
      names = readdirSync(join(root, group));
    } catch {
      continue;
    }
    for (const name of names) {
      const folder = join(root, group, name);
      let manifest: { name?: unknown; exports?: unknown };
      try {
        manifest = JSON.parse(
          readFileSync(join(folder, 'package.json'), 'utf8'),
        ) as typeof manifest;
      } catch {
        continue;
      }
      const start =
        typeof manifest.exports === 'string'
          ? manifest.exports
          : (manifest.exports as Record<string, unknown> | undefined)?.['.'];
      if (typeof manifest.name === 'string' && typeof start === 'string') {
        entries[manifest.name] = join(folder, start);
      }
    }
  }
  return entries;
}
