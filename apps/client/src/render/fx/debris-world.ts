/**
 * The little world of physics that tumbles rubble: blocks that fly out of a
 * falling building, bounce off the ground and its neighbours, come to rest,
 * lie a while and sink away. Past the rim they fall into the clouds.
 *
 * It is for the eye alone. The game never reads it, and two players may see
 * different rubble. The physics is Rapier, loaded on its own after the game
 * has started, so that nobody waits for it.
 */
// Only the types are taken here. The library itself is fetched by `loadPhysics`.
import type * as RapierModule from '@dimforge/rapier3d-compat';
import { PIECE_KINDS, type Piece } from './debris-plan.ts';

type Rapier = typeof RapierModule;
type World = InstanceType<Rapier['World']>;
type RigidBody = InstanceType<Rapier['RigidBody']>;
type Collider = InstanceType<Rapier['Collider']>;

/** Something standing that rubble bounces off: a building or a piece of wall. */
export interface Obstacle {
  /** The middle of its footprint on the ground. */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** How hard rubble is pulled down, in tiles a second each second. */
const GRAVITY = 20;
/** The physics likes to move on in steps of about this length. */
const STEP = 1 / 60;
/**
 * A slow frame is covered in a few longer steps, up to this many. A frame
 * longer than `LONGEST_FRAME` is cut short: after a pause the rubble simply
 * carries on from where it was.
 */
const MOST_STEPS = 4;
const LONGEST_FRAME = 0.1;
/** A piece lies no longer than this before it sinks away, in seconds. */
const LIE_AT_MOST = 6;
/** A piece that has come to rest lies at least until this long after it broke loose. */
const LIE_AT_LEAST = 2.5;
const SINK_SECONDS = 1.1;
/** A piece this far below the island has fallen into the clouds. */
const LOST_BELOW = -30;
/** Buildings are a little smaller than the ground they stand on. */
const INSET = 0.88;

const FREE = 0;
const FLYING = 1;
const SINKING = 2;

/** Loads the physics. It is two megabytes, so the game starts without it. */
export async function loadPhysics(): Promise<Rapier> {
  const rapier = await import('@dimforge/rapier3d-compat');
  await rapier.init();
  return rapier;
}

export class DebrisWorld {
  /** How many pieces there is room for. */
  readonly most: number;
  /** Seven numbers a piece: where its middle is, and how it is turned (a quaternion). */
  readonly pose: Float32Array;
  /** Three numbers a piece: how wide, tall and deep it is. */
  readonly size: Float32Array;
  /** For each piece, its place in PIECE_KINDS. */
  readonly kind: Uint8Array;
  /** For each piece, how much of it still shows: 1, down to 0 as it sinks away. */
  readonly shows: Float32Array;

  readonly #rapier: Rapier;
  readonly #world: World;
  readonly #state: Uint8Array;
  readonly #age: Float32Array;
  readonly #bodies: (RigidBody | null)[];
  #ground: Collider | null = null;
  #obstacles: Collider[] = [];
  #alive = 0;
  #limit: number;

  constructor(rapier: Rapier, most: number) {
    this.#rapier = rapier;
    this.most = Math.max(1, Math.floor(most));
    this.#limit = this.most;
    this.#world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    this.pose = new Float32Array(this.most * 7);
    this.size = new Float32Array(this.most * 3);
    this.kind = new Uint8Array(this.most);
    this.shows = new Float32Array(this.most);
    this.#state = new Uint8Array(this.most);
    this.#age = new Float32Array(this.most);
    this.#bodies = new Array<RigidBody | null>(this.most).fill(null);
  }

  /** How many pieces are flying, lying or sinking. */
  get count(): number {
    return this.#alive;
  }

  /**
   * How many pieces may be about at once, when that is fewer than there is
   * room for. Lowering it clears nothing away: the oldest pieces make way as
   * new ones come.
   */
  get limit(): number {
    return this.#limit;
  }

  set limit(limit: number) {
    this.#limit = Math.min(this.most, Math.max(1, Math.floor(limit)));
  }

  /** Whether a slot holds a piece to draw. */
  alive(slot: number): boolean {
    return this.#state[slot] !== FREE;
  }

  /** Lays the island's ground: a round table with its top at height zero. */
  setGround(centreX: number, centreZ: number, radius: number): void {
    if (this.#ground !== null) this.#world.removeCollider(this.#ground, false);
    const thick = 2;
    this.#ground = this.#world.createCollider(
      this.#rapier.ColliderDesc.cylinder(thick / 2, radius)
        .setTranslation(centreX, -thick / 2, centreZ)
        .setFriction(0.9)
        .setRestitution(0.15),
    );
  }

  /** Says what stands on the island, in place of whatever stood before. */
  setObstacles(obstacles: readonly Obstacle[]): void {
    for (const collider of this.#obstacles) this.#world.removeCollider(collider, true);
    this.#obstacles = obstacles.map((obstacle) => {
      return this.#world.createCollider(
        this.#rapier.ColliderDesc.cuboid(
          (obstacle.width * INSET) / 2,
          obstacle.height / 2,
          (obstacle.depth * INSET) / 2,
        )
          .setTranslation(obstacle.x, obstacle.height / 2, obstacle.z)
          .setFriction(0.7)
          .setRestitution(0.2),
      );
    });
  }

  /**
   * Lets one piece loose. When there is no room, the piece that has been
   * about longest makes way for it.
   */
  add(piece: Piece): void {
    while (this.#alive >= this.#limit) {
      let oldest = -1;
      for (let i = 0; i < this.most; i++) {
        if (this.#state[i] === FREE) continue;
        if (oldest === -1 || (this.#age[i] ?? 0) > (this.#age[oldest] ?? 0)) oldest = i;
      }
      if (oldest === -1) break;
      this.#release(oldest);
    }
    const slot = this.#state.indexOf(FREE);
    if (slot === -1) return;

    const rapier = this.#rapier;
    const half = piece.yaw / 2;
    const body = this.#world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setTranslation(piece.x, piece.y, piece.z)
        .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) })
        .setLinvel(piece.vx, piece.vy, piece.vz)
        .setAngvel({ x: piece.wx, y: piece.wy, z: piece.wz })
        .setLinearDamping(0.15)
        .setAngularDamping(0.7),
    );
    this.#world.createCollider(
      rapier.ColliderDesc.cuboid(piece.sx / 2, piece.sy / 2, piece.sz / 2)
        .setFriction(0.85)
        .setRestitution(0.22),
      body,
    );
    this.#bodies[slot] = body;
    this.#state[slot] = FLYING;
    this.#age[slot] = 0;
    this.shows[slot] = 1;
    this.kind[slot] = Math.max(0, PIECE_KINDS.indexOf(piece.kind));
    this.size.set([piece.sx, piece.sy, piece.sz], slot * 3);
    this.pose.set([piece.x, piece.y, piece.z, 0, Math.sin(half), 0, Math.cos(half)], slot * 7);
    this.#alive += 1;
  }

  /** Moves everything on by the time since the last frame. */
  step(seconds: number): void {
    const span = Math.min(seconds, LONGEST_FRAME);
    if (this.#alive === 0 || span <= 0) return;
    const steps = Math.min(MOST_STEPS, Math.max(1, Math.round(span / STEP)));
    this.#world.timestep = span / steps;
    for (let i = 0; i < steps; i++) this.#world.step();

    for (let slot = 0; slot < this.most; slot++) {
      const state = this.#state[slot];
      if (state === FREE) continue;
      const age = (this.#age[slot] ?? 0) + span;
      this.#age[slot] = age;
      const at = slot * 7;

      if (state === SINKING) {
        const shows = (this.shows[slot] ?? 0) - span / SINK_SECONDS;
        if (shows <= 0) {
          this.#release(slot);
          continue;
        }
        this.shows[slot] = shows;
        // It goes down by about its own height.
        const tall = Math.max(this.size[slot * 3] ?? 0, this.size[slot * 3 + 1] ?? 0);
        this.pose[at + 1] = (this.pose[at + 1] ?? 0) - (span / SINK_SECONDS) * tall;
        continue;
      }

      const body = this.#bodies[slot];
      if (body === null || body === undefined) continue;
      const place = body.translation();
      const turn = body.rotation();
      this.pose[at] = place.x;
      this.pose[at + 1] = place.y;
      this.pose[at + 2] = place.z;
      this.pose[at + 3] = turn.x;
      this.pose[at + 4] = turn.y;
      this.pose[at + 5] = turn.z;
      this.pose[at + 6] = turn.w;
      if (place.y < LOST_BELOW) {
        this.#release(slot);
      } else if (age > LIE_AT_MOST || (age > LIE_AT_LEAST && body.isSleeping())) {
        // It has had its moment. Its body leaves the physics, and it sinks.
        this.#world.removeRigidBody(body);
        this.#bodies[slot] = null;
        this.#state[slot] = SINKING;
      }
    }
  }

  /** Clears every piece away at once. */
  clear(): void {
    for (let slot = 0; slot < this.most; slot++) {
      if (this.#state[slot] !== FREE) this.#release(slot);
    }
  }

  dispose(): void {
    this.clear();
    this.#world.free();
  }

  #release(slot: number): void {
    const body = this.#bodies[slot];
    if (body !== null && body !== undefined) this.#world.removeRigidBody(body);
    this.#bodies[slot] = null;
    if (this.#state[slot] !== FREE) this.#alive -= 1;
    this.#state[slot] = FREE;
    this.shows[slot] = 0;
  }
}
