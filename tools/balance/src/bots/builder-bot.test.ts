import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_RATE, type WorldView } from '@shattersky/protocol';
import { computeIslandSynergies } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { assertLegalLayout, type Layout } from '../layouts/layout.ts';
import { buildStronghold } from '../layouts/patterns.ts';
import { playBotMatch, startingMatch } from './bot-match.ts';
import { createBuilderBot, optimizePlanSynergies } from './builder-bot.ts';
import { DIFFICULTIES } from './raid-bot.ts';

const INDEX = indexGameData(GAME_DATA);
const MINUTE = 60 * TICK_RATE;

/** A seat's stronghold as it stands, as a layout. */
function standing(world: WorldView, seat: number): Layout {
  return world.structures
    .filter((structure) => structure.owner === seat)
    .map((structure) => ({
      type: structure.type,
      tile: structure.tile,
      facing: structure.facing,
      level: structure.level,
    }));
}

/** How many of a seat's structures are buildings: no walls, no traps. */
function buildings(world: WorldView, seat: number): number {
  return world.structures.filter((structure) => {
    const category = INDEX.structure(structure.type)?.category;
    return structure.owner === seat && category !== 'wall' && category !== 'trap';
  }).length;
}

describe('the builder bot', () => {
  it('builds a whole tier I stronghold during the Founding, at every level', () => {
    const bots = DIFFICULTIES.map((difficulty, seat) =>
      createBuilderBot({ seat, difficulty, seed: 11 + seat }),
    );
    const setup = startingMatch(3, 'freeForAll', 'standard', [0, 1, 2]);
    const { sim, rejected } = playBotMatch(setup, bots, 2 * MINUTE);
    expect(rejected).toEqual([]);
    for (const bot of bots) {
      // The four it began with, and most of what tier I allows on top.
      expect(buildings(sim.world, bot.seat), `seat ${bot.seat}`).toBeGreaterThanOrEqual(14);
      assertLegalLayout(standing(sim.world, bot.seat), 1, GAME_DATA, `Seat ${bot.seat}`);
    }
  });

  it('ascends when the time has come, and a veteran raises its buildings on the way', () => {
    const bots = [
      createBuilderBot({ seat: 0, difficulty: 'veteran', seed: 5 }),
      createBuilderBot({ seat: 1, difficulty: 'master', seed: 6 }),
    ];
    const { sim, rejected } = playBotMatch(
      startingMatch(4, 'duel', 'standard', [0, 1]),
      bots,
      10 * MINUTE,
    );
    expect(rejected).toEqual([]);
    for (const player of sim.world.players) {
      expect(player.tier, `seat ${player.id}`).toBeGreaterThanOrEqual(3);
      assertLegalLayout(
        standing(sim.world, player.id),
        player.tier,
        GAME_DATA,
        `Seat ${player.id}`,
      );
    }
    // A master is in more of a hurry for the next tier, and puts everything into that.
    const raised = sim.world.structures.filter(
      (structure) => structure.owner === 0 && structure.type !== 'starheart' && structure.level > 1,
    );
    expect(raised.length).toBeGreaterThan(0);
  });

  it('a novice builds too, and leaves its buildings at level 1', () => {
    const bots = [createBuilderBot({ seat: 0, difficulty: 'novice', seed: 2 })];
    const { sim, rejected } = playBotMatch(
      startingMatch(8, 'duel', 'standard', [0, 1]),
      bots,
      8 * MINUTE,
    );
    expect(rejected).toEqual([]);
    expect(sim.world.players[0]!.tier).toBeGreaterThanOrEqual(2);
    const raised = sim.world.structures.filter(
      (structure) => structure.owner === 0 && structure.type !== 'starheart' && structure.level > 1,
    );
    expect(raised).toEqual([]);
  });

  it('says what it is saving for from the moment the next tier is due', () => {
    const bot = createBuilderBot({ seat: 0, difficulty: 'veteran', seed: 5 });
    const next = INDEX.tier(2)!.ascendCost;
    const said: { tick: number; aether: number }[] = [];
    playBotMatch(
      startingMatch(4, 'duel', 'standard', [0, 1]),
      [bot],
      3 * MINUTE,
      GAME_DATA,
      (sim) => {
        if (sim.world.players[0]!.tier > 1) return;
        const aether = bot.saving().aether ?? 0;
        if (aether > 0) said.push({ tick: sim.world.tick, aether });
      },
    );
    expect(said.length).toBeGreaterThan(0);
    // A veteran ascends at the usual time for tier II: two and a half minutes in.
    expect(said[0]!.tick).toBeGreaterThanOrEqual(150 * TICK_RATE);
    expect(said[0]!.aether).toBe(next.aether);
  });

  it('builds the same stronghold from the same seed, and another from another', () => {
    const play = (seed: number): number => {
      const bot = createBuilderBot({ seat: 0, difficulty: 'master', seed });
      const setup = startingMatch(1, 'duel', 'standard', [0, 1]);
      return playBotMatch(setup, [bot], 3 * MINUTE).sim.checksum();
    };
    expect(play(21)).toBe(play(21));
    expect(play(21)).not.toBe(play(22));
  });

  it('builds the pattern it is told to', () => {
    const bot = createBuilderBot({ seat: 0, difficulty: 'veteran', seed: 9, pattern: 'keep' });
    const other = createBuilderBot({ seat: 0, difficulty: 'veteran', seed: 9, pattern: 'sprawl' });
    const play = (builder: typeof bot): number =>
      playBotMatch(
        startingMatch(1, 'duel', 'standard', [0, 1]),
        [builder],
        2 * MINUTE,
      ).sim.checksum();
    expect(play(bot)).not.toBe(play(other));
  });

  it('does nothing in a match that is over, or for a seat that is not there', () => {
    const bot = createBuilderBot({ seat: 3, difficulty: 'master', seed: 1 });
    const { sim, rejected } = playBotMatch(
      startingMatch(1, 'duel', 'standard', [0, 1]),
      [bot],
      100,
    );
    expect(rejected).toEqual([]);
    expect(sim.world.structures.length).toBe(8);
  });

  it('optimizes strongholds for Bastion Tower and adjacency synergies while staying legal', () => {
    for (const pattern of ['bastions', 'outposts', 'sprawl', 'twin'] as const) {
      const raw = buildStronghold({ pattern, tier: 4, seed: 7 });
      const opt = optimizePlanSynergies(raw, GAME_DATA, INDEX);
      assertLegalLayout(opt, 4, GAME_DATA, `Optimized ${pattern}`);
      const toSynergy = (layout: Layout) =>
        layout.map((entry, i) => ({
          id: i + 1,
          type: entry.type,
          island: 0,
          tile: entry.tile,
          facing: entry.facing,
          state: 'active' as const,
        }));
      const before = computeIslandSynergies(toSynergy(raw), INDEX, 0);
      const after = computeIslandSynergies(toSynergy(opt), INDEX, 0);
      expect(after.links.length, pattern).toBeGreaterThanOrEqual(before.links.length);
      expect(after.links.length, pattern).toBeGreaterThan(0);
    }
  });
});
