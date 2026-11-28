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
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import {
  builtinAOContext,
  float,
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
  screenUV,
  smoothstep,
  toneMapping,
  uniform,
  vec3,
  vec4,
  velocity,
  vibrance,
  workingToColorSpace,
} from 'three/tsl';
import {
  ACESFilmicToneMapping,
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
  readonly #occlusion = uniform(0.85);
  /** How the brush is held now: see `#holdBrush`. */
  readonly #brushReach = uniform(0);
  readonly #brushNear = uniform(1);
  readonly #brushAmount = uniform(0.85);
  readonly #edges = uniform(0);
  /** How much of the brush the look asks for, before the sharpness level has its say. */
  #gradeBrush = 0.85;
  #quality: QualitySettings;
  #sharpness: Sharpness;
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
    this.setGrade(grade);
    this.#pipeline = this.#build(quality);
  }

  setGrade(grade: Grade): void {
    this.#contrast.value = grade.contrast;
    this.#saturation.value = grade.saturation;
    this.#vibrance.value = grade.vibrance;
    this.#shadowTint.value.setHex(grade.shadowTint);
    this.#highlightTint.value.setHex(grade.highlightTint);
    this.#vignette.value = grade.vignette;
    this.#bloomStrength.value = grade.bloomStrength;
    this.#bloomRadius.value = grade.bloomRadius;
    this.#occlusion.value = grade.occlusion;
    this.#gradeBrush = grade.brush;
    this.#holdBrush();
  }

  /**
   * Changes how clearly small things read. It takes effect on the next
   * picture, so two levels can be flipped between. Nothing is rebuilt unless
   * the brush is being put down or picked up again: a level that does not
   * paint is drawn without the brush's pass.
   */
  setSharpness(sharpness: Sharpness): void {
    const brushed = this.#brushed();
    this.#sharpness = sharpness;
    this.#holdBrush();
    if (this.#brushed() !== brushed) this.#rebuild();
  }

  /** Rebuilds the chain for a different preset. */
  setQuality(quality: QualitySettings): void {
    this.#quality = quality;
    this.#holdBrush();
    this.#rebuild();
  }

  /** Builds the chain again for a new renderer, after the graphics card was lost and found again. */
  rebind(renderer: WebGPURenderer): void {
    this.#renderer = renderer;
    this.#rebuild();
  }

  /** Draws the scene through the whole chain to the screen. */
  render(): void {
    this.#twin.copy(this.#camera, false);
    this.#pipeline.render();
  }

  dispose(): void {
    this.#pipeline.dispose();
  }

  #rebuild(): void {
    this.#pipeline.dispose();
    this.#pipeline = this.#build(this.#quality);
  }

  /** Whether the brush's pass is part of the chain: the preset has a brush and the level paints with it. */
  #brushed(): boolean {
    return this.#quality.brush > 0 && holdsBrush(this.#sharpness);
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

    const scenePass = pass(scene, camera);
    scenePass.setResolutionScale(quality.renderScale);
    if (temporal) scenePass.setMRT(mrt({ output, velocity }));

    if (quality.ambientOcclusion) {
      // A first, cheap drawing of the scene records how far away and which way
      // every surface faces. From that, creases and corners are found and only
      // the light from the sky is dimmed there. Direct sunlight stays clean.
      // It is drawn from a twin of the camera. three.js keeps one list of
      // things to draw for each camera, and this pass runs in the middle of
      // the main one, so sharing the camera would scramble that list.
      const prePass = pass(scene, this.#twin);
      prePass.setResolutionScale(quality.renderScale);
      prePass.transparent = false;
      // Solid things only. Grass and effects are skipped: see layers.ts.
      const solid = new Layers();
      solid.set(LAYER_SOLID);
      prePass.setLayers(solid);
      prePass.setMRT(mrt({ output: normalView }));
      const occlusion = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
      occlusion.resolutionScale = quality.ambientOcclusionScale;
      occlusion.radius.value = 0.9;
      occlusion.thickness.value = 1.2;
      occlusion.useTemporalFiltering = temporal;
      const amount = mix(float(1), occlusion.getTextureNode().sample(screenUV).r, this.#occlusion);
      scenePass.contextNode = builtinAOContext(amount);
    }

    let colour: Node<'vec4'> = scenePass.getTextureNode('output');
    if (temporal) {
      colour = traa(
        colour,
        scenePass.getTextureNode('depth'),
        scenePass.getTextureNode('velocity'),
        camera,
      );
    }

    if (quality.bloom) {
      // Only what is brighter than white glows: the sun, Aether, glints on water.
      const glow = bloom(colour, 1, 0.6, 1.0);
      glow.strength = this.#bloomStrength;
      glow.radius = this.#bloomRadius;
      glow.smoothWidth.value = 0.6;
      colour = colour.add(glow);
    }

    // From here on the picture is in screen brightness, 0 to 1.
    const mapped = toneMapping(ACESFilmicToneMapping, this.exposure, colour);
    let graded: Node<'vec4'> = vec4(this.#grade(mapped.rgb), 1);
    // The brush that makes the picture read as painted. See painterly.ts.
    if (this.#brushed()) {
      // How far away each point of the picture is, in tiles.
      const distance = scenePass.getViewZNode().negate();
      const hold = { reach: this.#brushReach, near: this.#brushNear, amount: this.#brushAmount };
      graded = painterly(graded, hold, distance);
    }
    let final: Node = workingToColorSpace(graded, SRGBColorSpace);

    if (quality.antiAliasing === 'fxaa') final = fxaa(final);
    else if (quality.antiAliasing === 'smaa') final = smaa(final);
    // Last, the edges are firmed up. The cheapest preset goes without, as it does without the brush.
    if (quality.brush > 0) final = sharpenEdges(final, this.#edges);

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
    let graded: Node<'vec3'> = pow(max(colour, 0).div(grey), vec3(this.#contrast)).mul(grey);
    graded = saturation(graded, this.#saturation);
    graded = vibrance(graded, this.#vibrance);
    const light = luminance(graded).clamp(0, 1);
    const dark = light.oneMinus();
    graded = graded.add(this.#shadowTint.rgb.mul(dark.mul(dark)));
    graded = graded.mul(mix(vec3(1), this.#highlightTint.rgb, light));
    const fromCentre = length(screenUV.sub(0.5).mul(2));
    const corner = smoothstep(0.55, 1.5, fromCentre).mul(this.#vignette);
    graded = graded.mul(corner.oneMinus());
    // Keeps the grade from pushing colours outside what a screen can show.
    return graded.clamp(0, 1);
  }
}
