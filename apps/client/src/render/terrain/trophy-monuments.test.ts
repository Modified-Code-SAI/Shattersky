import { describe, expect, it } from 'vitest';
import { edgeRadius, type IslandShape } from './island-shape.ts';
import { planTrophyPlacements } from './trophy-monuments.ts';

const SAMPLE_SHAPE: IslandShape = {
  seed: 42,
  centreX: 22,
  centreZ: 22,
  buildRadius: 15,
  rimRadius: 20,
};

describe('Citadel Boss Trophy Monuments', () => {
  it('places conquered Act Boss monuments strictly on solid outer shoulders inside the cliff rim', () => {
    const placements = planTrophyPlacements(SAMPLE_SHAPE, ['hm-3', 'sc-3', 'fs-3', 'sp-3']);
    expect(placements).toHaveLength(4);
    for (const p of placements) {
      const dx = p.x - SAMPLE_SHAPE.centreX;
      const dz = p.z - SAMPLE_SHAPE.centreZ;
      const dist = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      const cliffEdge = edgeRadius(SAMPLE_SHAPE, angle);
      expect(dist).toBeGreaterThanOrEqual(SAMPLE_SHAPE.rimRadius + 0.95);
      expect(dist).toBeLessThanOrEqual(cliffEdge - 1.0);
    }
  });

  it('ignores non-boss mission IDs and deduplicates conquered bosses', () => {
    const placements = planTrophyPlacements(SAMPLE_SHAPE, ['hm-1', 'hm-3', 'hm-3', 'bogus']);
    expect(placements).toHaveLength(1);
    expect(placements[0]?.missionId).toBe('hm-3');
  });
});
