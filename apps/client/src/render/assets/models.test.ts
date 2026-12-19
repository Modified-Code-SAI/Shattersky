import {
  AnimationClip,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
  VectorKeyframeTrack,
} from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUALITY_NAMES } from '../quality.ts';
import { DETAIL, emptyModelLibrary, loadModels, sameDetail, type Manifest } from './models.ts';

function fakeSkinnedGltf(animationNames: readonly string[] = ['Idle', 'Attack']): GLTF {
  const scene = new Group();
  const root = new Bone();
  root.name = 'Root';
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]), 3),
  );
  geometry.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  geometry.setAttribute(
    'skinIndex',
    new BufferAttribute(new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const material = new MeshBasicMaterial();
  material.name = 'sky_unit';
  const mesh = new SkinnedMesh(geometry, material);
  mesh.add(root);
  mesh.bind(new Skeleton([root]));
  scene.add(mesh);

  const animations = animationNames.map(
    (name) =>
      new AnimationClip(name, 0.5, [
        new VectorKeyframeTrack('Root.position', [0, 0.5], [0, 0, 0, 0, 0.1, 0]),
      ]),
  );
  return { scene, animations } as unknown as GLTF;
}

function mockManifestFetch(manifest: Manifest): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve(manifest),
      }),
    ),
  );
}

describe('which presets need models of their own', () => {
  it('needs no new models for the same preset', () => {
    for (const name of QUALITY_NAMES) expect(sameDetail(name, name)).toBe(true);
  });

  it('needs new models between presets that draw any model at another detail', () => {
    for (const one of QUALITY_NAMES) {
      for (const other of QUALITY_NAMES) {
        const differ = JSON.stringify(DETAIL[one]) !== JSON.stringify(DETAIL[other]);
        expect(sameDetail(one, other)).toBe(!differ);
      }
    }
    expect(sameDetail('high', 'ultra')).toBe(false);
  });
});

describe('Draco loader wiring and lazy-streaming ModelLibrary', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { baseURI: 'https://shattersky.test/game/' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('wires DRACOLoader alongside MeshoptDecoder and disposes Draco on library.dispose()', async () => {
    mockManifestFetch({
      lazyParagons: {
        vessaKirin: { lods: ['units/char_vessa_kirin.glb'] },
      },
    });
    const setDecoderPath = vi.spyOn(DRACOLoader.prototype, 'setDecoderPath');
    const dracoDispose = vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (
      this: DRACOLoader,
    ) {
      return this;
    });
    const setDRACOLoader = vi.spyOn(GLTFLoader.prototype, 'setDRACOLoader');
    const setMeshoptDecoder = vi.spyOn(GLTFLoader.prototype, 'setMeshoptDecoder');
    const loadAsync = vi.spyOn(GLTFLoader.prototype, 'loadAsync');

    const library = await loadModels({ quality: 'high' });

    expect(setDecoderPath).toHaveBeenCalledWith('https://shattersky.test/game/draco/');
    expect(setDRACOLoader).toHaveBeenCalledTimes(1);
    expect(setDRACOLoader.mock.calls[0]?.[0]).toBeInstanceOf(DRACOLoader);
    expect(setMeshoptDecoder).toHaveBeenCalledWith(MeshoptDecoder);
    // Lazy entries must not be eagerly downloaded during initial loadModels().
    expect(loadAsync).not.toHaveBeenCalled();

    library.dispose();
    expect(dracoDispose).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent loadRigOnDemand calls and caches the resolved rig', async () => {
    mockManifestFetch({
      lazyParagons: {
        vessaKirin: { lods: ['units/char_vessa_kirin.glb'] },
      },
    });
    vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (this: DRACOLoader) {
      return this;
    });

    let resolveLoad: ((gltf: GLTF) => void) | null = null;
    const loadAsync = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(
      () =>
        new Promise<GLTF>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const library = await loadModels({ quality: 'high' });
    expect(library.rig('vessaKirin')).toBeNull();

    const first = library.loadRigOnDemand('vessaKirin');
    const second = library.loadRigOnDemand('vessaKirin');
    expect(first).toBe(second);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    expect(loadAsync).toHaveBeenCalledWith(
      'https://shattersky.test/game/models/units/char_vessa_kirin.glb',
    );

    expect(resolveLoad).not.toBeNull();
    resolveLoad!(fakeSkinnedGltf(['Idle', 'Walk']));

    const [rigA, rigB] = await Promise.all([first, second]);
    expect(rigA).not.toBeNull();
    expect(rigB).toBe(rigA);
    expect(library.rig('vessaKirin')).toBe(rigA);
    expect(rigA?.clips.has('idle')).toBe(true);
    expect(rigA?.clips.has('walk')).toBe(true);

    // Subsequent calls hit the cache without re-fetching.
    const third = await library.loadRigOnDemand('vessaKirin');
    expect(third).toBe(rigA);
    expect(loadAsync).toHaveBeenCalledTimes(1);

    library.dispose();
  });

  it('deduplicates concurrent loadBossOnDemand calls and exposes loaded boss rigs', async () => {
    mockManifestFetch({
      bosses: {
        verdantWarden: { lods: ['bosses/creature_boss_verdant_warden.glb'] },
      },
    });
    vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (this: DRACOLoader) {
      return this;
    });

    let resolveLoad: ((gltf: GLTF) => void) | null = null;
    const loadAsync = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(
      () =>
        new Promise<GLTF>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const library = await loadModels({ quality: 'ultra' });
    expect(library.boss('verdantWarden')).toBeNull();

    const p1 = library.loadBossOnDemand('verdantWarden');
    const p2 = library.loadBossOnDemand('verdantWarden');
    expect(p1).toBe(p2);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    expect(loadAsync).toHaveBeenCalledWith(
      'https://shattersky.test/game/models/bosses/creature_boss_verdant_warden.glb',
    );

    resolveLoad!(fakeSkinnedGltf(['Idle', 'Attack']));
    const [bossA, bossB] = await Promise.all([p1, p2]);
    expect(bossA).not.toBeNull();
    expect(bossB).toBe(bossA);
    expect(library.boss('verdantWarden')).toBe(bossA);
    expect(library.rig('verdantWarden')).toBe(bossA);
    expect(library.summary().bosses).toEqual(['verdantWarden']);

    library.dispose();
  });

  it('falls back safely to null when Colab GLBs are missing or fail to load', async () => {
    mockManifestFetch({
      lazyParagons: {
        isoldeWren: { lods: ['units/char_isolde_wren.glb'] },
      },
      bosses: {
        solarWyrm: { lods: ['bosses/creature_boss_solar_wyrm.glb'] },
      },
    });
    vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (this: DRACOLoader) {
      return this;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadAsync = vi
      .spyOn(GLTFLoader.prototype, 'loadAsync')
      .mockRejectedValue(new Error('404 Not Found'));

    const library = await loadModels({ quality: 'high' });

    expect(await library.loadRigOnDemand('isoldeWren')).toBeNull();
    expect(await library.loadBossOnDemand('solarWyrm')).toBeNull();
    expect(await library.loadRigOnDemand('unknownId')).toBeNull();
    expect(await library.loadBossOnDemand('unknownBoss')).toBeNull();
    expect(loadAsync).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);

    // Failed ids are remembered so repeated frames do not spam 404 requests.
    expect(await library.loadRigOnDemand('isoldeWren')).toBeNull();
    expect(await library.loadBossOnDemand('solarWyrm')).toBeNull();
    expect(loadAsync).toHaveBeenCalledTimes(2);

    // Empty library also supports on-demand calls safely.
    const empty = emptyModelLibrary();
    expect(await empty.loadRigOnDemand('vessaKirin')).toBeNull();
    expect(await empty.loadBossOnDemand('verdantWarden')).toBeNull();

    library.dispose();
    empty.dispose();
  });

  it('disposes an in-flight lazy rig cleanly if library.dispose() is called before it settles', async () => {
    mockManifestFetch({
      bosses: {
        glacialSovereign: { lods: ['bosses/creature_boss_glacial_sovereign.glb'] },
      },
    });
    vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (this: DRACOLoader) {
      return this;
    });

    let resolveLoad: ((gltf: GLTF) => void) | null = null;
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(
      () =>
        new Promise<GLTF>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const library = await loadModels({ quality: 'high' });
    const pending = library.loadBossOnDemand('glacialSovereign');
    library.dispose();

    resolveLoad!(fakeSkinnedGltf(['Idle']));
    expect(await pending).toBeNull();
    expect(library.boss('glacialSovereign')).toBeNull();
  });

  it('deduplicates loadSkyshipOnDemand calls and caches the converted hero skyship', async () => {
    mockManifestFetch({
      skyship: {
        lods: ['units/veh_skyship_hero.glb'],
        yawOffset: Math.PI / 2,
        targetLength: 9,
      },
    });
    vi.spyOn(DRACOLoader.prototype, 'dispose').mockImplementation(function (this: DRACOLoader) {
      return this;
    });

    const loadAsync = vi
      .spyOn(GLTFLoader.prototype, 'loadAsync')
      .mockResolvedValue(fakeSkinnedGltf([]));
    const library = await loadModels({ quality: 'high' });
    expect(library.skyship?.()).toBeNull();

    const p1 = library.loadSkyshipOnDemand?.();
    const p2 = library.loadSkyshipOnDemand?.();
    expect(p1).toBe(p2);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    expect(loadAsync).toHaveBeenCalledWith(
      'https://shattersky.test/game/models/units/veh_skyship_hero.glb',
    );

    const ship = await p1;
    expect(ship).not.toBeNull();
    expect(library.skyship?.()).toBe(ship);

    library.dispose();
    expect(library.skyship?.()).toBeNull();
  });
});
