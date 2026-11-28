import { describe, expect, it } from 'vitest';
import { edgeRadius, landHeight, shoulderDrop, type IslandShape } from './island-shape.ts';
import {
  TREE_CLEARANCE,
  buildBoulderGeometry,
  buildFoliageGeometry,
  scatterShoulders,
} from './woods-shape.ts';

function island(id: number): IslandShape {
  return { centreX: 22, centreZ: 22, buildRadius: 17, rimRadius: 22, seed: 1009 + id * 7919 };
}

function beyondRim(shape: IslandShape, spot: { x: number; z: number }): number {
  return Math.hypot(spot.x - shape.centreX, spot.z - shape.centreZ) - shape.rimRadius;
}

describe('the island beyond its rim', () => {
  it('is level ground everywhere a unit can stand', () => {
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      for (let i = 0; i < 720; i++) {
        const angle = (i / 720) * Math.PI * 2;
        expect(shoulderDrop(shape, angle, 0)).toBe(0);
        // A little beyond the rim too, so nobody stands on thin air.
        expect(shoulderDrop(shape, angle, 0.15)).toBeLessThan(0.001);
        expect(edgeRadius(shape, angle)).toBeGreaterThanOrEqual(shape.rimRadius + 0.2);
      }
      expect(landHeight(shape, shape.centreX + 3, shape.centreZ - 5)).toBe(0);
    }
  });

  it('has shoulders on part of the coast and plain cliff on the rest', () => {
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      let wooded = 0;
      for (let i = 0; i < 360; i++) {
        const angle = (i / 360) * Math.PI * 2;
        if (edgeRadius(shape, angle) - shape.rimRadius > 2.4) wooded++;
      }
      expect(wooded).toBeGreaterThan(90);
      expect(wooded).toBeLessThan(300);
    }
  });
});

describe('what stands on the shoulders', () => {
  it('is the same every time for the same island', () => {
    expect(scatterShoulders(island(2))).toEqual(scatterShoulders(island(2)));
    expect(scatterShoulders(island(2))).not.toEqual(scatterShoulders(island(3)));
  });

  it('never stands where a unit can walk', () => {
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      const scatter = scatterShoulders(shape);
      expect(scatter.trees.length).toBeGreaterThan(8);
      expect(scatter.boulders.length).toBeGreaterThan(30);
      for (const tree of scatter.trees) {
        expect(beyondRim(shape, tree)).toBeGreaterThanOrEqual(TREE_CLEARANCE - 0.001);
      }
      for (const bush of scatter.bushes) {
        expect(beyondRim(shape, bush)).toBeGreaterThanOrEqual(1.25 + bush.size - 0.001);
      }
      for (const boulder of scatter.boulders) {
        expect(beyondRim(shape, boulder)).toBeGreaterThanOrEqual(0.3 + boulder.size * 0.75 - 0.001);
      }
    }
  });

  it('stays cheap to draw', () => {
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      const scatter = scatterShoulders(shape);
      const boulders = buildBoulderGeometry(scatter, shape.seed);
      const foliage = buildFoliageGeometry(scatter, shape.seed);
      const triangles = ((boulders.getIndex()?.count ?? 0) + (foliage.getIndex()?.count ?? 0)) / 3;
      expect(triangles).toBeLessThan(90_000);
      // Every point has a colour, and every leaf and limb says how far the wind moves it.
      expect(foliage.getAttribute('sway').count).toBe(foliage.getAttribute('position').count);
      expect(boulders.getAttribute('color').count).toBe(boulders.getAttribute('position').count);
    }
  });
});
