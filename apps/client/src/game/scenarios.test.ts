import { describe, expect, it } from 'vitest';
import {
  freeForAllScenario,
  QUICK_MATCH_TICKS,
  rivalTarget,
  skirmishScenario,
  TEAM_PARTNER,
  TEAM_RIVALS,
  teamScenario,
  teamTarget,
} from './scenarios.ts';
import { Session } from './session.ts';

const QUIET = { beforeStep: () => undefined, onEvent: () => undefined };

describe('who a rival raids in a free-for-all', () => {
  it('is never itself, and never the stronghold another rival picked that round', () => {
    for (const seats of [3, 4]) {
      for (let round = 0; round < 6; round++) {
        const targets: number[] = [];
        for (let rival = 1; rival < seats; rival++) {
          const target = rivalTarget(rival, round, seats);
          expect(target).not.toBe(rival);
          expect(target).toBeGreaterThanOrEqual(0);
          expect(target).toBeLessThan(seats);
          targets.push(target);
        }
        expect(new Set(targets).size).toBe(targets.length);
      }
    }
  });

  it('comes round to the player', () => {
    const raidedBy = [0, 1, 2].map((round) =>
      [1, 2, 3].find((rival) => rivalTarget(rival, round, 4) === 0),
    );
    expect(raidedBy).toEqual([3, 2, 1]);
  });
});

describe('the free-for-all', () => {
  it('seats three or four Wardens, each for themselves, on the quick clock', () => {
    for (const seats of [3, 4] as const) {
      const scenario = freeForAllScenario(5, seats);
      expect(scenario.kind).toBe('skirmish');
      expect(scenario.setup.mode).toBe('freeForAll');
      expect(scenario.setup.length).toBe('quick');
      expect(scenario.setup.players.map((seat) => seat.team)).toEqual([0, 1, 2, 3].slice(0, seats));
      // The simulation takes the setup as it is: every stronghold is a legal one.
      const world = new Session({ ...scenario, autoplay: false }, QUIET).sim.world;
      expect(world.players).toHaveLength(seats);
      expect(world.islands).toHaveLength(seats);
    }
  });

  it('gives the player what the skirmish gives, and each rival a stronghold of its own', () => {
    const scenario = freeForAllScenario(5, 4);
    const duel = skirmishScenario(5);
    const [player, first, second, third] = scenario.setup.players;
    expect(player?.layout).toEqual(duel.setup.players[0]?.layout);
    expect(player?.resources).toEqual(duel.setup.players[0]?.resources);
    expect(first?.layout).toEqual(duel.setup.players[1]?.layout);
    // The second is the first with west and east swapped, the third with north and south.
    const turret = (layout: typeof first): { tx: number; ty: number } | undefined =>
      layout?.layout.find((piece) => piece.type === 'boltTurret')?.tile;
    const size = 44;
    const at = turret(first);
    expect(at).toBeDefined();
    if (at === undefined) return;
    // A Bolt Turret stands on two tiles by two.
    expect(turret(second)).toEqual({ tx: size - at.tx - 2, ty: at.ty });
    expect(turret(third)).toEqual({ tx: at.tx, ty: size - at.ty - 2 });
  });

  it('has every rival raid in every round when nobody is in their way', () => {
    const scenario = freeForAllScenario(5, 4);
    const session = new Session({ ...scenario, autoplay: false }, QUIET);
    // A quick match is twelve minutes.
    session.skip(QUICK_MATCH_TICKS + 5);
    const world = session.sim.world;
    expect(world.match.phase).toBe('ended');
    expect(world.raids).toHaveLength(9);
    for (const rival of [1, 2, 3]) {
      const flown = world.raids.filter((raid) => raid.attackers.includes(rival));
      expect(flown.map((raid) => raid.defender)).toEqual(
        [0, 1, 2].map((round) => rivalTarget(rival, round, 4)),
      );
    }
    // The player is raided once in each round, by a different rival each time.
    const onPlayer = world.raids.filter((raid) => raid.defender === 0);
    expect(onPlayer.map((raid) => raid.attackers)).toEqual([[3], [2], [1]]);
  });
});

describe('who a Warden the game plays raids in a team match', () => {
  it('is always someone of the other team', () => {
    for (let round = 0; round < 6; round++) {
      expect(TEAM_RIVALS).toContain(teamTarget(TEAM_PARTNER, round));
      for (const rival of TEAM_RIVALS) {
        expect([0, TEAM_PARTNER]).toContain(teamTarget(rival, round));
      }
    }
  });

  it('sends the partner to one rival and then the other', () => {
    expect([0, 1, 2].map((round) => teamTarget(TEAM_PARTNER, round))).toEqual([2, 3, 2]);
  });

  it('gives the rivals a stronghold each for two rounds, then one between them', () => {
    const [first, second] = TEAM_RIVALS;
    expect([0, 1, 2].map((round) => teamTarget(first, round))).toEqual([0, 1, 1]);
    expect([0, 1, 2].map((round) => teamTarget(second, round))).toEqual([1, 0, 1]);
  });
});

describe('the team match', () => {
  it('seats two against two on the quick clock, the player with a partner', () => {
    const scenario = teamScenario(5);
    expect(scenario.kind).toBe('skirmish');
    expect(scenario.setup.mode).toBe('teams');
    expect(scenario.setup.length).toBe('quick');
    expect(scenario.setup.players.map((seat) => seat.team)).toEqual([0, 0, 1, 1]);
    expect(scenario.localPlayer).toBe(0);
    // The player has what the skirmish gives.
    const duel = skirmishScenario(5);
    expect(scenario.setup.players[0]?.layout).toEqual(duel.setup.players[0]?.layout);
    // The simulation takes the setup as it is: every stronghold is a legal one.
    const world = new Session({ ...scenario, autoplay: false }, QUIET).sim.world;
    expect(world.players.map((seat) => seat.team)).toEqual([0, 0, 1, 1]);
    expect(world.islands).toHaveLength(4);
  });

  it('gives the partner, and nobody else, a Garrison Hall to send squads to', () => {
    const world = new Session({ ...teamScenario(5), autoplay: false }, QUIET).sim.world;
    const halls = world.structures.filter((structure) => structure.type === 'garrisonHall');
    expect(halls.map((hall) => [hall.owner, hall.state])).toEqual([[TEAM_PARTNER, 'active']]);
  });

  it('plays out with the partner raiding both rivals, and the rivals ending on one raid together', () => {
    const session = new Session({ ...teamScenario(5), autoplay: false }, QUIET);
    // A quick match is twelve minutes.
    session.skip(QUICK_MATCH_TICKS + 5);
    const world = session.sim.world;
    expect(world.match.phase).toBe('ended');
    const byPartner = world.raids.filter((raid) => raid.attackers.includes(TEAM_PARTNER));
    expect(byPartner.map((raid) => raid.defender)).toEqual([2, 3, 2]);
    // Nobody raids their own team.
    for (const raid of world.raids) {
      const defender = world.players[raid.defender]?.team;
      for (const seat of raid.attackers) expect(world.players[seat]?.team).not.toBe(defender);
    }
    // The last raid is the rivals' own shared one, on the partner.
    expect(world.raids.at(-1)).toMatchObject({ attackers: [2, 3], defender: TEAM_PARTNER });
  });
});
