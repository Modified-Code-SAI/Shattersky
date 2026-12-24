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
import type { ModelLibrary } from '../assets/models.ts';
import { toFloat } from '../coords.ts';
import type { Obstacle } from '../fx/debris-world.ts';
import type { Particles } from '../fx/particles.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { Footprint } from '../terrain/grass.ts';
import {
  buildStandIn,
  buildWallPieces,
  rubbleHeap,
  type ModelPart,
  type StructureModel,
  type WallPieces,
} from './stand-ins.ts';
import { ShapeBuilder, type Style } from './shapes.ts';
import {
  dropDepth,
  fireParts,
  windParts,
  restingParts,
  riseDepth,
  spinAngle,
  stepParts,
  type PartState,
} from './part-motion.ts';
import type { GhostShape } from '../marks/marks.ts';
import { toppleAxis } from './topple.ts';
import { WHOLE, workShown } from './work.ts';

/** The simulation runs this many steps a second. */
const TICKS_PER_SECOND = 20;

/** How long a building takes to come down, in seconds. */
const COLLAPSE_SECONDS = 0.9;
/** How long the pale flash of a hit lasts. */
const FLASH_SECONDS = 0.22;
/** How far a trap that has gone off is left tilted, in radians. */
const SPENT_TILT = 0.14;
/** How long a building takes to rise again from its rubble. */
const RISE_SECONDS = 0.9;
/** The light of a Builder Wisp and of the line it weaves. */
const WISP_LIGHT = 0xa8ecff;
/** Turret types that visibly elevate their barrels toward aerial or lofted targets. */
const ELEVATING_TURRETS: ReadonlySet<string> = new Set([
  'stormpiercer',
  'cometcaster',
  'watchspire',
  'aetherRepeater',
  'boltTurret',
]);

/** Builds a compact 4-barrel gatling crystal-brass rotor aligned along +Z for Aether Repeaters. */
function buildRepeaterBarrel(): BufferGeometry {
  const shape = new ShapeBuilder();
  const brass: Style = { surface: 'metal', tint: 0xcfa85e, metal: 0.85 };
  const steel: Style = { surface: 'metal', tint: 0x5d6878, metal: 0.82 };
  const aether: Style = { surface: 'plaster', tint: 0x7fd2ff, glow: 0.9, metal: 0.32 };
  // Central brass hub & glowing aether core rod.
  shape.drum([0, 0, -0.15], 0.15, 0.15, 0.12, 8, brass, { pitch: Math.PI / 2 });
  shape.drum([0, 0, 0.44], 0.14, 0.14, 0.08, 8, brass, { pitch: Math.PI / 2 });
  shape.drum([0, 0, -0.08], 0.065, 0.055, 0.68, 6, aether, { pitch: Math.PI / 2 });
  // Four symmetrical rotary barrels around the core.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bx = Math.cos(a) * 0.11;
    const by = Math.sin(a) * 0.11;
    shape.drum([bx, by, -0.12], 0.036, 0.03, 0.78, 6, steel, { pitch: Math.PI / 2 });
  }
  return shape.build();
}

interface Building {
  readonly id: number;
  readonly def: StructureDef;
  readonly root: Group;
  readonly body: Mesh;
  readonly parts: readonly {
    readonly mesh: Mesh;
    readonly part: ModelPart;
    /** For a part that shows a store filling: its place in the row, from 1. 0 otherwise. */
    readonly step: number;
  }[];
  /** Optional spinning rotary barrel assembly mounted on an Aether Repeater's head. */
  readonly barrel: Mesh | null;
  readonly rubble: Mesh;
  readonly box: Box3;
  /** Where it is drawn: the tile under its south-west corner, and its facing. */
  tx: number;
  ty: number;
  facing: number;
  flash: number;
  /** 0 standing, 1 fully down. */
  collapse: number;
  fallen: boolean;
  /** The way a toppling building falls, as a turn about the vertical axis. Null to sink in place. */
  topple: number | null;
  /** Where the moving part is turned to (yaw) and tilted vertically (pitch). */
  aim: number;
  pitch: number;
  /** Firing recoil kickback (0..1) that snaps back on each shot. */
  recoil: number;
  /** Rotary barrel spin velocity and accumulated roll angle for rapid-fire repeaters. */
  spinRate: number;
  barrelRoll: number;
  /** Where its rising and dropping parts are in their movements. */
  readonly moving: PartState;
  /** How many parts show its store filling. */
  readonly steps: number;
  /** How high its model stands, moving parts included. */
  readonly top: number;
  /** 0 as it starts to rise again from its rubble, 1 once it stands. */
  rise: number;
  /** Counts up to the next spark of the Wisp at work on it. */
  spark: number;
  /** Counts up to the next ambient puff (damage smoke, Starheart mote, or L4-L5 aura). */
  ambient: number;
}

interface WallTile {
  readonly id: number;
  /** Its tile. A wall piece can be moved, so these follow the world. */
  x: number;
  z: number;
  level: number;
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
  tier: InstancedBufferAttribute;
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
    this.tier = made.tier;
  }

  begin(): void {
    this.count = 0;
  }

  /** Adds one piece and returns its place in the batch. */
  add(matrix: Matrix4, tier = 0): number {
    if (this.count >= this.mesh.instanceMatrix.count) this.#grow();
    this.mesh.setMatrixAt(this.count, matrix);
    this.flash.setX(this.count, 0);
    this.tier.setX(this.count, tier);
    return this.count++;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.flash.needsUpdate = true;
    this.tier.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }

  #make(capacity: number): {
    mesh: InstancedMesh;
    flash: InstancedBufferAttribute;
    tier: InstancedBufferAttribute;
  } {
    // Each batch needs its own copy of the shape, because the flash and tier
    // amounts are stored alongside it.
    const geometry = this.#geometry.clone();
    const flash = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    flash.setUsage(DynamicDrawUsage);
    geometry.setAttribute('flash', flash);
    const tier = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    tier.setUsage(DynamicDrawUsage);
    geometry.setAttribute('tier', tier);
    const mesh = new InstancedMesh(geometry, this.#library.material({ space: 'world' }), capacity);
    mesh.name = this.#name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    this.#group.add(mesh);
    return { mesh, flash, tier };
  }

  #grow(): void {
    const old = this.mesh;
    const made = this.#make(old.instanceMatrix.count * 2);
    made.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    made.flash.array.set(this.flash.array);
    made.tier.array.set(this.tier.array);
    old.removeFromParent();
    old.dispose();
    old.geometry.dispose();
    this.mesh = made.mesh;
    this.flash = made.flash;
    this.tier = made.tier;
  }
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _scale = new Vector3(1, 1, 1);
const _turn = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _hit = new Vector3();
const _wallBox = new Box3();

export class StructureLayer {
  readonly group = new Group();
  /** The tiles that are built on, for the grass. Updated when `footprintRevision` changes. */
  readonly footprints: Footprint[] = [];
  footprintRevision = 0;
  #footprintKey = 0;
  /**
   * Every building and piece of wall that stands, for rubble to bounce off.
   * Ruins and traps are left out. `standingRevision` goes up when it changes.
   */
  readonly standing: Obstacle[] = [];
  standingRevision = 0;
  #standingKey = 0;

  readonly #data: DataIndex;
  readonly #library: SurfaceLibrary;
  readonly #island: number;
  readonly #particles: Particles | null;
  readonly #loaded: ModelLibrary;
  readonly #models = new Map<string, StructureModel>();
  /** The shapes this layer made itself. Loaded models belong to the library and outlive it. */
  readonly #own: BufferGeometry[] = [];
  readonly #buildings = new Map<number, Building>();
  readonly #walls = new Map<number, WallTile>();
  readonly #wallPieces: WallPieces;
  readonly #posts: Batch;
  readonly #arms: Batch;
  readonly #gates: Batch;
  readonly #wallRubble: Batch;
  readonly #seen = new Set<number>();
  readonly #standingWalls = new Map<number, WallTile>();
  #repeaterBarrelGeo: BufferGeometry | null = null;
  #wallKey = 0;
  /** Which seat is watching. Hidden structures show only to their owner. */
  viewer = 0;
  /** Scales ambient smoke/ember particle emission (`0` suppresses on software/reduced-motion). */
  #ambientScale = 1;

  constructor(
    data: DataIndex,
    library: SurfaceLibrary,
    models: ModelLibrary,
    island: number,
    particles: Particles | null = null,
  ) {
    this.#data = data;
    this.#library = library;
    this.#loaded = models;
    this.#island = island;
    this.#particles = particles;
    this.group.name = 'structures';
    if (models.wall === null) {
      const pieces = buildWallPieces();
      this.#wallPieces = pieces;
      this.#own.push(pieces.post, pieces.arm, pieces.gate, pieces.rubble);
    } else {
      const rubble = rubbleHeap(1, 1, 3);
      this.#own.push(rubble);
      this.#wallPieces = { ...models.wall, rubble };
    }
    this.#posts = new Batch(this.group, library, this.#wallPieces.post, 'wall posts');
    this.#arms = new Batch(this.group, library, this.#wallPieces.arm, 'wall spans');
    this.#gates = new Batch(this.group, library, this.#wallPieces.gate, 'gates');
    this.#wallRubble = new Batch(this.group, library, this.#wallPieces.rubble, 'wall rubble');
  }

  get ambientScale(): number {
    return this.#ambientScale;
  }

  /** Scales ambient smoke/ember particle emission (`0` disables on software/reduced-motion). */
  setAmbientScale(scale: number): void {
    this.#ambientScale = Number.isFinite(scale) ? Math.min(1, Math.max(0, scale)) : 1;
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
      case 'projectileFired': {
        // A part that drops when its building fires, plus firing recoil and barrel spin.
        const building = this.#buildings.get(event.source);
        if (building !== undefined) {
          fireParts(building.moving);
          building.recoil = 1;
          if (building.def.id === 'aetherRepeater') {
            building.spinRate = Math.min(28, building.spinRate + 9.5);
          }
        }
        break;
      }
      case 'chainStruck':
      case 'coneStruck': {
        const building = this.#buildings.get(event.source);
        if (building !== undefined) building.recoil = Math.max(building.recoil, 0.75);
        break;
      }
      case 'structureWindup': {
        // A part that drops ahead of an attack and lands with it, such as the
        // Repulsor Pylon's ring. A building with no such part does not react.
        const building = this.#buildings.get(event.structure);
        if (building !== undefined) {
          windParts(building.moving, (event.strikeTick - event.tick) / TICKS_PER_SECOND);
        }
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
    const seen = this.#seen;
    seen.clear();
    let wallKey = 1;
    let standingKey = 1;
    let footprintKey = 1;

    for (const structure of world.structures) {
      if (structure.island !== this.#island) continue;
      const def = this.#data.structure(structure.type);
      if (def === undefined) continue;
      if (structure.hidden && structure.owner !== this.viewer) continue;
      seen.add(structure.id);
      const turned = structure.facing === 1 || structure.facing === 3;
      const width = turned ? def.footprint.h : def.footprint.w;
      const depth = turned ? def.footprint.w : def.footprint.h;
      footprintKey = (Math.imul(footprintKey, 31) + structure.id) | 0;
      footprintKey = (Math.imul(footprintKey, 31) + structure.tile.tx) | 0;
      footprintKey = (Math.imul(footprintKey, 31) + structure.tile.ty) | 0;
      footprintKey = (Math.imul(footprintKey, 31) + structure.facing) | 0;
      if (structure.state !== 'destroyed' && def.category !== 'trap') {
        // Where it stands counts too: a building moved stands somewhere else.
        standingKey = (Math.imul(standingKey, 31) + structure.id) | 0;
        standingKey = (Math.imul(standingKey, 31) + structure.tile.tx) | 0;
        standingKey = (Math.imul(standingKey, 31) + structure.tile.ty) | 0;
        standingKey = (Math.imul(standingKey, 31) + structure.facing) | 0;
      }

      if (def.category === 'wall') {
        const fallen = structure.state === 'destroyed';
        const { tx, ty } = structure.tile;
        const level = Math.max(1, structure.level);
        wallKey = (Math.imul(wallKey, 31) + structure.id) | 0;
        wallKey = (Math.imul(wallKey, 31) + tx) | 0;
        wallKey = (Math.imul(wallKey, 31) + ty) | 0;
        wallKey = (Math.imul(wallKey, 31) + level) | 0;
        wallKey = (Math.imul(wallKey, 31) + (fallen ? 1 : 2)) | 0;
        let wall = this.#walls.get(structure.id);
        if (wall === undefined) {
          wall = {
            id: structure.id,
            x: structure.tile.tx,
            z: structure.tile.ty,
            level,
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
        wall.x = tx;
        wall.z = ty;
        wall.level = level;
        wall.fallen = fallen;
        continue;
      }

      // A trap that has gone off is `destroyed` as well, but nothing knocked it
      // down: it lies there spent until its Warden re-arms it.
      const ruined = structure.state === 'destroyed' && def.category !== 'trap';
      let building = this.#buildings.get(structure.id);
      if (building === undefined) {
        building = this.#createBuilding(structure, def, width, depth);
        this.#buildings.set(structure.id, building);
        // Something already in ruins when first seen is simply shown as rubble.
        if (ruined) {
          building.fallen = true;
          building.collapse = 1;
        }
      }
      if (ruined) building.fallen = true;
      else if (building.fallen) {
        // Rebuilt: it rises again from its rubble.
        building.fallen = false;
        building.collapse = 0;
        building.topple = null;
        building.rise = 0;
      }
      if (
        building.tx !== structure.tile.tx ||
        building.ty !== structure.tile.ty ||
        building.facing !== structure.facing
      ) {
        // Its Warden moved it or turned it: it is drawn on its new ground.
        place(building, structure, width, depth);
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
        wallKey = (Math.imul(wallKey, 31) - id) | 0;
      }
    }

    if (wallKey !== this.#wallKey) {
      this.#wallKey = wallKey;
      this.#rebuildWalls();
    }
    this.#flashWalls(seconds);
    if (standingKey !== this.#standingKey) {
      this.#standingKey = standingKey;
      this.#listStanding(world);
    }
    if (footprintKey !== this.#footprintKey) {
      this.#footprintKey = footprintKey;
      this.#listFootprints(world);
    }
  }

  /** Whether a structure is currently drawn and standing (not fallen/ruined). */
  isStanding(id: number): boolean {
    const building = this.#buildings.get(id);
    if (building !== undefined) return !building.fallen;
    const wall = this.#walls.get(id);
    return wall !== undefined && !wall.fallen;
  }

  /** Lists afresh what stands on the island. Called only when something rose or fell. */
  #listStanding(world: WorldView): void {
    this.standing.length = 0;
    this.standingRevision += 1;
    for (const structure of world.structures) {
      if (structure.island !== this.#island || structure.state === 'destroyed') continue;
      const def = this.#data.structure(structure.type);
      if (def === undefined || def.category === 'trap') continue;
      const turned = structure.facing === 1 || structure.facing === 3;
      const width = turned ? def.footprint.h : def.footprint.w;
      const depth = turned ? def.footprint.w : def.footprint.h;
      this.standing.push({
        x: structure.tile.tx + width / 2,
        z: structure.tile.ty + depth / 2,
        width,
        depth,
        height: def.heightMilli / 1000,
      });
    }
  }

  /** Lists afresh the occupied grass tiles, including visible traps. */
  #listFootprints(world: WorldView): void {
    this.footprints.length = 0;
    this.footprintRevision += 1;
    for (const structure of world.structures) {
      if (structure.island !== this.#island) continue;
      const def = this.#data.structure(structure.type);
      if (def === undefined) continue;
      if (structure.hidden && structure.owner !== this.viewer) continue;
      const turned = structure.facing === 1 || structure.facing === 3;
      const width = turned ? def.footprint.h : def.footprint.w;
      const depth = turned ? def.footprint.w : def.footprint.h;
      this.footprints.push({ x: structure.tile.tx, z: structure.tile.ty, width, depth });
    }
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
    const box = _wallBox;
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
  sizeOf(
    id: number,
    out: Vector3,
  ): { width: number; depth: number; height: number; wall: boolean } | null {
    const building = this.#buildings.get(id);
    if (building !== undefined) {
      out.copy(building.root.position).setY(0);
      return {
        width: building.box.max.x - building.box.min.x,
        depth: building.box.max.z - building.box.min.z,
        height: building.def.heightMilli / 1000,
        wall: false,
      };
    }
    const wall = this.#walls.get(id);
    if (wall === undefined) return null;
    out.set(wall.x + 0.5, 0, wall.z + 0.5);
    return { width: 1, depth: 1, height: wall.height, wall: true };
  }

  /**
   * The shape of a kind of building as it first stands, for the likeness of
   * one in the player's hand (marks/marks.ts): its body, and the parts it has
   * at its first level. A piece of wall is one post, a gate its gate. Null for
   * a kind the game data does not know.
   */
  ghostShape(type: string): GhostShape | null {
    const def = this.#data.structure(type);
    if (def === undefined) return null;
    if (def.category === 'wall') {
      const pieces = this.#wallPieces;
      return {
        body: def.passableByOwner === true ? pieces.gate : pieces.post,
        parts: [],
        wall: true,
      };
    }
    const model = this.#model(def, def.footprint.h, def.footprint.w);
    // A heap that shows how full a store is starts empty. A part that comes
    // with a later level is not there yet.
    const parts = model.parts.filter(
      (part) => part.motion !== 'show' || (part.fromLevel ?? 0) === 1,
    );
    return { body: model.body, parts, wall: false };
  }

  dispose(): void {
    for (const building of this.#buildings.values()) building.root.removeFromParent();
    this.#buildings.clear();
    this.#walls.clear();
    this.#models.clear();
    for (const batch of [this.#posts, this.#arms, this.#gates, this.#wallRubble]) batch.dispose();
    for (const shape of this.#own) shape.dispose();
    this.#own.length = 0;
    this.group.removeFromParent();
  }

  #model(def: StructureDef, width: number, depth: number): StructureModel {
    const key = `${def.id}:${width}x${depth}`;
    let model = this.#models.get(key);
    if (model === undefined) {
      const loaded = this.#loaded.structure(def.id);
      if (loaded === null) {
        model = buildStandIn({
          type: def.id,
          category: def.category,
          width,
          depth,
          height: def.heightMilli / 1000,
        });
        this.#own.push(model.body, model.rubble, ...model.parts.map((part) => part.geometry));
      } else {
        // A loaded model has no ruin of its own: a heap of stones the size of its plot serves.
        const rubble = rubbleHeap(width, depth, 11 + def.id.length * 7);
        this.#own.push(rubble);
        model = { body: loaded.body, parts: loaded.parts, rubble };
      }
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

    const mesh = (geometry: BufferGeometry): Mesh => {
      const made = new Mesh(geometry, material);
      made.castShadow = true;
      made.receiveShadow = true;
      made.userData.flash = 0;
      made.userData.built = WHOLE;
      made.userData.weave = -1;
      made.userData.tier = 0;
      made.userData.damage = 0;
      return made;
    };
    const body = mesh(model.body);
    let shown = 0;
    let barrel: Mesh | null = null;
    const parts = model.parts.map((part) => {
      const made = mesh(part.geometry);
      made.position.set(part.pivot[0], part.pivot[1], part.pivot[2]);
      body.add(made);
      if (def.id === 'aetherRepeater' && part.motion === 'yaw' && barrel === null) {
        if (this.#repeaterBarrelGeo === null) {
          this.#repeaterBarrelGeo = buildRepeaterBarrel();
          this.#own.push(this.#repeaterBarrelGeo);
        }
        barrel = mesh(this.#repeaterBarrelGeo);
        barrel.name = 'aetherRepeater:barrel';
        barrel.position.set(0, 0.72, 0.72);
        made.add(barrel);
      }
      // Parts that show a store filling are numbered in the order the model lists them.
      // A part that comes with a level is not one of them.
      const heap = part.motion === 'show' && (part.fromLevel ?? 0) === 0;
      return { mesh: made, part, step: heap ? ++shown : 0 };
    });
    const rubble = mesh(model.rubble);
    rubble.visible = false;
    root.add(body, rubble);
    this.group.add(root);
    let top = model.body.boundingBox?.max.y ?? def.heightMilli / 1000;
    for (const part of model.parts) {
      top = Math.max(top, part.pivot[1] + (part.geometry.boundingBox?.max.y ?? 0));
    }

    const building: Building = {
      id: structure.id,
      def,
      root,
      body,
      parts,
      barrel,
      rubble,
      box: new Box3(),
      tx: 0,
      ty: 0,
      facing: 0,
      flash: 0,
      collapse: 0,
      fallen: false,
      topple: null,
      aim: 0,
      pitch: 0,
      recoil: 0,
      spinRate: 0,
      barrelRoll: 0,
      moving: restingParts(),
      steps: shown,
      top,
      rise: 1,
      spark: 0,
      ambient: (structure.id * 0.17) % 0.45,
    };
    place(building, structure, width, depth);
    return building;
  }

  #updateBuilding(
    building: Building,
    structure: StructureView,
    world: WorldView,
    seconds: number,
    time: number,
  ): void {
    const level = Math.min(5, Math.max(1, structure.level));
    const tier = (level - 1) / 4;
    const hpRatio =
      structure.maxHp > 0 ? Math.min(1, Math.max(0, structure.hp / structure.maxHp)) : 1;
    const damage =
      structure.state === 'building'
        ? 0
        : building.fallen
          ? 1
          : Math.min(1, Math.max(0, 1 - hpRatio));
    building.flash = Math.max(0, building.flash - seconds / FLASH_SECONDS);
    building.recoil = Math.max(0, building.recoil - seconds * 5.8);
    building.body.userData.flash = building.flash;
    building.body.userData.tier = tier;
    building.body.userData.damage = damage;
    building.rubble.userData.tier = tier;
    building.rubble.userData.damage = building.fallen ? 0.9 : damage;
    for (const { mesh } of building.parts) {
      mesh.userData.flash = building.flash;
      mesh.userData.tier = tier;
      mesh.userData.damage = damage;
    }
    if (building.barrel !== null) {
      building.barrel.userData.flash = building.flash;
      building.barrel.userData.tier = tier;
      building.barrel.userData.damage = damage;
    }

    const body = building.body;
    if (building.fallen) {
      body.scale.set(1, 1, 1);
      body.userData.built = WHOLE;
      body.userData.weave = -1;
      for (const { mesh } of building.parts) {
        mesh.userData.built = WHOLE;
        mesh.userData.weave = -1;
      }
      if (building.barrel !== null) {
        building.barrel.userData.built = WHOLE;
        building.barrel.userData.weave = -1;
      }
      building.collapse = Math.min(1, building.collapse + seconds / COLLAPSE_SECONDS);
      const t = building.collapse;
      if (building.topple !== null) {
        // A tall building falls over like a felled tree, slowly at first.
        const lean = t * t * (Math.PI / 2) * 0.96;
        body.rotation.set(0, 0, 0);
        body.rotateOnAxis(toppleAxis(building.topple, building.root.rotation.y, _position), lean);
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
      // Destroyed ruins smolder with rising ash and fading cinders.
      if (
        t >= 0.85 &&
        seconds > 0 &&
        this.#ambientScale > 0 &&
        this.#particles !== null &&
        this.#particles.count < this.#ambientBudget(this.#particles)
      ) {
        building.ambient += seconds * this.#ambientScale;
        if (building.ambient >= 0.85) {
          building.ambient = 0;
          const random = this.#particles.random;
          const x = building.root.position.x + (random() - 0.5) * 0.9;
          const z = building.root.position.z + (random() - 0.5) * 0.9;
          this.#particles.dust({
            x,
            y: 0.32,
            z,
            vx: (random() - 0.5) * 0.25 + 0.14,
            vy: 0.55 + random() * 0.4,
            vz: (random() - 0.5) * 0.25,
            size: 0.42 + random() * 0.22,
            grow: 1.05,
            life: 1.5 + random() * 0.5,
            colour: 0x262424,
            alpha: 0.34,
            drag: 0.4,
          });
          if (random() < 0.4) {
            this.#particles.light({
              x,
              y: 0.28,
              z,
              vx: (random() - 0.5) * 0.4,
              vy: 0.8 + random() * 0.6,
              vz: (random() - 0.5) * 0.4,
              size: 0.06 + random() * 0.04,
              grow: 0.02,
              life: 0.7 + random() * 0.35,
              colour: 0xff7b2e,
              bright: 1.85,
              drag: 0.65,
            });
          }
        }
      }
      return;
    }

    body.visible = true;
    building.rubble.visible = false;
    body.position.y = 0;
    // Standing non-trap buildings grow subtly grander in stature from Level 1 to Level 5.
    if (building.def.category === 'trap') {
      body.scale.set(1, 1, 1);
    } else {
      const xz = 1 + (level - 1) * 0.01;
      const yScale = 1 + (level - 1) * 0.026;
      body.scale.set(xz, yScale, xz);
    }
    if (structure.state === 'destroyed') {
      // A trap that has gone off: knocked askew by its own going off.
      body.rotation.set(
        SPENT_TILT * (0.7 + 0.3 * Math.sin(building.id * 2.3)),
        0,
        SPENT_TILT * 0.6 * Math.cos(building.id * 1.9),
      );
    } else if (hpRatio < 0.42) {
      // Heavily damaged structures list subtly under fire so battle wear reads at a glance.
      const wear = (0.42 - hpRatio) / 0.42;
      const tilt = wear * 0.065;
      body.rotation.set(Math.sin(building.id * 2.1) * tilt, 0, Math.cos(building.id * 1.7) * tilt);
    } else {
      body.rotation.set(0, 0, 0);
    }
    building.box.max.y = building.def.heightMilli / 1000;

    // A building going up is drawn only as high as it has been built, with a
    // line of light where the Wisp is weaving it. One being upgraded stands
    // whole, and the line sweeps up it again and again.
    const reach = building.top + 0.3;
    let built = WHOLE;
    let weave = -1;
    if (building.rise < 1) {
      building.rise = Math.min(1, building.rise + seconds / RISE_SECONDS);
      const t = building.rise;
      built = 0.1 + t * t * (3 - 2 * t) * reach;
      weave = built;
    }
    const work = workShown(structure, building.def, world.tick, reach, time);
    if (work !== null) {
      built = Math.min(built, work.built);
      weave = work.weave;
      this.#wisp(building, weave, seconds, time);
    }
    body.userData.built = built;
    body.userData.weave = weave;
    for (const { mesh } of building.parts) {
      mesh.userData.built = built;
      mesh.userData.weave = weave;
    }
    if (building.barrel !== null) {
      building.barrel.userData.built = built;
      building.barrel.userData.weave = weave;
    }

    if (structure.state === 'active' && seconds > 0) {
      this.#ambientFx(building, structure, seconds, time);
    }

    // Spin the Aether Repeater's rotary barrels rapidly during sustained fire and wind down when idle.
    if (building.barrel !== null) {
      const floorRate = structure.target !== null && structure.state === 'active' ? 6.5 : 0;
      building.spinRate = Math.max(floorRate, building.spinRate - seconds * 7.5);
      building.barrelRoll += building.spinRate * seconds;
      building.barrel.rotation.z = building.barrelRoll;
    }

    const full = building.steps > 0 ? storeFill(building.def, structure, world) : 0;
    stepParts(building.moving, structure.hidden, seconds);
    for (const { mesh, part, step } of building.parts) {
      if (part.motion === 'bob') {
        mesh.position.y = part.pivot[1] + Math.sin(time * 1.3 + building.id) * 0.09;
        mesh.rotation.y = time * 0.45 + building.id;
      } else if (part.motion === 'spin') {
        const angle = spinAngle(time, part.speed);
        if (part.axis === undefined) mesh.rotation.y = angle;
        else mesh.quaternion.setFromAxisAngle(_position.fromArray(part.axis), angle);
      } else if (part.motion === 'rise') {
        mesh.position.y = part.pivot[1] - riseDepth(part.travel ?? 0, building.moving.woken);
      } else if (part.motion === 'drop') {
        mesh.position.y = part.pivot[1] - dropDepth(part.travel ?? 0, building.moving.dropped);
      } else if (part.motion === 'show' && step === 0) {
        // Dressing a building earns with its level, such as bronze trim from level 3.
        mesh.visible = structure.level >= (part.fromLevel ?? 0);
      } else if (part.motion === 'show') {
        // The first heap shows as soon as anything is stored, the last when nearly full.
        mesh.visible = full > (step - 1) / building.steps + 0.02;
      } else {
        // Turn to face the target, elevate pitch toward aerial/arc targets, and kick back on fire.
        const target = structure.target === null ? null : findUnit(world, structure.target);
        let wantPitch = 0;
        if (target !== null) {
          const dx = toFloat(target.pos.x) - building.root.position.x;
          const dz = toFloat(target.pos.y) - building.root.position.z;
          const want = Math.atan2(dx, dz) - building.root.rotation.y;
          let turn = want - building.aim;
          turn = ((((turn + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
          building.aim += turn * Math.min(1, seconds * 9);

          if (ELEVATING_TURRETS.has(building.def.id)) {
            const dist = Math.max(0.5, Math.hypot(dx, dz));
            const targetY = toFloat(target.height) + 0.55;
            let elev = Math.atan2(targetY - part.pivot[1], dist);
            if (building.def.id === 'cometcaster') elev += 0.34;
            const maxUp = building.def.id === 'stormpiercer' ? 0.78 : 0.56;
            wantPitch = -Math.max(-0.32, Math.min(maxUp, elev));
          }
        }
        building.pitch += (wantPitch - building.pitch) * Math.min(1, seconds * 8);
        const kick = building.recoil * building.recoil * 0.22;
        mesh.position.set(
          part.pivot[0] - Math.sin(building.aim) * kick,
          part.pivot[1],
          part.pivot[2] - Math.cos(building.aim) * kick,
        );
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = building.aim;
        mesh.rotation.x = building.pitch - building.recoil * 0.14;
      }
    }
  }

  /** The Builder Wisp at work on a building: a light circling it at the height it has reached. */
  #wisp(building: Building, height: number, seconds: number, time: number): void {
    const particles = this.#particles;
    if (particles === null || seconds <= 0) return;
    const out =
      Math.max(building.box.max.x - building.box.min.x, building.box.max.z - building.box.min.z) *
      0.62;
    const turn = time * 2.6 + building.id * 1.9;
    const x = building.root.position.x + Math.cos(turn) * out;
    const z = building.root.position.z + Math.sin(turn) * out;
    const y = Math.max(0.35, height + 0.12 + Math.sin(time * 5.1 + building.id) * 0.08);
    building.spark += seconds;
    // The Wisp itself: a new dot of light each moment, so it leaves a short tail.
    particles.light({
      x,
      y,
      z,
      size: 0.2,
      grow: 0.04,
      life: 0.32,
      colour: WISP_LIGHT,
      bright: 2.6,
    });
    if (building.spark < 0.09) return;
    building.spark = 0;
    // And the sparks it sheds onto the work.
    const random = particles.random;
    particles.light({
      x: x + (random() - 0.5) * 0.2,
      y,
      z: z + (random() - 0.5) * 0.2,
      vx: (building.root.position.x - x) * (0.5 + random() * 0.5),
      vy: 0.3 + random() * 0.6,
      vz: (building.root.position.z - z) * (0.5 + random() * 0.5),
      size: 0.07 + random() * 0.05,
      grow: 0.02,
      life: 0.5 + random() * 0.4,
      colour: WISP_LIGHT,
      bright: 1.8,
      drag: 1.5,
    });
  }

  /**
   * Living ambient feedback on standing structures: damaged buildings shed
   * rising smoke and hot embers when critical, an intact Starheart breathes
   * golden-azure crystal motes, and L4-L5 upgraded buildings radiate faint
   * arcane shard sparks.
   */
  #ambientBudget(particles: Particles): number {
    const cap = typeof particles.capacity === 'number' ? particles.capacity : 1408;
    return Math.min(420, Math.floor(cap * 0.45));
  }

  #ambientFx(building: Building, structure: StructureView, seconds: number, time: number): void {
    const particles = this.#particles;
    if (this.#ambientScale <= 0 || particles === null) return;
    if (particles.count >= this.#ambientBudget(particles)) return;

    const hpRatio = structure.maxHp > 0 ? structure.hp / structure.maxHp : 1;
    const isCore = building.def.category === 'core';
    const highTier = structure.level >= 4 && building.def.category !== 'trap';
    const type = building.def.id;
    const isHearth =
      type === 'invocationForge' ||
      type === 'warHall' ||
      type === 'quarry' ||
      type === 'musterField' ||
      type === 'wispLodge' ||
      type === 'garrisonHall';
    const isArcane =
      type === 'aetherWell' ||
      type === 'aetherCistern' ||
      type === 'starOrrery' ||
      type === 'researchSpire' ||
      type === 'paragonSanctum' ||
      type === 'shardReliquary';
    const isBeacon =
      type === 'sunlance' ||
      type === 'prismTower' ||
      type === 'watchspire' ||
      type === 'stormpiercer' ||
      type === 'cometcaster';
    if (hpRatio >= 0.5 && !isCore && !highTier && !isHearth && !isArcane && !isBeacon) return;

    building.ambient += seconds * this.#ambientScale;
    const random = particles.random;

    // Progressive battle-damage FX: dark rising smoke below 50% HP, dense smoke + crackling amber/gold embers below 25%.
    if (hpRatio < 0.5) {
      const critical = hpRatio < 0.25;
      const interval = critical ? 0.22 : 0.4;
      if (building.ambient < interval) return;
      building.ambient = 0;

      const spanX = (building.box.max.x - building.box.min.x) * 0.34;
      const spanZ = (building.box.max.z - building.box.min.z) * 0.34;
      const x = building.root.position.x + (random() - 0.5) * spanX * 2;
      const z = building.root.position.z + (random() - 0.5) * spanZ * 2;
      const y = Math.max(0.5, building.top * (0.55 + random() * 0.3));
      particles.dust({
        x,
        y,
        z,
        vx: (random() - 0.5) * 0.35 + 0.18,
        vy: critical ? 0.85 + random() * 0.6 : 0.72 + random() * 0.5,
        vz: (random() - 0.5) * 0.35,
        size: critical ? 0.48 + random() * 0.24 : 0.34 + random() * 0.18,
        grow: critical ? 1.2 : 0.85,
        life: critical ? 1.4 + random() * 0.45 : 1.05 + random() * 0.35,
        colour: critical ? 0x262423 : 0x45413d,
        alpha: critical ? 0.56 : 0.38,
        drag: 0.45,
      });
      if (critical && random() < 0.72) {
        particles.light({
          x,
          y: y + 0.1,
          z,
          vx: (random() - 0.5) * 0.75,
          vy: 1.25 + random() * 0.95,
          vz: (random() - 0.5) * 0.75,
          size: 0.085 + random() * 0.045,
          grow: 0.02,
          life: 0.68 + random() * 0.45,
          colour: random() < 0.5 ? 0xff9a44 : 0xffd166,
          bright: 2.4,
          drag: 0.78,
        });
      }
      return;
    }

    if (isCore) {
      // Healthy Starheart: serene rising starlight motes around the central spire.
      if (building.ambient < 0.46) return;
      building.ambient = 0;
      const angle = time * 0.85 + random() * Math.PI * 2;
      const radius = 0.85 + random() * 1.15;
      particles.light({
        x: building.root.position.x + Math.cos(angle) * radius,
        y: 0.7 + random() * Math.max(1.2, building.top * 0.65),
        z: building.root.position.z + Math.sin(angle) * radius,
        vx: -Math.sin(angle) * 0.22,
        vy: 0.45 + random() * 0.45,
        vz: Math.cos(angle) * 0.22,
        size: 0.08 + random() * 0.05,
        grow: 0.02,
        life: 1.35 + random() * 0.65,
        colour: random() < 0.62 ? 0x9ceeff : 0xffe494,
        bright: 1.9,
        alpha: 0.82,
        drag: 0.35,
      });
      return;
    }

    // L4-L5 upgraded buildings: subtle rising golden-cyan rune aura motes.
    if (highTier) {
      const auraInterval = structure.level >= 5 ? 0.9 : 1.55;
      if (building.ambient < auraInterval) return;
      building.ambient = 0;
      const angle = time * 0.65 + random() * Math.PI * 2;
      const radius =
        Math.max(building.box.max.x - building.box.min.x, building.box.max.z - building.box.min.z) *
        (0.32 + random() * 0.18);
      particles.light({
        x: building.root.position.x + Math.cos(angle) * radius,
        y: Math.max(0.7, building.top * (0.45 + random() * 0.35)),
        z: building.root.position.z + Math.sin(angle) * radius,
        vx: -Math.sin(angle) * 0.12,
        vy: 0.35 + random() * 0.35,
        vz: Math.cos(angle) * 0.12,
        size: 0.06 + random() * 0.04,
        grow: 0.015,
        life: 1.1 + random() * 0.5,
        colour: structure.level >= 5 ? (random() < 0.5 ? 0xffe494 : 0x8be4ff) : 0xffe08a,
        bright: 1.75,
        alpha: 0.72,
        drag: 0.3,
      });
      return;
    }

    // Living Stronghold micro-life for healthy Tier 1–3 buildings (zero extra draw calls):
    if (isHearth) {
      // Gentle chimney hearth wisps & occasional forge spark on workshops and halls.
      if (building.ambient < 2.15) return;
      building.ambient = 0;
      const x = building.root.position.x + (random() - 0.5) * 0.45;
      const z = building.root.position.z + (random() - 0.5) * 0.45;
      const y = Math.max(0.9, building.top * 0.88);
      particles.dust({
        x,
        y,
        z,
        vx: 0.14 + (random() - 0.5) * 0.12,
        vy: 0.42 + random() * 0.24,
        vz: (random() - 0.5) * 0.12,
        size: 0.22 + random() * 0.14,
        grow: 0.65,
        life: 1.85 + random() * 0.65,
        colour: 0xeae5db,
        alpha: 0.17,
        drag: 0.38,
      });
      if ((type === 'invocationForge' || type === 'warHall') && random() < 0.45) {
        particles.light({
          x,
          y: y + 0.05,
          z,
          vx: (random() - 0.5) * 0.28,
          vy: 0.68 + random() * 0.45,
          vz: (random() - 0.5) * 0.28,
          size: 0.055 + random() * 0.03,
          grow: 0.01,
          life: 0.85 + random() * 0.4,
          colour: 0xffc663,
          bright: 1.8,
          alpha: 0.76,
          drag: 0.5,
        });
      }
      return;
    }

    if (isArcane) {
      // Serene rising cerulean-gold aether droplets around wells, spires, and sanctums.
      if (building.ambient < 1.95) return;
      building.ambient = 0;
      const angle = time * 0.7 + random() * Math.PI * 2;
      const radius = 0.35 + random() * 0.45;
      particles.light({
        x: building.root.position.x + Math.cos(angle) * radius,
        y: Math.max(0.7, building.top * (0.55 + random() * 0.35)),
        z: building.root.position.z + Math.sin(angle) * radius,
        vx: -Math.sin(angle) * 0.12,
        vy: 0.36 + random() * 0.28,
        vz: Math.cos(angle) * 0.12,
        size: 0.065 + random() * 0.035,
        grow: 0.015,
        life: 1.3 + random() * 0.55,
        colour: random() < 0.72 ? 0x8be9ff : 0xffe494,
        bright: 1.65,
        alpha: 0.74,
        drag: 0.3,
      });
      return;
    }

    if (isBeacon) {
      // Subtle lantern / prism spark glint near defensive tower crowns.
      if (building.ambient < 2.65) return;
      building.ambient = 0;
      particles.light({
        x: building.root.position.x + (random() - 0.5) * 0.35,
        y: Math.max(1.1, building.top * 0.92),
        z: building.root.position.z + (random() - 0.5) * 0.35,
        vx: (random() - 0.5) * 0.18,
        vy: 0.28 + random() * 0.22,
        vz: (random() - 0.5) * 0.18,
        size: 0.06 + random() * 0.03,
        grow: 0.01,
        life: 0.95 + random() * 0.4,
        colour: type === 'sunlance' || type === 'watchspire' ? 0xffe08a : 0x9cecff,
        bright: 1.75,
        alpha: 0.72,
        drag: 0.35,
      });
    }
  }

  /** Lays out every wall piece again. Only runs when a wall is added, removed, upgraded or knocked down. */
  #rebuildWalls(): void {
    const standing = this.#standingWalls;
    standing.clear();
    for (const wall of this.#walls.values()) {
      if (!wall.fallen) standing.set(((wall.x + 128) << 10) | (wall.z + 128), wall);
    }
    for (const batch of [this.#posts, this.#arms, this.#gates, this.#wallRubble]) batch.begin();

    const place = (x: number, z: number, yaw: number, sxz = 1, sy = 1): Matrix4 =>
      _matrix.compose(
        _position.set(x, 0, z),
        _turn.setFromAxisAngle(_up, yaw),
        _scale.set(sxz, sy, sxz),
      );

    for (const wall of this.#walls.values()) {
      const x = wall.x + 0.5;
      const z = wall.z + 0.5;
      const level = Math.min(5, Math.max(1, wall.level));
      const tier = (level - 1) / 4;
      const wallXZ = 1 + (level - 1) * 0.015;
      const wallY = 1 + (level - 1) * 0.045;
      wall.postAt = -1;
      wall.gateAt = -1;
      wall.rubbleAt = -1;
      wall.armsAt = [];
      if (wall.fallen) {
        wall.rubbleAt = this.#wallRubble.add(place(x, z, wall.id * 1.3), tier);
        continue;
      }
      const east = standing.has(((wall.x + 129) << 10) | (wall.z + 128));
      const west = standing.has(((wall.x + 127) << 10) | (wall.z + 128));
      const north = standing.has(((wall.x + 128) << 10) | (wall.z + 129));
      const south = standing.has(((wall.x + 128) << 10) | (wall.z + 127));
      if (wall.gate) {
        // A gate opens across the line of the wall it sits in.
        const alongZ = (north || south) && !(east || west);
        wall.gateAt = this.#gates.add(place(x, z, alongZ ? Math.PI / 2 : 0, wallXZ, wallY), tier);
        continue;
      }
      wall.postAt = this.#posts.add(place(x, z, 0, wallXZ, wallY), tier);
      // The span piece reaches toward +X. A turn of -90 degrees points it north.
      if (east) wall.armsAt.push(this.#arms.add(place(x, z, 0, 1, wallY), tier));
      if (north) wall.armsAt.push(this.#arms.add(place(x, z, -Math.PI / 2, 1, wallY), tier));
      if (west) wall.armsAt.push(this.#arms.add(place(x, z, Math.PI, 1, wallY), tier));
      if (south) wall.armsAt.push(this.#arms.add(place(x, z, Math.PI / 2, 1, wallY), tier));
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

/**
 * Puts a building where the world says it stands: its model, and the box that
 * clicks and effects find it by. `width` and `depth` are its footprint as it
 * is turned. Called when it is first drawn, and again whenever it is moved.
 */
function place(building: Building, structure: StructureView, width: number, depth: number): void {
  const { tx, ty } = structure.tile;
  building.tx = tx;
  building.ty = ty;
  building.facing = structure.facing;
  building.root.position.set(tx + width / 2, 0, ty + depth / 2);
  // Models face +Z. Facing 0 is east, and each step is a quarter turn toward north.
  building.root.rotation.y = Math.PI / 2 - (structure.facing * Math.PI) / 2;
  // The height is set again every frame, lower once it has fallen.
  building.box.min.set(tx, 0, ty);
  building.box.max.set(tx + width, building.def.heightMilli / 1000, ty + depth);
}

const RESOURCES = ['skystone', 'aether', 'starshards'] as const;

/** How full the owner's stores of whatever this building holds are, from 0 to 1. */
function storeFill(def: StructureDef, structure: StructureView, world: WorldView): number {
  const level = def.levels[Math.min(def.levels.length, Math.max(1, structure.level)) - 1];
  const owner = world.players.find((player) => player.id === structure.owner);
  if (level?.storage === undefined || owner === undefined) return 0;
  let held = 0;
  let room = 0;
  for (const resource of RESOURCES) {
    if ((level.storage[resource] ?? 0) <= 0) continue;
    held += owner.resources[resource];
    room += owner.storage[resource];
  }
  return room > 0 ? Math.min(1, held / room) : 0;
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
