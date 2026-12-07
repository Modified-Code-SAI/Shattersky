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
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Matrix3,
  Matrix4,
  NearestFilter,
  RGBAFormat,
  Vector3,
  type AnimationClip,
  type Bone,
  type Material,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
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

/** Gathers points from many meshes into one shape. */
class Merge {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly surfaces: number[] = [];
  readonly paints: number[] = [];
  readonly skins: number[] = [];
  readonly indices: number[] = [];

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
  ): void {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal') as BufferAttribute | undefined;
    const colour = geometry.getAttribute('color') as BufferAttribute | undefined;
    const role = roleOf(materialName(mesh));
    const tone = role.team > 0 || role.glow > 0 ? 1 : MODEL_TONE;
    const surface = SURFACE_NAMES.indexOf(role.surface);
    const turn = new Matrix3().getNormalMatrix(place);
    const first = this.count;
    const point = new Vector3();
    const bones: [number, number, number, number] = [0, 0, 1, 0];
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(place);
      this.positions.push(point.x, point.y, point.z);
      if (normal === undefined) point.set(0, 1, 0);
      else point.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      this.normals.push(point.x, point.y, point.z);
      // The pipeline bakes the finished colour into each point. One without it is left white.
      if (colour === undefined) this.colours.push(tone, tone, tone);
      else this.colours.push(colour.getX(i) * tone, colour.getY(i) * tone, colour.getZ(i) * tone);
      this.surfaces.push(surface);
      this.paints.push(role.team, role.glow, role.metal);
      if (skin !== null) {
        skin(i, bones);
        this.skins.push(bones[0], bones[1], bones[2], bones[3]);
      }
    }
    const index = geometry.getIndex();
    if (index === null) {
      for (let i = 0; i < position.count; i++) this.indices.push(first + i);
    } else {
      for (let i = 0; i < index.count; i++) this.indices.push(first + index.getX(i));
    }
  }

  build(skinned: boolean): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colours), 3));
    geometry.setAttribute('paint', new BufferAttribute(new Float32Array(this.paints), 3));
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

/**
 * A troop from a model with a skeleton: one shape, and one row of a texture
 * for every pose of every movement, which the graphics card bends the shape
 * by. Returns null if the model has no skeleton.
 */
export function convertRig(
  scene: Object3D,
  animations: readonly AnimationClip[],
  clipEntries: Readonly<Record<string, ClipEntry>>,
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

  const merge = new Merge();
  let twoBones = false;
  scene.traverse((node) => {
    if (!isMesh(node)) return;
    if (isSkinned(node)) {
      if (node.skeleton !== skeleton) return;
      const index = node.geometry.getAttribute('skinIndex');
      const weight = node.geometry.getAttribute('skinWeight');
      merge.add(node, node.bindMatrix, (i, out) => {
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
      });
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
  };
}
