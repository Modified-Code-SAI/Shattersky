import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { createSim } from '@shattersky/sim';
import { BIOME_IDS } from '../render/biomes.ts';
import {
  CAMPAIGN_MISSIONS,
  EMPTY_CAMPAIGN,
  MAX_CAMPAIGN_STARS,
  bossesDefeated,
  buildCampaignLayout,
  isMissionUnlocked,
  missionsInBiome,
  normalizeCampaignProgress,
  recordMissionStars,
  totalCampaignStars,
} from './campaign.ts';
import { campaignScenario } from './scenarios.ts';

const DATA = indexGameData(GAME_DATA);

describe('Sky-Conquest campaign', () => {
  it('defines 12 islands with 3 missions and 1 Boss Fortress in each of the 4 biomes', () => {
    expect(CAMPAIGN_MISSIONS).toHaveLength(12);
    expect(MAX_CAMPAIGN_STARS).toBe(36);
    for (const biome of BIOME_IDS) {
      const inBiome = missionsInBiome(biome);
      expect(inBiome).toHaveLength(3);
      expect(inBiome.filter((m) => m.isBoss)).toHaveLength(1);
    }
  });

  it('unlocks islands sequentially as Sigil stars are earned and preserves best star count', () => {
    expect(isMissionUnlocked('hm-1', EMPTY_CAMPAIGN)).toBe(true);
    expect(isMissionUnlocked('hm-2', EMPTY_CAMPAIGN)).toBe(false);

    let progress = recordMissionStars(EMPTY_CAMPAIGN, 'hm-1', 2);
    expect(isMissionUnlocked('hm-2', progress)).toBe(true);
    expect(isMissionUnlocked('hm-3', progress)).toBe(false);
    expect(totalCampaignStars(progress)).toBe(2);

    // Lower replay score never overwrites higher star record.
    progress = recordMissionStars(progress, 'hm-1', 1);
    expect(progress.stars['hm-1']).toBe(2);

    // Completing Boss Fortress increments bossesDefeated.
    progress = recordMissionStars(progress, 'hm-2', 3);
    progress = recordMissionStars(progress, 'hm-3', 3);
    expect(bossesDefeated(progress)).toBe(1);
    expect(isMissionUnlocked('sc-1', progress)).toBe(true);
  });

  it('generates valid deterministic simulation layouts for every single campaign island', () => {
    for (const mission of CAMPAIGN_MISSIONS) {
      const layout = buildCampaignLayout(mission, DATA);
      expect(layout.length, mission.id).toBeGreaterThan(5);
      expect(layout.some((s) => s.type === 'starheart')).toBe(true);

      const scenario = campaignScenario(mission, DATA);
      const sim = createSim(scenario.setup, GAME_DATA);
      expect(sim.world.raids).toHaveLength(1);
    }
  });

  it('sanitizes untrusted campaign save blobs cleanly', () => {
    const clean = normalizeCampaignProgress({
      stars: { 'hm-1': 5, 'hm-2': -2, bogus: 3, 'sc-1': 2.7 },
    });
    expect(clean.stars).toEqual({ 'hm-1': 3, 'sc-1': 2 });
  });
});
