import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three/webgpu';
import { planBackdrop, type Floating, type Home } from './backdrop-plan.ts';
import { FAR_DETAIL, buildBackdropGeometry, buildFarIsland, buildIslet } from './backdrop-shape.ts';

const HOME: Home = { centreX: 22, centreZ: 22, rimRadius: 22, seed: 8928 };
const PLACED = planBackdrop(HOME);

function triangles(shape: BufferGeometry): number {
  return (shape.getIndex()?.count ?? 0) / 3;
}

function one(kind: Floating['kind']): Floating {
  const found = PLACED.find((each) => each.kind === kind);
  if (found === undefined) throw new Error(`The far view has no ${kind}.`);
  return found;
}

describe('the shapes of the far view', () => {
  it('gives every point a place, a facing, a colour and its rise and fall', () => {
    const shape = buildBackdropGeometry(PLACED, FAR_DETAIL.full);
    const count = shape.getAttribute('position').count;
    expect(count).toBeGreaterThan(1000);
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['color', 3],
      ['afloat', 2],
    ] as const) {
      const attribute = shape.getAttribute(name);
      expect(attribute.count).toBe(count);
      expect(attribute.itemSize).toBe(size);
      expect((attribute.array as Float32Array).every((value) => Number.isFinite(value))).toBe(true);
    }
    // Colours are paint: never black holes, never brighter than white.
    const colours = shape.getAttribute('color').array as Float32Array;
    expect(colours.every((value) => value >= 0 && value <= 1)).toBe(true);
    // Every triangle names points that exist.
    const index = shape.getIndex();
    expect(index).not.toBeNull();
    expect((index?.array as Uint16Array | Uint32Array).every((point) => point < count)).toBe(true);
  });

  it('builds the same far view every time', () => {
    const first = buildBackdropGeometry(PLACED, FAR_DETAIL.full);
    const second = buildBackdropGeometry(PLACED, FAR_DETAIL.full);
    expect(first.getAttribute('position').array).toEqual(second.getAttribute('position').array);
    expect(first.getAttribute('color').array).toEqual(second.getAttribute('color').array);
  });

  it('stays light: a whole sky of islands for less than a tenth of the island you play on', () => {
    expect(triangles(buildBackdropGeometry(PLACED, FAR_DETAIL.full))).toBeLessThan(75_000);
    expect(triangles(buildBackdropGeometry(PLACED, FAR_DETAIL.reduced))).toBeLessThan(42_000);
  });

  it('floats each thing where the layout put it', () => {
    const shape = buildBackdropGeometry(PLACED, FAR_DETAIL.reduced);
    const position = shape.getAttribute('position');
    const afloat = shape.getAttribute('afloat');
    // Each point belongs to the thing whose rise and fall it carries.
    for (let i = 0; i < position.count; i += 7) {
      const owner = PLACED.find(
        (each) =>
          Math.abs(each.phase - afloat.getX(i)) < 1e-4 &&
          Math.abs(each.bob - afloat.getY(i)) < 1e-4,
      );
      expect(owner).toBeDefined();
      if (owner === undefined) continue;
      const out = Math.hypot(position.getX(i) - owner.x, position.getZ(i) - owner.z);
      // A lumpy boulder may bulge a little past the size it was planned at.
      expect(out).toBeLessThan(owner.radius * 1.35 + 1);
    }
  });

  it('makes a neighbour an island like yours: level ground at its own height, rock beneath', () => {
    const island = one('island');
    const [ground, rock, woods] = buildFarIsland(island, FAR_DETAIL.full);
    expect(ground).toBeDefined();
    expect(rock).toBeDefined();
    expect(woods).toBeDefined();
    if (ground === undefined || rock === undefined || woods === undefined) return;
    ground.computeBoundingBox();
    rock.computeBoundingBox();
    // Built with its top at height 0, to be lifted to where it floats.
    expect(ground.boundingBox?.max.y).toBeCloseTo(0, 5);
    expect(rock.boundingBox?.min.y ?? 0).toBeLessThan(-12);
    // The middle of the ground is meadow: more green than red or blue.
    const colour = ground.getAttribute('color');
    expect(colour.getY(0)).toBeGreaterThan(colour.getX(0));
    expect(colour.getY(0)).toBeGreaterThan(colour.getZ(0));
    expect(triangles(woods)).toBeGreaterThan(0);
  });

  it('makes an islet a clump of boulders that hangs down to a point, green on top', () => {
    const islet = one('islet');
    const shape = buildIslet(islet, FAR_DETAIL.full);
    const position = shape.getAttribute('position');
    const colour = shape.getAttribute('color');
    shape.computeBoundingBox();
    const box = shape.boundingBox;
    expect(box).not.toBeNull();
    // It hangs at least twice as far down as it reaches sideways.
    expect(box?.min.y ?? 0).toBeLessThan(-islet.radius * 2);
    // Its rock top is near height 0. A tree may stand higher.
    expect(box?.max.y ?? 0).toBeLessThan(5);
    // It is narrower at the bottom than at the top.
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < position.count; i++) {
      const out = Math.hypot(position.getX(i) - islet.x, position.getZ(i) - islet.z);
      if (position.getY(i) > -islet.radius * 0.6) top = Math.max(top, out);
      if (position.getY(i) < -islet.radius * 2) bottom = Math.max(bottom, out);
    }
    expect(bottom).toBeLessThan(top * 0.6);
    // Somewhere on top it is green.
    let green = false;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) < -islet.radius * 0.3) continue;
      if (colour.getY(i) > colour.getX(i) * 1.25 && colour.getY(i) > colour.getZ(i) * 1.5) {
        green = true;
      }
    }
    expect(green).toBe(true);
  });

  it('plans deterministic ambient sailing skyships clear of the home island with lightweight low-poly geometry', async () => {
    const { DataTexture } = await import('three/webgpu');
    const { Atmosphere } = await import('./atmosphere.ts');
    const { Backdrop, buildAmbientSkyshipGeometry, planAmbientSkyshipRoutes } =
      await import('./backdrop.ts');

    const routes = planAmbientSkyshipRoutes(HOME, PLACED);
    expect(routes.length).toBeGreaterThanOrEqual(2);
    expect(planAmbientSkyshipRoutes(HOME, PLACED)).toEqual(routes);

    const shipGeo = buildAmbientSkyshipGeometry();
    const pos = shipGeo.getAttribute('position');
    const sail = shipGeo.getAttribute('sailWeight');
    expect(pos.count).toBeGreaterThan(60);
    // Low-poly budget: under 350 triangles per ambient horizon ship.
    expect(pos.count / 3).toBeLessThan(350);
    expect(sail.count).toBe(pos.count);
    expect((sail.array as Float32Array).some((w) => w > 0.5)).toBe(true);
    expect((sail.array as Float32Array).some((w) => w < 0.5)).toBe(true);
    shipGeo.dispose();

    const noise = new DataTexture(new Uint8Array(4), 1, 1);
    const atmosphere = new Atmosphere();
    const backdrop = new Backdrop(HOME, FAR_DETAIL.reduced, noise, atmosphere);
    expect(backdrop.skyshipCount).toBe(routes.length);
    backdrop.update(12.5, false);
    backdrop.update(15.0, true);
    backdrop.dispose();
    noise.dispose();
  });
});
