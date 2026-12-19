/**
 * Turns a model as the art pipeline exports it into the shapes the renderer
 * draws: a building with its moving parts, a wall piece, or a troop with its
 * skeleton and every pose of every movement.
 *
 * A model file says how something is shaped and coloured. Its material names
 * say what each surface is (stone, timber, the owner's cloth and so on), and
 * the renderer supplies the look. Nothing here touches the network or the
 * graphics card, so all of it can be tested.
 */
import {
  AnimationMixer,
  Box3,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Matrix3,
  Matrix4,
  NearestFilter,
  Quaternion,
  RGBAFormat,
  Vector3,
  type AnimationClip,
  type Bone,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type SkinnedMesh,
  type Texture,
} from 'three/webgpu';
import { POSE_RATE, type Clip, type Rig } from '../entities/rig.ts';
import type { ModelPart, PartMotion } from '../entities/stand-ins.ts';
import { SURFACE_NAMES, type SurfaceName } from '../materials/surface.ts';

interface Role {
  readonly surface: SurfaceName;
  /** How much it takes the owning player's colour, glows, and is metal. */
  readonly team: number;
  readonly glow: number;
  readonly metal: number;
}

/** What each material name in a model file means to the renderer. */
const ROLES: Readonly<Record<string, Role>> = {
  sky_base: { surface: 'masonry', team: 0, glow: 0, metal: 0 },
  sky_stone: { surface: 'stone', team: 0, glow: 0, metal: 0 },
  sky_timber: { surface: 'timber', team: 0, glow: 0, metal: 0 },
  sky_roof: { surface: 'roof', team: 0, glow: 0, metal: 0 },
  sky_foliage: { surface: 'plaster', team: 0, glow: 0, metal: 0 },
  sky_team: { surface: 'plaster', team: 1, glow: 0, metal: 0 },
  sky_metal: { surface: 'metal', team: 0, glow: 0, metal: 0.85 },
  sky_glow: { surface: 'plaster', team: 0, glow: 0.8, metal: 0 },
  sky_crystal: { surface: 'plaster', team: 0, glow: 0.65, metal: 0.38 },
  sky_water: { surface: 'plaster', team: 0, glow: 0.15, metal: 0 },
  sky_cloud: { surface: 'plaster', team: 0, glow: 0, metal: 0 },
  sky_unit: { surface: 'plaster', team: 0, glow: 0, metal: 0 },
  sky_unit_team: { surface: 'plaster', team: 1, glow: 0, metal: 0 },
};
const PLAIN: Role = { surface: 'masonry', team: 0, glow: 0, metal: 0 };

/**
 * The pipeline paints every model the colour it should have on screen in
 * sunlight. The renderer then lights it, and its sun and sky together make a
 * sunlit surface about two thirds brighter than its paint. So the paint is
 * toned down by that much on the way in, and the two meet at the colour the
 * artist chose. Glowing surfaces and cloth in the owner's colour are not lit
 * colours, and are left alone.
 */
export const MODEL_TONE = 0.6;

/** The role a material name stands for. Blender may add `.001` to a name: that is ignored. */
export function roleOf(materialName: string): Role {
  return ROLES[materialName.replace(/\.\d+$/, '')] ?? PLAIN;
}

/** The name a node had in the model file. The loader strips dots from `name`, and keeps the original here. */
function nameOf(node: Object3D): string {
  const original: unknown = node.userData.name;
  return typeof original === 'string' ? original : node.name;
}

function sameName(node: Object3D, wanted: string): boolean {
  const plain = (text: string): string => text.replace(/[^A-Za-z0-9_]/g, '');
  return nameOf(node) === wanted || plain(node.name) === plain(wanted);
}

function isMesh(node: Object3D): node is Mesh {
  return (node as Mesh).isMesh;
}

function isSkinned(node: Object3D): node is SkinnedMesh {
  return (node as SkinnedMesh).isSkinnedMesh;
}

function isBone(node: Object3D): node is Bone {
  return (node as Bone).isBone;
}

function materialName(mesh: Mesh): string {
  const material: Material | Material[] = mesh.material;
  return (Array.isArray(material) ? material[0]?.name : material.name) ?? '';
}

function meshBaseMap(mesh: Mesh): Texture | undefined {
  const material: Material | Material[] = mesh.material;
  const first = Array.isArray(material) ? material[0] : material;
  const map = (first as MeshStandardMaterial | undefined)?.map;
  return map ?? undefined;
}

/** Extracts the first embedded PBR baseColor texture found inside a loaded glTF scene. */
export function extractBaseColorMap(scene: Object3D): Texture | undefined {
  let found: Texture | undefined;
  scene.traverse((node) => {
    if (found !== undefined || !isMesh(node)) return;
    found = meshBaseMap(node);
  });
  return found;
}

/**
 * Drops tiny detached floating triangle islands (such as stray MIA fingertip
 * crumbs left beside the hips after removing stretched spike triangles).
 */
function pruneFloatingComponents(
  positions: ArrayLike<number>,
  triIndices: number[],
  minFraction = 0.02,
): number[] {
  const triCount = Math.floor(triIndices.length / 3);
  if (triCount < 100) return triIndices;
  const posKeyToId = new Map<string, number>();
  const vertToCanon = new Map<number, number>();
  let nextId = 0;
  const canonOf = (v: number): number => {
    const existing = vertToCanon.get(v);
    if (existing !== undefined) return existing;
    const x = Math.round((positions[v * 3] ?? 0) * 1000);
    const y = Math.round((positions[v * 3 + 1] ?? 0) * 1000);
    const z = Math.round((positions[v * 3 + 2] ?? 0) * 1000);
    const key = `${x},${y},${z}`;
    let id = posKeyToId.get(key);
    if (id === undefined) {
      id = nextId++;
      posKeyToId.set(key, id);
    }
    vertToCanon.set(v, id);
    return id;
  };
  const triCanon = new Int32Array(triCount * 3);
  for (let i = 0; i < triCount * 3; i++) {
    triCanon[i] = canonOf(triIndices[i] ?? 0);
  }
  const parent = new Int32Array(nextId);
  for (let i = 0; i < nextId; i++) parent[i] = i;
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r] ?? r;
    let cur = x;
    while (cur !== r) {
      const next = parent[cur] ?? r;
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < triCount; t++) {
    const a = triCanon[t * 3] ?? 0;
    const b = triCanon[t * 3 + 1] ?? 0;
    const c = triCanon[t * 3 + 2] ?? 0;
    unite(a, b);
    unite(b, c);
  }
  const counts = new Map<number, number>();
  for (let t = 0; t < triCount; t++) {
    const r = find(triCanon[t * 3] ?? 0);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const minTris = Math.max(10, Math.floor(triCount * minFraction));
  const out: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const r = find(triCanon[t * 3] ?? 0);
    if ((counts.get(r) ?? 0) < minTris) continue;
    out.push(triIndices[t * 3] ?? 0, triIndices[t * 3 + 1] ?? 0, triIndices[t * 3 + 2] ?? 0);
  }
  return out.length > 0 ? out : triIndices;
}

/**
 * Removes degenerate stretched artifact triangles (e.g. stray MIA T-pose hand-to-hip
 * vertices) whose longest edge exceeds `maxEdgeRatio` of the mesh's vertical span,
 * plus any tiny detached floating islands left behind.
 */
export function filterSpikeTriangles(geometry: BufferGeometry, maxEdgeRatio = 0.11): number {
  const pos = geometry.getAttribute('position');
  if (pos === undefined || pos.count < 3) return 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const height = Math.max(0.5, maxY - minY);
  const maxEdgeSq = Math.pow(Math.max(0.14, height * maxEdgeRatio), 2);
  const index = geometry.getIndex();
  const triCount = index !== null ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  const kept: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let t = 0; t < triCount; t++) {
    const i0 = index !== null ? index.getX(t * 3) : t * 3;
    const i1 = index !== null ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index !== null ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    if (
      a.distanceToSquared(b) > maxEdgeSq ||
      b.distanceToSquared(c) > maxEdgeSq ||
      c.distanceToSquared(a) > maxEdgeSq
    ) {
      continue;
    }
    kept.push(i0, i1, i2);
  }
  const pruned = pruneFloatingComponents(pos.array, kept);
  const dropped = triCount - Math.floor(pruned.length / 3);
  if (dropped > 0) {
    const Index = pos.count > 65535 ? Uint32Array : Uint16Array;
    geometry.setIndex(new BufferAttribute(new Index(pruned), 1));
  }
  return dropped;
}

/** Gathers points from many meshes into one shape. */
class Merge {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly uvs: number[] = [];
  readonly surfaces: number[] = [];
  readonly paints: number[] = [];
  readonly skins: number[] = [];
  readonly indices: number[] = [];
  hasUv = false;

  get count(): number {
    return this.positions.length / 3;
  }

  /**
   * Adds one mesh. `place` moves its points into the shape's own space, and
   * `skin` gives the two bones and weights of a point, for a troop.
   */
  add(
    mesh: Mesh,
    place: Matrix4,
    skin: ((index: number, out: [number, number, number, number]) => void) | null,
    dropSpikes = false,
  ): void {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal') as BufferAttribute | undefined;
    const colour = geometry.getAttribute('color') as BufferAttribute | undefined;
    const uv = geometry.getAttribute('uv') as BufferAttribute | undefined;
    const hasMap = meshBaseMap(mesh) !== undefined;
    const role = roleOf(materialName(mesh));
    const tone =
      role.team > 0 || role.glow > 0 || (hasMap && colour === undefined) ? 1 : MODEL_TONE;
    const surface = SURFACE_NAMES.indexOf(role.surface);
    const turn = new Matrix3().getNormalMatrix(place);
    const first = this.count;
    if (uv !== undefined && !this.hasUv) {
      this.hasUv = true;
      for (let pad = 0; pad < first; pad++) this.uvs.push(0, 0);
    }
    const point = new Vector3();
    const bones: [number, number, number, number] = [0, 0, 1, 0];
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(place);
      this.positions.push(point.x, point.y, point.z);
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
      if (normal === undefined) point.set(0, 1, 0);
      else point.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      this.normals.push(point.x, point.y, point.z);
      // The pipeline bakes the finished colour into each point. One without it is left white.
      if (colour === undefined) this.colours.push(tone, tone, tone);
      else this.colours.push(colour.getX(i) * tone, colour.getY(i) * tone, colour.getZ(i) * tone);
      if (this.hasUv) {
        if (uv !== undefined) this.uvs.push(uv.getX(i), uv.getY(i));
        else this.uvs.push(0, 0);
      }
      this.surfaces.push(surface);
      this.paints.push(role.team, role.glow, role.metal);
      if (skin !== null) {
        skin(i, bones);
        this.skins.push(bones[0], bones[1], bones[2], bones[3]);
      }
    }
    const index = geometry.getIndex();
    const maxEdgeSq = dropSpikes
      ? Math.pow(Math.max(0.14, Math.max(0.5, maxY - minY) * 0.11), 2)
      : Infinity;
    const triCount = index === null ? Math.floor(position.count / 3) : Math.floor(index.count / 3);
    const meshTris: number[] = [];
    const pushTri = (aIdx: number, bIdx: number, cIdx: number): void => {
      if (dropSpikes) {
        const ax = this.positions[aIdx * 3] ?? 0;
        const ay = this.positions[aIdx * 3 + 1] ?? 0;
        const az = this.positions[aIdx * 3 + 2] ?? 0;
        const bx = this.positions[bIdx * 3] ?? 0;
        const by = this.positions[bIdx * 3 + 1] ?? 0;
        const bz = this.positions[bIdx * 3 + 2] ?? 0;
        const cx = this.positions[cIdx * 3] ?? 0;
        const cy = this.positions[cIdx * 3 + 1] ?? 0;
        const cz = this.positions[cIdx * 3 + 2] ?? 0;
        const ab = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
        const bc = (bx - cx) ** 2 + (by - cy) ** 2 + (bz - cz) ** 2;
        const ca = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2;
        if (ab > maxEdgeSq || bc > maxEdgeSq || ca > maxEdgeSq) return;
      }
      meshTris.push(aIdx, bIdx, cIdx);
    };
    if (index === null) {
      for (let t = 0; t < triCount; t++) {
        pushTri(first + t * 3, first + t * 3 + 1, first + t * 3 + 2);
      }
    } else {
      for (let t = 0; t < triCount; t++) {
        pushTri(
          first + index.getX(t * 3),
          first + index.getX(t * 3 + 1),
          first + index.getX(t * 3 + 2),
        );
      }
    }
    const finalTris = dropSpikes ? pruneFloatingComponents(this.positions, meshTris) : meshTris;
    for (const idx of finalTris) this.indices.push(idx);
  }

  build(skinned: boolean): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colours), 3));
    geometry.setAttribute('paint', new BufferAttribute(new Float32Array(this.paints), 3));
    if (this.hasUv) {
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    }
    if (skinned) {
      geometry.setAttribute('skin', new BufferAttribute(new Float32Array(this.skins), 4));
    } else {
      geometry.setAttribute('surface', new BufferAttribute(new Float32Array(this.surfaces), 1));
    }
    const Index = this.count > 65535 ? Uint32Array : Uint16Array;
    geometry.setIndex(new BufferAttribute(new Index(this.indices), 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/** A moving part as the model list names it. */
export interface PartEntry {
  /** The node's name in the model file. */
  readonly node: string;
  readonly motion: PartMotion;
  /**
   * The point the part turns about, in the model's own space. Lists written
   * before version 3 leave it out, and the part's node is used instead.
   */
  readonly pivot?: readonly number[];
  /**
   * For a part with the motion `show`: the building level from which it is
   * drawn, such as bronze trim from level 3. Without it, a `show` part is one
   * of a store's heaps.
   */
  readonly fromLevel?: number;
  /**
   * For a part with the motion `rise` or `drop`: how far it travels along the
   * model's up axis, in tiles, down from its place in the file. A `rise` part
   * is modelled where it stands once risen, and a `drop` part where it rests.
   */
  readonly travel?: number;
  /**
   * For a part with the motion `spin`: the line it turns about, in the
   * model's space, for a ring that is tilted. Left out, it turns about the
   * up axis.
   */
  readonly axis?: readonly number[];
  /** For a `spin` part: radians a second. Negative turns the other way. Left out, the usual speed. */
  readonly speed?: number;
}

/** The motions the renderer knows. A part with any other is drawn where it is and left still. */
const MOTIONS: readonly PartMotion[] = ['bob', 'spin', 'yaw', 'show', 'rise', 'drop'];

/** What the list says about how a part moves, with anything that makes no sense left out. */
function movementOf(entry: PartEntry): Pick<ModelPart, 'travel' | 'axis' | 'speed'> {
  const moves: { travel?: number; axis?: [number, number, number]; speed?: number } = {};
  const straight = entry.motion === 'rise' || entry.motion === 'drop';
  if (straight && entry.travel !== undefined && Number.isFinite(entry.travel)) {
    moves.travel = Math.max(0, entry.travel);
  }
  if (entry.motion === 'spin') {
    const [x, y, z] = entry.axis ?? [];
    const long = Math.hypot(x ?? Number.NaN, y ?? Number.NaN, z ?? Number.NaN);
    if (entry.axis?.length === 3 && Number.isFinite(long) && long > 1e-6) {
      moves.axis = [(x ?? 0) / long, (y ?? 0) / long, (z ?? 0) / long];
    }
    if (entry.speed !== undefined && Number.isFinite(entry.speed)) moves.speed = entry.speed;
  }
  return moves;
}

/** The level a `show` part appears at, or 0 when it is not tied to the level. */
function fromLevelOf(entry: PartEntry): number {
  const level = entry.fromLevel;
  if (entry.motion !== 'show' || level === undefined || !Number.isFinite(level)) return 0;
  return Math.max(1, Math.floor(level));
}

export interface ConvertedStructure {
  readonly body: BufferGeometry;
  readonly parts: readonly ModelPart[];
}

/** One shape from everything in a model that does not move by itself, and one for each part that does. */
export function convertStructure(
  scene: Object3D,
  partEntries: Readonly<Record<string, PartEntry>> = {},
): ConvertedStructure {
  scene.updateMatrixWorld(true);
  const partNodes = new Map<Object3D, { name: string; entry: PartEntry }>();
  for (const [name, entry] of Object.entries(partEntries)) {
    // A way of moving that this version does not know: the part stays in the body, still.
    if (!MOTIONS.includes(entry.motion)) continue;
    let found: Object3D | null = null;
    scene.traverse((node) => {
      if (found === null && sameName(node, entry.node)) found = node;
    });
    if (found !== null) partNodes.set(found, { name, entry });
  }

  const body = new Merge();
  const parts: ModelPart[] = [];
  const walk = (node: Object3D, into: Merge, origin: Matrix4): void => {
    const part = partNodes.get(node);
    if (part !== undefined && into === body) {
      // A part turns about its joint, so its points are kept from there. The
      // list gives the joint. Without one, it is where the part's node sits.
      const pivot = new Vector3().setFromMatrixPosition(node.matrixWorld);
      const given = part.entry.pivot;
      if (given?.length === 3 && given.every((each) => Number.isFinite(each))) {
        pivot.set(given[0] ?? 0, given[1] ?? 0, given[2] ?? 0);
      }
      const own = new Merge();
      const fromPivot = new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
      walk(node, own, fromPivot);
      if (own.count > 0) {
        parts.push({
          name: part.name,
          motion: part.entry.motion,
          geometry: own.build(false),
          pivot: [pivot.x, pivot.y, pivot.z],
          fromLevel: fromLevelOf(part.entry),
          ...movementOf(part.entry),
        });
      }
      return;
    }
    if (isMesh(node))
      into.add(node, new Matrix4().multiplyMatrices(origin, node.matrixWorld), null);
    for (const child of node.children) {
      if (into !== body && partNodes.has(child)) continue;
      walk(child, into, origin);
    }
  };
  walk(scene, body, new Matrix4());
  // Parts come out in the order the list names them, whatever order the file holds them in.
  const order = Object.keys(partEntries);
  parts.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return { body: body.build(false), parts };
}

/** A movement as the model list names it. */
export interface ClipEntry {
  /** The animation's name in the model file. */
  readonly clip: string;
  readonly loop: boolean;
  readonly durationMs: number;
  /** For an attack or a power: the moment of the blow. */
  readonly hitMs?: number;
  /** For a leap: the moment the feet touch down. */
  readonly landMs?: number;
  /** For a walk or a run: the ground one cycle covers, in tiles. */
  readonly strideTiles?: number;
}

/** The list's names for movements that the renderer knows by another name. */
const CLIP_ALIASES: Readonly<Record<string, string>> = { move: 'walk', death: 'die' };

/** Optional transforms and sanitization when converting a glTF/GLB rig. */
export interface RigConvertOptions {
  /** Y-axis rotation in radians applied so the model's front faces +Z. */
  readonly yawOffset?: number;
  /** Uniformly rescales the rig to this height in meters/tiles when positive. */
  readonly targetHeight?: number;
  /** Caps max horizontal (X/Z) extent after scaling so colossal winged bosses fit the arena. */
  readonly maxSpan?: number;
  /** Drops degenerate stretched artifact triangles (e.g. MIA T-pose hand-to-hip spikes). */
  readonly dropSpikes?: boolean;
}

export interface ConvertedSkyship {
  readonly geometry: BufferGeometry;
  readonly map?: Texture;
}

/**
 * Converts a static hero skyship glTF scene into a single centered BufferGeometry
 * oriented with its bow along +Z and scaled to `targetLength` tiles.
 */
export function convertSkyship(
  scene: Object3D,
  options?: { readonly yawOffset?: number; readonly targetLength?: number },
): ConvertedSkyship | null {
  scene.updateMatrixWorld(true);
  const map = extractBaseColorMap(scene);
  const raw = new Merge();
  scene.traverse((node) => {
    if (isMesh(node)) raw.add(node, node.matrixWorld, null, false);
  });
  if (raw.count === 0) return null;

  const yaw = options?.yawOffset ?? 0;
  const rot = new Matrix4().makeRotationY(yaw);
  const box = new Box3();
  const pt = new Vector3();
  for (let i = 0; i < raw.count; i++) {
    pt.set(raw.positions[i * 3] ?? 0, raw.positions[i * 3 + 1] ?? 0, raw.positions[i * 3 + 2] ?? 0);
    pt.applyMatrix4(rot);
    box.expandByPoint(pt);
  }
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const lengthZ = Math.max(0.01, size.z);
  const scale =
    options?.targetLength !== undefined && options.targetLength > 0
      ? options.targetLength / lengthZ
      : 1;

  const adjust = new Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new Matrix4().makeTranslation(-center.x, -center.y, -center.z))
    .multiply(rot);

  const finalMerge = new Merge();
  scene.traverse((node) => {
    if (isMesh(node)) {
      finalMerge.add(node, new Matrix4().multiplyMatrices(adjust, node.matrixWorld), null, false);
    }
  });
  const geometry = finalMerge.build(false);
  return map === undefined ? { geometry } : { geometry, map };
}

interface RestBone {
  readonly bone: Bone;
  readonly restQuat: Quaternion;
  readonly restPos: Vector3;
  readonly invParentWorldQuat: Quaternion;
  readonly downAxis: Vector3;
}

const WORLD_X = new Vector3(1, 0, 0);
const WORLD_Y = new Vector3(0, 1, 0);
const WORLD_DOWN = new Vector3(0, -1, 0);
const _tmpAxis = new Vector3();
const _tmpQuat = new Quaternion();
const _tmpChildPos = new Vector3();
const _tmpBonePos = new Vector3();

function captureRestBones(scene: Object3D, bones: readonly Bone[]): RestBone[] {
  scene.updateMatrixWorld(true);
  const parentQuat = new Quaternion();
  return bones.map((bone) => {
    if (bone.parent !== null) bone.parent.getWorldQuaternion(parentQuat);
    else parentQuat.identity();
    const invParentWorldQuat = parentQuat.clone().invert();
    bone.getWorldPosition(_tmpBonePos);
    const childBone = bone.children.find((c): c is Bone => isBone(c));
    const downAxis = new Vector3(0, 0, 1);
    if (childBone !== undefined) {
      childBone.getWorldPosition(_tmpChildPos);
      const dir = _tmpChildPos.sub(_tmpBonePos).normalize();
      if (dir.lengthSq() > 1e-4) {
        downAxis.crossVectors(dir, WORLD_DOWN);
        if (downAxis.lengthSq() > 1e-4) downAxis.normalize();
        else downAxis.set(0, 0, 1);
      }
    }
    return {
      bone,
      restQuat: bone.quaternion.clone(),
      restPos: bone.position.clone(),
      invParentWorldQuat,
      downAxis,
    };
  });
}

function rotateBoneWorld(rb: RestBone, worldAxis: Vector3, angle: number): void {
  if (Math.abs(angle) < 1e-5) return;
  _tmpAxis.copy(worldAxis).applyQuaternion(rb.invParentWorldQuat).normalize();
  _tmpQuat.setFromAxisAngle(_tmpAxis, angle);
  rb.bone.quaternion.premultiply(_tmpQuat);
}

function resetRestBones(rest: readonly RestBone[]): void {
  for (const rb of rest) {
    rb.bone.quaternion.copy(rb.restQuat);
    rb.bone.position.copy(rb.restPos);
  }
}

/**
 * Lowers a Mixamo/MIA humanoid's T-pose arms into a natural heroic combat A-pose
 * directly on the live skeleton (used by both `convertRig` and `ParagonShowcase`).
 */
export function poseHumanoidHeroStance(scene: Object3D, bones: readonly Bone[], breath = 0): void {
  const rest = captureRestBones(scene, bones);
  const byKey = new Map<string, RestBone>();
  for (const rb of rest) {
    const key = rb.bone.name.replace(/^mixamorig\d*[:_.-]?/i, '').toLowerCase();
    byKey.set(key, rb);
  }
  const lArm = byKey.get('leftarm');
  const rArm = byKey.get('rightarm');
  const lFore = byKey.get('leftforearm');
  const rFore = byKey.get('rightforearm');
  const spine2 = byKey.get('spine2') ?? byKey.get('spine1');
  if (lArm !== undefined) rotateBoneWorld(lArm, lArm.downAxis, 0.92 + breath * 0.04);
  if (rArm !== undefined) rotateBoneWorld(rArm, rArm.downAxis, 0.92 + breath * 0.04);
  if (lFore !== undefined) rotateBoneWorld(lFore, WORLD_Y, 0.24);
  if (rFore !== undefined) rotateBoneWorld(rFore, WORLD_Y, -0.24);
  if (spine2 !== undefined) rotateBoneWorld(spine2, WORLD_X, -0.04 + breath * 0.03);
  scene.updateMatrixWorld(true);
}

/**
 * Synthesizes smooth 30 fps skeletal clips (`idle`, `walk`, `run`, `attack`, `cast0..2`,
 * `stunned`, `airborne`, `land`, `die`) for textured Hunyuan3D 2.1 rigs that ship with
 * a live MIA or UniRig skeleton and zero embedded FBX clips.
 */
function synthesizeProceduralClips(
  scene: Object3D,
  bones: readonly Bone[],
  writePose: () => void,
  rows: Float32Array[],
  clips: Map<string, Clip>,
): void {
  const rest = captureRestBones(scene, bones);
  const byKey = new Map<string, RestBone>();
  for (const rb of rest) {
    const key = rb.bone.name.replace(/^mixamorig\d*[:_.-]?/i, '').toLowerCase();
    byKey.set(key, rb);
  }
  const isHumanoid = byKey.has('leftarm') && byKey.has('rightarm');
  const TAU = Math.PI * 2;

  const record = (
    name: string,
    seconds: number,
    loop: boolean,
    hit: number,
    apply: (phase: number) => void,
    stride?: number,
  ): void => {
    const frames = Math.max(4, Math.round(seconds * POSE_RATE) + 1);
    const start = rows.length;
    for (let f = 0; f < frames; f++) {
      const phase = loop ? f / frames : f / (frames - 1);
      resetRestBones(rest);
      apply(phase);
      writePose();
    }
    clips.set(name, {
      name,
      start,
      frames,
      seconds,
      loop,
      hit,
      ...(stride === undefined ? {} : { stride }),
    });
  };

  if (isHumanoid) {
    const hips = byKey.get('hips');
    const spine = byKey.get('spine');
    const spine2 = byKey.get('spine2') ?? byKey.get('spine1');
    const head = byKey.get('head');
    const lArm = byKey.get('leftarm');
    const rArm = byKey.get('rightarm');
    const lFore = byKey.get('leftforearm');
    const rFore = byKey.get('rightforearm');
    const lLeg = byKey.get('leftupleg');
    const rLeg = byKey.get('rightupleg');
    const lKnee = byKey.get('leftleg');
    const rKnee = byKey.get('rightleg');

    const baseArms = (
      lDrop = 0.92,
      rDrop = 0.92,
      lFwd = 0,
      rFwd = 0,
      lElbow = 0.24,
      rElbow = 0.24,
    ): void => {
      if (lArm !== undefined) {
        rotateBoneWorld(lArm, lArm.downAxis, lDrop);
        rotateBoneWorld(lArm, WORLD_X, -lFwd);
      }
      if (rArm !== undefined) {
        rotateBoneWorld(rArm, rArm.downAxis, rDrop);
        rotateBoneWorld(rArm, WORLD_X, -rFwd);
      }
      if (lFore !== undefined) rotateBoneWorld(lFore, WORLD_Y, lElbow);
      if (rFore !== undefined) rotateBoneWorld(rFore, WORLD_Y, -rElbow);
    };

    record('idle', 2.0, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      baseArms(0.92 + s * 0.04, 0.92 + s * 0.04, 0.05, 0.05);
      if (spine2 !== undefined) rotateBoneWorld(spine2, WORLD_X, -0.03 + s * 0.03);
      if (head !== undefined) rotateBoneWorld(head, WORLD_Y, Math.sin(p * TAU * 0.5) * 0.06);
    });
    record(
      'walk',
      0.85,
      true,
      0,
      (p) => {
        const s = Math.sin(p * TAU);
        const bounce = Math.abs(Math.cos(p * TAU)) * 0.035;
        baseArms(0.96, 0.96, -s * 0.36, s * 0.36, 0.32, 0.32);
        if (hips !== undefined) hips.bone.position.y = hips.restPos.y + bounce;
        if (spine !== undefined) rotateBoneWorld(spine, WORLD_Y, s * 0.12);
        if (lLeg !== undefined) rotateBoneWorld(lLeg, WORLD_X, -s * 0.42);
        if (rLeg !== undefined) rotateBoneWorld(rLeg, WORLD_X, s * 0.42);
        if (lKnee !== undefined) rotateBoneWorld(lKnee, WORLD_X, Math.max(0, -s) * 0.38);
        if (rKnee !== undefined) rotateBoneWorld(rKnee, WORLD_X, Math.max(0, s) * 0.38);
      },
      1.15,
    );
    record(
      'run',
      0.56,
      true,
      0,
      (p) => {
        const s = Math.sin(p * TAU);
        baseArms(0.98, 0.98, -s * 0.62, s * 0.62, 0.52, 0.52);
        if (spine !== undefined) {
          rotateBoneWorld(spine, WORLD_X, 0.16);
          rotateBoneWorld(spine, WORLD_Y, s * 0.18);
        }
        if (lLeg !== undefined) rotateBoneWorld(lLeg, WORLD_X, -s * 0.62);
        if (rLeg !== undefined) rotateBoneWorld(rLeg, WORLD_X, s * 0.62);
        if (lKnee !== undefined) rotateBoneWorld(lKnee, WORLD_X, Math.max(0, -s) * 0.58);
        if (rKnee !== undefined) rotateBoneWorld(rKnee, WORLD_X, Math.max(0, s) * 0.58);
      },
      1.65,
    );
    record('attack', 0.72, false, 0.34, (p) => {
      const wind = p < 0.45 ? p / 0.45 : Math.max(0, 1 - (p - 0.45) / 0.55);
      const strike = p >= 0.35 && p <= 0.7 ? Math.sin(((p - 0.35) / 0.35) * Math.PI) : 0;
      baseArms(0.85 - wind * 0.4, 0.75 - strike * 0.55, wind * 0.3, strike * 1.15 - wind * 0.45);
      if (spine !== undefined) rotateBoneWorld(spine, WORLD_Y, -wind * 0.32 + strike * 0.48);
    });
    for (const castName of ['cast0', 'cast1', 'cast2'] as const) {
      record(castName, 0.95, false, 0.42, (p) => {
        const lift = Math.sin(p * Math.PI);
        baseArms(0.85 - lift * 0.78, 0.85 - lift * 0.78, lift * 0.55, lift * 0.55, 0.35, 0.35);
        if (spine2 !== undefined) rotateBoneWorld(spine2, WORLD_X, -lift * 0.16);
      });
    }
    record('stunned', 0.9, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      baseArms(0.95, 0.95, -0.1, -0.1);
      if (spine !== undefined) rotateBoneWorld(spine, WORLD_Y, s * 0.22);
      if (head !== undefined) rotateBoneWorld(head, WORLD_X, 0.2 + Math.abs(s) * 0.12);
    });
    record('airborne', 0.6, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      baseArms(0.5 + s * 0.15, 0.5 - s * 0.15, 0.25, 0.25);
      if (lLeg !== undefined) rotateBoneWorld(lLeg, WORLD_X, -0.35);
      if (rLeg !== undefined) rotateBoneWorld(rLeg, WORLD_X, -0.2);
    });
    record('land', 0.42, false, 0.15, (p) => {
      const crouch = Math.sin(p * Math.PI);
      baseArms(0.95, 0.95, crouch * 0.2, crouch * 0.2);
      if (hips !== undefined) hips.bone.position.y = hips.restPos.y - crouch * 0.12;
      if (spine !== undefined) rotateBoneWorld(spine, WORLD_X, crouch * 0.22);
    });
    record('die', 0.85, false, 0, (p) => {
      const fall = p * p;
      baseArms(0.95 - fall * 0.25, 0.95 - fall * 0.25, -fall * 0.3, -fall * 0.3);
      if (hips !== undefined) {
        hips.bone.position.y = hips.restPos.y * (1 - fall * 0.78);
        rotateBoneWorld(hips, WORLD_X, -fall * 1.42);
      }
    });
  } else {
    // Non-humanoid UniRig creatures & Boss Titans: organic breathing, glide/stride sway, and lunge.
    const root = rest[0];
    const secondary = rest.slice(1, Math.min(rest.length, 10));
    const applyCreature = (bobY: number, pitchX: number, yawY: number, flex: number): void => {
      if (root !== undefined) {
        root.bone.position.y = root.restPos.y + bobY;
        rotateBoneWorld(root, WORLD_X, pitchX);
        rotateBoneWorld(root, WORLD_Y, yawY);
      }
      for (let i = 0; i < secondary.length; i++) {
        const rb = secondary[i];
        if (rb === undefined) continue;
        const sign = i % 2 === 0 ? 1 : -1;
        rotateBoneWorld(rb, WORLD_X, flex * 0.08 * sign);
      }
    };
    record('idle', 2.2, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      applyCreature(s * 0.04, s * 0.035, Math.cos(p * TAU) * 0.025, s);
    });
    record('walk', 1.2, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      applyCreature(Math.abs(s) * 0.06, 0.05 + s * 0.05, s * 0.07, s * 1.35);
    });
    record('attack', 0.9, false, 0.45, (p) => {
      const lunge = Math.sin(p * Math.PI);
      const rear = p < 0.4 ? Math.sin((p / 0.4) * Math.PI) : 0;
      applyCreature(rear * 0.14 - lunge * 0.06, -rear * 0.18 + lunge * 0.22, 0, lunge * 1.6);
    });
    record('stunned', 0.9, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      applyCreature(0, 0.08, s * 0.14, s);
    });
    record('airborne', 0.7, true, 0, (p) => {
      const s = Math.sin(p * TAU);
      applyCreature(s * 0.08, -0.06, 0, s * 1.4);
    });
    record('land', 0.45, false, 0.18, (p) => {
      const c = Math.sin(p * Math.PI);
      applyCreature(-c * 0.1, c * 0.1, 0, -c);
    });
    record('die', 0.9, false, 0, (p) => {
      const f = p * p;
      applyCreature(-f * 0.45, f * 0.85, f * 0.25, -f);
    });
  }
  resetRestBones(rest);
  scene.updateMatrixWorld(true);
}

/**
 * A troop from a model with a skeleton: one shape, and one row of a texture
 * for every pose of every movement, which the graphics card bends the shape
 * by. Returns null if the model has no skeleton.
 */
export function convertRig(
  scene: Object3D,
  animations: readonly AnimationClip[],
  clipEntries: Readonly<Record<string, ClipEntry>>,
  options?: RigConvertOptions,
): Rig | null {
  scene.updateMatrixWorld(true);
  let body: SkinnedMesh | null = null;
  scene.traverse((node) => {
    if (body === null && isSkinned(node)) body = node;
  });
  const skinned = body as SkinnedMesh | null;
  if (skinned === null) return null;
  const skeleton = skinned.skeleton;
  const bones = skeleton.bones;
  const boneAt = new Map<Object3D, number>(bones.map((bone, index) => [bone, index]));
  const map = extractBaseColorMap(scene);
  const dropSpikes = options?.dropSpikes === true;

  const merge = new Merge();
  let twoBones = false;
  scene.traverse((node) => {
    if (!isMesh(node)) return;
    if (isSkinned(node)) {
      if (node.skeleton !== skeleton) return;
      const index = node.geometry.getAttribute('skinIndex');
      const weight = node.geometry.getAttribute('skinWeight');
      merge.add(
        node,
        node.bindMatrix,
        (i, out) => {
          // The two strongest pulls are kept, and made to add up to one.
          const pulls = [0, 1, 2, 3]
            .map((slot) => ({
              bone: index.getComponent(i, slot),
              pull: weight.getComponent(i, slot),
            }))
            .sort((a, b) => b.pull - a.pull);
          const a = pulls[0] ?? { bone: 0, pull: 1 };
          const b = pulls[1] ?? { bone: 0, pull: 0 };
          const sum = a.pull + b.pull || 1;
          out[0] = a.bone;
          out[1] = b.bone;
          out[2] = a.pull / sum;
          out[3] = b.pull / sum;
          if (b.pull / sum > 0.01) twoBones = true;
        },
        dropSpikes,
      );
      return;
    }
    // Something held or worn: a plain mesh hung on a bone moves wholly with it.
    let holder: Object3D | null = node.parent;
    while (holder !== null && !isBone(holder)) holder = holder.parent;
    const bone = holder === null ? undefined : boneAt.get(holder);
    if (holder === null || bone === undefined) return;
    const inverse = skeleton.boneInverses[bone];
    if (inverse === undefined) return;
    // Where the bone rests, then the mesh's place on that bone.
    const onBone = new Matrix4().copy(holder.matrixWorld).invert().multiply(node.matrixWorld);
    const place = new Matrix4().copy(inverse).invert().multiply(onBone);
    merge.add(node, place, (_i, out) => {
      out[0] = bone;
      out[1] = bone;
      out[2] = 1;
      out[3] = 0;
    });
  });
  if (merge.count === 0) return null;

  // Optional root yaw + scale adjustment (applied cleanly into every baked pose matrix).
  const rootAdjust = new Matrix4();
  const hasYaw = options?.yawOffset !== undefined && Math.abs(options.yawOffset) > 1e-5;
  const hasScaleOpt =
    (options?.targetHeight !== undefined && options.targetHeight > 0) ||
    (options?.maxSpan !== undefined && options.maxSpan > 0);
  if (hasYaw || hasScaleOpt) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < merge.count; i++) {
      const vx = merge.positions[i * 3] ?? 0;
      const vy = merge.positions[i * 3 + 1] ?? 0;
      const vz = merge.positions[i * 3 + 2] ?? 0;
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
    }
    const rawH = Math.max(0.05, maxY - minY);
    const rawSpan = Math.max(0.05, maxX - minX, maxZ - minZ);
    let scale =
      options?.targetHeight !== undefined && options.targetHeight > 0
        ? options.targetHeight / rawH
        : 1;
    if (
      options?.maxSpan !== undefined &&
      options.maxSpan > 0 &&
      rawSpan * scale > options.maxSpan
    ) {
      scale = options.maxSpan / rawSpan;
    }
    rootAdjust
      .makeRotationY(options?.yawOffset ?? 0)
      .multiply(new Matrix4().makeScale(scale, scale, scale));
  }
  const useRootAdjust = hasYaw || hasScaleOpt;

  // Every pose of every movement, one row each: three pixels a bone.
  const width = bones.length * 3;
  const rows: Float32Array[] = [];
  const clips = new Map<string, Clip>();
  const mixer = new AnimationMixer(scene);
  const matrix = new Matrix4();
  const writePose = (): void => {
    scene.updateMatrixWorld(true);
    const row = new Float32Array(width * 4);
    bones.forEach((bone, b) => {
      const inverse = skeleton.boneInverses[b];
      matrix.copy(bone.matrixWorld);
      if (inverse !== undefined) matrix.multiply(inverse);
      if (useRootAdjust) matrix.premultiply(rootAdjust);
      const e = matrix.elements;
      for (let line = 0; line < 3; line++) {
        const at = (b * 3 + line) * 4;
        row[at] = e[line] ?? 0;
        row[at + 1] = e[4 + line] ?? 0;
        row[at + 2] = e[8 + line] ?? 0;
        row[at + 3] = e[12 + line] ?? 0;
      }
    });
    rows.push(row);
  };
  for (const [key, entry] of Object.entries(clipEntries)) {
    const animation = animations.find((candidate) => candidate.name === entry.clip);
    if (animation === undefined) continue;
    const seconds = Math.max(0.05, animation.duration);
    const frames = Math.max(2, Math.round(seconds * POSE_RATE) + 1);
    const action = mixer.clipAction(animation);
    action.play();
    const start = rows.length;
    for (let frame = 0; frame < frames; frame++) {
      // The last pose stops a hair short of the end, where a looping clip would wrap round.
      mixer.setTime(Math.min((frame / (frames - 1)) * seconds, seconds - 0.0001));
      writePose();
    }
    action.stop();
    mixer.uncacheClip(animation);
    const name = CLIP_ALIASES[key] ?? key;
    clips.set(name, {
      name,
      start,
      frames,
      seconds,
      loop: entry.loop,
      hit: (entry.hitMs ?? entry.landMs ?? 0) / 1000,
      ...(entry.strideTiles === undefined ? {} : { stride: entry.strideTiles }),
    });
  }
  if (clips.size === 0 && map !== undefined && animations.length === 0) {
    // Textured Hunyuan3D 2.1 rigs without embedded FBX clips get full procedural skeletal motion.
    mixer.stopAllAction();
    skeleton.pose();
    synthesizeProceduralClips(scene, bones, writePose, rows, clips);
  }
  if (!clips.has('idle')) {
    // A model with no movements still stands: its resting pose is its idle.
    mixer.stopAllAction();
    skeleton.pose();
    const start = rows.length;
    writePose();
    writePose();
    clips.set('idle', { name: 'idle', start, frames: 2, seconds: 1, loop: true, hit: 0 });
  }

  const data = new Float32Array(width * rows.length * 4);
  rows.forEach((row, index) => data.set(row, index * width * 4));
  const poses = new DataTexture(data, width, rows.length, RGBAFormat, FloatType);
  poses.minFilter = NearestFilter;
  poses.magFilter = NearestFilter;
  poses.generateMipmaps = false;
  poses.needsUpdate = true;

  // How tall it stands in its first idle pose, for effects and picking.
  const geometry = merge.build(true);
  const idle = clips.get('idle');
  const pose = rows[idle?.start ?? 0];
  let height = 0;
  if (pose !== undefined) {
    for (let i = 0; i < merge.count; i++) {
      const b0 = Math.round(merge.skins[i * 4] ?? 0) * 12 + 4;
      const w0 = merge.skins[i * 4 + 2] ?? 1;
      const x = merge.positions[i * 3] ?? 0;
      const y = merge.positions[i * 3 + 1] ?? 0;
      const z = merge.positions[i * 3 + 2] ?? 0;
      let posed =
        ((pose[b0] ?? 0) * x +
          (pose[b0 + 1] ?? 1) * y +
          (pose[b0 + 2] ?? 0) * z +
          (pose[b0 + 3] ?? 0)) *
        w0;
      if (twoBones) {
        const b1 = Math.round(merge.skins[i * 4 + 1] ?? 0) * 12 + 4;
        const w1 = merge.skins[i * 4 + 3] ?? 0;
        if (w1 > 0) {
          posed +=
            ((pose[b1] ?? 0) * x +
              (pose[b1 + 1] ?? 1) * y +
              (pose[b1 + 2] ?? 0) * z +
              (pose[b1 + 3] ?? 0)) *
            w1;
        }
      }
      if (posed > height) height = posed;
    }
  }
  return {
    geometry,
    poses,
    boneCount: bones.length,
    influences: twoBones ? 2 : 1,
    clips,
    height: height > 0 ? height : 1,
    ...(map === undefined ? {} : { map }),
  };
}
