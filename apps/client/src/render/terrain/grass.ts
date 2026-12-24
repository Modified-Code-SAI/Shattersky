/**
 * Grass: tufts of blades planted over the meadow, swaying in the wind.
 *
 * Each tuft is three blades drawn from one small shape, and tens of thousands
 * of them are drawn together in a handful of drawing commands. The graphics
 * card bends every blade itself, so the wind costs the processor nothing.
 *
 * To keep it cheap: blades cast no shadows of their own, tufts under a
 * building shrink away instead of being removed, and when the camera pulls
 * back each patch draws fewer, wider tufts. From far off a blade is smaller
 * than a pixel and the ground's own texture carries the meadow.
 */
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  float,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture,
  transformNormalByViewMatrix,
  uniform,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  MeshStandardNodeMaterial,
  RedFormat,
  Sphere,
  UnsignedByteType,
  Vector3,
  type Camera,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { seededRandom } from '../noise.ts';
import type { QualitySettings } from '../quality.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import { groundCoverAt, type NoiseField } from './cover.ts';
import type { IslandShape } from './island-shape.ts';
import { PALETTE_UNIFORMS, groundNoise, meadowAt, meadowFacing } from './palette.ts';

type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

/** Side of one patch of grass, in tiles. Patches out of view are skipped whole. */
const PATCH = 8;
/** Side of the map that records which tiles are built on. A power of two that holds the island. */
const OCCUPANCY_SIZE = 64;
/** How tall a blade stands, in tiles. Troops are about half a tile tall, so grass stays near their ankles. */
const BLADE_HEIGHT = 0.17;
/** Blades are broad and leafy, so a tuft reads as a soft clump and not as needles. */
const BLADE_WIDTH = 0.085;

interface Patch {
  readonly mesh: Mesh;
  readonly geometry: InstancedBufferGeometry;
  readonly total: number;
  readonly centre: Vector3;
}

/** A rectangle of tiles that something stands on. */
export interface Footprint {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * The shape of one tuft: three blades leaning apart. Each blade is a narrow
 * strip that tapers to a point. Heights run from 0 at the root to 1 at the tip.
 */
function tuftShape(): { positions: Float32Array; indices: Uint16Array } {
  const blades: readonly (readonly [number, number, number, number])[] = [
    // offset x, offset z, turn, lean
    [0, 0, 0.3, 0.12],
    [0.075, 0.05, 2.4, 0.38],
    [-0.06, 0.07, 4.5, 0.3],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [ox, oz, turn, lean] of blades) {
    const base = positions.length / 3;
    const cosT = Math.cos(turn);
    const sinT = Math.sin(turn);
    // Each row is [how far up, how wide]: a leaf shape, widest below the middle.
    const rows: readonly (readonly [number, number])[] = [
      [0, 0.7],
      [0.45, 1],
      [1, 0],
    ];
    for (const [height, width] of rows) {
      const out = lean * height * height * BLADE_HEIGHT;
      const sides = width === 0 ? [0] : [-0.5, 0.5];
      for (const side of sides) {
        const across = side * width * BLADE_WIDTH;
        positions.push(ox + cosT * across - sinT * out, height, oz + sinT * across + cosT * out);
      }
    }
    indices.push(
      base,
      base + 1,
      base + 2,
      base + 1,
      base + 3,
      base + 2,
      base + 2,
      base + 3,
      base + 4,
    );
  }
  return { positions: new Float32Array(positions), indices: new Uint16Array(indices) };
}

export class Grass {
  readonly group = new Group();

  readonly #shape: IslandShape;
  readonly #patches: Patch[] = [];
  readonly #material: MeshStandardNodeMaterial;
  readonly #occupancy: DataTexture;
  readonly #occupied = new Uint8Array(OCCUPANCY_SIZE * OCCUPANCY_SIZE);
  readonly #occOriginX: number;
  readonly #occOriginZ: number;
  readonly #thinByUniform = uniform(100);
  #thinBy = 100;
  #occupancyKey = '';

  constructor(
    shape: IslandShape,
    noise: NoiseField,
    noiseTexture: Texture,
    atmosphere: Atmosphere,
    quality: QualitySettings,
  ) {
    this.#shape = shape;
    this.#occOriginX = Math.floor(shape.centreX - OCCUPANCY_SIZE / 2);
    this.#occOriginZ = Math.floor(shape.centreZ - OCCUPANCY_SIZE / 2);
    this.group.name = 'grass';

    this.#occupancy = new DataTexture(
      this.#occupied,
      OCCUPANCY_SIZE,
      OCCUPANCY_SIZE,
      RedFormat,
      UnsignedByteType,
    );
    this.#occupancy.magFilter = LinearFilter;
    this.#occupancy.minFilter = LinearFilter;
    this.#occupancy.wrapS = ClampToEdgeWrapping;
    this.#occupancy.wrapT = ClampToEdgeWrapping;
    this.#occupancy.needsUpdate = true;

    this.#material = this.#createMaterial(noiseTexture, atmosphere);
    this.#plant(noise, quality);
  }

  /** Replants for a different preset. */
  setQuality(noise: NoiseField, quality: QualitySettings): void {
    this.#clear();
    this.#plant(noise, quality);
  }

  /**
   * Tells the grass which tiles are built on, so nothing grows through a
   * floor. Cheap to call every frame: it only does work when the list changes.
   */
  setOccupied(footprints: readonly Footprint[]): void {
    let key = '';
    for (const f of footprints) key += `${f.x},${f.z},${f.width},${f.depth};`;
    if (key === this.#occupancyKey) return;
    this.#occupancyKey = key;
    this.#occupied.fill(0);
    const ox = this.#occOriginX;
    const oz = this.#occOriginZ;
    for (const f of footprints) {
      for (let z = f.z; z < f.z + f.depth; z++) {
        const tz = z - oz;
        if (tz < 0 || tz >= OCCUPANCY_SIZE) continue;
        for (let x = f.x; x < f.x + f.width; x++) {
          const tx = x - ox;
          if (tx < 0 || tx >= OCCUPANCY_SIZE) continue;
          this.#occupied[tz * OCCUPANCY_SIZE + tx] = 255;
        }
      }
    }
    this.#occupancy.needsUpdate = true;
  }

  /** Thins the grass as the camera pulls away. Call once a frame. */
  update(camera: Camera): void {
    const span = Math.max(1, this.#thinBy - 26);
    for (const patch of this.#patches) {
      const distance = camera.position.distanceTo(patch.centre);
      // All of it up close, a third of it from far away.
      const share = 1 - 0.67 * Math.min(1, Math.max(0, (distance - 26) / span));
      patch.geometry.instanceCount = Math.max(1, Math.floor(patch.total * share));
    }
  }

  dispose(): void {
    this.#clear();
    this.#material.dispose();
    this.#occupancy.dispose();
  }

  #clear(): void {
    for (const patch of this.#patches) {
      patch.mesh.removeFromParent();
      patch.geometry.dispose();
    }
    this.#patches.length = 0;
  }

  #plant(noise: NoiseField, quality: QualitySettings): void {
    this.#thinBy = quality.grassDistance;
    this.#thinByUniform.value = Math.max(27, quality.grassDistance);
    const perTile = quality.grassDensity;
    if (perTile <= 0) return;
    const shape = this.#shape;
    const tuft = tuftShape();
    const reach = shape.rimRadius + 1;
    const first = -Math.ceil(reach / PATCH);
    const last = Math.ceil(reach / PATCH);
    // Tufts sit on a grid, each nudged off its spot so no rows show.
    const step = 1 / Math.sqrt(perTile);
    const perSide = Math.ceil(PATCH / step);

    for (let pz = first; pz < last; pz++) {
      for (let px = first; px < last; px++) {
        const originX = shape.centreX + px * PATCH;
        const originZ = shape.centreZ + pz * PATCH;
        const random = seededRandom(shape.seed * 31 + (px + 64) * 131 + (pz + 64) * 7919);
        const places: number[] = [];
        const traits: number[] = [];
        for (let i = 0; i < perSide; i++) {
          for (let j = 0; j < perSide; j++) {
            const x = originX + (i + random()) * step;
            const z = originZ + (j + random()) * step;
            const turn = random() * Math.PI * 2;
            const size = 0.7 + random() * 0.6;
            const tint = random();
            const keep = random();
            const cover = groundCoverAt(shape, noise, x, z);
            // Grass grows in clumps: thick where the ground is green, and
            // nothing at all where it is mostly bare.
            // On the landing ring only the densest clumps survive.
            const least = 0.5 + 0.02 * cover.ring;
            const thick = (cover.grass - least) / (0.3 - 0.2 * cover.ring);
            if (thick <= 0 || keep > thick) continue;
            places.push(x, z, turn, size * (0.6 + 0.4 * Math.min(1, thick)));
            traits.push(tint, cover.lush, cover.ring);
          }
        }
        const total = places.length / 4;
        if (total === 0) continue;

        // The order is shuffled so that drawing only the first part of the
        // list thins the patch evenly instead of emptying one side of it.
        const order = Array.from({ length: total }, (_, index) => index);
        for (let i = total - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          const a = order[i] ?? 0;
          order[i] = order[j] ?? 0;
          order[j] = a;
        }
        const placeArray = new Float32Array(total * 4);
        const traitArray = new Float32Array(total * 3);
        order.forEach((from, to) => {
          for (let k = 0; k < 4; k++) placeArray[to * 4 + k] = places[from * 4 + k] ?? 0;
          for (let k = 0; k < 3; k++) traitArray[to * 3 + k] = traits[from * 3 + k] ?? 0;
        });

        const geometry = new InstancedBufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(tuft.positions, 3));
        geometry.setIndex(new BufferAttribute(tuft.indices, 1));
        geometry.setAttribute('tuftPlace', new InstancedBufferAttribute(placeArray, 4));
        geometry.setAttribute('tuftTrait', new InstancedBufferAttribute(traitArray, 3));
        geometry.instanceCount = total;
        const centre = new Vector3(originX + PATCH / 2, 0, originZ + PATCH / 2);
        geometry.boundingSphere = new Sphere(centre, PATCH * 0.75);

        const mesh = new Mesh(geometry, this.#material);
        mesh.name = 'grass patch';
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.layers.set(LAYER_FINE);
        this.group.add(mesh);
        this.#patches.push({ mesh, geometry, total, centre });
      }
    }
  }

  #createMaterial(noiseTexture: Texture, atmosphere: Atmosphere): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial({ side: DoubleSide });
    const place: Vec4Node = attribute('tuftPlace', 'vec4');
    const trait: Vec3Node = attribute('tuftTrait', 'vec3');
    const root = vec2(place.x, place.y);
    const turn = place.z;
    const size = place.w;
    const height = positionLocal.y;

    // Nothing grows where a building stands (anchored around the island centre).
    const occUv = root.sub(vec2(this.#occOriginX, this.#occOriginZ)).div(OCCUPANCY_SIZE);
    const built = texture(this.#occupancy, occUv).r;
    const standing = smoothstep(0.2, 0.55, built).oneMinus();

    // Gusts are read from the drifting noise, so whole swathes lean together,
    // with a quick small shiver on top.
    const windDirection = vec2(atmosphere.wind.x, atmosphere.wind.y);
    const strength = atmosphere.wind.z;
    const drift = windDirection.mul(atmosphere.time).mul(0.035);
    const gustSample: Vec4Node = texture(noiseTexture, root.mul(0.021).sub(drift));
    const gust = gustSample.r.sub(0.35).mul(1.6);
    const shiver = sin(atmosphere.time.mul(3.1).add(root.x.mul(1.7)).add(root.y.mul(2.3))).mul(
      0.12,
    );
    const lean = gust.add(shiver).mul(strength).mul(height.mul(height)).mul(0.11);

    // Per-tuft widening compensates smoothly for distance thinning without stretching foreground blades.
    const dist = length(cameraPosition.sub(vec3(root.x, 0, root.y)));
    const share = float(1).sub(
      clamp(dist.sub(26).div(this.#thinByUniform.sub(26)), 0, 1).mul(0.67),
    );
    const widen = float(1).div(sqrt(share));

    const c = cos(turn);
    const s = sin(turn);
    const wide = positionLocal.x.mul(size).mul(widen);
    const deep = positionLocal.z.mul(size).mul(widen);
    const tall = size.mul(BLADE_HEIGHT).mul(standing);
    material.positionNode = vec3(
      root.x.add(c.mul(wide).sub(s.mul(deep))).add(windDirection.x.mul(lean)),
      // A leaning blade is a little lower than a standing one.
      height.mul(tall).mul(float(1).sub(lean.abs().mul(0.6))),
      root.y.add(s.mul(wide).add(c.mul(deep))).add(windDirection.y.mul(lean)),
    );

    // How far up the blade this point is, from 0 at the root to 1 at the tip.
    const up = varying(positionGeometry.y);
    // The very green of the ground under the tuft, worked out the same way,
    // so a tuft grows out of the meadow without an edge. It is a little
    // sunnier toward the tip, and gusts ripple a bright wave across the grass.
    const ground = groundNoise(noiseTexture, root);
    const tinted = varying(meadowAt(ground, trait.z).mul(mix(float(0.95), float(1.06), trait.x)));
    const gustWave = varying(smoothstep(0.05, 0.95, gust));
    const tipBoost = mix(float(1.0), float(1.12), gustWave);
    let tip: Vec3Node = tinted.mul(vec3(1.24, 1.22, 0.96)).mul(tipBoost);

    // Biome-signature grass tip flora & weathering (0 extra draw calls):
    // 1. Highmeadow: ~9% of lush tufts bloom with painterly golden buttercup / cream clover tips.
    const meadowMask = PALETTE_UNIFORMS.snowCap
      .add(PALETTE_UNIFORMS.calderaGlow)
      .add(PALETTE_UNIFORMS.desertSheen)
      .clamp(0, 1)
      .oneMinus();
    const bloomMask = varying(
      smoothstep(0.9, 0.985, trait.x).mul(smoothstep(0.45, 0.85, trait.y)),
    ).mul(meadowMask);
    const bloomCol = mix(
      vec3(0.98, 0.86, 0.42),
      vec3(0.96, 0.94, 0.84),
      varying(smoothstep(0.94, 0.99, trait.x)),
    );
    tip = mix(tip, bloomCol, bloomMask.mul(0.85));
    // 2. Frostspire: crystalline hoarfrost snow-tips.
    tip = mix(tip, vec3(0.88, 0.95, 1.0), PALETTE_UNIFORMS.snowCap.mul(0.68));
    // 3. Suncrest: warm sun-bleached savannah golden plumes.
    tip = mix(tip, vec3(1.02, 0.86, 0.52), PALETTE_UNIFORMS.desertSheen.mul(0.44));
    // 4. Stormpeak: dark charred volcanic scrub with rare smoldering ember tips.
    const emberBlade = varying(smoothstep(0.88, 0.99, trait.x)).mul(PALETTE_UNIFORMS.calderaGlow);
    tip = mix(tip, vec3(0.28, 0.21, 0.19), PALETTE_UNIFORMS.calderaGlow.mul(0.42));

    const shaded: Vec3Node = mix(tinted, tip, smoothstep(0.15, 1, up));
    material.colorNode = shaded;
    // Sunlight coming through the blades toward the camera makes them glow,
    // plus subtle sunlit wind-wave crest sheen, Stormpeak embers, and Frostspire frost glints.
    const toCamera = normalize(cameraPosition.sub(positionWorld));
    const through = pow(max(dot(toCamera, atmosphere.sunDirection.negate()), 1e-5), 3);
    const tipBand = smoothstep(0.55, 0.98, up);
    const windSheen = gustWave.mul(tipBand).mul(0.032);
    const emberTipGlow = vec3(1.2, 0.36, 0.08)
      .mul(emberBlade)
      .mul(tipBand)
      .mul(gustWave.mul(0.45).add(0.55))
      .mul(0.65);
    const frostGlint = vec3(0.82, 0.94, 1.0)
      .mul(PALETTE_UNIFORMS.snowCap)
      .mul(tipBand)
      .mul(through.mul(0.55).add(0.06))
      .mul(0.24);
    material.emissiveNode = tinted
      .mul(atmosphere.sunLight)
      .mul(through.mul(up).mul(0.072).add(windSheen))
      .add(emberTipGlow)
      .add(frostGlint);
    material.roughnessNode = float(0.93);
    material.metalnessNode = float(0);
    material.aoNode = mix(float(0.88), float(1), up);
    // Blades are lit as the ground under them is, lumps and all, tipped a
    // little by the wind, so a gust shows as a wave of light crossing the meadow.
    const facing = varying(meadowFacing(ground, 1));
    const tipped = normalize(
      facing.add(vec3(windDirection.x.mul(lean).mul(2.2), 0, windDirection.y.mul(lean).mul(2.2))),
    );
    material.normalNode = transformNormalByViewMatrix(tipped, cameraViewMatrix);
    return material;
  }
}
