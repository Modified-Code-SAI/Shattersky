import { describe, expect, it } from 'vitest';
import { RIVAL_NAMES, withRivals } from './rivals.ts';
import { freeForAllScenario, liveScenario, skirmishScenario, teamScenario } from './scenarios.ts';
import { Session } from './session.ts';
import { RIVAL_LEVELS } from './settings.ts';

const QUIET = { beforeStep: () => undefined, onEvent: () => undefined };

describe('the computer’s Wardens', () => {
  it('has a name and a line for every level', () => {
    for (const level of RIVAL_LEVELS) {
      expect(RIVAL_NAMES[level].name, level).not.toBe('');
      expect(RIVAL_NAMES[level].note, level).toMatch(/\.$/);
    }
  });

  it('leaves the practice match as it was: a rival that follows its script', () => {
    const scenario = skirmishScenario(3);
    expect(withRivals(scenario, 'practice')).toBe(scenario);
    expect(scenario.rivals.length).toBeGreaterThan(0);
  });

  it('seats a bot at every other seat, each starting as the player does', () => {
    const scenario = withRivals(freeForAllScenario(3, 4), 'novice');
    expect(scenario.rivals).toEqual([]);
    expect(scenario.script).toEqual([]);
    expect(scenario.bots?.map((bot) => bot.seat)).toEqual([1, 2, 3]);
    const [own, ...others] = scenario.setup.players;
    for (const [at, other] of others.entries()) {
      expect(other, `seat ${at + 1}`).toEqual({ ...own, team: at + 1 });
    }
  });

  it('keeps the sides of a team match, and gives the partner a bot as well', () => {
    const plain = teamScenario(3);
    const scenario = withRivals(plain, 'veteran');
    expect(scenario.setup.players.map((player) => player.team)).toEqual(
      plain.setup.players.map((player) => player.team),
    );
    expect(scenario.bots?.map((bot) => bot.seat)).toEqual([1, 2, 3]);
  });

  it('seats nobody in a match the match server runs', () => {
    const live = liveScenario(skirmishScenario(3).setup, 1);
    expect(withRivals(live, 'master')).toBe(live);
  });

  it('plays: a rival builds in the truce, with nothing refused for a bad command', () => {
    const scenario = withRivals(skirmishScenario(5), 'novice');
    const refused: string[] = [];
    const session = new Session(
      {
        setup: scenario.setup,
        localPlayer: scenario.localPlayer,
        script: scenario.script,
        autoplay: false,
        rivals: scenario.rivals,
        bots: scenario.bots ?? [],
      },
      {
        ...QUIET,
        onEvent: (event) => {
          if (event.type === 'commandRejected') refused.push(event.reason);
        },
      },
    );
    const before = session.sim.world.structures.filter((entry) => entry.owner === 1).length;
    // The Founding truce of a quick match is a minute: 1,200 ticks.
    session.skip(1200);
    const world = session.sim.world;
    const after = world.structures.filter((entry) => entry.owner === 1).length;
    expect(after).toBeGreaterThan(before);
    // What the bot did is in the record, numbered as its own seat's commands.
    const own = session.record.filter((entry) => entry.command.player === 1);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((entry) => entry.command.seq > 1_000_000)).toBe(true);
    expect(refused.filter((reason) => reason === 'malformed' || reason === 'unknownType')).toEqual(
      [],
    );
  });

  it('plays the same match again from its record, with no bot at the table', () => {
    const scenario = withRivals(skirmishScenario(5), 'novice');
    const first = new Session(
      {
        setup: scenario.setup,
        localPlayer: 0,
        script: [],
        autoplay: false,
        bots: scenario.bots ?? [],
      },
      QUIET,
    );
    first.skip(900);
    const again = new Session(
      { setup: scenario.setup, localPlayer: 0, script: [], autoplay: false, rivals: first.record },
      QUIET,
    );
    again.skip(900);
    expect(again.sim.checksum()).toBe(first.sim.checksum());
  });
});
