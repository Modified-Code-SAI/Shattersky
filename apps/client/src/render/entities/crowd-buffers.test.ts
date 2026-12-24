import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  BufferAttribute,
  InterleavedBufferAttribute,
  Mesh,
  Texture,
  type BufferGeometry,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { ModelLibrary } from '../assets/models.ts';
import { Atmosphere } from '../sky/atmosphere.ts';
import { Crowd } from './crowd.ts';
import { DEFAULT_TROOP_LOOK, buildStandInRig, type Rig } from './rig.ts';

function countUniqueVertexBuffers(geometry: BufferGeometry): number {
  const seen = new Set<unknown>();
  for (const attr of Object.values(geometry.attributes)) {
    if (attr instanceof InterleavedBufferAttribute) {
      seen.add(attr.data);
    } else {
      seen.add(attr);
    }
  }
  return seen.size;
}

describe('Crowd WebGPU vertex buffer budget', () => {
  it('packs all per-instance troop attributes into one interleaved buffer within the 8-buffer limit', () => {
    const data = indexGameData(GAME_DATA);
    const atmosphere = new Atmosphere();
    const baseRig = buildStandInRig({ ...DEFAULT_TROOP_LOOK, height: 1.1 });
    const count = baseRig.geometry.getAttribute('position').count;
    // Simulate a textured GLB rig with position, normal, color, paint, uv, and skin.
    const texturedGeo = baseRig.geometry.clone();
    texturedGeo.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
    const texturedRig: Rig = { ...baseRig, geometry: texturedGeo, map: new Texture() };

    const models: ModelLibrary = {
      structure: () => null,
      wall: null,
      rig: (id) => (id === 'kindling' ? texturedRig : null),
      terrain: () => null,
      terrainNames: () => [],
      summary: () => ({ structures: [], wall: false, troops: ['kindling'], scenery: [] }),
      dispose: () => undefined,
    };

    const crowd = new Crowd(data, atmosphere, models, 0, false);
    crowd.prime();

    const troopMeshes = crowd.group.children.filter(
      (child): child is Mesh => child instanceof Mesh && child.name.startsWith('troops:'),
    );
    expect(troopMeshes.length).toBeGreaterThan(0);

    for (const mesh of troopMeshes) {
      const geo = mesh.geometry;
      const place = geo.getAttribute('troopPlace');
      const anim = geo.getAttribute('troopAnim');
      const look = geo.getAttribute('troopLook');
      const tilt = geo.getAttribute('troopTilt');

      expect(place).toBeInstanceOf(InterleavedBufferAttribute);
      expect(anim).toBeInstanceOf(InterleavedBufferAttribute);
      expect(look).toBeInstanceOf(InterleavedBufferAttribute);
      expect(tilt).toBeInstanceOf(InterleavedBufferAttribute);

      const shared = (place as InterleavedBufferAttribute).data;
      expect((anim as InterleavedBufferAttribute).data).toBe(shared);
      expect((look as InterleavedBufferAttribute).data).toBe(shared);
      expect((tilt as InterleavedBufferAttribute).data).toBe(shared);

      // Even counting both unused and bound attributes on textured rigs, total
      // distinct vertex buffers must stay <= 8 (WebGPU guaranteed maxVertexBuffers).
      expect(countUniqueVertexBuffers(geo), mesh.name).toBeLessThanOrEqual(8);
    }

    crowd.dispose();
    texturedGeo.dispose();
    texturedRig.map?.dispose();
    baseRig.geometry.dispose();
    baseRig.poses.dispose();
  });
});
