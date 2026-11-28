import { describe, expect, it } from 'vitest';
import { seededRandom } from '../noise.ts';
import { FALL_SECONDS, piecesFor, planFall, type Fall } from './debris-plan.ts';

const HOUSE: Fall = { x: 20, z: 30, width: 3, depth: 3, height: 3, topple: null, wall: false };
const TOWER: Fall = { x: 20, z: 30, width: 2, depth: 2, height: 6, topple: 0, wall: false };
const WALL: Fall = { x: 20.5, z: 30.5, width: 1, depth: 1, height: 1, topple: null, wall: true };

describe('how much rubble a building throws', () => {
  it('throws more from a larger building, within limits', () => {
    const hut = piecesFor({ ...HOUSE, width: 1, depth: 1, height: 1 });
    const hall = piecesFor({ ...HOUSE, width: 4, depth: 4, height: 5 });
    expect(hut).toBeGreaterThanOrEqual(8);
    expect(piecesFor(HOUSE)).toBeGreaterThan(hut);
    expect(hall).toBeGreaterThanOrEqual(piecesFor(HOUSE));
    expect(hall).toBeLessThanOrEqual(30);
  });

  it('throws only a few stones from a piece of wall', () => {
    const pieces = planFall(WALL, seededRandom(4), 100);
    expect(pieces).toHaveLength(3);
    for (const piece of pieces) expect(['stone', 'block']).toContain(piece.kind);
  });

  it('keeps to the room the budget has left', () => {
    expect(planFall(HOUSE, seededRandom(4), 5)).toHaveLength(5);
    expect(planFall(HOUSE, seededRandom(4), 0)).toHaveLength(0);
    expect(planFall(HOUSE, seededRandom(4), -3)).toHaveLength(0);
  });

  it('is the same every time for the same building and the same dice', () => {
    expect(planFall(HOUSE, seededRandom(9), 100)).toEqual(planFall(HOUSE, seededRandom(9), 100));
  });
});

describe('where the rubble of a crumpling building breaks loose', () => {
  const pieces = planFall(HOUSE, seededRandom(11), 100);

  it('starts inside the building, above the ground', () => {
    for (const piece of pieces) {
      expect(Math.abs(piece.x - HOUSE.x)).toBeLessThan(HOUSE.width / 2);
      expect(Math.abs(piece.z - HOUSE.z)).toBeLessThan(HOUSE.depth / 2);
      expect(piece.y).toBeGreaterThan(0.2);
      expect(piece.y).toBeLessThan(HOUSE.height);
    }
  });

  it('flies up and outward, while the building is still coming down', () => {
    for (const piece of pieces) {
      expect(piece.vy).toBeGreaterThan(1);
      expect(piece.after).toBeGreaterThanOrEqual(0);
      expect(piece.after).toBeLessThan(FALL_SECONDS);
      // Outward: away from the middle of the building, or from the middle itself.
      const outward = (piece.x - HOUSE.x) * piece.vx + (piece.z - HOUSE.z) * piece.vz;
      expect(outward).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('is made of sensible pieces: none huge, none paper thin', () => {
    for (const piece of pieces) {
      for (const side of [piece.sx, piece.sy, piece.sz]) {
        expect(side).toBeGreaterThan(0.03);
        expect(side).toBeLessThan(1.3);
      }
    }
  });
});

describe('where the rubble of a toppling building breaks loose', () => {
  const pieces = planFall(TOWER, seededRandom(21), 100);
  const lying = pieces.filter((piece) => piece.after > FALL_SECONDS * 0.7);

  it('mostly lies along the way the building fell, and breaks loose as it lands', () => {
    expect(lying.length).toBeGreaterThan(pieces.length / 2);
    for (const piece of lying) {
      // The tower fell east: its rubble is east of its base, no further than it was tall.
      expect(piece.x - TOWER.x).toBeGreaterThan(0);
      expect(piece.x - TOWER.x).toBeLessThanOrEqual(TOWER.height);
      expect(Math.abs(piece.z - TOWER.z)).toBeLessThan(TOWER.width / 2);
      expect(piece.y).toBeLessThan(1);
      // It is thrown on the way the building was falling.
      expect(piece.vx).toBeGreaterThan(0);
    }
  });

  it('leaves the rest at the stump', () => {
    const stump = pieces.filter((piece) => piece.after <= FALL_SECONDS * 0.7);
    expect(stump.length).toBeGreaterThan(0);
    for (const piece of stump) expect(Math.abs(piece.x - TOWER.x)).toBeLessThan(TOWER.width / 2);
  });
});
