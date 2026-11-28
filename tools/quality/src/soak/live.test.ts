/**
 * The soak of a live match, in short: a few matches on the match server,
 * with the server's own bots and with scripted players who send commands,
 * drop out, come back, stay away, leave and lie. `pnpm soak:live` plays many
 * more.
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

    // Players and bots send commands and the server puts them into ticks.
    // Measured: 10102, of them 877 from bots. The weakest twelve: 7853 and 763.
    expect(report.ran).toBeGreaterThan(1000);
    expect(report.botCommands).toBeGreaterThan(100);

    // Wardens build, train squads and raid each other. Measured: 683
    // structures, 89 squads and 20 raids. The weakest twelve: 624, 70 and 16.
    expect(report.built).toBeGreaterThan(30);
    expect(report.trained).toBeGreaterThan(3);
    expect(report.raids).toBeGreaterThan(3);

    // Players lose the connection and take their seats back, and are sent the
    // match as it stands. Measured: 74 times. The weakest twelve: 74.
    expect(report.comebacks).toBeGreaterThan(10);

    // Often everyone is away at once: a player alone with bots has only to
    // lose the connection. The match waits, and goes on when one of them is
    // back. Measured: 2092 such moments. The weakest twelve: 1525.
    expect(report.waits).toBeGreaterThan(100);

    // A player who sends a wrong checksum is found out and sent the match
    // again. Measured: 38 times. The weakest twelve: 21.
    expect(report.lies).toBeGreaterThan(3);

    // A bot plays every seat nobody took. Measured: 15 seats. The weakest
    // twelve: 11.
    expect(report.bots).toBeGreaterThan(3);

    // A player who leaves for good is replaced by a bot. Measured: 6 players.
    // The weakest twelve: 6.
    expect(report.leavers).toBeGreaterThan(3);

    // A bot stands in for a player who stays away, and stops when they are
    // back. Measured: 11 times. The weakest twelve: 9. A stand-in seldom has
    // anything to do in so short a time (2 commands here, none in most
    // matches), so no number is asked of its commands. The 100 matches of
    // `pnpm soak:live` hold a few dozen.
    expect(report.standIns).toBeGreaterThan(3);
  });

  it('plays the same match again from the same seed', PLAYS_MATCHES, () => {
    const once = runLiveSoak({ firstSeed: 7, matches: 3, ticks: 600 });
    const again = runLiveSoak({ firstSeed: 7, matches: 3, ticks: 600 });
    expect(once.failures).toEqual([]);
    expect(again).toEqual(once);
  });
});
