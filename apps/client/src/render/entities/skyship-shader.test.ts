import { uniform } from 'three/tsl';
import { Color } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createHeroSkyshipMaterial } from './skyship.ts';

describe('createHeroSkyshipMaterial TSL shader', () => {
  it('constructs a valid MeshStandardNodeMaterial with gilded Fresnel rim and stern Aether emissive nodes', () => {
    const teamColor = uniform(new Color(0x52a8ff));
    const pulse = uniform(0.85);
    const material = createHeroSkyshipMaterial(undefined, teamColor, pulse);
    expect(material.colorNode).toBeDefined();
    expect(material.emissiveNode).toBeDefined();
    expect(material.roughness).toBeCloseTo(0.62, 4);
    expect(material.metalness).toBeCloseTo(0.28, 4);
    material.dispose();
  });
});
