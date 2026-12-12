import type { ProjectileView, WorldView } from '@shattersky/protocol';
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
import type { Particles } from '../fx/particles.ts';
import { LAYER_FINE } from '../layers.ts';
import { Flight } from './flight.ts';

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

function stubParticles(): Particles {
  return {
    count: 0,
    capacity: 1408,
    random: () => 0.5,
    show: () => undefined,
    light: () => undefined,
    dust: () => undefined,
  } as unknown as Particles;
}

function projectile(id: number, visual: string): ProjectileView {
  return {
    id,
    visual,
    island: 0,
    launchTick: 10,
    landTick: 30,
    from: { x: 4000, y: 4000, z: 1200 },
    to: { x: 14000, y: 8000, z: 400 },
    apex: 2500,
  } as unknown as ProjectileView;
}

function worldWith(projectiles: readonly ProjectileView[], tick = 20): WorldView {
  return {
    tick,
    projectiles,
    landings: [],
    zones: [],
  } as unknown as WorldView;
}

describe('Flight projectile trails', () => {
  it('emits trails for luminous projectiles on LAYER_FINE and omits plain boulders', () => {
    const flight = new Flight(0, stubParticles());
    const trails = flight.group.children.find((c) => c.name === 'shots:trails') as
      InstancedMesh | undefined;
    expect(trails).toBeDefined();
    expect(trails?.layers.isEnabled(LAYER_FINE)).toBe(true);
    expect(trails?.layers.isEnabled(0)).toBe(false);
    expect(trails?.renderOrder).toBe(8);
    expect(trails?.visible).toBe(false);

    flight.sync(
      worldWith([
        projectile(1, 'glintBolt'),
        projectile(2, 'cometShot'),
        projectile(3, 'boulderHurl'),
      ]),
      0.5,
      1,
    );
    expect(trails?.count).toBe(2);
    expect(trails?.visible).toBe(true);

    // Disabling trails hides the batch immediately and suppresses emission and priming.
    flight.setTrailsEnabled(false);
    expect(flight.trailsEnabled).toBe(false);
    expect(trails?.count).toBe(0);
    expect(trails?.visible).toBe(false);

    flight.sync(worldWith([projectile(1, 'starstrike')]), 0.5, 1.1);
    expect(trails?.count).toBe(0);
    expect(trails?.visible).toBe(false);

    flight.prime();
    expect(trails?.visible).toBe(false);

    flight.setTrailsEnabled(true);
    flight.sync(worldWith([]), 0, 1.2);
    flight.prime();
    expect(trails?.visible).toBe(true);
    expect(trails?.count).toBe(1);

    flight.dispose();
  });

  it('compiles valid GLSL and WGSL trail shaders preserving InstancedMesh transforms and safe smoothsteps', () => {
    const flight = new Flight(0, stubParticles());
    const trails = flight.group.children.find((c) => c.name === 'shots:trails') as
      InstancedMesh | undefined;
    expect(trails).toBeDefined();
    if (trails === undefined) return;

    const glsl = compileMeshShaders(trails, 'glsl');
    expect(glsl.vertexShader).toMatch(/gl_InstanceID/);
    expect(glsl.vertexShader).toContain('trailTint');
    expect(glsl.fragmentShader).toContain('pow(');
    assertSafeSmoothsteps(glsl.vertexShader);
    assertSafeSmoothsteps(glsl.fragmentShader);

    const wgsl = compileMeshShaders(trails, 'wgsl');
    expect(wgsl.vertexShader).toMatch(/instanceIndex/);
    expect(wgsl.vertexShader).toContain('trailTint');
    expect(wgsl.fragmentShader).toContain('pow(');
    assertSafeSmoothsteps(wgsl.vertexShader);
    assertSafeSmoothsteps(wgsl.fragmentShader);

    flight.dispose();
  });
});
