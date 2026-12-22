/**
 * Older builds of the game on the server: which commits are chosen, how the
 * engine files are found, and that a connection reaches the matches of the
 * build its page plays.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION, type ServerMessage } from '@shattersky/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MatchHost } from './host.ts';
import { checkLiveServer } from './live-check.ts';
import {
  chooseBuilds,
  engineEntry,
  engineFile,
  findOlderBuilds,
  versionIn,
  workspaceEntries,
} from './older-builds.ts';
import { MATCH_PATH, startServer, type RunningServer } from './server.ts';

const NOW = GAME_DATA.contentVersion;
/** The game as it was one content version ago, as far as the server can tell. */
const BEFORE = { ...GAME_DATA, contentVersion: NOW - 1 };

let server: RunningServer | null = null;
const open: WebSocket[] = [];
const folders: string[] = [];

afterEach(async () => {
  for (const socket of open.splice(0)) socket.terminate();
  await server?.close();
  server = null;
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** Opens a socket and collects what the server says on it. */
function dial(port: number): Promise<{ ws: WebSocket; heard: ServerMessage[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${MATCH_PATH}`);
    open.push(ws);
    const heard: ServerMessage[] = [];
    ws.on('message', (frame) => {
      heard.push(JSON.parse((frame as Buffer).toString('utf8')) as ServerMessage);
    });
    ws.once('open', () => resolve({ ws, heard }));
    ws.once('error', reject);
  });
}

async function until(what: string, check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting until ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function create(contentVersion: number): string {
  return JSON.stringify({
    type: 'createMatch',
    protocolVersion: PROTOCOL_VERSION,
    contentVersion,
    name: 'Anna',
    mode: 'duel',
    seats: 2,
    length: 'quick',
  });
}

describe('choosing the older builds to keep', () => {
  it('reads the content version out of the data file', () => {
    expect(versionIn('export const GAME_DATA = {\n  contentVersion: 21,\n  units,')).toBe(21);
    expect(versionIn('nothing of the kind')).toBeNull();
  });

  it('keeps the newest commit of each version before this one, and no more than asked', () => {
    const history = [
      { commit: 'tip', version: 22 },
      { commit: 'f', version: 21 },
      { commit: 'e', version: 20 },
      { commit: 'd', version: 20 },
      { commit: 'c', version: 19 },
      { commit: 'b', version: 18 },
    ];
    // Main has moved on to 22 since this build of 21 was begun.
    expect(chooseBuilds(history, 21, 2)).toEqual([
      { commit: 'e', version: 20 },
      { commit: 'c', version: 19 },
    ]);
    expect(chooseBuilds(history, 21, 5).map((each) => each.version)).toEqual([20, 19, 18]);
    expect(chooseBuilds(history, 18, 5)).toEqual([]);
    expect(chooseBuilds(history, 21, 0)).toEqual([]);
  });

  it('writes an engine from the host of that build, with its bots if it had them', () => {
    const withBots = engineEntry('/old/apps/server/src', true);
    expect(withBots).toContain(`from "/old/apps/server/src/host.ts"`);
    expect(withBots).toContain('createBot: wardenBots()');
    const without = engineEntry('/old/apps/server/src', false);
    expect(without).not.toContain('bots.ts');
    expect(without).toContain('createBot: null');
  });

  it("finds where this repository's own packages start", () => {
    const entries = workspaceEntries(join(import.meta.dirname, '../../..'));
    expect(entries['@shattersky/sim']).toMatch(/packages[/\\]sim[/\\]src[/\\]index\.ts$/);
    expect(entries['@shattersky/balance']).toMatch(/tools[/\\]balance[/\\]src[/\\]index\.ts$/);
  });
});

describe('the engine files of older builds', () => {
  it('lists them by version, loads one when asked, and refuses one that is mislabelled', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'engines-'));
    folders.push(folder);
    const engine = (version: number): string =>
      `export const contentVersion = ${version};\n` +
      `export function createEngine(options) {\n` +
      `  options.log('started', { answer: 42 });\n` +
      `  return { rooms: 0, players: 0, advance() {}, closeAll() {}, connect() {} };\n}\n`;
    writeFileSync(join(folder, engineFile(19)), engine(19));
    writeFileSync(join(folder, engineFile(18)), engine(17));
    writeFileSync(join(folder, 'notes.txt'), 'not an engine');

    const logged: unknown[] = [];
    const builds = findOlderBuilds(folder, (event, details) => logged.push([event, details]));
    expect([...builds.keys()].sort()).toEqual([18, 19]);
    await expect(builds.get(19)!()).resolves.toMatchObject({ rooms: 0 });
    // Its log lines say which build they come from.
    expect(logged).toEqual([['started', { answer: 42, build: 19 }]]);
    await expect(builds.get(18)!()).rejects.toThrow(/content version 17, not 18/);

    expect(findOlderBuilds(join(folder, 'missing'), () => undefined).size).toBe(0);
  });
});

describe('a server that keeps an older build', () => {
  /** A server of this build that also plays the one before it. */
  async function start(): Promise<{ port: number; older: MatchHost; loads: () => number }> {
    // Its matches tick as fast as this server's, as in the tests of the server.
    const older = new MatchHost({ data: BEFORE, tickMs: 2 });
    let loads = 0;
    server = await startServer({
      port: 0,
      tickMs: 2,
      olderBuilds: new Map([
        [
          BEFORE.contentVersion,
          () => {
            loads += 1;
            return Promise.resolve(older);
          },
        ],
      ]),
    });
    return { port: server.port, older, loads: () => loads };
  }

  it('hands each page to the matches of its own build', async () => {
    const { port, older, loads } = await start();
    const status = (): Promise<Record<string, unknown>> =>
      fetch(`http://127.0.0.1:${port}/`).then((r) => r.json() as Promise<Record<string, unknown>>);
    expect(await status()).toMatchObject({ contentVersion: NOW, alsoPlays: [NOW - 1], matches: 0 });
    // Nothing is loaded until somebody needs it.
    expect(loads()).toBe(0);

    const stale = await dial(port);
    stale.ws.send(create(NOW - 1));
    await until('the page of the older build is seated', () => stale.heard.length > 0);
    expect(stale.heard[0]).toMatchObject({ type: 'seated', player: 0 });
    expect(older.rooms).toBe(1);
    expect(server!.host.rooms).toBe(0);

    const fresh = await dial(port);
    fresh.ws.send(create(NOW));
    await until('the page of this build is seated', () => fresh.heard.length > 0);
    expect(fresh.heard[0]).toMatchObject({ type: 'seated', player: 0 });
    expect(server!.host.rooms).toBe(1);

    // A second page of the older build finds the first one's match by its code.
    const code = (stale.heard[0] as { lobby: { code: string } }).lobby.code;
    const friend = await dial(port);
    friend.ws.send(
      JSON.stringify({
        type: 'joinMatch',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: NOW - 1,
        name: 'Ben',
        code,
      }),
    );
    await until('the friend is seated', () => friend.heard.length > 0);
    expect(friend.heard[0]).toMatchObject({ type: 'seated', player: 1 });
    expect(loads()).toBe(1);

    // Their match runs on the same clock as everyone's.
    stale.ws.send(JSON.stringify({ type: 'startMatch' }));
    await until('the older match ticks', () => friend.heard.some((m) => m.type === 'tick'));
    expect(await status()).toMatchObject({ matches: 2, players: 3 });
  });

  it('turns away a build it does not keep, and one that is newer than itself', async () => {
    const { port } = await start();
    for (const version of [NOW - 2, NOW + 1]) {
      const page = await dial(port);
      page.ws.send(create(version));
      await until('the page is answered', () => page.heard.length > 0);
      expect(page.heard[0]).toEqual({ type: 'error', reason: 'wrongVersion' });
    }
  });

  it('falls back to its own build when an older one will not load', async () => {
    const logged: string[] = [];
    server = await startServer({
      port: 0,
      tickMs: 2,
      log: (event) => logged.push(event),
      olderBuilds: new Map([[NOW - 1, () => Promise.reject(new Error('The file is broken.'))]]),
    });
    const page = await dial(server.port);
    page.ws.send(create(NOW - 1));
    await until('the page is answered', () => page.heard.length > 0);
    expect(page.heard[0]).toEqual({ type: 'error', reason: 'wrongVersion' });
    expect(logged).toContain('olderBuildFailed');
  });

  it('passes the live check for a page of the older build', async () => {
    const { port } = await start();
    const report = await checkLiveServer({
      address: `http://127.0.0.1:${port}`,
      stepTimeoutMs: 5000,
      data: BEFORE,
      bots: false,
    });
    expect(report.problem).toBeNull();
    expect(report.status).toMatchObject({ contentVersion: NOW, alsoPlays: [NOW - 1] });
  });
});
