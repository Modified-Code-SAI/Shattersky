import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { createSim, isFootprintWalkableInTopology } from '@shattersky/sim';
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
import { emptyChronicle } from './chronicle.ts';
import { campaignScenario } from './scenarios.ts';
import { storyMetaForMission } from './story.ts';

const DATA = indexGameData(GAME_DATA);

describe('Sky-Conquest campaign', () => {
  it('defines 20 islands with 5 missions and 1 Boss Fortress in each of the 4 biomes', () => {
    expect(CAMPAIGN_MISSIONS).toHaveLength(20);
    expect(MAX_CAMPAIGN_STARS).toBe(60);
    for (const biome of BIOME_IDS) {
      const inBiome = missionsInBiome(biome);
      expect(inBiome).toHaveLength(5);
      expect(inBiome.filter((m) => m.isBoss)).toHaveLength(1);
    }
  });

  it('showcases all 13 units and all 8 Invocations across the campaign', () => {
    const units = new Set<string>();
    const invocations = new Set<string>();
    for (const mission of CAMPAIGN_MISSIONS) {
      for (const s of mission.squads) units.add(s.unitType);
      for (const inv of mission.invocations) invocations.add(inv.invocation);
    }
    for (const unit of GAME_DATA.units) {
      expect(units.has(unit.id), `Campaign should showcase unit ${unit.id}`).toBe(true);
    }
    for (const inv of GAME_DATA.invocations) {
      expect(invocations.has(inv.id), `Campaign should showcase invocation ${inv.id}`).toBe(true);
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

    // Completing Boss Fortress increments bossesDefeated and unlocks next biome.
    progress = recordMissionStars(progress, 'hm-2', 3);
    progress = recordMissionStars(progress, 'hm-2a', 2);
    progress = recordMissionStars(progress, 'hm-2b', 2);
    progress = recordMissionStars(progress, 'hm-3', 3);
    expect(bossesDefeated(progress)).toBe(1);
    expect(isMissionUnlocked('sc-1', progress)).toBe(true);
  });

  it('generates valid deterministic simulation layouts with real mutators, topologies, and DefenseBot AI', () => {
    const sizeTiles = DATA.data.rules.island.sizeTiles;
    const seenTopologies = new Set<string>();
    for (const mission of CAMPAIGN_MISSIONS) {
      const topology = storyMetaForMission(mission.id).topology;
      seenTopologies.add(topology);
      const layout = buildCampaignLayout(mission, DATA, topology);
      expect(layout.length, mission.id).toBeGreaterThan(5);
      expect(layout.some((s) => s.type === 'starheart')).toBe(true);
      for (const piece of layout) {
        const def = DATA.structure(piece.type);
        expect(def).toBeDefined();
        if (def === undefined) continue;
        const size =
          piece.facing % 2 === 1
            ? { w: def.footprint.h, h: def.footprint.w }
            : { w: def.footprint.w, h: def.footprint.h };
        expect(
          isFootprintWalkableInTopology(topology, sizeTiles, piece.tile, size),
          `${mission.id} ${piece.type} at (${piece.tile.tx},${piece.tile.ty}) on ${topology}`,
        ).toBe(true);
      }

      const scenario = campaignScenario(mission, DATA);
      expect(scenario.setup.islandTopology).toBe(topology);
      const sim = createSim(scenario.setup, GAME_DATA);
      expect(sim.world.raids).toHaveLength(1);
      expect([...(sim.world.mutators ?? [])].sort()).toEqual([...mission.mutatorIds].sort());
      if (mission.isBoss) {
        expect(scenario.bots?.length).toBe(1);
      }
    }
    expect([...seenTopologies].sort()).toEqual([
      'craterRim',
      'plateau',
      'terracedOverlook',
      'twinBridge',
    ]);
  });

  it('grants bonus heavy/siege reinforcements on Boss Fortresses with Heart of the Citadel (art_bastion)', () => {
    const boss = CAMPAIGN_MISSIONS.find((m) => m.id === 'hm-3');
    expect(boss).toBeDefined();
    if (boss === undefined) return;
    const chronicle = {
      ...emptyChronicle(),
      talents: { art_bastion: 2 },
    };
    const scenario = campaignScenario(boss, DATA, 'orrinVale', { chronicle });
    const sim = createSim(scenario.setup, GAME_DATA);
    expect(sim.world.raids).toHaveLength(1);
    const squads = scenario.setup.players[0]?.squads ?? [];
    const baseTotal = boss.squads.reduce((sum, s) => sum + s.count, 0);
    const boostedTotal = squads.reduce((sum, s) => sum + s.count, 0);
    expect(squads.some((s) => s.unitType === 'colossus')).toBe(true);
    expect(boostedTotal).toBe(baseTotal + 2);
  });

  it('sanitizes untrusted campaign save blobs cleanly', () => {
    const clean = normalizeCampaignProgress({
      stars: { 'hm-1': 5, 'hm-2': -2, bogus: 3, 'sc-1': 2.7 },
    });
    expect(clean.stars).toEqual({ 'hm-1': 3, 'sc-1': 2 });
  });
});
