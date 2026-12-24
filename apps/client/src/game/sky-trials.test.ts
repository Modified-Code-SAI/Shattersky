import { describe, expect, it } from 'vitest';
import { dailySkyTrialForDay, missionForDailyTrial } from './sky-trials.ts';

describe('Daily Rotating Sky-Trial Challenge', () => {
  it('deterministically picks a rotating Sky-Trial per calendar day across biomes', () => {
    const a = dailySkyTrialForDay('2026-12-24');
    const aRepeat = dailySkyTrialForDay('2026-12-24');
    expect(aRepeat).toEqual(a);

    const biomes = new Set<string>();
    for (let day = 1; day <= 20; day++) {
      const key = `2026-12-${String(day).padStart(2, '0')}`;
      const trial = dailySkyTrialForDay(key);
      biomes.add(trial.biome);
      expect(trial.mutatorIds.length).toBeGreaterThanOrEqual(2);
      expect(trial.bountyCrowns).toBe(420);
      expect(trial.bountyDust).toBe(160);
    }
    expect(biomes.size).toBe(4);
  });

  it('builds a valid CampaignMission payload preserving trial biome and mutators', () => {
    const trial = dailySkyTrialForDay('2026-12-25');
    const mission = missionForDailyTrial(trial);
    expect(mission.name).toBe(trial.name);
    expect(mission.biome).toBe(trial.biome);
    expect(mission.mutatorIds).toEqual(trial.mutatorIds);
    expect(mission.squads.length).toBeGreaterThan(0);
  });
});
