import { Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { toppleAxis } from './topple.ts';

/** Where the top of a building ends up, on the ground, once it has fallen flat. */
function fallen(toward: number, facing: number): Vector3 {
  // The structure layer stands a building at this turn for each way it can face.
  const root = new Object3D();
  root.rotation.y = Math.PI / 2 - (facing * Math.PI) / 2;
  const body = new Object3D();
  root.add(body);
  body.rotateOnAxis(toppleAxis(toward, root.rotation.y, new Vector3()), Math.PI / 2);
  root.updateMatrixWorld(true);
  return new Vector3(0, 1, 0).applyMatrix4(body.matrixWorld);
}

describe('the way a toppling building is drawn falling', () => {
  it('is the way the simulation says, whichever way the building faces', () => {
    for (let step = 0; step < 16; step++) {
      const toward = (step / 16) * Math.PI * 2;
      for (const facing of [0, 1, 2, 3]) {
        const top = fallen(toward, facing);
        // East is +x and north is +z. Fallen flat, the top lies on the ground.
        expect(top.x).toBeCloseTo(Math.cos(toward), 6);
        expect(top.z).toBeCloseTo(Math.sin(toward), 6);
        expect(top.y).toBeCloseTo(0, 6);
      }
    }
  });

  it('falls east when told east, not west', () => {
    expect(fallen(0, 0).x).toBeCloseTo(1, 6);
    expect(fallen(Math.PI, 0).x).toBeCloseTo(-1, 6);
  });
});
