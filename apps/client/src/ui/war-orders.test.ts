import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromMilli } from '@shattersky/protocol';
import { createSim, createSkirmishSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { battleBannerFor, formatReward, warOrderModelOf } from './war-orders.ts';

const data = indexGameData(GAME_DATA);

describe('War Orders & Battle Banners', () => {
  it('formats active War Orders with progress ratio and resource rewards', () => {
    const model = warOrderModelOf({
      serial: 2,
      kind: 'fortifyWalls',
      progress: 3,
      target: 6,
      reward: { skystone: 140, aether: 0, starshards: 3 },
    });
    expect(model).not.toBeNull();
    expect(model?.title).toBe('Fortify the Core');
    expect(model?.ratio).toBe(0.5);
    expect(model?.rewardText).toBe('+140 Skystone · +3 Starshards');
    expect(formatReward({ skystone: 0, aether: 100, starshards: 0 })).toBe('+100 Aether');
  });

  it('produces dramatic warlike banners for Starfall, Heartfall, Clean Defense, War Orders, and Sky-Drops', () => {
    const sim = createSim(createSkirmishSetup(1));
    const world = sim.world;

    const starfall = battleBannerFor(
      { tick: 100, type: 'matchPhaseChanged', phase: 'starfall' },
      world,
      data,
      0,
      0,
    );
    expect(starfall?.title).toContain('STARFALL');
    expect(starfall?.tone).toBe('starfall');

    const defense = battleBannerFor(
      {
        tick: 200,
        type: 'raidEnded',
        raid: 1,
        attackers: [1],
        defender: 0,
        island: 0,
        sigils: [],
        loot: { skystone: 0, aether: 0, starshards: 0 },
        reason: 'noRaiders',
      },
      world,
      data,
      0,
      0,
    );
    expect(defense?.kicker).toBe('CLEAN DEFENSE');

    const order = battleBannerFor(
      {
        tick: 210,
        type: 'warOrderCompleted',
        player: 0,
        serial: 1,
        kind: 'trainSquads',
        reward: { skystone: 120, aether: 60, starshards: 2 },
      },
      world,
      data,
      0,
      0,
    );
    expect(order?.kicker).toBe('WAR ORDER #1 COMPLETE');
    expect(order?.detail).toContain('+120 Skystone');

    const drop = battleBannerFor(
      {
        tick: 300,
        type: 'skyDropLanded',
        drop: 99,
        island: 0,
        kind: 'chrono',
        at: { x: fixedFromMilli(15000), y: fixedFromMilli(15000) },
        amount: 10,
      },
      world,
      data,
      0,
      0,
    );
    expect(drop?.title).toContain('CHRONO SPARK');
  });
});
