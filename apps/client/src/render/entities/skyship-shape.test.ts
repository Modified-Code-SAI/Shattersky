import { describe, expect, it } from 'vitest';
import {
  HOVER_HEIGHT,
  SHIP_LENGTH,
  buildSkyship,
  cometFrom,
  neighbourOf,
  paintCloth,
  skyshipPose,
  stationFor,
  stepAway,
  type ShipPose,
} from './skyship-shape.ts';

const pose = (): ShipPose => ({ x: 0, y: 0, z: 0, yaw: 0, roll: 0 });

describe("the skyship's shape", () => {
  const shape = buildSkyship();
  const points = shape.positions.length / 3;

  it('is made of whole triangles, with every list as long as the others', () => {
    expect(points % 3).toBe(0);
    expect(points).toBeGreaterThan(1500);
    expect(shape.normals.length).toBe(points * 3);
    expect(shape.colours.length).toBe(points * 3);
    expect(shape.paints.length).toBe(points * 3);
    expect(shape.surfaces.length).toBe(points);
    expect(shape.cloth.length).toBe(points);
  });

  it('has no number that is not a number, and every point faces somewhere', () => {
    for (const list of [shape.positions, shape.normals, shape.colours, shape.paints]) {
      expect(list.every((value) => Number.isFinite(value))).toBe(true);
    }
    for (let i = 0; i < points; i++) {
      const length = Math.hypot(
        shape.normals[i * 3] ?? 0,
        shape.normals[i * 3 + 1] ?? 0,
        shape.normals[i * 3 + 2] ?? 0,
      );
      expect(length).toBeCloseTo(1, 4);
    }
  });

  it('turns every triangle the way its points say they face, so none is drawn inside out', () => {
    const at = (i: number): [number, number, number] => [
      shape.positions[i * 3] ?? 0,
      shape.positions[i * 3 + 1] ?? 0,
      shape.positions[i * 3 + 2] ?? 0,
    ];
    let checked = 0;
    for (let t = 0; t < points; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      // A sliver where a skin closes to a point has no face to speak of.
      if (Math.hypot(n[0] ?? 0, n[1] ?? 0, n[2] ?? 0) < 1e-6) continue;
      let agree = 0;
      for (let k = 0; k < 3; k++) {
        agree +=
          (n[0] ?? 0) * (shape.normals[(t + k) * 3] ?? 0) +
          (n[1] ?? 0) * (shape.normals[(t + k) * 3 + 1] ?? 0) +
          (n[2] ?? 0) * (shape.normals[(t + k) * 3 + 2] ?? 0);
      }
      expect(agree).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('is about as long as it says, with its gas bag above its hull', () => {
    let low = Infinity;
    let high = -Infinity;
    let back = Infinity;
    let front = -Infinity;
    for (let i = 0; i < points; i++) {
      low = Math.min(low, shape.positions[i * 3 + 1] ?? 0);
      high = Math.max(high, shape.positions[i * 3 + 1] ?? 0);
      back = Math.min(back, shape.positions[i * 3 + 2] ?? 0);
      front = Math.max(front, shape.positions[i * 3 + 2] ?? 0);
    }
    expect(front - back).toBeGreaterThan(SHIP_LENGTH);
    expect(front - back).toBeLessThan(SHIP_LENGTH + 4);
    expect(low).toBeLessThan(-1);
    expect(high).toBeGreaterThan(6);
  });

  it("paints its cloth in the raider's colour and leaves the timber alone", () => {
    const painted = buildSkyship();
    const before = Float32Array.from(painted.colours);
    paintCloth(painted, { r: 0.2, g: 0.4, b: 0.8 });
    let cloth = 0;
    for (let i = 0; i < painted.cloth.length; i++) {
      const shade = painted.cloth[i] ?? 0;
      if (shade > 0) {
        cloth++;
        expect(painted.colours[i * 3 + 2]).toBeCloseTo(0.8 * shade, 5);
      } else {
        expect(painted.colours[i * 3]).toBe(before[i * 3]);
      }
    }
    expect(cloth).toBeGreaterThan(100);
    expect(cloth).toBeLessThan(painted.cloth.length / 2);
  });
});

describe('where the skyship waits', () => {
  it('stands off the side of the island that faces home', () => {
    const station = stationFor(22, 22, 30, 22, 172);
    expect(station.x).toBeCloseTo(22, 6);
    expect(station.z).toBeCloseTo(52, 6);
    expect(station.outX).toBeCloseTo(0, 6);
    expect(station.outZ).toBeCloseTo(1, 6);
  });

  it('still has a side to stand off when home is the same place', () => {
    const station = stationFor(22, 22, 30, 22, 22);
    expect(Math.hypot(station.outX, station.outZ)).toBeCloseTo(1, 6);
    expect(Math.hypot(station.x - 22, station.z - 22)).toBeCloseTo(30, 6);
  });

  it('gives each other seat a neighbour of its own', () => {
    for (let owner = 0; owner < 4; owner++) {
      const taken = [0, 1, 2, 3].filter((seat) => seat !== owner).map((s) => neighbourOf(s, owner));
      expect(taken).toEqual([0, 1, 2]);
    }
  });
});

describe('how the skyship flies', () => {
  const station = stationFor(0, 0, 30, 100, 0);

  it('waits side on to the island, at its hovering height', () => {
    const at = skyshipPose(station, 0, false, 0, pose());
    expect(at.x).toBeCloseTo(30, 6);
    expect(at.z).toBeCloseTo(0, 6);
    expect(Math.abs(at.y - HOVER_HEIGHT)).toBeLessThan(0.3);
    // The bow points along the rim: neither toward the island nor away from it.
    expect(Math.sin(at.yaw)).toBeCloseTo(0, 6);
  });

  it('comes in bow first from the side of home, high and far off', () => {
    const at = skyshipPose(station, 1, false, 0, pose());
    expect(at.x).toBeGreaterThan(150);
    expect(at.y).toBeGreaterThan(HOVER_HEIGHT + 10);
    // Home lies along +X, so a ship arriving flies along -X.
    expect(Math.sin(at.yaw)).toBeCloseTo(-1, 6);
  });

  it('goes home bow first', () => {
    const at = skyshipPose(station, 1, true, 0, pose());
    expect(Math.sin(at.yaw)).toBeCloseTo(1, 6);
  });

  it('draws nearer all the way in', () => {
    let last = Infinity;
    for (let away = 1; away >= 0; away -= 0.05) {
      const at = skyshipPose(station, away, false, 0, pose());
      expect(at.x).toBeLessThanOrEqual(last);
      last = at.x;
    }
  });

  it('arrives while a raid is on and leaves when it is over, and stops at both ends', () => {
    expect(stepAway(1, 1, true)).toBeLessThan(1);
    expect(stepAway(0.01, 60, true)).toBe(0);
    expect(stepAway(0, 1, false)).toBeGreaterThan(0);
    expect(stepAway(0.99, 60, false)).toBe(1);
  });
});

describe("a comet's way down from the skyship", () => {
  const hatch = { x: 40, y: 14, z: 5 };
  const at = { x: 0, y: 0, z: 0 };

  it('leaves from the hatch and lands on its mark', () => {
    cometFrom(hatch, 10, -6, 0, at);
    expect(at).toEqual({ x: 40, y: 14, z: 5 });
    cometFrom(hatch, 10, -6, 1, at);
    expect(at.x).toBeCloseTo(10, 6);
    expect(at.z).toBeCloseTo(-6, 6);
    expect(at.y).toBeCloseTo(0.5, 6);
  });

  it('never climbs, and falls faster as it goes', () => {
    let last = hatch.y;
    let lastDrop = 0;
    for (let p = 0.1; p <= 1.0001; p += 0.1) {
      cometFrom(hatch, 10, -6, p, at);
      const drop = last - at.y;
      expect(drop).toBeGreaterThan(lastDrop);
      lastDrop = drop;
      last = at.y;
    }
  });
});
