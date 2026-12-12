import { describe, expect, it } from 'vitest';
import { emptyCampaignProgress, missionsInBiome, type CampaignProgress } from '../game/campaign.ts';
import { BIOME_IDS } from '../render/biomes.ts';
import {
  MAP_VIEWBOX_HEIGHT,
  MAP_VIEWBOX_WIDTH,
  briefingCommanderQuote,
  buildConstellationLayout,
  curvedRoutePath,
  defaultSelectedMissionId,
} from './campaign-map.ts';

describe('campaign-map', () => {
  it('builds 5 bounded nodes and 4 curved routes for every biome', () => {
    const progress = emptyCampaignProgress();
    for (const biome of BIOME_IDS) {
      const missions = missionsInBiome(biome);
      const layout = buildConstellationLayout(biome, missions, progress);
      expect(layout.nodes).toHaveLength(5);
      expect(layout.routes).toHaveLength(4);
      expect(layout.stars.length).toBeGreaterThan(10);
      for (const node of layout.nodes) {
        expect(node.xPct).toBeGreaterThanOrEqual(10);
        expect(node.xPct).toBeLessThanOrEqual(90);
        expect(node.yPct).toBeGreaterThanOrEqual(20);
        expect(node.yPct).toBeLessThanOrEqual(80);
        expect(node.svgX).toBeGreaterThan(0);
        expect(node.svgX).toBeLessThan(MAP_VIEWBOX_WIDTH);
        expect(node.svgY).toBeGreaterThan(0);
        expect(node.svgY).toBeLessThan(MAP_VIEWBOX_HEIGHT);
      }
      for (const route of layout.routes) {
        expect(route.pathD).toMatch(/^M [\d.-]+ [\d.-]+ Q [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+$/);
      }
    }
  });

  it('classifies cleared, available, and locked nodes and routes accurately', () => {
    const progress: CampaignProgress = {
      stars: { 'hm-1': 3, 'hm-2': 2 },
    };
    const missions = missionsInBiome('highmeadow');
    const layout = buildConstellationLayout('highmeadow', missions, progress);
    expect(layout.nodes.map((n) => n.status)).toEqual([
      'cleared',
      'cleared',
      'available',
      'locked',
      'locked',
    ]);
    expect(layout.routes.map((r) => r.state)).toEqual(['cleared', 'available', 'locked', 'locked']);
    expect(defaultSelectedMissionId(missions, progress)).toBe('hm-2a');
  });

  it('selects the boss island when all islands in a biome are cleared and first when locked', () => {
    const allCleared: CampaignProgress = {
      stars: { 'hm-1': 3, 'hm-2': 3, 'hm-2a': 3, 'hm-2b': 3, 'hm-3': 3 },
    };
    expect(defaultSelectedMissionId(missionsInBiome('highmeadow'), allCleared)).toBe('hm-3');
    expect(defaultSelectedMissionId(missionsInBiome('stormpeak'), emptyCampaignProgress())).toBe(
      'sp-1',
    );
  });

  it('returns Boss Commander taunt quotes only for Boss Fortresses', () => {
    const highmeadow = missionsInBiome('highmeadow');
    const first = highmeadow[0];
    const hmBoss = highmeadow[4];
    expect(first).toBeDefined();
    expect(hmBoss).toBeDefined();
    if (first !== undefined) expect(briefingCommanderQuote(first)).toBeNull();
    if (hmBoss !== undefined) {
      expect(briefingCommanderQuote(hmBoss)).toContain('Highmeadow has stood a century');
    }

    const stormpeak = missionsInBiome('stormpeak');
    const spBoss = stormpeak[4];
    expect(spBoss).toBeDefined();
    if (spBoss !== undefined) {
      expect(briefingCommanderQuote(spBoss)).toContain('Ash and lightning');
    }
  });

  it('produces valid quadratic Bezier curves for coincident or spaced points', () => {
    expect(curvedRoutePath(100, 100, 200, 140, 1)).toMatch(/^M 100\.0 100\.0 Q /);
    expect(curvedRoutePath(50, 50, 50, 50, -1)).toBe('M 50.0 50.0 Q 50.0 50.0 50.0 50.0');
  });
});
