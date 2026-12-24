/**
 * Floating Perimeter Sky-Shards: a single-draw-call halo of 12 sculpted
 * levitating rock fragments with glowing underside Aether/Magma crystal cores
 * drifting gracefully beyond the main island's cliff edge.
 *
 * Strictly positioned outside `edgeRadius + 3.8` tiles at stepped sub-rim
 * elevations so playable tiles, landing rings, landmarks, and banners remain
 * 100% unobstructed while dramatically enriching the floating sky-island
 * silhouette against the cloud sea.
 */
import {
  abs,
  attribute,
  clamp,
  dot,
  float,
  max,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
} from 'three/webgpu';
import { seededRandom } from '../noise.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import { edgeRadius, type IslandShape } from './island-shape.ts';
import { PALETTE_UNIFORMS } from './palette.ts';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

export interface SkyShardPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly radius: number;
  readonly width: number;
  readonly depth: number;
  readonly phase: number;
  readonly amp: number;
}

export const SHARD_UNIFORMS = {
  motionActive: uniform(1),
} as const;

export function setSkyShardReducedMotion(reducedMotion: boolean): void {
  SHARD_UNIFORMS.motionActive.value = reducedMotion ? 0 : 1;
}

/** Deterministically plans 12 hovering cliff-side sky-shards outside the island perimeter. */
export function planSkyShards(shape: IslandShape): SkyShardPlacement[] {
  const random = seededRandom(shape.seed + 9277);
  const count = 12;
  const placements: SkyShardPlacement[] = [];
  for (let i = 0; i < count; i += 1) {
    const baseAngle = (i / count) * Math.PI * 2;
    const angle = baseAngle + (random() - 0.5) * 0.32;
    const edge = edgeRadius(shape, angle);
    const gap = 3.8 + random() * 5.2;
    const r = edge + gap;
    const x = shape.centreX + Math.cos(angle) * r;
    const z = shape.centreZ + Math.sin(angle) * r;
    // Hover slightly below the island rim so shards frame the cliff silhouette without occluding gameplay.
    const y = -(1.4 + random() * 3.8);
    const width = 0.72 + random() * 0.92;
    const depth = 1.35 + random() * 1.45;
    placements.push({
      x,
      y,
      z,
      angle,
      radius: r,
      width,
      depth,
      phase: random() * Math.PI * 2,
      amp: 0.24 + random() * 0.28,
    });
  }
  return placements;
}

/**
 * Builds a single merged faceted geometry for all floating sky-shards.
 * Vertex `color` encodes `(stoneShade, topCapMask, crystalCoreMask)`.
 * Vertex `aShardMotion` encodes `(phase, amplitude, speed)`.
 */
function buildSkyShardsGeometry(
  placements: readonly SkyShardPlacement[],
  seed: number,
): BufferGeometry {
  const random = seededRandom(seed + 4123);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const motions: number[] = [];

  const pushTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    colA: readonly [number, number, number],
    colB: readonly [number, number, number],
    colC: readonly [number, number, number],
    motion: readonly [number, number, number],
  ): void => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    const verts = [a, b, c] as const;
    const cols = [colA, colB, colC] as const;
    for (let i = 0; i < 3; i += 1) {
      const p = verts[i]!;
      const col = cols[i]!;
      positions.push(p[0], p[1], p[2]);
      normals.push(nx, ny, nz);
      colors.push(col[0], col[1], col[2]);
      motions.push(motion[0], motion[1], motion[2]);
    }
  };

  for (const s of placements) {
    const sides = 6;
    const speed = 0.85 + random() * 0.45;
    const motion: readonly [number, number, number] = [s.phase, s.amp, speed];
    const rot = random() * Math.PI * 2;

    const topCenter: readonly [number, number, number] = [s.x, s.y + s.depth * 0.14, s.z];
    const midRing: (readonly [number, number, number])[] = [];
    const lowRing: (readonly [number, number, number])[] = [];
    const crystalTip: readonly [number, number, number] = [s.x, s.y - s.depth * 1.15, s.z];

    for (let i = 0; i < sides; i += 1) {
      const a = rot + (i / sides) * Math.PI * 2;
      const jitter = 0.78 + random() * 0.42;
      const rMid = s.width * jitter;
      const rLow = s.width * 0.42 * (0.8 + random() * 0.35);
      midRing.push([
        s.x + Math.cos(a) * rMid,
        s.y + (random() - 0.5) * 0.18,
        s.z + Math.sin(a) * rMid,
      ]);
      lowRing.push([
        s.x + Math.cos(a + 0.16) * rLow,
        s.y - s.depth * (0.58 + random() * 0.14),
        s.z + Math.sin(a + 0.16) * rLow,
      ]);
    }

    for (let i = 0; i < sides; i += 1) {
      const next = (i + 1) % sides;
      const m0 = midRing[i]!;
      const m1 = midRing[next]!;
      const l0 = lowRing[i]!;
      const l1 = lowRing[next]!;

      // Top cap catching biome moss / snow / sandstone
      pushTri(topCenter, m1, m0, [1.0, 0.92, 0], [0.92, 0.65, 0], [0.92, 0.65, 0], motion);
      // Tapered rocky cliff sides
      pushTri(m0, m1, l1, [0.94, 0.18, 0], [0.9, 0.18, 0], [0.68, 0, 0.15], motion);
      pushTri(m0, l1, l0, [0.94, 0.18, 0], [0.68, 0, 0.15], [0.68, 0, 0.15], motion);
      // Glowing levitation Aether/Magma crystal spike at the underside base
      pushTri(l0, l1, crystalTip, [0.7, 0, 0.55], [0.7, 0, 0.55], [1.0, 0, 1.0], motion);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geo.setAttribute('aShardMotion', new BufferAttribute(new Float32Array(motions), 3));
  geo.computeBoundingSphere();
  return geo;
}

export function createSkyShardMaterial(atmosphere: Atmosphere): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const motion: Vec3Node = attribute('aShardMotion', 'vec3');
  const phase: FloatNode = motion.x;
  const amp: FloatNode = motion.y;
  const speed: FloatNode = motion.z;

  const bob: FloatNode = sin(atmosphere.time.mul(speed).add(phase))
    .mul(amp)
    .mul(SHARD_UNIFORMS.motionActive);
  material.positionNode = positionLocal.add(vec3(0, bob, 0));

  const data: Vec3Node = attribute('color', 'vec3');
  const shade: FloatNode = data.x;
  const capMask: FloatNode = data.y;
  const crystalMask: FloatNode = data.z;

  const rock: Vec3Node = mix(PALETTE_UNIFORMS.stoneCool, PALETTE_UNIFORMS.stone, shade);
  const capped: Vec3Node = mix(rock, PALETTE_UNIFORMS.grassMid, capMask.mul(0.85));
  const colour: Vec3Node = mix(capped, PALETTE_UNIFORMS.veinColour, crystalMask.mul(0.75));
  material.colorNode = colour;
  material.roughnessNode = mix(float(0.92), float(0.28), crystalMask);
  material.metalnessNode = mix(float(0.02), float(0.32), crystalMask);

  const pulse: FloatNode = sin(atmosphere.time.mul(1.8).add(phase)).mul(0.24).add(0.88);
  const ndotv: FloatNode = abs(dot(normalView, positionViewDirection));
  const rimFresnel: FloatNode = pow(max(clamp(ndotv, 0, 1).oneMinus(), float(1e-5)), float(2.8));
  // Sunlit horizon rim catchlight separates hovering cliff shards crisply from the cloud sea.
  const rimCatch: Vec3Node = mix(atmosphere.horizon.rgb, atmosphere.sunColour.rgb, float(0.42))
    .mul(rimFresnel)
    .mul(atmosphere.skyLight)
    .mul(0.28);
  // Incandescent crystalline heart glint at the tapering underside levitation tip.
  const tipCore: FloatNode = smoothstep(float(0.68), float(0.98), crystalMask);
  const crystalGlow: Vec3Node = mix(
    PALETTE_UNIFORMS.veinColour,
    vec3(0.94, 0.98, 1.0),
    tipCore.mul(0.45),
  )
    .mul(clamp(crystalMask, 0, 1))
    .mul(pulse)
    .mul(1.25)
    .mul(atmosphere.glow);
  material.emissiveNode = crystalGlow.add(rimCatch);

  return material;
}

export class SkyShards {
  readonly mesh: Mesh;
  readonly placements: readonly SkyShardPlacement[];

  readonly #material: MeshStandardNodeMaterial;
  readonly #ownsMaterial: boolean;

  constructor(
    shape: IslandShape,
    atmosphere: Atmosphere,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.#ownsMaterial = sharedMaterial === undefined;
    this.placements = planSkyShards(shape);
    const geometry = buildSkyShardsGeometry(this.placements, shape.seed);
    this.#material = sharedMaterial ?? createSkyShardMaterial(atmosphere);
    this.mesh = new Mesh(geometry, this.#material);
    this.mesh.name = 'floating rim sky-shards';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    if (this.#ownsMaterial) this.#material.dispose();
  }
}
