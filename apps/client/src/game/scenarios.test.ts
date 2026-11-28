import { describe, expect, it } from 'vitest';
import { freeForAllScenario, rivalTarget, skirmishScenario } from './scenarios.ts';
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
    session.skip(12 * 60 * 20 + 5);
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
