import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { createSim } from '@shattersky/sim';
import { PRESETS, PRESET_IDS, buildPresetLayout } from './presets.ts';
import { builderScenario } from './scenarios.ts';

const data = indexGameData(GAME_DATA);

describe('stronghold presets', () => {
  it('exposes metadata for every preset id', () => {
    expect(PRESETS.map((entry) => entry.id)).toEqual([...PRESET_IDS]);
  });

  it('produces valid, sim-accepted, non-empty layouts for every preset across tiers I to V', () => {
    for (const presetId of PRESET_IDS) {
      let previousBuildings = 0;
      for (const tier of [1, 2, 3, 4, 5]) {
        const layout = buildPresetLayout(presetId, tier, data);
        // Must always begin with the Starheart and include walls + buildings.
        expect(layout[0]?.type).toBe('starheart');
        expect(layout.length).toBeGreaterThan(10);

        const buildings = layout.filter((piece) => {
          const cat = data.structure(piece.type)?.category;
          return cat !== 'wall' && cat !== 'trap';
        }).length;
        // Higher tiers should include at least as many counted buildings as lower tiers.
        expect(buildings).toBeGreaterThanOrEqual(previousBuildings);
        previousBuildings = buildings;

        // Every layout must boot cleanly in the authoritative simulation.
        const scenario = builderScenario(42 + tier, tier, layout);
        const sim = createSim(scenario.setup, GAME_DATA);
        expect(sim.world.structures.length).toBe(layout.length);
      }
    }
  });
});
