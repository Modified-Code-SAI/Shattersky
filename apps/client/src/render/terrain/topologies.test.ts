import { ISLAND_TOPOLOGIES, fixedFromFloat, type RimCrumbleView } from '@shattersky/protocol';
import { MeshBasicNodeMaterial, type Mesh } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { IslandShape } from './island-shape.ts';
import {
  IslandTopologyLayer,
  buildRimCrumblesGeometry,
  buildTopologyGeometry,
  topologyMetrics,
} from './topologies.ts';

const SAMPLE_SHAPE: IslandShape = {
  centreX: 22,
  centreZ: 22,
  buildRadius: 17,
  rimRadius: 22,
  seed: 1009,
};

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

describe('buildTopologyGeometry', () => {
  it('returns null for plateau and deterministic valid SurfaceLibrary geometries for all non-plateau topologies', () => {
    expect(buildTopologyGeometry('plateau', SAMPLE_SHAPE, 44)).toBeNull();
    const required = ['position', 'normal', 'color', 'surface', 'paint'] as const;

    for (const topology of ISLAND_TOPOLOGIES) {
      if (topology === 'plateau') continue;
      const first = buildTopologyGeometry(topology, SAMPLE_SHAPE, 44);
      const second = buildTopologyGeometry(topology, SAMPLE_SHAPE, 44);
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      if (first === null || second === null) continue;

      const pos = first.getAttribute('position');
      expect(pos.count).toBeGreaterThan(100);
      expect(pos.array).toEqual(second.getAttribute('position').array);
      for (const attrName of required) {
        const attr = first.getAttribute(attrName);
        expect(attr).toBeDefined();
        expect(attr.count).toBe(pos.count);
      }
      for (const value of pos.array) {
        expect(Number.isFinite(value)).toBe(true);
      }
      first.dispose();
      second.dispose();
    }
  });

  it('computes topology metrics matching sim integer tile boundaries', () => {
    const twin = topologyMetrics('twinBridge', 44);
    expect(twin.half).toBe(22);
    expect(twin.bridgeOffset).toBe(8);

    const crater = topologyMetrics('craterRim', 44);
    expect(crater.pitRadius).toBe(5);
    expect(crater.trenchInner).toBe(12);
    expect(crater.trenchOuter).toBe(15);
    expect(crater.chokeHalfWidth).toBe(2);

    const terrace = topologyMetrics('terracedOverlook', 44);
    expect(terrace.cliffY).toBe(24);
    expect(terrace.rampOffset).toBe(6);
  });
});

describe('buildRimCrumblesGeometry and IslandTopologyLayer', () => {
  const sampleCrumbles: readonly RimCrumbleView[] = [
    {
      id: 101,
      island: 0,
      at: { x: fixedFromFloat(3), y: fixedFromFloat(22) },
      radius: fixedFromFloat(2.4),
      createdTick: 120,
    },
    {
      id: 102,
      island: 0,
      at: { x: fixedFromFloat(41), y: fixedFromFloat(22) },
      radius: fixedFromFloat(2.2),
      createdTick: 180,
    },
  ];

  it('builds deterministic cliff-fracture geometry for active rimCrumbles and null when empty', () => {
    expect(buildRimCrumblesGeometry([], SAMPLE_SHAPE)).toBeNull();

    const first = buildRimCrumblesGeometry(sampleCrumbles, SAMPLE_SHAPE);
    const second = buildRimCrumblesGeometry(sampleCrumbles, SAMPLE_SHAPE);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    if (first === null || second === null) return;

    const pos = first.getAttribute('position');
    expect(pos.count).toBeGreaterThan(100);
    expect(pos.array).toEqual(second.getAttribute('position').array);
    first.dispose();
    second.dispose();
  });

  it('syncs rimCrumbles lazily, initializes SurfaceLibrary userData, and disposes cleanly', () => {
    const { library, disposeCalls } = mockSurfaceLibrary();
    const layer = new IslandTopologyLayer('twinBridge', SAMPLE_SHAPE, 44, library);
    expect(layer.topology).toBe('twinBridge');
    expect(layer.drawCallCount).toBe(1);

    layer.syncCrumbles(sampleCrumbles);
    expect(layer.drawCallCount).toBe(2);

    const meshes: Mesh[] = [];
    layer.group.traverse((obj) => {
      if ('isMesh' in obj && obj.isMesh) meshes.push(obj as Mesh);
    });
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      expect(mesh.userData.damage).toBe(0);
      expect(mesh.userData.flash).toBe(0);
      expect(mesh.userData.weave).toBe(-1);
      expect(mesh.userData.tier).toBe(0);
      expect(mesh.userData.built).toBeGreaterThan(1000);
    }

    // Re-syncing identical crumbles is a no-op; clearing removes the crumble mesh cleanly.
    const crumbleBefore = meshes[1];
    layer.syncCrumbles(sampleCrumbles);
    expect(layer.group.children.includes(crumbleBefore!)).toBe(true);

    layer.syncCrumbles([]);
    expect(layer.drawCallCount).toBe(1);

    layer.dispose();
    expect(disposeCalls()).toBe(0);
  });
});
