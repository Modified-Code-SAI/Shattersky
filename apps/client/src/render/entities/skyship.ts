/**
 * A raider's skyship, put on screen.
 *
 * While an island is being raided, the raider's ship waits off its shoulder
 * on the side that faces the raider's own island. It flies in as the scout
 * begins, the squads' comets leave from under its keel, and it flies home
 * when the raid is over. Its shape and its path are in `skyship-shape.ts`.
 *
 * The ship is for the eye only. Nothing in the game depends on it.
 */
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, Vector3 } from 'three/webgpu';
import type { WorldView } from '@shattersky/protocol';
import type { Particles } from '../fx/particles.ts';
import { clothColour, TEAM_COLOURS, type SurfaceLibrary } from '../materials/surface.ts';
import { SHOULDER_REACH } from '../terrain/island-shape.ts';
import {
  ENGINE,
  HATCH,
  buildSkyship,
  neighbourOf,
  paintCloth,
  skyshipPose,
  stationFor,
  stepAway,
  type ShipPose,
  type ShipShape,
  type Station,
} from './skyship-shape.ts';

/** How far beyond the island's wooded shoulder the ship waits. */
const BEYOND_SHOULDER = 3;
/** Taller than anything: the shared material draws a mesh only up to its `built` height. */
const WHOLE = 1e6;

const _cloth = new Color();
const _engine = new Vector3();

export class Skyship {
  readonly group = new Group();

  readonly #particles: Particles;
  readonly #shape: ShipShape;
  readonly #mesh: Mesh;
  readonly #colours: BufferAttribute;
  readonly #pose: ShipPose = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
  readonly #hatch = new Vector3();
  #island = -1;
  #owner = 0;
  /** Where the other Wardens' islands float, as the far view draws them. */
  #homes: readonly { readonly x: number; readonly z: number }[] = [];
  #centreX = 0;
  #centreZ = 0;
  #standOff = 0;
  #station: Station | null = null;
  /** 1 is out of sight, 0 is waiting at its station. */
  #away = 1;
  #leaving = false;
  /** The raider whose colour the cloth is painted in. */
  #raider = -1;
  /** True until the first frame after an island came on screen. */
  #first = true;

  constructor(library: SurfaceLibrary, particles: Particles) {
    this.#particles = particles;
    this.#shape = buildSkyship();
    const shape = this.#shape;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(shape.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(shape.normals, 3));
    this.#colours = new BufferAttribute(shape.colours, 3);
    geometry.setAttribute('color', this.#colours);
    geometry.setAttribute('surface', new BufferAttribute(shape.surfaces, 1));
    geometry.setAttribute('paint', new BufferAttribute(shape.paints, 3));
    geometry.computeBoundingSphere();
    this.#mesh = new Mesh(geometry, library.material({ space: 'object' }));
    this.#mesh.name = 'skyship';
    this.#mesh.castShadow = true;
    this.#mesh.receiveShadow = true;
    this.#mesh.userData.flash = 0;
    this.#mesh.userData.built = WHOLE;
    this.#mesh.userData.weave = -1;
    this.group.name = 'skyship';
    this.group.add(this.#mesh);
    this.group.visible = false;
  }

  /**
   * Where squads leave the ship, or null when no ship waits over the island.
   * The vector is the ship's own: read it, do not keep it.
   */
  get hatch(): Vector3 | null {
    return this.group.visible && !this.#leaving ? this.#hatch : null;
  }

  /** The middle of the ship, or null when none waits over the island. */
  centre(out: Vector3): Vector3 | null {
    if (!this.group.visible || this.#leaving) return null;
    return out.copy(this.group.position);
  }

  /**
   * Chooses the island the ship is drawn over. Any ship that was there is
   * gone. `homes` are the places of the neighbouring islands in the far view:
   * a raider's ship comes from one of them and goes back to it.
   */
  place(
    island: number,
    owner: number,
    centreX: number,
    centreZ: number,
    rimRadius: number,
    homes: readonly { readonly x: number; readonly z: number }[],
  ): void {
    this.#island = island;
    this.#owner = owner;
    this.#homes = homes;
    this.#centreX = centreX;
    this.#centreZ = centreZ;
    this.#standOff = rimRadius + SHOULDER_REACH + BEYOND_SHOULDER;
    this.#station = null;
    this.#away = 1;
    this.#leaving = false;
    this.#first = true;
    this.group.visible = false;
  }

  /** `time` is the seconds the stage has been running. */
  sync(world: WorldView, seconds: number, time: number): void {
    const raid = world.raids.find((r) => r.island === this.#island && r.phase !== 'ended');
    const raider = raid?.attackers[0];
    if (raid !== undefined && raider !== undefined) {
      if (this.#station === null || raider !== this.#raider) {
        // Every island has its own ground, so the simulation does not say where
        // one lies from another. The far view does: each other seat has a neighbour.
        const home =
          this.#homes[neighbourOf(raider, this.#owner) % Math.max(1, this.#homes.length)];
        this.#station = stationFor(
          this.#centreX,
          this.#centreZ,
          this.#standOff,
          home?.x ?? this.#centreX + 1,
          home?.z ?? this.#centreZ,
        );
      }
      if (raider !== this.#raider) {
        this.#raider = raider;
        clothColour(TEAM_COLOURS[raider % TEAM_COLOURS.length] ?? 0xffffff, _cloth);
        paintCloth(this.#shape, _cloth);
        this.#colours.needsUpdate = true;
      }
      // A ship that was already there when the island came on screen is simply there.
      if (this.#first) this.#away = 0;
      this.#leaving = false;
    } else if (this.#station !== null) {
      this.#leaving = true;
    }
    this.#first = false;
    const station = this.#station;
    if (station === null) return;
    this.#away = stepAway(this.#away, seconds, !this.#leaving);
    if (this.#leaving && this.#away >= 1) {
      this.#station = null;
      this.group.visible = false;
      return;
    }

    const pose = skyshipPose(station, this.#away, this.#leaving, time, this.#pose);
    this.group.visible = true;
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.set(0, pose.yaw, pose.roll, 'YXZ');
    this.group.updateMatrixWorld();
    this.#hatch.set(HATCH.x, HATCH.y, HATCH.z).applyMatrix4(this.group.matrixWorld);

    // The engine's light, stronger while the ship is under way.
    _engine.set(ENGINE.x, ENGINE.y, ENGINE.z).applyMatrix4(this.group.matrixWorld);
    const push = 0.55 + this.#away * 0.45;
    this.#particles.show(_engine.x, _engine.y, _engine.z, 2.2, 0x8fe2ff, 1.6, 0.5 * push);
    this.#particles.show(_engine.x, _engine.y, _engine.z, 0.8, 0xe8fbff, 4, 0.9 * push);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh.geometry.dispose();
  }
}
