/**
 * The sky dome, and the picture of the sky that lights the world.
 *
 * The dome is a huge ball around the camera, painted with the atmosphere's
 * colours. A second, tiny copy of it is photographed in all six directions to
 * make the environment map: that is what gives every surface its soft light
 * from the sky and its reflections, so shadows are filled with sky blue and
 * metal mirrors the clouds.
 */
import { mix, normalize, positionLocal, smoothstep } from 'three/tsl';
import {
  BackSide,
  IcosahedronGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  PMREMGenerator,
  Scene,
  type Camera,
  type CubeRenderTarget,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu';
import type { Atmosphere } from './atmosphere.ts';

/** The dome is drawn at this distance. It only has to be inside the camera's far limit. */
const DOME_RADIUS = 800;

export class Sky {
  /** The dome to add to the scene. */
  readonly dome: Mesh;

  readonly #renderer: WebGPURenderer;
  readonly #pmrem: PMREMGenerator;
  readonly #lightScene = new Scene();
  #target: CubeRenderTarget | null = null;
  #size = 0;

  constructor(renderer: WebGPURenderer, atmosphere: Atmosphere) {
    this.#renderer = renderer;
    this.#pmrem = new PMREMGenerator(renderer);

    const direction = normalize(positionLocal);

    const visible = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    visible.colorNode = atmosphere.sky(direction, { sunDisc: true });
    this.dome = new Mesh(new IcosahedronGeometry(DOME_RADIUS, 5), visible);
    this.dome.name = 'sky';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;

    // The lighting copy leaves the sun's disc out, because the sun already
    // arrives as a light of its own, and shows sunlit cloud below eye level,
    // because that is what really lies under an island: it bounces light up.
    const lighting = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    const sky = atmosphere.sky(direction, { sunDisc: false });
    const cloudFloor = mix(atmosphere.cloudShade.rgb, atmosphere.cloudLight.rgb, 0.55)
      .mul(atmosphere.skyLight)
      .mul(0.7)
      .add(atmosphere.sunLight.mul(0.035));
    lighting.colorNode = mix(sky, cloudFloor, smoothstep(0.02, -0.25, direction.y));
    this.#lightScene.add(new Mesh(new IcosahedronGeometry(10, 4), lighting));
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

  /** The renderer this sky draws with. */
  get renderer(): WebGPURenderer {
    return this.#renderer;
  }

  dispose(): void {
    this.#target?.dispose();
    this.#pmrem.dispose();
    this.dome.geometry.dispose();
  }
}
