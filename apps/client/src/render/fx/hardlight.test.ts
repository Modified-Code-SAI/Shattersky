import { describe, expect, it } from 'vitest';
import { HardlightWalls } from './hardlight.ts';

describe('walls of light', () => {
  it('stands one wall for each that is added in a frame, and none when none is', () => {
    const walls = new HardlightWalls();
    walls.begin(0);
    walls.add(10, 20, 2.5, 3.2, 0xffe3a6, 1, 1, 7);
    walls.add(4, 6, 2.5, 3.2, 0xffe3a6, 0.5, 0.2, 8);
    walls.end();
    expect(walls.mesh.count).toBe(2);
    expect(walls.mesh.visible).toBe(true);
    walls.begin(0.1);
    walls.end();
    expect(walls.mesh.count).toBe(0);
    expect(walls.mesh.visible).toBe(false);
    walls.dispose();
  });

  it('stands a wall round its spot, as wide as the zone and as tall as its look', () => {
    const walls = new HardlightWalls();
    walls.begin(0);
    walls.add(10, 20, 2.5, 3.2, 0xffe3a6, 1, 1, 7);
    walls.end();
    const at = walls.mesh.instanceMatrix.array;
    // Its scale on the diagonal, and its foot on the ground at the spot.
    expect([at[0], at[5], at[10]]).toEqual([2.5, expect.closeTo(3.2, 5), 2.5]);
    expect([at[12], at[13], at[14]]).toEqual([10, 0, 20]);
    walls.dispose();
  });

  it('leaves out a wall that has thinned away, and keeps its program ready when none stands', () => {
    const walls = new HardlightWalls();
    walls.begin(0);
    walls.add(10, 20, 2.5, 3.2, 0xffe3a6, 0, 1, 7);
    walls.end();
    expect(walls.mesh.count).toBe(0);
    walls.prime();
    expect(walls.mesh.count).toBe(1);
    expect(walls.mesh.visible).toBe(true);
    walls.dispose();
  });
});
