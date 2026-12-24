import { context } from 'three/tsl';
import {
  DataTexture,
  GLSLNodeBuilder,
  NoToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  WGSLNodeBuilder,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
  type NodeBuilder,
  type Object3D,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ScorchMarks } from './scorch.ts';

function compileShaders(object: Object3D, backend: 'glsl' | 'wgsl') {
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
  return { vertexShader: executable.vertexShader, fragmentShader: executable.fragmentShader };
}

function assertSafeSmoothsteps(shader: string): void {
  const pattern = /smoothstep\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,([^)]+)\)/g;
  for (const match of shader.matchAll(pattern)) {
    const low = Number(match[1]);
    const high = Number(match[2]);
    expect(low).toBeLessThan(high);
  }
}

describe('ScorchMarks', () => {
  it('compiles valid GLSL and WGSL blast crater shaders with strictly ascending smoothsteps', () => {
    const tex = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat, UnsignedByteType);
    const scorch = new ScorchMarks(tex);
    for (const backend of ['glsl', 'wgsl'] as const) {
      const shaders = compileShaders(scorch.mesh, backend);
      expect(shaders.vertexShader).toContain('scorchPlace');
      expect(shaders.vertexShader).toContain('scorchState');
      assertSafeSmoothsteps(shaders.vertexShader);
      assertSafeSmoothsteps(shaders.fragmentShader);
    }
    scorch.dispose();
    tex.dispose();
  });

  it('tracks cooling hot craters, pulses ember state, and expires cleanly', () => {
    const tex = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat, UnsignedByteType);
    const scorch = new ScorchMarks(tex);
    scorch.add(10, 12, 2.5, { hot: true, life: 4 });
    scorch.update(0.5);
    expect(scorch.count).toBe(1);
    expect(scorch.mesh.visible).toBe(true);
    scorch.update(4.0);
    expect(scorch.count).toBe(0);
    expect(scorch.mesh.visible).toBe(false);
    scorch.dispose();
    tex.dispose();
  });
});
