import { describe, expect, it } from 'vitest';
import { ServerWatch, readStatus, statusAddress, type Ask } from './server-status.ts';

const VERSIONS = { protocolVersion: 3, contentVersion: 20 };

describe('where a match server answers plain questions', () => {
  it('is the host of its line, over https for a safe line', () => {
    expect(statusAddress('wss://match.example.org/match')).toBe('https://match.example.org/');
    expect(statusAddress('ws://localhost:8080/match')).toBe('http://localhost:8080/');
  });

  it('is nowhere for the stand-in, and with no server at all', () => {
    expect(statusAddress('loopback')).toBeNull();
    expect(statusAddress(null)).toBeNull();
  });
});

describe('the answer of a match server', () => {
  it('says who is playing when the game is the same', () => {
    const body = { name: 'shattersky-match', ...VERSIONS, matches: 2, players: 5 };
    expect(readStatus(body, VERSIONS)).toEqual({ state: 'up', matches: 2, players: 5 });
  });

  it('says the game is being updated when a version differs', () => {
    expect(
      readStatus({ ...VERSIONS, contentVersion: 21, matches: 0, players: 0 }, VERSIONS),
    ).toEqual({ state: 'updating' });
    expect(readStatus({ ...VERSIONS, protocolVersion: 4 }, VERSIONS)).toEqual({
      state: 'updating',
    });
  });

  it('plays a page a few versions behind, when the server says it also plays that one', () => {
    const behind = { ...VERSIONS, contentVersion: 19 };
    const body = { ...VERSIONS, contentVersion: 21, alsoPlays: [20, 19], matches: 1, players: 2 };
    expect(readStatus(body, behind)).toEqual({ state: 'up', matches: 1, players: 2 });
    expect(readStatus(body, { ...VERSIONS, contentVersion: 18 })).toEqual({ state: 'updating' });
    // A list that is not a list is no list.
    expect(readStatus({ ...body, alsoPlays: '19' }, behind)).toEqual({ state: 'updating' });
  });

  it('counts anything else as silence, and a bad count as none', () => {
    expect(readStatus('<html>', VERSIONS)).toEqual({ state: 'silent' });
    expect(readStatus({ matches: 1 }, VERSIONS)).toEqual({ state: 'silent' });
    expect(readStatus({ ...VERSIONS, matches: -3, players: 'many' }, VERSIONS)).toEqual({
      state: 'up',
      matches: 0,
      players: 0,
    });
  });
});

/** An `ask` whose answers the test gives one by one. */
function asker() {
  const waiting: { address: string; answer(body: unknown): void; fail(): void }[] = [];
  const ask: Ask = (address) =>
    new Promise((resolve, reject) => {
      waiting.push({ address, answer: resolve, fail: () => reject(new Error('no answer')) });
    });
  return { ask, waiting };
}

/** Lets the promises that are settled run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the watch on a match server', () => {
  it('asks once at a time, and tells when it knows more', async () => {
    const { ask, waiting } = asker();
    let changes = 0;
    const watch = new ServerWatch('wss://match.example.org/match', VERSIONS, () => changes++, ask);
    expect(watch.status).toEqual({ state: 'unknown' });

    watch.ask();
    watch.ask();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]?.address).toBe('https://match.example.org/');
    expect(watch.status).toEqual({ state: 'asking' });

    waiting[0]?.answer({ ...VERSIONS, matches: 1, players: 2 });
    await settle();
    expect(watch.status).toEqual({ state: 'up', matches: 1, players: 2 });
    expect(changes).toBe(2);
  });

  it('says the server is silent when the asking fails, and can ask again', async () => {
    const { ask, waiting } = asker();
    const watch = new ServerWatch('ws://localhost:8080/match', VERSIONS, () => undefined, ask);
    watch.ask();
    waiting[0]?.fail();
    await settle();
    expect(watch.status).toEqual({ state: 'silent' });

    watch.ask();
    waiting[1]?.answer({ ...VERSIONS, matches: 0, players: 0 });
    await settle();
    expect(watch.status).toEqual({ state: 'up', matches: 0, players: 0 });
  });

  it('asks nobody for the stand-in', () => {
    const { ask, waiting } = asker();
    const watch = new ServerWatch('loopback', VERSIONS, () => undefined, ask);
    watch.ask();
    expect(waiting).toHaveLength(0);
    expect(watch.status).toEqual({ state: 'unknown' });
  });
});
