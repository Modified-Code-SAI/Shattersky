/**
 * The sky dome, and the picture of the sky that lights the world.
 *
 * The dome is a huge ball around the camera, painted with the atmosphere's
 * colours. A second, tiny copy of it is photographed in all six directions to
 * make the environment map: that is what gives every surface its soft light
 * from the sky and its reflections, so shadows are filled with sky blue and
 * metal mirrors the clouds.
 */
import {
  abs,
  clamp,
  dot,
  float,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  BackSide,
  IcosahedronGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  PMREMGenerator,
  Scene,
  type Camera,
  type CubeRenderTarget,
  type Node,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu';
import type { Atmosphere } from './atmosphere.ts';

/** The dome is drawn at this distance. It only has to be inside the camera's far limit. */
const DOME_RADIUS = 800;

export class Sky {
  /** The dome to add to the scene. */
  readonly dome: Mesh;

  #renderer: WebGPURenderer;
  #pmrem: PMREMGenerator;
  readonly #lightScene = new Scene();
  readonly #lightDome: Mesh;
  readonly #visibleMaterial: MeshBasicNodeMaterial;
  readonly #lightingMaterial: MeshBasicNodeMaterial;
  readonly #auroraStrength = uniform(0);
  readonly #emberStrength = uniform(0);
  readonly #solarStrength = uniform(0);
  #target: CubeRenderTarget | null = null;
  #size = 0;

  constructor(renderer: WebGPURenderer, atmosphere: Atmosphere, noise: Texture) {
    this.#renderer = renderer;
    this.#pmrem = new PMREMGenerator(renderer);

    const direction = normalize(positionLocal);

    const visible = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    this.#visibleMaterial = visible;
    // High, thin cloud drifting far overhead. It is painted on the dome as
    // if on a flat ceiling, so it gathers toward the horizon as real cloud does.
    const ceiling = vec2(direction.x, direction.z).div(max(direction.y, 0).add(0.12));
    const drift = vec2(atmosphere.wind.x, atmosphere.wind.y).mul(atmosphere.time).mul(0.0016);
    const broad: Node<'vec4'> = texture(noise, ceiling.mul(0.085).add(drift));
    const fine: Node<'vec4'> = texture(noise, ceiling.mul(0.31).add(drift.mul(2.2)));
    const wisp = broad.r.mul(0.62).add(fine.g.mul(0.38));
    const cover = smoothstep(0.48, 0.74, wisp)
      .mul(smoothstep(0.02, 0.22, direction.y))
      .mul(0.84);
    const cloud = mix(
      atmosphere.cloudShade.rgb,
      atmosphere.cloudLight.rgb,
      smoothstep(0.5, 0.84, wisp),
    )
      .mul(atmosphere.skyLight)
      .add(atmosphere.sunLight.mul(0.065));
    // Animated twilight/Starfall constellations glittering above the cloud deck when skyLight dims.
    const starUv = ceiling.mul(0.95);
    const starSample: Node<'vec4'> = texture(noise, starUv);
    const starTwinkle = sin(
      atmosphere.time.mul(2.6).add(starUv.x.mul(17.0)).add(starUv.y.mul(21.0)),
    )
      .mul(0.34)
      .add(0.86);
    const starMask = smoothstep(0.9, 0.985, starSample.r.mul(starSample.b))
      .mul(smoothstep(0.16, 0.52, direction.y))
      .mul(smoothstep(0.55, 0.88, atmosphere.skyLight).oneMinus())
      .mul(cover.oneMinus())
      .mul(starTwinkle);

    // Frostspire undulating Aurora Borealis curtains high in the glacial sky dome.
    const auroraPhase = direction.x
      .mul(3.4)
      .add(direction.z.mul(1.8))
      .add(atmosphere.time.mul(0.16));
    const auroraWave = sin(auroraPhase)
      .mul(0.55)
      .add(sin(auroraPhase.mul(2.1).sub(atmosphere.time.mul(0.11))).mul(0.45));
    const auroraBand = smoothstep(0.1, 0.52, direction.y)
      .mul(smoothstep(0.55, 0.92, direction.y).oneMinus())
      .mul(smoothstep(0.08, 0.88, abs(auroraWave)));
    const auroraTex: Node<'vec4'> = texture(
      noise,
      vec2(direction.x.mul(0.65).add(atmosphere.time.mul(0.008)), direction.y.mul(0.9)),
    );
    const auroraIntensity = auroraBand
      .mul(smoothstep(0.32, 0.78, auroraTex.r))
      .mul(this.#auroraStrength)
      .mul(cover.mul(0.5).oneMinus());
    const auroraCol = mix(
      vec3(0.16, 0.95, 0.68),
      vec3(0.45, 0.52, 1.0),
      clamp(direction.y.mul(1.7).sub(0.15), 0, 1),
    );

    // Stormpeak volcanic caldera ember under-glow pulsing along the cloud horizon.
    const emberPulse = sin(atmosphere.time.mul(0.85).add(direction.x.mul(2.6)))
      .mul(0.18)
      .add(0.82);
    const emberBand = smoothstep(0.0, 0.24, direction.y.add(0.08))
      .mul(smoothstep(0.12, 0.44, direction.y).oneMinus())
      .mul(smoothstep(0.36, 0.82, broad.g))
      .mul(emberPulse)
      .mul(this.#emberStrength);
    const emberCol = vec3(1.15, 0.32, 0.08);

    // Suncrest golden solar corona, atmospheric sun-dog halo, and desert mirage horizon glow.
    const sunAlign = max(dot(direction, normalize(atmosphere.sunDirection)), 0);
    const solarGlow = pow(max(sunAlign, 1e-5), float(7.0));
    const haloRing = smoothstep(0.91, 0.955, sunAlign).mul(
      smoothstep(0.955, 0.988, sunAlign).oneMinus(),
    );
    const desertBand = smoothstep(0.0, 0.2, direction.y.add(0.05)).mul(
      smoothstep(0.14, 0.42, direction.y).oneMinus(),
    );
    const solarShimmer = sin(atmosphere.time.mul(0.6).add(direction.x.mul(3.2)))
      .mul(0.12)
      .add(0.92);
    const solarCol = vec3(1.12, 0.82, 0.36)
      .mul(solarGlow.mul(0.42).add(haloRing.mul(0.55)).add(desertBand.mul(0.24)))
      .mul(solarShimmer)
      .mul(this.#solarStrength);

    // Painterly sunlit silver-gold cirrus cloud rim forward-scattering across all biomes.
    const cirrusEdge = smoothstep(0.44, 0.68, wisp).mul(smoothstep(0.68, 0.92, wisp).oneMinus());
    const cirrusForward = pow(max(sunAlign, 1e-5), float(4.0));
    const cirrusRim = mix(atmosphere.sunColour.rgb, vec3(1.0, 0.97, 0.9), 0.35)
      .mul(cirrusEdge)
      .mul(cirrusForward.mul(0.55).add(0.09))
      .mul(atmosphere.skyLight);

    // Cosmic twilight / Starfall nebula ribbon arching gently overhead when skyLight dims.
    const twilightFactor = smoothstep(0.54, 0.86, atmosphere.skyLight).oneMinus();
    const nebulaArc = smoothstep(0.0, 0.42, abs(direction.x.mul(0.75).sub(direction.z.mul(0.65))))
      .oneMinus()
      .mul(smoothstep(0.12, 0.46, direction.y));
    const nebulaDetail = smoothstep(0.32, 0.78, broad.b.mul(0.6).add(fine.r.mul(0.4)));
    const nebulaCol = mix(
      vec3(0.24, 0.42, 0.88),
      vec3(0.62, 0.38, 0.92),
      clamp(direction.y.mul(1.4), 0, 1),
    )
      .mul(nebulaArc)
      .mul(nebulaDetail)
      .mul(twilightFactor)
      .mul(cover.mul(0.7).oneMinus())
      .mul(0.36);

    const skyBase = atmosphere
      .sky(direction, { sunDisc: true })
      .add(nebulaCol)
      .add(atmosphere.cloudLight.rgb.mul(starMask).mul(1.8))
      .add(auroraCol.mul(auroraIntensity).mul(0.62))
      .add(emberCol.mul(emberBand).mul(0.42))
      .add(solarCol);
    visible.colorNode = mix(
      skyBase,
      cloud.add(cirrusRim).add(emberCol.mul(emberBand).mul(0.18)).add(solarCol.mul(0.28)),
      cover,
    );
    this.dome = new Mesh(new IcosahedronGeometry(DOME_RADIUS, 5), visible);
    this.dome.name = 'sky';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;

    // Strictly ascending smoothstep edges for ANGLE/WebGL2 safety.
    const lighting = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    this.#lightingMaterial = lighting;
    const sky = atmosphere.sky(direction, { sunDisc: false });
    const cloudFloor = mix(atmosphere.cloudShade.rgb, atmosphere.cloudLight.rgb, 0.55)
      .mul(atmosphere.skyLight)
      .mul(0.7)
      .add(atmosphere.sunLight.mul(0.035));
    lighting.colorNode = mix(sky, cloudFloor, smoothstep(-0.25, 0.02, direction.y).oneMinus());
    this.#lightDome = new Mesh(new IcosahedronGeometry(10, 4), lighting);
    this.#lightScene.add(this.#lightDome);
  }

  /** Activates biome-signature sky phenomena (Frostspire Aurora, Stormpeak volcanic glow, Suncrest solar corona). */
  setBiomePhenomena(biome: string): void {
    this.#auroraStrength.value = biome === 'frostspire' ? 1 : 0;
    this.#emberStrength.value = biome === 'stormpeak' ? 1 : 0;
    this.#solarStrength.value = biome === 'suncrest' ? 1 : 0;
  }

  /** Keeps the dome centred on the camera so its edge can never be reached. */
  follow(camera: Camera): void {
    this.dome.position.copy(camera.position);
  }

  /**
   * Photographs the sky as it is now and returns the environment map made
   * from it. Call again when the light has changed enough to matter: it costs
   * a few milliseconds.
   */
  bake(size: number): Texture {
    if (this.#target !== null && this.#size !== size) {
      this.#target.dispose();
      this.#target = null;
    }
    this.#size = size;
    this.#target = this.#pmrem.fromScene(this.#lightScene, 0, 0.1, 100, {
      size,
      renderTarget: this.#target,
    });
    return this.#target.texture;
  }

  /**
   * Moves the sky to a new renderer, after the graphics card was lost and
   * found again. What the old one photographed is gone with it: call `bake`
   * afresh.
   */
  rebind(renderer: WebGPURenderer): void {
    this.#target?.dispose();
    this.#target = null;
    this.#pmrem.dispose();
    this.#renderer = renderer;
    this.#pmrem = new PMREMGenerator(renderer);
  }

  /** The renderer this sky draws with. */
  get renderer(): WebGPURenderer {
    return this.#renderer;
  }

  dispose(): void {
    this.#target?.dispose();
    this.#target = null;
    this.#pmrem.dispose();
    this.dome.removeFromParent();
    this.dome.geometry.dispose();
    this.#visibleMaterial.dispose();
    this.#lightDome.removeFromParent();
    this.#lightDome.geometry.dispose();
    this.#lightingMaterial.dispose();
  }
}
