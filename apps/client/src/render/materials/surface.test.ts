import { context } from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataArrayTexture,
  DataTexture,
  GLSLNodeBuilder,
  Mesh,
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
import type { MaterialLayers } from '../assets/textures.ts';
import { Atmosphere } from '../sky/atmosphere.ts';
import { SURFACE_NAMES, SurfaceLibrary, TEAM_COLOURS, clothColour } from './surface.ts';

/** A colour as its three channels on screen, each 0 to 1. */
function channels(colour: Color): [number, number, number] {
  const out = { r: 0, g: 0, b: 0 };
  colour.getRGB(out, SRGBColorSpace);
  return [out.r, out.g, out.b];
}

function mockLayers(): MaterialLayers {
  const colour = new DataArrayTexture(
    new Uint8Array(SURFACE_NAMES.length * 4),
    1,
    1,
    SURFACE_NAMES.length,
  );
  return {
    colour,
    names: [...SURFACE_NAMES],
    repeats: SURFACE_NAMES.map(() => 3),
    averages: SURFACE_NAMES.map(() => [0.5, 0.5, 0.5] as const),
  };
}

function mockSurfaceGeometry(worldSpace: boolean): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  geometry.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
  );
  geometry.setAttribute(
    'color',
    new BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3),
  );
  geometry.setAttribute('surface', new BufferAttribute(new Float32Array([0, 0, 0]), 1));
  geometry.setAttribute(
    'paint',
    new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]), 3),
  );
  if (worldSpace) {
    geometry.setAttribute('tier', new BufferAttribute(new Float32Array([0, 0, 0]), 1));
    geometry.setAttribute('flash', new BufferAttribute(new Float32Array([0, 0, 0]), 1));
  }
  return geometry;
}

function compileShaders(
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

function findInvalidSmoothsteps(source: string): string[] {
  const violations: string[] = [];
  const pattern = /smoothstep\s*\(([^()]+)\)/g;
  for (const match of source.matchAll(pattern)) {
    const rawArgs = match[1];
    if (rawArgs === undefined) continue;
    const args = rawArgs.split(',').map((part) => part.trim());
    if (args.length !== 3) continue;
    const nums = args.map((arg) => Number(arg));
    if (nums.every((value) => Number.isFinite(value))) {
      violations.push(`3-literal: ${match[0]}`);
    }
    const edge0 = nums[0];
    const edge1 = nums[1];
    if (
      edge0 !== undefined &&
      edge1 !== undefined &&
      Number.isFinite(edge0) &&
      Number.isFinite(edge1) &&
      edge0 >= edge1
    ) {
      violations.push(`reversed-edge: ${match[0]}`);
    }
  }
  return violations;
}

describe('cloth in a team colour', () => {
  it('is painted softer than the pure colour, and still plainly that colour', () => {
    for (const hex of TEAM_COLOURS) {
      const pure = channels(new Color(hex));
      const cloth = channels(clothColour(hex));
      const spread = (c: readonly number[]): number => Math.max(...c) - Math.min(...c);
      expect(spread(cloth)).toBeLessThan(spread(pure));
      expect(spread(cloth)).toBeGreaterThan(spread(pure) * 0.6);
      // Its strongest and weakest channels are the ones they were.
      expect(cloth.indexOf(Math.max(...cloth))).toBe(pure.indexOf(Math.max(...pure)));
      expect(cloth.indexOf(Math.min(...cloth))).toBe(pure.indexOf(Math.min(...pure)));
    }
  });

  it('keeps the four players easy to tell apart', () => {
    const all = TEAM_COLOURS.map((hex) => channels(clothColour(hex)));
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) {
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(0.3);
      }
    }
  });

  it('writes into the colour it is given', () => {
    const mine = new Color();
    expect(clothColour(TEAM_COLOURS[1], mine)).toBe(mine);
    expect(mine.equals(clothColour(TEAM_COLOURS[1]))).toBe(true);
  });
});

describe('SurfaceLibrary', () => {
  it('gates procedural normal relief and banner wind-sway on !simplified and object space', () => {
    const layers = mockLayers();
    const noise = new DataTexture(new Uint8Array(4), 1, 1);
    const atmosphere = new Atmosphere();

    const full = new SurfaceLibrary(layers, atmosphere, noise, false);
    const fullObj = full.material({ space: 'object' });
    const fullWorld = full.material({ space: 'world' });
    expect(fullObj.normalNode).not.toBeNull();
    expect(fullObj.positionNode).not.toBeNull();
    expect(fullWorld.normalNode).not.toBeNull();
    expect(fullWorld.positionNode).toBeNull();
    full.dispose();

    const simple = new SurfaceLibrary(layers, atmosphere, noise, true);
    const simpleObj = simple.material({ space: 'object' });
    expect(simpleObj.normalNode).toBeNull();
    expect(simpleObj.positionNode).toBeNull();
    simple.dispose();

    layers.colour.dispose();
    noise.dispose();
  });

  it('compiles world and object shaders without 3-literal or reversed-edge smoothstep calls', () => {
    const layers = mockLayers();
    const noise = new DataTexture(new Uint8Array(4), 1, 1);
    const atmosphere = new Atmosphere();

    for (const simplified of [false, true]) {
      const library = new SurfaceLibrary(layers, atmosphere, noise, simplified);
      for (const space of ['world', 'object'] as const) {
        const geometry = mockSurfaceGeometry(space === 'world');
        const mesh = new Mesh(geometry, library.material({ space }));
        mesh.userData = { damage: 0, flash: 0, built: 1_000_000, weave: -1, tier: 0 };

        for (const backend of ['glsl', 'wgsl'] as const) {
          const { vertexShader, fragmentShader } = compileShaders(mesh, backend);
          expect(findInvalidSmoothsteps(vertexShader)).toEqual([]);
          expect(findInvalidSmoothsteps(fragmentShader)).toEqual([]);
        }
        geometry.dispose();
      }
      library.dispose();
    }

    layers.colour.dispose();
    noise.dispose();
  });

  it('adds warm gilded Fresnel silhouette rim for object space only and exposes gildedRim uniform', () => {
    const layers = mockLayers();
    const noise = new DataTexture(new Uint8Array(4), 1, 1);
    const atmosphere = new Atmosphere();
    const library = new SurfaceLibrary(layers, atmosphere, noise, false);

    expect(library.gildedRim.value).toBe(1);

    const objGeo = mockSurfaceGeometry(false);
    const objMesh = new Mesh(objGeo, library.material({ space: 'object' }));
    objMesh.userData = { damage: 0, flash: 0, built: 1_000_000, weave: -1, tier: 0 };

    const worldGeo = mockSurfaceGeometry(true);
    const worldMesh = new Mesh(worldGeo, library.material({ space: 'world' }));

    for (const backend of ['glsl', 'wgsl'] as const) {
      const objShaders = compileShaders(objMesh, backend);
      const worldShaders = compileShaders(worldMesh, backend);
      expect(objShaders.fragmentShader).toContain('0.905');
      expect(worldShaders.fragmentShader).not.toContain('0.905');
      expect(findInvalidSmoothsteps(objShaders.fragmentShader)).toEqual([]);
      expect(findInvalidSmoothsteps(worldShaders.fragmentShader)).toEqual([]);
    }

    objGeo.dispose();
    worldGeo.dispose();
    library.dispose();
    layers.colour.dispose();
    noise.dispose();
  });
});
