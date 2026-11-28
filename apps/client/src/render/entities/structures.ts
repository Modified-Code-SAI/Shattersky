/**
 * Draws the buildings and walls standing on the island.
 *
 * Buildings are single objects with a body, perhaps a moving part, and a heap
 * of rubble that takes their place when they fall. Walls are different: a
 * base can hold hundreds of wall tiles, so every post, every span between two
 * posts and every gate is drawn in one batch of its kind.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import type { SimEvent, StructureView, WorldView } from '@shattersky/protocol';
import {
  Box3,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Ray,
} from 'three/webgpu';
import { toFloat } from '../coords.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { Footprint } from '../terrain/grass.ts';
import {
  buildStandIn,
  buildWallPieces,
  type ModelPart,
  type StructureModel,
  type WallPieces,
} from './stand-ins.ts';

/** How long a building takes to come down, in seconds. */
const COLLAPSE_SECONDS = 0.9;
/** How long the pale flash of a hit lasts. */
const FLASH_SECONDS = 0.22;

interface Building {
  readonly id: number;
  readonly def: StructureDef;
  readonly root: Group;
  readonly body: Mesh;
  readonly parts: readonly { readonly mesh: Mesh; readonly part: ModelPart }[];
  readonly rubble: Mesh;
  readonly box: Box3;
  flash: number;
  /** 0 standing, 1 fully down. */
  collapse: number;
  fallen: boolean;
  /** The way a toppling building falls, as a turn about the vertical axis. Null to sink in place. */
  topple: number | null;
  /** Where the moving part is turned to, and where it wants to be. */
  aim: number;
}

interface WallTile {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly gate: boolean;
  readonly height: number;
  fallen: boolean;
  flash: number;
  /** Where its pieces are in each batch, for the flash. -1 when it has none. */
  postAt: number;
  gateAt: number;
  rubbleAt: number;
  armsAt: number[];
}

/** One kind of wall piece, drawn many at a time. */
class Batch {
  mesh: InstancedMesh;
  flash: InstancedBufferAttribute;
  count = 0;

  readonly #geometry: BufferGeometry;
  readonly #library: SurfaceLibrary;
  readonly #group: Group;
  readonly #name: string;

  constructor(group: Group, library: SurfaceLibrary, geometry: BufferGeometry, name: string) {
    this.#group = group;
    this.#library = library;
    this.#geometry = geometry;
    this.#name = name;
    const made = this.#make(64);
    this.mesh = made.mesh;
    this.flash = made.flash;
  }

  begin(): void {
    this.count = 0;
  }

  /** Adds one piece and returns its place in the batch. */
  add(matrix: Matrix4): number {
    if (this.count >= this.mesh.instanceMatrix.count) this.#grow();
    this.mesh.setMatrixAt(this.count, matrix);
    this.flash.setX(this.count, 0);
    return this.count++;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.flash.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }

  #make(capacity: number): { mesh: InstancedMesh; flash: InstancedBufferAttribute } {
    // Each batch needs its own copy of the shape, because the flash amounts
    // are stored alongside it.
    const geometry = this.#geometry.clone();
    const flash = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    flash.setUsage(DynamicDrawUsage);
    geometry.setAttribute('flash', flash);
    const mesh = new InstancedMesh(geometry, this.#library.material({ space: 'world' }), capacity);
    mesh.name = this.#name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    this.#group.add(mesh);
    return { mesh, flash };
  }

  #grow(): void {
    const old = this.mesh;
    const made = this.#make(old.instanceMatrix.count * 2);
    made.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    made.flash.array.set(this.flash.array);
    old.removeFromParent();
    old.dispose();
    old.geometry.dispose();
    this.mesh = made.mesh;
    this.flash = made.flash;
  }
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _scale = new Vector3(1, 1, 1);
const _turn = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _hit = new Vector3();

export class StructureLayer {
  readonly group = new Group();
  /** The tiles that are built on, for the grass. Refreshed by `sync`. */
  readonly footprints: Footprint[] = [];

  readonly #data: DataIndex;
  readonly #library: SurfaceLibrary;
  readonly #island: number;
  readonly #models = new Map<string, StructureModel>();
  readonly #buildings = new Map<number, Building>();
  readonly #walls = new Map<number, WallTile>();
  readonly #wallPieces: WallPieces;
  readonly #posts: Batch;
  readonly #arms: Batch;
  readonly #gates: Batch;
  readonly #wallRubble: Batch;
  #wallKey = '';
  /** Which seat is watching. Hidden structures show only to their owner. */
  viewer = 0;

  constructor(data: DataIndex, library: SurfaceLibrary, island: number) {
    this.#data = data;
    this.#library = library;
    this.#island = island;
    this.group.name = 'structures';
    this.#wallPieces = buildWallPieces();
    this.#posts = new Batch(this.group, library, this.#wallPieces.post, 'wall posts');
    this.#arms = new Batch(this.group, library, this.#wallPieces.arm, 'wall spans');
    this.#gates = new Batch(this.group, library, this.#wallPieces.gate, 'gates');
    this.#wallRubble = new Batch(this.group, library, this.#wallPieces.rubble, 'wall rubble');
  }

  onEvent(event: SimEvent): void {
    switch (event.type) {
      case 'structureDamaged': {
        const building = this.#buildings.get(event.structure);
        if (building !== undefined) building.flash = 1;
        const wall = this.#walls.get(event.structure);
        if (wall !== undefined) wall.flash = 1;
        break;
      }
      case 'structureDestroyed': {
        const building = this.#buildings.get(event.structure);
        if (building !== undefined && !building.fallen) {
          building.fallen = true;
          building.topple =
            event.toppleDirection === null ? null : (event.toppleDirection * Math.PI * 2) / 65536;
        }
        break;
      }
      default:
        break;
    }
  }

  /** Brings what is drawn in line with the world. */
  sync(world: WorldView, seconds: number, time: number): void {
    const seen = new Set<number>();
    this.footprints.length = 0;
    let wallKey = '';

    for (const structure of world.structures) {
      if (structure.island !== this.#island) continue;
      const def = this.#data.structure(structure.type);
      if (def === undefined) continue;
      if (structure.hidden && structure.owner !== this.viewer) continue;
      seen.add(structure.id);
      const turned = structure.facing === 1 || structure.facing === 3;
      const width = turned ? def.footprint.h : def.footprint.w;
      const depth = turned ? def.footprint.w : def.footprint.h;
      this.footprints.push({ x: structure.tile.tx, z: structure.tile.ty, width, depth });

      if (def.category === 'wall') {
        const fallen = structure.state === 'destroyed';
        wallKey += `${structure.id}${fallen ? 'x' : 'o'}`;
        let wall = this.#walls.get(structure.id);
        if (wall === undefined) {
          wall = {
            id: structure.id,
            x: structure.tile.tx,
            z: structure.tile.ty,
            gate: def.passableByOwner === true,
            height: def.heightMilli / 1000,
            fallen,
            flash: 0,
            postAt: -1,
            gateAt: -1,
            rubbleAt: -1,
            armsAt: [],
          };
          this.#walls.set(structure.id, wall);
        }
        wall.fallen = fallen;
        continue;
      }

      let building = this.#buildings.get(structure.id);
      if (building === undefined) {
        building = this.#createBuilding(structure, def, width, depth);
        this.#buildings.set(structure.id, building);
        // Something already in ruins when first seen is simply shown as rubble.
        if (structure.state === 'destroyed') {
          building.fallen = true;
          building.collapse = 1;
        }
      }
      if (structure.state === 'destroyed') building.fallen = true;
      else if (building.fallen) {
        // Rebuilt.
        building.fallen = false;
        building.collapse = 0;
        building.topple = null;
      }
      this.#updateBuilding(building, structure, world, seconds, time);
    }

    for (const [id, building] of this.#buildings) {
      if (seen.has(id)) continue;
      building.root.removeFromParent();
      this.#buildings.delete(id);
    }
    for (const id of this.#walls.keys()) {
      if (!seen.has(id)) {
        this.#walls.delete(id);
        wallKey += `-${id}`;
      }
    }

    if (wallKey !== this.#wallKey) {
      this.#wallKey = wallKey;
      this.#rebuildWalls();
    }
    this.#flashWalls(seconds);
  }

  /** The structure a ray strikes first, by its drawn size. */
  pick(ray: Ray): { id: number; distance: number } | null {
    let best: { id: number; distance: number } | null = null;
    const consider = (id: number, box: Box3): void => {
      if (ray.intersectBox(box, _hit) === null) return;
      const distance = _hit.distanceTo(ray.origin);
      if (best === null || distance < best.distance) best = { id, distance };
    };
    for (const building of this.#buildings.values()) consider(building.id, building.box);
    const box = new Box3();
    for (const wall of this.#walls.values()) {
      box.min.set(wall.x, 0, wall.z);
      box.max.set(wall.x + 1, wall.fallen ? 0.3 : wall.height, wall.z + 1);
      consider(wall.id, box);
    }
    return best;
  }

  /** Where a structure is, for aiming effects at it. Null if it is not drawn. */
  centreOf(id: number, out: Vector3): Vector3 | null {
    const building = this.#buildings.get(id);
    if (building !== undefined) {
      return out.copy(building.root.position).setY((building.def.heightMilli / 1000) * 0.5);
    }
    const wall = this.#walls.get(id);
    if (wall !== undefined) return out.set(wall.x + 0.5, wall.height * 0.5, wall.z + 0.5);
    return null;
  }

  /**
   * Where a structure stands on the ground and how big it is, for effects
   * that cover it. Null if it is not drawn.
   */
  sizeOf(id: number, out: Vector3): { width: number; depth: number; height: number } | null {
    const building = this.#buildings.get(id);
    if (building !== undefined) {
      out.copy(building.root.position).setY(0);
      return {
        width: building.box.max.x - building.box.min.x,
        depth: building.box.max.z - building.box.min.z,
        height: building.def.heightMilli / 1000,
      };
    }
    const wall = this.#walls.get(id);
    if (wall === undefined) return null;
    out.set(wall.x + 0.5, 0, wall.z + 0.5);
    return { width: 1, depth: 1, height: wall.height };
  }

  dispose(): void {
    for (const building of this.#buildings.values()) building.root.removeFromParent();
    this.#buildings.clear();
    this.#walls.clear();
    for (const model of this.#models.values()) {
      model.body.dispose();
      model.rubble.dispose();
      for (const part of model.parts) part.geometry.dispose();
    }
    this.#models.clear();
    for (const batch of [this.#posts, this.#arms, this.#gates, this.#wallRubble]) batch.dispose();
    for (const piece of Object.values(this.#wallPieces)) (piece as BufferGeometry).dispose();
    this.group.removeFromParent();
  }

  #model(def: StructureDef, width: number, depth: number): StructureModel {
    const key = `${def.id}:${width}x${depth}`;
    let model = this.#models.get(key);
    if (model === undefined) {
      model = buildStandIn({
        type: def.id,
        category: def.category,
        width,
        depth,
        height: def.heightMilli / 1000,
      });
      this.#models.set(key, model);
    }
    return model;
  }

  #createBuilding(
    structure: StructureView,
    def: StructureDef,
    width: number,
    depth: number,
  ): Building {
    // A model's own width runs east to west when it faces north.
    const model = this.#model(def, def.footprint.h, def.footprint.w);
    const material = this.#library.material({ space: 'object' });
    const root = new Group();
    root.name = def.id;
    root.position.set(structure.tile.tx + width / 2, 0, structure.tile.ty + depth / 2);
    // Models face +Z. Facing 0 is east, and each step is a quarter turn toward north.
    root.rotation.y = Math.PI / 2 - (structure.facing * Math.PI) / 2;

    const mesh = (geometry: BufferGeometry): Mesh => {
      const made = new Mesh(geometry, material);
      made.castShadow = true;
      made.receiveShadow = true;
      made.userData.flash = 0;
      return made;
    };
    const body = mesh(model.body);
    const parts = model.parts.map((part) => {
      const made = mesh(part.geometry);
      made.position.set(part.pivot[0], part.pivot[1], part.pivot[2]);
      body.add(made);
      return { mesh: made, part };
    });
    const rubble = mesh(model.rubble);
    rubble.visible = false;
    root.add(body, rubble);
    this.group.add(root);

    const height = def.heightMilli / 1000;
    const box = new Box3(
      new Vector3(structure.tile.tx, 0, structure.tile.ty),
      new Vector3(structure.tile.tx + width, height, structure.tile.ty + depth),
    );
    return {
      id: structure.id,
      def,
      root,
      body,
      parts,
      rubble,
      box,
      flash: 0,
      collapse: 0,
      fallen: false,
      topple: null,
      aim: 0,
    };
  }

  #updateBuilding(
    building: Building,
    structure: StructureView,
    world: WorldView,
    seconds: number,
    time: number,
  ): void {
    building.flash = Math.max(0, building.flash - seconds / FLASH_SECONDS);
    building.body.userData.flash = building.flash;
    for (const { mesh } of building.parts) mesh.userData.flash = building.flash;

    const body = building.body;
    if (building.fallen) {
      building.collapse = Math.min(1, building.collapse + seconds / COLLAPSE_SECONDS);
      const t = building.collapse;
      if (building.topple !== null) {
        // A tall building falls over like a felled tree, slowly at first.
        const lean = t * t * (Math.PI / 2) * 0.96;
        const way = building.topple - building.root.rotation.y;
        body.rotation.set(0, 0, 0);
        body.rotateOnAxis(_position.set(Math.sin(way), 0, Math.cos(way)).normalize(), lean);
      } else {
        // Anything else crumples into its own footprint.
        body.position.y = -t * t * (building.def.heightMilli / 1000) * 0.7;
        body.rotation.set(
          Math.sin(building.id * 1.7) * t * 0.12,
          0,
          Math.cos(building.id) * t * 0.1,
        );
      }
      body.visible = t < 1;
      building.rubble.visible = t > 0.45;
      const settle = Math.min(1, (t - 0.45) / 0.4);
      building.rubble.scale.set(1, Math.max(0.05, settle), 1);
      building.box.max.y = 0.6;
      return;
    }

    body.visible = true;
    building.rubble.visible = false;
    body.position.y = 0;
    body.rotation.set(0, 0, 0);
    building.box.max.y = building.def.heightMilli / 1000;

    // A building under construction rises out of the ground.
    let built = 1;
    if (structure.state === 'building' && structure.stateEndsTick !== null) {
      const left = Math.max(0, structure.stateEndsTick - world.tick);
      built = Math.max(0.12, 1 - left / Math.max(1, left + 40));
    }
    body.scale.set(1, built, 1);

    for (const { mesh, part } of building.parts) {
      if (part.motion === 'bob') {
        mesh.position.y = part.pivot[1] + Math.sin(time * 1.3 + building.id) * 0.09;
        mesh.rotation.y = time * 0.45 + building.id;
      } else if (part.motion === 'spin') {
        mesh.rotation.y = time * 1.6;
      } else {
        // Turn to face the target, the short way round, and not instantly.
        const target = structure.target === null ? null : findUnit(world, structure.target);
        if (target !== null) {
          const dx = toFloat(target.pos.x) - building.root.position.x;
          const dz = toFloat(target.pos.y) - building.root.position.z;
          const want = Math.atan2(dx, dz) - building.root.rotation.y;
          let turn = want - building.aim;
          turn = ((((turn + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
          building.aim += turn * Math.min(1, seconds * 9);
        }
        mesh.rotation.y = building.aim;
      }
    }
  }

  /** Lays out every wall piece again. Only runs when a wall is added, removed or knocked down. */
  #rebuildWalls(): void {
    const standing = new Map<string, WallTile>();
    for (const wall of this.#walls.values()) {
      if (!wall.fallen) standing.set(`${wall.x},${wall.z}`, wall);
    }
    for (const batch of [this.#posts, this.#arms, this.#gates, this.#wallRubble]) batch.begin();

    const place = (x: number, z: number, yaw: number): Matrix4 =>
      _matrix.compose(_position.set(x, 0, z), _turn.setFromAxisAngle(_up, yaw), _scale);

    for (const wall of this.#walls.values()) {
      const x = wall.x + 0.5;
      const z = wall.z + 0.5;
      wall.postAt = -1;
      wall.gateAt = -1;
      wall.rubbleAt = -1;
      wall.armsAt = [];
      if (wall.fallen) {
        wall.rubbleAt = this.#wallRubble.add(place(x, z, wall.id * 1.3));
        continue;
      }
      const east = standing.has(`${wall.x + 1},${wall.z}`);
      const west = standing.has(`${wall.x - 1},${wall.z}`);
      const north = standing.has(`${wall.x},${wall.z + 1}`);
      const south = standing.has(`${wall.x},${wall.z - 1}`);
      if (wall.gate) {
        // A gate opens across the line of the wall it sits in.
        const alongZ = (north || south) && !(east || west);
        wall.gateAt = this.#gates.add(place(x, z, alongZ ? Math.PI / 2 : 0));
        continue;
      }
      wall.postAt = this.#posts.add(place(x, z, 0));
      // The span piece reaches toward +X. A turn of -90 degrees points it north.
      if (east) wall.armsAt.push(this.#arms.add(place(x, z, 0)));
      if (north) wall.armsAt.push(this.#arms.add(place(x, z, -Math.PI / 2)));
      if (west) wall.armsAt.push(this.#arms.add(place(x, z, Math.PI)));
      if (south) wall.armsAt.push(this.#arms.add(place(x, z, Math.PI / 2)));
    }
    for (const batch of [this.#posts, this.#arms, this.#gates, this.#wallRubble]) batch.end();
  }

  #flashWalls(seconds: number): void {
    let changed = false;
    for (const wall of this.#walls.values()) {
      if (wall.flash <= 0) continue;
      wall.flash = Math.max(0, wall.flash - seconds / FLASH_SECONDS);
      changed = true;
      if (wall.postAt >= 0) this.#posts.flash.setX(wall.postAt, wall.flash);
      if (wall.gateAt >= 0) this.#gates.flash.setX(wall.gateAt, wall.flash);
      for (const at of wall.armsAt) this.#arms.flash.setX(at, wall.flash);
    }
    if (!changed) return;
    this.#posts.flash.needsUpdate = true;
    this.#arms.flash.needsUpdate = true;
    this.#gates.flash.needsUpdate = true;
  }
}

function findUnit(world: WorldView, id: number): WorldView['units'][number] | null {
  // The list is in rising id order, so a search by halves finds it quickly.
  const units = world.units;
  let low = 0;
  let high = units.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const unit = units[middle];
    if (unit === undefined) return null;
    if (unit.id === id) return unit;
    if (unit.id < id) low = middle + 1;
    else high = middle - 1;
  }
  return null;
}
