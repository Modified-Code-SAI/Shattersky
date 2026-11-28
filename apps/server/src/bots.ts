/**
 * The Wardens the server plays: the balance thread's bot, for every seat that
 * is still open when a match starts, for the seat of a Warden who left, and
 * as a stand-in while a Warden's connection is down. A bot gets the world
 * before every tick, like a player who never looks away, and its commands run
 * through the same door as anyone's.
 */
import { createWardenBot, type Difficulty } from '@shattersky/balance';
import type { BotMaker } from './room.ts';

/** How well the server's Wardens play, unless told otherwise. */
export const DEFAULT_DIFFICULTY: Difficulty = 'veteran';

/**
 * Makes bots of one difficulty. Each seat gets a seed of its own, worked out
 * from the match's seed, so that no two bots of a match build and play alike.
 * The engines of older versions call it by this name (see older-builds.ts).
 */
export function wardenBots(difficulty: Difficulty = DEFAULT_DIFFICULTY): BotMaker {
  return (seat, seed, standsIn) =>
    createWardenBot({
      seat,
      difficulty,
      seed: (seed + (seat + 1) * 2654435761) % 0x1_0000_0000,
      // A stand-in trains, raids and defends, and leaves the stronghold as it found it.
      builds: !standsIn,
    });
}
