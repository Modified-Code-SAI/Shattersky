/**
 * Rubble on screen: the blocks, stones, beams and roof tiles that fly out of
 * a falling building, tumble across the grass and come to rest.
 *
 * `debris-plan.ts` decides the pieces, `debris-world.ts` tumbles them, and
 * this file draws them: all the pieces of one kind in a single drawing
 * command, in the same painted surfaces as the buildings they came from.
 *
 * The physics is loaded after the game has started. Until it arrives, and
 * wherever the budget is nothing, buildings fall as they always did: in dust,
 * with a heap of rubble left behind.
 */
import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { ShapeBuilder, type Style } from '../entities/shapes.ts';
import { WHOLE } from '../entities/work.ts';
import { LAYER_FINE, LAYER_SHADOW } from '../layers.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import { seededRandom } from '../noise.ts';
import { PIECE_KINDS, planFall, type Fall, type Piece, type PieceKind } from './debris-plan.ts';
import { DebrisWorld, loadPhysics, type Obstacle } from './debris-world.ts';

/** What each kind of piece is made of. The colours are the stand-in buildings' own. */
const STYLES: Record<PieceKind, Style> = {
  block: { surface: 'masonry', tint: 0xa8947a },
  stone: { surface: 'stone', tint: 0x94846e },
  beam: { surface: 'timber', tint: 0x5a4330 },
  tile: { surface: 'roof', tint: 0xc27560 },
  crystal: { surface: 'plaster', tint: 0x8be4ff, glow: 1.35, metal: 0.35 },
};

/**
 * The shape of one kind of piece: a tile across each way, with its middle at
 * its own middle. Each piece stretches it to its own size.
 */
function shapeOf(kind: PieceKind): BufferGeometry {
  const builder = new ShapeBuilder();
  if (kind === 'stone') {
    // A worn stone with no square corner on it: widest at its waist.
    builder
      .drum([0, -0.5, 0], 0.36, 0.5, 0.45, 6, STYLES.stone)
      .drum([0, -0.05, 0], 0.5, 0.3, 0.55, 6, STYLES.stone);
  } else if (kind === 'crystal') {
    builder.crystal([0, -0.5, 0], 0.48, 1, 5, STYLES.crystal);
  } else {
    builder.box([0, -0.5, 0], [1, 1, 1], STYLES[kind], { taper: kind === 'tile' ? 1 : 0.86 });
  }
  return builder.build();
}

/** A piece waiting for its moment to break loose. */
interface Waiting {
  readonly piece: Piece;
  /** Seconds still to go. */
  left: number;
}

const _matrix = new Matrix4();
const _place = new Vector3();
const _turn = new Quaternion();
const _size = new Vector3();

export class Debris {
  readonly group = new Group();

  readonly #library: SurfaceLibrary;
  readonly #random = seededRandom(24601);
  readonly #meshes: InstancedMesh[] = [];
  readonly #counts: number[] = [];
  #world: DebrisWorld | null = null;
  #physics: Awaited<ReturnType<typeof loadPhysics>> | null = null;
  #most: number;
  #waiting: Waiting[] = [];
  #ground: { x: number; z: number; radius: number } | null = null;
  #obstacles: readonly Obstacle[] = [];
  #disposed = false;
  /** Set while the graphics card has not yet drawn a piece of each kind. */
  #unready = false;

  /** `most` is how many pieces may be about at once. 0 turns rubble off. */
  constructor(library: SurfaceLibrary, most: number) {
    this.#library = library;
    this.#most = Math.max(0, Math.floor(most));
    this.group.name = 'rubble';
    // The physics arrives when it arrives. Nothing waits for it.
    loadPhysics().then(
      (physics) => {
        if (this.#disposed) return;
        this.#physics = physics;
        this.#rebuild();
      },
      (error: unknown) => {
        console.warn(
          'The rubble physics could not be loaded, so buildings fall without it.',
          error,
        );
      },
    );
  }

  /** How many pieces are about, for the frame's figures. */
  get count(): number {
    return this.#world?.count ?? 0;
  }

  /**
   * Changes how many pieces may be about at once. Asking for fewer clears
   * nothing away: the oldest pieces make way as new ones come. Asking for
   * more than there was ever room for starts afresh.
   */
  set most(most: number) {
    const wanted = Math.max(0, Math.floor(most));
    if (wanted === this.#most) return;
    this.#most = wanted;
    if (this.#world !== null && wanted > 0 && wanted <= this.#world.most) {
      this.#world.limit = wanted;
      return;
    }
    this.#rebuild();
  }

  /** Lays the ground the rubble lands on: the island's top, out to its rim. */
  setGround(centreX: number, centreZ: number, radius: number): void {
    this.#ground = { x: centreX, z: centreZ, radius };
    this.#world?.setGround(centreX, centreZ, radius);
    // A new island: the old one's rubble does not come along.
    this.#world?.clear();
    this.#waiting.length = 0;
  }

  /** Says what stands on the island for rubble to bounce off. */
  setObstacles(obstacles: readonly Obstacle[]): void {
    this.#obstacles = obstacles;
    this.#world?.setObstacles(obstacles);
  }

  /** A building begins to fall. Its rubble breaks loose over the next moments. */
  fall(fall: Fall): void {
    if (this.#world === null) return;
    // Rubble that is still waiting has its room kept for it.
    const room = this.#most - this.#waiting.length;
    for (const piece of planFall(fall, this.#random, room)) {
      this.#waiting.push({ piece, left: piece.after });
    }
  }

  /** Moves the rubble on by the time since the last frame, and draws it. */
  update(seconds: number): void {
    const world = this.#world;
    if (world === null) return;

    if (this.#waiting.length > 0) {
      let write = 0;
      for (const waiting of this.#waiting) {
        waiting.left -= seconds;
        if (waiting.left <= 0) world.add(waiting.piece);
        else this.#waiting[write++] = waiting;
      }
      this.#waiting.length = write;
    }

    world.step(seconds);

    const counts = this.#counts;
    for (let i = 0; i < counts.length; i++) counts[i] = 0;
    if (world.count > 0) {
      for (let slot = 0; slot < world.most; slot++) {
        if (!world.alive(slot)) continue;
        const kind = world.kind[slot] ?? 0;
        const mesh = this.#meshes[kind];
        if (mesh === undefined) continue;
        const pose = world.pose;
        const at = slot * 7;
        _place.set(pose[at] ?? 0, pose[at + 1] ?? 0, pose[at + 2] ?? 0);
        _turn.set(pose[at + 3] ?? 0, pose[at + 4] ?? 0, pose[at + 5] ?? 0, pose[at + 6] ?? 1);
        // It shrinks a little as it sinks, so that it does not end at a line.
        const shows = 0.6 + 0.4 * (world.shows[slot] ?? 1);
        _size.set(
          (world.size[slot * 3] ?? 0) * shows,
          (world.size[slot * 3 + 1] ?? 0) * shows,
          (world.size[slot * 3 + 2] ?? 0) * shows,
        );
        mesh.setMatrixAt(counts[kind] ?? 0, _matrix.compose(_place, _turn, _size));
        counts[kind] = (counts[kind] ?? 0) + 1;
      }
    }
    this.#meshes.forEach((mesh, kind) => {
      const count = counts[kind] ?? 0;
      const drawn = mesh.count > 0;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0 || drawn) mesh.instanceMatrix.needsUpdate = true;
    });
    if (this.#unready) this.#primeNow();
  }

  /**
   * Draws one piece of each kind too small to see in the next picture, so
   * that the graphics card has their programs ready before the first building
   * falls. The next frame puts them away again. Rubble that is made afresh,
   * when the physics arrives or the budget changes, readies itself.
   */
  prime(): void {
    this.#unready = true;
    this.#primeNow();
  }

  #primeNow(): void {
    if (this.#meshes.length === 0) return;
    this.#unready = false;
    _matrix.makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -1000, 0);
    for (const mesh of this.#meshes) {
      if (mesh.count > 0) continue;
      mesh.setMatrixAt(0, _matrix);
      mesh.count = 1;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.group.removeFromParent();
    this.#clearMeshes();
    this.#world?.dispose();
    this.#world = null;
    this.#waiting.length = 0;
  }

  /** Makes the physics world and the drawing commands afresh, for the budget as it stands. */
  #rebuild(): void {
    this.#world?.dispose();
    this.#world = null;
    this.#clearMeshes();
    this.#waiting.length = 0;
    if (this.#physics === null || this.#most === 0) return;

    const world = new DebrisWorld(this.#physics, this.#most);
    if (this.#ground !== null) {
      world.setGround(this.#ground.x, this.#ground.z, this.#ground.radius);
    }
    world.setObstacles(this.#obstacles);
    this.#world = world;

    for (const kind of PIECE_KINDS) {
      const shape = shapeOf(kind);
      const material = this.#library.material({ space: 'object' });
      const mesh = new InstancedMesh(shape, material, this.#most);
      mesh.name = `rubble ${kind}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // The pieces are all over the island, which is nearly always in view.
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // What the buildings' material asks of whatever it draws.
      mesh.userData.flash = 0;
      mesh.userData.built = WHOLE;
      mesh.userData.weave = -1;
      mesh.userData.tier = 0;
      mesh.userData.damage = 0;
      // Small and short-lived: it stays out of the cheap first pass, and is
      // drawn into the sun's shadow by name (see layers.ts).
      mesh.layers.set(LAYER_FINE);
      mesh.layers.enable(LAYER_SHADOW);
      this.#meshes.push(mesh);
      this.#counts.push(0);
      this.group.add(mesh);
    }
    this.#unready = true;
  }

  #clearMeshes(): void {
    for (const mesh of this.#meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#meshes.length = 0;
    this.#counts.length = 0;
  }
}
