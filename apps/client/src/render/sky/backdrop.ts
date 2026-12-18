/**
 * The far view on screen: the neighbouring islands and the islets of rock
 * that float between them and yours.
 *
 * `backdrop-plan.ts` decides where each one goes and `backdrop-shape.ts`
 * builds and paints them. This file draws them, all as one mesh in one
 * drawing command. They are far off, so they are kept cheap: no shadows, and
 * the haze of the air does most of the painting. Each rises and sinks a
 * little as it floats, which the graphics card does.
 */
import {
  attribute,
  clamp,
  cos,
  float,
  max,
  mix,
  positionGeometry,
  sin,
  smoothstep,
  texture,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { wash } from '../materials/paint.ts';
import { seededRandom } from '../noise.ts';
import { ISLAND_COLOURS, PALETTE_UNIFORMS } from '../terrain/palette.ts';
import type { Atmosphere } from './atmosphere.ts';
import { CLEAR_OF_RIM, planBackdrop, type Floating, type Home } from './backdrop-plan.ts';
import { buildBackdropGeometry, type FarDetail } from './backdrop-shape.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

const _baseStone = new Color(ISLAND_COLOURS.stone);
const _baseGrass = new Color(ISLAND_COLOURS.grassMid);
const BASE_STONE = vec3(
  Math.max(0.02, _baseStone.r),
  Math.max(0.02, _baseStone.g),
  Math.max(0.02, _baseStone.b),
);
const BASE_GRASS = vec3(
  Math.max(0.02, _baseGrass.r),
  Math.max(0.02, _baseGrass.g),
  Math.max(0.02, _baseGrass.b),
);

/** One ambient trade skyship lane drifting gracefully between distant horizon islands. */
export interface AmbientSkyshipRoute {
  readonly fromX: number;
  readonly fromY: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toY: number;
  readonly toZ: number;
  /** Outward perpendicular arc bulge so ships sweep gracefully clear of the home island. */
  readonly arcX: number;
  readonly arcZ: number;
  /** Cruise speed in cycles per second. */
  readonly speed: number;
  /** Initial phase along the closed loop (`0..1`). */
  readonly phase: number;
  /** Scale multiplier (`0.8..1.25`). */
  readonly scale: number;
  /** Vertical bob amplitude in tiles. */
  readonly bob: number;
}

/**
 * Deterministically plans 3–4 graceful ambient skyship trade lanes connecting
 * distant neighbour islands while remaining strictly clear of the home island.
 */
export function planAmbientSkyshipRoutes(
  home: Home,
  placed: readonly Floating[],
): AmbientSkyshipRoute[] {
  const islands = placed.filter((entry) => entry.kind === 'island');
  if (islands.length < 2) return [];
  const random = seededRandom(home.seed * 73 + 419);
  const safeRadius = home.rimRadius + CLEAR_OF_RIM + 22;
  const routes: AmbientSkyshipRoute[] = [];

  for (let i = 0; i < islands.length; i++) {
    const a = islands[i];
    const b = islands[(i + 1) % islands.length];
    if (a === undefined || b === undefined) continue;

    // Midpoint pushed outward from home island so the curved trade route stays on the horizon.
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    let outX = midX - home.centreX;
    let outZ = midZ - home.centreZ;
    const outLen = Math.hypot(outX, outZ);
    if (outLen < 1e-4) {
      outX = -(b.z - a.z);
      outZ = b.x - a.x;
      const altLen = Math.hypot(outX, outZ) || 1;
      outX /= altLen;
      outZ /= altLen;
    } else {
      outX /= outLen;
      outZ /= outLen;
    }
    const push = Math.max(26, safeRadius - outLen + 18) + random() * 14;
    const cruiseY = Math.max(a.y, b.y) + 12 + random() * 9;

    routes.push({
      fromX: a.x,
      fromY: cruiseY,
      fromZ: a.z,
      toX: b.x,
      toY: cruiseY + (random() - 0.5) * 4,
      toZ: b.z,
      arcX: outX * push,
      arcZ: outZ * push,
      speed: 0.0085 + random() * 0.0045,
      phase: random(),
      scale: 0.9 + random() * 0.32,
      bob: 0.45 + random() * 0.35,
    });
  }
  return routes;
}

const _shipColor = new Color();

/**
 * Builds one lightweight Style B low-poly sailing skyship geometry (~150 tris)
 * with planked hull, salmon keel trim, overhead canvas envelope, brushed-brass
 * struts, and fluttering lateen sails tagged with `sailWeight` for GPU sway.
 */
export function buildAmbientSkyshipGeometry(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const sailWeights: number[] = [];

  type P3 = readonly [number, number, number];
  const pushTri = (a: P3, b: P3, c: P3, hex: number, sail: number): void => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    _shipColor.setHex(hex);
    for (const pt of [a, b, c]) {
      positions.push(pt[0], pt[1], pt[2]);
      normals.push(nx, ny, nz);
      colours.push(_shipColor.r, _shipColor.g, _shipColor.b);
      sailWeights.push(sail);
    }
  };
  const pushBox = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    hex: number,
    sail = 0,
  ): void => {
    const hx = w * 0.5;
    const hy = h * 0.5;
    const hd = d * 0.5;
    const v: readonly P3[] = [
      [cx - hx, cy - hy, cz - hd],
      [cx + hx, cy - hy, cz - hd],
      [cx + hx, cy + hy, cz - hd],
      [cx - hx, cy + hy, cz - hd],
      [cx - hx, cy - hy, cz + hd],
      [cx + hx, cy - hy, cz + hd],
      [cx + hx, cy + hy, cz + hd],
      [cx - hx, cy + hy, cz + hd],
    ];
    const faces: readonly (readonly [number, number, number, number])[] = [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [0, 4, 7, 3],
      [5, 1, 2, 6],
      [3, 7, 6, 2],
      [0, 1, 5, 4],
    ];
    for (const [i0, i1, i2, i3] of faces) {
      const a = v[i0]!;
      const b = v[i1]!;
      const c = v[i2]!;
      const e = v[i3]!;
      pushTri(a, b, c, hex, sail);
      pushTri(a, c, e, hex, sail);
    }
  };

  // Planked timber hull + salmon-terracotta keel prow (+Z is bow).
  pushBox(0, 0, -0.2, 1.5, 0.95, 4.6, 0x8a5e3c);
  pushBox(0, -0.42, 0.0, 0.9, 0.36, 4.8, 0xc86950);
  // Pointed bowsprit prow.
  const prowTip: P3 = [0, 0.35, 3.6];
  const bowTL: P3 = [-0.72, 0.45, 2.1];
  const bowTR: P3 = [0.72, 0.45, 2.1];
  const bowB: P3 = [0, -0.5, 2.1];
  pushTri(bowTL, bowTR, prowTip, 0xc86950, 0);
  pushTri(bowTR, bowB, prowTip, 0x7d5231, 0);
  pushTri(bowB, bowTL, prowTip, 0x7d5231, 0);
  // Stern cabin + luminous Aether stern lantern.
  pushBox(0, 0.72, -1.65, 1.15, 0.7, 1.35, 0xb88b5a);
  pushBox(0, 1.12, -1.65, 1.32, 0.16, 1.5, 0xc86950);
  pushBox(0, 0.12, -2.65, 0.42, 0.42, 0.42, 0x38bdf8);

  // Overhead canvas buoyancy balloon + brushed-brass ribs.
  pushBox(0, 3.35, 0.1, 2.3, 2.0, 6.2, 0xefe5ce);
  pushBox(0, 3.35, 0.1, 2.42, 2.1, 0.9, 0xc86950);
  pushBox(0, 3.35, 2.2, 1.6, 1.35, 1.5, 0xf4cd78);
  pushBox(0, 3.35, -2.8, 1.45, 1.25, 1.4, 0xe4d5b6);
  // Rigging masts connecting hull & gas bag.
  pushBox(-0.68, 1.75, 1.1, 0.1, 2.4, 0.1, 0xf4cd78);
  pushBox(0.68, 1.75, 1.1, 0.1, 2.4, 0.1, 0xf4cd78);
  pushBox(-0.68, 1.75, -1.1, 0.1, 2.4, 0.1, 0xf4cd78);
  pushBox(0.68, 1.75, -1.1, 0.1, 2.4, 0.1, 0xf4cd78);

  // Twin billowing lateen side-sails & stern pennant (sailWeight = 1 -> GPU breeze flutter).
  for (const side of [-1, 1]) {
    const rootTop: P3 = [side * 0.75, 1.75, 0.85];
    const rootBot: P3 = [side * 0.75, 0.4, 0.85];
    const wingTip: P3 = [side * 2.95, 1.25, -0.75];
    const wingBack: P3 = [side * 2.1, 0.2, -1.4];
    pushTri(rootTop, wingTip, rootBot, 0xf7eed8, 1);
    pushTri(rootTop, rootBot, wingTip, 0xf7eed8, 1);
    pushTri(rootBot, wingTip, wingBack, 0xede0c2, 1);
    pushTri(rootBot, wingBack, wingTip, 0xede0c2, 1);
  }
  // Trailing salmon-brass stern pennant.
  const penTop: P3 = [0, 4.1, -3.5];
  const penBot: P3 = [0, 2.6, -3.5];
  const penTip: P3 = [0, 3.35, -5.2];
  pushTri(penTop, penBot, penTip, 0xc86950, 1);
  pushTri(penTop, penTip, penBot, 0xc86950, 1);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setAttribute('sailWeight', new BufferAttribute(new Float32Array(sailWeights), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Lightweight TSL material for horizon sailing skyships with GPU-animated fluttering sails. */
export function createAmbientSkyshipMaterial(atmosphere: Atmosphere): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint: Vec3Node = attribute('color', 'vec3');
  const sail = attribute('sailWeight', 'float');
  const local: Vec3Node = positionGeometry;

  const flutterX = sin(atmosphere.time.mul(3.4).add(local.z.mul(1.8)))
    .mul(sail)
    .mul(float(0.16));
  const flutterY = cos(atmosphere.time.mul(2.5).add(local.x.mul(1.5)))
    .mul(sail)
    .mul(float(0.06));
  material.positionNode = local.add(vec3(flutterX, flutterY, float(0)));
  material.colorNode = tint;
  material.roughnessNode = float(0.86);
  material.metalnessNode = float(0.08);
  // Stern Aether lantern vertices have dominant blue > red; softly illuminate them across the horizon.
  const lanternMask = smoothstep(float(0.25), float(0.65), tint.b.sub(tint.r));
  material.emissiveNode = tint.mul(lanternMask).mul(atmosphere.glow).mul(float(1.8));
  return material;
}

const _shipPos = new Vector3();
const _shipNext = new Vector3();
const _shipScale = new Vector3();
const _shipEuler = new Euler(0, 0, 0, 'YXZ');
const _shipQuat = new Quaternion();
const _shipMatrix = new Matrix4();

function sampleRoutePoint(route: AmbientSkyshipRoute, u: number, out: Vector3): Vector3 {
  // Smooth closed loop: outbound along outer arc (0..0.5), return slightly higher/wider (0.5..1).
  const phase = ((u % 1) + 1) % 1;
  const returning = phase >= 0.5;
  const t = returning ? (phase - 0.5) * 2 : phase * 2;
  const s = t * t * (3 - 2 * t);
  const startX = returning ? route.toX : route.fromX;
  const startY = returning ? route.toY : route.fromY;
  const startZ = returning ? route.toZ : route.fromZ;
  const endX = returning ? route.fromX : route.toX;
  const endY = returning ? route.fromY : route.toY;
  const endZ = returning ? route.fromZ : route.toZ;
  const arch = Math.sin(s * Math.PI);
  const arcSign = returning ? 1.35 : 0.9;
  return out.set(
    startX + (endX - startX) * s + route.arcX * arch * arcSign,
    startY + (endY - startY) * s + (returning ? 3.2 * arch : 0),
    startZ + (endZ - startZ) * s + route.arcZ * arch * arcSign,
  );
}

export class Backdrop {
  readonly group = new Group();

  readonly #mesh: Mesh;
  readonly #material: MeshStandardNodeMaterial;
  readonly #ownsMaterial: boolean;
  readonly #routes: readonly AmbientSkyshipRoute[];
  readonly #skyships: InstancedMesh | null;
  readonly #skyshipMaterial: MeshStandardNodeMaterial | null;

  constructor(
    home: Home,
    detail: FarDetail,
    noise: Texture,
    atmosphere: Atmosphere,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'far view';
    this.#ownsMaterial = sharedMaterial === undefined;
    this.#material = sharedMaterial ?? createFarMaterial(noise, atmosphere);
    const placed = planBackdrop(home);
    this.#mesh = new Mesh(buildBackdropGeometry(placed, detail), this.#material);
    this.#mesh.name = 'far islands';
    // Too far off to shade the island or be shaded by it.
    this.#mesh.castShadow = false;
    this.#mesh.receiveShadow = false;
    // They are all round the island, so some of them are always in view.
    this.#mesh.frustumCulled = false;
    // Distant and soft: they stay out of the cheap first pass (see layers.ts).
    this.#mesh.layers.set(LAYER_FINE);
    this.group.add(this.#mesh);

    // Lightweight grouped ambient sailing skyships drifting between horizon islands (1 draw call).
    this.#routes = planAmbientSkyshipRoutes(home, placed);
    if (this.#routes.length > 0) {
      this.#skyshipMaterial = createAmbientSkyshipMaterial(atmosphere);
      const shipGeo = buildAmbientSkyshipGeometry();
      const instanced = new InstancedMesh(shipGeo, this.#skyshipMaterial, this.#routes.length);
      instanced.name = 'far skyships';
      instanced.castShadow = false;
      instanced.receiveShadow = false;
      instanced.frustumCulled = false;
      instanced.layers.set(LAYER_FINE);
      instanced.instanceMatrix.setUsage(DynamicDrawUsage);
      this.#skyships = instanced;
      this.group.add(instanced);
      this.update(0, false);
    } else {
      this.#skyships = null;
      this.#skyshipMaterial = null;
    }
  }

  /** Number of ambient sailing skyships drifting along distant horizon trade routes. */
  get skyshipCount(): number {
    return this.#routes.length;
  }

  /** Advances ambient horizon skyships along their smooth trade routes. */
  update(time: number, reducedMotion = false): void {
    const mesh = this.#skyships;
    if (mesh === null) return;
    const t = Number.isFinite(time) ? time : 0;
    const speedScale = reducedMotion ? 0.35 : 1;
    const bobScale = reducedMotion ? 0.25 : 1;

    for (let i = 0; i < this.#routes.length; i++) {
      const route = this.#routes[i];
      if (route === undefined) continue;
      const u = route.phase + t * route.speed * speedScale;
      sampleRoutePoint(route, u, _shipPos);
      sampleRoutePoint(route, u + 0.004, _shipNext);

      const dx = _shipNext.x - _shipPos.x;
      const dz = _shipNext.z - _shipPos.z;
      const yaw = Math.hypot(dx, dz) > 1e-5 ? Math.atan2(dx, dz) : 0;
      const roll = Math.sin(t * 0.55 + i * 2.1) * 0.07 * bobScale;
      const pitch = Math.cos(t * 0.42 + i * 1.3) * 0.035 * bobScale;
      _shipPos.y += Math.sin(t * 0.8 + i * 1.9) * route.bob * bobScale;

      _shipEuler.set(pitch, yaw, roll, 'YXZ');
      _shipQuat.setFromEuler(_shipEuler);
      _shipScale.setScalar(route.scale);
      _shipMatrix.compose(_shipPos, _shipQuat, _shipScale);
      mesh.setMatrixAt(i, _shipMatrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh.geometry.dispose();
    if (this.#ownsMaterial) this.#material.dispose();
    if (this.#skyships !== null) {
      this.#skyships.geometry.dispose();
      this.#skyships.dispose();
    }
    this.#skyshipMaterial?.dispose();
  }
}

export function createFarMaterial(
  noise: Texture,
  atmosphere: Atmosphere,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint: Vec3Node = attribute('color', 'vec3');
  const afloat: Vec2Node = attribute('afloat', 'vec2');
  // The mesh is built in world space, so a point's own position is where it floats.
  const at: Vec3Node = positionGeometry;

  // A slow rise and fall, each thing in its own time: about once in twenty seconds.
  const rise = sin(atmosphere.time.mul(0.3).add(afloat.x)).mul(afloat.y);
  material.positionNode = at.add(vec3(0, rise, 0));

  // Retint baked Highmeadow vertex colours to match the active biome's rock and meadow palette.
  const greenery = smoothstep(0.85, 1.08, tint.g.div(max(tint.r, 0.001)));
  const rockScale = clamp(PALETTE_UNIFORMS.stone.div(BASE_STONE), vec3(0.25), vec3(2.5));
  const grassScale = clamp(PALETTE_UNIFORMS.grassMid.div(BASE_GRASS), vec3(0.25), vec3(2.5));
  const biometint = tint.mul(mix(rockScale, grassScale, greenery));

  // Broad strokes of lighter and darker, as on everything else, but wider:
  // from this far off a fine stroke would only be noise.
  const dab: Vec4Node = texture(noise, at.xz.mul(0.045).add(at.y.mul(0.06)));
  const fleck: Vec4Node = texture(noise, at.xz.mul(0.16).add(at.y.mul(0.11)));
  // And drifts as wide as a meadow, which the few points of a far island cannot carry.
  const broad: Vec4Node = texture(noise, at.xz.mul(0.013));
  material.colorNode = wash(biometint, dab.r, fleck.g).mul(mix(float(0.86), float(1.1), broad.b));
  material.roughnessNode = float(0.94);
  material.metalnessNode = float(0);
  return material;
}
