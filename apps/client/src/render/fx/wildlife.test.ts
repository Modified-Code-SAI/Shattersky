import { context } from 'three/tsl';
import {
  GLSLNodeBuilder,
  NoToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  WGSLNodeBuilder,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
  type InstancedMesh,
  type NodeBuilder,
  type Object3D,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BIOME_IDS } from '../biomes.ts';
import { LAYER_FINE } from '../layers.ts';
import { Atmosphere } from '../sky/atmosphere.ts';
import { MAX_BIRDS, SkyWildlife, buildBirdGeometry, planBirdOrbits } from './wildlife.ts';

interface CompiledShaders {
  readonly vertexShader: string;
  readonly fragmentShader: string;
}

function compileMeshShaders(object: Object3D, backend: 'glsl' | 'wgsl'): CompiledShaders {
  const isWebGpu = backend === 'wgsl';
  const coordinateSystem = isWebGpu ? WebGPUCoordinateSystem : WebGLCoordinateSystem;
  const library = {
    fromMaterial: (material: unknown) => material,
    getOutputToneMappingNode: () => null,
    getFogNode: () => null,
    getEnvironmentNode: () => null,
    getLightsNode: () => null,
  };
  const mockRenderer = {
    contextNode: context({}),
    lighting: { enabled: false },
    debug: { diagnostics: { keywords: false }, checkShaderErrors: false },
    getMRT: () => null,
    getSamples: () => 0,
    isOpaque: true,
    nodes: { library },
    library,
    backend: {
      isWebGPUBackend: isWebGpu,
      coordinateSystem,
      hasFeature: () => false,
      getMaxAnisotropy: () => 1,
      parameters: {},
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 1 },
      utils: {
        getCurrentEncoding: () => SRGBColorSpace,
        getTextureSampleData: () => ({ primarySamples: 1, sampleType: 'float' }),
      },
      getCurrentColorSpace: () => SRGBColorSpace,
    },
    coordinateSystem,
    outputColorSpace: SRGBColorSpace,
    toneMapping: NoToneMapping,
    shadowMap: { enabled: false, type: PCFSoftShadowMap },
    hasFeature: () => false,
    getOutputRenderTarget: () => null,
    getRenderTarget: () => null,
    getCurrentColorSpace: () => SRGBColorSpace,
  } as unknown as ConstructorParameters<typeof GLSLNodeBuilder>[1];

  const builder: NodeBuilder = isWebGpu
    ? new WGSLNodeBuilder(object, mockRenderer)
    : new GLSLNodeBuilder(object, mockRenderer);
  builder.camera = new PerspectiveCamera();
  const executable = builder as NodeBuilder & {
    build(): void;
    vertexShader: string;
    fragmentShader: string;
  };
  executable.build();
  return {
    vertexShader: executable.vertexShader,
    fragmentShader: executable.fragmentShader,
  };
}

describe('SkyWildlife', () => {
  it('builds a valid low-poly V-wing bird geometry with flap weights', () => {
    const geometry = buildBirdGeometry();
    const pos = geometry.getAttribute('position');
    const flap = geometry.getAttribute('flap');
    expect(pos.count).toBe(24);
    expect(flap.count).toBe(24);
    for (const v of pos.array) {
      expect(Number.isFinite(v)).toBe(true);
    }
    geometry.dispose();
  });

  it('plans deterministic outer-rim bird orbits strictly clear of playable ground', () => {
    expect(MAX_BIRDS).toBeLessThanOrEqual(24);
    for (const rimRadius of [16, 22, 28]) {
      const orbits = planBirdOrbits(rimRadius, 1009, MAX_BIRDS);
      expect(orbits.length).toBe(MAX_BIRDS);
      expect(planBirdOrbits(rimRadius, 1009, MAX_BIRDS)).toEqual(orbits);

      for (const orbit of orbits) {
        expect(orbit.radiusA).toBeGreaterThanOrEqual(rimRadius + 4);
        expect(orbit.radiusA).toBeLessThanOrEqual(rimRadius + 14);
        expect(orbit.radiusB).toBeGreaterThanOrEqual(rimRadius + 4);
        expect(orbit.radiusB).toBeLessThanOrEqual(rimRadius + 14);
        expect(orbit.altitude).toBeGreaterThanOrEqual(6);
        expect(orbit.altitude).toBeLessThanOrEqual(18);
      }
    }
  });

  it('renders in 1 InstancedMesh on LAYER_FINE and pauses cleanly when disabled', () => {
    const atmosphere = new Atmosphere();
    const wildlife = new SkyWildlife(atmosphere);

    const mesh = wildlife.group.children[0] as InstancedMesh | undefined;
    expect(mesh).toBeDefined();
    expect(mesh?.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(mesh?.layers.isEnabled(0)).toBe(false);
    expect(mesh?.castShadow).toBe(false);
    expect(mesh?.receiveShadow).toBe(false);

    for (const biome of BIOME_IDS) {
      wildlife.setBiome(biome);
      expect(wildlife.birdCount).toBeGreaterThan(0);
      expect(wildlife.birdCount).toBeLessThanOrEqual(24);
      wildlife.update(0.05, 1.2);
      expect(mesh?.visible).toBe(true);
    }

    wildlife.setEnabled(false);
    expect(wildlife.birdCount).toBe(0);
    wildlife.update(0.05, 2.0);
    expect(mesh?.visible).toBe(false);

    wildlife.dispose();
  });

  it('preserves InstancedMesh instanceMatrix transforms on positionLocal in compiled GLSL and WGSL vertex shaders', () => {
    const atmosphere = new Atmosphere();
    const wildlife = new SkyWildlife(atmosphere);
    const mesh = wildlife.group.children[0] as InstancedMesh | undefined;
    expect(mesh).toBeDefined();
    if (mesh === undefined) return;

    const glsl = compileMeshShaders(mesh, 'glsl').vertexShader;
    expect(glsl).toMatch(
      /positionLocal\s*=\s*\([^;]*gl_InstanceID[^;]*\*\s*vec4\(\s*positionLocal/,
    );
    expect(glsl).toMatch(/positionLocal\s*=\s*\(\s*positionLocal\s*\+/);
    expect(glsl).not.toMatch(/positionLocal\s*=\s*\(\s*position\s*\+/);
    expect(glsl).toContain('birdAnim');

    const wgsl = compileMeshShaders(mesh, 'wgsl').vertexShader;
    expect(wgsl).toMatch(
      /positionLocal\s*=\s*\([^;]*instanceIndex[^;]*\*\s*vec4<f32>\(\s*positionLocal/,
    );
    expect(wgsl).toMatch(/positionLocal\s*=\s*\(\s*positionLocal\s*\+/);
    expect(wgsl).not.toMatch(/positionLocal\s*=\s*\(\s*position\s*\+/);
    expect(wgsl).toContain('birdAnim');

    wildlife.dispose();
  });
});
