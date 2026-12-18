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
import { GroundTelegraphs, MAX_TELEGRAPHS } from './telegraphs.ts';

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

/** Verifies zero reversed-edge `smoothstep(hi, lo, x)` and zero 3-literal `smoothstep` calls. */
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

/** Verifies `atan`/`atan2` guards the origin against undefined `atan(0.0, 0.0)` (GLSL ES 3.00 §8.1). */
function assertGuardedAtan(shader: string, fnName: 'atan' | 'atan2'): void {
  const guardMatch =
    /if\s*\(\s*\(\s*\w+\s*<\s*0\.00001\s*\)\s*\)\s*\{\s*(\w+)\s*=\s*0\.00001;/.exec(shader);
  expect(guardMatch).not.toBeNull();
  const guardedVar = guardMatch?.[1] ?? '';
  expect(guardedVar.length).toBeGreaterThan(0);

  const callPattern = new RegExp(`${fnName}\\(\\s*([^,]+),\\s*([^)]+)\\)`, 'g');
  const calls = [...shader.matchAll(callPattern)];
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    const xArg = call[2]?.trim() ?? '';
    expect(xArg).toBe(guardedVar);
    expect(xArg.endsWith('.x')).toBe(false);
  }
}

describe('GroundTelegraphs', () => {
  it('lives on LAYER_FINE, tracks active telegraphs, and expires cleanly', () => {
    const telegraphs = new GroundTelegraphs();
    expect(telegraphs.mesh.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(telegraphs.mesh.layers.isEnabled(0)).toBe(false);
    expect(telegraphs.mesh.renderOrder).toBe(2);
    expect(telegraphs.mesh.visible).toBe(false);
    expect(telegraphs.count).toBe(0);

    telegraphs.add(10, 12, 2.5, 0.8, 0xff9a3c, 'hazard');
    telegraphs.add(14, 8, 3.0, 1.2, 0xc49cff, 'invocation');
    telegraphs.add(6, 6, 3.5, 0.4, 0x7fd2ff, 'pulse');
    expect(telegraphs.count).toBe(3);

    telegraphs.update(0.2);
    expect(telegraphs.count).toBe(3);
    expect(telegraphs.mesh.visible).toBe(true);

    telegraphs.update(0.3);
    expect(telegraphs.count).toBe(2);

    telegraphs.update(1.5);
    expect(telegraphs.count).toBe(0);
    expect(telegraphs.mesh.visible).toBe(false);

    telegraphs.dispose();
  });

  it('caps instances at MAX_TELEGRAPHS with ring eviction and ignores invalid inputs', () => {
    const telegraphs = new GroundTelegraphs();
    telegraphs.add(Number.NaN, 5, 2, 1, 0xff9a3c);
    telegraphs.add(5, Number.POSITIVE_INFINITY, 2, 1, 0xff9a3c);
    telegraphs.add(5, 5, Number.NaN, 1, 0xff9a3c);
    telegraphs.add(5, 5, 2, Number.NaN, 0xff9a3c);
    expect(telegraphs.count).toBe(0);

    for (let i = 0; i < MAX_TELEGRAPHS + 12; i++) {
      telegraphs.add(i, i * 0.5, 0.1, 0.01, 0xffa45c, 'hazard');
    }
    expect(telegraphs.count).toBe(MAX_TELEGRAPHS);

    // Clamped duration >= 0.08 survives a 0.04s step, and non-finite dt is safely clamped to 0.
    telegraphs.update(Number.NaN);
    expect(telegraphs.count).toBe(MAX_TELEGRAPHS);
    telegraphs.update(0.04);
    expect(telegraphs.count).toBe(MAX_TELEGRAPHS);
    telegraphs.update(0.05);
    expect(telegraphs.count).toBe(0);

    telegraphs.dispose();
  });

  it('suppresses additions and priming when disabled, and primes/clears cleanly when enabled', () => {
    const telegraphs = new GroundTelegraphs();
    telegraphs.prime();
    expect(telegraphs.mesh.visible).toBe(true);

    telegraphs.clear();
    expect(telegraphs.mesh.visible).toBe(false);

    telegraphs.setEnabled(false);
    expect(telegraphs.enabled).toBe(false);
    telegraphs.add(10, 10, 2, 1, 0xff9a3c);
    expect(telegraphs.count).toBe(0);
    telegraphs.prime();
    expect(telegraphs.mesh.visible).toBe(false);
    telegraphs.update(0.1);
    expect(telegraphs.mesh.visible).toBe(false);

    telegraphs.setEnabled(true);
    telegraphs.add(10, 10, 2, 1, 0xff9a3c);
    expect(telegraphs.count).toBe(1);

    telegraphs.dispose();
  });

  it('compiles valid GLSL and WGSL TSL shaders with guarded atan and safe smoothsteps', () => {
    const telegraphs = new GroundTelegraphs();

    const glsl = compileMeshShaders(telegraphs.mesh, 'glsl');
    expect(glsl.vertexShader).toContain('telePlace');
    expect(glsl.vertexShader).toContain('teleTint');
    expect(glsl.vertexShader).toContain('teleStyle');
    expect(glsl.fragmentShader).toContain('atan(');
    expect(glsl.fragmentShader).toContain('pow(');
    assertGuardedAtan(glsl.fragmentShader, 'atan');
    assertSafeSmoothsteps(glsl.vertexShader);
    assertSafeSmoothsteps(glsl.fragmentShader);

    const wgsl = compileMeshShaders(telegraphs.mesh, 'wgsl');
    expect(wgsl.vertexShader).toContain('telePlace');
    expect(wgsl.vertexShader).toContain('teleTint');
    expect(wgsl.vertexShader).toContain('teleStyle');
    expect(wgsl.fragmentShader).toContain('atan2(');
    expect(wgsl.fragmentShader).toContain('pow(');
    assertGuardedAtan(wgsl.fragmentShader, 'atan2');
    assertSafeSmoothsteps(wgsl.vertexShader);
    assertSafeSmoothsteps(wgsl.fragmentShader);

    telegraphs.dispose();
  });

  it('syncs all 4 Boss Titan colorblind-safe geometric telegraph shapes cleanly', () => {
    const telegraphs = new GroundTelegraphs();
    telegraphs.setBossTelegraphs([
      { x: 10, z: 10, radius: 4.2, progress: 0.3, colour: 0x38bdf8, kind: 'hexSlam', direction: 0 },
      {
        x: 14,
        z: 12,
        radius: 4.8,
        progress: 0.5,
        colour: 0xf59e0b,
        kind: 'lineSweep',
        direction: 1.1,
      },
      {
        x: 18,
        z: 14,
        radius: 5.4,
        progress: 0.7,
        colour: 0x7dd3fc,
        kind: 'ringNova',
        direction: 0,
      },
      {
        x: 22,
        z: 16,
        radius: 5.0,
        progress: 0.9,
        colour: 0xa78bfa,
        kind: 'meteorSalvo',
        direction: 0,
      },
    ]);
    expect(telegraphs.count).toBe(4);
    telegraphs.update(0.05);
    expect(telegraphs.mesh.visible).toBe(true);

    const styleAttr = telegraphs.mesh.geometry.getAttribute('teleStyle');
    expect(styleAttr.getX(0)).toBe(3);
    expect(styleAttr.getX(1)).toBe(4);
    expect(styleAttr.getX(2)).toBe(5);
    expect(styleAttr.getX(3)).toBe(6);

    telegraphs.setBossTelegraphs([]);
    telegraphs.update(0.05);
    expect(telegraphs.count).toBe(0);
    expect(telegraphs.mesh.visible).toBe(false);
    telegraphs.dispose();
  });
});
