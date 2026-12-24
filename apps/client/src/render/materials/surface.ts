/**
 * The one material that every building, wall and prop is drawn with.
 *
 * A model says, for each of its faces, which kind of surface it is (stone,
 * timber, roof tiles and so on) and what colour it should be. That colour is
 * the picture: it is painted, not photographed. The material only adds a
 * faint, blurred grain from a scan of that kind of surface, wrapped around
 * the shape from three sides so no model needs a hand-made texture layout,
 * and a soft wash of lighter and darker as a brush would leave.
 *
 * Because every building shares this one material, a whole building is one
 * drawing command, and the graphics card never has to switch between them.
 *
 * What a model's geometry must carry:
 *   `color`    the colour of each point, in linear light
 *   `surface`  which scanned surface it uses: its place in SURFACE_NAMES
 *   `paint`    three amounts from 0 to 1: how much it takes the player's
 *              colour, how much it glows, and how metallic it is
 */
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  dot,
  float,
  int,
  max,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalWorldGeometry,
  normalize,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalByViewMatrix,
  uniform,
  uniformArray,
  userData,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  Color,
  MeshStandardNodeMaterial,
  SRGBColorSpace,
  Vector3,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { MaterialLayers } from '../assets/textures.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import { PALETTE_UNIFORMS } from '../terrain/palette.ts';
import { GRAIN_BLUR, GRAIN_STRETCH, grainOf, wash } from './paint.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** The scanned surfaces, in the order of `textures/surfaces/surfaces.json`. */
export const SURFACE_NAMES = ['stone', 'masonry', 'timber', 'roof', 'plaster', 'metal'] as const;
export type SurfaceName = (typeof SURFACE_NAMES)[number];

/** The four players' colours, by seat. */
export const TEAM_COLOURS = [0xe2483f, 0x2f6fe4, 0xf5b81f, 0x9a52d9] as const;

/**
 * How much pale chalk is mixed into a team colour before cloth is painted in
 * it, and how pale the chalk is. The finish that every picture gets deepens
 * strong colours, so cloth painted in the pure colour comes out harsh on
 * screen: cobalt `#2f6fe4` showed as `#0843da` in the sun. With the chalk in,
 * it shows as `#2676cf`, and the other three land as near to theirs.
 */
const CLOTH_CHALK = 0.28;
const CHALK = 0.78;

/** A team colour as cloth is painted in it: banners, shields, cloaks and sashes. */
export function clothColour(hex: number, out = new Color()): Color {
  const chalked = (channel: number): number => channel + (CHALK - channel) * CLOTH_CHALK;
  return out.setRGB(
    chalked(((hex >> 16) & 255) / 255),
    chalked(((hex >> 8) & 255) / 255),
    chalked((hex & 255) / 255),
    SRGBColorSpace,
  );
}

/**
 * How much of each scan's grain shows, in the order of SURFACE_NAMES. Laid
 * stones and roof tiles keep a little more of their pattern than plain plaster.
 */
const GRAIN = [0.24, 0.32, 0.3, 0.36, 0.16, 0.26] as const;
/** How rough each surface is: 1 is chalk, 0 a mirror. Nothing sparkles. */
const ROUGHNESS = [0.93, 0.92, 0.88, 0.84, 0.93, 0.55] as const;

export interface SurfaceMaterialOptions {
  /**
   * `object` fixes the grain to the model, for things that move, turn or fall
   * over. `world` fixes it to the ground, for pieces placed in rows such as
   * walls, so that neighbours do not all show the same stones.
   */
  readonly space: 'object' | 'world';
}

export class SurfaceLibrary {
  /** The colour of the player who owns what is being drawn. */
  readonly teamColour = uniform(clothColour(TEAM_COLOURS[0]));
  /** Warm gilded Fresnel silhouette rim scalar for object-space dynamic entities (`0..1`). */
  readonly gildedRim = uniform(1);

  readonly #layers: MaterialLayers;
  readonly #atmosphere: Atmosphere;
  readonly #noise: Texture;
  readonly #simplified: boolean;
  readonly #materials = new Map<string, MeshStandardNodeMaterial>();

  constructor(layers: MaterialLayers, atmosphere: Atmosphere, noise: Texture, simplified = false) {
    this.#layers = layers;
    this.#atmosphere = atmosphere;
    this.#noise = noise;
    this.#simplified = simplified;
    for (const name of SURFACE_NAMES) {
      if (!layers.names.includes(name)) throw new Error(`The ${name} texture is missing.`);
    }
  }

  /** The shared material for one way of drawing. Made once and reused. */
  material(options: SurfaceMaterialOptions): MeshStandardNodeMaterial {
    const key = options.space;
    let material = this.#materials.get(key);
    if (material === undefined) {
      material = this.#create(options);
      this.#materials.set(key, material);
    }
    return material;
  }

  dispose(): void {
    for (const material of this.#materials.values()) material.dispose();
    this.#materials.clear();
  }

  #create(options: SurfaceMaterialOptions): MeshStandardNodeMaterial {
    const layers = this.#layers;
    const material = new MeshStandardNodeMaterial();
    const inWorld = options.space === 'world';

    const tint: Vec3Node = attribute('color', 'vec3');
    const layer = int(attribute('surface', 'float').add(0.5));
    const paint: Vec3Node = attribute('paint', 'vec3');
    const team = paint.x;
    const glow = paint.y;
    const metal = paint.z;

    // The typings do not know what kind of value a list of uniforms holds.
    const pick = (values: readonly number[]): FloatNode =>
      uniformArray([...values], 'float').element(layer) as unknown as FloatNode;
    const average = uniformArray(
      layers.averages.map((c) => new Vector3(c[0], c[1], c[2])),
      'vec3',
    ).element(layer) as unknown as Vec3Node;

    const place: Vec3Node = inWorld ? positionWorld : positionGeometry;
    const where: Vec3Node = place.div(pick(layers.repeats).mul(GRAIN_STRETCH));
    const facing: Vec3Node = normalize(inWorld ? normalWorldGeometry : normalGeometry);
    // How much each of the three projections counts: mostly the one the face looks along.
    const share = pow(max(facing.abs(), vec3(1e-5)), vec3(4));
    const shares = share.div(share.x.add(share.y).add(share.z));
    const sample = (uv: Vec2Node): Vec4Node =>
      texture(layers.colour, uv).depth(layer).bias(float(GRAIN_BLUR));
    const scanned = sample(where.zy)
      .mul(shares.x)
      .add(sample(where.xz).mul(shares.y))
      .add(sample(where.xy).mul(shares.z));

    // Only the scan's light and dark is kept, faintly. The colour is the model's own.
    const grain = grainOf(scanned.rgb, average, pick(GRAIN));
    // Broad soft strokes of lighter and darker, different on every wall.
    const strokes: Vec4Node = texture(
      this.#noise,
      place.xz.mul(0.23).add(place.y.mul(0.17)).add(facing.xz.mul(0.31)),
    );
    let colour: Vec3Node = wash(tint, strokes.r, strokes.b).mul(grain);
    // Cloth in the owner's colour is modelled in grey: its light and dark shade the colour.
    const shade = max(tint.r, max(tint.g, tint.b));
    colour = mix(colour, this.teamColour.rgb.mul(grain).mul(shade), team);
    // Dirt gathers where a building or wall meets the ground, and height bleaches a little.
    // Buildings and walls stand on the island's level top, so height above it is the world's.
    const groundHeight = clamp(positionWorld.y, 0, 8);
    colour = colour
      .mul(mix(float(0.76), float(1), smoothstep(0, 0.6, groundHeight)))
      .mul(mix(float(1), float(1.07), smoothstep(1.5, 5, groundHeight)));

    // Level 1-5 progression accent (0 at L1 .. 1 at L5): bronze/gold crest sheen at L2-L3,
    // fortified trim and glowing upper runes/crenellations at L4-L5.
    const tier: FloatNode = inWorld
      ? attribute('tier', 'float')
      : (userData('tier', 'float') as unknown as FloatNode);
    const upperBand = smoothstep(inWorld ? 0.55 : 0.75, inWorld ? 1.55 : 2.3, groundHeight);
    const bronzeAccent = smoothstep(0.18, 0.55, tier).mul(upperBand);
    colour = mix(
      colour,
      colour.mul(vec3(1.12, 1.03, 0.86)),
      bronzeAccent.mul(inWorld ? 0.58 : 0.34),
    );
    // Slight fortified stonework enrichment on higher-level walls and keeps.
    colour = mix(colour, colour.mul(vec3(1.04, 1.04, 1.08)), smoothstep(0.45, 1.0, tier).mul(0.25));

    // Progressive structural battle damage (0 healthy .. 1 critical).
    // Every mesh sharing `space: 'object'` initializes `userData.damage = 0`.
    // Guarded strictly on `!inWorld` so world-space walls never emit 3-literal `smoothstep`
    // or waste noise texture fetches.
    let damage: FloatNode | null = null;
    let lowerStone: FloatNode | null = null;
    let sootMask: FloatNode | null = null;
    if (!inWorld) {
      damage = clamp(userData('damage', 'float') as unknown as FloatNode, 0, 1);
      lowerStone = smoothstep(0.2, 2.6, groundHeight).oneMinus();
      const sootNoise = strokes.r.mul(0.65).add(strokes.g.mul(0.35));
      sootMask = damage
        .mul(lowerStone.mul(0.75).add(0.25))
        .mul(smoothstep(0.2, 0.78, sootNoise.add(damage.mul(0.45))))
        .mul(0.62);
      colour = mix(colour, colour.mul(vec3(0.42, 0.39, 0.37)), sootMask);
    }

    // A struck building flashes pale for an instant. Single buildings keep
    // the amount in their own `userData.flash`. Pieces drawn many at a time,
    // such as walls, carry one amount each in a `flash` attribute.
    const flash = inWorld
      ? (attribute('flash', 'float') as FloatNode)
      : (userData('flash', 'float') as unknown as FloatNode);
    colour = mix(colour, vec3(1.0, 0.94, 0.82), flash.mul(0.5));

    // The line of light a Builder Wisp weaves round a building, at the height in
    // its `userData.weave`. Below zero there is no line. The surface under the
    // line is darkened, so that the light keeps its blue and does not burn white.
    let line: FloatNode | null = null;
    if (!inWorld) {
      const weave = userData('weave', 'float') as unknown as FloatNode;
      line = smoothstep(weave.sub(0.3), weave, positionWorld.y).mul(
        step(positionWorld.y, weave.add(0.02)),
      );
      colour = colour.mul(line.mul(0.7).oneMinus());
    }

    const tierMetal = bronzeAccent.mul(inWorld ? 0.28 : 0.18);
    const baseMetal = clamp(metal.add(tierMetal), 0, 1);
    const baseRoughness = mix(pick(ROUGHNESS), float(0.42), baseMetal);
    // Subtle micro-roughness from scan luminance, brush strokes, and battle soot,
    // clamped to [0.35, 0.96] while crystal gloss (0.14) is applied separately below.
    let roughShift: FloatNode = grain.sub(1.0).mul(-0.18).add(strokes.b.sub(0.5).mul(0.12));
    if (sootMask !== null) {
      roughShift = roughShift.add(sootMask.mul(0.12));
    }
    const variedRoughness = clamp(baseRoughness.add(roughShift), 0.35, 0.96);

    // Biome architectural weathering (0 extra draw calls):
    // 1. Frostspire gently dusts upward-facing roof shingles and parapet tops with alpine snow,
    //    keeping glowing crystals and team cloth completely clean.
    const upFacing: FloatNode = normalize(normalWorldGeometry).y;
    const cleanSurfaceMask: FloatNode = glow
      .mul(1.8)
      .clamp(0, 1)
      .oneMinus()
      .mul(team.mul(0.85).oneMinus());
    const roofFrost: FloatNode = smoothstep(0.46, 0.86, upFacing.add(strokes.r.mul(0.24)).sub(0.08))
      .mul(cleanSurfaceMask)
      .mul(PALETTE_UNIFORMS.snowCap);
    colour = mix(colour, vec3(0.89, 0.94, 0.99), roofFrost.mul(0.62));
    // 2. Suncrest warms lower stonework & masonry plinths with wind-swept sandstone patina.
    const desertPatina: FloatNode = smoothstep(0.0, 1.55, groundHeight)
      .oneMinus()
      .mul(cleanSurfaceMask)
      .mul(PALETTE_UNIFORMS.desertSheen);
    colour = mix(colour, vec3(0.86, 0.72, 0.5), desertPatina.mul(0.34));
    material.colorNode = colour;

    // 3. Stormpeak molten caldera rim bounce warming downward-facing structure ledges,
    //    plus Suncrest sunlit brass shimmer on upward-facing architectural metalwork.
    const calderaArchGlow: Vec3Node = vec3(1.05, 0.3, 0.06)
      .mul(smoothstep(-0.2, 0.32, upFacing).oneMinus())
      .mul(PALETTE_UNIFORMS.calderaGlow)
      .mul(0.16);
    const suncrestBrassGlow: Vec3Node = vec3(1.0, 0.78, 0.34)
      .mul(baseMetal)
      .mul(smoothstep(-0.1, 0.72, upFacing))
      .mul(PALETTE_UNIFORMS.desertSheen)
      .mul(0.14);

    let light: Vec3Node;
    if (this.#simplified) {
      material.roughnessNode = variedRoughness;
      material.metalnessNode = baseMetal;
      light = tint
        .mul(glow)
        .mul(this.#atmosphere.glow)
        .mul(1.25)
        .add(vec3(1.0, 0.8, 0.5).mul(flash.mul(0.35)));
      if (damage !== null && lowerStone !== null) {
        const simpleEmber: Vec3Node = vec3(0.95, 0.38, 0.08)
          .mul(smoothstep(0.45, 0.95, damage))
          .mul(lowerStone)
          .mul(strokes.r)
          .mul(0.45)
          .mul(this.#atmosphere.glow);
        light = light.add(simpleEmber);
      }
    } else {
      // Faceted crystal detection (`sky_crystal` carries both glow > 0.2 and metal > 0.2).
      const crystal: FloatNode = smoothstep(0.15, 0.3, glow).mul(smoothstep(0.15, 0.3, metal));
      // Subtle procedural surface relief from triplanar scan luminance and painterly strokes,
      // projected onto the tangent plane so stonework and timber catch sunlight softly.
      const rawWorldNormal: Vec3Node = normalize(normalWorldGeometry);
      const reliefStrength: FloatNode = float(0.085)
        .mul(crystal.oneMinus())
        .mul(team.mul(0.6).oneMinus());
      const reliefOffset: Vec3Node = vec3(
        strokes.r.sub(0.5).add(grain.sub(1.0).mul(0.75)),
        grain.sub(1.0).mul(0.45),
        strokes.g.sub(0.5).sub(grain.sub(1.0).mul(0.75)),
      );
      const tangentRelief: Vec3Node = reliefOffset.sub(
        rawWorldNormal.mul(dot(reliefOffset, rawWorldNormal)),
      );
      const worldNormal: Vec3Node = normalize(
        rawWorldNormal.add(tangentRelief.mul(reliefStrength)),
      );
      const viewNormal: Vec3Node = normalize(
        transformNormalByViewMatrix(worldNormal, cameraViewMatrix),
      );
      material.normalNode = viewNormal;

      // Crisp Fresnel rim for stylized silhouette separation and faceted crystal sheen.
      const fresnel: FloatNode = pow(
        max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), 1e-5),
        float(3.0),
      );
      const upBias: FloatNode = smoothstep(-0.15, 0.65, worldNormal.y).mul(0.6).add(0.4);
      const rimColour: Vec3Node = mix(
        this.#atmosphere.horizon.rgb,
        this.#atmosphere.sunColour.rgb,
        0.32,
      );

      // Crystals stay razor-crisp and glossy so facets catch bright specular glints.
      material.roughnessNode = mix(variedRoughness, float(0.14), crystal);
      material.metalnessNode = mix(baseMetal, float(0.28), crystal);

      // L4-L5 arcane rune / gilded crenellation luminance along the upper crown & edges.
      const runeTier = smoothstep(0.62, 1.0, tier);
      const runeCrest = upperBand.mul(fresnel.mul(0.7).add(0.3)).mul(runeTier);
      const runeGlow: Vec3Node = mix(vec3(0.48, 0.84, 1.0), vec3(1.0, 0.82, 0.42), bronzeAccent)
        .mul(runeCrest)
        .mul(inWorld ? 0.62 : 0.42)
        .mul(this.#atmosphere.glow);

      const crystalRim: Vec3Node = tint
        .mul(fresnel.mul(1.45).add(0.2))
        .mul(crystal)
        .mul(this.#atmosphere.glow);

      light = tint
        .mul(glow)
        .mul(this.#atmosphere.glow)
        .mul(1.25)
        .add(crystalRim)
        .add(rimColour.mul(fresnel).mul(upBias).mul(0.14))
        .add(runeGlow)
        .add(vec3(1.0, 0.8, 0.5).mul(flash.mul(0.35)));

      if (!inWorld) {
        // Subtle warm gilded Fresnel silhouette rim (#F4CD78 linear brass-gold) for dynamic
        // object-space entities, heroes, and Boss Titans so silhouettes pop cleanly against
        // sunlit terrain while leaving interior matte stone and plaster surfaces crisp.
        const grazing: FloatNode = pow(
          max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), 1e-5),
          float(3.6),
        );
        const silhouetteEdge: FloatNode = smoothstep(0.18, 0.92, grazing);
        const gildedTint: Vec3Node = mix(
          vec3(0.905, 0.612, 0.188),
          this.#atmosphere.sunColour.rgb,
          0.25,
        );
        const matteGuard: FloatNode = mix(
          float(0.55),
          float(1.0),
          clamp(baseMetal.add(team.mul(0.65)), 0, 1),
        );
        const gildedRimGlow: Vec3Node = gildedTint
          .mul(silhouetteEdge)
          .mul(upBias)
          .mul(crystal.oneMinus())
          .mul(matteGuard)
          .mul(clamp(this.gildedRim, 0, 1))
          .mul(0.2);
        light = light.add(gildedRimGlow);
      }

      if (damage !== null) {
        // Critical (<25% HP, damage > 0.45) glowing ember fracture crevices along lower stonework.
        const criticalDamage: FloatNode = smoothstep(0.45, 0.92, damage);
        const crackSample: Vec4Node = texture(
          this.#noise,
          place.xz.mul(1.15).add(vec2(place.y.mul(0.85), place.y.mul(-0.55))),
        );
        const ridge: FloatNode = abs(crackSample.r.sub(0.5)).mul(2.0).oneMinus();
        const fineRidge: FloatNode = abs(crackSample.g.sub(0.5)).mul(2.0).oneMinus();
        const crevice: FloatNode = pow(
          max(ridge.mul(0.65).add(fineRidge.mul(0.35)), 1e-5),
          float(4.2),
        );
        const emberPulse: FloatNode = sin(this.#atmosphere.time.mul(4.5).add(place.y.mul(2.1)))
          .mul(0.2)
          .add(0.85);
        const emberMask: FloatNode = criticalDamage
          .mul(smoothstep(0.05, 2.2, groundHeight).oneMinus())
          .mul(crevice)
          .mul(emberPulse);
        const emberGlow: Vec3Node = mix(vec3(0.95, 0.28, 0.05), vec3(1.0, 0.72, 0.22), crevice)
          .mul(emberMask)
          .mul(1.65)
          .mul(this.#atmosphere.glow);
        light = light.add(emberGlow);
      }

      if (!inWorld) {
        // Wind-swaying cloth banners on elevated team-coloured faces (`paint.x > 0.5`).
        // Uses world-space phase via `modelWorldMatrix` and applies subtle displacement in
        // local space (`<= 0.045` tiles) so banners flutter cleanly without detaching.
        const bannerMask: FloatNode = smoothstep(0.55, 0.85, team).mul(
          smoothstep(0.45, 1.1, positionGeometry.y),
        );
        const worldVertex: Vec3Node = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
        const primaryWave: FloatNode = sin(
          this.#atmosphere.time.mul(3.4).add(worldVertex.x.mul(1.7)).add(worldVertex.z.mul(1.3)),
        );
        const flutterWave: FloatNode = sin(
          this.#atmosphere.time
            .mul(5.9)
            .add(positionGeometry.y.mul(2.5))
            .add(worldVertex.x.mul(0.9)),
        );
        const wave: FloatNode = primaryWave.mul(0.72).add(flutterWave.mul(0.28));
        // `atmosphere.wind` is (x, z, strength).
        const amp: FloatNode = clamp(this.#atmosphere.wind.z.mul(0.036), 0, 0.045);
        const swayOffset: Vec3Node = vec3(
          this.#atmosphere.wind.x.mul(wave).mul(amp),
          wave.mul(amp).mul(0.3),
          this.#atmosphere.wind.y.mul(wave).mul(amp),
        ).mul(bannerMask);
        material.positionNode = positionLocal.add(swayOffset);
      }
    }
    if (!inWorld) {
      // A building going up is drawn only as high as it has been built so far:
      // each one keeps that height in its own `userData.built` (see `entities/work.ts`).
      // Its shadow is cut the same.
      const built = userData('built', 'float') as unknown as FloatNode;
      const standing = positionWorld.y.lessThanEqual(built);
      material.maskNode = standing;
      material.maskShadowNode = standing;
    }
    if (line !== null) light = light.add(vec3(0.14, 0.62, 1.0).mul(line).mul(1.15));
    material.emissiveNode = light.add(calderaArchGlow).add(suncrestBrassGlow);
    return material;
  }
}
