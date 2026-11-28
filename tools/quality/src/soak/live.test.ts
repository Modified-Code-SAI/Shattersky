/**
 * The soak of a live match, in short: a few matches on the match server,
 * with scripted players who send commands, drop out, come back and lie.
 * `pnpm soak:live` plays many more.
 */
import { describe, expect, it } from 'vitest';
import { runLiveSoak } from './live.ts';

/** These tests play whole matches. Give them room on a slow machine. */
const PLAYS_MATCHES = { timeout: 120_000 };

describe('the soak of a live match', () => {
  it('keeps every player in step with the server', PLAYS_MATCHES, () => {
    const report = runLiveSoak({ firstSeed: 1, matches: 12 });
    expect(report.failures).toEqual([]);

    // Each number is given as measured over these twelve matches, and over the
    // weakest twelve in a row among the first 36. A check that nothing went
    // wrong is worth little in a match where nothing happened.

    // The modes take turns, so twelve matches are four of each.
    expect(report.modes).toEqual({ duel: 4, freeForAll: 4, teams: 4 });

    // The players send commands and the server puts them into ticks.
    // Measured: 10955 of the 11507 sent. The weakest twelve: 10862.
    expect(report.ran).toBeGreaterThan(1000);

    // Wardens build, train squads and raid each other. Measured: 93
    // structures, 17 squads and 25 raids. The weakest twelve: 92, 13 and 18.
    expect(report.built).toBeGreaterThan(3);
    expect(report.trained).toBeGreaterThan(3);
    expect(report.raids).toBeGreaterThan(3);

    // Players lose the connection and take their seats back, and are sent the
    // match as it stands. Measured: 151 times. The weakest twelve: 129.
    expect(report.comebacks).toBeGreaterThan(10);

    // Now and then everyone is away at once. The match waits, and goes on when
    // one of them is back. Measured: 26 such moments. The weakest twelve: 21.
    expect(report.waits).toBeGreaterThan(0);

    // A player who sends a wrong checksum is found out and sent the match
    // again. Measured: 71 times. The weakest twelve: 60.
    expect(report.lies).toBeGreaterThan(3);
  });

  it('plays the same match again from the same seed', PLAYS_MATCHES, () => {
    const once = runLiveSoak({ firstSeed: 7, matches: 3, ticks: 600 });
    const again = runLiveSoak({ firstSeed: 7, matches: 3, ticks: 600 });
    expect(once.failures).toEqual([]);
    expect(again).toEqual(once);
  });
});
