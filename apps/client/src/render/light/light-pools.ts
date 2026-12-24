/**
 * Practical ground light pools beneath luminous structures and Boss Titans.
 *
 * Uses a single instanced quad mesh rendered with multiplicative blending
 * (`dst * (1 + rgb)`) and a Gaussian radial taper reaching exact `0` with
 * zero derivative at `r = 1.0`, so warm hearth light, Starheart radiance,
 * and arcane spires cast soft edge-free pools onto the meadow that survive
 * intact even on Low tier without bloom or GTAO.
 */
import type { DataIndex } from '@shattersky/data';
import type { WorldView } from '@shattersky/protocol';
import {
  attribute,
  clamp,
  exp,
  float,
  length,
  max,
  positionGeometry,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  Color,
  CustomBlending,
  DstColorFactor,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  type Node,
} from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { LAYER_FINE } from '../layers.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';

type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

const MAX_POOLS = 64;
const POOL_Y = 0.042;
const SIGMA = 0.42;
const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);

export interface PoolSpec {
  readonly colour: number;
  readonly radius: number;
  readonly strength: number;
}

/** Luminous structures that cast soft practical ground pools around their bases. */
const STRUCTURE_POOLS: Readonly<Record<string, PoolSpec>> = {
  starheart: { colour: 0x7fdfff, radius: 5.6, strength: 0.42 },
  paragonSanctum: { colour: 0xffd17a, radius: 3.4, strength: 0.28 },
  warHall: { colour: 0xffb35c, radius: 3.2, strength: 0.25 },
  invocationForge: { colour: 0x8cc8ff, radius: 3.1, strength: 0.3 },
  researchSpire: { colour: 0xa6b8ff, radius: 3.0, strength: 0.28 },
  aetherWell: { colour: 0x62d9f5, radius: 2.6, strength: 0.22 },
  aetherCistern: { colour: 0x62d9f5, radius: 2.5, strength: 0.2 },
  shardReliquary: { colour: 0xffcf75, radius: 2.8, strength: 0.26 },
  starOrrery: { colour: 0xffe49e, radius: 3.5, strength: 0.34 },
  sunlance: { colour: 0xffbf66, radius: 3.0, strength: 0.28 },
  prismTower: { colour: 0x80dcff, radius: 2.8, strength: 0.24 },
  wispLodge: { colour: 0x99ecff, radius: 2.4, strength: 0.22 },
};

const BOSS_POOL_COLOURS: Readonly<Record<string, number>> = {
  verdantWarden: 0x5ef09b,
  solarWyrm: 0xff9438,
  glacialSovereign: 0x8be2ff,
  tempestLeviathan: 0xb68cff,
};

/**
 * Clean-room multiplicative light-pool radial falloff (`r = distance / radius`).
 * Guarantees `f(0) = 1`, `f(r >= 1) = 0`, `df/dr = 0` at `r = 1`, and strictly
 * monotone decay with zero visible disc seam.
 */
export function lightPoolFalloff(r: number, sigma = SIGMA): number {
  if (!Number.isFinite(r) || r <= 0) return 1;
  if (r >= 1) return 0;
  const safeSigma = Math.max(0.05, sigma);
  const gauss = Math.exp(-(r * r) / (2 * safeSigma * safeSigma));
  const u = Math.max(0, Math.min(1, (r - 0.5) / 0.5));
  const taper = 1 - u * u * (3 - 2 * u);
  return gauss * taper;
}

const _colour = new Color();

export class LightPools {
  readonly mesh: Mesh;

  readonly #geometry: InstancedBufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  readonly #place: InstancedBufferAttribute;
  readonly #tint: InstancedBufferAttribute;
  #count = 0;

  constructor(atmosphere: Atmosphere) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    geometry.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#place = new InstancedBufferAttribute(new Float32Array(MAX_POOLS * 4), 4);
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_POOLS * 4), 4);
    this.#place.setUsage(DynamicDrawUsage);
    this.#tint.setUsage(DynamicDrawUsage);
    geometry.setAttribute('poolPlace', this.#place);
    geometry.setAttribute('poolTint', this.#tint);
    geometry.instanceCount = 0;
    this.#geometry = geometry;

    const material = new MeshBasicNodeMaterial();
    // Multiplicative additive-boost blend: dst * (1 + boost) preserves ground grain & shadows.
    material.transparent = true;
    material.depthWrite = false;
    material.fog = false;
    material.blending = CustomBlending;
    material.blendSrc = DstColorFactor;
    material.blendDst = OneFactor;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -3;
    material.polygonOffsetUnits = -3;

    const place: Vec4Node = attribute('poolPlace', 'vec4');
    const tint: Vec4Node = attribute('poolTint', 'vec4');
    const corner = positionGeometry.xz;

    material.positionNode = vec3(
      place.x.add(corner.x.mul(place.z)),
      place.w,
      place.y.add(corner.y.mul(place.z)),
    );

    const r = length(corner);
    const gauss = exp(
      r
        .mul(r)
        .negate()
        .div(float(2 * SIGMA * SIGMA)),
    );
    // Strictly ascending smoothstep(0.5, 1.0, r) inverted so slope is exactly 0 at r = 1.
    const taper = smoothstep(0.5, 1.0, r).oneMinus();
    const falloff = gauss.mul(taper).mul(smoothstep(0.99, 1.0, r).oneMinus());
    // Scales warmly as dusk/Starfall or darker biomes raise `atmosphere.glow`,
    // with a gentle hearth-candle breathing shimmer unique to each light anchor.
    const breath = sin(atmosphere.time.mul(2.1).add(place.x.mul(0.83)).add(place.y.mul(1.17)))
      .mul(0.08)
      .add(0.96);
    const glowBoost = clamp(atmosphere.glow.mul(0.85), 0.72, 1.9).mul(breath);
    const boost: Vec3Node = tint.rgb.mul(tint.a).mul(falloff).mul(glowBoost);
    material.colorNode = max(boost, vec3(0));
    material.opacityNode = float(1);
    this.#material = material;

    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'practical light pools';
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.userData.excludeFromGtao = true;
  }

  get count(): number {
    return this.#count;
  }

  /** Synchronizes ground light pools for all luminous structures, Boss Titans, and optional extra fixtures on `islandId`. */
  sync(
    world: WorldView,
    islandId: number,
    data: DataIndex,
    extraPools?: readonly {
      readonly x: number;
      readonly y?: number;
      readonly z: number;
      readonly colour: number;
      readonly radius: number;
      readonly strength: number;
    }[],
  ): void {
    let write = 0;

    for (const s of world.structures) {
      if (write >= MAX_POOLS) break;
      if (s.island !== islandId || s.state === 'destroyed' || s.hidden) continue;
      const spec = STRUCTURE_POOLS[s.type];
      if (spec === undefined) continue;
      const def = data.structure(s.type);
      const baseW = def?.footprint.w ?? 2;
      const baseH = def?.footprint.h ?? 2;
      const rotated = s.facing === 1 || s.facing === 3;
      const w = rotated ? baseH : baseW;
      const h = rotated ? baseW : baseH;
      const cx = s.tile.tx + w * 0.5;
      const cz = s.tile.ty + h * 0.5;
      const levelScale = 1 + Math.max(0, s.level - 1) * 0.09;
      _colour.setHex(spec.colour);
      this.#place.setXYZW(write, cx, cz, spec.radius * levelScale, POOL_Y);
      this.#tint.setXYZW(write, _colour.r, _colour.g, _colour.b, spec.strength * levelScale);
      write += 1;
    }

    if (world.bosses !== undefined) {
      for (const boss of world.bosses) {
        if (write >= MAX_POOLS) break;
        if (boss.island !== islandId || boss.defeated) continue;
        const hex = BOSS_POOL_COLOURS[boss.bossId] ?? 0xffd27a;
        const phaseScale = boss.phase === 3 ? 1.45 : boss.phase === 2 ? 1.2 : 1.0;
        _colour.setHex(hex);
        this.#place.setXYZW(
          write,
          toFloat(boss.pos.x),
          toFloat(boss.pos.y),
          4.8 * phaseScale,
          POOL_Y,
        );
        this.#tint.setXYZW(
          write,
          _colour.r,
          _colour.g,
          _colour.b,
          (boss.weakPointExposed ? 0.62 : 0.4) * phaseScale,
        );
        write += 1;
      }
    }

    if (extraPools !== undefined) {
      for (const extra of extraPools) {
        if (write >= MAX_POOLS) break;
        _colour.setHex(extra.colour);
        this.#place.setXYZW(write, extra.x, extra.z, extra.radius, extra.y ?? POOL_Y);
        this.#tint.setXYZW(write, _colour.r, _colour.g, _colour.b, extra.strength);
        write += 1;
      }
    }

    this.#count = write;
    this.#geometry.instanceCount = write;
    this.mesh.visible = write > 0;
    if (write > 0) {
      this.#place.needsUpdate = true;
      this.#tint.needsUpdate = true;
    }
  }

  clear(): void {
    this.#count = 0;
    this.#geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
