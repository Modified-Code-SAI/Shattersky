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
  dot,
  float,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  pow,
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
 * Builds one lightweight Style B sculpted sailing skyship geometry (~260 tris)
 * with tapered octagonal canvas dirigible envelope, brass girdle bands, curved
 * timber gondola hull, tail stabilizer fins, glowing Aether stern lantern, and
 * fluttering swept lateen sails tagged with `sailWeight` for GPU breeze sway.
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

  /** Adds a sculpted tapered elliptical ring loft along Z (for the airship envelope & hull). */
  const pushLoft = (
    rings: readonly {
      readonly z: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly hex: number;
    }[],
    sides: number,
  ): void => {
    const ringPts = (ring: (typeof rings)[number]): P3[] => {
      const pts: P3[] = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
        pts.push([Math.cos(a) * ring.rx, ring.cy + Math.sin(a) * ring.ry, ring.z]);
      }
      return pts;
    };
    for (let r = 0; r < rings.length - 1; r++) {
      const r0 = rings[r]!;
      const r1 = rings[r + 1]!;
      const p0 = ringPts(r0);
      const p1 = ringPts(r1);
      const hex = r1.hex;
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const a = p0[i]!;
        const b = p0[next]!;
        const c = p1[next]!;
        const d = p1[i]!;
        if (r0.rx > 0.01 || r0.ry > 0.01) pushTri(a, b, c, hex, 0);
        if (r1.rx > 0.01 || r1.ry > 0.01) pushTri(a, c, d, hex, 0);
      }
    }
  };

  // Sculpted 8-sided tapered dirigible gas envelope (+Z bow to -Z stern, ~112 tris).
  // Warm parchment-ivory ribs, salmon-terracotta mid-stripe, and brushed-brass nose/tail caps.
  pushLoft(
    [
      { z: 4.35, cy: 3.35, rx: 0.0, ry: 0.0, hex: 0xe2b45c },
      { z: 3.35, cy: 3.35, rx: 0.78, ry: 0.72, hex: 0xe2b45c },
      { z: 2.05, cy: 3.38, rx: 1.38, ry: 1.24, hex: 0xefe3c6 },
      { z: 0.65, cy: 3.4, rx: 1.56, ry: 1.38, hex: 0xc86448 },
      { z: -0.65, cy: 3.38, rx: 1.52, ry: 1.34, hex: 0xefe3c6 },
      { z: -2.25, cy: 3.35, rx: 1.15, ry: 1.02, hex: 0xe2d2b0 },
      { z: -3.55, cy: 3.32, rx: 0.56, ry: 0.5, hex: 0xd6a64c },
      { z: -4.45, cy: 3.32, rx: 0.0, ry: 0.0, hex: 0xd6a64c },
    ],
    8,
  );

  // Sculpted curved wooden skyship gondola hull (6-sided tapered boat keel, ~48 tris).
  pushLoft(
    [
      { z: 3.35, cy: 0.42, rx: 0.0, ry: 0.0, hex: 0xc86448 },
      { z: 1.85, cy: 0.12, rx: 0.68, ry: 0.46, hex: 0x8a5d3b },
      { z: 0.0, cy: 0.02, rx: 0.86, ry: 0.54, hex: 0x7a5032 },
      { z: -1.75, cy: 0.22, rx: 0.72, ry: 0.5, hex: 0x9c6e46 },
      { z: -2.65, cy: 0.45, rx: 0.0, ry: 0.0, hex: 0x38bdf8 },
    ],
    6,
  );

  // Glowing Aether stern thruster beacon (small diamond octahedron, 8 tris).
  const gTop: P3 = [0, 0.78, -2.72];
  const gBot: P3 = [0, 0.14, -2.72];
  const gL: P3 = [-0.3, 0.46, -2.72];
  const gR: P3 = [0.3, 0.46, -2.72];
  const gBack: P3 = [0, 0.46, -3.15];
  const gFront: P3 = [0, 0.46, -2.35];
  pushTri(gTop, gR, gBack, 0x38bdf8, 0);
  pushTri(gR, gBot, gBack, 0x38bdf8, 0);
  pushTri(gBot, gL, gBack, 0x38bdf8, 0);
  pushTri(gL, gTop, gBack, 0x38bdf8, 0);
  pushTri(gTop, gFront, gR, 0x38bdf8, 0);
  pushTri(gR, gFront, gBot, 0x38bdf8, 0);
  pushTri(gBot, gFront, gL, 0x38bdf8, 0);
  pushTri(gL, gFront, gTop, 0x38bdf8, 0);

  // Diagonal brass suspension rigging fins joining hull and balloon (8 tris).
  for (const side of [-1, 1]) {
    const hF: P3 = [side * 0.62, 0.48, 1.15];
    const hB: P3 = [side * 0.58, 0.52, -1.15];
    const eF: P3 = [side * 1.12, 2.38, 1.05];
    const eB: P3 = [side * 1.08, 2.38, -1.05];
    pushTri(hF, eF, hB, 0xc99c4a, 0);
    pushTri(hB, eF, eB, 0xc99c4a, 0);
  }

  // Swept crimson & brass tail stabilizer fins on the balloon stern (12 tris).
  const finTopA: P3 = [0, 4.18, -2.15];
  const finTopB: P3 = [0, 5.05, -3.65];
  const finTopC: P3 = [0, 3.62, -3.85];
  pushTri(finTopA, finTopB, finTopC, 0xc86448, 0.35);
  pushTri(finTopA, finTopC, finTopB, 0xc86448, 0.35);
  for (const side of [-1, 1]) {
    const fA: P3 = [side * 0.9, 3.35, -2.2];
    const fB: P3 = [side * 2.15, 3.45, -3.55];
    const fC: P3 = [side * 0.45, 3.32, -3.9];
    pushTri(fA, fB, fC, 0xe8c070, 0.35);
    pushTri(fA, fC, fB, 0xe8c070, 0.35);
  }

  // Twin billowing swept lateen wing-sails & stern pennant (sailWeight = 1 -> GPU breeze flutter, 10 tris).
  for (const side of [-1, 1]) {
    const rootTop: P3 = [side * 0.72, 1.72, 0.95];
    const rootBot: P3 = [side * 0.72, 0.46, 0.85];
    const wingTip: P3 = [side * 3.1, 1.38, -0.7];
    const wingBack: P3 = [side * 2.15, 0.32, -1.45];
    pushTri(rootTop, wingTip, rootBot, 0xf7eed8, 1);
    pushTri(rootTop, rootBot, wingTip, 0xf7eed8, 1);
    pushTri(rootBot, wingTip, wingBack, 0xeadbc0, 1);
    pushTri(rootBot, wingBack, wingTip, 0xeadbc0, 1);
  }
  const penTop: P3 = [0, 3.68, -4.15];
  const penBot: P3 = [0, 2.95, -4.15];
  const penTip: P3 = [0, 3.32, -5.6];
  pushTri(penTop, penBot, penTip, 0xc86448, 1);
  pushTri(penTop, penTip, penBot, 0xc86448, 1);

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
  // Luminance-preserving re-mapping avoids channel-ratio clamping artifacts (e.g. green Frostspire islets).
  const greenery = smoothstep(0.85, 1.08, tint.g.div(max(tint.r, 0.001)));
  const rockScale = clamp(PALETTE_UNIFORMS.stone.div(BASE_STONE), vec3(0.25), vec3(2.5));
  const vertexLuma = dot(tint, vec3(0.299, 0.587, 0.114));
  const baseGrassLuma = dot(BASE_GRASS, vec3(0.299, 0.587, 0.114));
  const lumaRatio = clamp(vertexLuma.div(max(baseGrassLuma, 0.015)), 0.45, 1.48);
  const remappedGrass = PALETTE_UNIFORMS.grassMid.mul(lumaRatio);
  const facing = normalize(normalGeometry);
  const snowDusted = mix(
    remappedGrass,
    vec3(0.88, 0.94, 0.99),
    smoothstep(0.35, 0.85, facing.y).mul(PALETTE_UNIFORMS.snowCap).mul(0.55),
  );
  const biometint = mix(tint.mul(rockScale), snowDusted, greenery);

  // Broad strokes of lighter and darker, as on everything else, but wider:
  // from this far off a fine stroke would only be noise.
  const dab: Vec4Node = texture(noise, at.xz.mul(0.045).add(at.y.mul(0.06)));
  const fleck: Vec4Node = texture(noise, at.xz.mul(0.16).add(at.y.mul(0.11)));
  // And drifts as wide as a meadow, which the few points of a far island cannot carry.
  const broad: Vec4Node = texture(noise, at.xz.mul(0.013));
  material.colorNode = wash(biometint, dab.r, fleck.g).mul(mix(float(0.86), float(1.1), broad.b));
  // 0-draw-call Aether levitation underside core veins & sunlit horizon cliff catchlights.
  const underside = smoothstep(-0.22, 0.28, facing.y).oneMinus();
  const calderaUnder = underside.mul(PALETTE_UNIFORMS.calderaGlow);
  const liftPulse = sin(atmosphere.time.mul(1.15).add(afloat.x)).mul(0.18).add(0.82);
  const liftVein = smoothstep(0.46, 0.84, fleck.r.mul(0.65).add(dab.g.mul(0.35)))
    .mul(underside)
    .mul(greenery.oneMinus())
    .mul(liftPulse);
  const sunCatch = pow(max(dot(facing, atmosphere.sunDirection), 1e-5), float(2.6))
    .mul(smoothstep(0.12, 0.72, facing.y))
    .mul(
      mix(
        float(0.09),
        float(0.16),
        PALETTE_UNIFORMS.snowCap.add(PALETTE_UNIFORMS.desertSheen).clamp(0, 1),
      ),
    );
  material.emissiveNode = vec3(1.1, 0.3, 0.06)
    .mul(calderaUnder)
    .mul(0.32)
    .add(PALETTE_UNIFORMS.veinColour.mul(liftVein).mul(0.42).mul(atmosphere.glow))
    .add(atmosphere.sunColour.rgb.mul(sunCatch).mul(atmosphere.glow));
  material.roughnessNode = float(0.94);
  material.metalnessNode = float(0);
  return material;
}
