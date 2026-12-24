import { describe, expect, it } from 'vitest';
import { edgeRadius, type IslandShape } from './island-shape.ts';
import { SHARD_UNIFORMS, planSkyShards, setSkyShardReducedMotion } from './sky-shards.ts';

const SAMPLE_SHAPE: IslandShape = {
  centreX: 22,
  centreZ: 22,
  buildRadius: 15,
  rimRadius: 19,
  seed: 1009,
};

describe('Floating perimeter sky-shards', () => {
  it('places 12 levitating shards strictly past the island cliff edge below plateau level', () => {
    const placements = planSkyShards(SAMPLE_SHAPE);
    expect(placements).toHaveLength(12);
    for (const shard of placements) {
      const dist = Math.hypot(shard.x - SAMPLE_SHAPE.centreX, shard.z - SAMPLE_SHAPE.centreZ);
      const edge = edgeRadius(SAMPLE_SHAPE, shard.angle);
      expect(dist).toBeGreaterThanOrEqual(edge + 3.7);
      expect(shard.y).toBeLessThan(-1.0);
      expect(shard.width).toBeGreaterThan(0.5);
    }
  });

  it('toggles GPU bobbing motion cleanly for reduced-motion accessibility', () => {
    setSkyShardReducedMotion(true);
    expect(SHARD_UNIFORMS.motionActive.value).toBe(0);
    setSkyShardReducedMotion(false);
    expect(SHARD_UNIFORMS.motionActive.value).toBe(1);
  });
});
