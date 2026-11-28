/**
 * The stage: the one object the rest of the game talks to when it wants
 * something drawn.
 *
 * It owns the graphics, the scene and everything in it. The game hands it the
 * simulation's world each frame and moves the camera. The stage does the rest:
 * light, sky, terrain, the things standing on the island, effects, and the
 * finishing of the picture.
 */
import type { DataIndex } from '@shattersky/data';
import type { IslandView, SimEvent, WorldView } from '@shattersky/protocol';
import { cameraPosition, fog, length, positionWorld } from 'three/tsl';
import {
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu';
import { loadMaterialLayers, createNoiseTexture } from './assets/textures.ts';
import { toFloat } from './coords.ts';
import { EntityView } from './entities.ts';
import { createGpu, type BackendName } from './gpu.ts';
import { SunRig } from './light/sun.ts';
import { HIGHMEADOW, LightState, sampleLight, type Look } from './look.ts';
import { PostPipeline } from './post/pipeline.ts';
import {
  QUALITY,
  QualityGovernor,
  startingQuality,
  type QualityName,
  type QualitySettings,
} from './quality.ts';
import { Atmosphere } from './sky/atmosphere.ts';
import { Sky } from './sky/sky.ts';
import { ISLAND_DEPTH, ISLAND_DETAIL } from './terrain/island-shape.ts';
import { GROUND_LAYERS, Island, type IslandTextures } from './terrain/island.ts';

export interface StageOptions {
  readonly canvas: HTMLCanvasElement;
  readonly data: DataIndex;
  /** Use WebGL 2 even when WebGPU is there. For testing the fallback. */
  readonly forceWebGL?: boolean;
  /** A fixed preset, or `auto` to pick one and adjust it to the machine. */
  readonly quality?: QualityName | 'auto';
  readonly look?: Look;
}

/** What the last frame cost. For the settings menu and the debug panel. */
export interface StageStats {
  /** Milliseconds from one frame to the next, smoothed over about half a second. */
  frameMs: number;
  /** Milliseconds of the stage's own work on the processor in the last frame. */
  workMs: number;
  /** Separate drawing commands sent to the graphics card in the last frame. */
  drawCalls: number;
  triangles: number;
  /** The preset in use. */
  quality: QualityName;
  /** True when the stage is choosing the preset itself. */
  auto: boolean;
}

export interface GroundPoint {
  /** Tiles east, in the simulation's own measure. */
  readonly x: number;
  /** Tiles north. */
  readonly z: number;
}

/** The size of the texture each ground material is loaded at. */
const GROUND_TEXTURE_SIZE = 1024;

export class Stage {
  readonly backend: BackendName;
  readonly scene = new Scene();
  /** The game moves this. The stage only sets its shape to match the canvas. */
  readonly camera = new PerspectiveCamera(38, 16 / 9, 0.5, 2400);
  readonly stats: StageStats;
  /**
   * The time of day, from 0 (morning, as the match begins) to 1 (dusk, as it
   * ends). The game sets this from the match clock.
   */
  dayTime = 0.3;

  readonly #renderer: WebGPURenderer;
  readonly #data: DataIndex;
  readonly #look: Look;
  readonly #atmosphere = new Atmosphere();
  readonly #light = new LightState();
  readonly #sky: Sky;
  readonly #sun: SunRig;
  readonly #post: PostPipeline;
  readonly #textures: IslandTextures;
  readonly #governor = new QualityGovernor();
  readonly #raycaster = new Raycaster();
  readonly #ground = new Plane(new Vector3(0, 1, 0), 0);
  readonly #pointer = new Vector2();
  readonly #hit = new Vector3();
  readonly #observer: ResizeObserver;

  #quality: QualitySettings;
  #island: Island | null = null;
  #entities: EntityView | null = null;
  #time = 0;
  #lastFrameAt: number | null = null;
  #bakedAt = -1;
  #bakedDayTime = -1;
  #disposed = false;

  constructor(
    renderer: WebGPURenderer,
    backend: BackendName,
    options: StageOptions,
    quality: QualityName,
    auto: boolean,
    textures: IslandTextures,
  ) {
    this.#renderer = renderer;
    this.backend = backend;
    this.#data = options.data;
    this.#look = options.look ?? HIGHMEADOW;
    this.#quality = QUALITY[quality];
    this.#textures = textures;
    this.stats = { frameMs: 16.7, workMs: 0, drawCalls: 0, triangles: 0, quality, auto };

    this.#sky = new Sky(renderer, this.#atmosphere);
    this.scene.add(this.#sky.dome);
    this.#sun = new SunRig(this.scene, this.#quality);

    // Distance fades everything toward the colour of the sky behind it.
    const toSurface = positionWorld.sub(cameraPosition);
    this.scene.fogNode = fog(
      this.#atmosphere.hazeColour(toSurface),
      this.#atmosphere.hazeAmount(length(toSurface), positionWorld.y),
    );

    this.camera.position.set(22 + 34, 30, 22 + 44);
    this.camera.lookAt(22, 1, 22);

    this.#post = new PostPipeline(
      renderer,
      this.scene,
      this.camera,
      this.#quality,
      this.#look.grade,
    );

    this.#observer = new ResizeObserver(() => this.resize());
    this.#observer.observe(renderer.domElement);
    this.resize();
  }

  /** The canvas being drawn on. It can differ from the one given, if WebGPU would not start on that one. */
  get canvas(): HTMLCanvasElement {
    return this.#renderer.domElement;
  }

  /** Chooses which island is on screen and builds its terrain. */
  showIsland(island: IslandView): void {
    this.#island?.group.removeFromParent();
    this.#island?.dispose();
    this.#entities?.clear();

    const centreX = toFloat(island.centre.x);
    const centreZ = toFloat(island.centre.y);
    const rimRadius = toFloat(island.rimRadius);
    this.#island = new Island(
      {
        centreX,
        centreZ,
        buildRadius: toFloat(island.buildRadius),
        rimRadius,
        // Each seat's island gets its own coastline, the same on every machine.
        seed: 1009 + island.id * 7919,
      },
      this.#textures,
      this.#quality.name === 'low' ? ISLAND_DETAIL.reduced : ISLAND_DETAIL.full,
    );
    this.scene.add(this.#island.group);
    this.#entities = new EntityView(this.scene, this.#data, island.id);

    // The shadow must hold the whole island and its tallest building.
    const reach = Math.hypot(rimRadius + 2, ISLAND_DEPTH * 0.5 + 6);
    this.#sun.cover(new Vector3(centreX, -ISLAND_DEPTH * 0.5 + 6, centreZ), reach);
  }

  /** Remembers where everything stands. Call just before each simulation step. */
  capture(world: WorldView): void {
    this.#entities?.capture(world);
  }

  /** Reacts to something that happened in the simulation. */
  onEvent(event: SimEvent): void {
    this.#entities?.onEvent(event);
  }

  /**
   * Updates everything and draws one picture. `blend` runs from 0 (the
   * previous tick) to 1 (the latest). `seconds` is the time since the last
   * frame.
   */
  frame(world: WorldView, blend: number, seconds: number): void {
    if (this.#disposed) return;
    const startedAt = performance.now();
    if (this.#lastFrameAt !== null) {
      const between = startedAt - this.#lastFrameAt;
      this.stats.frameMs += (between - this.stats.frameMs) * 0.08;
      if (this.stats.auto) {
        const next = this.#governor.update(between, this.#quality.name);
        if (next !== null) this.#applyQuality(next);
      }
    }
    this.#lastFrameAt = startedAt;
    this.#time += seconds;

    this.#updateLight();
    this.#entities?.update(world, blend, seconds, this.#time);
    this.#sky.follow(this.camera);

    const info = this.#renderer.info;
    info.reset();
    this.#post.render();
    this.stats.drawCalls = info.render.drawCalls;
    this.stats.triangles = info.render.triangles;
    this.stats.workMs = performance.now() - startedAt;
  }

  /** Fits the picture to the canvas's size on the page. Called by itself when the size changes. */
  resize(): void {
    const canvas = this.#renderer.domElement;
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.#quality.maxPixelRatio));
    this.#renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * The spot on the ground under a point of the page, even beyond the rim.
   * Null only when the pointer is above the horizon.
   */
  groundPoint(clientX: number, clientY: number): GroundPoint | null {
    const box = this.#renderer.domElement.getBoundingClientRect();
    this.#pointer.set(
      ((clientX - box.left) / box.width) * 2 - 1,
      -((clientY - box.top) / box.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.#raycaster.setFromCamera(this.#pointer, this.camera);
    if (this.#raycaster.ray.intersectPlane(this.#ground, this.#hit) === null) return null;
    return { x: this.#hit.x, z: this.#hit.z };
  }

  /** Sets a preset, or `auto` to let the stage follow the machine's speed. */
  setQuality(quality: QualityName | 'auto'): void {
    this.stats.auto = quality === 'auto';
    if (quality !== 'auto') this.#applyQuality(quality);
  }

  /** How strongly the build grid shows on the ground, from 0 to 1. */
  setGrid(opacity: number): void {
    if (this.#island !== null) this.#island.gridOpacity.value = opacity;
  }

  /** How strongly the landing ring is lit up, from 0 to 1. */
  setRingGlow(amount: number): void {
    if (this.#island !== null) this.#island.ringGlow.value = amount;
  }

  dispose(): void {
    this.#disposed = true;
    this.#observer.disconnect();
    this.#entities?.clear();
    this.#island?.dispose();
    this.#post.dispose();
    this.#sky.dispose();
    this.#textures.layers.colour.dispose();
    this.#textures.layers.normal.dispose();
    this.#textures.layers.arh.dispose();
    this.#textures.noise.dispose();
    void this.#renderer.dispose();
  }

  #applyQuality(name: QualityName): void {
    if (name === this.#quality.name) return;
    this.#quality = QUALITY[name];
    this.stats.quality = name;
    this.#sun.setQuality(this.#quality);
    this.#post.setQuality(this.#quality);
    this.#bakedAt = -1;
    this.resize();
  }

  #updateLight(): void {
    sampleLight(this.#look, this.dayTime, this.#light);
    this.#atmosphere.apply(this.#light);
    this.#atmosphere.time.value = this.#time;
    this.#sun.update(this.#light);
    this.#post.exposure.value = this.#light.exposure;

    // The sky's light on the world is photographed again when the time of day
    // has moved on, but never more than a few times a second.
    const moved = Math.abs(this.dayTime - this.#bakedDayTime);
    const waited = this.#time - this.#bakedAt;
    if (this.#bakedAt < 0 || (moved > 0.002 && waited > 0.4)) {
      this.scene.environment = this.#sky.bake(this.#quality.environmentSize);
      this.#bakedAt = this.#time;
      this.#bakedDayTime = this.dayTime;
    }
  }
}

/** Starts the graphics, loads what the stage needs and returns it ready to draw. */
export async function createStage(options: StageOptions): Promise<Stage> {
  const gpu = await createGpu(options.canvas, options.forceWebGL === true);
  const asked = options.quality ?? 'auto';
  const quality = asked === 'auto' ? startingQuality(gpu.hints) : asked;
  const layers = await loadMaterialLayers(
    'textures/terrain',
    GROUND_LAYERS,
    GROUND_TEXTURE_SIZE,
    QUALITY[quality].anisotropy,
  );
  const textures: IslandTextures = { layers, noise: createNoiseTexture() };
  return new Stage(gpu.renderer, gpu.backend, options, quality, asked === 'auto', textures);
}
