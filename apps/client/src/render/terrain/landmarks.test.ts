import { type Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { BIOME_IDS } from '../biomes.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import {
  brookCourse,
  brookHalfWidth,
  brookSide,
  edgeRadius,
  landHeight,
  type IslandShape,
} from './island-shape.ts';
import {
  BiomeLandmarks,
  LANDMARK_MIN_BEYOND,
  buildBiomeLandmarkGeometries,
  landmarkLightPools,
  planLandmarks,
} from './landmarks.ts';
import { scatterShoulders } from './woods-shape.ts';

function sampleIsland(id: number, rimRadius = 22): IslandShape {
  return {
    centreX: 22,
    centreZ: 22,
    buildRadius: rimRadius - 5,
    rimRadius,
    seed: 1009 + id * 7919,
  };
}

function mockSurfaceLibrary(): {
  readonly library: SurfaceLibrary;
  readonly material: MeshBasicNodeMaterial;
  readonly disposeCalls: () => number;
} {
  const material = new MeshBasicNodeMaterial();
  const spy = vi.spyOn(material, 'dispose');
  const library = {
    material: () => material,
  } as unknown as SurfaceLibrary;
  return { library, material, disposeCalls: () => spy.mock.calls.length };
}

describe('planLandmarks', () => {
  it('places 3 to 6 deterministic scenic anchors strictly on outer shoulders across island seeds', () => {
    for (let id = 0; id < 12; id++) {
      const shape = sampleIsland(id);
      const scatter = scatterShoulders(shape);
      const anchors = planLandmarks(shape, scatter);

      expect(anchors.length).toBeGreaterThanOrEqual(3);
      expect(anchors.length).toBeLessThanOrEqual(6);

      // Deterministic across repeated calls.
      expect(planLandmarks(shape, scatter)).toEqual(anchors);

      const course = brookCourse(shape);
      for (const anchor of anchors) {
        const dx = anchor.x - shape.centreX;
        const dz = anchor.z - shape.centreZ;
        const radius = Math.hypot(dx, dz);
        const beyond = radius - shape.rimRadius;
        const angle = Math.atan2(dz, dx);
        const edge = edgeRadius(shape, angle);

        // Strictly outside playable build & landing rings (r >= rimRadius + 2.0).
        expect(beyond).toBeGreaterThanOrEqual(LANDMARK_MIN_BEYOND - 1e-4);
        expect(radius).toBeGreaterThanOrEqual(shape.rimRadius + 2.0);
        // Comfortably inside the outer cliff edge.
        expect(radius).toBeLessThanOrEqual(edge - 0.8);

        // Grounded cleanly on the sloped shoulder surface.
        expect(anchor.y).toBeCloseTo(landHeight(shape, anchor.x, anchor.z) - 0.08, 5);

        // Clear of the brook water corridor.
        if (course !== null && beyond >= course.from - 1.0) {
          const side = Math.abs(brookSide(shape, angle, beyond));
          const half = brookHalfWidth(course, Math.max(beyond, course.from + 0.3));
          expect(side).toBeGreaterThanOrEqual(half + 1.5);
        }

        // Clear of tree trunks and boulder centres.
        for (const tree of scatter.trees) {
          expect(Math.hypot(anchor.x - tree.x, anchor.z - tree.z)).toBeGreaterThanOrEqual(0.8);
        }
        for (const boulder of scatter.boulders) {
          expect(Math.hypot(anchor.x - boulder.x, anchor.z - boulder.z)).toBeGreaterThanOrEqual(
            boulder.size + 0.3,
          );
        }
      }
    }
  });

  it('respects rim clearance on varied island sizes', () => {
    for (const rimRadius of [16, 22, 28]) {
      const shape = sampleIsland(3, rimRadius);
      const scatter = scatterShoulders(shape);
      const anchors = planLandmarks(shape, scatter);
      expect(anchors.length).toBeGreaterThanOrEqual(3);
      for (const anchor of anchors) {
        const radius = Math.hypot(anchor.x - shape.centreX, anchor.z - shape.centreZ);
        expect(radius).toBeGreaterThanOrEqual(rimRadius + 2.0);
      }
    }
  });
});

describe('buildBiomeLandmarkGeometries and BiomeLandmarks', () => {
  it('builds valid non-empty SurfaceLibrary geometries for all 4 biomes in <= 2 draw calls', () => {
    const shape = sampleIsland(1);
    const scatter = scatterShoulders(shape);
    const anchors = planLandmarks(shape, scatter);
    const required = ['position', 'normal', 'color', 'surface', 'paint'] as const;

    for (const biome of BIOME_IDS) {
      const built = buildBiomeLandmarkGeometries(biome, anchors);
      expect(built.staticGeometry).not.toBeNull();
      expect(built.animatedGeometry).not.toBeNull();

      for (const geometry of [built.staticGeometry, built.animatedGeometry]) {
        expect(geometry).not.toBeNull();
        if (geometry === null) continue;
        const pos = geometry.getAttribute('position');
        expect(pos.count).toBeGreaterThan(0);
        for (const name of required) {
          const attr = geometry.getAttribute(name);
          expect(attr).toBeDefined();
          expect(attr.count).toBe(pos.count);
        }
        for (const v of pos.array) {
          expect(Number.isFinite(v)).toBe(true);
        }
        geometry.dispose();
      }
    }
  });

  it('initializes userData.damage = 0, animates all biomes, and disposes cleanly without touching shared material', () => {
    const shape = sampleIsland(2);
    const scatter = scatterShoulders(shape);
    const { library, disposeCalls } = mockSurfaceLibrary();
    const landmarks = new BiomeLandmarks(shape, scatter, library);

    for (const biome of BIOME_IDS) {
      landmarks.setBiome(biome);
      expect(landmarks.biome).toBe(biome);
      expect(landmarks.drawCallCount).toBeGreaterThanOrEqual(1);
      expect(landmarks.drawCallCount).toBeLessThanOrEqual(2);

      // Every mesh using SurfaceLibrary object space must initialize userData.damage = 0.
      const meshes: Mesh[] = [];
      landmarks.group.traverse((obj) => {
        if ('isMesh' in obj && obj.isMesh) meshes.push(obj as Mesh);
      });
      expect(meshes.length).toBeGreaterThan(0);
      for (const mesh of meshes) {
        expect(mesh.userData.damage).toBe(0);
        expect(mesh.userData.flash).toBeTypeOf('number');
        expect(mesh.userData.built).toBeGreaterThan(1000);
        expect(mesh.userData.weave).toBe(-1);
        expect(mesh.userData.tier).toBe(0);
      }

      landmarks.update(0.1, 1.5, biome === 'stormpeak' ? 0.85 : 0);
    }

    // Stormpeak animated pylon tips respond to lightning flash boost.
    landmarks.setBiome('stormpeak');
    landmarks.update(0.05, 2.0, 0.9);
    let stormAnimated: Mesh | undefined;
    landmarks.group.traverse((obj) => {
      if (obj.name === 'landmarks:stormpeak:animated') stormAnimated = obj as Mesh;
    });
    expect(stormAnimated).toBeDefined();
    expect(stormAnimated?.userData.flash).toBeGreaterThan(0.8);

    // Highmeadow windmill sails rotate over time.
    landmarks.setBiome('highmeadow');
    let windmillSails: Mesh | undefined;
    landmarks.group.traverse((obj) => {
      if (obj.name === 'landmarks:highmeadow:animated') windmillSails = obj as Mesh;
    });
    expect(windmillSails).toBeDefined();
    const beforeSpin = windmillSails?.rotation.z ?? 0;
    landmarks.update(0.5, 2.5, 0);
    expect(windmillSails?.rotation.z).toBeGreaterThan(beforeSpin);

    landmarks.dispose();
    expect(landmarks.drawCallCount).toBe(0);
    expect(disposeCalls()).toBe(0);
  });

  it('guards update against NaN seconds/time and negative or NaN stormFlashBoost', () => {
    const shape = sampleIsland(2);
    const scatter = scatterShoulders(shape);
    const { library } = mockSurfaceLibrary();
    const landmarks = new BiomeLandmarks(shape, scatter, library);

    // Highmeadow windmill spin ignores NaN / non-positive seconds.
    landmarks.setBiome('highmeadow');
    let windmillSails: Mesh | undefined;
    landmarks.group.traverse((obj) => {
      if (obj.name === 'landmarks:highmeadow:animated') windmillSails = obj as Mesh;
    });
    expect(windmillSails).toBeDefined();
    landmarks.update(0.5, 1.0, 0);
    const validSpin = windmillSails?.rotation.z ?? 0;
    expect(validSpin).toBeGreaterThan(0);

    landmarks.update(Number.NaN, Number.NaN, 0);
    expect(windmillSails?.rotation.z).toBe(validSpin);
    landmarks.update(-1, 2.0, 0);
    expect(windmillSails?.rotation.z).toBe(validSpin);

    // Stormpeak flash stays finite and strictly within [0, 1] for negative / NaN boosts.
    landmarks.setBiome('stormpeak');
    let stormAnimated: Mesh | undefined;
    landmarks.group.traverse((obj) => {
      if (obj.name === 'landmarks:stormpeak:animated') stormAnimated = obj as Mesh;
    });
    expect(stormAnimated).toBeDefined();

    landmarks.update(0.05, 1.0, -5);
    const negFlash = stormAnimated?.userData.flash as number;
    expect(Number.isFinite(negFlash)).toBe(true);
    expect(negFlash).toBeGreaterThanOrEqual(0);
    expect(negFlash).toBeLessThanOrEqual(1);

    landmarks.update(0.05, Number.NaN, Number.NaN);
    const nanFlash = stormAnimated?.userData.flash as number;
    expect(Number.isFinite(nanFlash)).toBe(true);
    expect(nanFlash).toBeGreaterThanOrEqual(0);
    expect(nanFlash).toBeLessThanOrEqual(1);

    landmarks.dispose();
  });

  it('embeds Sky-Faction ruins and heraldic banners matching SKY_FACTIONS for all 4 biomes', async () => {
    const { SKY_FACTIONS } = await import('@shattersky/data');
    const { factionHeraldryForBiome } = await import('./landmarks.ts');
    for (const biome of BIOME_IDS) {
      const expected = SKY_FACTIONS.find((f) => f.biome === biome);
      expect(expected).toBeDefined();
      const resolved = factionHeraldryForBiome(biome);
      expect(resolved.faction.id).toBe(expected?.id);
      expect(resolved.hex).toBe(Number.parseInt((expected?.heraldryHex ?? '#000000').slice(1), 16));
    }
  });

  it('produces biome-tinted elevated practical light pools for every outer-shoulder landmark', () => {
    const shape = sampleIsland(2);
    const scatter = scatterShoulders(shape);
    const anchors = planLandmarks(shape, scatter);
    for (const biome of BIOME_IDS) {
      const pools = landmarkLightPools(biome, anchors);
      expect(pools).toHaveLength(anchors.length);
      for (let i = 0; i < pools.length; i++) {
        expect(pools[i]?.x).toBe(anchors[i]?.x);
        expect(pools[i]?.z).toBe(anchors[i]?.z);
        expect(pools[i]?.y).toBeGreaterThan(anchors[i]!.y);
        expect(pools[i]?.radius).toBeGreaterThan(2);
        expect(pools[i]?.strength).toBeGreaterThan(0.15);
      }
    }
  });
});
