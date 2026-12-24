/**
 * The island you play on: its ground and the rock beneath it, with their
 * materials.
 *
 * Both are painted rather than photographed. The ground is a meadow of
 * hand-mixed greens that drift from dry to rich, with worn earth here and
 * there, and a paler, drier ring around it where squads land. The rock is
 * warm beige boulders with moss creeping down from the lip. A photo scan of
 * grass or stone only adds a faint, blurred grain, so that the picture stays
 * soft, like a painting.
 */
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  dot,
  float,
  fwidth,
  int,
  length,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  transformNormalByViewMatrix,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  Vector2,
  Vector3,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { MaterialLayers } from '../assets/textures.ts';
import { GRAIN_BLUR, GRAIN_STRENGTH, GRAIN_STRETCH, grainOf, wash } from '../materials/paint.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import type { NoiseField } from './cover.ts';
import {
  ISLAND_DETAIL,
  buildRockGeometry,
  buildTopGeometry,
  type IslandDetail,
  type IslandShape,
} from './island-shape.ts';
import { PALETTE_UNIFORMS, groundNoise, meadowAt, meadowFacing, meadowPaint } from './palette.ts';
import { buildBoulderGeometry, type Scatter } from './woods-shape.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** A blurred sample of one scanned material, as gentle light and dark around 1. */
function grain(
  layers: MaterialLayers,
  name: string,
  uv: Vec2Node,
  strength = GRAIN_STRENGTH,
): FloatNode {
  const layer = layers.names.indexOf(name);
  if (layer < 0) throw new Error(`The ${name} texture is missing.`);
  const repeat = (layers.repeats[layer] ?? 3) * GRAIN_STRETCH;
  const average = layers.averages[layer] ?? [0.2, 0.2, 0.2];
  const sample: Vec4Node = texture(layers.colour, uv.div(repeat))
    .depth(int(layer))
    .bias(float(GRAIN_BLUR));
  return grainOf(sample.rgb, vec3(average[0], average[1], average[2]), strength);
}

export interface IslandTextures {
  readonly layers: MaterialLayers;
  readonly noise: Texture;
  /** The same noise, readable on the processor. */
  readonly noiseField: NoiseField;
}

export class Island {
  readonly group = new Group();
  /** How strongly the build grid shows on the ground, 0 to 1. For build mode. */
  readonly gridOpacity = uniform(0);
  /** How strongly the landing ring is lit up, 0 to 1. For choosing where a squad lands. */
  readonly ringGlow = uniform(0);
  /**
   * Where the build grid is brightest: round the building in the player's
   * hand, so the tiles it will cover stand out. Its x and z in three.js
   * space, then how strongly, 0 to 1.
   */
  readonly gridFocus = uniform(new Vector3(0, 0, 0));

  readonly #ground: Mesh;
  readonly #rock: Mesh;
  readonly #boulders: Mesh;
  readonly #ownsRockMaterial: boolean;

  constructor(
    shape: IslandShape,
    scatter: Scatter,
    textures: IslandTextures,
    detail: IslandDetail = ISLAND_DETAIL.full,
    sharedRockMaterial?: MeshStandardNodeMaterial,
    atmosphere?: Atmosphere,
  ) {
    this.group.name = 'island';
    this.#ownsRockMaterial = sharedRockMaterial === undefined;
    this.#ground = new Mesh(
      buildTopGeometry(shape, detail),
      this.#groundMaterial(shape, textures, atmosphere),
    );
    this.#ground.name = 'island ground';
    this.#ground.receiveShadow = true;
    // The play ground throws its shadow onto the shoulders below it.
    this.#ground.castShadow = true;
    const rockMaterial = sharedRockMaterial ?? createRockMaterial(textures);
    this.#rock = new Mesh(buildRockGeometry(shape, detail), rockMaterial);
    this.#rock.name = 'island rock';
    this.#rock.receiveShadow = true;
    this.#rock.castShadow = true;
    // Loose boulders on the shoulders are the same stone as the cliffs.
    this.#boulders = new Mesh(buildBoulderGeometry(scatter, shape.seed), rockMaterial);
    this.#boulders.name = 'island boulders';
    this.#boulders.receiveShadow = true;
    this.#boulders.castShadow = true;
    this.group.add(this.#ground, this.#rock, this.#boulders);
  }

  dispose(): void {
    this.#boulders.geometry.dispose();
    this.#ground.geometry.dispose();
    (this.#ground.material as MeshStandardNodeMaterial).dispose();
    this.#rock.geometry.dispose();
    if (this.#ownsRockMaterial) (this.#rock.material as MeshStandardNodeMaterial).dispose();
  }

  #groundMaterial(
    shape: IslandShape,
    { layers, noise }: IslandTextures,
    atmosphere?: Atmosphere,
  ): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial();
    const xz: Vec2Node = positionWorld.xz;
    const centre = uniform(new Vector2(shape.centreX, shape.centreZ));
    const fromCentre = length(xz.sub(centre));

    const at = groundNoise(noise, xz);
    const { broad, patch, speckle, clump } = at;

    // Where the meadow gives way to the landing ring. The line wanders by
    // about a tile so it reads as worn ground, not a painted circle.
    // These masks are worked out again in cover.ts, for planting the grass.
    const wander = patch.g.sub(0.5).mul(1.7).add(speckle.r.sub(0.5).mul(0.5));
    const ring = smoothstep(
      shape.buildRadius - 0.45,
      shape.buildRadius + 0.75,
      fromCentre.add(wander),
    );
    // The lip of the play ground is bare stone, where nothing grows.
    const coast = smoothstep(shape.rimRadius - 0.1, shape.rimRadius + 0.55, fromCentre);
    // Worn patches of bare earth in the meadow, small and soft-edged.
    const bareSoil = smoothstep(0.76, 0.9, broad.r.mul(0.5).add(patch.b.mul(0.5)));
    const stony = smoothstep(0.56, 0.8, patch.a.mul(0.85).add(speckle.g.mul(0.15)));
    // Wider than the patches where blades are planted, so the blades stand on green.
    const tufts = smoothstep(0.16, 0.46, patch.r.mul(0.82).add(speckle.b.mul(0.18)));
    const meadow = ring.oneMinus();

    const green = meadowAt(at, ring);
    const earth = wash(PALETTE_UNIFORMS.earth, broad.b, clump.g);
    const sand = wash(PALETTE_UNIFORMS.sand, patch.b, clump.g);
    const stone = wash(PALETTE_UNIFORMS.stone, patch.g, clump.b);

    // Subtle sunlit cobblestone Sanctuary plaza beneath the Starheart + worn radial stone tracks
    // break up meadow flatness and ground the central fortress organically into the island.
    const plazaDist = fromCentre.add(patch.b.sub(0.5).mul(0.85));
    const plazaRing = smoothstep(3.4, 5.4, plazaDist).oneMinus().mul(meadow);
    const cobbleCell = xz.mul(1.65).fract().sub(0.5).abs();
    const cobbleMortar = smoothstep(0.36, 0.48, max(cobbleCell.x, cobbleCell.y));
    const cobbleHeight = cobbleMortar.oneMinus().mul(0.75).add(speckle.r.mul(0.25));
    const mossInCracks = smoothstep(
      0.18,
      0.62,
      plazaDist.div(5.6).add(cobbleHeight.oneMinus().mul(0.55)),
    );
    const plazaStone = mix(stone.mul(0.96), stone.mul(0.74), cobbleMortar);
    const plazaColour = mix(plazaStone, green.mul(0.92), mossInCracks.mul(0.42));

    // Four cardinal cobblestone pilgrimage paths radiating subtly toward the landing ring.
    const rel = xz.sub(centre);
    const axisBand = smoothstep(0.45, 1.55, abs(rel.x).min(abs(rel.y))).oneMinus();
    const pathSpan = smoothstep(3.8, 5.2, fromCentre).mul(
      smoothstep(13.5, 17.2, fromCentre).oneMinus(),
    );
    const pathMask = axisBand
      .mul(pathSpan)
      .mul(smoothstep(0.34, 0.72, patch.g.add(speckle.r.mul(0.35))))
      .mul(0.36);

    // The landing ring: drier grass, with sandy earth showing through in
    // places and a few flat pale stones. It is still a meadow, as green to
    // the rim as the painting is.
    let ringColour: Vec3Node = mix(sand, green, tufts.mul(0.94));
    ringColour = mix(ringColour, stone, stony.mul(0.3));
    let colour: Vec3Node = mix(green, earth, bareSoil.mul(0.7));
    colour = mix(colour, plazaColour, plazaRing.mul(0.72));
    colour = mix(colour, mix(stone, earth, 0.45), pathMask);
    colour = mix(colour, ringColour, ring);
    colour = mix(colour, stone, coast.mul(0.85));

    // Beyond the rim the land steps down to wooded shoulders: rich green
    // where it lies level, bare stone where it is steep.
    const lie: Vec3Node = normalize(normalWorldGeometry);
    const level = smoothstep(0.6, 0.88, lie.y);
    const low = smoothstep(0.2, 0.7, positionWorld.y.negate());
    // In places the green climbs the step, so it is not one clean band of stone.
    const creep = smoothstep(0.42, 0.66, patch.b.mul(0.6).add(speckle.g.mul(0.4)));
    const wooded = low.mul(mix(level, float(1), creep.mul(0.85)));
    const lush = broad.g.mul(0.35).add(patch.r.mul(0.3)).add(0.3);
    const undergrowth = wash(meadowPaint(lush, float(0)), speckle.a, clump.r).mul(0.94);
    colour = mix(colour, undergrowth, wooded);
    // Dirt gathers at the foot of the step.
    colour = colour.mul(mix(float(1), float(0.8), low.mul(level.oneMinus())));

    // How much of this spot is grass, for the soft lumps below.
    const grassy = meadow
      .mul(bareSoil.mul(0.7).oneMinus())
      .add(ring.mul(tufts).mul(0.66))
      .mul(coast.oneMinus())
      .add(wooded);

    // The faintest tooth of real grass, so the paint is not perfectly smooth up close.
    colour = colour.mul(grain(layers, 'grass', xz, 0.14));

    // Suncrest Mesa: wind-carved oblique sandstone dune ripples across open canyon ground.
    const duneCoord = xz.x.mul(1.15).add(xz.y.mul(0.55)).add(patch.b.mul(3.4));
    const duneWave = sin(duneCoord).mul(0.5).add(0.5);
    const duneBand = smoothstep(0.28, 0.86, duneWave)
      .mul(plazaRing.oneMinus())
      .mul(coast.oneMinus())
      .mul(PALETTE_UNIFORMS.desertSheen);
    colour = colour.mul(mix(float(1.0), float(1.13), duneBand.mul(0.65)));

    // Gentle drifting cloud-shadow dapples sweeping across the sky-island meadow so
    // sunlight shifts organically over time without interfering with combat silhouettes.
    if (atmosphere !== undefined) {
      const cloudDrift = vec2(atmosphere.wind.x, atmosphere.wind.y).mul(atmosphere.time).mul(0.018);
      const dapple = texture(noise, xz.mul(0.016).sub(cloudDrift));
      const cloudShadow = smoothstep(0.46, 0.78, dapple.r.mul(0.65).add(dapple.g.mul(0.35)));
      const sunUp = smoothstep(0.06, 0.28, atmosphere.sunDirection.y);
      colour = colour.mul(mix(float(1.02), float(0.86), cloudShadow.mul(sunUp)));
    }

    // The build grid: refined gilded architectural guidelines, whisper-soft across
    // the meadow so painterly grass breathes, and focused crisply around the active piece.
    const toEdge = xz.fract().sub(0.5).abs().oneMinus().sub(0.5);
    const pixel = max(fwidth(xz), vec2(0.0005, 0.0005));
    const width = max(pixel.mul(0.95), vec2(0.016, 0.016));
    const lines = vec2(1, 1).sub(smoothstep(width.sub(pixel), width.add(pixel), toEdge));
    const tooSmall = smoothstep(0.22, 0.48, max(pixel.x, pixel.y)).oneMinus();
    const focus = this.gridFocus;
    const near = smoothstep(1.2, 6.8, length(xz.sub(focus.xy))).oneMinus();
    const far = smoothstep(0.03, 0.16, max(pixel.x, pixel.y));
    const baseStrength = mix(float(0.11), float(0.19), far);
    const strength = mix(baseStrength, float(0.72), near.mul(focus.z));
    const line = max(lines.x, lines.y).mul(tooSmall).mul(strength);
    const grid = line.mul(this.gridOpacity).mul(meadow);
    colour = mix(colour, vec3(0.98, 0.86, 0.56), grid.mul(0.46));

    material.colorNode = colour;
    // Biome micro-roughness: damp lush meadow hollows read slightly smoother (0.84)
    // while dry sandy landing rings and bare cliff stone stay chalky matte (0.95).
    const meadowDamp = grassy.mul(clump.r.mul(0.6).add(broad.g.mul(0.4))).mul(ring.oneMinus());
    const dryGround = max(ring.mul(tufts.oneMinus()), coast);
    material.roughnessNode = clamp(
      mix(float(0.91), float(0.84), clamp(meadowDamp, 0, 1))
        .add(dryGround.mul(0.05))
        .add(speckle.b.sub(0.5).mul(0.03)),
      0.84,
      0.95,
    );
    material.metalnessNode = float(0);
    // The ground faces the way its shape does, plus the meadow's soft lumps.
    const facing = normalize(lie.add(meadowFacing(at, grassy)).sub(vec3(0, 1, 0)));
    material.normalNode = transformNormalByViewMatrix(facing, cameraViewMatrix);
    // A soft light on the ring and a crisp inner-border shimmer while the player chooses where to land.
    const ringEdge = ring.mul(ring.oneMinus()).mul(4);
    let groundEmissive: Vec3Node = vec3(1.0, 0.86, 0.5)
      .mul(ring.mul(0.24).add(ringEdge.mul(0.22)).mul(this.ringGlow))
      .add(vec3(1.0, 0.95, 0.8).mul(grid.mul(0.16)));

    // Biome micro-surface detail (0 extra draw calls):
    // 1. Frostspire: delicate sunlit diamond-dust ice crystal glints across snowfields.
    const glintTime = atmosphere !== undefined ? atmosphere.time.mul(0.55) : float(0);
    const glintSample = texture(noise, xz.mul(0.83).add(vec2(glintTime.mul(0.02), 0)));
    const snowSparkle = pow(
      max(smoothstep(0.72, 0.98, glintSample.r.mul(glintSample.g).mul(1.38)), 1e-5),
      float(3.0),
    )
      .mul(grassy)
      .mul(PALETTE_UNIFORMS.snowCap);
    groundEmissive = groundEmissive.add(vec3(0.84, 0.95, 1.0).mul(snowSparkle).mul(0.55));

    // 2. Stormpeak: faint glowing volcanic ember fissures peeking through obsidian bare earth & rim rock.
    const fissureNoise = texture(noise, xz.mul(0.14)).b;
    const groundFissure = smoothstep(0.0, 0.055, abs(fissureNoise.sub(0.5)))
      .oneMinus()
      .mul(max(bareSoil, coast.mul(0.85)))
      .mul(PALETTE_UNIFORMS.calderaGlow);
    const emberBeat =
      atmosphere !== undefined
        ? sin(atmosphere.time.mul(1.7).add(xz.x.mul(0.25)))
            .mul(0.22)
            .add(0.82)
        : float(0.85);
    groundEmissive = groundEmissive.add(
      vec3(1.15, 0.32, 0.06).mul(groundFissure).mul(emberBeat).mul(0.58),
    );

    // 3. Suncrest: warm gilded quartz/mica desert glints catching afternoon sunlight across sand & mesa stone.
    const suncrestMica = pow(
      max(smoothstep(0.74, 0.99, glintSample.b.mul(glintSample.a).mul(1.36)), 1e-5),
      float(3.2),
    )
      .mul(coast.oneMinus())
      .mul(PALETTE_UNIFORMS.desertSheen);
    groundEmissive = groundEmissive.add(vec3(1.0, 0.84, 0.48).mul(suncrestMica).mul(0.46));

    material.emissiveNode = groundEmissive;
    return material;
  }
}

export function createRockMaterial(
  { layers, noise }: IslandTextures,
  atmosphere?: Atmosphere,
  simplified = false,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world: Vec3Node = positionWorld;
  const facing: Vec3Node = normalize(normalWorldGeometry);
  const painted: Vec3Node = attribute('color', 'vec3');
  const crease = painted.x;
  const moss = painted.y;
  const depth = painted.z;

  // The stone's grain is projected along each axis and the three are mixed
  // by which way the rock faces, so it never smears down a cliff.
  const share = pow(max(facing.abs(), vec3(1e-5)), vec3(5));
  const shares = share.div(share.x.add(share.y).add(share.z));
  const stoneGrain = grain(layers, 'rock', world.zy)
    .mul(shares.x)
    .add(grain(layers, 'rock', world.xz).mul(shares.y))
    .add(grain(layers, 'rock', world.xy).mul(shares.z));

  const drift: Vec4Node = texture(noise, world.xz.mul(0.031).add(world.y.mul(0.017)));
  const dab: Vec4Node = texture(noise, world.xz.mul(0.19).add(world.y.mul(0.13)));
  // Warm beige in some beds, cooler and greyer in others.
  let colour: Vec3Node = mix(
    PALETTE_UNIFORMS.stone,
    PALETTE_UNIFORMS.stoneCool,
    smoothstep(0.4, 0.62, drift.r),
  );
  colour = wash(colour, drift.a, dab.r).mul(stoneGrain);
  // Rock that faces the sky takes the sun squarely. It is painted a shade
  // deeper, so boulder tops come out warm beige and not chalk white.
  colour = colour.mul(mix(float(1), float(0.74), smoothstep(0.25, 0.9, facing.y)));
  // Creases hold dirt and shadow.
  colour = mix(colour, PALETTE_UNIFORMS.crease, crease.mul(0.7));
  // Painterly horizontal sedimentary strata carved into steep floating cliff walls
  // (0 extra draw calls; gives geological scale and layered hand-painted depth).
  const cliffFace = smoothstep(0.18, 0.72, facing.y).oneMinus();
  const strataWave = sin(world.y.mul(1.75).add(drift.r.mul(3.1)).add(dab.g.mul(0.9)))
    .mul(0.5)
    .add(0.5);
  const strataBand = smoothstep(0.28, 0.76, strataWave);
  const strataEdge = smoothstep(0.42, 0.56, strataWave).mul(
    smoothstep(0.56, 0.72, strataWave).oneMinus(),
  );
  colour = colour.mul(
    mix(
      float(1),
      mix(float(0.89), float(1.07), strataBand).sub(strataEdge.mul(0.08)),
      cliffFace.mul(0.75),
    ),
  );
  // The underside sits in its own shade and cools toward the tip.
  colour = colour.mul(mix(vec3(1), vec3(0.66, 0.72, 0.82), smoothstep(0.1, 0.9, depth)));

  // Grass and moss spill over the lip, mostly where the rock faces the sky.
  const mossy = smoothstep(0.4, 0.66, moss.add(drift.g.sub(0.5).mul(0.55)).add(facing.y.mul(0.3)));
  // A dark damp line where the green gives out.
  const damp = smoothstep(0.16, 0.4, moss.add(drift.g.sub(0.5).mul(0.55))).mul(mossy.oneMinus());
  colour = colour.mul(mix(vec3(1), vec3(0.72, 0.68, 0.6), damp));
  const green = wash(meadowPaint(drift.b, float(0.5)), dab.g, dab.b).mul(0.9);
  colour = mix(colour, green, mossy);

  material.colorNode = colour;
  // Slightly smoother damp mossy crevices, matte dry cliff rock.
  material.roughnessNode = clamp(
    mix(float(0.93), float(0.86), max(mossy.mul(0.75), damp)),
    0.84,
    0.95,
  );
  material.metalnessNode = float(0);
  material.aoNode = mix(float(1), float(0.55), crease);
  const viewNormal: Vec3Node = normalize(transformNormalByViewMatrix(facing, cameraViewMatrix));
  material.normalNode = viewNormal;

  // Glowing Aether & Magma cliff ley-line veins threaded through steep island rock crevices
  // (0 extra draw calls; reveals the Starheart energy holding the island aloft).
  const veinNoise = texture(noise, world.xz.mul(0.082).add(vec2(world.y.mul(0.065), 0))).r;
  const veinBand = smoothstep(0.0, 0.085, abs(veinNoise.sub(0.5))).oneMinus();
  const steepCliff = smoothstep(0.12, 0.65, facing.y).oneMinus();
  const belowRim = smoothstep(0.06, 0.42, depth);
  const veinMask = veinBand.mul(steepCliff).mul(belowRim).mul(mossy.oneMinus());
  const veinPulse =
    atmosphere !== undefined
      ? sin(atmosphere.time.mul(1.8).add(world.x.mul(0.22)).add(world.z.mul(0.17)))
          .mul(0.24)
          .add(0.86)
      : float(0.9);
  const veinStrength = mix(float(0.52), float(1.45), PALETTE_UNIFORMS.calderaGlow);
  let rockGlow: Vec3Node = PALETTE_UNIFORMS.veinColour
    .mul(veinMask)
    .mul(veinPulse)
    .mul(veinStrength);

  // Sub-Island Starheart Gravity-Core Underglow: soft biome-tinted aether/caldera radiance
  // pulsing through the tapering subterranean underside spires holding each island aloft (0 extra draw calls).
  const coreDepth: FloatNode = smoothstep(0.42, 0.92, depth);
  const coreRibs: FloatNode = smoothstep(0.28, 0.78, drift.b.mul(0.6).add(dab.a.mul(0.4)));
  const corePulse: FloatNode =
    atmosphere !== undefined
      ? sin(atmosphere.time.mul(1.35).add(depth.mul(5.2)))
          .mul(0.22)
          .add(0.88)
      : float(0.9);
  const coreStrength: FloatNode = mix(float(0.58), float(1.25), PALETTE_UNIFORMS.calderaGlow);
  rockGlow = rockGlow.add(
    PALETTE_UNIFORMS.veinColour
      .mul(coreDepth)
      .mul(coreRibs.mul(0.65).add(0.35))
      .mul(corePulse)
      .mul(coreStrength),
  );

  if (atmosphere !== undefined && !simplified) {
    // Soft biome-aware Fresnel rim sheen along upward-facing cliff lips so islands pop against the cloud sea.
    const cliffFresnel: FloatNode = pow(
      max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), 1e-5),
      float(3.0),
    );
    const lipMask: FloatNode = smoothstep(0.0, 0.65, facing.y).mul(
      smoothstep(0.05, 0.55, depth).oneMinus(),
    );
    const rimTint: Vec3Node = mix(atmosphere.horizon.rgb, atmosphere.sunColour.rgb, 0.35);
    rockGlow = rockGlow.add(
      rimTint.mul(cliffFresnel).mul(lipMask).mul(atmosphere.skyLight).mul(0.22),
    );
  }
  material.emissiveNode = rockGlow;
  return material;
}
