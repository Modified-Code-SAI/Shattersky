import { GAME_DATA, indexGameData } from '@shattersky/data';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  anchorTile,
  clampToIsland,
  clampToRing,
  distanceFromCentre,
  fixedReachOf,
  footprintCentre,
  footprintOf,
  fromVec2,
  frontOf,
  landingLine,
  reachOf,
  sameTile,
  shapeOf,
  structureAt,
  tileAt,
  tileLine,
  toVec2,
  zoneOf,
  type IslandShape,
} from './ground.ts';

const data = indexGameData(GAME_DATA);
const SHAPE: IslandShape = { centreX: 22, centreZ: 22, buildRadius: 17, rimRadius: 22 };

function need<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing from the game data.');
  return value;
}

describe('spots and tiles', () => {
  it('reads an island in ordinary numbers', () => {
    const island = need(createSim(createDemoSetup(1)).world.islands[1]);
    expect(shapeOf(island)).toEqual(SHAPE);
  });

  it('goes to the simulation’s numbers and back', () => {
    const point = { x: 12.25, z: 30.5 };
    expect(fromVec2(toVec2(point))).toEqual(point);
  });

  it('finds the tile under a spot', () => {
    expect(tileAt({ x: 3.9, z: 7.01 })).toEqual({ tx: 3, ty: 7 });
    expect(sameTile({ tx: 3, ty: 7 }, { tx: 3, ty: 7 })).toBe(true);
    expect(sameTile({ tx: 3, ty: 7 }, { tx: 4, ty: 7 })).toBe(false);
  });

  it('names the zone a spot lies in', () => {
    expect(zoneOf(SHAPE, { x: 22, z: 22 })).toBe('build');
    expect(zoneOf(SHAPE, { x: 22, z: 41 })).toBe('ring');
    expect(zoneOf(SHAPE, { x: 22, z: 50 })).toBe('off');
  });
});

describe('footprints', () => {
  const hall = need(data.structure('warHall'));
  const turret = need(data.structure('boltTurret'));

  it('holds an odd-sized building by its middle tile', () => {
    expect(hall.footprint).toEqual({ w: 3, h: 3 });
    expect(anchorTile(hall, 0, { x: 10.5, z: 10.5 })).toEqual({ tx: 9, ty: 9 });
    expect(anchorTile(hall, 0, { x: 10.9, z: 10.1 })).toEqual({ tx: 9, ty: 9 });
  });

  it('holds an even-sized building by its middle crossing', () => {
    expect(turret.footprint).toEqual({ w: 2, h: 2 });
    expect(anchorTile(turret, 0, { x: 10, z: 10 })).toEqual({ tx: 9, ty: 9 });
    expect(anchorTile(turret, 0, { x: 10.6, z: 10.6 })).toEqual({ tx: 10, ty: 10 });
  });

  it('turns a footprint a quarter when it faces sideways', () => {
    const long = { ...hall, footprint: { w: 4, h: 2 } };
    expect(footprintOf(long, 0)).toEqual({ w: 4, h: 2 });
    expect(footprintOf(long, 1)).toEqual({ w: 2, h: 4 });
    expect(footprintOf(long, 2)).toEqual({ w: 4, h: 2 });
    expect(footprintOf(long, 3)).toEqual({ w: 2, h: 4 });
  });

  it('finds the middle of a footprint', () => {
    expect(footprintCentre({ tx: 9, ty: 9 }, { w: 3, h: 3 })).toEqual({ x: 10.5, z: 10.5 });
  });

  it('finds the middle of the side a structure faces, as the simulation does', () => {
    // Facing 0 looks along x, and each step is a quarter turn towards z.
    expect(frontOf(hall, { tx: 9, ty: 9 }, 0)).toEqual({ x: 12, z: 10.5 });
    expect(frontOf(hall, { tx: 9, ty: 9 }, 1)).toEqual({ x: 10.5, z: 12 });
    expect(frontOf(hall, { tx: 9, ty: 9 }, 2)).toEqual({ x: 9, z: 10.5 });
    expect(frontOf(hall, { tx: 9, ty: 9 }, 3)).toEqual({ x: 10.5, z: 9 });
    // A long piece turned sideways has its front on its long footprint's end.
    const long = { ...hall, footprint: { w: 4, h: 2 } };
    expect(frontOf(long, { tx: 9, ty: 9 }, 1)).toEqual({ x: 10, z: 13 });
  });

  it('knows the ground a weapon that never turns can reach', () => {
    const horn = need(data.structure('galeHorn'));
    // Two tiles a side, from (9, 9). The wind starts at its middle, and its
    // range of 5 tiles is counted from the side it faces: 6 from the middle.
    const reach = { x: 10, z: 10, length: 6, width: 4 };
    expect(fixedReachOf(horn, { tx: 9, ty: 9 }, 0)).toEqual(reach);
    // Turning a square piece moves nothing but the way the wedge goes.
    expect(fixedReachOf(horn, { tx: 9, ty: 9 }, 3)).toEqual(reach);
    // On a long piece the range is counted from the end it faces.
    const long = { ...horn, footprint: { w: 4, h: 2 } };
    expect(fixedReachOf(long, { tx: 9, ty: 9 }, 0)).toMatchObject({ x: 11, z: 10, length: 7 });
    expect(fixedReachOf(long, { tx: 9, ty: 9 }, 1)).toMatchObject({ x: 10, z: 11, length: 7 });
    // A weapon that turns to its target has no such ground, and nor has a hall.
    expect(fixedReachOf(turret, { tx: 9, ty: 9 }, 0)).toBeNull();
    expect(fixedReachOf(need(data.structure('shardScatterer')), { tx: 9, ty: 9 }, 0)).toBeNull();
    expect(fixedReachOf(hall, { tx: 9, ty: 9 }, 0)).toBeNull();
  });

  it('knows how far around itself a weapon that turns can reach', () => {
    const turret = need(data.structure('boltTurret'));
    const weapon = need(turret.weapon);
    // The numbers are the test's own, so a change to the game's balance leaves it be.
    const armed = { ...turret, weapon: { ...weapon, rangeMilli: 6000 } };
    // Two tiles a side, from (9, 9): its range is counted from its edge, all round.
    expect(reachOf(armed, { tx: 9, ty: 9 }, 0)).toEqual({
      x: 10,
      z: 10,
      w: 2,
      h: 2,
      range: 6,
      blind: 0,
    });
    // A blind spot is counted from its edge as well.
    const blind = { ...armed, weapon: { ...weapon, rangeMilli: 8000, minRangeMilli: 3000 } };
    expect(reachOf(blind, { tx: 9, ty: 9 }, 0)).toMatchObject({ range: 8, blind: 3 });
    // A long piece turned a quarter stands the other way, and its reach with it.
    const long = { ...armed, footprint: { w: 4, h: 2 } };
    expect(reachOf(long, { tx: 9, ty: 9 }, 0)).toMatchObject({ x: 11, z: 10, w: 4, h: 2 });
    expect(reachOf(long, { tx: 9, ty: 9 }, 1)).toMatchObject({ x: 10, z: 11, w: 2, h: 4 });
    // A weapon that never turns has its wedge, and a hall has no weapon.
    expect(reachOf(need(data.structure('galeHorn')), { tx: 9, ty: 9 }, 0)).toBeNull();
    // The whole island is the Star Orrery's reach: no line is drawn for it.
    expect(reachOf({ ...armed, massWatch: { wakeCapacity: 40 } }, { tx: 9, ty: 9 }, 0)).toBeNull();
    expect(reachOf(hall, { tx: 9, ty: 9 }, 0)).toBeNull();
  });
});

describe('tileLine', () => {
  it('is one tile for a press that never moves', () => {
    expect(tileLine({ tx: 4, ty: 4 }, { tx: 4, ty: 4 })).toEqual([{ tx: 4, ty: 4 }]);
  });

  it('runs straight along a row or a column', () => {
    expect(tileLine({ tx: 2, ty: 5 }, { tx: 5, ty: 5 })).toEqual([
      { tx: 2, ty: 5 },
      { tx: 3, ty: 5 },
      { tx: 4, ty: 5 },
      { tx: 5, ty: 5 },
    ]);
    expect(tileLine({ tx: 2, ty: 5 }, { tx: 2, ty: 3 })).toHaveLength(3);
  });

  it('never steps corner to corner, so a painted wall has no gaps', () => {
    for (const to of [
      { tx: 9, ty: 6 },
      { tx: -3, ty: 7 },
      { tx: 4, ty: -8 },
      { tx: -5, ty: -5 },
      { tx: 12, ty: 1 },
    ]) {
      const line = tileLine({ tx: 0, ty: 0 }, to);
      expect(line[0]).toEqual({ tx: 0, ty: 0 });
      expect(line[line.length - 1]).toEqual(to);
      expect(line).toHaveLength(Math.abs(to.tx) + Math.abs(to.ty) + 1);
      for (let i = 1; i < line.length; i++) {
        const a = need(line[i - 1]);
        const b = need(line[i]);
        expect(Math.abs(a.tx - b.tx) + Math.abs(a.ty - b.ty)).toBe(1);
      }
    }
  });
});

describe('picking a structure', () => {
  const world = createSim(createDemoSetup(1)).world;
  const starheart = need(
    world.structures.find((entry) => entry.type === 'starheart' && entry.island === 1),
  );
  const inside = { x: starheart.tile.tx + 1.5, z: starheart.tile.ty + 1.5 };
  const pick = { viewer: 0, standingOnly: true, reach: 0 };

  it('finds the structure whose footprint is under the spot', () => {
    expect(structureAt(world, data, 1, inside, pick)?.id).toBe(starheart.id);
  });

  it('looks only at the island asked for', () => {
    const other = structureAt(world, data, 0, inside, pick);
    expect(other?.id).not.toBe(starheart.id);
  });

  it('finds nothing on open ground', () => {
    expect(structureAt(world, data, 1, { x: 22, z: 40 }, pick)).toBeNull();
  });

  it('reaches a little way past the edge when asked to', () => {
    const justOutside = { x: starheart.tile.tx - 0.3, z: starheart.tile.ty + 1 };
    expect(structureAt(world, data, 1, justOutside, pick)).toBeNull();
    expect(structureAt(world, data, 1, justOutside, { ...pick, reach: 0.5 })?.id).toBe(
      starheart.id,
    );
  });
});

describe('landing spots', () => {
  it('leaves a spot on the ring where it is', () => {
    const spot = { x: 22, z: 41 };
    expect(clampToRing(SHAPE, spot)).toBe(spot);
  });

  it('pushes a spot in the build area out to the ring', () => {
    const moved = clampToRing(SHAPE, { x: 22, z: 30 });
    expect(moved.x).toBeCloseTo(22);
    expect(distanceFromCentre(SHAPE, moved)).toBeCloseTo(17.4);
  });

  it('pulls a spot off the island back onto the ring', () => {
    const moved = clampToRing(SHAPE, { x: 60, z: 22 });
    expect(distanceFromCentre(SHAPE, moved)).toBeCloseTo(21.6);
    expect(moved.z).toBeCloseTo(22);
  });

  it('gives the very middle somewhere to go', () => {
    expect(distanceFromCentre(SHAPE, clampToRing(SHAPE, { x: 22, z: 22 }))).toBeCloseTo(17.4);
  });

  it('keeps a spot on the island without pushing it to the ring', () => {
    const spot = { x: 25, z: 25 };
    expect(clampToIsland(SHAPE, spot)).toBe(spot);
    expect(distanceFromCentre(SHAPE, clampToIsland(SHAPE, { x: 80, z: 22 }))).toBeCloseTo(21.6);
  });
});

describe('landingLine', () => {
  const from = { x: 14, z: 40 };

  it('is one spot for a short drag', () => {
    expect(landingLine(SHAPE, from, { x: 15, z: 40 }, 3)).toHaveLength(1);
  });

  it('lands no more squads than there are', () => {
    expect(landingLine(SHAPE, from, { x: 30, z: 40 }, 3)).toHaveLength(3);
    expect(landingLine(SHAPE, from, { x: 30, z: 40 }, 0)).toHaveLength(0);
  });

  it('lands as many as fit, two and a half tiles apart', () => {
    expect(landingLine(SHAPE, from, { x: 19.5, z: 40 }, 6)).toHaveLength(3);
  });

  it('starts where the drag began, ends where it is, and stays on the ring', () => {
    const to = { x: 30, z: 40 };
    const spots = landingLine(SHAPE, from, to, 4);
    expect(spots[0]).toEqual(from);
    expect(spots[3]).toEqual(to);
    for (const spot of spots) expect(zoneOf(SHAPE, spot)).toBe('ring');
  });

  it('bends a line across the island around the ring', () => {
    const spots = landingLine(SHAPE, { x: 3, z: 22 }, { x: 41, z: 22 }, 5);
    for (const spot of spots) expect(zoneOf(SHAPE, spot)).toBe('ring');
  });
});
