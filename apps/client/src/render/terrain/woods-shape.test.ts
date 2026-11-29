import { BoxGeometry, BufferAttribute, type BufferGeometry } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { edgeRadius, landHeight, shoulderDrop, type IslandShape } from './island-shape.ts';
import {
  TREE_CLEARANCE,
  buildBoulderGeometry,
  buildFoliageGeometry,
  scatterShoulders,
  shortened,
} from './woods-shape.ts';

function island(id: number): IslandShape {
  return { centreX: 22, centreZ: 22, buildRadius: 17, rimRadius: 22, seed: 1009 + id * 7919 };
}

/** A stand-in for a model from the art pipeline: a box on the ground, with a colour at every point. */
function boxModel(wide: number, tall: number): BufferGeometry {
  const box = new BoxGeometry(wide, tall, wide);
  box.translate(0, tall / 2, 0);
  const count = box.getAttribute('position').count;
  box.setAttribute('color', new BufferAttribute(new Float32Array(count * 3).fill(0.5), 3));
  return box;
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

  it('plants the art pipeline’s models where it has them, clear of the play ground', () => {
    // A tree far wider than any real one, to prove a crown is never let over the rim.
    const models = {
      trees: [boxModel(9, 3.4), boxModel(2.6, 3)],
      bushes: [boxModel(1.3, 0.7)],
      mounds: [boxModel(0.8, 0.25)],
    };
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      const scatter = scatterShoulders(shape);
      const planted = buildFoliageGeometry(scatter, shape.seed, models);
      const position = planted.getAttribute('position');
      // One box for every tree, bush and mound, and no stand-in beside them.
      const boxes = scatter.trees.length + scatter.bushes.length + scatter.mounds.length;
      expect(position.count).toBe(boxes * 24);
      expect(planted.getAttribute('sway').count).toBe(position.count);
      let nearest = Infinity;
      for (let i = 0; i < position.count; i++) {
        nearest = Math.min(nearest, beyondRim(shape, { x: position.getX(i), z: position.getZ(i) }));
      }
      expect(nearest).toBeGreaterThan(0.25);
      // The same island always grows the same wood.
      const again = buildFoliageGeometry(scatterShoulders(shape), shape.seed, models);
      expect([...again.getAttribute('position').array]).toEqual([...position.array]);
    }
  });

  it('is a thick wood, with room for a crown noted for every tree', () => {
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      const scatter = scatterShoulders(shape);
      expect(scatter.trees.length).toBeGreaterThan(20);
      for (const tree of scatter.trees) {
        expect(tree.room).toBeCloseTo(beyondRim(shape, tree) - 0.3, 5);
      }
    }
  });

  it('grows its largest trees farthest out, and none tall enough to hide the play ground', () => {
    const models = { trees: [boxModel(2, 3)], bushes: [], mounds: [] };
    for (const id of [0, 1, 2, 3]) {
      const shape = island(id);
      const scatter = scatterShoulders(shape);
      // With no bush or mound models, the planted trees are the first boxes of the mesh.
      const position = buildFoliageGeometry(scatter, shape.seed, models).getAttribute('position');
      const heights = scatter.trees.map((_, index) => {
        let top = -Infinity;
        let foot = Infinity;
        for (let i = index * 24; i < index * 24 + 24; i++) {
          top = Math.max(top, position.getY(i));
          foot = Math.min(foot, position.getY(i));
        }
        return top - foot;
      });
      scatter.trees.forEach((tree, index) => {
        const height = heights[index] ?? 0;
        // Never more than 1.7 times the model's own size.
        expect(height).toBeLessThanOrEqual(3 * 1.7 + 0.001);
        // From across the island a tree hides no more ground than the nearest, smallest ones do.
        expect(height).toBeLessThanOrEqual(tree.room + 2.2 + 0.001);
      });
      const byRoom = scatter.trees
        .map((tree, index) => ({ room: tree.room, height: heights[index] ?? 0 }))
        .sort((a, b) => a.room - b.room);
      const mean = (list: readonly { height: number }[]): number =>
        list.reduce((sum, one) => sum + one.height, 0) / list.length;
      const half = Math.floor(byRoom.length / 2);
      expect(mean(byRoom.slice(half))).toBeGreaterThan(mean(byRoom.slice(0, half)) * 1.15);
    }
  });

  it('keeps its stand-ins for any kind of scenery that has no model', () => {
    const shape = island(1);
    const scatter = scatterShoulders(shape);
    const standIns = buildFoliageGeometry(scatter, shape.seed);
    const withBushes = buildFoliageGeometry(scatter, shape.seed, {
      trees: [],
      bushes: [boxModel(1.3, 0.7)],
      mounds: [],
    });
    // The trees are still built here, so there is far more to it than the bushes' boxes.
    expect(withBushes.getAttribute('position').count).toBeGreaterThan(scatter.bushes.length * 24);
    expect(withBushes.getAttribute('position').count).not.toBe(
      standIns.getAttribute('position').count,
    );
  });
});

describe('a tree as it is planted', () => {
  it('stands on a shorter trunk, with its head set lower but not squashed', () => {
    // The foot stays on the ground and the trunk is pressed down evenly.
    expect(shortened(0, 0.35)).toBe(0);
    expect(shortened(0.2, 0.35)).toBeCloseTo(0.2 * 0.65, 9);
    // The head keeps its own depth: its top and bottom move down together.
    expect(shortened(1, 0.35) - shortened(0.8, 0.35)).toBeCloseTo(0.2, 9);
    expect(shortened(1, 0.35)).toBeLessThan(1);
    // No step anywhere, and a higher point always stays higher.
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const now = shortened(t, 0.35);
      expect(now).toBeGreaterThan(last);
      if (last >= 0) expect(now - last).toBeLessThan(0.0101);
      last = now;
    }
    // Left as modelled, nothing moves.
    for (const t of [0, 0.3, 0.5, 0.65, 1]) expect(shortened(t, 0)).toBeCloseTo(t, 9);
  });
});
