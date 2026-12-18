import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_RATE } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { PATTERN_IDS } from '../layouts/patterns.ts';
import { playBotMatch, startingMatch } from './bot-match.ts';
import {
  BOT_PERSONALITIES,
  BOT_PERSONALITY_IDS,
  invocationsForPersonality,
  personalityForSeat,
  personalityProfile,
  type BotPersonalityId,
} from './personalities.ts';
import { createWardenBot } from './warden-bot.ts';

const INDEX = indexGameData(GAME_DATA);

describe('bot personalities', () => {
  it('defines rusher, architect, and combo with distinct valid profile modifiers', () => {
    expect(BOT_PERSONALITY_IDS).toEqual(['rusher', 'architect', 'combo']);

    for (const id of BOT_PERSONALITY_IDS) {
      const profile = personalityProfile(id);
      expect(profile).toBe(BOT_PERSONALITIES[id]);
      expect(profile.id).toBe(id);
      expect(profile.raidCadenceScale).toBeGreaterThan(0);
      expect(profile.extraGraceSec).toBeGreaterThanOrEqual(0);
      expect(profile.armyThresholdScale).toBeGreaterThan(0.5);
      expect(profile.armyThresholdScale).toBeLessThanOrEqual(1.2);
      expect(profile.wallDefenseBias).toBeGreaterThan(0);
      expect(profile.rallyFlareAggression).toBeGreaterThanOrEqual(0);
      expect(profile.rallyFlareAggression).toBeLessThanOrEqual(1);
      expect(profile.perfectWardAlertness).toBeGreaterThanOrEqual(0);
      expect(profile.perfectWardAlertness).toBeLessThanOrEqual(1);
      expect(profile.perfectWardWindowTicks).toBeGreaterThanOrEqual(4);
      expect(profile.perfectWardWindowTicks).toBeLessThanOrEqual(5);
      expect(profile.perfectWardMinDamage).toBeGreaterThanOrEqual(60);

      for (const pattern of profile.preferredPatterns) {
        expect(PATTERN_IDS).toContain(pattern);
      }
      expect(profile.preferredInvocationPairs.length).toBeGreaterThan(0);
      for (const [first, second] of profile.preferredInvocationPairs) {
        expect(INDEX.invocation(first), `${id}:${first}`).toBeDefined();
        expect(INDEX.invocation(second), `${id}:${second}`).toBeDefined();
        expect(first).not.toBe(second);
      }
    }

    // Archetype contrasts: rusher attacks lean & tight; architect fortifies & watches; combo focuses combos.
    expect(BOT_PERSONALITIES.rusher.raidCadenceScale).toBeLessThan(
      BOT_PERSONALITIES.architect.raidCadenceScale,
    );
    expect(BOT_PERSONALITIES.rusher.armyThresholdScale).toBeLessThan(
      BOT_PERSONALITIES.architect.armyThresholdScale,
    );
    expect(BOT_PERSONALITIES.architect.wallDefenseBias).toBeGreaterThan(
      BOT_PERSONALITIES.rusher.wallDefenseBias,
    );
    expect(BOT_PERSONALITIES.rusher.rallyFlareAggression).toBeGreaterThan(
      BOT_PERSONALITIES.architect.rallyFlareAggression,
    );
    expect(BOT_PERSONALITIES.architect.perfectWardAlertness).toBeGreaterThan(
      BOT_PERSONALITIES.rusher.perfectWardAlertness,
    );
    expect(BOT_PERSONALITIES.combo.comboFocus).toBe(true);
    expect(BOT_PERSONALITIES.rusher.comboFocus).toBe(false);
    expect(BOT_PERSONALITIES.architect.comboFocus).toBe(false);
  });

  it('assigns deterministic and varied personalities across seats in FFA/Skirmish', () => {
    // Determinism across repeated calls and edge inputs.
    for (const seed of [0, 1, 7, 42, -99, 123456]) {
      for (const seat of [0, 1, 2, 3, -1]) {
        expect(personalityForSeat(seat, seed)).toBe(personalityForSeat(seat, seed));
        expect(BOT_PERSONALITY_IDS).toContain(personalityForSeat(seat, seed));
      }
    }

    // Any 3 rival seats (e.g. seats 1, 2, 3 in 4-player FFA) get all 3 distinct personalities!
    for (let seed = 0; seed < 25; seed++) {
      const rivals = new Set<BotPersonalityId>([
        personalityForSeat(1, seed),
        personalityForSeat(2, seed),
        personalityForSeat(3, seed),
      ]);
      expect(rivals.size, `seed ${seed}`).toBe(3);
    }

    // Across multiple seeds, seat 1 rotates across all 3 personalities.
    const seatOneAcrossSeeds = new Set<BotPersonalityId>();
    for (let seed = 0; seed < 30; seed++) {
      seatOneAcrossSeeds.add(personalityForSeat(1, seed));
    }
    expect(seatOneAcrossSeeds.size).toBe(3);
  });

  it('selects personality-preferred Invocation pairs as Ascension tiers unlock', () => {
    expect(invocationsForPersonality(GAME_DATA.invocations, 1, 'combo', 5)).toEqual([]);
    expect(
      invocationsForPersonality(GAME_DATA.invocations, 2, 'combo', 5).map((d) => d.id),
    ).toEqual(['starstrike', 'mendingLight']);
    expect(
      invocationsForPersonality(GAME_DATA.invocations, 3, 'rusher', 5).map((d) => d.id),
    ).toEqual(['starstrike', 'battleHymn']);
    expect(
      invocationsForPersonality(GAME_DATA.invocations, 4, 'architect', 5).map((d) => d.id),
    ).toEqual(['tremor', 'stasis']);
    expect(
      invocationsForPersonality(GAME_DATA.invocations, 5, 'combo', 5).map((d) => d.id),
    ).toEqual(['starstrike', 'gust']);
  });

  it('WardenBot accepts explicit personality and defaults deterministically via personalityForSeat', () => {
    const runWith = (personality?: BotPersonalityId): number => {
      const bot = createWardenBot({
        seat: 0,
        difficulty: 'veteran',
        seed: 19,
        ...(personality === undefined ? {} : { personality }),
      });
      const setup = startingMatch(7, 'duel', 'standard', [0, 1]);
      return playBotMatch(setup, [bot], 90 * TICK_RATE).sim.checksum();
    };
    const expectedDefault = personalityForSeat(0, 19);
    expect(runWith(undefined)).toBe(runWith(expectedDefault));
    // Distinct personalities produce distinct deterministic stronghold / economy choices.
    expect(runWith('rusher')).not.toBe(runWith('architect'));
  });
});
