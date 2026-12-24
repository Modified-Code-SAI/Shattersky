/**
 * Sacred Starheart Astrolabe Halo: a single-draw-call gilded orbital ring &
 * 6 levitating starshard diamond motes crowning the living Starheart on the
 * active island.
 *
 * Scales gently with Ascension Tier (I–V) and shifts diegetically from serene
 * celestial cyan-gold to blazing crimson-amber when Starheart integrity falls
 * below 40%, giving instant 3D battlefield readability on every quality tier.
 */
import type { DataIndex } from '@shattersky/data';
import type { WorldView } from '@shattersky/protocol';
import { attribute, float, mix, positionGeometry, sin, uniform, vec3 } from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';

type Vec3Node = Node<'vec3'>;

const RING_SEGMENTS = 32;
const MOTE_COUNT = 6;

const _color = new Color();

/**
 * Pure geometry builder for the Starheart Astrolabe Halo:
 * - Thin gilded outer orbital band (`r = 1.68..1.80`)
 * - Subtle canted inner astrolabe ring (`r = 1.15..1.24`, tilted 14°)
 * - 6 faceted starshard diamond motes evenly distributed around `r = 1.88`
 *
 * Returns a single merged `BufferGeometry` carrying `position` and linear `color`.
 */
export function buildStarheartHaloGeometry(): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];

  const pushTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    hex: number,
  ): void => {
    _color.setHex(hex);
    for (const pt of [a, b, c]) {
      positions.push(pt[0], pt[1], pt[2]);
      colours.push(_color.r, _color.g, _color.b);
    }
  };

  const addFlatRing = (rIn: number, rOut: number, tiltRad: number, hex: number): void => {
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);
    const pt = (r: number, a: number): readonly [number, number, number] => {
      const x = Math.cos(a) * r;
      const z0 = Math.sin(a) * r;
      return [x, z0 * sinT, z0 * cosT];
    };
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a0 = (i / RING_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / RING_SEGMENTS) * Math.PI * 2;
      const i0 = pt(rIn, a0);
      const o0 = pt(rOut, a0);
      const o1 = pt(rOut, a1);
      const i1 = pt(rIn, a1);
      pushTri(i0, o0, o1, hex);
      pushTri(i0, o1, i1, hex);
    }
  };

  // Outer gilded Astrolabe ring + inner canted Aether compass ring.
  addFlatRing(1.66, 1.78, 0, 0xf6cf74);
  addFlatRing(1.14, 1.23, 0.24, 0x74e5ff);

  // 6 floating diamond starshard motes orbiting outside the golden ring.
  for (let m = 0; m < MOTE_COUNT; m++) {
    const a = (m / MOTE_COUNT) * Math.PI * 2;
    const cx = Math.cos(a) * 1.92;
    const cz = Math.sin(a) * 1.92;
    const cy = m % 2 === 0 ? 0.16 : -0.12;
    const rx = 0.085;
    const ry = 0.19;
    const hex = m % 2 === 0 ? 0xa8f3ff : 0xffe49c;
    const top: readonly [number, number, number] = [cx, cy + ry, cz];
    const bot: readonly [number, number, number] = [cx, cy - ry, cz];
    const p0: readonly [number, number, number] = [cx + rx, cy, cz];
    const p1: readonly [number, number, number] = [cx, cy, cz + rx];
    const p2: readonly [number, number, number] = [cx - rx, cy, cz];
    const p3: readonly [number, number, number] = [cx, cy, cz - rx];
    pushTri(top, p0, p1, hex);
    pushTri(top, p1, p2, hex);
    pushTri(top, p2, p3, hex);
    pushTri(top, p3, p0, hex);
    pushTri(bot, p1, p0, hex);
    pushTri(bot, p2, p1, hex);
    pushTri(bot, p3, p2, hex);
    pushTri(bot, p0, p3, hex);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Computes diegetic danger scalar (0 = healthy >=50% HP, 1 = critical <=15% HP). */
export function starheartDangerRatio(hp: number, maxHp: number): number {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return 0;
  const share = Math.max(0, Math.min(1, hp / maxHp));
  if (share >= 0.5) return 0;
  if (share <= 0.15) return 1;
  return (0.5 - share) / 0.35;
}

export class StarheartHalo {
  readonly mesh: Mesh;

  readonly #geometry: BufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  readonly #time = uniform(0);
  readonly #danger = uniform(0);

  constructor() {
    this.#geometry = buildStarheartHaloGeometry();
    this.#material = new MeshBasicNodeMaterial();
    this.#material.transparent = true;
    this.#material.depthWrite = false;
    this.#material.fog = false;
    this.#material.side = DoubleSide;
    this.#material.blending = AdditiveBlending;

    const vertCol: Vec3Node = attribute('color', 'vec3');
    const pulse = sin(this.#time.mul(2.4).add(positionGeometry.x.mul(1.6)))
      .mul(0.16)
      .add(0.84);
    const dangerTint = vec3(1.15, 0.32, 0.14);
    const tint = mix(vertCol, dangerTint, this.#danger.mul(0.78));
    this.#material.colorNode = tint.mul(pulse).mul(0.88);
    this.#material.opacityNode = mix(float(0.62), float(0.85), this.#danger);

    this.mesh = new Mesh(this.#geometry, this.#material);
    this.mesh.name = 'starheart astrolabe halo';
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.userData.excludeFromGtao = true;
  }

  /** Syncs halo position, tier scale, rotation, and HP danger state to the active island's Starheart. */
  sync(
    world: WorldView,
    islandId: number,
    data: DataIndex,
    time: number,
    reducedMotion = false,
  ): void {
    const heart = world.structures.find(
      (s) =>
        s.island === islandId && s.type === 'starheart' && s.state !== 'destroyed' && !s.hidden,
    );
    if (heart === undefined) {
      this.mesh.visible = false;
      return;
    }

    const def = data.structure('starheart');
    const w = def?.footprint.w ?? 3;
    const h = def?.footprint.h ?? 3;
    const cx = heart.tile.tx + w * 0.5;
    const cz = heart.tile.ty + h * 0.5;
    const tierScale = 0.92 + Math.max(0, Math.min(4, heart.level - 1)) * 0.1;
    const safeTime = Number.isFinite(time) ? time : 0;
    const bob = reducedMotion ? 0 : Math.sin(safeTime * 1.45) * 0.16;

    this.mesh.visible = true;
    this.mesh.position.set(cx, 4.35 + (heart.level - 1) * 0.22 + bob, cz);
    this.mesh.scale.setScalar(tierScale);
    this.mesh.rotation.y = reducedMotion ? 0.35 : safeTime * 0.42;
    this.#time.value = reducedMotion ? 0 : safeTime;
    this.#danger.value = starheartDangerRatio(heart.hp, heart.maxHp);
  }

  clear(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
