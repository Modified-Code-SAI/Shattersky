/**
 * The computer's Wardens in a match on this machine.
 *
 * At the `practice` level a rival follows a script: it has a stronghold from
 * the start, trains a little and raids on a timetable. At the other levels
 * every computer seat is a Warden bot of `@shattersky/balance`, which plays
 * the whole match as a person does: it builds, ascends, trains, raids whom it
 * chooses and defends. It starts as the player starts, with the same four
 * buildings and the same stores, so the match is an even one.
 */
import { createWardenBot, type BotPersonalityId } from '@shattersky/balance';
import type { Scenario } from './scenarios.ts';
import type { RivalLevel, RivalPersonalityChoice } from './settings.ts';

/** The levels as the menu names them, with a line on what each does. */
export const RIVAL_NAMES: Readonly<Record<RivalLevel, { name: string; note: string }>> = {
  practice: { name: 'Practice', note: 'They follow a script and raid on a timetable.' },
  novice: { name: 'Novice', note: 'They build, train and raid, with no great plan.' },
  veteran: { name: 'Veteran', note: 'They raise a sound army and raid the leader.' },
  master: { name: 'Master', note: 'They do it all sooner, and think before they land.' },
};

/**
 * The seed of the bot at a seat. It has nothing to do with the match's own
 * random numbers: it picks the bot's stronghold and its choices.
 */
function botSeed(seed: number, seat: number): number {
  return (Math.imul(seed, 31) + seat * 7919 + 1) >>> 0;
}

/**
 * A match with the computer's Wardens at the given level. At `practice` the
 * scenario is as it was. At the others every seat but the player's starts as
 * the player does and has a Warden bot, and the script is dropped.
 */
export function withRivals(
  scenario: Scenario,
  level: RivalLevel,
  personality: RivalPersonalityChoice = 'auto',
): Scenario {
  if (level === 'practice' || scenario.kind !== 'skirmish' || scenario.live === true) {
    return scenario;
  }
  const local = scenario.setup.players[scenario.localPlayer];
  if (local === undefined) return scenario;
  const players = scenario.setup.players.map((player, seat) =>
    seat === scenario.localPlayer
      ? player
      : { ...local, team: player.team, paragon: player.paragon },
  );
  const explicitPersonality: BotPersonalityId | undefined =
    personality === 'auto' ? undefined : personality;
  const bots = players.flatMap((_, seat) =>
    seat === scenario.localPlayer
      ? []
      : [
          createWardenBot({
            seat,
            difficulty: level,
            seed: botSeed(scenario.setup.seed, seat),
            ...(explicitPersonality !== undefined ? { personality: explicitPersonality } : {}),
          }),
        ],
  );
  return {
    ...scenario,
    setup: { ...scenario.setup, players, openingRaids: [] },
    script: [],
    rivals: [],
    bots,
  };
}
