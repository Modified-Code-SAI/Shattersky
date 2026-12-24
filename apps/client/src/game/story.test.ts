import { describe, expect, it } from 'vitest';
import { CAMPAIGN_MISSIONS } from './campaign.ts';
import {
  CAMPAIGN_ACTS,
  STORY_SCENES,
  STORY_SPEAKERS,
  actForBiome,
  allMilestoneChests,
  storyMetaForMission,
  storySceneFor,
} from './story.ts';

describe('The Shattered Crown Saga story data', () => {
  it('defines 4 Acts with 3 Biome Star Milestone Chests each (12 total)', () => {
    expect(CAMPAIGN_ACTS).toHaveLength(4);
    expect(allMilestoneChests()).toHaveLength(12);
    for (const act of CAMPAIGN_ACTS) {
      expect(actForBiome(act.biome).act).toBe(act.act);
      expect(act.milestoneChests.map((c) => c.starsRequired)).toEqual([5, 10, 15]);
    }
  });

  it('assigns story meta, topology, first-clear rewards, and 3 bonus objectives to all 20 islands', () => {
    const ids = new Set<string>();
    for (const mission of CAMPAIGN_MISSIONS) {
      const meta = storyMetaForMission(mission.id);
      expect(meta.missionId).toBe(mission.id);
      expect(meta.storyLog.length).toBeGreaterThan(20);
      expect(meta.firstClearCrowns).toBeGreaterThan(0);
      expect(meta.firstClearDust).toBeGreaterThan(0);
      expect(meta.objectives).toHaveLength(3);
      for (const obj of meta.objectives) {
        expect(ids.has(obj.id)).toBe(false);
        ids.add(obj.id);
        expect(obj.crownReward).toBeGreaterThan(0);
        expect(obj.dustReward).toBeGreaterThan(0);
      }
    }
    expect(ids.size).toBe(60);
  });

  it('provides intro and victory scenes for every Act opening and Boss climax with valid speakers', () => {
    expect(STORY_SCENES.length).toBeGreaterThanOrEqual(12);
    for (const scene of STORY_SCENES) {
      expect(scene.lines.length).toBeGreaterThanOrEqual(2);
      for (const line of scene.lines) {
        expect(STORY_SPEAKERS[line.speaker]).toBeDefined();
        expect(line.text.length).toBeGreaterThan(10);
      }
    }
    expect(storySceneFor('hm-1', 'intro')).not.toBeNull();
    expect(storySceneFor('hm-3', 'intro')).not.toBeNull();
    expect(storySceneFor('hm-3', 'victory')).not.toBeNull();
    expect(storySceneFor('sp-3', 'victory')?.title).toContain('Dawn');
  });
});
