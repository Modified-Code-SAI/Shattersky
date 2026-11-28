import { describe, expect, it } from 'vitest';
import { FALL_DEPTH, buildBrookGeometry } from './brook-shape.ts';
import {
  brookAngle,
  brookCourse,
  brookHalfWidth,
  brookSide,
  edgeRadius,
  landHeight,
  shoulderWidth,
  type IslandShape,
} from './island-shape.ts';
import { scatterShoulders } from './woods-shape.ts';

const island = (seed: number): IslandShape => ({
  centreX: 30,
  centreZ: 30,
  buildRadius: 20,
  rimRadius: 26,
  seed,
});

/** Islands of several seeds that have a brook. */
const WATERED = [1009, 8928, 16847, 24766, 31, 77, 4242]
  .map(island)
  .filter((shape) => brookCourse(shape) !== null);

/** Where a spot is against the brook: how far past the rim, and how far to the side of its middle. */
function against(shape: IslandShape, x: number, z: number): { beyond: number; side: number } {
  const dx = x - shape.centreX;
  const dz = z - shape.centreZ;
  const beyond = Math.hypot(dx, dz) - shape.rimRadius;
  return { beyond, side: Math.abs(brookSide(shape, Math.atan2(dz, dx), beyond)) };
}

describe('where an island’s brook runs', () => {
  it('gives most islands a brook', () => {
    expect(WATERED.length).toBeGreaterThanOrEqual(4);
  });

  it('runs down a shoulder wide enough to hold it, from beyond the rim to the coast', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      if (course === null) throw new Error('No brook.');
      expect(shoulderWidth(shape, course.angle)).toBeGreaterThan(4);
      expect(course.from).toBeGreaterThan(1.3);
      expect(course.to).toBeCloseTo(edgeRadius(shape, course.angle) - shape.rimRadius, 6);
      expect(course.to - course.from).toBeGreaterThan(2.5);
    }
  });

  it('is the same every time for the same island', () => {
    expect(brookCourse(island(1009))).toEqual(brookCourse(island(1009)));
  });

  it('begins as a point, swells into a pool and narrows to a stream', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      if (course === null) throw new Error('No brook.');
      expect(brookHalfWidth(course, course.from)).toBe(0);
      const pool = brookHalfWidth(course, course.from + 1.3);
      const stream = brookHalfWidth(course, course.to - 0.5);
      expect(pool).toBeGreaterThan(1.2);
      expect(stream).toBeGreaterThan(0.5);
      expect(stream).toBeLessThan(pool);
    }
  });

  it('wears a dell: level across the water, and lower than its banks', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      if (course === null) throw new Error('No brook.');
      for (const beyond of [course.from + 1.3, (course.from + course.to) / 2, course.to - 0.8]) {
        const radius = shape.rimRadius + beyond;
        const half = brookHalfWidth(course, beyond);
        const at = (side: number): number => {
          const angle = brookAngle(shape, course, beyond, side);
          return landHeight(
            shape,
            shape.centreX + Math.cos(angle) * radius,
            shape.centreZ + Math.sin(angle) * radius,
          );
        };
        // From one edge of the water to the other the bed is level.
        for (const share of [-1, -0.5, 0.5, 1]) {
          expect(at(share * half)).toBeCloseTo(at(0), 6);
        }
        // The land may slope from one side to the other, so the bed is set
        // against the middle of its two banks.
        const banks = (at(-half - 1.5) + at(half + 1.5)) / 2;
        expect(at(0)).toBeLessThan(banks - 0.05);
      }
    }
  });
});

describe('the brook’s water', () => {
  it('is nothing on an island with no brook', () => {
    const dry = [3, 5, 11, 12, 13, 21, 22, 23, 1, 2].map(island).find((shape) => {
      return brookCourse(shape) === null;
    });
    // Nearly every island has one. Where one does not, there is no water to draw.
    if (dry !== undefined) expect(buildBrookGeometry(dry)).toBeNull();
  });

  it('lies just above the land all the way to the coast', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      const water = buildBrookGeometry(shape);
      if (course === null || water === null) throw new Error('No brook.');
      const position = water.getAttribute('position');
      const colour = water.getAttribute('color');
      let onLand = 0;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const z = position.getZ(i);
        const beyond = Math.hypot(x - shape.centreX, z - shape.centreZ) - shape.rimRadius;
        // Rows in the air are told by their place past the coast, or by falling.
        if (colour.getX(i) > 0 || beyond > course.to + 1e-3) continue;
        onLand++;
        const above = position.getY(i) - landHeight(shape, x, z);
        expect(above).toBeGreaterThan(0.01);
        expect(above).toBeLessThan(0.08);
      }
      expect(onLand).toBeGreaterThan(60);
    }
  });

  it('falls from the coast and thins away to nothing', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      const water = buildBrookGeometry(shape);
      if (course === null || water === null) throw new Error('No brook.');
      const position = water.getAttribute('position');
      const colour = water.getAttribute('color');
      // The middle point of each row is the fourth of seven.
      const rows = position.count / 7;
      expect(Number.isInteger(rows)).toBe(true);
      let lowest = Infinity;
      let before = Infinity;
      let falling = 0;
      for (let row = 0; row < rows; row++) {
        const i = row * 7 + 3;
        if (colour.getX(i) > 0) {
          falling++;
          // Each row of the fall is lower than the one before it.
          expect(position.getY(i)).toBeLessThan(before);
        }
        before = position.getY(i);
        lowest = Math.min(lowest, before);
      }
      expect(falling).toBeGreaterThan(10);
      const last = (rows - 1) * 7 + 3;
      expect(colour.getZ(last)).toBe(0);
      const lip = landHeight(
        shape,
        shape.centreX + Math.cos(course.angle) * (shape.rimRadius + course.to),
        shape.centreZ + Math.sin(course.angle) * (shape.rimRadius + course.to),
      );
      expect(lip - lowest).toBeGreaterThan(FALL_DEPTH - 1);
      expect(lip - lowest).toBeLessThan(FALL_DEPTH + 1);
    }
  });

  it('carries how long the water has been running, rising all the way down', () => {
    const shape = WATERED[0];
    if (shape === undefined) throw new Error('No brook.');
    const water = buildBrookGeometry(shape);
    if (water === null) throw new Error('No brook.');
    const flow = water.getAttribute('uv');
    let before = -1;
    for (let row = 0; row < flow.count / 7; row++) {
      const seconds = flow.getY(row * 7 + 3);
      expect(seconds).toBeGreaterThan(before);
      before = seconds;
      // Across a row it runs from one water's edge to the other.
      expect(flow.getX(row * 7 + 1)).toBe(-1);
      expect(flow.getX(row * 7 + 5)).toBe(1);
    }
  });
});

describe('what stands near the brook', () => {
  it('keeps every boulder, tree, bush and mound out of the water', () => {
    for (const shape of WATERED) {
      const course = brookCourse(shape);
      if (course === null) throw new Error('No brook.');
      const scatter = scatterShoulders(shape);
      const inWater = (x: number, z: number, reach: number): boolean => {
        const { beyond, side } = against(shape, x, z);
        if (beyond < course.from - reach) return false;
        return side < brookHalfWidth(course, Math.max(beyond, course.from + 0.3)) + reach - 1e-9;
      };
      for (const tree of scatter.trees) expect(inWater(tree.x, tree.z, 0.5)).toBe(false);
      for (const boulder of scatter.boulders) {
        expect(inWater(boulder.x, boulder.z, boulder.size * 0.7)).toBe(false);
      }
      for (const bush of scatter.bushes)
        expect(inWater(bush.x, bush.z, bush.size * 0.8)).toBe(false);
      for (const mound of scatter.mounds) expect(inWater(mound.x, mound.z, mound.size)).toBe(false);
    }
  });
});
