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
 */
import type { DataIndex } from '@shattersky/data';
import {
  angleToRadians,
  type SimEvent,
  type UnitDeathCause,
  type UnitState,
  type UnitView,
  type WorldView,
} from '@shattersky/protocol';
import {
  attribute,
  cameraViewMatrix,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  max,
  ivec2,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  textureLoad,
  transformNormalByViewMatrix,
  varying,
  vec3,
} from 'three/tsl';
import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  type BufferGeometry,
  type Node,
  type Ray,
  type Vector3,
} from 'three/webgpu';
import type { ModelLibrary } from '../assets/models.ts';
import { toFloat } from '../coords.ts';
import { LAYER_FINE, LAYER_SHADOW, LAYER_SOLID } from '../layers.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import {
  DEFAULT_TROOP_LOOK,
  POSE_RATE,
  TROOP_LOOKS,
  buildStandInRig,
  type Clip,
  type Rig,
} from './rig.ts';
import { shadowBoxes } from './shadow-shape.ts';

type FloatNode = Node<'float'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

/** The simulation runs this many steps a second. */
const TICKS_PER_SECOND = 20;
/** How long one movement takes to melt into the next, in seconds. */
const FADE_SECONDS = 0.12;
/** How long the pale flash of a hit lasts. */
const FLASH_SECONDS = 0.16;
/** How long the fallen lie before they sink away, and how long sinking takes. */
const LIE_SECONDS = 1.6;
const SINK_SECONDS = 0.7;

/**
 * How far toward the sun a troop looks for what shades it, as a share of its
 * height. Far enough to be clear of the boxes that cast its own shadow.
 */
const CLEAR_OF_ITSELF = 0.6;

const TEAM_RGB = TEAM_COLOURS.map((hex) => new Color(hex));

interface Actor {
  readonly id: number;
  readonly kind: Kind;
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
  /** How tall it is drawn, as a share of its height. Crushed troops are flattened. */
  squash: number;
  /** How large it is drawn. 1 as a rule, larger for a Paragon in its giant form. */
  scale: number;
  /** Set once it has left the fight. */
  death: UnitDeathCause | null;
  deadFor: number;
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
  };
  count = 0;

  readonly #material: MeshStandardNodeMaterial;
  readonly #shadowMaterial: MeshBasicNodeMaterial;
  readonly #shadowShape: BufferGeometry;
  #capacity = 0;
  #place!: InstancedBufferAttribute;
  #anim!: InstancedBufferAttribute;
  #look!: InstancedBufferAttribute;

  /** Whether the skeleton was made here, or belongs to the model library. */
  readonly #ownsRig: boolean;

  constructor(
    name: string,
    rig: Rig,
    ownsRig: boolean,
    stats: { radius: number; windup: number; cooldown: number; speed: number; formScale: number },
    atmosphere: Atmosphere,
  ) {
    this.rig = rig;
    this.#ownsRig = ownsRig;
    this.radius = stats.radius;
    this.windup = stats.windup;
    this.cooldown = stats.cooldown;
    this.speed = stats.speed;
    this.formScale = stats.formScale;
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
    };
    this.#material = troopMaterial(rig, atmosphere);
    this.mesh = new Mesh(new InstancedBufferGeometry(), this.#material);
    this.mesh.name = `troops:${name}`;
    // Troops can be anywhere, so the usual "is it on screen" test is skipped.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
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
    this.#place.setXYZW(i, actor.x, actor.y, actor.z, actor.yaw);
    // The blend rides in the fraction of the second row's number, so that
    // everything a soldier needs fits in three attributes.
    this.#anim.setXYZW(
      i,
      rowA,
      rowB + Math.min(0.998, Math.max(0, blend)),
      actor.flash,
      actor.scale,
    );
    this.#look.setXYZW(i, colour.r, colour.g, colour.b, actor.scale * actor.squash);
  }

  end(): void {
    const geometry = this.mesh.geometry as InstancedBufferGeometry;
    geometry.instanceCount = this.count;
    (this.shadow.geometry as InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.shadow.visible = this.count > 0;
    if (this.count === 0) return;
    this.#place.needsUpdate = true;
    this.#anim.needsUpdate = true;
    this.#look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.#material.dispose();
    this.shadow.removeFromParent();
    this.shadow.geometry.dispose();
    this.#shadowShape.dispose();
    this.#shadowMaterial.dispose();
    if (!this.#ownsRig) return;
    this.rig.geometry.dispose();
    this.rig.poses.dispose();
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
    const make = (
      old: InstancedBufferAttribute | undefined,
      width: number,
    ): InstancedBufferAttribute => {
      const values = new Float32Array(capacity * width);
      if (old !== undefined) values.set(old.array);
      const made = new InstancedBufferAttribute(values, width);
      made.setUsage(DynamicDrawUsage);
      return made;
    };
    const grown = this.#capacity > 0;
    this.#place = make(grown ? this.#place : undefined, 4);
    this.#anim = make(grown ? this.#anim : undefined, 4);
    this.#look = make(grown ? this.#look : undefined, 4);
    // The boxes that cast the shadows read the very same numbers for each soldier.
    const boxes = new InstancedBufferGeometry();
    boxes.setAttribute('position', this.#shadowShape.getAttribute('position'));
    boxes.setAttribute('skin', this.#shadowShape.getAttribute('skin'));
    boxes.setIndex(this.#shadowShape.getIndex());
    for (const each of [geometry, boxes]) {
      each.setAttribute('troopPlace', this.#place);
      each.setAttribute('troopAnim', this.#anim);
      each.setAttribute('troopLook', this.#look);
      each.instanceCount = this.count;
    }
    const old = this.mesh.geometry;
    this.mesh.geometry = geometry;
    old.dispose();
    const oldBoxes = this.shadow.geometry;
    this.shadow.geometry = boxes;
    oldBoxes.dispose();
    this.#capacity = capacity;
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

  // Then the whole soldier is turned to face its way and put in its place.
  const c = cos(place.w);
  const s = sin(place.w);
  const spin = (v: Vec3Node): Vec3Node =>
    vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  return {
    anim,
    look,
    position: spin(posed).add(place.xyz),
    turn: (direction) =>
      spin(vec3(dot(m0.xyz, direction), dot(m1.xyz, direction), dot(m2.xyz, direction))),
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
function troopMaterial(rig: Rig, atmosphere: Atmosphere): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const pose = troopPose(rig);
  const anim = pose.anim;
  const look = pose.look;
  const tint: Vec3Node = attribute('color', 'vec3');
  const paint: Vec3Node = attribute('paint', 'vec3');

  material.positionNode = pose.position;
  const outward = varying(pose.turn(normalGeometry));
  material.normalNode = transformNormalByViewMatrix(normalize(outward), cameraViewMatrix);

  // A troop's shadow is cast by boxes that stand in for it (see
  // shadow-shape.ts), and its own skin lies just inside them. Asked at the
  // skin, it would find itself in its own shade and go dark. So it asks from a
  // little nearer the sun, clear of its own boxes: a wall or a tree still
  // shades it, and it never shades itself.
  const clear = varying(anim.w).mul(rig.height * CLEAR_OF_ITSELF);
  material.receivedShadowPositionNode = positionWorld.add(atmosphere.sunDirection.mul(clear));

  // The fragment stage needs these from each soldier, so they ride along.
  const team = varying(look.xyz);
  const flash = varying(anim.z);
  // Cloth in the owner's colour is modelled in grey: its light and dark shade the colour.
  const shade = max(tint.r, max(tint.g, tint.b));
  let colour: Vec3Node = mix(tint, team.mul(shade), paint.x);
  colour = mix(colour, vec3(1.0, 0.95, 0.85), flash.mul(0.55));
  material.colorNode = colour;
  material.roughnessNode = mix(float(0.82), float(0.45), paint.z);
  material.metalnessNode = paint.z;
  material.emissiveNode = tint
    .mul(paint.y)
    .mul(atmosphere.glow)
    .mul(1.6)
    .add(vec3(1.0, 0.8, 0.5).mul(flash.mul(0.3)));
  return material;
}

export class Crowd {
  readonly group = new Group();

  readonly #data: DataIndex;
  readonly #atmosphere: Atmosphere;
  readonly #models: ModelLibrary;
  readonly #island: number;
  readonly #kinds = new Map<string, Kind>();
  readonly #actors = new Map<number, Actor>();
  /** Units that have just come down in a comet, and should rise from a crouch. */
  readonly #landed = new Set<number>();
  #frame = 0;
  #occlusion = false;

  constructor(data: DataIndex, atmosphere: Atmosphere, models: ModelLibrary, island: number) {
    this.#data = data;
    this.#atmosphere = atmosphere;
    this.#models = models;
    this.#island = island;
    this.group.name = 'troops';
  }

  /**
   * Whether troops take part in the first cheap pass that finds creases and
   * corners (see layers.ts). It gives them a little soft shading where arm
   * meets body, and costs drawing every troop one more time. Only the Ultra
   * preset asks for it.
   */
  set occlusion(on: boolean) {
    this.#occlusion = on;
    for (const kind of this.#kinds.values()) {
      kind.mesh.layers.set(on ? LAYER_SOLID : LAYER_FINE);
    }
  }

  /** How many troops are being drawn, the fallen included. */
  get count(): number {
    return this.#actors.size;
  }

  /** Remembers where every unit stands. Call just before each simulation step. */
  capture(world: WorldView): void {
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
      case 'unitDamaged': {
        const actor = this.#actors.get(event.unit);
        if (actor !== undefined) actor.flash = 1;
        break;
      }
      case 'unitDied': {
        const actor = this.#actors.get(event.unit);
        if (actor?.death !== null) break;
        actor.death = event.cause;
        actor.deadFor = 0;
        // It carries on from where it was drawn, at the speed it had.
        actor.vx = (actor.toX - actor.fromX) * TICKS_PER_SECOND;
        actor.vz = (actor.toZ - actor.fromZ) * TICKS_PER_SECOND;
        actor.vy = Math.min(0, (actor.toH - actor.fromH) * TICKS_PER_SECOND);
        if (event.cause === 'slain' || event.cause === 'crushed') {
          this.#play(actor, actor.kind.clips.die, event.cause === 'crushed' ? 3 : 1);
        } else {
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
        actor.squash = 1;
        actor.scale = 1;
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
      const wanted = Math.PI / 2 - angleToRadians(unit.facing);
      let turn = (wanted - actor.yaw) % (Math.PI * 2);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      actor.yaw += turn * Math.min(1, seconds * 14);

      this.#follow(actor, unit.state);
    }
    this.#landed.clear();

    for (const kind of this.#kinds.values()) kind.begin();
    for (const actor of this.#actors.values()) {
      if (actor.seen !== frame) {
        if (actor.death === null || !this.#afterDeath(actor, seconds)) {
          this.#actors.delete(actor.id);
          continue;
        }
      }
      actor.flash = Math.max(0, actor.flash - seconds / FLASH_SECONDS);
      this.#advance(actor, seconds);
      const [rowA, rowB, mixAmount] = this.#rows(actor);
      const colour = TEAM_RGB[actor.owner % TEAM_RGB.length] ?? TEAM_RGB[0];
      if (colour !== undefined) actor.kind.write(actor, rowA, rowB, mixAmount, colour);
    }
    for (const kind of this.#kinds.values()) kind.end();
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

  dispose(): void {
    this.group.removeFromParent();
    for (const kind of this.#kinds.values()) kind.dispose();
    this.#kinds.clear();
    this.#actors.clear();
  }

  #create(unit: UnitView): Actor | null {
    const kind = this.#kind(unit.type);
    if (kind === null) return null;
    const x = toFloat(unit.pos.x);
    const z = toFloat(unit.pos.y);
    const h = toFloat(unit.height);
    const clip = this.#landed.has(unit.id) ? kind.clips.land : kind.clips.idle;
    return {
      id: unit.id,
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
      yaw: Math.PI / 2 - angleToRadians(unit.facing),
      state: unit.state,
      clip,
      at: 0,
      rate: 1,
      rateAfter: 1,
      fadeRow: clip.start,
      fade: 1,
      flash: 0,
      squash: 1,
      scale: 1,
      death: null,
      deadFor: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      seen: 0,
    };
  }

  #kind(type: string): Kind | null {
    let kind = this.#kinds.get(type);
    if (kind !== undefined) return kind;
    const def = this.#data.unit(type) ?? this.#data.paragon(type);
    if (def === undefined) return null;
    const loaded = this.#models.rig(type);
    const rig =
      loaded ??
      buildStandInRig({
        ...(TROOP_LOOKS[type] ?? DEFAULT_TROOP_LOOK),
        height: def.heightMilli / 1000,
      });
    kind = new Kind(
      type,
      rig,
      loaded === null,
      {
        radius: def.radiusMilli / 1000,
        // A unit with no attack, such as a healer, never plays the attack clip.
        windup: (def.attack?.windupMs ?? 500) / 1000,
        cooldown: (def.attack?.cooldownMs ?? 1000) / 1000,
        speed: def.speedMilliPerSec / 1000,
        formScale: this.#formScale(type),
      },
      this.#atmosphere,
    );
    this.#kinds.set(type, kind);
    kind.mesh.layers.set(this.#occlusion ? LAYER_SOLID : LAYER_FINE);
    this.group.add(kind.mesh, kind.shadow);
    return kind;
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
      this.#play(actor, clips.airborne, 1);
    } else if (state === 'falling') {
      this.#play(actor, clips.falling, 1);
    } else if (
      (was === 'airborne' || was === 'falling') &&
      (actor.clip === clips.airborne || actor.clip === clips.falling)
    ) {
      // Back on its feet: it lands in a crouch first.
      this.#play(actor, clips.land, 1.4);
    } else if (state === 'moving') {
      if (busy && actor.clip === clips.land) return;
      // The legs keep time with how fast it is really going.
      const speed = Math.hypot(actor.toX - actor.fromX, actor.toZ - actor.fromZ) * TICKS_PER_SECOND;
      const natural = actor.kind.rig.height * 1.67;
      const rate = Math.min(2.2, Math.max(0.6, speed / natural));
      this.#play(actor, clips.walk, rate);
    } else if (!busy) {
      this.#play(actor, clips.idle, 1);
    }
  }

  #advance(actor: Actor, seconds: number): void {
    const clip = actor.clip;
    const rate = clip.hit > 0 && actor.at >= clip.hit ? actor.rateAfter : actor.rate;
    actor.at += seconds * rate;
    if (clip.loop) actor.at %= clip.seconds;
    else if (actor.at > clip.seconds) actor.at = clip.seconds;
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

  /** The two rows of the pose texture to stand between, and how far between. */
  #rows(actor: Actor): readonly [number, number, number] {
    if (actor.fade < 1) {
      const t = actor.fade;
      return [actor.fadeRow, this.#nearestRow(actor), t * t * (3 - 2 * t)];
    }
    const pose = this.#pose(actor);
    const low = Math.floor(pose);
    const high = Math.min(actor.clip.frames - 1, low + 1);
    return [actor.clip.start + low, actor.clip.start + high, pose - low];
  }

  /**
   * Moves a soldier that has left the fight. Returns false once it should
   * stop being drawn.
   */
  #afterDeath(actor: Actor, seconds: number): boolean {
    actor.deadFor += seconds;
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
