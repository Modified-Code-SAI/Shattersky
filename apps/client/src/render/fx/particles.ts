/**
 * Sparks, glows, dust and rings of light: every small short-lived thing.
 *
 * There are two kinds, and each kind is drawn all at once however many there
 * are. Lights (sparks, glows, rings on the ground) add their brightness to
 * the picture. Dust (smoke, puffs of earth) covers what is behind it and
 * takes its brightness from the sun and sky.
 *
 * Each one is a small flat square that turns to face the camera, or lies on
 * the ground. They are moved here, on the processor, a few hundred at most.
 */
import {
  attribute,
  cameraPosition,
  clamp,
  float,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  smoothstep,
  step,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  NormalBlending,
  Vector3,
  type Camera,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { seededRandom } from '../noise.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

export interface Spawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly vz?: number;
  /** Its size when it appears, in tiles across. */
  readonly size: number;
  /** Its size when it fades out. The same as `size` if left out. */
  readonly grow?: number;
  /** How long it lasts, in seconds. */
  readonly life: number;
  /** An ordinary sRGB hex colour. */
  readonly colour: number;
  /** Multiplies the colour. Above 1 makes a light bright enough to bloom. */
  readonly bright?: number;
  readonly alpha?: number;
  /** How hard it is pulled down, in tiles a second each second. Negative rises. */
  readonly gravity?: number;
  /** How quickly it slows. 0 keeps its speed, 4 stops it within a moment. */
  readonly drag?: number;
  /** True to lie on the ground instead of facing the camera. */
  readonly flat?: boolean;
  /** True for a ring instead of a soft dot. */
  readonly ring?: boolean;
}

/** How far above the island's top the lower edge of a puff or a glow is kept, in tiles. */
const GROUND_CLEARANCE = 0.04;
/**
 * How far a light is brought toward the eye, in tiles. It stays exactly where
 * it was in the picture and only counts as nearer, which puts a ring that lies
 * on the ground over the grass growing through it and not under it.
 */
const OVER_THE_GRASS = 0.45;
/** How wide the line of a ring is drawn, in tiles, counting the glow that trails inside it. */
const RING_LINE = 0.5;

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
const QUAD_INDEX = new Uint16Array([0, 1, 2, 0, 2, 3]);
const _colour = new Color();
/** How many single-frame lights there is room for. */
const EXTRAS = 96;

/** One kind of particle, with a fixed number of places. */
class Pool {
  readonly mesh: Mesh;
  readonly capacity: number;
  count = 0;

  // Where each one is and how it moves.
  readonly #position: Float32Array;
  readonly #velocity: Float32Array;
  /** age, life, gravity, drag */
  readonly #time: Float32Array;
  /** size at the start, size at the end, flat, ring */
  readonly #form: Float32Array;
  /** red, green, blue, alpha */
  readonly #paint: Float32Array;

  readonly #geometry: InstancedBufferGeometry;
  readonly #place: InstancedBufferAttribute;
  readonly #tint: InstancedBufferAttribute;
  readonly #shape: InstancedBufferAttribute;
  readonly #fadeIn: number;
  /** Ones that last a single frame. They are kept aside and written after the moving ones. */
  readonly #extraPlace = new Float32Array(EXTRAS * 4);
  readonly #extraTint = new Float32Array(EXTRAS * 4);
  readonly #extraShape = new Float32Array(EXTRAS * 2);
  #extra = 0;
  #evictCursor = 0;

  constructor(capacity: number, material: MeshBasicNodeMaterial, fadeIn: number, name: string) {
    this.capacity = capacity;
    this.#fadeIn = fadeIn;
    this.#position = new Float32Array(capacity * 3);
    this.#velocity = new Float32Array(capacity * 3);
    this.#time = new Float32Array(capacity * 4);
    this.#form = new Float32Array(capacity * 4);
    this.#paint = new Float32Array(capacity * 4);

    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    geometry.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#place = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.#tint = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.#shape = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    for (const one of [this.#place, this.#tint, this.#shape]) one.setUsage(DynamicDrawUsage);
    geometry.setAttribute('particlePlace', this.#place);
    geometry.setAttribute('particleTint', this.#tint);
    geometry.setAttribute('particleShape', this.#shape);
    geometry.instanceCount = 0;
    this.#geometry = geometry;

    this.mesh = new Mesh(geometry, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.visible = false;
    // Drawn after the solid world, so they blend over it.
    this.mesh.renderOrder = 10;
  }

  add(spawn: Spawn): void {
    // When full, overwrite in O(1) ring order rather than scanning every active particle.
    const maxActive = this.capacity - EXTRAS;
    let i: number;
    if (this.count < maxActive) {
      i = this.count++;
    } else {
      i = this.#evictCursor % maxActive;
      this.#evictCursor = (i + 1) % maxActive;
    }
    const i3 = i * 3;
    const i4 = i * 4;
    this.#position[i3] = spawn.x;
    this.#position[i3 + 1] = spawn.y;
    this.#position[i3 + 2] = spawn.z;
    this.#velocity[i3] = spawn.vx ?? 0;
    this.#velocity[i3 + 1] = spawn.vy ?? 0;
    this.#velocity[i3 + 2] = spawn.vz ?? 0;
    this.#time[i4] = 0;
    this.#time[i4 + 1] = Math.max(0.01, spawn.life);
    this.#time[i4 + 2] = spawn.gravity ?? 0;
    this.#time[i4 + 3] = spawn.drag ?? 0;
    this.#form[i4] = spawn.size;
    this.#form[i4 + 1] = spawn.grow ?? spawn.size;
    this.#form[i4 + 2] = spawn.flat === true ? 1 : 0;
    this.#form[i4 + 3] = spawn.ring === true ? 1 : 0;
    _colour.setHex(spawn.colour);
    const bright = spawn.bright ?? 1;
    this.#paint[i4] = _colour.r * bright;
    this.#paint[i4 + 1] = _colour.g * bright;
    this.#paint[i4 + 2] = _colour.b * bright;
    this.#paint[i4 + 3] = spawn.alpha ?? 1;
  }

  /** Shows something for this frame only. Call it every frame for as long as it should show. */
  show(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: number,
    bright: number,
    alpha: number,
    flat: boolean,
    ring: boolean,
  ): void {
    if (this.#extra >= EXTRAS) return;
    const i = this.#extra++;
    const i4 = i * 4;
    const i2 = i * 2;
    _colour.setHex(colour);
    this.#extraPlace[i4] = x;
    this.#extraPlace[i4 + 1] = y;
    this.#extraPlace[i4 + 2] = z;
    this.#extraPlace[i4 + 3] = size;
    this.#extraTint[i4] = _colour.r * bright;
    this.#extraTint[i4 + 1] = _colour.g * bright;
    this.#extraTint[i4 + 2] = _colour.b * bright;
    this.#extraTint[i4 + 3] = alpha;
    this.#extraShape[i2] = flat ? 1 : 0;
    this.#extraShape[i2 + 1] = ring ? 1 : 0;
  }

  /** Draws one tiny hidden particle directly into slot 0 for shader warm-up when empty. */
  prime(): void {
    if (this.mesh.visible) return;
    this.#place.setXYZW(0, 0, -1000, 0, 1e-6);
    this.#tint.setXYZW(0, 0, 0, 0, 0);
    this.#shape.setXY(0, 0, 0);
    this.#geometry.instanceCount = 1;
    this.mesh.visible = true;
    this.#place.needsUpdate = true;
    this.#tint.needsUpdate = true;
    this.#shape.needsUpdate = true;
  }

  /** Moves everything on and hands the result to the graphics card. */
  update(seconds: number): void {
    const position = this.#position;
    const velocity = this.#velocity;
    const time = this.#time;
    const form = this.#form;
    const paint = this.#paint;
    let i = 0;
    while (i < this.count) {
      const age = (time[i * 4] ?? 0) + seconds;
      const life = time[i * 4 + 1] ?? 1;
      if (age >= life) {
        // Its place is taken by the last one.
        const last = --this.count;
        if (last !== i) {
          position.copyWithin(i * 3, last * 3, last * 3 + 3);
          velocity.copyWithin(i * 3, last * 3, last * 3 + 3);
          time.copyWithin(i * 4, last * 4, last * 4 + 4);
          form.copyWithin(i * 4, last * 4, last * 4 + 4);
          paint.copyWithin(i * 4, last * 4, last * 4 + 4);
        }
        continue;
      }
      time[i * 4] = age;
      const slow = Math.max(0, 1 - (time[i * 4 + 3] ?? 0) * seconds);
      const vx = (velocity[i * 3] ?? 0) * slow;
      const vy = (velocity[i * 3 + 1] ?? 0) * slow - (time[i * 4 + 2] ?? 0) * seconds;
      const vz = (velocity[i * 3 + 2] ?? 0) * slow;
      velocity[i * 3] = vx;
      velocity[i * 3 + 1] = vy;
      velocity[i * 3 + 2] = vz;
      const x = (position[i * 3] ?? 0) + vx * seconds;
      const y = (position[i * 3 + 1] ?? 0) + vy * seconds;
      const z = (position[i * 3 + 2] ?? 0) + vz * seconds;
      position[i * 3] = x;
      position[i * 3 + 1] = y;
      position[i * 3 + 2] = z;

      const t = age / life;
      // Quick to swell, slow to finish.
      const swell = 1 - (1 - t) * (1 - t);
      const size = (form[i * 4] ?? 0) + ((form[i * 4 + 1] ?? 0) - (form[i * 4] ?? 0)) * swell;
      // Lights are brightest as they appear. Dust takes a moment to gather.
      const fade = this.#fadeIn > 0 ? Math.min(1, t / this.#fadeIn) * (1 - t) : 1 - t;
      this.#place.setXYZW(i, x, y, z, size);
      this.#tint.setXYZW(
        i,
        paint[i * 4] ?? 0,
        paint[i * 4 + 1] ?? 0,
        paint[i * 4 + 2] ?? 0,
        (paint[i * 4 + 3] ?? 0) * fade,
      );
      this.#shape.setXY(i, form[i * 4 + 2] ?? 0, form[i * 4 + 3] ?? 0);
      i++;
    }

    const extra = this.#extra;
    if (extra > 0) {
      (this.#place.array as Float32Array).set(
        this.#extraPlace.subarray(0, extra * 4),
        this.count * 4,
      );
      (this.#tint.array as Float32Array).set(
        this.#extraTint.subarray(0, extra * 4),
        this.count * 4,
      );
      (this.#shape.array as Float32Array).set(
        this.#extraShape.subarray(0, extra * 2),
        this.count * 2,
      );
    }
    const total = this.count + extra;
    this.#extra = 0;
    this.#geometry.instanceCount = total;
    this.mesh.visible = total > 0;
    if (total > 0) {
      this.#place.needsUpdate = true;
      this.#tint.needsUpdate = true;
      this.#shape.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.#extra = 0;
    this.#evictCursor = 0;
    this.#geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
  }
}

/** Computes light and dust pool capacities from a quality preset's `maxParticles` budget. */
export function particleCapsFor(maxParticles: number): {
  readonly lights: number;
  readonly dust: number;
} {
  if (maxParticles >= 20_000) return { lights: 4096, dust: 1536 };
  if (maxParticles >= 12_000) return { lights: 2048, dust: 768 };
  return { lights: 1024, dust: 384 };
}

export class Particles {
  readonly group = new Group();
  /** Random numbers for effects. Seeded, so a replay looks the same every time. */
  readonly random = seededRandom(90210);

  #lights: Pool;
  #dust: Pool;
  readonly #lightMaterial: MeshBasicNodeMaterial;
  readonly #dustMaterial: MeshBasicNodeMaterial;
  readonly #right = uniform(new Vector3(1, 0, 0));
  readonly #up = uniform(new Vector3(0, 1, 0));
  readonly #materials: MeshBasicNodeMaterial[] = [];

  constructor(atmosphere: Atmosphere, noise: Texture, quality?: { readonly maxParticles: number }) {
    const caps = particleCapsFor(quality?.maxParticles ?? 8_000);
    this.#lightMaterial = this.#material(atmosphere, noise, false);
    this.#dustMaterial = this.#material(atmosphere, noise, true);
    this.#lights = new Pool(caps.lights, this.#lightMaterial, 0, 'lights');
    this.#dust = new Pool(caps.dust, this.#dustMaterial, 0.12, 'dust');
    this.group.add(this.#dust.mesh, this.#lights.mesh);
  }

  /** How many are alive, for keeping effects within a budget. */
  get count(): number {
    return this.#lights.count + this.#dust.count;
  }

  /** Total combined capacity of the light and dust pools. */
  get capacity(): number {
    return this.#lights.capacity + this.#dust.capacity;
  }

  /** Resizes particle pools when switching to a quality preset with a different budget. */
  setQuality(quality: { readonly maxParticles: number }): void {
    const caps = particleCapsFor(quality.maxParticles);
    if (caps.lights === this.#lights.capacity && caps.dust === this.#dust.capacity) return;
    this.#lights.dispose();
    this.#dust.dispose();
    this.#lights = new Pool(caps.lights, this.#lightMaterial, 0, 'lights');
    this.#dust = new Pool(caps.dust, this.#dustMaterial, 0.12, 'dust');
    this.group.add(this.#dust.mesh, this.#lights.mesh);
  }

  /** A spark, a glow or a ring of light. */
  light(spawn: Spawn): void {
    this.#lights.add(spawn);
  }

  /** A puff of dust or smoke. */
  dust(spawn: Spawn): void {
    this.#dust.add(spawn);
  }

  /** A light shown for this frame only: the head of a comet, a marker on the ground. */
  show(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: number,
    bright = 1,
    alpha = 1,
    flat = false,
    ring = false,
  ): void {
    this.#lights.show(x, y, z, size, colour, bright, alpha, flat, ring);
  }

  /**
   * Shows one light and one speck of dust too small to see in the next
   * picture, so that the graphics card has their programs ready before the
   * first appears. They last that frame only.
   */
  prime(): void {
    this.#lights.prime();
    this.#dust.prime();
  }

  update(seconds: number, camera: Camera): void {
    // Ensure matrixWorld reflects the latest camera move before reading billboard axes.
    camera.updateMatrixWorld();
    // The first two columns of the camera's own turn are its right and its up.
    const e = camera.matrixWorld.elements;
    this.#right.value.set(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0);
    this.#up.value.set(e[4] ?? 0, e[5] ?? 1, e[6] ?? 0);
    this.#lights.update(seconds);
    this.#dust.update(seconds);
  }

  clear(): void {
    this.#lights.clear();
    this.#dust.clear();
  }

  dispose(): void {
    this.#lights.dispose();
    this.#dust.dispose();
    for (const material of this.#materials) material.dispose();
  }

  #material(atmosphere: Atmosphere, noise: Texture, dusty: boolean): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial();
    const place: Vec4Node = attribute('particlePlace', 'vec4');
    const tint: Vec4Node = attribute('particleTint', 'vec4');
    const shape: Vec2Node = attribute('particleShape', 'vec2');
    const corner: Vec2Node = positionGeometry.xy;

    const facing: Vec3Node = this.#right.mul(corner.x).add(this.#up.mul(corner.y));
    // Turned so that its face looks up: one lying the other way up would be
    // seen from under the island and not from above it.
    const lying: Vec3Node = vec3(corner.x, 0, corner.y.negate());
    const placed: Vec3Node = place.xyz.add(mix(facing, lying, shape.x).mul(place.w));
    // A puff or a glow that hangs over the island's top never dips under it.
    // Its lower corners stop at the ground, where its edge has already faded
    // to nothing, so the ground cannot cut a hard line through it. One below
    // the top, such as the mist of the waterfall, is left as it is.
    const overTheTop = step(0, place.y);
    const kept = mix(placed.y, max(placed.y, GROUND_CLEARANCE), overTheTop);
    const grounded: Vec3Node = vec3(placed.x, kept, placed.z);
    if (dusty) {
      // Dust sits down among the blades of grass, as dust does.
      material.positionNode = grounded;
    } else {
      const toEye: Vec3Node = normalize(cameraPosition.sub(grounded));
      material.positionNode = grounded.add(toEye.mul(OVER_THE_GRASS));
    }

    const fromMiddle = length(corner);
    const soft = smoothstep(0, 1, fromMiddle).oneMinus();
    const dot = soft.mul(soft);
    // A ring is a fine line of light with a soft glow trailing inside it. It is
    // brightest at nine tenths of its size. The line is about as wide on the
    // ground whatever the ring's size, so a wide ring is not a fat one.
    const fine = clamp(float(RING_LINE).div(max(place.w, 0.01)), 0.08, 0.4);
    const trail = smoothstep(float(0.9).sub(fine), 0.9, fromMiddle);
    const outside = smoothstep(0.9, min(float(0.9).add(fine.mul(0.5)), 1), fromMiddle).oneMinus();
    const ring = trail.mul(trail).mul(trail).mul(outside);
    let alpha: Node<'float'> = mix(dot, ring, shape.y);

    if (dusty) {
      // A puff has a ragged edge, different for each one.
      const ragged = texture(noise, corner.mul(0.21).add(vec2(place.x, place.z).mul(0.37))).g;
      alpha = smoothstep(0.08, 0.6, soft.mul(ragged.mul(1.1).add(0.45)));
      // Dust is lit by the sun and the sky, so it does not glow in the evening.
      const lit: Vec3Node = atmosphere.sunColour.rgb
        .mul(atmosphere.sunIntensity.mul(0.22))
        .add(atmosphere.horizon.rgb.mul(atmosphere.skyLight.mul(0.5)));
      material.colorNode = tint.rgb.mul(lit);
      material.blending = NormalBlending;
    } else {
      material.colorNode = tint.rgb;
      material.blending = AdditiveBlending;
      // Haze would be added on top as a pale square, so lights go without.
      material.fog = false;
    }
    material.opacityNode = alpha.mul(tint.a);
    material.transparent = true;
    material.depthWrite = false;
    this.#materials.push(material);
    return material;
  }
}
