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
import { personalityProfile, type BotPersonalityId } from './personalities.ts';
import type { Bot, Difficulty } from './raid-bot.ts';
import {
  createDefenseTactics,
  findPerfectWardTarget,
  findSafeWorldEvent,
  type PerfectWardThreat,
} from './tactics.ts';

export { findPerfectWardTarget, findSafeWorldEvent, type PerfectWardThreat };

export interface DefenseBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  readonly data?: GameData;
  /** Optional rival personality tuning Perfect-Ward parry alertness and damage threshold. */
  readonly personality?: BotPersonalityId;
}

/** Creates a bot that defends one seat's island whenever it is raided and claims safe World Events. */
export function createDefenseBot(options: DefenseBotOptions): Bot {
  const profile =
    options.personality === undefined ? undefined : personalityProfile(options.personality);
  const tactics = createDefenseTactics({
    seat: options.seat,
    index: indexGameData(options.data ?? GAME_DATA),
    skilled: options.difficulty !== 'novice',
    ...(profile === undefined
      ? {}
      : {
          perfectWardWindowTicks: profile.perfectWardWindowTicks,
          perfectWardMinDamage: profile.perfectWardMinDamage,
        }),
  });
  return {
    seat: options.seat,
    act: (world) => tactics.act(world),
  };
}
