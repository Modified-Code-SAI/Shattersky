/**
 * The real server, on real sockets on this machine: two players find each
 * other by a code, play, and one of them loses the line and comes back.
 */
import type { ServerMessage } from '@shattersky/protocol';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION } from '@shattersky/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { ScriptedPlayer } from './scripted-player.ts';
import { MATCH_PATH, startServer, type RunningServer } from './server.ts';

let server: RunningServer | null = null;
const open: WebSocket[] = [];

afterEach(async () => {
  for (const socket of open.splice(0)) socket.terminate();
  await server?.close();
  server = null;
});

/** Starts a server on a free port, with ticks of 2 ms so that a test is quick. */
async function start(): Promise<RunningServer> {
  server = await startServer({ port: 0, tickMs: 2 });
  return server;
}

/** Opens a socket to the server and puts a scripted player on it. */
function dial(port: number, origin?: string): Promise<{ player: ScriptedPlayer; ws: WebSocket }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${MATCH_PATH}`, { origin });
    open.push(ws);
    const player = new ScriptedPlayer();
    player.attach((text) => ws.send(text));
    ws.on('message', (frame) => {
      player.take(JSON.parse((frame as Buffer).toString('utf8')) as ServerMessage);
    });
    ws.on('close', (_code, reason) => {
      player.closedBecause = reason.toString('utf8');
    });
    ws.once('open', () => resolve({ player, ws }));
    ws.once('error', reject);
  });
}

/** Waits until something is true, looking every few milliseconds. */
async function until(what: string, check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting until ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('the match server on real sockets', () => {
  it('says that it is up, and which build it runs', async () => {
    const { port } = await start();
    const response = await fetch(`http://127.0.0.1:${port}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(await response.json()).toEqual({
      name: 'shattersky-match',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      alsoPlays: [],
      matches: 0,
      players: 0,
    });
    expect((await fetch(`http://127.0.0.1:${port}/elsewhere`)).status).toBe(404);
  });

  it('plays a match between two players, and takes one back after a dropped line', async () => {
    const { port, host } = await start();
    const anna = await dial(port);
    const ben = await dial(port);

    anna.player.create('Anna', 'duel', 2);
    await until('Anna is seated', () => anna.player.lobby !== null);
    const code = anna.player.lobby!.code;
    ben.player.join('Ben', code);
    await until('both are in the lobby', () => anna.player.lobby!.seats[1]!.kind === 'human');
    anna.player.start();
    await until('the match begins', () => anna.player.sim !== null && ben.player.sim !== null);

    anna.player.command({
      type: 'placeStructure',
      structureType: 'quarry',
      tile: { tx: 25, ty: 24 },
      facing: 0,
    });
    await until('both have played a while', () => anna.player.tick > 60 && ben.player.tick > 60);
    expect(ben.player.ran).toHaveLength(1);
    expect(ben.player.ran[0]).toMatchObject({ player: 0, seq: 1 });

    // Ben's line goes dead with no goodbye.
    ben.ws.terminate();
    await until('the server notices', () => anna.player.lobby!.seats[1]!.connected === false);
    const missed = anna.player.tick;

    const again = await dial(port);
    again.player.comeBack(code, ben.player.token!);
    await until('Ben is back in step', () => again.player.tick > missed + 40);
    expect(again.player.seat).toBe(1);
    expect(anna.player.lobby!.seats[1]!.connected).toBe(true);

    // Stop the clock by taking both away, then compare all three copies.
    const room = host.room(code)!;
    await until('a checksum has gone round', () => again.player.tick % 20 === 0);
    expect(anna.player.desyncs + again.player.desyncs).toBe(0);
    anna.ws.terminate();
    again.ws.terminate();
    await until('the match waits', () => room.connected === 0);
    expect(room.state).toBe('running');
    expect(room.tickNumber).toBeGreaterThanOrEqual(again.player.tick);
  });

  it('turns away a page from a site that is not the game', async () => {
    const { port } = await start();
    await expect(dial(port, 'https://example.com')).rejects.toThrow(/403/);
    // The game's own site, a developer's own machine, and a program with no page may connect.
    await expect(dial(port, 'https://modified-code-sai.github.io')).resolves.toBeDefined();
    await expect(dial(port, 'http://localhost:5173')).resolves.toBeDefined();
    await expect(dial(port)).resolves.toBeDefined();
  });

  it('answers only on its own path', async () => {
    const { port } = await start();
    const elsewhere = new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/other`);
      open.push(ws);
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await expect(elsewhere).rejects.toThrow(/404/);
  });

  it('closes a connection that sends something other than text', async () => {
    const { port } = await start();
    const { player, ws } = await dial(port);
    ws.send(Buffer.from([1, 2, 3]));
    await until('the server hangs up', () => player.closedBecause !== null);
    expect(player.closedBecause).toBe('Text only.');
  });

  it('serves /health and /metrics JSON endpoints with live room and connection counts', async () => {
    const { port } = await start();

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({
      name: 'shattersky-match',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
    });

    const metricsBefore = await fetch(`http://127.0.0.1:${port}/metrics`);
    expect(metricsBefore.status).toBe(200);
    const bodyBefore = (await metricsBefore.json()) as Record<string, unknown>;
    expect(bodyBefore).toMatchObject({
      ok: true,
      draining: false,
      activeRooms: 0,
      connections: 0,
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
    });
    expect(typeof bodyBefore.uptimeMs).toBe('number');
    expect(bodyBefore.uptimeMs as number).toBeGreaterThanOrEqual(0);

    const anna = await dial(port);
    anna.player.create('Anna', 'duel', 2);
    await until('Anna is seated', () => anna.player.lobby !== null);

    const metricsDuring = (await (
      await fetch(`http://127.0.0.1:${port}/metrics`)
    ).json()) as Record<string, unknown>;
    expect(metricsDuring).toMatchObject({
      ok: true,
      draining: false,
      activeRooms: 1,
      connections: 1,
    });
  });

  it('rejects omitted Origin and localhost in strict production mode (allowLocalOrigins: false)', async () => {
    server = await startServer({
      port: 0,
      tickMs: 2,
      allowLocalOrigins: false,
      allowedOrigins: ['https://modified-code-sai.github.io'],
    });
    const { port } = server;

    await expect(dial(port)).rejects.toThrow(/403/);
    await expect(dial(port, 'http://localhost:5173')).rejects.toThrow(/403/);
    await expect(dial(port, 'https://example.com')).rejects.toThrow(/403/);
    await expect(dial(port, 'https://modified-code-sai.github.io')).resolves.toBeDefined();
  });

  it('drains gracefully on beginDrain: refuses new matches, waits for active room to finish, then closes', async () => {
    const running = await start();
    const { port } = running;

    const anna = await dial(port);
    const ben = await dial(port);
    anna.player.create('Anna', 'duel', 2);
    await until('Anna is seated', () => anna.player.lobby !== null);
    ben.player.join('Ben', anna.player.lobby!.code);
    await until('Ben joined', () => anna.player.lobby!.seats[1]!.kind === 'human');
    anna.player.start();
    await until('match started', () => anna.player.sim !== null && ben.player.sim !== null);

    // Begin draining with a generous timeout while the active match is running.
    let drained = false;
    const drainPromise = running.beginDrain(5_000).then(() => {
      drained = true;
    });

    // /health returns 503 while /metrics reports draining=true and activeRooms=1.
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(503);
    const metrics = (await (await fetch(`http://127.0.0.1:${port}/metrics`)).json()) as Record<
      string,
      unknown
    >;
    expect(metrics).toMatchObject({ ok: false, draining: true, activeRooms: 1 });

    // New room creation and quick-match joins are refused with serverBusy.
    const newcomer = await dial(port);
    newcomer.player.create('Newcomer', 'duel', 2);
    newcomer.player.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Newcomer',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    await until('newcomer refused', () => newcomer.player.errors.length >= 2);
    expect(newcomer.player.errors).toEqual(['serverBusy', 'serverBusy']);

    // Existing match is still advancing and drain has not prematurely closed the server.
    const tickBefore = anna.player.tick;
    await until(
      'existing match continues running during drain',
      () => anna.player.tick > tickBefore + 5,
    );
    expect(drained).toBe(false);

    // Once existing players finish/leave so activeRooms reaches 0, beginDrain completes cleanly.
    anna.player.say({ type: 'leave' });
    ben.player.say({ type: 'leave' });
    await drainPromise;
    expect(drained).toBe(true);
    server = null;
  });

  it('closes remaining active rooms once beginDrain timeoutMs expires', async () => {
    const running = await start();
    const { port } = running;

    const anna = await dial(port);
    anna.player.create('Anna', 'duel', 2);
    await until('Anna is seated', () => anna.player.lobby !== null);

    const started = performance.now();
    await running.beginDrain(80);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(60);
    expect(running.host.rooms).toBe(0);
    server = null;
  });
});
