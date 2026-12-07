/**
 * The sun: one directional light and its shadow.
 *
 * The design asked for cascaded shadow maps. An island is a small, bounded
 * place, so one shadow map fitted tightly around it does better: on the Ultra
 * and High presets a shadow texel is about a centimetre wide everywhere, there
 * is nothing to shimmer as the camera moves, and the scene is drawn into the
 * shadow once a frame instead of three or four times.
 *
 * "Once a frame" has to be asked for. Left to itself, three.js draws the
 * shadow again for every camera that draws the scene, and on High and Ultra
 * the scene is drawn twice: a first cheap pass for creases and corners, then
 * the real one. So the shadow is switched to drawing on request, and `update`
 * asks for it once each frame.
 */
import { DirectionalLight, HemisphereLight, Vector3, type Scene } from 'three/webgpu';
import { LAYER_SHADOW, LAYER_SOLID } from '../layers.ts';
import type { LightState } from '../look.ts';
import type { QualitySettings } from '../quality.ts';

export class SunRig {
  readonly light: DirectionalLight;
  /** Soft cool-sky / warm-meadow bounce fill so shaded stone and troops stay sculptural on all tiers. */
  readonly fill: HemisphereLight;

  readonly #centre = new Vector3();
  #radius = 30;

  constructor(scene: Scene, quality: QualitySettings) {
    this.light = new DirectionalLight(0xffffff, 1);
    this.light.name = 'sun';
    this.light.shadow.autoUpdate = false;
    // The shadow is cast by solid things, and by the light shapes that stand
    // in for heavy ones. Naming its layers here also stops three.js from
    // giving the shadow the layers of whichever camera is drawing.
    this.light.shadow.camera.layers.set(LAYER_SOLID);
    this.light.shadow.camera.layers.enable(LAYER_SHADOW);

    this.fill = new HemisphereLight(0x8ec4e6, 0x5d6e54, 0.32);
    this.fill.name = 'sky-fill';

    scene.add(this.light, this.light.target, this.fill);
    this.setQuality(quality);
  }

  setQuality(quality: QualitySettings): void {
    const on = quality.shadowCascades > 0;
    this.light.castShadow = on;
    const shadow = this.light.shadow;
    // The preset's map size is per cascade. One fitted map of twice the width
    // covers the island at least as finely as the nearest cascade would.
    const size = Math.min(4096, quality.shadowMapSize * (quality.shadowCascades > 1 ? 2 : 1));
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    // How many texels the soft edge is spread over: soft, as in a painting,
    // but narrow enough on the finest map to stay firm when the camera is close.
    // (At 5 texels a shadow's edge was a band of 20 to 40 pixels at the closest zoom.)
    shadow.radius = size >= 4096 ? 2.4 : 3.2;
    this.#fit();
  }

  /** Fits the shadow around a ball that holds everything that casts or catches shadow. */
  cover(centre: Vector3, radius: number): void {
    this.#centre.copy(centre);
    this.#radius = radius;
    this.#fit();
  }

  /** Points the sun and sets its colour and strength. */
  update(light: LightState): void {
    this.light.color.copy(light.sunColour);
    this.light.intensity = light.sunIntensity;
    this.light.target.position.copy(this.#centre);
    this.light.position
      .copy(light.sunDirection)
      .multiplyScalar(this.#radius * 2)
      .add(this.#centre);
    this.light.target.updateMatrixWorld();
    this.light.updateMatrixWorld();
    // Subtle hemisphere bounce follows the sky zenith and cloud-sea horizon
    // so shadow sides keep painterly cool-vs-warm depth without washing out creases.
    this.fill.color.copy(light.zenith).lerp(light.cloudLight, 0.32);
    this.fill.groundColor.copy(light.abyss).lerp(light.cloudShade, 0.35);
    this.fill.intensity = 0.28 * light.skyLight;
    // Things move every frame, so the shadow is drawn afresh: once, by
    // whichever pass comes first.
    this.light.shadow.needsUpdate = true;
  }

  #fit(): void {
    const shadow = this.light.shadow;
    const camera = shadow.camera;
    const r = this.#radius;
    camera.left = -r;
    camera.right = r;
    camera.top = r;
    camera.bottom = -r;
    camera.near = r * 0.5;
    camera.far = r * 3.5;
    camera.updateProjectionMatrix();
    // Offsets that stop a surface from shadowing itself, sized to one texel.
    const texel = (r * 2) / shadow.mapSize.x;
    shadow.bias = -0.00012;
    shadow.normalBias = texel * 1.6;
  }

  /** Releases the cached shadow render target after GPU device loss so the new renderer allocates a fresh one. */
  resetShadow(): void {
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
    this.light.shadow.needsUpdate = true;
  }

  dispose(): void {
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
    this.light.dispose();
    this.fill.dispose();
  }
}
