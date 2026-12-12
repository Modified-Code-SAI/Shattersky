import { BufferAttribute } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  HERO_CLIP_NAMES,
  TROOP_LOOKS,
  buildParagonRig,
  buildStandInRig,
  poseRigGeometry,
  prestigeFromRank,
  rigMake,
  type PrestigeTier,
  type Rig,
  type TroopLook,
} from './rig.ts';

const look = (id: string, height: number): TroopLook => {
  const own = TROOP_LOOKS[id];
  if (own === undefined) throw new Error(`no look for ${id}`);
  return { ...own, height };
};

const PARAGONS = [
  { id: 'vessaKirin', height: 1.25 },
  { id: 'isoldeWren', height: 1.3 },
  { id: 'solMaren', height: 1.4 },
] as const;

describe('the make of a troop, which decides whether troops share programs', () => {
  it('is the same for troops that differ only in height, build and weapon', () => {
    const kindling = buildStandInRig(look('kindling', 1.1));
    const cragback = buildStandInRig(look('cragback', 1.6));
    expect(rigMake(cragback)).toBe(rigMake(kindling));
  });

  it('differs when more bones pull on each point', () => {
    const one = buildStandInRig(look('glintshot', 1));
    const two: Rig = { ...one, influences: 2 };
    expect(rigMake(two)).not.toBe(rigMake(one));
  });

  it('differs when the shape carries another part', () => {
    const plain = buildStandInRig(look('glintshot', 1));
    const geometry = plain.geometry.clone();
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
    expect(rigMake({ ...plain, geometry })).not.toBe(rigMake(plain));
  });

  it('stays identical across all procedural Paragons and every prestige tier', () => {
    const baseMake = rigMake(buildStandInRig(look('kindling', 1.1)));
    const tiers: readonly PrestigeTier[] = [0, 1, 2];
    for (const { id, height } of PARAGONS) {
      for (const tier of tiers) {
        const rig = buildParagonRig(id, height, tier);
        expect(rigMake(rig), `${id} prestige ${tier}`).toBe(baseMake);
      }
    }
  });
});

describe('sculpted Paragon silhouettes, prestige flourishes, and hero clips', () => {
  it('sculpts enriched geometry with glowing and metallic accents for Vessa, Isolde, and Sol', () => {
    const basicCount = buildStandInRig(look('kindling', 1.1)).geometry.getAttribute(
      'position',
    ).count;
    for (const { id, height } of PARAGONS) {
      const rig = buildParagonRig(id, height);
      const pos = rig.geometry.getAttribute('position');
      const paint = rig.geometry.getAttribute('paint');
      expect(pos.count, `${id} vertex count`).toBeGreaterThan(basicCount * 3);

      let glowVertices = 0;
      let metalVertices = 0;
      for (let i = 0; i < paint.count; i++) {
        if (paint.getY(i) > 0.1) glowVertices += 1;
        if (paint.getZ(i) > 0.1) metalVertices += 1;
      }
      expect(glowVertices, `${id} glowing vertices`).toBeGreaterThan(0);
      expect(metalVertices, `${id} metallic vertices`).toBeGreaterThan(0);

      for (const clipName of HERO_CLIP_NAMES) {
        expect(rig.clips.has(clipName), `${id} has clip ${clipName}`).toBe(true);
      }
    }
  });

  it('adds progressive geometry flourishes across prestige tiers 0 < 1 < 2', () => {
    expect(prestigeFromRank(1)).toBe(0);
    expect(prestigeFromRank(7)).toBe(0);
    expect(prestigeFromRank(8)).toBe(1);
    expect(prestigeFromRank(9)).toBe(1);
    expect(prestigeFromRank(10)).toBe(2);

    for (const { id, height } of PARAGONS) {
      const base = buildParagonRig(id, height, 0).geometry.getAttribute('position').count;
      const gilded = buildParagonRig(id, height, 1).geometry.getAttribute('position').count;
      const starforged = buildParagonRig(id, height, 2).geometry.getAttribute('position').count;
      expect(gilded, `${id} Rank 8 > base`).toBeGreaterThan(base);
      expect(starforged, `${id} Rank 10 > Rank 8`).toBeGreaterThan(gilded);
    }
  });

  it('levitates Isolde Wren off the ground in idle and walk poses', () => {
    const isolde = buildParagonRig('isoldeWren', 1.3);
    const idleGeom = poseRigGeometry(isolde, 'idle', 250);
    const walkGeom = poseRigGeometry(isolde, 'walk', 180);
    expect(idleGeom.boundingBox?.min.y ?? 0).toBeGreaterThan(0.05);
    expect(walkGeom.boundingBox?.min.y ?? 0).toBeGreaterThan(0.05);
  });
});

describe('poseRigGeometry CPU skinning helper', () => {
  it('returns finite positions, unit normals, and preserved color/paint/surface attributes', () => {
    for (const { id, height } of PARAGONS) {
      const rig = buildParagonRig(id, height, 1);
      const posed = poseRigGeometry(rig, 'victory', 180);
      const pos = posed.getAttribute('position');
      const norm = posed.getAttribute('normal');
      const color = posed.getAttribute('color');
      const paint = posed.getAttribute('paint');
      const surface = posed.getAttribute('surface');

      expect(pos.count).toBe(rig.geometry.getAttribute('position').count);
      expect(norm.count).toBe(pos.count);
      expect(color.count).toBe(pos.count);
      expect(paint.count).toBe(pos.count);
      expect(surface.count).toBe(pos.count);
      expect(posed.boundingBox).not.toBeNull();
      expect(posed.boundingSphere).not.toBeNull();

      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
        expect(len).toBeCloseTo(1, 3);
      }
    }
  });

  it('produces distinct vertex positions across clips and timestamps', () => {
    const rig = buildParagonRig('vessaKirin', 1.25);
    const idle = poseRigGeometry(rig, 'idle', 0);
    const cast0 = poseRigGeometry(rig, 'cast0', 260);
    const victory = poseRigGeometry(rig, 'victory', 300);
    const cast1Early = poseRigGeometry(rig, 'cast1', 100);
    const cast1Peak = poseRigGeometry(rig, 'cast1', 520);

    const maxDelta = (a: BufferAttribute, b: BufferAttribute): number => {
      let max = 0;
      for (let i = 0; i < a.count; i++) {
        const d = Math.hypot(a.getX(i) - b.getX(i), a.getY(i) - b.getY(i), a.getZ(i) - b.getZ(i));
        if (d > max) max = d;
      }
      return max;
    };

    expect(
      maxDelta(
        idle.getAttribute('position') as BufferAttribute,
        cast0.getAttribute('position') as BufferAttribute,
      ),
    ).toBeGreaterThan(0.1);
    expect(
      maxDelta(
        idle.getAttribute('position') as BufferAttribute,
        victory.getAttribute('position') as BufferAttribute,
      ),
    ).toBeGreaterThan(0.1);
    expect(
      maxDelta(
        cast1Early.getAttribute('position') as BufferAttribute,
        cast1Peak.getAttribute('position') as BufferAttribute,
      ),
    ).toBeGreaterThan(0.1);
  });

  it('falls back cleanly to idle when asked for an unknown clip name', () => {
    const rig = buildParagonRig('solMaren', 1.4);
    const fallback = poseRigGeometry(rig, 'nonexistentClip', 0);
    const idle = poseRigGeometry(rig, 'idle', 0);
    const fa = fallback.getAttribute('position');
    const ia = idle.getAttribute('position');
    expect(fa.count).toBe(ia.count);
    for (let i = 0; i < fa.count; i++) {
      expect(fa.getX(i)).toBeCloseTo(ia.getX(i), 5);
      expect(fa.getY(i)).toBeCloseTo(ia.getY(i), 5);
      expect(fa.getZ(i)).toBeCloseTo(ia.getZ(i), 5);
    }
  });

  it('supports 2-bone weighted blending cleanly when influences === 2', () => {
    const base = buildParagonRig('solMaren', 1.4);
    const geometry = base.geometry.clone();
    const skin = geometry.getAttribute('skin');
    for (let i = 0; i < skin.count; i++) {
      // Blend 60% primary bone with 40% hips bone (0).
      skin.setXYZW(i, skin.getX(i), 0, 0.6, 0.4);
    }
    const twoBone: Rig = { ...base, geometry, influences: 2 };
    const single = poseRigGeometry(base, 'victory', 150);
    const blended = poseRigGeometry(twoBone, 'victory', 150);
    const sp = single.getAttribute('position');
    const bp = blended.getAttribute('position');
    let diff = 0;
    for (let i = 0; i < sp.count; i++) {
      diff = Math.max(
        diff,
        Math.hypot(sp.getX(i) - bp.getX(i), sp.getY(i) - bp.getY(i), sp.getZ(i) - bp.getZ(i)),
      );
    }
    expect(diff).toBeGreaterThan(0.05);
  });
});
