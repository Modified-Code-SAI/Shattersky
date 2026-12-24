/**
 * Ground scorch and crater decals left by Starstrike, Skyfall, Cometcaster
 * impacts, Great Charges, and collapsing buildings.
 *
 * All active scorch marks are drawn in a single instanced command with a
 * procedural charred soot core, ragged blast cracks, and a brief cooling ember
 * glow that fades cleanly away over 18-25 seconds.
 */
import {
  attribute,
  clamp,
  float,
  length,
  mix,
  positionGeometry,
  pow,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  NormalBlending,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { seededRandom } from '../noise.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

const MAX_SCORCHES = 64;
const SCORCH_Y = 0.032;
const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);

export interface ScorchOptions {
  /** Lifetime in seconds. Defaults to a seeded 18-25 second linger. */
  readonly life?: number;
  /** True for fiery impacts (Starstrike, Cometcaster, Great Charge) that glow briefly as they cool. */
  readonly hot?: boolean;
}

interface ScorchEntry {
  x: number;
  z: number;
  radius: number;
  seed: number;
  age: number;
  life: number;
  hot: number;
}

export class ScorchMarks {
  readonly mesh: Mesh;

  readonly #geometry: InstancedBufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  readonly #place: InstancedBufferAttribute;
  readonly #state: InstancedBufferAttribute;
  readonly #entries: ScorchEntry[] = [];
  readonly #random = seededRandom(5150);
  #evictCursor = 0;

  constructor(noise: Texture) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    geometry.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#place = new InstancedBufferAttribute(new Float32Array(MAX_SCORCHES * 4), 4);
    this.#state = new InstancedBufferAttribute(new Float32Array(MAX_SCORCHES * 4), 4);
    this.#place.setUsage(DynamicDrawUsage);
    this.#state.setUsage(DynamicDrawUsage);
    geometry.setAttribute('scorchPlace', this.#place);
    geometry.setAttribute('scorchState', this.#state);
    geometry.instanceCount = 0;
    this.#geometry = geometry;

    const material = new MeshBasicNodeMaterial();
    const place: Vec4Node = attribute('scorchPlace', 'vec4');
    // state: x = alpha, y = emberHeat (0..1), z = seed, w = unused
    const state: Vec4Node = attribute('scorchState', 'vec4');
    const corner: Vec2Node = positionGeometry.xz;

    material.positionNode = vec3(
      place.x.add(corner.x.mul(place.z)),
      float(SCORCH_Y),
      place.y.add(corner.y.mul(place.z)),
    );

    const dist = length(corner);
    const noiseUv = corner.mul(0.55).add(vec2(state.z.mul(0.37), state.z.mul(0.71)));
    const grit: Vec4Node = texture(noise, noiseUv);
    const cracks: Vec4Node = texture(noise, corner.mul(1.35).sub(vec2(state.z.mul(0.53), 0.19)));

    // Ragged outer rim perturbed by noise so craters look scorched into earth, never circular stamps.
    const raggedDist = dist.add(grit.r.sub(0.5).mul(0.28)).add(cracks.g.sub(0.5).mul(0.14));
    const mask = smoothstep(0.25, 1.0, raggedDist).oneMinus();
    const craterCore = smoothstep(0.08, 0.68, raggedDist).oneMinus();

    // Dark charred soot core with slightly lighter ash ring and glowing fractured magma cracks when hot.
    const soot: Vec3Node = mix(vec3(0.11, 0.095, 0.085), vec3(0.035, 0.03, 0.03), craterCore);
    const emberVeins = smoothstep(0.52, 0.84, cracks.r.mul(0.65).add(grit.b.mul(0.35))).mul(
      smoothstep(0.12, 0.94, raggedDist).oneMinus(),
    );
    const emberCore = smoothstep(0.04, 0.56, raggedDist).oneMinus().mul(0.45);
    const emberMask = clamp(emberVeins.add(emberCore), 0, 1.25).mul(state.y);
    const ember: Vec3Node = mix(vec3(2.3, 0.72, 0.16), vec3(2.8, 1.45, 0.42), emberCore).mul(
      emberMask,
    );

    material.colorNode = soot.add(ember);
    material.opacityNode = clamp(pow(mask, float(1.35)).mul(state.x), 0, 0.88);
    material.transparent = true;
    material.depthWrite = false;
    material.blending = NormalBlending;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
    this.#material = material;

    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'scorch decals';
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** Number of active ground scorch marks. */
  get count(): number {
    return this.#entries.length;
  }

  /** Places a charred crater/scorch decal on the ground at `(x, z)` with `radius` tiles. */
  add(x: number, z: number, radius: number, options: ScorchOptions = {}): void {
    const life = Math.max(1, options.life ?? 18 + this.#random() * 7);
    const entry: ScorchEntry = {
      x,
      z,
      radius: Math.max(0.4, radius),
      seed: this.#random() * 10,
      age: 0,
      life,
      hot: options.hot === true ? 1 : 0,
    };
    if (this.#entries.length < MAX_SCORCHES) {
      this.#entries.push(entry);
    } else {
      this.#entries[this.#evictCursor % MAX_SCORCHES] = entry;
      this.#evictCursor = (this.#evictCursor + 1) % MAX_SCORCHES;
    }
  }

  /** Advances scorch lifetimes, cools hot embers, and updates the GPU instance buffer. */
  update(seconds: number): void {
    const dt = Math.max(0, seconds);
    let write = 0;
    for (const entry of this.#entries) {
      entry.age += dt;
      if (entry.age >= entry.life) continue;
      this.#entries[write] = entry;

      const t = entry.age / entry.life;
      // Hold full char for the first 45% of lifetime, then fade smoothly away.
      const fade = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.55;
      const smoothFade = fade * fade * (3 - 2 * fade);
      // Hot craters glow bright orange-gold for the first ~5.5 seconds as they cool after smoke clears.
      const heat = entry.hot > 0 ? Math.max(0, 1 - entry.age / 5.5) : 0;

      this.#place.setXYZW(write, entry.x, entry.z, entry.radius, 0);
      this.#state.setXYZW(write, 0.78 * smoothFade, heat * heat, entry.seed, 0);
      write++;
    }
    this.#entries.length = write;
    this.#geometry.instanceCount = write;
    this.mesh.visible = write > 0;
    if (write > 0) {
      this.#place.needsUpdate = true;
      this.#state.needsUpdate = true;
    }
  }

  /** Warms up shader programs with one hidden instance when empty. */
  prime(): void {
    if (this.#entries.length > 0) return;
    this.#place.setXYZW(0, 0, -1000, 1e-6, 0);
    this.#state.setXYZW(0, 0, 0, 0, 0);
    this.#geometry.instanceCount = 1;
    this.mesh.visible = true;
    this.#place.needsUpdate = true;
    this.#state.needsUpdate = true;
  }

  clear(): void {
    this.#entries.length = 0;
    this.#evictCursor = 0;
    this.#geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
