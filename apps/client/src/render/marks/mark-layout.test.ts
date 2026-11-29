import { Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  dashesAround,
  facingStep,
  facingTurn,
  ghostPlace,
  ringLine,
  turnToward,
} from './mark-layout.ts';

/** Where a mark's own +x points once it is turned about the vertical. */
function pointing(turn: number): Vector3 {
  const object = new Object3D();
  object.rotation.set(0, turn, 0);
  object.updateMatrixWorld();
  return new Vector3(1, 0, 0).transformDirection(object.matrixWorld);
}

describe('placing the marks', () => {
  it('points a mark from one spot toward another', () => {
    for (const [x, z] of [
      [3, 0],
      [0, 4],
      [-2, -2],
      [1, -5],
    ] as const) {
      const way = pointing(turnToward(10, 10, 10 + x, 10 + z));
      const length = Math.hypot(x, z);
      expect(way.x).toBeCloseTo(x / length, 6);
      expect(way.z).toBeCloseTo(z / length, 6);
    }
  });

  it('points a mark the way a facing does: east, then a quarter turn at a time toward north', () => {
    for (const facing of [0, 1, 2, 3]) {
      const way = pointing(facingTurn(facing));
      const step = facingStep(facing);
      expect(way.x).toBeCloseTo(step.x, 6);
      expect(way.z).toBeCloseTo(step.z, 6);
    }
    expect(facingStep(0)).toEqual({ x: 1, z: 0 });
    expect(facingStep(1)).toEqual({ x: 0, z: 1 });
  });

  it('stands a building in hand over the middle of its plot, turned as a built one is', () => {
    const place = ghostPlace({ tx: 10, ty: 4 }, { w: 3, h: 2 }, 1, false);
    expect(place.x).toBe(11.5);
    expect(place.z).toBe(5);
    // A model faces +z. Turned for facing 1 (north), it still faces north.
    const object = new Object3D();
    object.rotation.set(0, place.turn, 0);
    object.updateMatrixWorld();
    const front = new Vector3(0, 0, 1).transformDirection(object.matrixWorld);
    expect(front.x).toBeCloseTo(0, 6);
    expect(front.z).toBeCloseTo(1, 6);
    // Facing 0 is east.
    const east = ghostPlace({ tx: 0, ty: 0 }, { w: 1, h: 1 }, 0, false).turn;
    object.rotation.set(0, east, 0);
    object.updateMatrixWorld();
    expect(new Vector3(0, 0, 1).transformDirection(object.matrixWorld).x).toBeCloseTo(1, 6);
    // A piece of wall is never turned.
    expect(ghostPlace({ tx: 0, ty: 0 }, { w: 1, h: 1 }, 3, true).turn).toBe(0);
  });

  it('keeps a power ring wide enough to see, and not too heavy', () => {
    expect(ringLine(1)).toBe(0.1);
    expect(ringLine(7)).toBeCloseTo(0.14, 6);
    expect(ringLine(40)).toBe(0.2);
  });

  it('breaks the line of a blind spot into dashes about 0.7 tiles apart', () => {
    expect(dashesAround(2, 2, 1.2)).toBe(Math.round((8 + 2 * Math.PI * 1.2) / 0.7));
    expect(dashesAround(1, 1, 0)).toBe(6);
  });
});
