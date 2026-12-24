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
import {
  Flight,
  MAX_FLYER_BANK_RAD,
  MAX_FLYER_PITCH_RAD,
  createFlyerBankState,
  stepFlyerBanking,
} from './flight.ts';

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

  it('compiles valid GLSL and WGSL projectile and trail shaders preserving InstancedMesh transforms and safe smoothsteps', () => {
    const flight = new Flight(0, stubParticles());
    const lances = flight.group.children.find((c) => c.name === 'shots:lances') as
      InstancedMesh | undefined;
    const trails = flight.group.children.find((c) => c.name === 'shots:trails') as
      InstancedMesh | undefined;
    expect(lances).toBeDefined();
    expect(trails).toBeDefined();
    if (lances === undefined || trails === undefined) return;

    for (const backend of ['glsl', 'wgsl'] as const) {
      const lanceShaders = compileMeshShaders(lances, backend);
      expect(lanceShaders.vertexShader).toMatch(
        backend === 'glsl' ? /gl_InstanceID/ : /instanceIndex/,
      );
      expect(lanceShaders.vertexShader).toContain('shotTint');
      assertSafeSmoothsteps(lanceShaders.vertexShader);
      assertSafeSmoothsteps(lanceShaders.fragmentShader);

      const trailShaders = compileMeshShaders(trails, backend);
      expect(trailShaders.vertexShader).toMatch(
        backend === 'glsl' ? /gl_InstanceID/ : /instanceIndex/,
      );
      expect(trailShaders.vertexShader).toContain('trailTint');
      expect(trailShaders.fragmentShader).toContain('pow(');
      assertSafeSmoothsteps(trailShaders.vertexShader);
      assertSafeSmoothsteps(trailShaders.fragmentShader);
    }

    flight.dispose();
  });
});

describe('Buoyant flyer wind banking', () => {
  it('banks smoothly into turns, pitches forward with speed, and clamps safely', () => {
    const state = createFlyerBankState(0);
    // Prime heading at 0, then turn positively while flying forward along +Z.
    stepFlyerBanking(state, {
      yaw: 0,
      vx: 0,
      vz: 4,
      windX: 0,
      windZ: 0,
      windStrength: 1,
      time: 0,
      dt: 0.05,
      seed: 1,
    });
    for (let i = 1; i <= 12; i++) {
      stepFlyerBanking(state, {
        yaw: i * 0.14,
        vx: Math.sin(i * 0.14) * 4.5,
        vz: Math.cos(i * 0.14) * 4.5,
        windX: 0.6,
        windZ: 0.2,
        windStrength: 1,
        time: i * 0.05,
        dt: 0.05,
        seed: 1,
      });
      expect(Math.abs(state.roll)).toBeLessThanOrEqual(MAX_FLYER_BANK_RAD + 1e-6);
      expect(Math.abs(state.pitch)).toBeLessThanOrEqual(MAX_FLYER_PITCH_RAD + 1e-6);
    }
    expect(state.roll).toBeGreaterThan(0.08);
    expect(state.pitch).toBeGreaterThan(0.04);
  });

  it('produces organic buoyant wind bobbing and dampens cleanly under reducedMotion', () => {
    const full = createFlyerBankState(0);
    const reduced = createFlyerBankState(0);
    let maxFullBob = 0;
    let maxReducedBob = 0;

    for (let i = 0; i < 40; i++) {
      const time = i * 0.08;
      stepFlyerBanking(full, {
        yaw: 0.4,
        vx: 1,
        vz: 2,
        windX: 0.8,
        windZ: 0.6,
        windStrength: 1.2,
        time,
        dt: 0.08,
        seed: 7,
        reducedMotion: false,
      });
      stepFlyerBanking(reduced, {
        yaw: 0.4,
        vx: 1,
        vz: 2,
        windX: 0.8,
        windZ: 0.6,
        windStrength: 1.2,
        time,
        dt: 0.08,
        seed: 7,
        reducedMotion: true,
      });
      maxFullBob = Math.max(maxFullBob, Math.abs(full.bobY));
      maxReducedBob = Math.max(maxReducedBob, Math.abs(reduced.bobY));
    }

    expect(maxFullBob).toBeGreaterThan(0.1);
    expect(maxReducedBob).toBeLessThan(maxFullBob * 0.35);

    // Non-finite inputs never corrupt banking state with NaN.
    stepFlyerBanking(full, {
      yaw: Number.NaN,
      vx: Number.POSITIVE_INFINITY,
      vz: Number.NaN,
      windX: Number.NaN,
      windZ: Number.NaN,
      windStrength: Number.NaN,
      time: Number.NaN,
      dt: Number.NaN,
      seed: 7,
    });
    expect(Number.isFinite(full.roll)).toBe(true);
    expect(Number.isFinite(full.pitch)).toBe(true);
    expect(Number.isFinite(full.bobY)).toBe(true);
  });
});
