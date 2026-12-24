/**
 * An island's brook and waterfall, put on screen.
 *
 * The shape comes from `brook-shape.ts`. This file paints it: teal water that
 * is deep in the middle and pale in the shallows, threads of foam carried
 * along by the current, pebbles along the banks, and a fall that turns white
 * and breaks into streamers before it is gone. Nothing here is a photograph:
 * the movement is two soft noises sliding along with the water.
 */
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  float,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  texture,
  transformNormalByViewMatrix,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  Vector3,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { BiomeId } from '../biomes.ts';
import type { Particles } from '../fx/particles.ts';
import { LAYER_FINE } from '../layers.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import {
  FALL_SECONDS,
  brookFall,
  buildBrookGeometry,
  fallReach,
  type BrookFall,
} from './brook-shape.ts';
import { brookCourse, type IslandShape } from './island-shape.ts';
import { PALETTE_UNIFORMS } from './palette.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** Ordinary sRGB hex values, as a colour picker shows them. */
export const WATER_COLOURS = {
  /** The middle of the stream, where it is deepest. */
  deep: 0x1d8a68,
  /** The shallows at the banks, where the bed shows through. */
  shallow: 0x55b58c,
  foam: 0xf1f5ec,
  /** Falling water, full of air. */
  fall: 0x62c6bb,
  /** Wet pebbles, a little darker than dry sand. */
  pebble: 0x9a8a6c,
} as const;

export interface BrookBiomeLook {
  readonly deep: number;
  readonly shallow: number;
  readonly foam: number;
  readonly fall: number;
  /** Multiplier on stream scroll speed (near-zero for frozen ice, slower for molten lava). */
  readonly flowSpeed: number;
  /** Surface roughness of the stream bed (low for glacier ice, higher for cooling magma). */
  readonly roughness: number;
  /** Emissive strength on the stream surface (0 for water, high for glowing volcanic lava). */
  readonly surfaceGlow: number;
  /** Waterfall spray & mist colour. */
  readonly mist: number;
  /** True when the falls shed glowing volcanic sparks instead of cool water spray. */
  readonly molten: boolean;
}

/** Biome-specific looks for the island's stream and waterfall. */
export const BROOK_BIOMES: Readonly<Record<BiomeId, BrookBiomeLook>> = {
  highmeadow: {
    deep: WATER_COLOURS.deep,
    shallow: WATER_COLOURS.shallow,
    foam: WATER_COLOURS.foam,
    fall: WATER_COLOURS.fall,
    flowSpeed: 1.0,
    roughness: 0.45,
    surfaceGlow: 0,
    mist: 0xe6f3ee,
    molten: false,
  },
  suncrest: {
    deep: 0x177c75,
    shallow: 0x5ec7a7,
    foam: 0xfbf0d4,
    fall: 0x74d1c2,
    flowSpeed: 0.85,
    roughness: 0.42,
    surfaceGlow: 0,
    mist: 0xf4ebd6,
    molten: false,
  },
  frostspire: {
    deep: 0x5394bf,
    shallow: 0xaad9f2,
    foam: 0xf2fbff,
    fall: 0xbce6ff,
    flowSpeed: 0.06,
    roughness: 0.16,
    surfaceGlow: 0.1,
    mist: 0xdff4ff,
    molten: false,
  },
  stormpeak: {
    deep: 0x3b120c,
    shallow: 0xd93a14,
    foam: 0xffc845,
    fall: 0xff6e1a,
    flowSpeed: 0.36,
    roughness: 0.62,
    surfaceGlow: 1.45,
    mist: 0x45322e,
    molten: true,
  },
};

const _scratch = new Color();

function brookColourUniform(hex: number) {
  _scratch.setHex(hex);
  return uniform(new Vector3(_scratch.r, _scratch.g, _scratch.b));
}

function setBrookHex(target: Vector3, hex: number): void {
  _scratch.setHex(hex);
  target.set(_scratch.r, _scratch.g, _scratch.b);
}

/** Live TSL uniforms shared by the island brook material across all cached grounds. */
export const BROOK_UNIFORMS = {
  deep: brookColourUniform(BROOK_BIOMES.highmeadow.deep),
  shallow: brookColourUniform(BROOK_BIOMES.highmeadow.shallow),
  foam: brookColourUniform(BROOK_BIOMES.highmeadow.foam),
  fall: brookColourUniform(BROOK_BIOMES.highmeadow.fall),
  flowSpeed: uniform(BROOK_BIOMES.highmeadow.flowSpeed),
  roughness: uniform(BROOK_BIOMES.highmeadow.roughness),
  surfaceGlow: uniform(BROOK_BIOMES.highmeadow.surfaceGlow),
} as const;

/** Updates all live brook shader uniforms to match `biome`. */
export function applyBrookBiome(biome: BiomeId): void {
  const look = BROOK_BIOMES[biome];
  setBrookHex(BROOK_UNIFORMS.deep.value, look.deep);
  setBrookHex(BROOK_UNIFORMS.shallow.value, look.shallow);
  setBrookHex(BROOK_UNIFORMS.foam.value, look.foam);
  setBrookHex(BROOK_UNIFORMS.fall.value, look.fall);
  BROOK_UNIFORMS.flowSpeed.value = look.flowSpeed;
  BROOK_UNIFORMS.roughness.value = look.roughness;
  BROOK_UNIFORMS.surfaceGlow.value = look.surfaceGlow;
}

/** How many puffs of spray and mist the fall gives off each second. */
const PUFFS_A_SECOND = 6;

export class Brook {
  readonly group = new Group();

  readonly #mesh: Mesh | null = null;
  readonly #material: MeshStandardNodeMaterial | null = null;
  readonly #ownsMaterial: boolean;
  readonly #fall: BrookFall | null = null;
  #biome: BiomeId = 'highmeadow';
  /** Counts up to the next puff. */
  #due = 0;
  /** Counts up to the next rising spillover mist plume puff. */
  #plumeDue = 0;

  constructor(
    shape: IslandShape,
    noise: Texture,
    atmosphere: Atmosphere,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'brook';
    this.#ownsMaterial = sharedMaterial === undefined;
    const course = brookCourse(shape);
    const geometry = buildBrookGeometry(shape);
    // An island with no shoulder wide enough has no brook.
    if (course === null || geometry === null) return;
    this.#fall = brookFall(shape, course);
    this.#material = sharedMaterial ?? createBrookMaterial(noise, atmosphere);
    this.#mesh = new Mesh(geometry, this.#material);
    this.#mesh.name = 'brook water';
    this.#mesh.receiveShadow = true;
    // See-through things stay out of the cheap first pass (see layers.ts).
    this.#mesh.layers.set(LAYER_FINE);
    this.group.add(this.#mesh);
  }

  /** Switches stream colours, flow speed, ice/lava shader look, and fall mist to `biome`. */
  setBiome(biome: BiomeId): void {
    this.#biome = biome;
    applyBrookBiome(biome);
  }

  /**
   * Gives off spray where the water leaps from the coast, and mist where the
   * fall thins away, so that it ends in a soft cloud and not at a line.
   */
  update(seconds: number, particles: Particles): void {
    const fall = this.#fall;
    if (fall === null) return;
    const cap = typeof particles.capacity === 'number' ? particles.capacity : 1408;
    const hasHeadroom = particles.count < cap * 0.6;
    if (!hasHeadroom) return;

    const look = BROOK_BIOMES[this.#biome];
    // Frozen Frostspire falls drift slowly; water and molten falls emit active mist/steam.
    const rate = this.#biome === 'frostspire' ? PUFFS_A_SECOND * 0.35 : PUFFS_A_SECOND;
    // After a long pause, do not make up for all the puffs that were missed.
    this.#due = Math.min(3, this.#due + seconds * rate);
    const random = particles.random;
    while (this.#due >= 1) {
      this.#due -= 1;
      const spray = random() < 0.3;
      const when = spray ? 0.05 + random() * 0.3 : FALL_SECONDS * (0.5 + random() * 0.42);
      const { out, drop } = fallReach(when);
      const wide = fall.half * (spray ? 0.9 : 2.2);
      const side = (random() * 2 - 1) * wide;
      const x = fall.x + fall.outX * out - fall.outZ * side;
      const z = fall.z + fall.outZ * out + fall.outX * side;
      if (look.molten && spray) {
        particles.light({
          x,
          y: fall.y - drop + 0.12,
          z,
          vx: fall.outX * (0.7 + random() * 0.7),
          vy: 0.7 + random() * 1.1,
          vz: fall.outZ * (0.7 + random() * 0.7),
          size: 0.16 + random() * 0.14,
          grow: 0.04,
          life: 0.7 + random() * 0.45,
          colour: random() < 0.5 ? 0xff7b24 : 0xffcc4d,
          bright: 2.6,
          gravity: 1.8,
        });
      } else if (spray) {
        particles.dust({
          x,
          y: fall.y - drop + 0.1,
          z,
          vx: fall.outX * 0.7,
          vy: 0.5 + random() * 0.5,
          vz: fall.outZ * 0.7,
          size: 0.3 + random() * 0.25,
          grow: 0.9,
          life: 0.6 + random() * 0.4,
          colour: look.mist,
          alpha: 0.4,
          gravity: 2.5,
        });
      } else {
        particles.dust({
          x,
          y: fall.y - drop,
          z,
          vx: fall.outX * 0.5,
          // Molten ash steam drifts gently upward; cool mist falls with the water.
          vy: look.molten ? 0.6 + random() * 0.8 : -(2.5 + random() * 2.5),
          vz: fall.outZ * 0.5,
          size: 1.6 + random() * 1.2,
          grow: 4.5,
          life: 2.4 + random() * 1.4,
          colour: look.mist,
          alpha: look.molten ? 0.28 : 0.2,
          drag: 0.6,
        });
      }
    }

    // Soft rising biome-tinted mist plume right at the cliff spillover lip.
    const plumeRate = this.#biome === 'frostspire' ? 1.1 : 3.2;
    this.#plumeDue = Math.min(2, this.#plumeDue + seconds * plumeRate);
    while (this.#plumeDue >= 1) {
      this.#plumeDue -= 1;
      const side = (random() * 2 - 1) * fall.half * 1.25;
      const push = 0.2 + random() * 0.75;
      const px = fall.x + fall.outX * push - fall.outZ * side;
      const py = fall.y + 0.08 + random() * 0.35;
      const pz = fall.z + fall.outZ * push + fall.outX * side;
      const plumeColour =
        this.#biome === 'suncrest' ? 0xf7e6be : this.#biome === 'stormpeak' ? 0x6b453a : look.mist;
      particles.dust({
        x: px,
        y: py,
        z: pz,
        vx: fall.outX * (0.35 + random() * 0.45) - fall.outZ * (random() - 0.5) * 0.35,
        vy: 0.48 + random() * 0.68,
        vz: fall.outZ * (0.35 + random() * 0.45) + fall.outX * (random() - 0.5) * 0.35,
        size: 0.85 + random() * 0.55,
        grow: 2.2 + random() * 1.1,
        life: 1.6 + random() * 0.85,
        colour: plumeColour,
        alpha: look.molten ? 0.26 : 0.22,
        gravity: -0.14,
        drag: 0.45,
      });
      if (look.molten && random() < 0.55) {
        particles.light({
          x: px,
          y: py + 0.1,
          z: pz,
          vx: fall.outX * 0.4 + (random() - 0.5) * 0.5,
          vy: 0.9 + random() * 0.9,
          vz: fall.outZ * 0.4 + (random() - 0.5) * 0.5,
          size: 0.22 + random() * 0.16,
          grow: 0.06,
          life: 0.9 + random() * 0.5,
          colour: random() < 0.5 ? 0xff8a36 : 0xffcb57,
          bright: 2.1,
          alpha: 0.78,
          gravity: -0.25,
          drag: 0.3,
        });
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh?.geometry.dispose();
    if (this.#ownsMaterial) this.#material?.dispose();
  }
}

export function createBrookMaterial(
  noise: Texture,
  atmosphere: Atmosphere,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.transparent = true;
  material.depthWrite = false;
  // The fall is seen from both sides.
  material.side = DoubleSide;
  // The water lies a finger's width above the land. This keeps the two from flickering.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;

  const flow: Vec2Node = uv();
  const mark: Vec3Node = attribute('color', 'vec3');
  const across: FloatNode = flow.x;
  const falling: FloatNode = mark.x;
  const bank: FloatNode = mark.y;
  const solid: FloatNode = mark.z;
  // The pattern rides along with the stream at the active biome's flow speed.
  const ride: FloatNode = flow.y.sub(atmosphere.time.mul(BROOK_UNIFORMS.flowSpeed));
  // The pool at the head is nearly still. The stream below it runs.
  const running = smoothstep(1.4, 3.6, flow.y);

  // Two soft noises, drawn out long in the way the water runs, so that they
  // read as threads on the current and not as blots.
  const first: Vec4Node = texture(noise, vec2(across.mul(0.41).add(0.2), ride.mul(0.11)));
  const second: Vec4Node = texture(
    noise,
    vec2(across.mul(0.67).add(0.63), ride.mul(0.17).add(across.mul(0.04))),
  );
  // In the fall the threads are broad ropes of white water, seen from far off.
  const ropes: Vec4Node = texture(noise, vec2(across.mul(0.19).add(0.41), ride.mul(0.3)));
  const strands: Vec4Node = texture(noise, vec2(across.mul(0.47).add(0.07), ride.mul(0.52)));
  const ripple: FloatNode = mix(
    first.r.mul(0.55).add(second.g.mul(0.45)),
    ropes.r.mul(0.65).add(strands.b.mul(0.35)),
    falling,
  );

  // Deep in the middle, pale in the shallows, driven by active biome uniforms.
  const shallows = smoothstep(0.35, 1.0, clamp(abs(across), 0, 1));
  let water: Vec3Node = mix(BROOK_UNIFORMS.deep, BROOK_UNIFORMS.shallow, shallows);
  water = water.mul(mix(float(0.92), float(1.1), ripple));
  water = mix(water, BROOK_UNIFORMS.fall, falling.mul(0.5));
  // Threads of foam / frost veins / bright magma cracks.
  const foamFrom = mix(mix(float(0.74), float(0.63), running), float(0.5), falling);
  const foam = smoothstep(
    foamFrom.sub(0.05),
    foamFrom.add(0.05),
    ripple.add(shallows.mul(0.1)),
  ).mul(mix(float(0.6), float(0.95), falling));
  water = mix(water, BROOK_UNIFORMS.foam, foam);

  // The banks: wet pebbles and sand driven by active biome palette.
  const ground: Vec4Node = texture(noise, positionWorld.xz.mul(0.9));
  const ragged: Vec4Node = texture(noise, positionWorld.xz.mul(0.37).add(vec2(0.13, 0.57)));
  const pebbles: Vec3Node = mix(
    PALETTE_UNIFORMS.sand.mul(0.82),
    PALETTE_UNIFORMS.sand,
    ground.r,
  ).mul(mix(float(0.82), float(1.08), ground.b));
  const onBank = smoothstep(0.0, 0.1, bank);
  material.colorNode = mix(water, pebbles, onBank);

  const bankShows = smoothstep(0.3, 0.95, bank.add(ragged.g.sub(0.5).mul(0.55))).oneMinus();
  // As the fall thins it breaks into streamers before it is gone. Between
  // the threads of foam it is a little see-through all the way down.
  const thinning = solid.oneMinus();
  const streamers = smoothstep(thinning.mul(0.62), thinning.mul(0.62).add(0.14), ripple);
  const sheer = mix(float(1), mix(float(0.74), float(1), foam), falling);
  material.opacityNode = bankShows
    .mul(streamers)
    .mul(sheer)
    .mul(smoothstep(0, 0.12, solid));

  // Still water/ice catches the sun; foam and pebbles stay matte.
  material.roughnessNode = mix(
    mix(BROOK_UNIFORMS.roughness, float(0.9), foam),
    float(0.95),
    onBank,
  );
  material.metalnessNode = float(0);
  // Falling water scatters light; Stormpeak lava fissures glow incandescently across the stream!
  const fallGlow: Vec3Node = mix(BROOK_UNIFORMS.fall, BROOK_UNIFORMS.foam, foam).mul(
    falling.mul(0.22).mul(atmosphere.glow),
  );
  // Crisp luminous whitewater (or molten crest) lip glint right where the brook plunges over the rim.
  const lipBand: FloatNode = smoothstep(0.02, 0.22, falling)
    .mul(smoothstep(0.22, 0.62, falling).oneMinus())
    .mul(onBank.oneMinus());
  const lipShimmer: FloatNode = smoothstep(0.32, 0.78, ripple.add(foam.mul(0.45)));
  const lipCrest: Vec3Node = mix(BROOK_UNIFORMS.foam, atmosphere.sunColour.rgb, 0.22)
    .mul(lipBand)
    .mul(lipShimmer)
    .mul(0.55)
    .mul(atmosphere.glow);
  const magmaGlow: Vec3Node = mix(BROOK_UNIFORMS.shallow, BROOK_UNIFORMS.foam, foam)
    .mul(ripple.mul(0.65).add(0.35))
    .mul(onBank.oneMinus())
    .mul(BROOK_UNIFORMS.surfaceGlow)
    .mul(atmosphere.glow);
  // Animated sunlight caustics shimmer masked to shallow running water.
  // Modulated by flowSpeed so Frostspire ice shows subtle crystalline glints
  // while Stormpeak retains its molten magma glow.
  const causticDrift: FloatNode = atmosphere.time.mul(max(BROOK_UNIFORMS.flowSpeed, 0.12));
  const causticA: Vec4Node = texture(
    noise,
    vec2(
      across.mul(1.15).add(causticDrift.mul(0.09)),
      flow.y.mul(0.42).sub(causticDrift.mul(0.26)),
    ),
  );
  const causticB: Vec4Node = texture(
    noise,
    vec2(
      across.mul(1.45).sub(causticDrift.mul(0.07)).add(0.37),
      flow.y.mul(0.55).sub(causticDrift.mul(0.19)).add(0.61),
    ),
  );
  const causticWeb: FloatNode = clamp(
    pow(max(causticA.b.mul(causticB.a), 1e-5), float(2.6)).mul(3.8),
    0,
    1.6,
  );
  const nonMolten: FloatNode = smoothstep(0.25, 0.85, BROOK_UNIFORMS.surfaceGlow).oneMinus();
  const shallowMask: FloatNode = onBank
    .oneMinus()
    .mul(falling.oneMinus())
    .mul(shallows.mul(0.55).add(0.45));
  const sunHeight: FloatNode = smoothstep(0.05, 0.3, atmosphere.sunDirection.y);
  const causticStrength: FloatNode = mix(
    float(0.18),
    float(0.34),
    smoothstep(0.08, 0.65, BROOK_UNIFORMS.flowSpeed),
  );
  const caustics: Vec3Node = mix(atmosphere.sunColour.rgb, BROOK_UNIFORMS.foam, 0.3)
    .mul(causticWeb)
    .mul(shallowMask)
    .mul(nonMolten)
    .mul(sunHeight)
    .mul(causticStrength)
    .mul(atmosphere.glow);
  // Crisp sunlit diamond glints sparkling across stream ripples & Frostspire glacier ice.
  const sunGlint: FloatNode = clamp(
    pow(max(causticA.r.mul(causticB.g), float(1e-5)), float(4.0)).mul(float(4.8)),
    float(0.0),
    float(1.35),
  );
  const glintColour: Vec3Node = mix(atmosphere.sunColour.rgb, vec3(1.0, 0.99, 0.96), float(0.45))
    .mul(sunGlint)
    .mul(onBank.oneMinus())
    .mul(falling.oneMinus())
    .mul(nonMolten)
    .mul(sunHeight)
    .mul(float(0.42))
    .mul(atmosphere.glow);
  material.emissiveNode = fallGlow.add(lipCrest).add(magmaGlow).add(caustics).add(glintColour);
  // Small ripples tip the surface this way and that, so the light plays on it.
  const tip = vec3(first.g.sub(0.5), 0, second.r.sub(0.5)).mul(
    onBank
      .oneMinus()
      .mul(falling.oneMinus())
      .mul(mix(float(0.2), float(0.5), running)),
  );
  material.normalNode = transformNormalByViewMatrix(
    normalize(normalWorldGeometry.add(tip)),
    cameraViewMatrix,
  );
  return material;
}
