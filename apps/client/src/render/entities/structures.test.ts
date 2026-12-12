import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { StructureView, WorldView } from '@shattersky/protocol';
import { MeshStandardNodeMaterial, Ray, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { ModelLibrary } from '../assets/models.ts';
import type { Particles } from '../fx/particles.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import { StructureLayer } from './structures.ts';

const data = indexGameData(GAME_DATA);

/** No models loaded, so every building is drawn as its stand-in. */
const NO_MODELS: ModelLibrary = {
  structure: () => null,
  wall: null,
  rig: () => null,
  terrain: () => null,
  terrainNames: () => [],
  summary: () => ({ structures: [], wall: false, troops: [], scenery: [] }),
  dispose: () => undefined,
};

/** One plain material for everything: these tests look at where things are, not how they look. */
function plainSurfaces(): SurfaceLibrary {
  const material = new MeshStandardNodeMaterial();
  return { material: () => material } as unknown as SurfaceLibrary;
}

/** A finished structure of seat 0 on island 0, with whatever is different about it. */
function structure(change: Partial<StructureView>): StructureView {
  return {
    id: 5,
    type: 'warHall',
    owner: 0,
    island: 0,
    tile: { tx: 10, ty: 10 },
    facing: 0,
    level: 1,
    hp: 100,
    maxHp: 100,
    state: 'active',
    stateEndsTick: null,
    hidden: false,
    target: null,
    mode: null,
    focus: 0,
    ...change,
  };
}

/** A world holding only these structures. The layer reads nothing else of it here. */
function world(structures: readonly StructureView[]): WorldView {
  return { tick: 100, players: [], units: [], structures } as unknown as WorldView;
}

/** A ray straight down onto a spot of the ground, in tiles. */
function downOnto(x: number, z: number): Ray {
  return new Ray(new Vector3(x, 30, z), new Vector3(0, -1, 0));
}

describe('a structure that is moved', () => {
  it('is drawn on its new ground, and no longer on its old', () => {
    const layer = new StructureLayer(data, plainSurfaces(), NO_MODELS, 0);
    const hall = data.structure('warHall');
    if (hall === undefined) throw new Error('The game data has no War Hall.');
    const size = hall.footprint.w;

    layer.sync(world([structure({})]), 0.05, 0);
    const model = layer.group.children.find((child) => child.name === 'warHall');
    expect(model?.position.x).toBe(10 + size / 2);
    expect(model?.position.z).toBe(10 + size / 2);
    expect(layer.pick(downOnto(10 + size / 2, 10 + size / 2))?.id).toBe(5);

    // Its Warden drags it east and turns it a quarter.
    layer.sync(world([structure({ tile: { tx: 20, ty: 14 }, facing: 1 })]), 0.05, 0.05);
    expect(model?.position.x).toBe(20 + size / 2);
    expect(model?.position.z).toBe(14 + size / 2);
    expect(model?.rotation.y).toBeCloseTo(0);
    // The same model is used, so nothing is left behind at the old spot.
    expect(layer.group.children.filter((child) => child.name === 'warHall')).toHaveLength(1);
    expect(layer.pick(downOnto(10 + size / 2, 10 + size / 2))).toBeNull();
    expect(layer.pick(downOnto(20 + size / 2, 14 + size / 2))?.id).toBe(5);

    // Effects aimed at it find it where it now stands.
    const at = new Vector3();
    expect(layer.centreOf(5, at)?.x).toBe(20 + size / 2);
    expect(layer.sizeOf(5, at)).toMatchObject({ width: size, depth: size });
    expect(at.z).toBe(14 + size / 2);
  });

  it('tells the rubble it bounces off somewhere else', () => {
    const layer = new StructureLayer(data, plainSurfaces(), NO_MODELS, 0);
    layer.sync(world([structure({})]), 0.05, 0);
    const before = layer.standingRevision;
    expect(layer.standing[0]?.x).toBeLessThan(15);

    layer.sync(world([structure({ tile: { tx: 20, ty: 14 } })]), 0.05, 0.05);
    expect(layer.standingRevision).toBeGreaterThan(before);
    expect(layer.standing[0]?.x).toBeGreaterThan(20);
  });

  it('moves a piece of wall too', () => {
    const layer = new StructureLayer(data, plainSurfaces(), NO_MODELS, 0);
    const piece = (tx: number): StructureView =>
      structure({ id: 9, type: 'wall', tile: { tx, ty: 12 } });
    layer.sync(world([piece(8)]), 0.05, 0);
    expect(layer.pick(downOnto(8.5, 12.5))?.id).toBe(9);

    layer.sync(world([piece(16)]), 0.05, 0.05);
    expect(layer.pick(downOnto(8.5, 12.5))).toBeNull();
    expect(layer.pick(downOnto(16.5, 12.5))?.id).toBe(9);
    const posts = layer.group.children.find((child) => child.name === 'wall posts');
    expect(posts?.visible).toBe(true);
  });
});

describe('ambient structure effects', () => {
  it('emits smoke and embers on damaged buildings and starlight motes around an intact Starheart', () => {
    const lights: unknown[] = [];
    const dusts: unknown[] = [];
    const particles = {
      count: 0,
      random: () => 0.2,
      light: (spawn: unknown) => lights.push(spawn),
      dust: (spawn: unknown) => dusts.push(spawn),
    };
    const layer = new StructureLayer(
      data,
      plainSurfaces(),
      NO_MODELS,
      0,
      particles as unknown as Particles,
    );

    // Critically damaged War Hall emits both smoke (dust) and glowing embers (light).
    layer.sync(world([structure({ id: 10, hp: 20, maxHp: 100 })]), 0.3, 1);
    expect(dusts.length).toBeGreaterThan(0);
    expect(lights.length).toBeGreaterThan(0);

    // Intact Starheart emits soft ambient crystal motes (light) without smoke.
    lights.length = 0;
    dusts.length = 0;
    layer.sync(world([structure({ id: 11, type: 'starheart', hp: 1000, maxHp: 1000 })]), 0.5, 2);
    expect(dusts.length).toBe(0);
    expect(lights.length).toBeGreaterThan(0);
  });

  it('syncs progressive userData.damage across healthy, damaged, ruined, and rebuilt states', () => {
    const layer = new StructureLayer(data, plainSurfaces(), NO_MODELS, 0);
    const readDamage = (): { body: number; rubble: number } => {
      const root = layer.group.children.find((child) => child.name === 'warHall');
      if (root === undefined) throw new Error('Expected warHall group.');
      const body = root.children[0];
      const rubble = root.children[1];
      return {
        body: Number(body?.userData.damage ?? -1),
        rubble: Number(rubble?.userData.damage ?? -1),
      };
    };

    // Healthy building starts at damage = 0.
    layer.sync(world([structure({ id: 20, hp: 100, maxHp: 100 })]), 0.05, 0);
    expect(readDamage().body).toBeCloseTo(0, 6);

    // 50% HP -> damage = 0.50.
    layer.sync(world([structure({ id: 20, hp: 50, maxHp: 100 })]), 0.05, 0.1);
    expect(readDamage().body).toBeCloseTo(0.5, 6);

    // 25% HP -> damage = 0.75 (activates ember crevices in SurfaceLibrary).
    layer.sync(world([structure({ id: 20, hp: 25, maxHp: 100 })]), 0.05, 0.2);
    expect(readDamage().body).toBeCloseTo(0.75, 6);

    // Destroyed ruin -> damage = 1 on body, 0.9 on rubble.
    layer.sync(world([structure({ id: 20, hp: 0, maxHp: 100, state: 'destroyed' })]), 0.05, 0.3);
    expect(readDamage().body).toBeCloseTo(1, 6);
    expect(readDamage().rubble).toBeCloseTo(0.9, 6);

    // Rebuilding resets damage cleanly to 0.
    layer.sync(world([structure({ id: 20, hp: 30, maxHp: 100, state: 'building' })]), 0.05, 0.4);
    expect(readDamage().body).toBe(0);
  });

  it('emits only smoke between 25% and 50% HP and suppresses all ambient particles when ambientScale is 0', () => {
    const lights: unknown[] = [];
    const dusts: unknown[] = [];
    const particles = {
      count: 0,
      capacity: 1408,
      random: () => 0.2,
      light: (spawn: unknown) => lights.push(spawn),
      dust: (spawn: unknown) => dusts.push(spawn),
    };
    const layer = new StructureLayer(
      data,
      plainSurfaces(),
      NO_MODELS,
      0,
      particles as unknown as Particles,
    );

    // At 60% HP: neither smoke nor embers emit.
    layer.sync(world([structure({ id: 30, hp: 60, maxHp: 100 })]), 0.6, 1);
    expect(dusts).toHaveLength(0);
    expect(lights).toHaveLength(0);

    // At 40% HP (<50%, >=25%): dark smoke emits without critical fire embers.
    layer.sync(world([structure({ id: 30, hp: 40, maxHp: 100 })]), 0.6, 2);
    expect(dusts.length).toBeGreaterThan(0);
    expect(lights).toHaveLength(0);

    // Suppressing ambientScale silences all damage particles cleanly (software / reduced-motion).
    dusts.length = 0;
    lights.length = 0;
    layer.setAmbientScale(0);
    expect(layer.ambientScale).toBe(0);
    layer.sync(world([structure({ id: 30, hp: 10, maxHp: 100 })]), 0.8, 3);
    expect(dusts).toHaveLength(0);
    expect(lights).toHaveLength(0);
  });
});
