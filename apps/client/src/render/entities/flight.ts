/**
 * Draws what is in the air: shots on their way, and squads coming down as
 * comets.
 *
 * Every shot is one stretched, glowing bolt pointing the way it flies, and
 * all the shots together are a single drawing command. A comet is a bright
 * head with a trail of fading sparks behind it, and a ring on the ground that
 * tightens around the spot where it will land.
 */
import { angleToRadians, type WorldView } from '@shattersky/protocol';
import {
  abs,
  attribute,
  clamp,
  dot,
  float,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  pow,
  smoothstep,
  uv,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { HardlightWalls } from '../fx/hardlight.ts';
import type { Particles } from '../fx/particles.ts';
import { GRAVITY, ZONE_LOOKS, startWeather, weatherDue } from '../fx/zone-looks.ts';
import { LAYER_FINE } from '../layers.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import { cometFrom } from './skyship-shape.ts';

/** The three procedural projectile silhouette families drawn in separate instanced batches. */
export type ShotShape = 'boulder' | 'orb' | 'lance';

interface ShotLook {
  readonly shape?: ShotShape;
  readonly colour: number;
  /** Multiplies the colour. Above 1 it is bright enough to bloom. */
  readonly bright: number;
  readonly length: number;
  readonly width: number;
  /** The size of the soft glow around it. 0 for none. */
  readonly halo: number;
  /**
   * How far it bursts where it comes down, in tiles: a flash and a ring out
   * to there. Left out for a shot that only sparks.
   */
  readonly burst?: number;
  /**
   * The quick flash it leaves at the muzzle as it is fired: how large, and how
   * far ahead of where the shot starts the muzzle stands, along its way, in
   * tiles. A defense's shot starts in the middle of its head, and the barrel
   * reaches out from there. Left out for a shot that leaves without a flash.
   */
  readonly muzzle?: { readonly size: number; readonly ahead: number };
  /** The colour of its glow, where it is not the shot's own: a rock held in a violet grip. */
  readonly haloColour?: number;
  /** Optional tapered additive wake behind luminous/high-energy projectiles. */
  readonly trail?: {
    readonly length: number;
    readonly width: number;
    readonly colour?: number;
    readonly bright?: number;
  };
}

/** How each kind of shot looks, by the `visual` name in the game data. */
export const SHOT_LOOKS: Readonly<Record<string, ShotLook>> = {
  // A Glintshot's arrow of light.
  glintBolt: {
    shape: 'lance',
    colour: 0xa8ecff,
    bright: 3.2,
    length: 0.68,
    width: 0.08,
    halo: 0.22,
    trail: { length: 1.4, width: 0.14, bright: 2.2 },
  },
  // The Bolt Turret's heavy quarrel.
  bolt: {
    shape: 'lance',
    colour: 0xffd9a0,
    bright: 2.6,
    length: 1.05,
    width: 0.11,
    halo: 0.2,
    trail: { length: 0.95, width: 0.11, bright: 1.7 },
  },
  // The Watchspire's ball of Aether.
  spireShot: {
    shape: 'orb',
    colour: 0xb8a6ff,
    bright: 4.5,
    length: 0.55,
    width: 0.28,
    halo: 0.6,
    trail: { length: 1.8, width: 0.28, bright: 2.8 },
  },
  // Orrin Vale's thrown boulder: a lump of pale rock, not a light.
  boulderHurl: {
    shape: 'boulder',
    colour: 0xa8977e,
    bright: 1.05,
    length: 0.9,
    width: 0.82,
    halo: 0,
  },
  // The Cometcaster's shot: a slow boulder lobbed high, glowing like an ember.
  cometShot: {
    shape: 'boulder',
    colour: 0xffa45c,
    bright: 2.3,
    length: 0.95,
    width: 0.72,
    halo: 1.1,
    trail: { length: 2.8, width: 0.62, colour: 0xff8c38, bright: 2.5 },
  },
  // The Starstrike Invocation: a falling star.
  starstrike: {
    shape: 'lance',
    colour: 0xfff0c0,
    bright: 7,
    length: 2.2,
    width: 0.45,
    halo: 2.4,
    trail: { length: 4.5, width: 0.65, bright: 4.2 },
  },
  // The Thunder Manta's blast egg, dropped straight down: a fat drop of storm light.
  blastEgg: {
    shape: 'orb',
    colour: 0xbfd0ff,
    bright: 3,
    length: 0.58,
    width: 0.38,
    halo: 0.6,
    burst: 1.2,
    trail: { length: 1.25, width: 0.28, bright: 2.2 },
  },
  // The Flarecaster's lobbed flare: a small hot ball of fire with a wide glow.
  flareShot: {
    shape: 'orb',
    colour: 0xff8a45,
    bright: 4,
    length: 0.52,
    width: 0.3,
    halo: 0.9,
    burst: 1.2,
    trail: { length: 1.9, width: 0.3, bright: 2.8 },
  },
  // The Stormpiercer's bolt at a flyer: one long, heavy lance of storm light.
  stormBolt: {
    shape: 'lance',
    colour: 0xd4e6ff,
    bright: 5.5,
    length: 1.75,
    width: 0.16,
    halo: 0.5,
    trail: { length: 2.8, width: 0.22, bright: 3.4 },
  },
  // The Star Orrery's shot: a small star lobbed high, bursting where it comes down.
  starRain: {
    shape: 'lance',
    colour: 0xfff2c8,
    bright: 5,
    length: 1.25,
    width: 0.3,
    halo: 1.3,
    burst: 1.4,
    trail: { length: 2.8, width: 0.36, bright: 3.3 },
  },
  // The Aether Repeater's bolt: a slim dart of deep Aether blue, one after
  // another, each leaving its muzzle in a quick flash.
  repeaterBolt: {
    shape: 'lance',
    colour: 0x7fd2ff,
    bright: 4,
    length: 0.85,
    width: 0.08,
    halo: 0.3,
    // Its barrel reaches 1.39 tiles out from the middle of its head (measured from its model).
    muzzle: { size: 0.4, ahead: 1.39 },
    trail: { length: 1.5, width: 0.14, bright: 2.8 },
  },
  // Isolde Wren's mote of weight: a small violet orb in a wide soft glow.
  gravityMote: {
    shape: 'orb',
    colour: 0xc8aaff,
    bright: 3.6,
    length: 0.36,
    width: 0.34,
    halo: 0.9,
    trail: { length: 1.45, width: 0.28, bright: 2.5 },
  },
  // The wreckage she hurls: a heavy lump of broken stone, held in her violet grip.
  wreckageHurl: {
    shape: 'boulder',
    colour: 0x9c8f80,
    bright: 1.0,
    length: 1.2,
    width: 1.1,
    halo: 1.5,
    haloColour: GRAVITY,
    trail: { length: 2.1, width: 0.6, colour: GRAVITY, bright: 2.4 },
  },
  // The boulder of her Skyfall: a great dark rock, wrapped in violet as it falls.
  skyfall: {
    shape: 'boulder',
    colour: 0x8a7f8f,
    bright: 1.05,
    length: 2.5,
    width: 2.2,
    halo: 3.4,
    haloColour: GRAVITY,
    trail: { length: 5.0, width: 1.45, colour: GRAVITY, bright: 3.2 },
  },
};
/** The colour of each lasting area on the ground, by the ability that made it. */
const DEFAULT_SHOT: ShotLook = {
  shape: 'lance',
  colour: 0xfff0c8,
  bright: 3,
  length: 0.6,
  width: 0.1,
  halo: 0.25,
};

/** Classifies a projectile visual id into its procedural mesh family. */
export function shotShapeOf(visual: string): ShotShape {
  return SHOT_LOOKS[visual]?.shape ?? 'lance';
}

/** How high a comet starts, and how far to the side, in tiles. */
const COMET_HEIGHT = 44;
const COMET_SLANT_X = 0.26;
const COMET_SLANT_Z = 0.15;
/** One trail spark for every so many tiles a comet travels. */
const TRAIL_SPACING = 0.9;

const MAX_SHOTS = 256;
/** How many simulation steps a wall of light takes to rise from the ground. */
const WALL_RISE = 9;

type TriPoint = readonly [number, number, number];

function pushTri(points: number[], a: TriPoint, b: TriPoint, c: TriPoint): void {
  points.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function finalizeFaceted(points: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Sleek feathered arrow/lance one unit long along +Z with a spearhead, slim shaft, and fletching fins. */
function lanceGeometry(): BufferGeometry {
  const points: number[] = [];
  const nose: TriPoint = [0, 0, 0.5];
  const shoulder: readonly TriPoint[] = [
    [0.5, 0, 0.18],
    [0, 0.5, 0.18],
    [-0.5, 0, 0.18],
    [0, -0.5, 0.18],
  ];
  const shaftFront: readonly TriPoint[] = [
    [0.22, 0, 0.14],
    [0, 0.22, 0.14],
    [-0.22, 0, 0.14],
    [0, -0.22, 0.14],
  ];
  const shaftBack: readonly TriPoint[] = [
    [0.16, 0, -0.46],
    [0, 0.16, -0.46],
    [-0.16, 0, -0.46],
    [0, -0.16, -0.46],
  ];
  const tail: TriPoint = [0, 0, -0.5];

  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    const sa = shoulder[i] ?? nose;
    const sb = shoulder[next] ?? nose;
    const fa = shaftFront[i] ?? nose;
    const fb = shaftFront[next] ?? nose;
    const ba = shaftBack[i] ?? tail;
    const bb = shaftBack[next] ?? tail;
    // Spearhead tip and rear bevel.
    pushTri(points, sa, sb, nose);
    pushTri(points, sb, sa, fa);
    pushTri(points, sb, fa, fb);
    // Slender shaft and tail cone.
    pushTri(points, fb, fa, ba);
    pushTri(points, fb, ba, bb);
    pushTri(points, bb, ba, tail);
  }

  // Swept-back feathered fletching fins along X and Y planes at the rear.
  const finPairs: readonly (readonly [TriPoint, TriPoint, TriPoint])[] = [
    [
      [0.14, 0, -0.14],
      [0.64, 0, -0.46],
      [0.12, 0, -0.48],
    ],
    [
      [-0.14, 0, -0.14],
      [-0.12, 0, -0.48],
      [-0.64, 0, -0.46],
    ],
    [
      [0, 0.14, -0.14],
      [0, 0.12, -0.48],
      [0, 0.64, -0.46],
    ],
    [
      [0, -0.14, -0.14],
      [0, -0.64, -0.46],
      [0, -0.12, -0.48],
    ],
  ];
  for (const [a, b, c] of finPairs) {
    // Double-sided fin triangles so fletching reads from every angle.
    pushTri(points, a, b, c);
    pushTri(points, a, c, b);
  }
  return finalizeFaceted(points);
}

/** Faceted glowing energy orb / tapered egg one unit long along +Z. */
function orbGeometry(): BufferGeometry {
  const points: number[] = [];
  const sides = 8;
  const front: TriPoint = [0, 0, 0.5];
  const back: TriPoint = [0, 0, -0.5];
  const ring = (r: number, z: number, twist: number): TriPoint[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2 + twist;
      return [Math.cos(a) * r, Math.sin(a) * r, z] as const;
    });
  const frontRing = ring(0.42, 0.18, 0);
  const midRing = ring(0.5, -0.06, Math.PI / sides);
  const backRing = ring(0.32, -0.32, 0);
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const f0 = frontRing[i] ?? front;
    const f1 = frontRing[next] ?? front;
    const m0 = midRing[i] ?? front;
    const m1 = midRing[next] ?? front;
    const b0 = backRing[i] ?? back;
    const b1 = backRing[next] ?? back;
    pushTri(points, f0, f1, front);
    pushTri(points, m0, f1, f0);
    pushTri(points, m0, m1, f1);
    pushTri(points, b0, m0, b1);
    pushTri(points, m0, m1, b1);
    pushTri(points, b1, b0, back);
  }
  return finalizeFaceted(points);
}

/** Faceted jagged boulder / meteor centred at the origin, roughly one unit across. */
function boulderGeometry(): BufferGeometry {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: readonly TriPoint[] = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  // Deterministically roughen each vertex so the icosahedron reads as an angular rock.
  const verts: TriPoint[] = raw.map(([x, y, z], index) => {
    const len = Math.hypot(x, y, z) || 1;
    const jag = 0.42 + 0.14 * Math.sin(index * 4.7 + 1.1) + 0.06 * Math.cos(index * 2.3);
    return [(x / len) * jag, (y / len) * jag, (z / len) * jag] as const;
  });
  const faces: readonly (readonly [number, number, number])[] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const points: number[] = [];
  for (const [ia, ib, ic] of faces) {
    const a = verts[ia] ?? [0, 0, 0];
    const b = verts[ib] ?? [0, 0, 0];
    const c = verts[ic] ?? [0, 0, 0];
    pushTri(points, a, b, c);
  }
  return finalizeFaceted(points);
}

/** Crossed dual-ribbon tapered trail spanning `z = 0` (head, `u = 1`) to `z = -1` (tail, `u = 0`). */
function trailGeometry(): BufferGeometry {
  const positions = new Float32Array([
    // Horizontal ribbon (XZ plane)
    -0.5, 0, 0, 0.5, 0, 0, 0.06, 0, -1, -0.06, 0, -1,
    // Vertical ribbon (YZ plane)
    0, -0.5, 0, 0, 0.5, 0, 0, 0.06, -1, 0, -0.06, -1,
  ]);
  const uvs = new Float32Array([1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

interface ShotBatch {
  readonly mesh: InstancedMesh;
  readonly tint: InstancedBufferAttribute;
  count: number;
}

function createShotBatch(
  geometry: BufferGeometry,
  material: MeshBasicNodeMaterial,
  name: string,
  tintAttribute = 'shotTint',
): ShotBatch {
  const tint = new InstancedBufferAttribute(new Float32Array(MAX_SHOTS * 3), 3);
  tint.setUsage(DynamicDrawUsage);
  geometry.setAttribute(tintAttribute, tint);
  const mesh = new InstancedMesh(geometry, material, MAX_SHOTS);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER_FINE);
  mesh.count = 0;
  mesh.visible = false;
  return { mesh, tint, count: 0 };
}

const FORWARD = new Vector3(0, 0, 1);
const _colour = new Color();
const _at = new Vector3();
const _way = new Vector3();
const _size = new Vector3();
const _turn = new Quaternion();
const _spin = new Quaternion();
const _axis = new Vector3();
const _matrix = new Matrix4();
const _trailAt = new Vector3();
const _trailSize = new Vector3();
const _trailTurn = new Quaternion();
const _trailMatrix = new Matrix4();
const _comet = { x: 0, y: 0, z: 0 };

export class Flight {
  readonly group = new Group();

  readonly #island: number;
  readonly #particles: Particles;
  readonly #batches: Readonly<Record<ShotShape, ShotBatch>>;
  readonly #trailBatch: ShotBatch;
  readonly #material: MeshBasicNodeMaterial;
  readonly #trailMaterial: MeshBasicNodeMaterial;
  #trailsEnabled = true;
  /** Where each comet's head was last frame, so its trail can be laid between. */
  readonly #comets = new Map<number, { x: number; y: number; z: number; seen: number }>();
  #frame = 0;
  /** The stage's time at the last frame, to know how long a zone's weather has had. */
  #lastTime: number | null = null;
  /** What is left over of each zone's weather from earlier frames, by the zone's id. */
  readonly #weather = new Map<number, { share: number; seen: number }>();
  /** The zones that stand as walls of light, such as Sol Maren's Hardlight Wall. */
  readonly #walls = new HardlightWalls();
  /**
   * Where the raider's skyship lets its squads go, when one waits over the
   * island. Comets then leave from there. With no ship they fall out of the sky.
   */
  hatch: { readonly x: number; readonly y: number; readonly z: number } | null = null;

  constructor(island: number, particles: Particles) {
    this.#island = island;
    this.#particles = particles;
    this.group.name = 'flight';

    this.#material = new MeshBasicNodeMaterial();
    // Subtle directional facet shading + crisp ridge sheen gives boulders, crystal orbs, and lances sculptural 3D volume.
    const sunDir = normalize(vec3(0.42, 0.84, 0.34));
    const nWorld = normalize(normalWorldGeometry);
    const ndl = clamp(dot(nWorld, sunDir), float(0.0), float(1.0));
    const facet = mix(float(0.72), float(1.16), ndl.mul(float(0.5)).add(float(0.5)));
    const ridge = pow(max(ndl, float(1e-5)), float(4.0)).mul(float(0.24));
    this.#material.colorNode = attribute('shotTint', 'vec3').mul(facet.add(ridge));
    // A shot is light, so the haze does not dim it.
    this.#material.fog = false;

    // Tapered dual-core incandescent additive trail shader — leaves positionNode untouched so InstancedMesh matrices stay intact.
    this.#trailMaterial = new MeshBasicNodeMaterial();
    const trailUv = uv();
    const u = clamp(trailUv.x, float(0.0), float(1.0));
    const centerDist = abs(trailUv.y.sub(float(0.5)));
    const lengthFade = pow(max(u, float(1e-5)), float(1.55));
    const widthCore = smoothstep(float(0.0), float(0.5), centerDist).oneMinus();
    // White-hot inner plasma spine brightening toward the bolt head while keeping a saturated outer sheath.
    const innerSpine = smoothstep(float(0.0), float(0.2), centerDist).oneMinus();
    const headFlare = smoothstep(float(0.52), float(1.0), u);
    const coreHeat = clamp(
      innerSpine.mul(float(0.32)).add(innerSpine.mul(headFlare).mul(float(0.58))),
      float(0.0),
      float(0.9),
    );
    const trailTint = attribute('trailTint', 'vec3');
    this.#trailMaterial.colorNode = trailTint
      .add(vec3(0.95, 0.9, 0.82).mul(coreHeat).mul(float(1.35)))
      .mul(float(1.0).add(headFlare.mul(float(0.32))));
    this.#trailMaterial.opacityNode = clamp(
      lengthFade.mul(widthCore.mul(float(0.84)).add(innerSpine.mul(float(0.2)))),
      float(0.0),
      float(0.96),
    );
    this.#trailMaterial.transparent = true;
    this.#trailMaterial.depthWrite = false;
    this.#trailMaterial.blending = AdditiveBlending;
    this.#trailMaterial.side = DoubleSide;
    this.#trailMaterial.fog = false;

    this.#batches = {
      lance: createShotBatch(lanceGeometry(), this.#material, 'shots:lances'),
      orb: createShotBatch(orbGeometry(), this.#material, 'shots:orbs'),
      boulder: createShotBatch(boulderGeometry(), this.#material, 'shots:boulders'),
    };
    this.#trailBatch = createShotBatch(
      trailGeometry(),
      this.#trailMaterial,
      'shots:trails',
      'trailTint',
    );
    this.#trailBatch.mesh.renderOrder = 8;

    this.group.add(
      this.#batches.lance.mesh,
      this.#batches.orb.mesh,
      this.#batches.boulder.mesh,
      this.#trailBatch.mesh,
      this.#walls.mesh,
    );
  }

  /** Whether luminous projectile trails are enabled for the active quality / renderer. */
  get trailsEnabled(): boolean {
    return this.#trailsEnabled;
  }

  /** Enables or disables tapered additive projectile trails (disabled on `low` / software). */
  setTrailsEnabled(enabled: boolean): void {
    this.#trailsEnabled = enabled;
    if (!enabled) {
      this.#trailBatch.count = 0;
      this.#trailBatch.mesh.count = 0;
      this.#trailBatch.mesh.visible = false;
    }
  }

  /**
   * Places every shot and comet. `blend` runs from 0 (the previous step) to 1
   * (the latest). `time` is the seconds the stage has been running.
   */
  sync(world: WorldView, blend: number, time: number): void {
    // The moment being drawn, in simulation steps.
    const now = world.tick - 1 + blend;
    this.#shots(world, now);
    this.#landings(world, now, time);
    this.#zones(world, now, time);
  }

  /**
   * Draws one shot of each family too small to see in the next picture, when none
   * is in the air, so that the graphics card has their programs ready before the
   * first real shot. The next `sync` puts them away again.
   */
  prime(): void {
    this.#walls.prime();
    _matrix.makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -1000, 0);
    const batches = this.#trailsEnabled
      ? [...Object.values(this.#batches), this.#trailBatch]
      : Object.values(this.#batches);
    for (const batch of batches) {
      if (batch.mesh.count > 0) continue;
      batch.mesh.setMatrixAt(0, _matrix);
      batch.tint.setXYZ(0, 0, 0, 0);
      batch.mesh.count = 1;
      batch.mesh.visible = true;
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.tint.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const batch of [...Object.values(this.#batches), this.#trailBatch]) {
      batch.mesh.geometry.dispose();
      batch.mesh.dispose();
    }
    this.#material.dispose();
    this.#trailMaterial.dispose();
    this.#walls.dispose();
  }

  #shots(world: WorldView, now: number): void {
    const { lance, orb, boulder } = this.#batches;
    const trails = this.#trailBatch;
    lance.count = 0;
    orb.count = 0;
    boulder.count = 0;
    trails.count = 0;

    for (const shot of world.projectiles) {
      if (shot.island !== this.#island) continue;
      const look = SHOT_LOOKS[shot.visual] ?? DEFAULT_SHOT;
      const shape: ShotShape = look.shape ?? 'lance';
      const batch = this.#batches[shape];
      if (batch.count >= MAX_SHOTS) continue;

      const span = Math.max(1, shot.landTick - shot.launchTick);
      const p = Math.min(1, Math.max(0, (now - shot.launchTick) / span));
      const fromX = toFloat(shot.from.x);
      const fromY = toFloat(shot.from.z);
      const fromZ = toFloat(shot.from.y);
      const dx = toFloat(shot.to.x) - fromX;
      const dy = toFloat(shot.to.z) - fromY;
      const dz = toFloat(shot.to.y) - fromZ;
      // An arc rises to `apex` above the straight line at the halfway point.
      const apex = toFloat(shot.apex);
      _at.set(fromX + dx * p, fromY + dy * p + apex * 4 * p * (1 - p), fromZ + dz * p);
      // Save head position before `_at` is offset for lance/orb nose or halo placement.
      _trailAt.copy(_at);
      // The way it is heading right now: the slope of that same path.
      _way.set(dx, dy + apex * 4 * (1 - 2 * p), dz);
      if (_way.lengthSq() < 1e-8) _way.set(0, 0, 1);
      _way.normalize();

      if (this.#trailsEnabled && look.trail !== undefined && trails.count < MAX_SHOTS) {
        const traveled = Math.hypot(_trailAt.x - fromX, _trailAt.y - fromY, _trailAt.z - fromZ);
        const trailLength = Math.min(look.trail.length, traveled + 0.15);
        _trailTurn.setFromUnitVectors(FORWARD, _way);
        _trailSize.set(look.trail.width, look.trail.width, trailLength);
        _trailMatrix.compose(_trailAt, _trailTurn, _trailSize);
        const trailIndex = trails.count++;
        trails.mesh.setMatrixAt(trailIndex, _trailMatrix);
        _colour.setHex(look.trail.colour ?? look.haloColour ?? look.colour);
        const trailBright = look.trail.bright ?? Math.min(4.2, look.bright * 0.9);
        trails.tint.setXYZ(
          trailIndex,
          _colour.r * trailBright,
          _colour.g * trailBright,
          _colour.b * trailBright,
        );
      }

      if (shape === 'boulder') {
        // Boulders and meteors tumble naturally through the air around a seeded axis.
        _axis
          .set(
            Math.sin(shot.id * 2.1) + 0.4,
            Math.cos(shot.id * 1.3),
            Math.sin(shot.id * 0.7) - 0.3,
          )
          .normalize();
        _turn.setFromAxisAngle(_axis, now * 0.24 + shot.id * 1.7);
        _size.set(look.width, look.width, look.length);
      } else {
        _turn.setFromUnitVectors(FORWARD, _way);
        if (shape === 'orb') {
          _spin.setFromAxisAngle(FORWARD, now * 0.35 + shot.id);
          _turn.multiply(_spin);
        }
        _size.set(look.width, look.width, look.length);
        // Drawn so that its nose, not its middle, is where the shot is.
        _at.addScaledVector(_way, -look.length * 0.5);
      }

      const index = batch.count++;
      _matrix.compose(_at, _turn, _size);
      batch.mesh.setMatrixAt(index, _matrix);
      _colour.setHex(look.colour);
      batch.tint.setXYZ(
        index,
        _colour.r * look.bright,
        _colour.g * look.bright,
        _colour.b * look.bright,
      );
      if (look.halo > 0) {
        if (shape !== 'boulder') _at.addScaledVector(_way, look.length * 0.35);
        const glow = look.haloColour ?? look.colour;
        this.#particles.show(_at.x, _at.y, _at.z, look.halo, glow, 1.1, 0.6);
      }
    }

    for (const batch of [lance, orb, boulder, trails]) {
      batch.mesh.count = batch.count;
      batch.mesh.visible = batch.count > 0;
      if (batch.count > 0) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.tint.needsUpdate = true;
      }
    }
  }

  /** Lasting areas on the ground: a ring of light at the edge and a faint glow within. */
  #zones(world: WorldView, now: number, time: number): void {
    const particles = this.#particles;
    // A long wait, such as a tab in the background, does not pour out a zone's weather at once.
    const seconds = this.#lastTime === null ? 0 : Math.min(0.1, Math.max(0, time - this.#lastTime));
    this.#lastTime = time;
    const frame = this.#frame;
    this.#walls.begin(time);
    for (const zone of world.zones) {
      if (zone.island !== this.#island) continue;
      const x = toFloat(zone.at.x);
      const z = toFloat(zone.at.y);
      const radius = toFloat(zone.radius);
      const look = ZONE_LOOKS[zone.ability];
      const colour = look?.colour ?? TEAM_COLOURS[zone.owner % 4] ?? 0xffffff;
      // It swells open as it starts and sinks away as it ends.
      const opened = Math.min(1, Math.max(0, (now - zone.startTick) / 6));
      const closing = Math.min(1, Math.max(0, (zone.endTick - now) / 10));
      const show = opened * closing;
      const breath = 1 + Math.sin(time * 2.4 + zone.id) * 0.03;
      // The ring's bright edge sits at nine tenths of its drawn size.
      particles.show(
        x,
        0.07,
        z,
        (radius / 0.9) * opened * breath,
        colour,
        1.4,
        0.6 * show,
        true,
        true,
      );
      particles.show(x, 0.06, z, radius * 1.15, colour, 0.8, 0.3 * show, true, false);
      // A wall rises from the ground as the zone opens, and thins away as it ends.
      if (look?.wall !== undefined) {
        const risen = Math.min(1, Math.max(0, (now - zone.startTick) / WALL_RISE));
        this.#walls.add(x, z, radius, look.wall, colour, closing, risen, zone.id);
      }
      if (look === undefined || look.weather === 'none') continue;
      const kept = this.#weather.get(zone.id) ?? { share: 0, seen: frame };
      const due = weatherDue(look.weather, radius, seconds, show, kept.share);
      kept.share = due.share;
      kept.seen = frame;
      this.#weather.set(zone.id, kept);
      const heading = zone.direction === null ? 0 : angleToRadians(zone.direction);
      startWeather(particles, look, x, z, radius, heading, due.count);
    }
    this.#walls.end();
    for (const [id, kept] of this.#weather) if (kept.seen !== frame) this.#weather.delete(id);
  }

  #landings(world: WorldView, now: number, time: number): void {
    const frame = ++this.#frame;
    const particles = this.#particles;
    for (const landing of world.landings) {
      if (landing.island !== this.#island) continue;
      const span = Math.max(1, landing.landTick - landing.launchTick);
      const p = Math.min(1, Math.max(0, (now - landing.launchTick) / span));
      const left = 1 - p;
      const groundX = toFloat(landing.at.x);
      const groundZ = toFloat(landing.at.y);
      if (this.hatch !== null) cometFrom(this.hatch, groundX, groundZ, p, _comet);
      else {
        _comet.x = groundX + left * COMET_HEIGHT * COMET_SLANT_X;
        _comet.y = left * COMET_HEIGHT + 0.5;
        _comet.z = groundZ + left * COMET_HEIGHT * COMET_SLANT_Z;
      }
      const { x, y, z } = _comet;
      const team = TEAM_COLOURS[landing.owner % TEAM_COLOURS.length] ?? 0xffffff;

      // The head: a white-hot core in a wide warm glow.
      particles.show(x, y, z, 2.6, 0xffc98a, 1.4, 0.55);
      particles.show(x, y, z, 0.95, 0xfff6e0, 6, 1);

      // The trail: sparks left behind along the way it came since last frame.
      let last = this.#comets.get(landing.id);
      if (last === undefined) {
        last = { x, y, z, seen: frame };
        this.#comets.set(landing.id, last);
      }
      const moved = Math.hypot(x - last.x, y - last.y, z - last.z);
      const sparks = Math.min(8, Math.floor(moved / TRAIL_SPACING));
      for (let i = 0; i < sparks; i++) {
        const t = (i + particles.random()) / sparks;
        particles.light({
          x: last.x + (x - last.x) * t + (particles.random() - 0.5) * 0.4,
          y: last.y + (y - last.y) * t + (particles.random() - 0.5) * 0.4,
          z: last.z + (z - last.z) * t + (particles.random() - 0.5) * 0.4,
          vy: 0.6,
          size: 0.9 + particles.random() * 0.5,
          grow: 0.15,
          life: 0.55 + particles.random() * 0.35,
          colour: i % 3 === 0 ? team : 0xffc27a,
          bright: 2.2,
          alpha: 0.8,
        });
      }
      if (sparks > 0) {
        last.x = x;
        last.y = y;
        last.z = z;
      }
      last.seen = frame;

      // The mark on the ground: a ring in the raider's colour that tightens as the comet nears.
      const pulse = 1 + Math.sin(time * 12) * 0.05;
      particles.show(
        groundX,
        0.07,
        groundZ,
        (1.3 + left * 1.6) * pulse,
        team,
        1.8,
        0.85,
        true,
        true,
      );
      particles.show(groundX, 0.07, groundZ, 1.1, team, 0.9, 0.25 + p * 0.4, true, false);
    }
    for (const [id, comet] of this.#comets) if (comet.seen !== frame) this.#comets.delete(id);
  }
}

/** Maximum wing roll banking angle for flying units, in radians (~24 degrees). */
export const MAX_FLYER_BANK_RAD = 0.42;
/** Maximum forward thrust pitch lean for flying units, in radians (~10 degrees). */
export const MAX_FLYER_PITCH_RAD = 0.18;

/** Persistent per-unit smoothed banking and buoyant wind drift state for air units. */
export interface FlyerBankState {
  roll: number;
  pitch: number;
  bobY: number;
  swayX: number;
  swayZ: number;
  lastYaw: number;
  initialized: boolean;
}

export interface FlyerBankInput {
  /** Current rendered yaw heading in radians (0 = +Z north, PI/2 = +X east). */
  readonly yaw: number;
  /** Horizontal velocity in tiles per second. */
  readonly vx: number;
  readonly vz: number;
  /** Atmospheric wind vector `(windX, windZ)` and strength scalar. */
  readonly windX: number;
  readonly windZ: number;
  readonly windStrength: number;
  /** Elapsed stage time in seconds. */
  readonly time: number;
  /** Frame delta time in seconds. */
  readonly dt: number;
  /** Stable per-unit seed (such as entity id) so squadrons undulate organically. */
  readonly seed: number;
  /** Comfort flag dampening buoyant motion & banking. */
  readonly reducedMotion?: boolean;
}

/** Creates an initialized neutral banking state for a newly spawned flyer. */
export function createFlyerBankState(yaw = 0): FlyerBankState {
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  return {
    roll: 0,
    pitch: 0,
    bobY: 0,
    swayX: 0,
    swayZ: 0,
    lastYaw: safeYaw,
    initialized: false,
  };
}

function wrapDeltaAngle(delta: number): number {
  let d = delta % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Advances smooth velocity/turn roll banking, forward pitch, and buoyant wind
 * bobbing for a flying unit in-place (zero per-frame allocations).
 */
export function stepFlyerBanking(state: FlyerBankState, input: FlyerBankInput): FlyerBankState {
  const yaw = Number.isFinite(input.yaw) ? input.yaw : state.lastYaw;
  const vx = Number.isFinite(input.vx) ? input.vx : 0;
  const vz = Number.isFinite(input.vz) ? input.vz : 0;
  const windX = Number.isFinite(input.windX) ? input.windX : 0;
  const windZ = Number.isFinite(input.windZ) ? input.windZ : 0;
  const windStrength = Number.isFinite(input.windStrength)
    ? Math.min(2, Math.max(0, input.windStrength))
    : 1;
  const time = Number.isFinite(input.time) ? input.time : 0;
  const dt = Number.isFinite(input.dt) ? Math.min(0.1, Math.max(0, input.dt)) : 0;
  const motionScale = input.reducedMotion === true ? 0.25 : 1;

  const yawDelta = state.initialized ? wrapDeltaAngle(yaw - state.lastYaw) : 0;
  state.lastYaw = yaw;
  state.initialized = true;

  const yawRate = dt > 1e-4 ? Math.max(-8, Math.min(8, yawDelta / dt)) : 0;
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const fwdSpeed = vx * fwdX + vz * fwdZ;
  const latSpeed = vx * rightX + vz * rightZ;
  const crossWind = (windX * rightX + windZ * rightZ) * windStrength;
  const phase = input.seed * 1.6180339887 * Math.PI * 2;
  const windScale = Math.min(1.5, Math.max(0.45, windStrength));

  // Bank smoothly into turns, with gentle crosswind feathering and lateral drift lean.
  const turnBank = yawRate * 0.14 * (0.45 + Math.min(1.25, Math.abs(fwdSpeed) * 0.22));
  const gustRoll = (Math.sin(time * 1.45 + phase) * 0.045 * windScale + crossWind * 0.05) * 0.85;
  const rawRoll = (turnBank - latSpeed * 0.032 + gustRoll) * motionScale;
  const targetRoll = Math.max(-MAX_FLYER_BANK_RAD, Math.min(MAX_FLYER_BANK_RAD, rawRoll));

  // Pitch gently nose-down while accelerating forward and level out on hover.
  const rawPitch =
    (Math.max(-0.06, Math.min(MAX_FLYER_PITCH_RAD, fwdSpeed * 0.032)) +
      Math.cos(time * 1.9 + phase * 1.3) * 0.028 * windScale) *
    motionScale;
  const targetPitch = Math.max(-MAX_FLYER_PITCH_RAD, Math.min(MAX_FLYER_PITCH_RAD, rawPitch));

  const smooth = dt > 0 ? 1 - Math.exp(-dt * 8) : 1;
  state.roll += (targetRoll - state.roll) * smooth;
  state.pitch += (targetPitch - state.pitch) * smooth;

  // Multi-harmonic buoyant wind bobbing & subtle breeze sway.
  state.bobY =
    (Math.sin(time * 2.35 + phase) * 0.13 + Math.sin(time * 4.2 + phase * 1.7) * 0.042) *
    windScale *
    motionScale;
  const sway = Math.sin(time * 1.6 + phase * 0.85) * 0.06 * windScale * motionScale;
  state.swayX = windX * sway;
  state.swayZ = windZ * sway;

  return state;
}
