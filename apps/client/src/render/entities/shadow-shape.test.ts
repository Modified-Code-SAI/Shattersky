import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TROOP_LOOK, TROOP_LOOKS, buildStandInRig } from './rig.ts';
import { principalAxes, shadowBoxes } from './shadow-shape.ts';

type Point = readonly [number, number, number];

/** A shape of loose points, each pulled by the two bones and pulls given. */
function points(
  list: readonly { at: Point; skin: readonly [number, number, number, number] }[],
): BufferGeometry {
  const shape = new BufferGeometry();
  shape.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(list.flatMap((each) => [...each.at])), 3),
  );
  shape.setAttribute(
    'skin',
    new BufferAttribute(new Float32Array(list.flatMap((each) => [...each.skin])), 4),
  );
  return shape;
}

/** The points of a stick from `from` to `to`, a little thick, all on one bone. */
function stick(
  from: Point,
  to: Point,
  bone: number,
): { at: Point; skin: [number, number, number, number] }[] {
  const out: { at: Point; skin: [number, number, number, number] }[] = [];
  for (let step = 0; step <= 10; step++) {
    const t = step / 10;
    for (const [dx, dz] of [
      [0.05, 0],
      [-0.05, 0],
      [0, 0.05],
      [0, -0.05],
    ] as const) {
      out.push({
        at: [
          from[0] + (to[0] - from[0]) * t + dx,
          from[1] + (to[1] - from[1]) * t,
          from[2] + (to[2] - from[2]) * t + dz,
        ],
        skin: [bone, bone, 1, 0],
      });
    }
  }
  return out;
}

const corners = (shape: BufferGeometry, box: number): Point[] => {
  const position = shape.getAttribute('position');
  return Array.from({ length: 8 }, (_, corner) => {
    const i = box * 8 + corner;
    return [position.getX(i), position.getY(i), position.getZ(i)] as const;
  });
};

describe('the directions a cloud of points is spread along', () => {
  it('finds the long way of a slanted cloud first', () => {
    // Points along the line x = y, spread a little across it.
    const [first, second, third] = principalAxes([10, 10, 0.1, 9.5, 0, 0]);
    expect(Math.abs(first[0])).toBeCloseTo(Math.SQRT1_2, 3);
    expect(Math.abs(first[1])).toBeCloseTo(Math.SQRT1_2, 3);
    expect(first[0] * first[1]).toBeGreaterThan(0);
    expect(Math.abs(first[2])).toBeCloseTo(0, 5);
    // The three are at right angles.
    const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    expect(dot(first, second)).toBeCloseTo(0, 6);
    expect(dot(first, third)).toBeCloseTo(0, 6);
    expect(dot(second, third)).toBeCloseTo(0, 6);
  });

  it('leaves a cloud that is already square to the axes alone', () => {
    const [first, second, third] = principalAxes([1, 4, 9, 0, 0, 0]);
    expect(first.map(Math.abs)).toEqual([0, 0, 1]);
    expect(second.map(Math.abs)).toEqual([0, 1, 0]);
    expect(third.map(Math.abs)).toEqual([1, 0, 0]);
  });
});

describe('the boxes that cast a troop’s shadow', () => {
  it('makes one box of twelve triangles for each bone', () => {
    const shape = points([...stick([0, 0, 0], [0, 1, 0], 0), ...stick([0, 1, 0], [1, 2, 0], 3)]);
    const boxes = shadowBoxes(shape);
    expect(boxes.getAttribute('position').count).toBe(16);
    expect(boxes.getIndex()?.count).toBe(72);
    // Each box goes wholly with its own bone, lowest bone first.
    const skin = boxes.getAttribute('skin');
    expect([skin.getX(0), skin.getY(0), skin.getZ(0), skin.getW(0)]).toEqual([0, 0, 1, 0]);
    expect([skin.getX(8), skin.getY(8), skin.getZ(8), skin.getW(8)]).toEqual([3, 3, 1, 0]);
  });

  it('lays a box along a slanted limb instead of boxing in the air around it', () => {
    const shape = points(stick([0, 0, 0], [1, 1, 0], 0));
    const boxes = shadowBoxes(shape);
    // Every corner stays close to the limb's own line, x = y: a box square to
    // the axes would have corners half a unit from it.
    for (const corner of corners(boxes, 0)) {
      expect(Math.abs(corner[0] - corner[1]) / Math.SQRT2).toBeLessThan(0.08);
    }
  });

  it('stays inside the shape it stands for', () => {
    const shape = points(stick([0, 0, 0], [0, 2, 0], 0));
    for (const corner of corners(shadowBoxes(shape), 0)) {
      expect(corner[1]).toBeGreaterThan(0);
      expect(corner[1]).toBeLessThan(2);
      expect(Math.hypot(corner[0], corner[2])).toBeLessThan(0.075);
    }
  });

  it('faces every side of every box outward', () => {
    const shape = points([...stick([0, 0, 0], [1, 1, 0], 0), ...stick([0, 0, 0], [-1, 2, 1], 1)]);
    const boxes = shadowBoxes(shape);
    const position = boxes.getAttribute('position');
    const index = boxes.getIndex();
    if (index === null) throw new Error('The boxes have no triangles.');
    for (let face = 0; face < index.count; face += 3) {
      const box = Math.floor(index.getX(face) / 8);
      const middle = [0, 0, 0];
      for (const corner of corners(boxes, box)) {
        middle[0] = (middle[0] ?? 0) + corner[0] / 8;
        middle[1] = (middle[1] ?? 0) + corner[1] / 8;
        middle[2] = (middle[2] ?? 0) + corner[2] / 8;
      }
      const at = (i: number): Point => [position.getX(i), position.getY(i), position.getZ(i)];
      const a = at(index.getX(face));
      const b = at(index.getX(face + 1));
      const c = at(index.getX(face + 2));
      const normal = [
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ];
      const outward =
        (normal[0] ?? 0) * (a[0] - (middle[0] ?? 0)) +
        (normal[1] ?? 0) * (a[1] - (middle[1] ?? 0)) +
        (normal[2] ?? 0) * (a[2] - (middle[2] ?? 0));
      expect(outward).toBeGreaterThan(0);
    }
  });

  it('counts a point with the bone that pulls on it hardest', () => {
    const shape = points([
      ...stick([0, 0, 0], [0, 1, 0], 0),
      // These lean on bone 0 a little, and belong to bone 5.
      ...stick([2, 0, 0], [2, 1, 0], 0).map((each) => ({
        at: each.at,
        skin: [0, 5, 0.3, 0.7] as [number, number, number, number],
      })),
    ]);
    const boxes = shadowBoxes(shape);
    expect(boxes.getAttribute('position').count).toBe(16);
    expect(boxes.getAttribute('skin').getX(8)).toBe(5);
    for (const corner of corners(boxes, 1)) expect(corner[0]).toBeGreaterThan(1.9);
  });

  it('gives no box to a bone that moves next to nothing', () => {
    const shape = points([
      ...stick([0, 0, 0], [0, 1, 0], 0),
      { at: [5, 5, 5], skin: [2, 2, 1, 0] },
      { at: [5, 6, 5], skin: [2, 2, 1, 0] },
    ]);
    expect(shadowBoxes(shape).getAttribute('position').count).toBe(8);
  });

  it('is far lighter than a real troop, and about its size', () => {
    for (const [unit, height] of [
      ['kindling', 0.52],
      ['cragback', 1.53],
    ] as const) {
      const rig = buildStandInRig({ ...(TROOP_LOOKS[unit] ?? DEFAULT_TROOP_LOOK), height });
      const boxes = shadowBoxes(rig.geometry);
      const triangles = (boxes.getIndex()?.count ?? 0) / 3;
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThanOrEqual(rig.boneCount * 12);
      rig.geometry.computeBoundingBox();
      boxes.computeBoundingBox();
      const full = rig.geometry.boundingBox;
      const light = boxes.boundingBox;
      if (full === null || light === null) throw new Error('A shape has no size.');
      // A box turned to lie along a limb can poke a corner past the limb's
      // end, but never far.
      const tall = full.max.y - full.min.y;
      expect(light.min.y).toBeGreaterThan(full.min.y - tall * 0.1);
      expect(light.max.y).toBeLessThan(full.max.y + tall * 0.1);
      // And it still covers most of the troop's height, so the shadow is the right length.
      expect(light.max.y - light.min.y).toBeGreaterThan((full.max.y - full.min.y) * 0.75);
    }
  });
});
