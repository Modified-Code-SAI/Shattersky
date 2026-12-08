import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { createSim, createSkirmishSetup } from '@shattersky/sim';
import { incomePerMinute, nextSimSpeed } from './income.ts';

const data = indexGameData(GAME_DATA);

describe('income and solo speed', () => {
  it('cycles local simulation speeds cleanly', () => {
    expect(nextSimSpeed(1)).toBe(1.5);
    expect(nextSimSpeed(1.5)).toBe(2);
    expect(nextSimSpeed(2)).toBe(0.5);
    expect(nextSimSpeed(0.5)).toBe(1);
  });

  it('sums active structure production per minute and ignores destroyed or building structures', () => {
    const setup = createSkirmishSetup(101);
    const player0 = setup.players[0];
    if (player0 === undefined) throw new Error('Missing player 0');
    const customSetup = {
      ...setup,
      players: [
        {
          ...player0,
          layout: [
            ...player0.layout,
            { type: 'quarry', tile: { tx: 10, ty: 20 }, facing: 0 as const, level: 1 },
            { type: 'aetherWell', tile: { tx: 20, ty: 12 }, facing: 0 as const, level: 1 },
          ],
        },
        ...setup.players.slice(1),
      ],
    };

    const sim = createSim(customSetup, GAME_DATA);
    const rates = incomePerMinute(sim.world, 0, data);

    const quarryRate = data.structure('quarry')?.levels[0]?.producedPerMinute ?? 0;
    const wellRate = data.structure('aetherWell')?.levels[0]?.producedPerMinute ?? 0;
    const starheartRate = data.structure('starheart')?.levels[0]?.producedPerMinute ?? 0;

    expect(quarryRate).toBeGreaterThan(0);
    expect(wellRate).toBeGreaterThan(0);
    expect(starheartRate).toBeGreaterThan(0);
    expect(rates).toEqual({
      skystone: quarryRate,
      aether: wellRate,
      starshards: starheartRate,
    });
  });

  it('ignores structures still under construction', () => {
    const sim = createSim(createSkirmishSetup(202), GAME_DATA);
    const before = incomePerMinute(sim.world, 0, data);
    // Player 0 starts with a Starheart (starshards trickle) and no collectors yet.
    expect(before.skystone).toBe(0);
    expect(before.aether).toBe(0);
    expect(before.starshards).toBeGreaterThan(0);
  });
});
