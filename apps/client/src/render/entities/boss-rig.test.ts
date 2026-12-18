import {
  BOSS_TITAN_IDS,
  angleFromRadians,
  fixedFromFloat,
  type BossTitanId,
  type BossTitanView,
  type WorldView,
} from '@shattersky/protocol';
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  MeshBasicNodeMaterial,
  type Mesh,
} from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import type { StreamingModelLibrary } from '../assets/models.ts';
import { GroundTelegraphs } from '../fx/telegraphs.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { Rig } from './rig.ts';
import {
  BossTitanLayer,
  buildBossSculptedParts,
  computeBossTelegraphProgress,
  extractBossTelegraphs,
} from './boss-rig.ts';

function mockSurfaceLibrary(): {
  readonly library: SurfaceLibrary;
  readonly disposeCalls: () => number;
} {
  const material = new MeshBasicNodeMaterial();
  const spy = vi.spyOn(material, 'dispose');
  const library = {
    material: () => material,
  } as unknown as SurfaceLibrary;
  return { library, disposeCalls: () => spy.mock.calls.length };
}

function mockModelLibrary(
  loadBossOnDemand: (id: string) => Promise<Rig | null> = () => Promise.resolve(null),
): StreamingModelLibrary {
  return {
    structure: () => null,
    wall: null,
    rig: () => null,
    boss: () => null,
    loadRigOnDemand: () => Promise.resolve(null),
    loadBossOnDemand,
    terrain: () => null,
    terrainNames: () => [],
    summary: () => ({ structures: [], wall: false, troops: [], scenery: [], bosses: [] }),
    dispose: () => undefined,
  };
}

function makeBoss(
  id: number,
  bossId: BossTitanId,
  overrides: Partial<BossTitanView> = {},
): BossTitanView {
  return {
    id,
    bossId,
    island: 0,
    pos: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
    facing: angleFromRadians(0.4),
    hp: 4200,
    maxHp: 4200,
    phase: 1,
    weakPointExposed: false,
    weakPointEndsTick: 0,
    telegraph: null,
    defeated: false,
    ...overrides,
  };
}

function worldWithBosses(bosses: readonly BossTitanView[], tick = 50): WorldView {
  return {
    tick,
    bosses,
  } as unknown as WorldView;
}

describe('buildBossSculptedParts', () => {
  it('builds distinct valid multi-part SurfaceLibrary geometries for all 4 Biome Boss Titans', () => {
    const required = ['position', 'normal', 'color', 'surface', 'paint'] as const;
    const vertexCounts = new Set<number>();

    for (const bossId of BOSS_TITAN_IDS) {
      const parts = buildBossSculptedParts(bossId);
      const geos = [
        parts.body,
        parts.head,
        parts.leftLimb,
        parts.rightLimb,
        parts.weakPoint,
        parts.aura,
      ];
      let totalVerts = 0;
      for (const geo of geos) {
        const pos = geo.getAttribute('position');
        expect(pos.count).toBeGreaterThan(0);
        totalVerts += pos.count;
        for (const attrName of required) {
          const attr = geo.getAttribute(attrName);
          expect(attr).toBeDefined();
          expect(attr.count).toBe(pos.count);
        }
        for (const v of pos.array) {
          expect(Number.isFinite(v)).toBe(true);
        }
        geo.dispose();
      }
      vertexCounts.add(totalVerts);
    }
    // Each of the 4 bosses has its own distinct sculpted multi-part geometry.
    expect(vertexCounts.size).toBe(4);
  });
});

describe('BossTitanLayer', () => {
  it('renders active bosses, animates exposed weak points and Phase 1/2/3 auras, and syncs telegraphs', () => {
    const { library, disposeCalls } = mockSurfaceLibrary();
    const loadBoss = vi.fn(() => Promise.resolve(null));
    const models = mockModelLibrary(loadBoss);
    const telegraphs = new GroundTelegraphs();
    const layer = new BossTitanLayer(0, library, models);

    const boss = makeBoss(10, 'solarWyrm', {
      hp: 1400,
      maxHp: 4800,
      phase: 3,
      weakPointExposed: true,
      weakPointEndsTick: 100,
      telegraph: {
        kind: 'lineSweep',
        at: { x: fixedFromFloat(18), y: fixedFromFloat(20) },
        radius: fixedFromFloat(4.8),
        direction: angleFromRadians(0.75),
        startTick: 40,
        impactTick: 60,
      },
    });
    const world = worldWithBosses([boss], 50);

    layer.capture(world);
    layer.sync(world, 1, 0.05, 1.5, telegraphs);

    expect(layer.count).toBe(1);
    expect(loadBoss).toHaveBeenCalledTimes(1);
    expect(loadBoss).toHaveBeenCalledWith('solarWyrm');
    expect(telegraphs.count).toBe(1);
    expect(computeBossTelegraphProgress(boss.telegraph!, 50)).toBeCloseTo(0.5, 5);
    expect(extractBossTelegraphs(world, 0, 1)).toHaveLength(1);

    // Verify SurfaceLibrary userData, weak-point flare, and phase-3 aura scaling.
    let weakPoint: Mesh | undefined;
    let aura: Mesh | undefined;
    let body: Mesh | undefined;
    layer.group.traverse((obj) => {
      if (obj.name === 'boss:solarWyrm:weakPoint') weakPoint = obj as Mesh;
      if (obj.name === 'boss:solarWyrm:aura') aura = obj as Mesh;
      if (obj.name === 'boss:solarWyrm:body') body = obj as Mesh;
    });
    expect(weakPoint).toBeDefined();
    expect(aura).toBeDefined();
    expect(body).toBeDefined();
    expect(weakPoint!.scale.x).toBeGreaterThan(1.1);
    expect(aura!.scale.x).toBeGreaterThan(1.3);
    expect(body!.userData.tier).toBe(1);
    expect(body!.userData.damage).toBeGreaterThan(0.5);

    // Phase shift event triggers flash cleanly.
    layer.onEvent({
      tick: 51,
      type: 'bossPhaseShift',
      boss: 10,
      bossId: 'solarWyrm',
      island: 0,
      phase: 3,
      weakPointExposed: false,
      at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
    });
    layer.sync(worldWithBosses([{ ...boss, defeated: true }], 52), 1, 0.2, 1.7, telegraphs);
    expect(telegraphs.count).toBe(0);

    layer.dispose();
    telegraphs.dispose();
    expect(disposeCalls()).toBe(0);
  });

  it('hot-swaps a lazy-loaded Colab boss rig when available without disposing ModelLibrary buffers', async () => {
    const { library } = mockSurfaceLibrary();
    const fakeGeo = new BufferGeometry();
    fakeGeo.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]), 3),
    );
    fakeGeo.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
    );
    fakeGeo.setAttribute(
      'color',
      new BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3),
    );
    fakeGeo.setAttribute(
      'paint',
      new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]), 3),
    );
    const geoDisposeSpy = vi.spyOn(fakeGeo, 'dispose');
    const fakeRig: Rig = {
      geometry: fakeGeo,
      poses: new DataTexture(new Float32Array(12), 3, 1),
      boneCount: 1,
      influences: 1,
      clips: new Map(),
      height: 1.7,
    };

    const models = mockModelLibrary(() => Promise.resolve(fakeRig));
    const layer = new BossTitanLayer(0, library, models);
    const world = worldWithBosses([makeBoss(21, 'tempestLeviathan')], 20);

    layer.sync(world, 1, 0.05, 0.5);
    await Promise.resolve();
    await Promise.resolve();
    layer.sync(world, 1, 0.05, 0.55);

    expect(layer.hotSwappedIds).toContain('tempestLeviathan');
    let hotSwapMesh: Mesh | undefined;
    layer.group.traverse((obj) => {
      if (obj.name === 'boss:tempestLeviathan:hotswap') hotSwapMesh = obj as Mesh;
    });
    expect(hotSwapMesh).toBeDefined();

    layer.dispose();
    // Must never dispose ModelLibrary-owned rig buffers!
    expect(geoDisposeSpy).not.toHaveBeenCalled();
    fakeGeo.dispose();
    fakeRig.poses.dispose();
  });
});
