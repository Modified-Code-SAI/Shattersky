import { AdditiveBlending, DoubleSide, type MeshBasicNodeMaterial } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { LAYER_FINE } from '../layers.ts';
import { Atmosphere } from './atmosphere.ts';
import { Sunbeams, buildSunbeamGeometry } from './sunbeams.ts';

describe('Sunbeams', () => {
  it('merges open-ended tapered sun-shaft cones into one valid BufferGeometry', () => {
    const geometry = buildSunbeamGeometry(5);
    const pos = geometry.getAttribute('position');
    const norm = geometry.getAttribute('normal');
    const uvAttr = geometry.getAttribute('uv');
    const phase = geometry.getAttribute('beamPhase');
    const index = geometry.getIndex();

    expect(pos.count).toBeGreaterThan(0);
    expect(norm.count).toBe(pos.count);
    expect(uvAttr.count).toBe(pos.count);
    expect(phase.count).toBe(pos.count);
    expect(index?.count ?? 0).toBeGreaterThan(0);
    for (const v of pos.array) {
      expect(Number.isFinite(v)).toBe(true);
    }
    geometry.dispose();
  });

  it('renders on LAYER_FINE without shadows and hides cleanly when disabled or sun is below horizon', () => {
    const atmosphere = new Atmosphere();
    atmosphere.sunDirection.value.set(0.45, 0.72, 0.52).normalize();
    const sunbeams = new Sunbeams(atmosphere);
    const material = sunbeams.mesh.material as MeshBasicNodeMaterial;

    expect(sunbeams.mesh.visible).toBe(false);
    expect(sunbeams.mesh.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(sunbeams.mesh.layers.isEnabled(0)).toBe(false);
    expect(sunbeams.mesh.castShadow).toBe(false);
    expect(sunbeams.mesh.receiveShadow).toBe(false);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.blending).toBe(AdditiveBlending);
    expect(material.side).toBe(DoubleSide);

    sunbeams.update(22, 22, 22, true);
    expect(sunbeams.mesh.visible).toBe(true);

    // Disabled (low quality / software WebGL).
    sunbeams.update(22, 22, 22, false);
    expect(sunbeams.mesh.visible).toBe(false);

    // Sun below horizon hides beams even when enabled.
    atmosphere.sunDirection.value.set(1, 0.01, 0).normalize();
    sunbeams.update(22, 22, 22, true);
    expect(sunbeams.mesh.visible).toBe(false);

    sunbeams.dispose();
  });

  it('guards against NaN/non-finite sunDirection and handles unnormalized vectors above horizon', () => {
    const atmosphere = new Atmosphere();
    const sunbeams = new Sunbeams(atmosphere);

    // Starts hidden until positioned by update().
    expect(sunbeams.mesh.visible).toBe(false);

    // Unnormalized small vector well above horizon should normalize and show cleanly.
    atmosphere.sunDirection.value.set(0.01, 0.01, 0);
    sunbeams.update(22, 22, 22, true);
    expect(sunbeams.mesh.visible).toBe(true);
    expect(Number.isFinite(sunbeams.mesh.quaternion.x)).toBe(true);
    expect(Number.isFinite(sunbeams.mesh.position.x)).toBe(true);

    // NaN / Infinity sunDirection hides mesh without poisoning transform.
    atmosphere.sunDirection.value.set(Number.NaN, 1, 0);
    sunbeams.update(22, 22, 22, true);
    expect(sunbeams.mesh.visible).toBe(false);

    atmosphere.sunDirection.value.set(0, Number.POSITIVE_INFINITY, 0);
    sunbeams.update(22, 22, 22, true);
    expect(sunbeams.mesh.visible).toBe(false);

    sunbeams.dispose();
  });

  it('builds striated cathedral beam material nodes and switches biomes cleanly', () => {
    const atmosphere = new Atmosphere();
    atmosphere.sunDirection.value.set(0.4, 0.72, 0.56).normalize();
    const sunbeams = new Sunbeams(atmosphere);
    const material = sunbeams.mesh.material as MeshBasicNodeMaterial;

    expect(material.colorNode).toBeTruthy();
    expect(material.opacityNode).toBeTruthy();

    for (const biome of ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'] as const) {
      sunbeams.setBiome(biome);
      sunbeams.update(22, 22, 22, true);
      expect(sunbeams.mesh.visible).toBe(true);
    }

    sunbeams.dispose();
  });
});
