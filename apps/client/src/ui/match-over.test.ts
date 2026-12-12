import type { PlayerView, RaidView, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { QUICK_MATCH_TICKS, skirmishScenario, teamScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { matchOverOf, recordOf } from './match-over.ts';

/** A skirmish with nobody watching. */
function play() {
  const session = new Session(
    { ...skirmishScenario(1), autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  return { session, player };
}

/** A raid that is over, with only what a test cares about said. */
function raid(id: number, more: Partial<RaidView>): RaidView {
  return {
    id,
    attackers: [0],
    defender: 1,
    island: more.defender ?? 1,
    phase: 'ended',
    phaseEndsTick: null,
    sigils: [],
    renownSigils: 3,
    destroyed: 0,
    destructible: 10,
    loot: { skystone: 0, aether: 0, starshards: 0 },
    endReason: 'timeUp',
    teamBondCharge: 0,
    teamBondActive: false,
    teamComboCount: 0,
    ...more,
  };
}

/** The skirmish's world at the end of a match that held these raids. */
function ended(raids: readonly RaidView[], renown: readonly number[] = [0, 0]): WorldView {
  const world = play().session.sim.world;
  return {
    ...world,
    match: { ...world.match, phase: 'ended', phaseEndsTick: null },
    players: world.players.map((seat, i) => ({ ...seat, renown: renown[i] ?? 0 })),
    raids,
  };
}

function seatOf(world: WorldView, seat: number): PlayerView {
  const found = world.players[seat];
  if (found === undefined) throw new Error(`The match has no seat ${seat}.`);
  return found;
}

describe('what a Warden did in a match', () => {
  it('counts their raids, and what those raids earned, brought down and took', () => {
    const world = ended([
      raid(1, {
        sigils: ['breach', 'heartfall'],
        destroyed: 5,
        loot: { skystone: 100, aether: 50, starshards: 1 },
      }),
      raid(2, { attackers: [1], defender: 0, destroyed: 1 }),
      raid(3, { sigils: ['breach'], destroyed: 6 }),
    ]);
    expect(recordOf(world, 0)).toEqual({
      raids: 2,
      sigils: 3,
      destroyed: 11,
      loot: 151,
      cleanDefenses: 1,
    });
    expect(recordOf(world, 1)).toEqual({
      raids: 1,
      sigils: 0,
      destroyed: 1,
      loot: 0,
      cleanDefenses: 0,
    });
  });

  it('calls a defense clean only once the raid is over and earned nothing', () => {
    const world = ended([
      raid(1, { attackers: [1], defender: 0, phase: 'assault', phaseEndsTick: 9000 }),
      raid(2, { attackers: [1], defender: 0, sigils: ['breach'] }),
    ]);
    expect(recordOf(world, 0).cleanDefenses).toBe(0);
  });

  it('splits the loot of a raid between partners, as the game does', () => {
    const world = ended([
      raid(1, {
        attackers: [0, 2],
        sigils: ['breach'],
        destroyed: 5,
        loot: { skystone: 60, aether: 40, starshards: 1 },
      }),
    ]);
    // Both flew it, so both have its Sigil and its buildings to their name.
    expect(recordOf(world, 0)).toMatchObject({ raids: 1, sigils: 1, destroyed: 5, loot: 51 });
    expect(recordOf(world, 2)).toMatchObject({ raids: 1, sigils: 1, destroyed: 5, loot: 50 });
  });
});

describe('the end of the match', () => {
  it('is nothing while the match is played', () => {
    const match = play();
    expect(matchOverOf(match.session.sim.world, match.player())).toBeNull();
  });

  it('puts the leader first and says how it went for the one who asks', () => {
    const world = ended([], [1, 3]);
    const mine = matchOverOf(world, seatOf(world, 0));
    expect(mine?.outcome).toBe('lost');
    expect(mine?.standings.map((entry) => [entry.seat, entry.place, entry.renown])).toEqual([
      [1, 1, 3],
      [0, 2, 1],
    ]);
    expect(mine?.standings.map((entry) => entry.local)).toEqual([false, true]);
    expect(matchOverOf(world, seatOf(world, 1))?.outcome).toBe('won');

    const level = ended([]);
    expect(matchOverOf(level, seatOf(level, 0))?.outcome).toBe('drawn');
  });

  it('gives an award to whoever did the most of each thing', () => {
    const world = ended(
      [
        raid(1, {
          sigils: ['breach', 'heartfall'],
          destroyed: 5,
          loot: { skystone: 100, aether: 50, starshards: 1 },
        }),
        raid(2, { attackers: [1], defender: 0, sigils: ['breach'], destroyed: 7 }),
        raid(3, { attackers: [1], defender: 0 }),
      ],
      [3, 1],
    );
    const over = matchOverOf(world, seatOf(world, 0));
    expect(over?.standings[0]).toMatchObject({ seat: 0, raids: 1, sigils: 2, cleanDefenses: 1 });
    expect(over?.awards).toEqual([
      { kind: 'sigils', seat: 0, local: true, partner: false, amount: 2 },
      { kind: 'destroyed', seat: 1, local: false, partner: false, amount: 7 },
      { kind: 'loot', seat: 0, local: true, partner: false, amount: 151 },
      { kind: 'cleanDefenses', seat: 0, local: true, partner: false, amount: 1 },
    ]);
  });

  it('gives none for a thing nobody did, or that two Wardens did equally', () => {
    const quiet = ended([]);
    expect(matchOverOf(quiet, seatOf(quiet, 0))?.awards).toEqual([]);

    const level = ended([
      raid(1, { sigils: ['breach'], destroyed: 4 }),
      raid(2, { attackers: [1], defender: 0, sigils: ['breach'], destroyed: 3 }),
    ]);
    expect(matchOverOf(level, seatOf(level, 0))?.awards).toEqual([
      { kind: 'destroyed', seat: 0, local: true, partner: false, amount: 4 },
    ]);
  });

  it('tells the story of a skirmish the player sat out', () => {
    const match = play();
    // A quick match lasts twelve minutes. The rival raids once and nobody stops it.
    match.session.skip(QUICK_MATCH_TICKS + 5);
    const world = match.session.sim.world;
    expect(world.match.phase).toBe('ended');
    const over = matchOverOf(world, match.player());
    expect(over?.outcome).toBe('lost');
    expect(over?.standings[0]).toMatchObject({
      seat: 1,
      place: 1,
      raids: 1,
      sigils: 3,
      destroyed: 4,
      cleanDefenses: 0,
    });
    expect(over?.standings[1]).toMatchObject({ seat: 0, local: true, raids: 0, sigils: 0 });
    expect(over?.awards.map((award) => [award.kind, award.seat])).toEqual([
      ['sigils', 1],
      ['destroyed', 1],
      ['loot', 1],
    ]);
    // That raid is the one worth watching again.
    expect(over?.bestRaid).toMatchObject({
      attackers: [{ seat: 1, local: false }],
      defender: { seat: 0, local: true },
      sigils: 3,
    });
  });

  it('offers no raid to watch when nobody raided', () => {
    const quiet = ended([]);
    expect(matchOverOf(quiet, seatOf(quiet, 0))?.bestRaid).toBeNull();
  });
});

describe('the end of a team match', () => {
  /** A team match that ended with this Renown, seat by seat. */
  function teamsEnded(renown: readonly number[]): WorldView {
    const world = new Session(
      { ...teamScenario(1), autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    ).sim.world;
    return {
      ...world,
      match: { ...world.match, phase: 'ended', phaseEndsTick: null },
      players: world.players.map((seat, i) => ({ ...seat, renown: renown[i] ?? 0 })),
      raids: [],
    };
  }

  it('places the teams by the Renown the partners hold between them', () => {
    // Seat 2 earned the most alone, and its team still comes second.
    const world = teamsEnded([3, 4, 5, 0]);
    const over = matchOverOf(world, seatOf(world, 0));
    expect(over?.teams).toBe(true);
    expect(over?.outcome).toBe('won');
    expect(
      over?.standings.map((entry) => [
        entry.seat,
        entry.place,
        entry.renown,
        entry.teamRenown,
        entry.teamRows,
      ]),
    ).toEqual([
      [0, 1, 3, 7, 2],
      [1, 1, 4, 7, 0],
      [2, 2, 5, 5, 2],
      [3, 2, 0, 5, 0],
    ]);
    expect(over?.standings.map((entry) => [entry.local, entry.partner])).toEqual([
      [true, false],
      [false, true],
      [false, false],
      [false, false],
    ]);
  });

  it('is the same result for both partners, and the other one for their rivals', () => {
    const world = teamsEnded([3, 4, 5, 0]);
    expect(matchOverOf(world, seatOf(world, 1))).toMatchObject({ outcome: 'won', teams: true });
    const rival = matchOverOf(world, seatOf(world, 2));
    expect(rival?.outcome).toBe('lost');
    // From there the partner is seat 3.
    expect(rival?.standings.filter((entry) => entry.partner).map((entry) => entry.seat)).toEqual([
      3,
    ]);
    const level = teamsEnded([1, 1, 2, 0]);
    expect(matchOverOf(level, seatOf(level, 0))?.outcome).toBe('drawn');
  });

  it('says when an award went to the partner', () => {
    const world: WorldView = {
      ...teamsEnded([0, 2, 0, 0]),
      raids: [raid(1, { attackers: [1], defender: 2, sigils: ['breach', 'heartfall'] })],
    };
    expect(matchOverOf(world, seatOf(world, 0))?.awards).toContainEqual({
      kind: 'sigils',
      seat: 1,
      local: false,
      partner: true,
      amount: 2,
    });
  });

  it('knows a match without teams', () => {
    const world = ended([], [1, 3]);
    const over = matchOverOf(world, seatOf(world, 0));
    expect(over?.teams).toBe(false);
    expect(
      over?.standings.map((entry) => [entry.teamRenown, entry.teamRows, entry.partner]),
    ).toEqual([
      [3, 1, false],
      [1, 1, false],
    ]);
  });
});
