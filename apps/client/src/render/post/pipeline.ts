/**
 * Everything that happens to the picture after the scene is drawn.
 *
 * In order: soft darkening where surfaces meet (ambient occlusion), smoothing
 * of edges over time, the glow around bright things (bloom), squeezing the
 * sun's huge brightness range onto a screen (tone mapping), the colour grade
 * that gives the game its style, the brush that makes it read as painted, a
 * last edge smoothing on cheaper presets, and a firming of the edges.
 * The preset decides which of these run. The sharpness level decides how fine
 * the brush is and how firm the edges: see sharpness.ts.
 */
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import {
  builtinAOContext,
  dot,
  float,
  fract,
  length,
  luminance,
  max,
  mix,
  mrt,
  normalView,
  output,
  pass,
  pow,
  saturation,
  screenCoordinate,
  screenUV,
  smoothstep,
  toneMapping,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
  vibrance,
  workingToColorSpace,
} from 'three/tsl';
import {
  AgXToneMapping,
  Color,
  Layers,
  RenderPipeline,
  SRGBColorSpace,
  type PerspectiveCamera,
  type Node,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import { LAYER_SOLID } from '../layers.ts';
import type { Grade } from '../look.ts';
import type { QualitySettings } from '../quality.ts';
import { painterly } from './painterly.ts';
import { sharpenEdges } from './sharpen.ts';
import { holdsBrush, type Sharpness } from './sharpness.ts';
import { steadyAO } from './steady-ao.ts';

export class PostPipeline {
  /** Overall brightness of the picture. */
  readonly exposure = uniform(1);

  #renderer: WebGPURenderer;
  readonly #scene: Scene;
  readonly #camera: PerspectiveCamera;
  /** A copy of the camera, kept in step with it, for the first cheap pass. */
  readonly #twin: PerspectiveCamera;
  readonly #contrast = uniform(1);
  readonly #saturation = uniform(1);
  readonly #vibrance = uniform(0);
  readonly #shadowTint = uniform(new Color(0, 0, 0));
  readonly #highlightTint = uniform(new Color(1, 1, 1));
  readonly #vignette = uniform(0.2);
  readonly #bloomStrength = uniform(0.4);
  readonly #bloomRadius = uniform(0.6);
  readonly #climaxPulse = uniform(0);
  readonly #occlusion = uniform(0.85);
  #baseBloomStrength = 0.4;
  /** How the brush is held now: see `#holdBrush`. */
  readonly #brushReach = uniform(0);
  readonly #brushNear = uniform(1);
  readonly #brushAmount = uniform(0.85);
  readonly #edges = uniform(0);
  /** How much of the brush the look asks for, before the sharpness level has its say. */
  #gradeBrush = 0.85;
  #quality: QualitySettings;
  #sharpness: Sharpness;
  #renderScale: number;
  #scenePass: ReturnType<typeof pass> | null = null;
  #prePass: ReturnType<typeof pass> | null = null;
  #disposables: { dispose(): void }[] = [];
  #pipeline: RenderPipeline;

  constructor(
    renderer: WebGPURenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    quality: QualitySettings,
    grade: Grade,
    sharpness: Sharpness,
  ) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#camera = camera;
    this.#twin = camera.clone();
    this.#quality = quality;
    this.#sharpness = sharpness;
    this.#renderScale = quality.renderScale;
    this.setGrade(grade);
    this.#pipeline = this.#build(quality);
  }

  /** Effective 3D pass resolution scale (HTML UI remains at native DPI). */
  get renderScale(): number {
    return this.#renderScale;
  }

  /** Smoothly adjusts the 3D scene pass scale without tearing down post-processing. */
  setRenderScale(scale: number): void {
    const next = Number.isFinite(scale) ? Math.min(1, Math.max(0.5, scale)) : 1;
    if (Math.abs(next - this.#renderScale) < 0.005) return;
    this.#renderScale = next;
    this.#scenePass?.setResolutionScale(next);
    this.#prePass?.setResolutionScale(next);
  }

  setGrade(grade: Grade): void {
    this.#contrast.value = grade.contrast;
    this.#saturation.value = grade.saturation;
    this.#vibrance.value = grade.vibrance;
    this.#shadowTint.value.setHex(grade.shadowTint);
    this.#highlightTint.value.setHex(grade.highlightTint);
    this.#vignette.value = grade.vignette;
    this.#bloomStrength.value = grade.bloomStrength;
    this.#baseBloomStrength = grade.bloomStrength;
    this.#bloomRadius.value = grade.bloomRadius;
    this.#occlusion.value = grade.occlusion;
    this.#gradeBrush = grade.brush;
    this.#holdBrush();
  }

  /**
   * Changes how clearly small things read. It takes effect on the next
   * picture, so two levels can be flipped between. Nothing is rebuilt unless
   * the brush or edge-sharpening pass is being put down or picked up again.
   */
  setSharpness(sharpness: Sharpness): void {
    const brushed = this.#brushed();
    const sharpened = this.#sharpened();
    this.#sharpness = sharpness;
    this.#holdBrush();
    if (this.#brushed() !== brushed || this.#sharpened() !== sharpened) this.#rebuild();
  }

  /** Rebuilds the chain for a different preset. */
  setQuality(quality: QualitySettings): void {
    this.#quality = quality;
    this.#renderScale = quality.renderScale;
    this.#holdBrush();
    this.#rebuild();
  }

  /** Builds the chain again for a new renderer, after the graphics card was lost and found again. */
  rebind(renderer: WebGPURenderer): void {
    this.#renderer = renderer;
    this.#rebuild();
  }

  /** Applies a transient [0..1] climax bloom & golden sheen pulse on major impacts. */
  setClimaxPulse(amount: number): void {
    const safe = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0;
    this.#climaxPulse.value = safe;
    this.#bloomStrength.value = this.#baseBloomStrength + safe * 0.28;
  }

  /** Draws the scene through the whole chain to the screen. */
  render(): void {
    this.#twin.copy(this.#camera, false);
    this.#pipeline.render();
  }

  dispose(): void {
    this.#disposeNodes();
    this.#pipeline.dispose();
  }

  #disposeNodes(): void {
    this.#scenePass = null;
    this.#prePass = null;
    for (const resource of this.#disposables) resource.dispose();
    this.#disposables = [];
  }

  #rebuild(): void {
    this.#disposeNodes();
    this.#pipeline.dispose();
    this.#pipeline = this.#build(this.#quality);
  }

  /** Whether the brush's pass is part of the chain: the preset has a brush and the level paints with it. */
  #brushed(): boolean {
    return this.#quality.brush > 0 && holdsBrush(this.#sharpness);
  }

  /** Whether edge sharpening runs: the preset supports it and sharpness asks for non-zero edges. */
  #sharpened(): boolean {
    return this.#quality.brush > 0 && this.#sharpness.edges > 0;
  }

  /** Sets the brush and the edges from the preset, the look and the sharpness level together. */
  #holdBrush(): void {
    const sharpness = this.#sharpness;
    this.#brushReach.value = this.#quality.brush * sharpness.reach;
    this.#brushNear.value = sharpness.near;
    this.#brushAmount.value = this.#gradeBrush * sharpness.amount;
    this.#edges.value = sharpness.edges;
  }

  #build(quality: QualitySettings): RenderPipeline {
    const scene = this.#scene;
    const camera = this.#camera;
    const temporal = quality.antiAliasing === 'temporal';
    const scale = this.#renderScale;
    const track = (resource: { dispose(): void }): void => {
      this.#disposables.push(resource);
    };

    const scenePass = pass(scene, camera);
    track(scenePass);
    scenePass.setResolutionScale(scale);
    this.#scenePass = scenePass;
    if (temporal) scenePass.setMRT(mrt({ output, velocity }));

    if (quality.ambientOcclusion) {
      // A first, cheap drawing of the scene records how far away and which way
      // every surface faces. From that, creases and corners are found and only
      // the light from the sky is dimmed there. Direct sunlight stays clean.
      // It is drawn from a twin of the camera. three.js keeps one list of
      // things to draw for each camera, and this pass runs in the middle of
      // the main one, so sharing the camera would scramble that list.
      const prePass = pass(scene, this.#twin);
      track(prePass);
      prePass.setResolutionScale(scale);
      this.#prePass = prePass;
      prePass.transparent = false;
      // Solid things only. Grass and effects are skipped: see layers.ts.
      const solid = new Layers();
      solid.set(LAYER_SOLID);
      prePass.setLayers(solid);
      prePass.setMRT(mrt({ output: normalView }));
      const occlusion = steadyAO(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
      track(occlusion);
      occlusion.resolutionScale = quality.ambientOcclusionScale;
      occlusion.radius.value = 0.9;
      occlusion.thickness.value = 1.2;
      occlusion.useTemporalFiltering = false;
      const amount = mix(float(1), occlusion.getTextureNode().sample(screenUV).r, this.#occlusion);
      scenePass.contextNode = builtinAOContext(amount);
    }

    let colour: Node<'vec4'> = scenePass.getTextureNode('output');
    if (temporal) {
      const temporalNode = traa(
        colour,
        scenePass.getTextureNode('depth'),
        scenePass.getTextureNode('velocity'),
        camera,
      );
      track(temporalNode);
      colour = temporalNode;
    }

    if (quality.bloom) {
      // Only what is brighter than white glows: the sun, Aether, glints on water.
      const glow = bloom(colour, 1, 0.6, 1.0);
      track(glow);
      glow.strength = this.#bloomStrength;
      glow.radius = this.#bloomRadius;
      glow.smoothWidth.value = 0.6;
      colour = colour.add(glow);
    }

    // From here on the picture is in screen brightness, 0 to 1.
    // AgX preserves warm fire, gold brass, and painterly skies without ACES 1.3's yellow skew.
    const mapped = toneMapping(AgXToneMapping, this.exposure, colour);
    let graded: Node<'vec4'> = vec4(this.#grade(mapped.rgb), 1);
    // The brush that makes the picture read as painted. See painterly.ts.
    if (this.#brushed()) {
      // How far away each point of the picture is, in tiles.
      const distance = scenePass.getViewZNode().negate();
      const hold = { reach: this.#brushReach, near: this.#brushNear, amount: this.#brushAmount };
      graded = painterly(graded, hold, distance, track);
    }
    const srgb: Node<'vec4'> = workingToColorSpace(graded, SRGBColorSpace);
    // Interleaved Gradient Noise TPDF anti-banding dither (±1/255) + whisper-fine 0.7% luma
    // texture eliminates concentric 8-bit Mach banding across twilight skies & cloud haze.
    const ign = (coord: Node<'vec2'>): Node<'float'> =>
      fract(float(52.9829189).mul(fract(dot(coord, vec2(0.06711056, 0.00583715)))));
    const n1 = ign(screenCoordinate.xy);
    const n2 = ign(screenCoordinate.xy.add(vec2(17.0, 29.0)));
    const tpdf = n1.sub(n2).div(255.0);
    const fineGrain = n1.sub(0.5).mul(0.0075);
    let final: Node = vec4(srgb.rgb.add(vec3(tpdf.add(fineGrain))).clamp(0, 1), srgb.a);

    if (quality.antiAliasing === 'fxaa') {
      const aa = fxaa(final);
      track(aa);
      final = aa;
    } else if (quality.antiAliasing === 'smaa') {
      const aa = smaa(final);
      track(aa);
      final = aa;
    }
    // Last, the edges are firmed up when enabled. Skipped when edges === 0 to avoid an unused RTT copy.
    if (this.#sharpened()) final = sharpenEdges(final, this.#edges, track);

    const pipeline = new RenderPipeline(this.#renderer);
    // Tone mapping and the screen's colour space are applied above, by hand.
    pipeline.outputColorTransform = false;
    pipeline.outputNode = final;
    return pipeline;
  }

  /** The colour grade: contrast, colour strength, tinted darks and lights, darker corners. */
  #grade(colour: Node<'vec3'>): Node<'vec3'> {
    const grey = 0.18;
    // Contrast pivots on mid-grey, so darks deepen and lights lift together.
    // Clamp away from 0 so WebGL 2 pow(0, contrast) is never undefined.
    let graded: Node<'vec3'> = pow(max(colour, 1e-5).div(grey), vec3(this.#contrast)).mul(grey);
    graded = saturation(graded, this.#saturation);
    graded = vibrance(graded, this.#vibrance);
    const light = luminance(graded).clamp(0, 1);
    const dark = light.oneMinus();
    graded = graded.add(this.#shadowTint.rgb.mul(dark.mul(dark)));
    graded = graded.mul(mix(vec3(1), this.#highlightTint.rgb, light));
    const fromCentre = length(screenUV.sub(0.5).mul(2));
    const corner = smoothstep(0.55, 1.5, fromCentre).mul(this.#vignette);
    graded = graded.mul(corner.oneMinus());
    // Subtle warm golden lift during climax FOV pulses (Starheart collapse / Paragon Ultimates).
    graded = graded.add(
      vec3(0.065, 0.048, 0.018).mul(this.#climaxPulse).mul(light.mul(0.6).add(0.4)),
    );
    // Keeps the grade from pushing colours outside what a screen can show.
    return graded.clamp(0, 1);
  }
}
