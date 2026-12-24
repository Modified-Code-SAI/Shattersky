/**
 * Ambient sky wildlife: instanced stylized V-wing sky-birds wheeling in small
 * flocks around the outer island rim plus gentle drifting sunlit pollen /
 * biome ambient motes.
 *
 * All birds draw in a single `InstancedMesh` on `LAYER_FINE` (`<= 24` birds,
 * no shadows, excluded from AO pre-pass), with GPU-driven wing flapping.
 * Cleanly paused and hidden under `low` quality, software WebGL, or
 * `prefers-reduced-motion`.
 */
import {
  abs,
  attribute,
  cos,
  float,
  mix,
  positionGeometry,
  positionLocal,
  sin,
  uniform,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
  type Node,
} from 'three/webgpu';
import type { BiomeId } from '../biomes.ts';
import { LAYER_FINE } from '../layers.ts';
import { seededRandom } from '../noise.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import type { Particles } from './particles.ts';

type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** Maximum instanced sky-birds (strictly `<= 24`). */
export const MAX_BIRDS = 18;

export interface BirdOrbit {
  readonly radiusA: number;
  readonly radiusB: number;
  readonly tiltAngle: number;
  readonly altitude: number;
  readonly bobAmp: number;
  readonly angularSpeed: number;
  readonly startPhase: number;
  readonly direction: 1 | -1;
  readonly scale: number;
  readonly flapPhase: number;
  readonly flapSpeed: number;
}

interface BiomeWildlifeLook {
  readonly birdColour: number;
  readonly tipColour: number;
  readonly birdCount: number;
  readonly moteColour: number;
  readonly moteRate: number;
}

const WILDLIFE_BIOMES: Readonly<Record<BiomeId, BiomeWildlifeLook>> = {
  highmeadow: {
    birdColour: 0xf6f3ea,
    tipColour: 0xffe494,
    birdCount: 16,
    moteColour: 0xfff0b2,
    moteRate: 3.4,
  },
  suncrest: {
    birdColour: 0xdcb98a,
    tipColour: 0xffb852,
    birdCount: 14,
    moteColour: 0xffd78a,
    moteRate: 2.6,
  },
  frostspire: {
    birdColour: 0xdff3ff,
    tipColour: 0x7eeeff,
    birdCount: 12,
    moteColour: 0xc2ecff,
    moteRate: 2.4,
  },
  stormpeak: {
    birdColour: 0x3b3d4a,
    tipColour: 0xff6e2b,
    birdCount: 10,
    moteColour: 0xff9f54,
    moteRate: 2.2,
  },
};

const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _mat = new Matrix4();
const _yAxis = new Vector3(0, 1, 0);
const _zAxis = new Vector3(0, 0, 1);
const _rollQuat = new Quaternion();

/**
 * Builds a stylized low-poly V-wing sky-bird geometry (8 triangles) facing `+Z`,
 * carrying `position`, `normal`, `color`, and `flap` (0 at spine .. 1 at wingtips).
 */
export function buildBirdGeometry(): BufferGeometry {
  // Coordinates in bird-local space: +Z is beak/forward, +X is right wing, +Y is up.
  const positions: number[] = [];
  const colours: number[] = [];
  const flaps: number[] = [];

  const pushTri = (
    a: readonly [number, number, number, number, number],
    b: readonly [number, number, number, number, number],
    c: readonly [number, number, number, number, number],
  ): void => {
    for (const v of [a, b, c]) {
      positions.push(v[0], v[1], v[2]);
      const shade = v[3];
      colours.push(shade, shade, shade);
      flaps.push(v[4]);
    }
  };

  // Vertex tuple: [x, y, z, shade, flapWeight]
  const beak: readonly [number, number, number, number, number] = [0, 0.01, 0.34, 0.96, 0];
  const tail: readonly [number, number, number, number, number] = [0, 0.02, -0.32, 0.84, 0];
  const spineL: readonly [number, number, number, number, number] = [-0.07, 0.02, 0.02, 0.92, 0.08];
  const spineR: readonly [number, number, number, number, number] = [0.07, 0.02, 0.02, 0.92, 0.08];
  const midL: readonly [number, number, number, number, number] = [-0.36, 0.09, 0.08, 1.0, 0.55];
  const midR: readonly [number, number, number, number, number] = [0.36, 0.09, 0.08, 1.0, 0.55];
  const backL: readonly [number, number, number, number, number] = [-0.3, 0.05, -0.14, 0.86, 0.45];
  const backR: readonly [number, number, number, number, number] = [0.3, 0.05, -0.14, 0.86, 0.45];
  const tipL: readonly [number, number, number, number, number] = [-0.74, 0.04, -0.1, 0.95, 1.0];
  const tipR: readonly [number, number, number, number, number] = [0.74, 0.04, -0.1, 0.95, 1.0];

  // Slender central body wedge (2 triangles).
  pushTri(beak, spineL, tail);
  pushTri(beak, tail, spineR);

  // Left inner + outer swept wing (3 triangles).
  pushTri(beak, midL, spineL);
  pushTri(spineL, midL, backL);
  pushTri(midL, tipL, backL);

  // Right inner + outer swept wing (3 triangles).
  pushTri(beak, spineR, midR);
  pushTri(spineR, backR, midR);
  pushTri(midR, backR, tipR);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setAttribute('flap', new BufferAttribute(new Float32Array(flaps), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * Deterministically plans graceful elliptical wheeling orbits around the outer
 * island rim (`radius` strictly in `[rimRadius + 4, rimRadius + 14]`,
 * `altitude` strictly in `[6, 18]`), grouped into 3 small flocks.
 */
export function planBirdOrbits(
  rimRadius: number,
  seed: number,
  count: number = MAX_BIRDS,
): BirdOrbit[] {
  const capped = Math.max(0, Math.min(MAX_BIRDS, count));
  const random = seededRandom(seed + 8291);
  const flockCount = 3;
  const flocks = Array.from({ length: flockCount }, () => {
    const baseRadius = rimRadius + 5.2 + random() * 6.8;
    const baseAlt = 7.5 + random() * 8.2;
    const basePhase = random() * Math.PI * 2;
    const tiltAngle = random() * Math.PI * 2;
    const direction: 1 | -1 = random() < 0.5 ? 1 : -1;
    const speed = 0.12 + random() * 0.08;
    return { baseRadius, baseAlt, basePhase, tiltAngle, direction, speed };
  });

  const minR = rimRadius + 4;
  const maxR = rimRadius + 14;
  const orbits: BirdOrbit[] = [];

  for (let i = 0; i < capped; i++) {
    const flock = flocks[i % flockCount] ?? flocks[0];
    if (flock === undefined) break;
    const radiusA = Math.min(maxR, Math.max(minR, flock.baseRadius + (random() - 0.5) * 3.4));
    const radiusB = Math.min(maxR, Math.max(minR, radiusA * (0.82 + random() * 0.28)));
    const altitude = Math.min(18, Math.max(6, flock.baseAlt + (random() - 0.5) * 2.4));
    const bobAmp = Math.min(0.85, Math.min(altitude - 6, 18 - altitude, 0.35 + random() * 0.5));
    orbits.push({
      radiusA,
      radiusB,
      tiltAngle: flock.tiltAngle + (random() - 0.5) * 0.25,
      altitude,
      bobAmp: Math.max(0.1, bobAmp),
      angularSpeed: flock.speed * (0.94 + random() * 0.12),
      startPhase: flock.basePhase + (random() - 0.5) * 0.72,
      direction: flock.direction,
      scale: 0.78 + random() * 0.44,
      flapPhase: random() * Math.PI * 2,
      flapSpeed: 6.2 + random() * 2.8,
    });
  }
  return orbits;
}

export class SkyWildlife {
  readonly group = new Group();

  readonly #geometry: BufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  readonly #mesh: InstancedMesh;
  readonly #animAttr: InstancedBufferAttribute;
  readonly #birdTint = uniform(new Color(WILDLIFE_BIOMES.highmeadow.birdColour));
  readonly #tipTint = uniform(new Color(WILDLIFE_BIOMES.highmeadow.tipColour));
  #orbits: BirdOrbit[] = [];
  #biome: BiomeId = 'highmeadow';
  #centreX = 22;
  #centreZ = 22;
  #rimRadius = 22;
  #enabled = true;
  #moteCarry = 0;

  constructor(atmosphere: Atmosphere) {
    this.group.name = 'sky wildlife';
    this.#geometry = buildBirdGeometry();
    const animData = new Float32Array(MAX_BIRDS * 4);
    this.#animAttr = new InstancedBufferAttribute(animData, 4);
    this.#animAttr.setUsage(DynamicDrawUsage);
    this.#geometry.setAttribute('birdAnim', this.#animAttr);

    this.#material = this.#createMaterial(atmosphere);
    this.#mesh = new InstancedMesh(this.#geometry, this.#material, MAX_BIRDS);
    this.#mesh.name = 'sky birds';
    this.#mesh.layers.set(LAYER_FINE);
    this.#mesh.castShadow = false;
    this.#mesh.receiveShadow = false;
    this.#mesh.frustumCulled = false;
    this.#mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.group.add(this.#mesh);

    this.setIsland(22, 22, 22, 1009);
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  /** Number of active instanced sky-birds currently orbiting (0 when disabled, `<= MAX_BIRDS`). */
  get birdCount(): number {
    if (!this.#enabled) return 0;
    return Math.min(this.#orbits.length, WILDLIFE_BIOMES[this.#biome].birdCount);
  }

  /** Updates bird feather tint, flock density, and sunlit mote palette for `biome`. */
  setBiome(biome: BiomeId): void {
    this.#biome = biome;
    const look = WILDLIFE_BIOMES[biome];
    this.#birdTint.value.setHex(look.birdColour);
    this.#tipTint.value.setHex(look.tipColour);
    this.#mesh.count = this.birdCount;
  }

  /** Re-plans bird orbits around the active island's outer rim. */
  setIsland(centreX: number, centreZ: number, rimRadius: number, seed: number): void {
    this.#centreX = centreX;
    this.#centreZ = centreZ;
    this.#rimRadius = rimRadius;
    this.#orbits = planBirdOrbits(rimRadius, seed, MAX_BIRDS);
    for (let i = 0; i < this.#orbits.length; i++) {
      const orbit = this.#orbits[i];
      if (orbit === undefined) continue;
      this.#animAttr.setXYZW(i, orbit.flapPhase, orbit.flapSpeed, orbit.scale, 0);
    }
    this.#animAttr.needsUpdate = true;
    this.#mesh.count = this.birdCount;
  }

  /** Enables or pauses/hides wildlife (disabled on low quality, software WebGL, or reduced motion). */
  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    this.#mesh.visible = enabled;
    this.#mesh.count = this.birdCount;
    if (!enabled) this.#moteCarry = 0;
  }

  /** Advances bird flight orbits and emits gentle sunlit pollen / ambient motes when headroom allows. */
  update(seconds: number, time: number, particles?: Particles): void {
    if (!this.#enabled) {
      this.#mesh.visible = false;
      return;
    }

    const activeCount = this.birdCount;
    this.#mesh.count = activeCount;
    this.#mesh.visible = activeCount > 0;

    for (let i = 0; i < activeCount; i++) {
      const orbit = this.#orbits[i];
      if (orbit === undefined) continue;
      const theta = orbit.startPhase + time * orbit.angularSpeed * orbit.direction;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const cosTilt = Math.cos(orbit.tiltAngle);
      const sinTilt = Math.sin(orbit.tiltAngle);

      const lx = cosT * orbit.radiusA;
      const lz = sinT * orbit.radiusB;
      const x = this.#centreX + lx * cosTilt - lz * sinTilt;
      const z = this.#centreZ + lx * sinTilt + lz * cosTilt;
      const y = orbit.altitude + Math.sin(theta * 2 + orbit.flapPhase) * orbit.bobAmp;

      // Instantaneous tangent velocity for natural beak-first heading.
      const dlx = -sinT * orbit.radiusA * orbit.direction;
      const dlz = cosT * orbit.radiusB * orbit.direction;
      const vx = dlx * cosTilt - dlz * sinTilt;
      const vz = dlx * sinTilt + dlz * cosTilt;
      const yaw = Math.atan2(vx, vz);

      _pos.set(x, y, z);
      _quat.setFromAxisAngle(_yAxis, yaw);
      _rollQuat.setFromAxisAngle(_zAxis, -orbit.direction * 0.24);
      _quat.multiply(_rollQuat);
      _scale.setScalar(orbit.scale);
      _mat.compose(_pos, _quat, _scale);
      this.#mesh.setMatrixAt(i, _mat);
      this.#animAttr.setW(i, yaw);
    }
    if (activeCount > 0) {
      this.#mesh.instanceMatrix.needsUpdate = true;
      this.#animAttr.needsUpdate = true;
    }

    if (particles !== undefined && seconds > 0) {
      this.#emitMotes(seconds, particles);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh.dispose();
    this.#geometry.dispose();
    this.#material.dispose();
  }

  #emitMotes(seconds: number, particles: Particles): void {
    const cap = typeof particles.capacity === 'number' ? particles.capacity : 1408;
    if (particles.count > cap * 0.5) return;

    const look = WILDLIFE_BIOMES[this.#biome];
    this.#moteCarry = Math.min(3, this.#moteCarry + seconds * look.moteRate);
    const random = particles.random;
    while (this.#moteCarry >= 1) {
      this.#moteCarry -= 1;
      const angle = random() * Math.PI * 2;
      const dist = Math.sqrt(random()) * (this.#rimRadius + 2.5);
      particles.light({
        x: this.#centreX + Math.cos(angle) * dist,
        y: 0.7 + random() * 5.2,
        z: this.#centreZ + Math.sin(angle) * dist,
        vx: 0.35 + (random() - 0.5) * 0.65,
        vy: 0.14 + (random() - 0.3) * 0.28,
        vz: 0.25 + (random() - 0.5) * 0.65,
        size: 0.08 + random() * 0.09,
        grow: 0.04,
        life: 3.0 + random() * 2.2,
        colour: look.moteColour,
        bright: 1.15,
        alpha: 0.58,
        gravity: -0.02,
        drag: 0.12,
      });
    }
  }

  #createMaterial(atmosphere: Atmosphere): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial();
    material.side = DoubleSide;

    const flap: FloatNode = attribute('flap', 'float');
    // `birdAnim` carries per-instance (flapPhase, flapSpeed, scale, yaw).
    const anim: Vec4Node = attribute('birdAnim', 'vec4');
    const wingWave: FloatNode = sin(atmosphere.time.mul(anim.y).add(anim.x));
    const yLift: FloatNode = wingWave.mul(flap).mul(0.24);
    const xPull: FloatNode = positionGeometry.x.mul(abs(wingWave).mul(flap).mul(0.14)).negate();
    // `positionLocal` already includes `instanceMatrix * positionGeometry`.
    // Apply wing lift along +Y and span curl along the bird's right axis `(cos(yaw), 0, -sin(yaw))`
    // scaled by per-instance `scale` so `instanceMatrix` transforms are strictly preserved.
    const cosY: FloatNode = cos(anim.w);
    const sinY: FloatNode = sin(anim.w);
    const wingOffset: Vec3Node = vec3(cosY.mul(xPull), yLift, sinY.negate().mul(xPull)).mul(anim.z);
    material.positionNode = positionLocal.add(wingOffset);

    const shade: Vec3Node = attribute('color', 'vec3');
    const lightTint: Vec3Node = mix(
      atmosphere.horizon.rgb.mul(atmosphere.skyLight),
      atmosphere.sunColour.rgb.mul(float(0.85)),
      0.55,
    );
    const featherTint: Vec3Node = mix(this.#birdTint.rgb, this.#tipTint.rgb, flap.mul(0.75));
    material.colorNode = featherTint.mul(shade).mul(lightTint);
    return material;
  }
}
