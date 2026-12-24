/**
 * The sky dome, and the picture of the sky that lights the world.
 *
 * The dome is a huge ball around the camera, painted with the atmosphere's
 * colours. A second, tiny copy of it is photographed in all six directions to
 * make the environment map: that is what gives every surface its soft light
 * from the sky and its reflections, so shadows are filled with sky blue and
 * metal mirrors the clouds.
 */
import { max, mix, normalize, positionLocal, smoothstep, texture, vec2 } from 'three/tsl';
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
    // Subtle twilight/high-altitude star glints above the cloud deck when skyLight dims at dusk.
    const starUv = ceiling.mul(0.95);
    const starSample: Node<'vec4'> = texture(noise, starUv);
    const starMask = smoothstep(0.91, 0.985, starSample.r.mul(starSample.b))
      .mul(smoothstep(0.18, 0.55, direction.y))
      .mul(smoothstep(0.55, 0.88, atmosphere.skyLight).oneMinus())
      .mul(cover.oneMinus());
    const skyBase = atmosphere
      .sky(direction, { sunDisc: true })
      .add(atmosphere.cloudLight.rgb.mul(starMask).mul(1.8));
    visible.colorNode = mix(skyBase, cloud, cover);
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
