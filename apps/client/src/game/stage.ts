/**
 * The stage: everything the game client asks of the renderer, in one place.
 *
 * The client moves the camera, feeds the stage the simulation's state and
 * events, and asks it where the pointer touches the ground. It never reaches
 * into the renderer's insides.
 *
 * The renderer thread is building `render/index.ts` with a `createStage` of
 * this same shape. Until that lands, `createStage` here wraps the three
 * placeholder pieces from the foundations build. When it lands, this file
 * shrinks to a re-export, and nothing else in `game/` or `ui/` changes.
 */
import type { DataIndex } from '@shattersky/data';
import {
  fixedFromMilli,
  type IslandView,
  type SimEvent,
  type WorldView,
} from '@shattersky/protocol';
import {
  Plane,
  Raycaster,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three/webgpu';
import { EntityView } from '../render/entities.ts';
import { createRenderer } from '../render/renderer.ts';
import { createWorld } from '../render/scene.ts';

export type BackendName = 'WebGPU' | 'WebGL 2';

export type QualityName = 'ultra' | 'high' | 'medium' | 'low' | 'auto';

export const QUALITY_NAMES: readonly QualityName[] = ['auto', 'ultra', 'high', 'medium', 'low'];

/** A spot on the ground in tiles: `x` runs east, `z` is the simulation's `y`. */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

export interface StageStats {
  /** Milliseconds the last frame took. */
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

export interface Stage {
  readonly backend: BackendName;
  /** The canvas being drawn on. It may not be the one the page started with. */
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  /** The client sets its position, where it looks and its field of view. Nothing else. */
  readonly camera: PerspectiveCamera;
  /**
   * Chooses the island on screen and drops everything drawn so far. Call it
   * when a match starts and whenever the view moves to another island.
   */
  showIsland(island: IslandView): void;
  /** Remembers where everything stands. Call just before each simulation step. */
  capture(world: WorldView): void;
  onEvent(event: SimEvent): void;
  /** Updates and draws. `blend` runs from 0 (the previous tick) to 1 (the latest). */
  frame(world: WorldView, blend: number, seconds: number): void;
  resize(width: number, height: number): void;
  /**
   * The spot on the ground under a point of the window, or null when the
   * pointer is on the sky above the horizon. The spot may lie beyond the rim.
   */
  groundPoint(clientX: number, clientY: number): GroundPoint | null;
  setQuality(quality: QualityName): void;
  readonly stats: StageStats;
}

export interface StageOptions {
  readonly canvas: HTMLCanvasElement;
  readonly data: DataIndex;
  /** Use WebGL 2 even when WebGPU is there. For testing the fallback. */
  readonly forceWebGL: boolean;
  readonly quality: QualityName;
}

/** The island every match uses, before any match exists to ask. */
function defaultIsland(data: DataIndex): IslandView {
  const rules = data.data.rules.island;
  const middle = fixedFromMilli(rules.sizeTiles * 500);
  return {
    id: 0,
    owner: 0,
    sizeTiles: rules.sizeTiles,
    centre: { x: middle, y: middle },
    buildRadius: fixedFromMilli(rules.buildRadiusMilli),
    rimRadius: fixedFromMilli(rules.rimRadiusMilli),
  };
}

export async function createStage(options: StageOptions): Promise<Stage> {
  const { renderer, backend } = await createRenderer(options.canvas, {
    forceWebGL: options.forceWebGL,
  });
  // The renderer may have had to swap the canvas for a fresh one.
  const canvas = renderer.domElement;
  const world = createWorld(defaultIsland(options.data), 1);
  let entities = new EntityView(world.scene, options.data, 0);

  const raycaster = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const pointer = new Vector2();
  const hit = new Vector3();
  const stats: StageStats = { frameMs: 0, drawCalls: 0, triangles: 0 };
  let clock = 0;

  return {
    backend,
    canvas,
    scene: world.scene,
    camera: world.camera,
    stats,

    showIsland(island) {
      entities.clear();
      entities = new EntityView(world.scene, options.data, island.id);
    },

    capture(view) {
      entities.capture(view);
    },

    onEvent(event) {
      entities.onEvent(event);
    },

    frame(view, blend, seconds) {
      clock += seconds;
      entities.update(view, blend, seconds, clock);
      renderer.render(world.scene, world.camera);
      // The placeholder does not time its drawing. The time between frames stands in.
      stats.frameMs = seconds * 1000;
    },

    resize(width, height) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      world.camera.aspect = width / Math.max(1, height);
      world.camera.updateProjectionMatrix();
    },

    groundPoint(clientX, clientY) {
      const box = canvas.getBoundingClientRect();
      pointer.set(
        ((clientX - box.left) / box.width) * 2 - 1,
        -((clientY - box.top) / box.height) * 2 + 1,
      );
      world.camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer, world.camera);
      if (raycaster.ray.intersectPlane(ground, hit) === null) return null;
      return { x: hit.x, z: hit.z };
    },

    setQuality() {
      // The placeholder scene has one look. The real renderer has presets.
    },
  };
}
