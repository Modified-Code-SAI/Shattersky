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
  type NodeBuilder,
  type Object3D,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { LAYER_FINE } from '../layers.ts';
import { MAX_REFRACTION_DOMES, MAX_REFRACTION_WAVES, RefractionWaves } from './refraction.ts';

function compileMeshShaders(
  object: Object3D,
  backend: 'glsl' | 'wgsl',
): { readonly vertexShader: string; readonly fragmentShader: string } {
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

function assertSafeSmoothsteps(shader: string): void {
  const pattern = /smoothstep\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,([^)]+)\)/g;
  for (const match of shader.matchAll(pattern)) {
    const low = Number(match[1]);
    const high = Number(match[2]);
    const third = match[3]?.trim() ?? '';
    expect(low).toBeLessThan(high);
    expect(/^[+-]?\d+(?:\.\d+)?$/.test(third)).toBe(false);
  }
}

describe('RefractionWaves', () => {
  it('lives on LAYER_FINE and spawns rings and domes for all Shattersky 2.0 event types', () => {
    const waves = new RefractionWaves();
    expect(waves.ringMesh.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(waves.domeMesh.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(waves.count).toBe(0);

    waves.triggerCombo('singularity', 10, 12, 4);
    waves.triggerCombo('arcOverload', 14, 12, 4);
    waves.triggerCombo('firestormSweep', 18, 12, 4);
    waves.triggerPerfectWard(20, 20, 3.8);
    waves.triggerBossPhaseShift('solarWyrm', 22, 22, 2, false);
    waves.triggerBossPhaseShift('glacialSovereign', 22, 22, 2, true);
    waves.triggerChainTopple(15, 16, 3.5);
    waves.triggerRimCrumble(5, 22, 2.5);
    waves.triggerRallyFlare(22, 26);
    waves.triggerBiomeHazard('tailwindGust', 12, 18, 3);
    waves.triggerBiomeHazard('magmaFissure', 16, 18, 3);
    waves.triggerBiomeHazard('frostSquall', 20, 18, 3);
    waves.triggerBiomeHazard('lightningConduit', 24, 18, 3);
    waves.triggerWorldEvent('starheartMeteor', 22, 18, false);
    waves.triggerWorldEvent('bountySurge', 22, 18, true);
    waves.triggerRelicDraft(22, 22);

    expect(waves.ringCount).toBeGreaterThanOrEqual(12);
    expect(waves.domeCount).toBeGreaterThanOrEqual(7);

    waves.update(0.2);
    expect(waves.ringMesh.visible).toBe(true);
    expect(waves.domeMesh.visible).toBe(true);

    waves.update(2.5);
    expect(waves.count).toBe(0);
    expect(waves.ringMesh.visible).toBe(false);
    expect(waves.domeMesh.visible).toBe(false);

    waves.dispose();
  });

  it('caps ring and dome pools, ignores invalid inputs, and respects reducedMotion and enabled', () => {
    const waves = new RefractionWaves();
    waves.spawnRing({ x: Number.NaN, z: 10, radius: 4, duration: 0.5, colour: 0x38bdf8 });
    waves.spawnDome({
      x: 10,
      z: 10,
      radius: 3,
      height: Number.NaN,
      duration: 0.5,
      colour: 0xf4cd78,
    });
    expect(waves.count).toBe(0);

    for (let i = 0; i < MAX_REFRACTION_WAVES + 10; i++) {
      waves.spawnRing({ x: i, z: i, radius: 3, duration: 0.5, colour: 0x38bdf8 });
    }
    for (let i = 0; i < MAX_REFRACTION_DOMES + 8; i++) {
      waves.spawnDome({ x: i, z: i, radius: 3, height: 3, duration: 0.5, colour: 0xf4cd78 });
    }
    expect(waves.ringCount).toBe(MAX_REFRACTION_WAVES);
    expect(waves.domeCount).toBe(MAX_REFRACTION_DOMES);

    // Reduced motion attenuates brightness/alpha without dropping active wave readability.
    waves.setReducedMotion(false);
    waves.update(0.15);
    const fullTintAttr = waves.ringMesh.geometry.getAttribute('waveTint');
    const fullAlpha = fullTintAttr.getW(0);

    waves.setReducedMotion(true);
    expect(waves.reducedMotion).toBe(true);
    waves.update(0.01);
    const reducedAlpha = fullTintAttr.getW(0);
    expect(reducedAlpha).toBeLessThan(fullAlpha);

    waves.setEnabled(false);
    expect(waves.enabled).toBe(false);
    expect(waves.count).toBe(0);
    waves.triggerPerfectWard(10, 10);
    expect(waves.count).toBe(0);

    waves.dispose();
  });

  it('compiles valid GLSL and WGSL shaders for both rings and domes with safe smoothsteps', () => {
    const waves = new RefractionWaves();
    for (const mesh of [waves.ringMesh, waves.domeMesh]) {
      for (const backend of ['glsl', 'wgsl'] as const) {
        const compiled = compileMeshShaders(mesh, backend);
        expect(compiled.vertexShader.length).toBeGreaterThan(0);
        expect(compiled.fragmentShader.length).toBeGreaterThan(0);
        assertSafeSmoothsteps(compiled.vertexShader);
        assertSafeSmoothsteps(compiled.fragmentShader);
      }
    }
    waves.dispose();
  });
});
