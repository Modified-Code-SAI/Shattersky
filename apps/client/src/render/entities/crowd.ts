/**
 * Draws the troops: every unit on the island, however many there are.
 *
 * All the troops of one kind are a single drawing command. The graphics card
 * is given, for each soldier, where it stands, which way it faces, and which
 * two rows of its kind's pose texture to stand between (see rig.ts). It bends
 * each soldier into its pose itself. So five hundred troops cost about the
 * same as five.
 *
 * This file also keeps each soldier's little story: which movement it is in,
 * how far through, and what to do when the simulation says it attacked, was
 * struck or died.
 *
 * A phantom, the spectral copy of a troop that a Phantom Cage lets out, is
 * drawn from that troop's own model in a see-through spectral light of its
 * own, as a kind of its own. It comes out of the air, casts no shadow, and
 * thins away when its time is up instead of falling.
 */
import type { DataIndex } from '@shattersky/data';
import {
  angleToRadians,
  type SimEvent,
  type UnitDeathCause,
  type UnitState,
  type UnitView,
  type WorldView,
  type ZoneView,
} from '@shattersky/protocol';
import { footprintOf } from '@shattersky/sim';
import {
  abs,
  attribute,
  cameraViewMatrix,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  ivec2,
  length,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  textureLoad,
  transformNormalByViewMatrix,
  uniform,
  uv,
  varying,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  type Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  NormalBlending,
  type BufferGeometry,
  type Node,
  type Ray,
  type Vector3,
} from 'three/webgpu';
import type { ModelLibrary, StreamingModelLibrary } from '../assets/models.ts';
import { toFloat } from '../coords.ts';
import { PHANTOM } from '../fx/zone-looks.ts';
import { LAYER_FINE, LAYER_SHADOW, LAYER_SOLID } from '../layers.ts';
import { clothColour, TEAM_COLOURS } from '../materials/surface.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import { PALETTE_UNIFORMS } from '../terrain/palette.ts';
import { createFlyerBankState, stepFlyerBanking, type FlyerBankState } from './flight.ts';
import { gaitFor, leapRate, type GaitChoice } from './gait.ts';
import {
  groundOf,
  hallAt,
  routeHome,
  wayAlong,
  wayIn,
  wayToDoor,
  type Ground,
  type Hall,
  type Plot,
  type Spot,
  type WayToDoor,
} from './homecoming.ts';
import {
  DEFAULT_TROOP_LOOK,
  POSE_RATE,
  TROOP_LOOKS,
  buildStandInRig,
  rigMake,
  type Clip,
  type Rig,
} from './rig.ts';
import { shadowBoxes } from './shadow-shape.ts';

type FloatNode = Node<'float'>;
type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

/** The simulation runs this many steps a second. */
const TICKS_PER_SECOND = 20;
/** How long one movement takes to melt into the next, in seconds. */
const FADE_SECONDS = 0.12;
/**
 * The powers whose zone hides its caster's troops from the defenses, by id.
 * A troop whose body reaches into one is drawn shrouded in its mist.
 */
const VEILS: ReadonlySet<string> = new Set(['veil']);
/** How far a troop's body reaches past its middle, for being under a veil, in tiles. */
const VEILED_REACH = 0.35;
/** How long a troop takes to be shrouded, or to come out of it, in seconds. */
const VEIL_SECONDS = 0.3;
/**
 * A phantom: how long it takes to come out of the air when it is let out, and
 * to thin away, and how fast it drifts up as it goes, in tiles a second. One
 * struck down or over the rim is seen to fall for a moment before it thins.
 */
const PHANTOM_APPEAR_SECONDS = 0.45;
const PHANTOM_FADE_SECONDS = 0.9;
const PHANTOM_RISE = 0.6;
const PHANTOM_FALL_SECONDS = 0.35;
/** The phantoms' spectral light, in the numbers the graphics card works in. */
const PHANTOM_RGB = clothColour(PHANTOM);
/** How a phantom's kind is told from the real troop's of the same type. */
const PHANTOM_KEY = ':phantom';
/** How long the pale flash of a hit lasts. */
const FLASH_SECONDS = 0.16;
/** How long the subtle hit-flinch squash and recoil lasts. */
const FLINCH_SECONDS = 0.17;
/** Fallback clip names for Orrin Vale's three ability slots. */
const ORRIN_SLOT_CLIPS = ['boulderHurl', 'groundSlam', 'titanform'] as const;
/** How long the fallen lie before they sink away, and how long sinking takes. */
const LIE_SECONDS = 1.6;
const SINK_SECONDS = 0.7;

/**
 * How far toward the sun a troop looks for what shades it, as a share of its
 * height. Far enough to be clear of the boxes that cast its own shadow.
 */
const CLEAR_OF_ITSELF = 0.6;

/**
 * A garrison troop going home when a raid ends: how long the longest walk
 * should take, how slow and how fast it may go as a share of its usual speed,
 * and how long before one that is still out is let go.
 */
const HOME_SECONDS = 3.2;
const HOME_SLOWEST = 1.1;
const HOME_FASTEST = 3.5;
const HOME_GIVE_UP = 6;

const TEAM_RGB = TEAM_COLOURS.map((hex) => clothColour(hex));
/**
 * Floats per troop instance packed into a single interleaved GPU buffer
 * (troopPlace: 4, troopAnim: 4, troopLook: 4, troopTilt: 2, padding: 2 = 64 bytes).
 * Keeping all four per-instance attributes in one vertex buffer keeps the total
 * vertex buffer count well within the WebGPU guaranteed limit of 8.
 */
const TROOP_INSTANCE_STRIDE = 16;

/** Turns a soldier part of the way toward a heading. `share` of 1 or more turns it all the way. */
function turnToward(actor: Actor, wanted: number, share: number): void {
  let turn = (wanted - actor.yaw) % (Math.PI * 2);
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  actor.yaw += turn * Math.min(1, share);
}

interface Actor {
  readonly id: number;
  readonly type: string;
  kind: Kind;
  owner: number;
  /** Where it stood at the previous step, and at the latest. */
  fromX: number;
  fromZ: number;
  fromH: number;
  toX: number;
  toZ: number;
  toH: number;
  /** Where it is drawn this frame. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Roll and pitch lean in radians (non-zero for banking flying units). */
  roll: number;
  pitch: number;
  readonly bank: FlyerBankState;
  state: UnitState;
  clip: Clip;
  /** Seconds into the clip. */
  at: number;
  rate: number;
  /** For an attack: the rate after the blow, so it is over before the next begins. */
  rateAfter: number;
  /** The pose it was in when the clip began, and how far the melt from it has come (1 is done). */
  fadeRow: number;
  fade: number;
  flash: number;
  /** Brief squash & knockback recoil impulse (0..1) when struck. */
  flinch: number;
  /** True while playing a dedicated Paragon ability cast clip. */
  casting: boolean;
  /** 1 while it is hidden under a veil of its own side, 0 in the open, and between as it passes. */
  veil: number;
  /** How far a phantom has thinned into the air: 0 is all there, 1 is gone. Always 0 for a troop. */
  gone: number;
  /** How tall it is drawn, as a share of its height. Crushed troops are flattened. */
  squash: number;
  /** How large it is drawn. 1 as a rule, larger for a Paragon in its giant form. */
  scale: number;
  /** Set once it has left the fight. */
  death: UnitDeathCause | null;
  deadFor: number;
  /** Whether it is a garrison troop, which protects the island it stands on. */
  defender: boolean;
  /** The Garrison Hall it is walking back into, once the raid is over. */
  home: Hall | null;
  /** The spots it walks through to get there, and how many it has passed. */
  route: readonly Spot[];
  leg: number;
  /** How fast it goes home, in tiles a second. */
  pace: number;
  /** How high it was when it set off for home, how far it had to go, and how far it still has. */
  homeFromY: number;
  homeWay: number;
  homeLeft: number;
  vx: number;
  vy: number;
  vz: number;
  /** The frame it was last seen in the world. */
  seen: number;
}

/** One kind of troop: its skeleton, and the drawing command for all of its kind. */
class Kind {
  readonly rig: Rig;
  readonly radius: number;
  readonly windup: number;
  readonly cooldown: number;
  readonly speed: number;
  /** How many times larger a Paragon of this kind is in its giant form. */
  readonly formScale: number;
  /** True for flying units (`layer === 'air'`) that bank smoothly into turns and wind. */
  readonly flyer: boolean;
  /** Whether these are phantoms: see-through spectral copies of the troop, with no shadow. */
  readonly spectral: boolean;
  readonly mesh: Mesh;
  /**
   * A few boxes for each soldier, which cast its shadow in its place. They
   * are never seen. See shadow-shape.ts.
   */
  readonly shadow: Mesh;
  readonly clips: {
    readonly idle: Clip;
    readonly walk: Clip;
    readonly attack: Clip;
    readonly stunned: Clip;
    readonly airborne: Clip;
    /** Past the rim and on the way down. Stand-ins flail the same way as when thrown. */
    readonly falling: Clip;
    readonly die: Clip;
    readonly land: Clip;
    /** Over a wall on a pole, and through one in a blink. Null for a troop with no such movement. */
    readonly leap: Clip | null;
    readonly blink: Clip | null;
  };
  /** Its walking and running movements, for choosing the one that fits its speed. */
  readonly gaits: readonly Clip[];
  count = 0;

  readonly #material: MeshStandardNodeMaterial;
  readonly #shadowMaterial: MeshBasicNodeMaterial;
  readonly #shadowShape: BufferGeometry;
  #capacity = 0;
  #instanceBuffer!: InstancedInterleavedBuffer;
  #place!: InterleavedBufferAttribute;
  #anim!: InterleavedBufferAttribute;
  #look!: InterleavedBufferAttribute;
  #tilt!: InterleavedBufferAttribute;

  /** Whether the skeleton was made here, or belongs to the model library. */
  readonly #ownsRig: boolean;

  constructor(
    name: string,
    rig: Rig,
    ownsRig: boolean,
    stats: {
      radius: number;
      windup: number;
      cooldown: number;
      speed: number;
      formScale: number;
      flyer: boolean;
      spectral: boolean;
    },
    atmosphere: Atmosphere,
    simplified = false,
  ) {
    this.rig = rig;
    this.#ownsRig = ownsRig;
    this.radius = stats.radius;
    this.windup = stats.windup;
    this.cooldown = stats.cooldown;
    this.speed = stats.speed;
    this.formScale = stats.formScale;
    this.flyer = stats.flyer;
    this.spectral = stats.spectral;
    const clip = (wanted: string): Clip => {
      const found = rig.clips.get(wanted) ?? rig.clips.get('idle');
      if (found === undefined) throw new Error(`The ${name} troop has no ${wanted} movement.`);
      return found;
    };
    this.clips = {
      idle: clip('idle'),
      walk: clip('walk'),
      attack: clip('attack'),
      stunned: clip('stunned'),
      airborne: clip('airborne'),
      falling: rig.clips.get('falling') ?? clip('airborne'),
      die: clip('die'),
      land: clip('land'),
      leap: rig.clips.get('leap') ?? null,
      blink: rig.clips.get('blink') ?? null,
    };
    // A troop may also have a run or a gallop. Whichever fits its speed is played.
    this.gaits = [this.clips.walk, rig.clips.get('run'), rig.clips.get('charge')].filter(
      (gait) => gait !== undefined,
    );
    this.#material = stats.spectral
      ? phantomMaterial(rig, atmosphere)
      : troopMaterial(rig, atmosphere, simplified);
    this.mesh = new Mesh(new InstancedBufferGeometry(), this.#material);
    this.mesh.name = `troops:${name}`;
    // Troops can be anywhere, so the usual "is it on screen" test is skipped.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    // A phantom is light, not body: nothing shades it.
    this.mesh.receiveShadow = !stats.spectral;
    this.mesh.visible = false;
    this.#shadowShape = shadowBoxes(rig.geometry);
    this.#shadowMaterial = troopShadowMaterial(rig);
    this.shadow = new Mesh(new InstancedBufferGeometry(), this.#shadowMaterial);
    this.shadow.name = `troop shadows:${name}`;
    this.shadow.frustumCulled = false;
    this.shadow.castShadow = true;
    // Only the sun's shadow looks at this layer.
    this.shadow.layers.set(LAYER_SHADOW);
    this.shadow.visible = false;
    this.#resize(64);
  }

  begin(): void {
    this.count = 0;
  }

  write(actor: Actor, rowA: number, rowB: number, blend: number, colour: Color): void {
    if (this.count >= this.#capacity) this.#resize(this.#capacity * 2);
    const i = this.count++;
    let x = actor.x;
    let z = actor.z;
    let across = actor.scale;
    let upward = actor.scale * actor.squash;
    if (actor.death === null && actor.flinch > 0.005) {
      // Elastic squash-and-recoil pulse when struck.
      const pulse = Math.sin(actor.flinch * Math.PI);
      across *= 1 + pulse * 0.08;
      upward *= 1 - pulse * 0.11;
      const push = pulse * 0.085 * actor.scale;
      x -= Math.sin(actor.yaw) * push;
      z -= Math.cos(actor.yaw) * push;
    }
    this.#place.setXYZW(i, x, actor.y, z, actor.yaw);
    // The blend rides in the fraction of the second row's number, so that
    // everything a soldier needs fits in three attributes. A hit's flash and
    // a veil share one number: the flash above zero, the veil below it, and
    // the flash wins while it lasts. A phantom has no veil: below zero is how
    // far it has thinned, and that wins over a flash.
    const below = this.spectral ? actor.gone : actor.veil;
    const shown = this.spectral ? below <= 0.01 : actor.flash > 0.01;
    this.#anim.setXYZW(
      i,
      rowA,
      rowB + Math.min(0.998, Math.max(0, blend)),
      shown ? actor.flash : -below,
      across,
    );
    this.#look.setXYZW(i, colour.r, colour.g, colour.b, upward);
    this.#tilt.setXY(i, actor.roll, actor.pitch);
  }

  end(): void {
    const geometry = this.mesh.geometry as InstancedBufferGeometry;
    geometry.instanceCount = this.count;
    (this.shadow.geometry as InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    // A phantom casts no shadow.
    this.shadow.visible = this.count > 0 && !this.spectral;
    if (this.count === 0) return;
    this.#instanceBuffer.needsUpdate = true;
  }

  /**
   * Draws one soldier too small to see in the next picture, when none of this
   * kind stands, so that the graphics card has its programs ready before the
   * first one comes. The next frame puts it away again.
   */
  prime(): void {
    if (this.count > 0) return;
    this.#place.setXYZW(0, 0, -1000, 0, 0);
    this.#anim.setXYZW(0, 0, 0, 0, 1e-6);
    this.#look.setXYZW(0, 0, 0, 0, 1e-6);
    this.#tilt.setXY(0, 0, 0);
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = 1;
    (this.shadow.geometry as InstancedBufferGeometry).instanceCount = 1;
    this.mesh.visible = true;
    this.shadow.visible = !this.spectral;
    this.#instanceBuffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    detachShared(this.mesh.geometry, this.rig.geometry);
    this.mesh.geometry.dispose();
    this.#material.dispose();
    this.shadow.removeFromParent();
    detachShared(this.shadow.geometry, this.#shadowShape);
    this.shadow.geometry.dispose();
    this.#shadowShape.dispose();
    this.#shadowMaterial.dispose();
    if (!this.#ownsRig) return;
    this.rig.geometry.dispose();
    this.rig.poses.dispose();
    this.rig.map?.dispose();
  }

  /** Makes room for more troops of this kind. */
  #resize(capacity: number): void {
    const geometry = new InstancedBufferGeometry();
    const shape = this.rig.geometry;
    for (const name of Object.keys(shape.attributes)) {
      const part = shape.getAttribute(name);
      geometry.setAttribute(name, part);
    }
    geometry.setIndex(shape.getIndex());
    const values = new Float32Array(capacity * TROOP_INSTANCE_STRIDE);
    if (this.#capacity > 0) values.set(this.#instanceBuffer.array);
    const interleaved = new InstancedInterleavedBuffer(values, TROOP_INSTANCE_STRIDE);
    interleaved.setUsage(DynamicDrawUsage);
    this.#instanceBuffer = interleaved;
    this.#place = new InterleavedBufferAttribute(interleaved, 4, 0);
    this.#anim = new InterleavedBufferAttribute(interleaved, 4, 4);
    this.#look = new InterleavedBufferAttribute(interleaved, 4, 8);
    this.#tilt = new InterleavedBufferAttribute(interleaved, 2, 12);
    // The boxes that cast the shadows read the very same numbers for each soldier.
    const boxes = new InstancedBufferGeometry();
    boxes.setAttribute('position', this.#shadowShape.getAttribute('position'));
    boxes.setAttribute('skin', this.#shadowShape.getAttribute('skin'));
    boxes.setIndex(this.#shadowShape.getIndex());
    for (const each of [geometry, boxes]) {
      each.setAttribute('troopPlace', this.#place);
      each.setAttribute('troopAnim', this.#anim);
      each.setAttribute('troopLook', this.#look);
      each.setAttribute('troopTilt', this.#tilt);
      each.instanceCount = this.count;
    }
    const old = this.mesh.geometry;
    this.mesh.geometry = geometry;
    // Detach shared rig attributes before disposing so we never free rig.geometry buffers.
    detachShared(old, shape);
    old.dispose();
    const oldBoxes = this.shadow.geometry;
    this.shadow.geometry = boxes;
    detachShared(oldBoxes, this.#shadowShape);
    oldBoxes.dispose();
    this.#capacity = capacity;
  }
}

/** Removes attributes and index shared with `source` before disposing a wrapper geometry. */
function detachShared(wrapper: BufferGeometry, source: BufferGeometry): void {
  for (const name of Object.keys(source.attributes)) {
    if (wrapper.getAttribute(name) === source.getAttribute(name)) {
      wrapper.deleteAttribute(name);
    }
  }
  if (wrapper.getIndex() === source.getIndex()) {
    wrapper.setIndex(null);
  }
}

/** A soldier's own numbers, and the two things the graphics card works out from them. */
interface TroopPose {
  readonly anim: Vec4Node;
  readonly look: Vec4Node;
  /** Where a point of the soldier ends up in the world, bent into its pose. */
  readonly position: Vec3Node;
  /** Turns a direction on the soldier's rest shape the way its pose and facing turn it. */
  readonly turn: (direction: Vec3Node) => Vec3Node;
}

/**
 * Bends each soldier into its pose on the graphics card. The troop itself and
 * the boxes that cast its shadow both use this, so they move as one.
 */
function troopPose(rig: Rig): TroopPose {
  const place: Vec4Node = attribute('troopPlace', 'vec4');
  const anim: Vec4Node = attribute('troopAnim', 'vec4');
  const look: Vec4Node = attribute('troopLook', 'vec4');
  const tilt: Vec2Node = attribute('troopTilt', 'vec2');
  const skin: Vec4Node = attribute('skin', 'vec4');

  // The two poses the soldier stands between. The second row's number carries
  // the blend in its fraction.
  const rowA: FloatNode = anim.x;
  const rowB: FloatNode = floor(anim.y);
  const blend: FloatNode = fract(anim.y);
  // How large the soldier is drawn: across, and upward.
  const across: FloatNode = anim.w;
  const upward: FloatNode = look.w;

  // One row of a bone's matrix in one pose: three numbers of turn and one of shift.
  const read = (bone: FloatNode, row: FloatNode, line: number): Vec4Node =>
    textureLoad(rig.poses, ivec2(int(bone.add(0.5)).mul(3).add(line), int(row.add(0.5))));
  // The same row, part-way between the two poses.
  const between = (bone: FloatNode, line: number): Vec4Node =>
    mix(read(bone, rowA, line), read(bone, rowB, line), blend);
  const line = (index: number): Vec4Node => {
    const first = between(skin.x, index);
    if (rig.influences === 1) return first;
    return first.mul(skin.z).add(between(skin.y, index).mul(skin.w));
  };
  const m0 = line(0);
  const m1 = line(1);
  const m2 = line(2);

  const rest: Vec3Node = positionGeometry;
  const posed = vec3(
    dot(m0.xyz, rest).add(m0.w).mul(across),
    dot(m1.xyz, rest).add(m1.w).mul(upward),
    dot(m2.xyz, rest).add(m2.w).mul(across),
  );

  // Subtle roll (Z) & forward pitch (X) banking for air units (exact identity at 0,0 for ground).
  const cr = cos(tilt.x);
  const sr = sin(tilt.x);
  const cp = cos(tilt.y);
  const sp = sin(tilt.y);
  const pivotY = uniform(rig.height * 0.45).mul(upward);
  const bankDir = (v: Vec3Node): Vec3Node => {
    const rx = v.x.mul(cr).sub(v.y.mul(sr));
    const ry = v.x.mul(sr).add(v.y.mul(cr));
    const py = ry.mul(cp).sub(v.z.mul(sp));
    const pz = ry.mul(sp).add(v.z.mul(cp));
    return vec3(rx, py, pz);
  };
  const banked = bankDir(vec3(posed.x, posed.y.sub(pivotY), posed.z)).add(vec3(0, pivotY, 0));

  // Then the whole soldier is turned to face its way and put in its place.
  const c = cos(place.w);
  const s = sin(place.w);
  const spin = (v: Vec3Node): Vec3Node =>
    vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  return {
    anim,
    look,
    position: spin(banked).add(place.xyz),
    turn: (direction) =>
      spin(bankDir(vec3(dot(m0.xyz, direction), dot(m1.xyz, direction), dot(m2.xyz, direction)))),
  };
}

/**
 * The material of the boxes that cast a troop's shadow. They are drawn into
 * the sun's shadow only, so all that matters is where their points are.
 */
function troopShadowMaterial(rig: Rig): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial();
  material.positionNode = troopPose(rig).position;
  // Whichever way a box's side faces, it stops the light.
  material.side = DoubleSide;
  return material;
}

/** The material of the troops themselves. */
function troopMaterial(
  rig: Rig,
  atmosphere: Atmosphere,
  simplified = false,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const pose = troopPose(rig);
  const anim = pose.anim;
  const look = pose.look;
  const tint: Vec3Node =
    rig.map !== undefined ? texture(rig.map, uv()).rgb.mul(0.92) : attribute('color', 'vec3');
  const paint: Vec3Node = attribute('paint', 'vec3');

  material.positionNode = pose.position;
  const outward = varying(pose.turn(normalGeometry));
  const worldNormal = normalize(outward);
  const viewNormal = normalize(transformNormalByViewMatrix(worldNormal, cameraViewMatrix));
  material.normalNode = viewNormal;

  // A troop's shadow is cast by boxes that stand in for it (see
  // shadow-shape.ts), and its own skin lies just inside them. Asked at the
  // skin, it would find itself in its own shade and go dark. So it asks from a
  // little nearer the sun, clear of its own boxes: a wall or a tree still
  // shades it, and it never shades itself.
  // The height is handed to the card as a number it reads, not written into
  // its program, so troops of every height share one program.
  const clear = varying(anim.w).mul(uniform(rig.height * CLEAR_OF_ITSELF));
  material.receivedShadowPositionNode = positionWorld.add(atmosphere.sunDirection.mul(clear));

  // The fragment stage needs these from each soldier, so they ride along.
  const team = varying(look.xyz);
  const flash = varying(max(anim.z, 0));
  const veil = varying(max(anim.z.negate(), 0));
  // Cloth in the owner's colour is modelled in grey: its light and dark shade the colour.
  const shade = max(tint.r, max(tint.g, tint.b));
  let colour: Vec3Node = mix(tint, team.mul(shade), paint.x);
  colour = mix(colour, vec3(1.0, 0.95, 0.85), flash.mul(0.55));
  // Under a veil a troop is shrouded in its pale lilac mist, so its owner sees it is hidden.
  colour = mix(colour, vec3(0.74, 0.72, 0.84), veil.mul(0.55));
  material.colorNode = colour;
  material.roughnessNode = mix(float(rig.map !== undefined ? 0.76 : 0.82), float(0.45), paint.z);
  material.metalnessNode = paint.z;

  let emissive = tint.mul(paint.y).mul(atmosphere.glow).mul(1.6);
  // Biome-adaptive ground-bounce light (0 extra draw calls): integrates troops, flyers, and
  // Paragons physically with volcanic magma, glacial snowfields, and sun-baked desert sand.
  const underBias = smoothstep(-0.35, 0.35, worldNormal.y).oneMinus();
  const biomeBounce = vec3(1.05, 0.34, 0.08)
    .mul(PALETTE_UNIFORMS.calderaGlow)
    .mul(0.24)
    .add(vec3(0.68, 0.86, 1.0).mul(PALETTE_UNIFORMS.snowCap).mul(0.16))
    .add(vec3(0.96, 0.76, 0.44).mul(PALETTE_UNIFORMS.desertSheen).mul(0.15))
    .mul(underBias);
  emissive = emissive.add(biomeBounce);
  if (!simplified) {
    // Crisp Fresnel rim light separates troop silhouettes cleanly against grass and stone.
    const fresnel = pow(
      max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), 1e-5),
      float(2.8),
    );
    const upBias = smoothstep(-0.2, 0.7, worldNormal.y).mul(0.65).add(0.35);
    const rim = mix(atmosphere.horizon.rgb, atmosphere.sunColour.rgb, 0.35)
      .mul(fresnel)
      .mul(upBias)
      .mul(0.24);
    emissive = emissive.add(rim);
  }

  material.emissiveNode = emissive.add(vec3(1.0, 0.8, 0.5).mul(flash.mul(0.3)));
  return material;
}

/**
 * The material of phantoms: the troop's own shape in a cold, see-through
 * spectral light. It is clearest at its outline, thins toward the feet, and a
 * slow shimmer runs up it. It is lit a little by the sky, so its shape still
 * reads, but nothing shades it. It thins away as the soldier's number below
 * zero grows, and flashes pale when struck.
 */
function phantomMaterial(rig: Rig, atmosphere: Atmosphere): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const pose = troopPose(rig);
  const anim = pose.anim;
  material.positionNode = pose.position;
  const outward = varying(pose.turn(normalGeometry));
  const facing = transformNormalByViewMatrix(normalize(outward), cameraViewMatrix);
  material.normalNode = facing;
  material.transparent = true;
  // Its own limbs show through each other, as light does, and it never hides
  // what is behind it from the passes that read depth.
  material.depthWrite = false;

  const flash = varying(max(anim.z, 0));
  const gone = varying(max(anim.z.negate(), 0));
  const team = varying(pose.look.xyz);
  // How far up the soldier a point is, from its rest shape: 0 at the feet, 1 at the head.
  const up = varying(positionGeometry.y.div(uniform(rig.height)));
  // Brightest where it turns away from the eye: its outline.
  const rim = pow(
    max(abs(dot(normalize(facing), positionViewDirection)).oneMinus(), 1e-5),
    float(2.2),
  );
  const shimmer = sin(up.mul(11).sub(atmosphere.time.mul(2.6)))
    .mul(0.5)
    .add(0.5);
  const spectral = vec3(PHANTOM_RGB.r, PHANTOM_RGB.g, PHANTOM_RGB.b);

  // A breath of its Warden's colour, so a player still sees whose it is.
  material.colorNode = mix(spectral, team, 0.22).mul(0.55);
  material.roughnessNode = float(1);
  material.metalnessNode = float(0);
  material.emissiveNode = spectral
    .mul(rim.mul(1.1).add(shimmer.mul(0.12)).add(0.22))
    .add(vec3(1, 1, 1).mul(flash.mul(0.5)));
  const feet = smoothstep(0, 0.4, up).mul(0.75).add(0.25);
  material.opacityNode = rim
    .mul(0.5)
    .add(shimmer.mul(0.08))
    .add(0.3)
    .mul(feet)
    .mul(gone.oneMinus());
  return material;
}

const DISC_QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const DISC_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);
const CONTACT_SHADOW_Y = 0.025;

/**
 * Soft dark contact shadow discs lying on the ground under every living troop.
 * Drawn in a single instanced command so units feel grounded on every quality tier.
 */
class ContactShadows {
  readonly mesh: Mesh;
  readonly #material: MeshBasicNodeMaterial;
  #capacity = 0;
  #count = 0;
  #place!: InstancedBufferAttribute;

  constructor() {
    const material = new MeshBasicNodeMaterial();
    const place: Vec4Node = attribute('shadowPlace', 'vec4');
    const corner = positionGeometry.xz;
    material.positionNode = vec3(
      place.x.add(corner.x.mul(place.z)),
      float(CONTACT_SHADOW_Y),
      place.y.add(corner.y.mul(place.z)),
    );
    const falloff = pow(max(smoothstep(0.08, 1, length(corner)).oneMinus(), 1e-5), float(1.7));
    material.colorNode = vec3(0.05, 0.06, 0.09);
    material.opacityNode = falloff.mul(place.w);
    material.transparent = true;
    material.depthWrite = false;
    material.blending = NormalBlending;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -1;
    this.#material = material;

    this.mesh = new Mesh(new InstancedBufferGeometry(), material);
    this.mesh.name = 'troop contact shadows';
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.#resize(64);
  }

  begin(): void {
    this.#count = 0;
  }

  write(x: number, z: number, radius: number, alpha: number): void {
    if (alpha <= 0.01) return;
    if (this.#count >= this.#capacity) this.#resize(this.#capacity * 2);
    this.#place.setXYZW(this.#count++, x, z, radius, alpha);
  }

  end(): void {
    const geometry = this.mesh.geometry as InstancedBufferGeometry;
    geometry.instanceCount = this.#count;
    this.mesh.visible = this.#count > 0;
    if (this.#count > 0) this.#place.needsUpdate = true;
  }

  prime(): void {
    if (this.#count > 0) return;
    this.#place.setXYZW(0, 0, -1000, 1e-6, 0);
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = 1;
    this.mesh.visible = true;
    this.#place.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.#material.dispose();
  }

  #resize(capacity: number): void {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(DISC_QUAD, 3));
    geometry.setIndex(new BufferAttribute(DISC_INDEX, 1));
    const values = new Float32Array(capacity * 4);
    if (this.#capacity > 0) values.set(this.#place.array);
    this.#place = new InstancedBufferAttribute(values, 4);
    this.#place.setUsage(DynamicDrawUsage);
    geometry.setAttribute('shadowPlace', this.#place);
    geometry.instanceCount = this.#count;
    const old = this.mesh.geometry;
    this.mesh.geometry = geometry;
    old.dispose();
    this.#capacity = capacity;
  }
}

export class Crowd {
  readonly group = new Group();

  readonly #data: DataIndex;
  readonly #atmosphere: Atmosphere;
  readonly #models: ModelLibrary;
  readonly #island: number;
  readonly #kinds = new Map<string, Kind>();
  readonly #standInRigs = new Map<string, Rig>();
  readonly #actors = new Map<number, Actor>();
  /** Units that have just come down in a comet, and should rise from a crouch. */
  readonly #landed = new Set<number>();
  /** The world as last seen, for looking up the way home when a raid ends. */
  #world: WorldView | null = null;
  /**
   * The island's Garrison Halls, its ground and the way to each hall's door.
   * They are worked out when first asked for, and again after any step of the
   * simulation.
   */
  #halls: Hall[] = [];
  #ground: Ground | null = null;
  readonly #ways = new Map<number, WayToDoor | null>();
  #lookedUpAt = -1;
  /** Which hall each garrison troop came out of, by the unit's id. */
  readonly #cameFrom = new Map<number, number>();
  /** Custom 3D Crest Skin cloth/crest colour overrides keyed by owner -> unit type. */
  readonly #skinTints = new Map<number, Map<string, Color>>();
  /** Scratch buffers reused every frame to avoid per-actor allocations. */
  readonly #veils: ZoneView[] = [];
  readonly #rowsOut: [number, number, number] = [0, 0, 0];
  readonly #contactShadows: ContactShadows | null;
  readonly #software: boolean;
  #gaitOut: GaitChoice | null = null;
  #frame = 0;
  #time = 0;
  #reducedMotion = false;
  #occlusion = false;
  readonly #requestedLazyRigs = new Set<string>();
  readonly #pendingHotSwapTypes = new Set<string>();
  #disposed = false;

  constructor(
    data: DataIndex,
    atmosphere: Atmosphere,
    models: ModelLibrary,
    island: number,
    software = false,
  ) {
    this.#data = data;
    this.#atmosphere = atmosphere;
    this.#models = models;
    this.#island = island;
    this.#software = software;
    this.#contactShadows = software ? null : new ContactShadows();
    this.group.name = 'troops';
    if (this.#contactShadows !== null) this.group.add(this.#contactShadows.mesh);
  }

  /** Dampens buoyant flyer bobbing and banking when Reduced Motion is active. */
  setReducedMotion(reduced: boolean): void {
    this.#reducedMotion = reduced;
  }

  /** Overrides a Paragon's 3D crest/cloth tint for an equipped Mastery skin (null clears). */
  setSkinTint(owner: number, type: string, hex: number | null): void {
    let byType = this.#skinTints.get(owner);
    if (hex === null) {
      if (byType === undefined) return;
      byType.delete(type);
      if (byType.size === 0) this.#skinTints.delete(owner);
      return;
    }
    if (byType === undefined) {
      byType = new Map<string, Color>();
      this.#skinTints.set(owner, byType);
    }
    byType.set(type, clothColour(hex));
  }

  /**
   * Whether troops take part in the first cheap pass that finds creases and
   * corners (see layers.ts). It gives them a little soft shading where arm
   * meets body, and costs drawing every troop one more time. Only the Ultra
   * preset asks for it.
   */
  set occlusion(on: boolean) {
    this.#occlusion = on;
    for (const kind of this.#kinds.values()) kind.mesh.layers.set(this.#layerOf(kind));
  }

  /** How many troops are being drawn, the fallen included. */
  get count(): number {
    return this.#actors.size;
  }

  /**
   * Plays a Paragon's bespoke ability animation clip (such as Orrin Vale's
   * `boulderHurl`, `groundSlam`, or `titanform`, or a procedural hero's `cast0..2`).
   * Returns true if a matching clip was started.
   */
  playPower(
    unitId: number,
    power: string,
    slot: 0 | 1 | 2 = 0,
    aim?: { readonly x: number; readonly z: number } | null,
  ): boolean {
    const actor = this.#actors.get(unitId);
    if (actor?.death !== null) return false;
    const clips = actor.kind.rig.clips;
    const orrinFallback = actor.type === 'orrinVale' ? ORRIN_SLOT_CLIPS[slot] : undefined;
    const clip =
      clips.get(power) ??
      (orrinFallback === undefined ? undefined : clips.get(orrinFallback)) ??
      clips.get(`cast${slot}`);
    if (clip === undefined) return false;
    if (aim !== null && aim !== undefined) {
      const dx = aim.x - actor.x;
      const dz = aim.z - actor.z;
      if (dx * dx + dz * dz > 1e-4) turnToward(actor, Math.atan2(dx, dz), 1);
    }
    const powerDef = this.#data
      .paragon(actor.type)
      ?.powers.find((entry) => entry.id === power || entry.slot === slot);
    const windup = (powerDef?.windupMs ?? 0) / 1000;
    const rate =
      clip.hit > 0 && windup > 0.05 ? Math.min(2.2, Math.max(0.55, clip.hit / windup)) : 1;
    this.#play(actor, clip, rate);
    actor.rateAfter = 1;
    actor.casting = true;
    return true;
  }

  /**
   * Readies the graphics card's programs for troops before any come. Troops
   * of one make share their programs, so one kind of each make, and its
   * phantoms, is drawn too small to see in the next picture: whichever troop
   * comes first, its programs are ready, and the picture does not stop to
   * make them. Call it after `sync`. The next frame puts them away again.
   */
  prime(): void {
    this.#contactShadows?.prime();
    const makes = new Set<string>();
    for (const def of [...this.#data.data.units, ...this.#data.data.paragons]) {
      const loaded = this.#models.rig(def.id);
      const make = loaded === null ? 'stand-in' : rigMake(loaded);
      for (const spectral of [false, true]) {
        const key = spectral ? `${make}${PHANTOM_KEY}` : make;
        if (makes.has(key)) continue;
        makes.add(key);
        this.#kind(def.id, spectral, false)?.prime();
      }
    }
  }

  /** Remembers where every unit stands. Call just before each simulation step. */
  capture(world: WorldView): void {
    this.#world = world;
    for (const unit of world.units) {
      const actor = this.#actors.get(unit.id);
      if (actor?.death !== null) continue;
      actor.fromX = toFloat(unit.pos.x);
      actor.fromZ = toFloat(unit.pos.y);
      actor.fromH = toFloat(unit.height);
    }
  }

  onEvent(event: SimEvent): void {
    switch (event.type) {
      case 'squadLanded':
        if (event.island === this.#island) for (const id of event.units) this.#landed.add(id);
        break;
      case 'garrisonSallied':
        if (event.island !== this.#island) break;
        for (const id of event.units) this.#cameFrom.set(id, event.structure);
        break;
      case 'paragonPowerUsed': {
        if (event.island !== this.#island) break;
        const aim = event.at === null ? null : { x: toFloat(event.at.x), z: toFloat(event.at.y) };
        this.playPower(event.unit, event.power, event.slot, aim);
        break;
      }
      case 'unitAttacked': {
        const actor = this.#actors.get(event.unit);
        if (actor?.death !== null) break;
        const clip = actor.kind.clips.attack;
        // The blow in the clip must land when the simulation's does.
        const windup = Math.max(0.05, actor.kind.windup);
        const rate = clip.hit > 0 ? clip.hit / windup : clip.seconds / windup;
        this.#play(actor, clip, rate);
        const after = Math.max(0.15, actor.kind.cooldown - windup - FADE_SECONDS);
        actor.rateAfter = Math.max(rate, (clip.seconds - clip.hit) / after);
        break;
      }
      case 'unitCrossedWall': {
        const actor = this.#actors.get(event.unit);
        if (actor?.death !== null) break;
        const clips = actor.kind.clips;
        if (event.way === 'leap') {
          // A troop with no leap of its own flails through the air like anything thrown.
          if (clips.leap === null) break;
          const flight = (event.landTick - event.tick) / TICKS_PER_SECOND;
          this.#play(actor, clips.leap, leapRate(clips.leap, flight));
          // Once down, the crouch plays out at its own pace.
          actor.rateAfter = 1;
        } else {
          // It is on the far side at once, so it is not drawn sliding through the wall.
          actor.fromX = toFloat(event.to.x);
          actor.fromZ = toFloat(event.to.y);
          if (clips.blink !== null) this.#play(actor, clips.blink, 1);
        }
        break;
      }
      case 'unitDamaged': {
        const actor = this.#actors.get(event.unit);
        if (actor !== undefined) {
          actor.flash = 1;
          actor.flinch = Math.min(1, actor.flinch + 0.78);
        }
        break;
      }
      case 'unitDied': {
        const actor = this.#actors.get(event.unit);
        if (actor?.death !== null) break;
        actor.death = event.cause;
        actor.deadFor = 0;
        actor.casting = false;
        actor.flinch = 0;
        // It carries on from where it was drawn, at the speed it had.
        actor.vx = (actor.toX - actor.fromX) * TICKS_PER_SECOND;
        actor.vz = (actor.toZ - actor.fromZ) * TICKS_PER_SECOND;
        actor.vy = Math.min(0, (actor.toH - actor.fromH) * TICKS_PER_SECOND);
        if (event.cause === 'faded') {
          // A phantom whose time is up stands where it is and thins away.
          this.#play(actor, actor.kind.clips.idle, 1);
        } else if (event.cause === 'slain' || event.cause === 'crushed') {
          this.#play(actor, actor.kind.clips.die, event.cause === 'crushed' ? 3 : 1);
        } else if (event.cause !== 'retreated' || !this.#setOffHome(actor)) {
          // Every troop leaves through the air, but a garrison troop that walks home.
          this.#play(actor, actor.kind.clips.airborne, 1);
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Brings every soldier in line with the world. `blend` runs from 0 (the
   * previous step) to 1 (the latest). `seconds` is the time since the last
   * frame.
   */
  sync(world: WorldView, blend: number, seconds: number): void {
    const frame = ++this.#frame;
    this.#time += Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    this.#world = world;
    if (this.#pendingHotSwapTypes.size > 0) this.#applyHotSwaps();
    const wind = this.#atmosphere.wind.value;
    for (const unit of world.units) {
      if (unit.island !== this.#island) continue;
      let actor = this.#actors.get(unit.id);
      if (actor === undefined) {
        const created = this.#create(unit);
        if (created === null) continue;
        actor = created;
        this.#actors.set(unit.id, actor);
      } else if (actor.death !== null) {
        // Back in the fight: a Paragon revived.
        actor.death = null;
        actor.home = null;
        actor.squash = 1;
        actor.scale = 1;
        actor.flinch = 0;
        actor.roll = 0;
        actor.pitch = 0;
        actor.casting = false;
        this.#play(actor, actor.kind.clips.idle, 1);
      }
      actor.seen = frame;
      actor.owner = unit.owner;
      // A Paragon in its giant form swells up, and shrinks back when it ends.
      const size = unit.formEndsTick > world.tick ? actor.kind.formScale : 1;
      actor.scale += (size - actor.scale) * Math.min(1, seconds * 5);
      actor.toX = toFloat(unit.pos.x);
      actor.toZ = toFloat(unit.pos.y);
      actor.toH = toFloat(unit.height);
      actor.x = actor.fromX + (actor.toX - actor.fromX) * blend;
      actor.z = actor.fromZ + (actor.toZ - actor.fromZ) * blend;
      actor.y = actor.fromH + (actor.toH - actor.fromH) * blend;

      // Models face north. A simulation angle of zero is east and turns toward north.
      turnToward(actor, Math.PI / 2 - angleToRadians(unit.facing), seconds * 14);

      if (actor.kind.flyer) {
        const bank = stepFlyerBanking(actor.bank, {
          yaw: actor.yaw,
          vx: (actor.toX - actor.fromX) * TICKS_PER_SECOND,
          vz: (actor.toZ - actor.fromZ) * TICKS_PER_SECOND,
          windX: wind.x,
          windZ: wind.y,
          windStrength: wind.z,
          time: this.#time,
          dt: seconds,
          seed: actor.id,
          reducedMotion: this.#reducedMotion,
        });
        actor.roll = bank.roll;
        actor.pitch = bank.pitch;
        actor.x += bank.swayX;
        actor.z += bank.swayZ;
        actor.y = Math.max(0.35, actor.y + bank.bobY);
      } else {
        actor.roll = 0;
        actor.pitch = 0;
      }

      this.#follow(actor, unit.state);
    }
    this.#landed.clear();

    // The veils on this island, each with whose troops it hides.
    const veils = this.#veils;
    veils.length = 0;
    for (const zone of world.zones) {
      if (zone.island === this.#island && VEILS.has(zone.ability) && zone.endTick > world.tick) {
        veils.push(zone);
      }
    }

    for (const kind of this.#kinds.values()) kind.begin();
    this.#contactShadows?.begin();
    for (const actor of this.#actors.values()) {
      if (actor.seen !== frame) {
        if (actor.death === null || !this.#afterDeath(actor, seconds)) {
          this.#actors.delete(actor.id);
          this.#cameFrom.delete(actor.id);
          continue;
        }
      }
      actor.flash = Math.max(0, actor.flash - seconds / FLASH_SECONDS);
      actor.flinch = Math.max(0, actor.flinch - seconds / FLINCH_SECONDS);
      const hidden =
        veils.length > 0 && actor.death === null && !actor.kind.spectral && veiledBy(actor, veils);
      const step = seconds / VEIL_SECONDS;
      actor.veil = hidden ? Math.min(1, actor.veil + step) : Math.max(0, actor.veil - step);
      if (actor.death === null) actor.gone = phantomComing(actor.gone, seconds);
      this.#advance(actor, seconds);
      this.#rows(actor);
      const custom =
        this.#skinTints.size > 0 ? this.#skinTints.get(actor.owner)?.get(actor.type) : undefined;
      const colour = custom ?? TEAM_RGB[actor.owner % TEAM_RGB.length] ?? TEAM_RGB[0];
      if (colour !== undefined) {
        actor.kind.write(actor, this.#rowsOut[0], this.#rowsOut[1], this.#rowsOut[2], colour);
      }
      if (this.#contactShadows !== null && !actor.kind.spectral && actor.y > -0.4) {
        // Soft ground contact disc that fades smoothly with height, veil, and death sink.
        const heightFade = Math.max(0, 1 - Math.max(0, actor.y) / 6.5);
        const deathFade =
          actor.death === null
            ? 1
            : actor.death === 'fell'
              ? 0
              : Math.max(0, 1 - Math.max(0, actor.deadFor - LIE_SECONDS * 0.6) / SINK_SECONDS);
        const alpha = 0.42 * heightFade * deathFade * (1 - actor.veil * 0.55);
        const radius =
          Math.max(0.32, actor.kind.radius * 1.45) *
          actor.scale *
          (1 + Math.max(0, actor.y) * 0.08);
        this.#contactShadows.write(actor.x, actor.z, radius, alpha);
      }
    }
    for (const kind of this.#kinds.values()) kind.end();
    this.#contactShadows?.end();
  }

  /** The nearest living soldier that a ray passes through. */
  pick(ray: Ray): { id: number; distance: number } | null {
    let best: { id: number; distance: number } | null = null;
    for (const actor of this.#actors.values()) {
      if (actor.death !== null) continue;
      const height = actor.kind.rig.height * actor.scale;
      const radius = Math.max(height * 0.5, actor.kind.radius * actor.scale * 1.3);
      const vx = actor.x - ray.origin.x;
      const vy = actor.y + height * 0.5 - ray.origin.y;
      const vz = actor.z - ray.origin.z;
      const along = vx * ray.direction.x + vy * ray.direction.y + vz * ray.direction.z;
      if (along < 0) continue;
      const apart = vx * vx + vy * vy + vz * vz - along * along;
      if (apart > radius * radius) continue;
      const distance = along - Math.sqrt(radius * radius - apart);
      if (best === null || distance < best.distance) best = { id: actor.id, distance };
    }
    return best;
  }

  /** The middle of a soldier, as drawn. Null if it is not on the island. */
  centreOf(id: number, out: Vector3): Vector3 | null {
    const actor = this.#actors.get(id);
    if (actor === undefined) return null;
    return out.set(actor.x, actor.y + actor.kind.rig.height * actor.scale * 0.55, actor.z);
  }

  /**
   * Whether a soldier can finish what it began: in the fight, on its feet, and
   * not thrown, stunned or falling. A power that is being wound up only takes
   * effect if its caster stays so.
   */
  steady(id: number): boolean {
    const actor = this.#actors.get(id);
    if (actor?.death !== null) return false;
    return actor.state !== 'airborne' && actor.state !== 'stunned' && actor.state !== 'falling';
  }

  /**
   * Whether a soldier still in the fight would walk home when the raid ends:
   * a garrison troop with a hall to go back into. Every other troop flies.
   */
  walksHome(id: number): boolean {
    const actor = this.#actors.get(id);
    return actor?.death === null && this.#hallOf(actor) !== null;
  }

  dispose(): void {
    this.#disposed = true;
    this.group.removeFromParent();
    this.#contactShadows?.dispose();
    for (const kind of this.#kinds.values()) kind.dispose();
    this.#kinds.clear();
    for (const rig of this.#standInRigs.values()) {
      rig.geometry.dispose();
      rig.poses.dispose();
    }
    this.#standInRigs.clear();
    this.#requestedLazyRigs.clear();
    this.#pendingHotSwapTypes.clear();
    this.#actors.clear();
    this.#cameFrom.clear();
    this.#veils.length = 0;
    this.#world = null;
    this.#halls = [];
    this.#ground = null;
    this.#ways.clear();
  }

  #create(unit: UnitView): Actor | null {
    const kind = this.#kind(unit.type, unit.kind === 'phantom');
    if (kind === null) return null;
    const x = toFloat(unit.pos.x);
    const z = toFloat(unit.pos.y);
    const h = toFloat(unit.height);
    const yaw = Math.PI / 2 - angleToRadians(unit.facing);
    const clip = this.#landed.has(unit.id) ? kind.clips.land : kind.clips.idle;
    return {
      id: unit.id,
      type: unit.type,
      kind,
      owner: unit.owner,
      fromX: x,
      fromZ: z,
      fromH: h,
      toX: x,
      toZ: z,
      toH: h,
      x,
      y: h,
      z,
      yaw,
      roll: 0,
      pitch: 0,
      bank: createFlyerBankState(yaw),
      state: unit.state,
      clip,
      at: 0,
      rate: 1,
      rateAfter: 1,
      fadeRow: clip.start,
      fade: 1,
      flash: 0,
      flinch: 0,
      casting: false,
      veil: 0,
      gone: kind.spectral ? 1 : 0,
      squash: 1,
      scale: 1,
      death: null,
      deadFor: 0,
      defender: unit.kind === 'defender',
      home: null,
      route: [],
      leg: 0,
      pace: 0,
      homeFromY: 0,
      homeWay: 0,
      homeLeft: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      seen: 0,
    };
  }

  /** The kind a unit is drawn as: its troop's own, or the phantoms' copy of it. */
  #kind(type: string, spectral: boolean, requestLazy = true): Kind | null {
    const key = spectral ? `${type}${PHANTOM_KEY}` : type;
    let kind = this.#kinds.get(key);
    if (kind !== undefined) {
      if (requestLazy && this.#models.rig(type) === null) this.#tryLazyRig(type);
      return kind;
    }
    const def = this.#data.unit(type) ?? this.#data.paragon(type);
    if (def === undefined) return null;
    const loaded = this.#models.rig(type);
    let rig: Rig;
    if (loaded !== null) {
      rig = loaded;
    } else {
      if (requestLazy) this.#tryLazyRig(type);
      let cached = this.#standInRigs.get(type);
      if (cached === undefined) {
        cached = buildStandInRig({
          ...(TROOP_LOOKS[type] ?? DEFAULT_TROOP_LOOK),
          height: def.heightMilli / 1000,
        });
        this.#standInRigs.set(type, cached);
      }
      rig = cached;
    }
    const flyer = 'layer' in def && def.layer === 'air';
    kind = new Kind(
      key,
      rig,
      false,
      {
        radius: def.radiusMilli / 1000,
        // A unit with no attack, such as a healer, never plays the attack clip.
        windup: (def.attack?.windupMs ?? 500) / 1000,
        cooldown: (def.attack?.cooldownMs ?? 1000) / 1000,
        speed: def.speedMilliPerSec / 1000,
        formScale: this.#formScale(type),
        flyer,
        spectral,
      },
      this.#atmosphere,
      this.#software,
    );
    this.#kinds.set(key, kind);
    kind.mesh.layers.set(this.#layerOf(kind));
    this.group.add(kind.mesh, kind.shadow);
    return kind;
  }

  /** Requests an on-demand lazy Paragon GLB rig once and queues a live hot-swap when loaded. */
  #tryLazyRig(type: string): void {
    if (this.#requestedLazyRigs.has(type)) return;
    this.#requestedLazyRigs.add(type);
    const loader = (this.#models as Partial<StreamingModelLibrary>).loadRigOnDemand;
    if (typeof loader !== 'function') return;
    void loader.call(this.#models, type).then(
      (rig) => {
        if (this.#disposed || rig === null) return;
        this.#pendingHotSwapTypes.add(type);
      },
      () => undefined,
    );
  }

  /** Replaces stand-in Kinds with freshly streamed GLB rigs and re-binds live actors cleanly. */
  #applyHotSwaps(): void {
    const ready = [...this.#pendingHotSwapTypes];
    this.#pendingHotSwapTypes.clear();
    for (const type of ready) {
      if (this.#models.rig(type) === null) continue;
      for (const spectral of [false, true]) {
        const key = spectral ? `${type}${PHANTOM_KEY}` : type;
        const oldKind = this.#kinds.get(key);
        if (oldKind === undefined) continue;
        this.#kinds.delete(key);
        oldKind.dispose();
        const nextKind = this.#kind(type, spectral, false);
        if (nextKind === null) continue;
        for (const actor of this.#actors.values()) {
          if (actor.kind !== oldKind) continue;
          actor.kind = nextKind;
          const clip = nextKind.clips.idle;
          actor.clip = clip;
          actor.at = 0;
          actor.fadeRow = clip.start;
          actor.fade = 1;
          actor.casting = false;
        }
      }
    }
  }

  /**
   * The layer a kind is drawn on. Phantoms are see-through, so they stay out
   * of the first pass that finds creases, as glows do.
   */
  #layerOf(kind: Kind): number {
    return this.#occlusion && !kind.spectral ? LAYER_SOLID : LAYER_FINE;
  }

  /**
   * Looks up where the island's Garrison Halls stand, if the simulation has
   * moved on since the last look. A fallen hall counts: its troops still go
   * back to it.
   */
  #lookUp(): WorldView | null {
    const world = this.#world;
    if (world === null || world.tick === this.#lookedUpAt) return world;
    this.#lookedUpAt = world.tick;
    this.#halls = [];
    this.#ground = null;
    this.#ways.clear();
    for (const structure of world.structures) {
      if (structure.island !== this.#island) continue;
      const def = this.#data.structure(structure.type);
      if (def?.role !== 'holdsGarrison') continue;
      this.#halls.push(hallAt(structure.id, structure.tile, structure.facing, def.footprint));
    }
    return world;
  }

  /** The hall a garrison troop goes back into: the one it came out of, or else the nearest. */
  #hallOf(actor: Actor): Hall | null {
    if (!actor.defender) return null;
    this.#lookUp();
    const cameFrom = this.#cameFrom.get(actor.id);
    let best: Hall | null = null;
    let nearest = Infinity;
    for (const hall of this.#halls) {
      if (hall.id === cameFrom) return hall;
      const apart = Math.hypot(hall.x - actor.x, hall.z - actor.z);
      if (apart < nearest) {
        nearest = apart;
        best = hall;
      }
    }
    return best;
  }

  /**
   * The way to a hall's door round everything that stands on the island.
   * Null when the door is built in. One look serves every troop of the hall.
   */
  #wayTo(hall: Hall): WayToDoor | null {
    const world = this.#lookUp();
    if (world === null) return null;
    const known = this.#ways.get(hall.id);
    if (known !== undefined) return known;
    if (this.#ground === null) {
      const island = world.islands.find((one) => one.id === this.#island);
      if (island === undefined) return null;
      // What the simulation makes the island's own side walk round: every
      // standing structure but a trap, and but a gate, which lets them through.
      const plots: Plot[] = [];
      for (const structure of world.structures) {
        if (structure.island !== this.#island || structure.state === 'destroyed') continue;
        const def = this.#data.structure(structure.type);
        if (def === undefined || def.category === 'trap' || def.passableByOwner === true) continue;
        const size = footprintOf(def, structure.facing);
        plots.push({
          x: structure.tile.tx,
          z: structure.tile.ty,
          width: size.w,
          depth: size.h,
        });
      }
      this.#ground = groundOf(
        island.sizeTiles,
        toFloat(island.centre.x),
        toFloat(island.centre.y),
        toFloat(island.rimRadius),
        plots,
      );
    }
    const way = wayToDoor(this.#ground, hall);
    this.#ways.set(hall.id, way);
    return way;
  }

  /**
   * Starts a garrison troop on its walk home. Returns false for any other
   * troop, and for one with no hall to go to.
   */
  #setOffHome(actor: Actor): boolean {
    const hall = this.#hallOf(actor);
    if (hall === null) return false;
    actor.home = hall;
    // Each troop has its own share of the doorway and its own idea of a good
    // pace, from its id, so that a squad does not go in as one.
    const whim = (actor.id * 0.618034) % 1;
    actor.route = routeHome(hall, actor.x, actor.z, this.#wayTo(hall), whim * 2 - 1);
    actor.leg = 0;
    actor.homeFromY = actor.y;
    actor.homeWay = wayAlong(actor.route, actor.x, actor.z);
    actor.homeLeft = actor.homeWay;
    // Near troops stroll in and are home first. Far ones run, so that all
    // are home in good time.
    const speed = actor.kind.speed;
    const allowed = Math.min(HOME_SECONDS, 1.2 + actor.homeWay * 0.2) * (0.9 + whim * 0.2);
    actor.pace = Math.min(
      speed * HOME_FASTEST,
      Math.max(speed * HOME_SLOWEST, actor.homeWay / allowed),
    );
    const natural = actor.kind.rig.height * 1.67;
    this.#play(actor, actor.kind.clips.walk, Math.min(2.4, Math.max(0.6, actor.pace / natural)));
    return true;
  }

  /**
   * Walks a garrison troop home: round its hall to the doorstep and in. It
   * grows smaller as it goes in, so that nothing shows through the roof.
   * Returns false once it is inside.
   */
  #goHome(actor: Actor, hall: Hall, seconds: number): boolean {
    let stride = actor.pace * seconds;
    while (stride > 0) {
      const next = actor.route[actor.leg];
      if (next === undefined) break;
      const dx = next.x - actor.x;
      const dz = next.z - actor.z;
      const apart = Math.hypot(dx, dz);
      if (apart > 1e-6) turnToward(actor, Math.atan2(dx, dz), seconds * 10);
      if (apart > stride) {
        actor.x += (dx / apart) * stride;
        actor.z += (dz / apart) * stride;
        actor.homeLeft -= stride;
        break;
      }
      actor.x = next.x;
      actor.z = next.z;
      actor.homeLeft -= apart;
      stride -= apart;
      actor.leg += 1;
    }
    // One that was in the air comes down evenly along the way.
    const share = Math.min(1, Math.max(0, actor.homeLeft / Math.max(0.01, actor.homeWay)));
    actor.y = actor.homeFromY * share;
    // The last spot is inside the hall. Only on the way to it does a troop go through the door.
    const entering = actor.leg >= actor.route.length - 1;
    const inside = entering ? wayIn(hall, actor.x, actor.z) : 0;
    // One that is still out after a long while is let go where it stands.
    const late = Math.min(1, Math.max(0, (HOME_GIVE_UP - actor.deadFor) / 0.3));
    actor.scale = Math.max(0.01, (1 - inside * 0.55) * late);
    return actor.leg < actor.route.length && actor.deadFor < HOME_GIVE_UP;
  }

  /** How large a Paragon's giant form is, from the power that grants it. 1 if it has none. */
  #formScale(type: string): number {
    for (const power of this.#data.paragon(type)?.powers ?? []) {
      const size = power.params?.sizePermille;
      if (size !== undefined) return size / 1000;
    }
    return 1;
  }

  /** Starts a movement, melting into it from whatever pose the soldier is in. */
  #play(actor: Actor, clip: Clip, rate: number): void {
    if (actor.clip === clip && clip.loop) {
      actor.rate = rate;
      return;
    }
    actor.fadeRow = this.#nearestRow(actor);
    actor.fade = 0;
    actor.clip = clip;
    actor.at = 0;
    actor.rate = rate;
    actor.rateAfter = rate;
    actor.casting = false;
  }

  /** Chooses the movement that fits what the simulation says the unit is doing. */
  #follow(actor: Actor, state: UnitState): void {
    const clips = actor.kind.clips;
    const was = actor.state;
    actor.state = state;
    const busy = !actor.clip.loop && actor.at < actor.clip.seconds;
    if (state === 'stunned') {
      this.#play(actor, clips.stunned, 1);
    } else if (state === 'airborne') {
      // A leap over a wall has its own movement, which its event began.
      if (!(busy && actor.clip === clips.leap)) this.#play(actor, clips.airborne, 1);
    } else if (state === 'falling') {
      this.#play(actor, clips.falling, 1);
    } else if (
      (was === 'airborne' || was === 'falling') &&
      (actor.clip === clips.airborne || actor.clip === clips.falling)
    ) {
      // Back on its feet: it lands in a crouch first.
      this.#play(actor, clips.land, 1.4);
    } else if (busy && actor.casting) {
      // Let a Paragon's bespoke ability cast clip play out cleanly unless interrupted.
      return;
    } else if (state === 'moving') {
      // Coming down from a throw or a leap, or out of a blink, is finished first.
      const arriving =
        actor.clip === clips.land || actor.clip === clips.leap || actor.clip === clips.blink;
      if (busy && arriving) return;
      // The legs keep time with how fast it is really going.
      const speed = Math.hypot(actor.toX - actor.fromX, actor.toZ - actor.fromZ) * TICKS_PER_SECOND;
      this.#gaitOut ??= { clip: clips.walk, rate: 1 };
      const gait = gaitFor(actor.kind.gaits, actor.kind.rig.height, speed, this.#gaitOut);
      if (gait !== null) this.#play(actor, gait.clip, gait.rate);
    } else if (!busy) {
      this.#play(actor, clips.idle, 1);
    }
  }

  #advance(actor: Actor, seconds: number): void {
    const clip = actor.clip;
    const rate = clip.hit > 0 && actor.at >= clip.hit ? actor.rateAfter : actor.rate;
    actor.at += seconds * rate;
    if (clip.loop) actor.at %= clip.seconds;
    else if (actor.at >= clip.seconds) {
      actor.at = clip.seconds;
      actor.casting = false;
    }
    if (actor.fade < 1) actor.fade = Math.min(1, actor.fade + seconds / FADE_SECONDS);
  }

  /** How far through its clip the soldier is, in poses. */
  #pose(actor: Actor): number {
    const clip = actor.clip;
    const last = clip.frames - 1;
    return Math.min(last, Math.max(0, (actor.at / clip.seconds) * last));
  }

  #nearestRow(actor: Actor): number {
    return actor.clip.start + Math.round(this.#pose(actor));
  }

  /** Writes the two pose texture rows and blend factor into `#rowsOut`. */
  #rows(actor: Actor): void {
    const out = this.#rowsOut;
    if (actor.fade < 1) {
      const t = actor.fade;
      out[0] = actor.fadeRow;
      out[1] = this.#nearestRow(actor);
      out[2] = t * t * (3 - 2 * t);
      return;
    }
    const pose = this.#pose(actor);
    const low = Math.floor(pose);
    const high = Math.min(actor.clip.frames - 1, low + 1);
    out[0] = actor.clip.start + low;
    out[1] = actor.clip.start + high;
    out[2] = pose - low;
  }

  /**
   * Moves a soldier that has left the fight. Returns false once it should
   * stop being drawn.
   */
  #afterDeath(actor: Actor, seconds: number): boolean {
    actor.deadFor += seconds;
    if (!actor.kind.spectral) return this.#leave(actor, seconds);
    // A phantom never lies on the field. Its time up, it thins away where it
    // stands and drifts up. Struck down or over the rim, it is seen to fall,
    // and thins away as it does.
    const faded = actor.death === 'faded';
    actor.gone = phantomGoing(actor.gone, actor.deadFor, faded);
    if (faded) {
      actor.y += PHANTOM_RISE * seconds;
      return actor.gone < 1;
    }
    return this.#leave(actor, seconds) && actor.gone < 1;
  }

  /** How a troop that has left the fight moves: falls, flies home, lies where it fell. */
  #leave(actor: Actor, seconds: number): boolean {
    const t = actor.deadFor;
    switch (actor.death) {
      case 'fell':
        // Over the rim: it keeps falling until the clouds take it.
        actor.vy -= 22 * seconds;
        actor.x += actor.vx * seconds;
        actor.y += actor.vy * seconds;
        actor.z += actor.vz * seconds;
        return actor.y > -70 && t < 4;
      case 'retreated':
        if (actor.home !== null) return this.#goHome(actor, actor.home, seconds);
        // Flown home: it shoots up and is gone.
        actor.y += (6 + t * 60) * seconds;
        actor.squash = Math.max(0.05, 1 - t * 2);
        return t < 0.5;
      case 'crushed':
        actor.squash = Math.max(0.12, 1 - t * 9);
        if (t > LIE_SECONDS) actor.y -= (seconds / SINK_SECONDS) * 0.3;
        return t < LIE_SECONDS + SINK_SECONDS;
      default:
        // Slain: it lies where it fell, then sinks into the ground.
        if (actor.y > 0) {
          actor.vy -= 22 * seconds;
          actor.y = Math.max(0, actor.y + actor.vy * seconds);
        }
        if (t > LIE_SECONDS) actor.y -= (seconds / SINK_SECONDS) * actor.kind.rig.height * 0.45;
        return t < LIE_SECONDS + SINK_SECONDS;
    }
  }
}

/** Poses are stored at this rate. Exported for model loading, which bakes the same way. */
export const CROWD_POSE_RATE = POSE_RATE;

/**
 * How far a phantom has thinned into the air (0 is all there, 1 is gone) after
 * `seconds` more of coming out of it, when it has just been let out.
 */
export function phantomComing(gone: number, seconds: number): number {
  return Math.max(0, gone - seconds / PHANTOM_APPEAR_SECONDS);
}

/**
 * How far a phantom has thinned into the air, `after` seconds since it left
 * the fight. One whose time was up thins at once. One struck down or over the
 * rim is seen to fall first. It never comes back from how far it had got.
 */
export function phantomGoing(gone: number, after: number, faded: boolean): number {
  const wait = faded ? 0 : PHANTOM_FALL_SECONDS;
  return Math.min(1, Math.max(gone, (after - wait) / PHANTOM_FADE_SECONDS));
}

/** Whether a troop's body reaches into a veil cast by its own side. */
export function veiledBy(
  actor: { readonly x: number; readonly z: number; readonly owner: number },
  veils: readonly ZoneView[],
): boolean {
  for (const zone of veils) {
    if (zone.owner !== actor.owner) continue;
    const reach = toFloat(zone.radius) + VEILED_REACH;
    if (Math.hypot(actor.x - toFloat(zone.at.x), actor.z - toFloat(zone.at.y)) < reach) return true;
  }
  return false;
}
