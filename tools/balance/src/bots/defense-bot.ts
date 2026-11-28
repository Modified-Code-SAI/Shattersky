/**
 * The defending bot: a computer Warden watching over its own island while it
 * is raided.
 *
 * The buildings shoot on their own, as they do for everyone. What a watching
 * Warden adds is the three Warden powers, paid for in Aether, and the powers
 * of a Paragon that stayed at home. This bot uses them the way a player
 * would: see `tactics.ts` for the rules.
 *
 * - A **novice** only mends, and only when a defense or the Starheart is
 *   nearly gone.
 * - A **veteran** and a **master** mend sooner, ward a defense that is about
 *   to fall, stun the raiders where they are thickest under its guns, and
 *   throw their Paragon's powers at the largest group.
 *
 * It rolls no dice, so the same raid always gets the same defense.
 */
import { GAME_DATA, indexGameData, type GameData } from '@shattersky/data';
import type { Bot, Difficulty } from './raid-bot.ts';
import { createDefenseTactics } from './tactics.ts';

export interface DefenseBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  readonly data?: GameData;
}

/** Creates a bot that defends one seat's island whenever it is raided. */
export function createDefenseBot(options: DefenseBotOptions): Bot {
  const tactics = createDefenseTactics({
    seat: options.seat,
    index: indexGameData(options.data ?? GAME_DATA),
    skilled: options.difficulty !== 'novice',
  });
  return {
    seat: options.seat,
    act: (world) => tactics.act(world),
  };
}
