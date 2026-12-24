/**
 * The cloud sea: the floor of cloud far below the islands.
 *
 * It is one flat sheet. The billows are painted onto it by the shader from
 * drifting noise, lit from the sun's side and shaded on the other, and shifted
 * a little with the viewing angle so they seem to have depth. That costs a
 * handful of texture reads per pixel, where clouds with real volume would cost
 * dozens of steps each.
 */
import {
  abs,
  cameraPosition,
  dot,
  float,
  length,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  CircleGeometry,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  type Camera,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import type { QualitySettings } from '../quality.ts';
import type { Atmosphere } from './atmosphere.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** How far below the ground the top of the cloud lies. */
export const CLOUD_SEA_LEVEL = -52;
const RADIUS = 1500;
/** How tall the billows are treated as being, for the sense of depth. */
const BILLOW_HEIGHT = 26;

export class CloudSea {
  readonly mesh: Mesh;

  readonly #atmosphere: Atmosphere;
  readonly #noise: Texture;
  readonly #billow: Texture;
  /** The middle of the island whose shadow falls on the cloud, and its radius in w. */
  readonly #shadowCentre = uniform(new Vector3(22, 0, 22));
  readonly #shadowRadius = uniform(24);
  /** Biome atmospheric cloud-sea phenomena (zero extra draw calls). */
  readonly #auroraStrength = uniform(0);
  readonly #emberStrength = uniform(0);
  readonly #sunbeamStrength = uniform(0);
  /** Boss Titan Phase II/III storm-cloud undertow swirling beneath the arena. */
  readonly #bossDrama = uniform(0);
  readonly #bossTint = uniform(new Color(0x3b1f5c));

  constructor(atmosphere: Atmosphere, noise: Texture, billow: Texture, quality: QualitySettings) {
    this.#atmosphere = atmosphere;
    this.#noise = noise;
    this.#billow = billow;
    const geometry = new CircleGeometry(RADIUS, 48);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(geometry, this.#createMaterial(quality));
    this.mesh.name = 'cloud sea';
    this.mesh.position.y = CLOUD_SEA_LEVEL;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.renderOrder = -50;
  }

  setQuality(quality: QualitySettings): void {
    const old = this.mesh.material as MeshBasicNodeMaterial;
    this.mesh.material = this.#createMaterial(quality);
    old.dispose();
  }

  /** The island whose shadow falls on the cloud. */
  setShadow(centre: Vector3, radius: number): void {
    this.#shadowCentre.value.copy(centre);
    this.#shadowRadius.value = radius;
  }

  /** Enables Frostspire aurora shimmer, Stormpeak caldera magma rifts, or Suncrest golden glare. */
  setBiomePhenomena(biomeId: string): void {
    this.#auroraStrength.value = biomeId === 'frostspire' ? 1 : 0;
    this.#emberStrength.value = biomeId === 'stormpeak' ? 1 : 0;
    this.#sunbeamStrength.value = biomeId === 'suncrest' ? 1 : 0;
  }

  /** Drives concentric storm-cloud undertow glow beneath the island during Boss Phase II/III. */
  setBossDrama(drama: number, tint: Color): void {
    this.#bossDrama.value = Number.isFinite(drama) ? Math.min(1, Math.max(0, drama)) : 0;
    this.#bossTint.value.copy(tint);
  }

  /** Keeps the sheet under the camera, so its edge is always beyond the haze. */
  follow(camera: Camera): void {
    this.mesh.position.x = camera.position.x;
    this.mesh.position.z = camera.position.z;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicNodeMaterial).dispose();
  }

  #createMaterial(quality: QualitySettings): MeshBasicNodeMaterial {
    const atmosphere = this.#atmosphere;
    const noise = this.#noise;
    const billow = this.#billow;
    const material = new MeshBasicNodeMaterial({ fog: false });

    const toSurface: Vec3Node = positionWorld.sub(cameraPosition);
    const distance = length(toSurface);
    const view = toSurface.div(distance);
    const drift: Vec2Node = vec2(atmosphere.wind.x, atmosphere.wind.y)
      .mul(atmosphere.time)
      .mul(0.4);

    // Where the cloud is heaped high and where it thins: slow, huge swells.
    const swell = (at: Vec2Node): FloatNode => {
      const huge: Vec4Node = texture(noise, at.add(drift.mul(0.5)).mul(0.00137));
      const large: Vec4Node = texture(noise, at.add(drift).mul(0.0049));
      return huge.r.mul(0.62).add(large.g.mul(0.38));
    };
    // The puffs that make it look like cloud and not like smoke.
    const puffs = (at: Vec2Node): FloatNode => {
      const sample: Vec4Node = texture(billow, at.add(drift.mul(1.3)).mul(0.0043));
      return sample.a;
    };
    const thicknessAt = (at: Vec2Node): FloatNode => swell(at).mul(0.72).add(puffs(at).mul(0.52));

    // Looking across the sheet at a shallow angle, a tall billow hides what is
    // behind it. Sliding the pattern toward the viewer by its own height fakes
    // that. Each step refines the guess.
    const slide = vec2(view.x, view.z).div(max(view.y.negate(), 0.22)).mul(BILLOW_HEIGHT);
    let at: Vec2Node = positionWorld.xz;
    for (let step = 0; step < quality.cloudDepthSteps; step++) {
      at = positionWorld.xz.add(slide.mul(thicknessAt(at).sub(0.55)));
    }
    const thickness = thicknessAt(at);

    // The side of a billow that faces the sun is the side where the cloud
    // gets thinner as you walk toward the sun.
    const sunAlong = normalize(vec2(atmosphere.sunDirection.x, atmosphere.sunDirection.z));
    const facing = smoothstep(-0.1, 0.12, thickness.sub(thicknessAt(at.add(sunAlong.mul(11)))));
    // Low sun rakes across the tops, so less of each billow is lit.
    const sunHeight = max(atmosphere.sunDirection.y, 0);
    // The hollows between billows sit in shade whichever way they face.
    const raised = smoothstep(0.42, 0.86, thickness);
    const lit = facing
      .mul(mix(float(0.5), float(0.8), sunHeight))
      .mul(raised.mul(0.6).add(0.4))
      .add(raised.mul(0.3));

    const shade = atmosphere.cloudShade.rgb.mul(atmosphere.skyLight);
    const bright = atmosphere.cloudLight.rgb
      .mul(atmosphere.skyLight)
      .mul(0.86)
      .add(atmosphere.sunLight.mul(0.06));
    let colour: Vec3Node = mix(shade, bright, lit.clamp(0, 1));
    // Looking toward the sun, the thin edges of the cloud shine with silver-gold rim scatter.
    const towardSunView = max(dot(view, atmosphere.sunDirection), 0);
    const silverEdge = smoothstep(0.46, 0.62, thickness).mul(
      smoothstep(0.62, 0.86, thickness).oneMinus(),
    );
    colour = colour
      .add(
        atmosphere.sunLight.mul(pow(max(towardSunView, 1e-5), 5).mul(0.07).mul(raised.oneMinus())),
      )
      .add(atmosphere.sunLight.mul(silverEdge).mul(facing).mul(sunHeight).mul(0.085));

    // The island's shadow, cast down along the sun's rays.
    const rise = this.#shadowCentre.y
      .sub(positionWorld.y)
      .div(max(atmosphere.sunDirection.y, 0.06));
    const under = positionWorld.xz.add(
      vec2(atmosphere.sunDirection.x, atmosphere.sunDirection.z).mul(rise),
    );
    const fromIsland = length(under.sub(vec2(this.#shadowCentre.x, this.#shadowCentre.z)));
    const shadow = smoothstep(
      this.#shadowRadius.mul(0.55),
      this.#shadowRadius.mul(1.35),
      fromIsland,
    )
      .oneMinus()
      .mul(smoothstep(0.02, 0.2, atmosphere.sunDirection.y));
    colour = mix(colour, shade.mul(0.72), shadow.mul(0.6));

    // Gaps in the cloud show the depths beneath. Close to half of the sheet
    // is gap: the deep teal between the banks is what sets the pale rock and
    // the green of an island off, as the sea does in the painting.
    const cover = smoothstep(0.52, 0.66, thickness);
    const depths = atmosphere.abyss.rgb.mul(atmosphere.skyLight).mul(0.82);
    colour = mix(depths, colour, cover);

    // Biome Cloud-Sea Atmospheric Phenomena (visible from tactical gameplay camera):
    // 1. Frostspire: rippling emerald-cyan-violet Aurora Borealis reflections
    //    sweeping across the cloud sea and glacial abyss gaps.
    const aFlow = atmosphere.time.mul(0.35);
    const aWarp = texture(noise, at.mul(0.0042).add(vec2(aFlow.mul(0.04), 0))).r.mul(3.4);
    const aRibbon1 = sin(at.x.mul(0.052).add(at.y.mul(0.028)).add(aWarp).add(aFlow));
    const aRibbon2 = sin(at.x.mul(-0.036).add(at.y.mul(0.049)).sub(aWarp.mul(0.7)).sub(aFlow));
    const aBand = smoothstep(0.12, 0.85, aRibbon1.mul(0.6).add(aRibbon2.mul(0.4)));
    const aPalette = mix(
      vec3(0.08, 1.05, 0.72),
      vec3(0.46, 0.36, 1.18),
      aRibbon2.mul(0.5).add(0.5),
    );
    const auroraVis = aBand.mul(mix(float(0.75), float(0.26), cover)).mul(this.#auroraStrength);
    colour = mix(colour, aPalette, auroraVis.mul(0.58)).add(aPalette.mul(auroraVis).mul(0.28));

    // 2. Stormpeak: molten volcanic caldera rifts glowing deep inside cloud gaps
    //    and casting fiery amber-crimson under-lighting onto billowing ash rims.
    const riftTex = texture(noise, at.mul(0.0036).add(vec2(0, atmosphere.time.mul(0.012)))).r;
    const magmaVein = smoothstep(0.0, 0.14, abs(riftTex.sub(0.5))).oneMinus();
    const emberPulse = sin(atmosphere.time.mul(1.15).add(positionWorld.x.mul(0.02)))
      .mul(0.18)
      .add(0.82);
    const gapDepth = cover.oneMinus();
    const underRim = smoothstep(0.22, 0.56, thickness).mul(
      smoothstep(0.54, 0.78, thickness).oneMinus(),
    );
    const magmaGlow = mix(vec3(1.15, 0.24, 0.04), vec3(1.65, 0.68, 0.12), magmaVein);
    colour = colour.add(
      magmaGlow
        .mul(gapDepth.mul(magmaVein.mul(0.75).add(0.14)).add(underRim.mul(0.22)))
        .mul(emberPulse)
        .mul(0.52)
        .mul(this.#emberStrength),
    );
    // Stormpeak sub-cloud sheet lightning flickers rippling inside thick thunderheads.
    const stormCell = texture(
      noise,
      at.mul(0.0072).add(vec2(atmosphere.time.mul(0.015), atmosphere.time.mul(-0.011))),
    ).b;
    const flashBeatA = max(sin(atmosphere.time.mul(1.9).add(at.x.mul(0.017))), 0);
    const flashBeatB = max(sin(atmosphere.time.mul(4.7).sub(at.y.mul(0.021)).add(1.3)), 0);
    const sheetLightning = pow(max(flashBeatA.mul(flashBeatB), 1e-5), float(10.0))
      .mul(smoothstep(0.54, 0.9, stormCell))
      .mul(raised)
      .mul(this.#emberStrength);
    colour = colour.add(vec3(0.78, 0.68, 1.35).mul(sheetLightning).mul(0.95));

    // 3. Suncrest: warm gilded canyon-sun shimmer catching sunlit billow crests.
    colour = colour.add(
      vec3(1.05, 0.76, 0.34).mul(raised).mul(facing).mul(0.14).mul(this.#sunbeamStrength),
    );

    // 4. Highmeadow: sunlit silver-cream cloud crest rims & luminous azure sea-glint in gaps.
    const meadowStrength = this.#auroraStrength
      .add(this.#emberStrength)
      .add(this.#sunbeamStrength)
      .clamp(0, 1)
      .oneMinus();
    const crestGleam = smoothstep(0.58, 0.95, raised).mul(facing).mul(sunHeight);
    const seaGlint = gapDepth.mul(smoothstep(0.45, 0.85, swell(at.mul(1.4))));
    colour = colour
      .add(vec3(0.98, 0.96, 0.88).mul(crestGleam).mul(0.14).mul(meadowStrength))
      .add(vec3(0.12, 0.42, 0.56).mul(seaGlint).mul(0.18).mul(meadowStrength));

    // 5. Boss Titan Phase II/III storm-cloud undertow: concentric atmospheric pulse
    //    radiating softly outward from under the arena through cloud gaps.
    const bossRingDist = length(
      positionWorld.xz.sub(vec2(this.#shadowCentre.x, this.#shadowCentre.z)),
    );
    const bossBand = smoothstep(18, 42, bossRingDist).mul(
      smoothstep(68, 175, bossRingDist).oneMinus(),
    );
    const bossRipple = sin(bossRingDist.mul(0.11).sub(atmosphere.time.mul(2.1)))
      .mul(0.5)
      .add(0.5);
    const bossPulse = bossBand.mul(bossRipple).mul(gapDepth.mul(0.7).add(0.3)).mul(this.#bossDrama);
    colour = colour.add(this.#bossTint.rgb.mul(2.1).mul(bossPulse).mul(0.45));

    // Far away the cloud melts into the sky, so the sheet has no visible edge.
    // The sheet lies at height 0, a plain number, which the haze needs to be
    // told as one. See hazeAmount.
    const haze = atmosphere.hazeAmount(distance.mul(1.4), 0);
    const fromCentre = length(positionWorld.xz.sub(cameraPosition.xz));
    const edge = smoothstep(RADIUS * 0.45, RADIUS * 0.96, fromCentre);
    colour = mix(colour, atmosphere.hazeColour(view), max(haze, edge));

    material.colorNode = colour;
    return material;
  }
}
