/**
 * The check that plays a match on a live server, tried here on a server on
 * this machine: it passes on a good one and says what is wrong with a bad one.
 */
import { GAME_DATA } from '@shattersky/data';
import { afterEach, describe, expect, it } from 'vitest';
import { wardenBots } from './bots.ts';
import { checkLiveServer, socketAddress } from './live-check.ts';
import { startServer, type RunningServer } from './server.ts';

let server: RunningServer | null = null;

afterEach(async () => {
  await server?.close();
  server = null;
});

describe('the check of a live match server', () => {
  it('plays a match with a drop and a return, and reports what it measured', async () => {
    server = await startServer({ port: 0, tickMs: 2, createBot: wardenBots() });
    const said: string[] = [];
    const report = await checkLiveServer({
      address: `http://127.0.0.1:${server.port}`,
      stepTimeoutMs: 5000,
      say: (line) => said.push(line),
    });
    expect(report.problem).toBeNull();
    expect(report.ok).toBe(true);
    expect(report.code).toMatch(/^[A-Z]{5}$/);
    expect(report.ticks).toBeGreaterThan(100);
    expect(report.playedBot).toBe(true);
    expect(report.checksumsAgreed).toBeGreaterThanOrEqual(8);
    expect(report.checksumsDiffered).toBe(0);
    expect(report.ticksPerSecond).toBeGreaterThan(20);
    expect(report.roundTripMs).not.toBeNull();
    expect(said.some((line) => line.includes('back in step'))).toBe(true);
    // Both players said goodbye, so the server holds nobody.
    expect(server.host.players).toBe(0);
  });

  it('connects cleanly when the server enforces strict production origins', async () => {
    server = await startServer({
      port: 0,
      tickMs: 2,
      allowLocalOrigins: false,
      createBot: wardenBots(),
    });
    const report = await checkLiveServer({
      address: `http://127.0.0.1:${server.port}`,
      stepTimeoutMs: 5000,
    });
    expect(report.problem).toBeNull();
    expect(report.ok).toBe(true);
    expect(report.playedBot).toBe(true);
    expect(server.host.players).toBe(0);
  });

  it('says so when the server has no bots, and can leave that match out', async () => {
    server = await startServer({ port: 0, tickMs: 2 });
    const address = `http://127.0.0.1:${server.port}`;
    const report = await checkLiveServer({ address, stepTimeoutMs: 5000 });
    expect(report.ok).toBe(false);
    expect(report.problem).toContain('no bots');
    const without = await checkLiveServer({ address, stepTimeoutMs: 5000, bots: false });
    expect(without.problem).toBeNull();
    expect(without.playedBot).toBe(false);
  });

  it('says so when the server is another build of the game', async () => {
    const other = { ...GAME_DATA, contentVersion: GAME_DATA.contentVersion + 1 };
    server = await startServer({ port: 0, tickMs: 2, data: other });
    const report = await checkLiveServer({ address: `http://127.0.0.1:${server.port}` });
    expect(report.ok).toBe(false);
    expect(report.problem).toContain(`content version ${other.contentVersion}`);
    expect(report.status?.contentVersion).toBe(other.contentVersion);
    expect(report.code).toBeNull();
  });

  it('says so when nothing answers', async () => {
    const gone = await startServer({ port: 0 });
    const address = `http://127.0.0.1:${gone.port}`;
    await gone.close();
    const report = await checkLiveServer({ address });
    expect(report.ok).toBe(false);
    expect(report.problem).toContain('did not answer');
    expect(report.status).toBeNull();
  });

  it('finds the socket address from the server address', () => {
    expect(socketAddress('https://example.run.app')).toBe('wss://example.run.app/match');
    expect(socketAddress('http://localhost:8080/')).toBe('ws://localhost:8080/match');
  });
});
