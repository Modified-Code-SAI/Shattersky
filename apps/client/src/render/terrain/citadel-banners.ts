/**
 * Sculpted Wind-Swept Heraldic Citadel Banners erected along the four cardinal
 * cobblestone pilgrimage approaches on every sky-island's outer terrace.
 *
 * Strictly placed outside `rimRadius + 0.85` (never overlapping playable tiles,
 * landing rings, brooks, trees, boulders, or diagonal Boss Trophy Monuments).
 *
 * Renders in 2 draw calls total:
 *  1. Static carved stone pedestals, brass poles, crossbars & Starheart finials
 *     sharing `SurfaceLibrary.material({ space: 'object' })`.
 *  2. Single GPU-animated silk pennant mesh (`DoubleSide`) whose forked
 *     swallowtail cloth billows smoothly in the sky wind via a TSL `positionNode`
 *     driven by `atmosphere.time` (0 CPU cost per frame, reduced-motion safe).
 */
import {
  abs,
  attribute,
  clamp,
  float,
  mix,
  positionLocal,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  Vector3,
  type Node,
} from 'three/webgpu';
import type { BiomeId } from '../biomes.ts';
import { ShapeBuilder, type Style } from '../entities/shapes.ts';
import { WHOLE } from '../entities/work.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import {
  brookCourse,
  brookHalfWidth,
  brookSide,
  edgeRadius,
  landHeight,
  type IslandShape,
} from './island-shape.ts';
import type { Scatter } from './woods-shape.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

export interface BannerPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly yaw: number;
  readonly phase: number;
}

export interface BannerBiomePalette {
  readonly cloth: number;
  readonly trim: number;
  readonly emblemGlow: number;
}

export const BANNER_BIOMES: Readonly<Record<BiomeId, BannerBiomePalette>> = {
  highmeadow: { cloth: 0x1e6b52, trim: 0xf0c96a, emblemGlow: 0.24 },
  suncrest: { cloth: 0xb64224, trim: 0xffe082, emblemGlow: 0.3 },
  frostspire: { cloth: 0x2663a6, trim: 0xd8f1ff, emblemGlow: 0.36 },
  stormpeak: { cloth: 0x7c1c1a, trim: 0xffb347, emblemGlow: 0.55 },
};

const _scratch = new Color();

function bannerColourUniform(hex: number) {
  _scratch.setHex(hex);
  return uniform(new Vector3(_scratch.r, _scratch.g, _scratch.b));
}

function setBannerHex(target: Vector3, hex: number): void {
  _scratch.setHex(hex);
  target.set(_scratch.r, _scratch.g, _scratch.b);
}

/** Shared live TSL uniforms for all island heraldic banners across cached grounds. */
export const BANNER_UNIFORMS = {
  cloth: bannerColourUniform(BANNER_BIOMES.highmeadow.cloth),
  trim: bannerColourUniform(BANNER_BIOMES.highmeadow.trim),
  emblemGlow: uniform(BANNER_BIOMES.highmeadow.emblemGlow),
  windActive: uniform(1),
} as const;

export function applyBannerBiome(biome: BiomeId): void {
  const look = BANNER_BIOMES[biome];
  setBannerHex(BANNER_UNIFORMS.cloth.value, look.cloth);
  setBannerHex(BANNER_UNIFORMS.trim.value, look.trim);
  BANNER_UNIFORMS.emblemGlow.value = look.emblemGlow;
}

export function setBannerReducedMotion(reducedMotion: boolean): void {
  BANNER_UNIFORMS.windActive.value = reducedMotion ? 0 : 1;
}

const CARDINAL_ANGLES: readonly number[] = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5];

const PLINTH_STONE: Style = { surface: 'masonry', tint: 0xd8d0c0 };
const POLE_WOOD: Style = { surface: 'timber', tint: 0x5c4330 };
const BRASS_TRIM: Style = { surface: 'metal', tint: 0xeec058, metal: 0.85 };
const FINIAL_GEM: Style = { surface: 'plaster', tint: 0xffe79a, glow: 1.25, metal: 0.25 };

/**
 * Deterministically plans up to 4 cardinal pilgrimage banners strictly on the
 * outer terrace verge (`r >= rimRadius + 0.9`), clear of brooks and trees.
 */
export function planBannerPlacements(shape: IslandShape, scatter: Scatter): BannerPlacement[] {
  const course = brookCourse(shape);
  const placements: BannerPlacement[] = [];

  const hitsBrook = (angle: number, beyond: number): boolean => {
    if (course === null) return false;
    if (beyond < course.from - 1.1) return false;
    const side = Math.abs(brookSide(shape, angle, beyond));
    return side < brookHalfWidth(course, Math.max(beyond, course.from + 0.2)) + 1.5;
  };

  const hitsScatter = (x: number, z: number, treePad: number): boolean => {
    for (const tree of scatter.trees) {
      if (Math.hypot(x - tree.x, z - tree.z) < treePad) return true;
    }
    for (const boulder of scatter.boulders) {
      if (Math.hypot(x - boulder.x, z - boulder.z) < boulder.size + 0.65) return true;
    }
    return false;
  };

  CARDINAL_ANGLES.forEach((baseAngle, idx) => {
    // Search around each cardinal pilgrimage gate so banners frame the approach cleanly outside rimRadius.
    const offsets = [0.08, -0.08, 0.16, -0.16, 0.24, -0.24, 0.34, -0.34, 0.44, -0.44, 0.02, -0.02];
    let placed = false;
    for (const treePad of [1.15, 0.82]) {
      if (placed) break;
      for (const offset of offsets) {
        const angle = baseAngle + offset;
        const shoulder = edgeRadius(shape, angle) - shape.rimRadius;
        if (shoulder < 1.1) continue;
        const candidateBeyonds = [
          Math.min(shoulder - 0.55, 0.82),
          Math.min(shoulder - 0.55, Math.max(0.62, shoulder * 0.32)),
          Math.min(shoulder - 0.55, Math.max(0.62, shoulder * 0.52)),
        ];
        for (const beyond of candidateBeyonds) {
          if (beyond < 0.55 || beyond > shoulder - 0.45) continue;
          if (hitsBrook(angle, beyond)) continue;
          const r = shape.rimRadius + beyond;
          const x = shape.centreX + Math.cos(angle) * r;
          const z = shape.centreZ + Math.sin(angle) * r;
          if (hitsScatter(x, z, treePad)) continue;
          const y = landHeight(shape, x, z) - 0.04;
          placements.push({
            x,
            y,
            z,
            angle,
            // Banner faces radially along the pilgrimage approach.
            yaw: angle,
            phase: idx * 1.57,
          });
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
  });

  return placements;
}

function buildPoleGeometry(placements: readonly BannerPlacement[]): BufferGeometry {
  const builder = new ShapeBuilder();
  for (const p of placements) {
    const outX = Math.cos(p.yaw);
    const outZ = Math.sin(p.yaw);
    const sideX = -outZ;
    const sideZ = outX;

    // Octagonal stone base plinth + brass collar
    builder.drum([p.x, p.y, p.z], 0.44, 0.36, 0.22, 8, PLINTH_STONE, { yaw: p.yaw });
    builder.drum([p.x, p.y + 0.2, p.z], 0.32, 0.28, 0.08, 8, BRASS_TRIM, { yaw: p.yaw });
    // Tall carved mast
    builder.drum([p.x, p.y + 0.26, p.z], 0.085, 0.06, 3.05, 6, POLE_WOOD, { yaw: p.yaw });
    // Decorative gold shaft rings
    builder.drum([p.x, p.y + 1.55, p.z], 0.105, 0.105, 0.08, 6, BRASS_TRIM, { yaw: p.yaw });
    builder.drum([p.x, p.y + 3.08, p.z], 0.11, 0.11, 0.1, 6, BRASS_TRIM, { yaw: p.yaw });
    // Horizontal gilded crossbar (slightly offset outward so hanging silk clears the pole)
    const barX = p.x + outX * 0.14;
    const barY = p.y + 3.1;
    const barZ = p.z + outZ * 0.14;
    builder.box([barX, barY, barZ], [0.09, 0.08, 1.18], BRASS_TRIM, { yaw: p.yaw });
    // End-cap finials on the crossbar
    builder.drum(
      [barX + sideX * 0.62, barY - 0.04, barZ + sideZ * 0.62],
      0.075,
      0.04,
      0.1,
      6,
      BRASS_TRIM,
    );
    builder.drum(
      [barX - sideX * 0.62, barY - 0.04, barZ - sideZ * 0.62],
      0.075,
      0.04,
      0.1,
      6,
      BRASS_TRIM,
    );
    // Crown Starheart spear finial
    builder.drum([p.x, p.y + 3.28, p.z], 0.04, 0.16, 0.2, 4, FINIAL_GEM, { yaw: p.yaw });
    builder.drum([p.x, p.y + 3.48, p.z], 0.16, 0.02, 0.28, 4, FINIAL_GEM, { yaw: p.yaw });
  }
  return builder.build();
}

/**
 * Builds a single merged subdivided swallowtail pennant geometry for all
 * placements, carrying `aBannerWave = (waveDirX, waveDirZ, pinWeight, phase)`.
 */
function buildClothGeometry(placements: readonly BannerPlacement[]): BufferGeometry {
  const cols = 4;
  const rows = 8;
  const vertsPerBanner = (cols + 1) * (rows + 1);
  const quadsPerBanner = cols * rows;

  const positions = new Float32Array(placements.length * vertsPerBanner * 3);
  const normals = new Float32Array(placements.length * vertsPerBanner * 3);
  const uvs = new Float32Array(placements.length * vertsPerBanner * 2);
  const waves = new Float32Array(placements.length * vertsPerBanner * 4);
  const indices: number[] = [];

  const halfWidth = 0.5;
  const height = 1.92;

  placements.forEach((p, bIdx) => {
    const outX = Math.cos(p.yaw);
    const outZ = Math.sin(p.yaw);
    const sideX = -outZ;
    const sideZ = outX;

    const topX = p.x + outX * 0.16;
    const topY = p.y + 3.06;
    const topZ = p.z + outZ * 0.16;
    const baseVertex = bIdx * vertsPerBanner;

    for (let r = 0; r <= rows; r += 1) {
      const v = r / rows;
      // Subtle royal taper toward bottom + forked swallowtail notch at the center hem
      const widthScale = 1 - v * 0.14;
      for (let c = 0; c <= cols; c += 1) {
        const u = c / cols;
        const centered = u * 2 - 1; // -1..+1 across banner width
        const centerDist = Math.abs(centered);
        // Classic heraldic swallowtail V-cut along bottom 26% of pennant
        const notch = Math.max(0, 1 - centerDist * 1.15) * 0.34 * Math.max(0, (v - 0.55) / 0.45);
        const drop = (v - notch) * height;
        const along = centered * halfWidth * widthScale;

        const vx = topX + sideX * along;
        const vy = topY - drop;
        const vz = topZ + sideZ * along;

        const vi = baseVertex + r * (cols + 1) + c;
        positions[vi * 3] = vx;
        positions[vi * 3 + 1] = vy;
        positions[vi * 3 + 2] = vz;

        normals[vi * 3] = outX;
        normals[vi * 3 + 1] = 0;
        normals[vi * 3 + 2] = outZ;

        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;

        // Pin strictly at crossbar (v=0), billowing quadratically toward the free swallowtail hem.
        const pinWeight = v * v;
        waves[vi * 4] = outX;
        waves[vi * 4 + 1] = outZ;
        waves[vi * 4 + 2] = pinWeight;
        waves[vi * 4 + 3] = p.phase;
      }
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = baseVertex + r * (cols + 1) + c;
        const b = a + 1;
        const d = a + (cols + 1);
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
  });

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setAttribute('aBannerWave', new BufferAttribute(waves, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  if (quadsPerBanner <= 0) geo.computeBoundingBox();
  return geo;
}

export function createBannerClothMaterial(atmosphere: Atmosphere): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.side = DoubleSide;

  const coord: Vec2Node = uv();
  const waveAttr: Vec4Node = attribute('aBannerWave', 'vec4');
  const pinWeight: FloatNode = waveAttr.z;
  const phase: FloatNode = waveAttr.w;

  // Dual-harmonic wind gust traveling down the silk pennant in GPU vertex space.
  const t: FloatNode = atmosphere.time;
  const primaryWave: FloatNode = sin(t.mul(3.1).sub(coord.y.mul(4.8)).add(phase));
  const rippleWave: FloatNode = sin(
    t.mul(5.4).sub(coord.y.mul(8.2)).add(coord.x.mul(2.8)).add(phase.mul(1.7)),
  );
  const gust: FloatNode = float(0.18).add(primaryWave.mul(0.24)).add(rippleWave.mul(0.08));
  const activePin: FloatNode = pinWeight.mul(BANNER_UNIFORMS.windActive);
  const sway: FloatNode = gust.mul(activePin);
  const lift: FloatNode = activePin.mul(0.08).mul(primaryWave.mul(0.5).add(0.5));

  material.positionNode = positionLocal.add(vec3(waveAttr.x.mul(sway), lift, waveAttr.y.mul(sway)));

  // Woven royal silk cloth + golden border frame + Starheart diamond sigil in the center.
  const edgeU: FloatNode = abs(coord.x.sub(0.5));
  const sideBorder: FloatNode = smoothstep(0.36, 0.43, edgeU);
  const topBorder: FloatNode = smoothstep(0.05, 0.11, coord.y).oneMinus();
  const hemBorder: FloatNode = smoothstep(0.84, 0.93, coord.y);
  const borderMask: FloatNode = clamp(sideBorder.add(topBorder).add(hemBorder.mul(0.75)), 0, 1);

  // Central Starheart lozenge emblem with crisp inner diamond highlight (ascending smoothstep for ANGLE/WebGL2 safety).
  const dx: FloatNode = abs(coord.x.sub(0.5)).mul(2.4);
  const dy: FloatNode = abs(coord.y.sub(0.39)).mul(3.3);
  const diamondDist: FloatNode = dx.add(dy);
  const diamondOuter: FloatNode = smoothstep(0.48, 0.58, diamondDist).oneMinus();
  const diamondInner: FloatNode = smoothstep(0.22, 0.32, diamondDist).oneMinus();
  const sigilRing: FloatNode = clamp(diamondOuter.sub(diamondInner.mul(0.65)), 0, 1);
  const sigilCore: FloatNode = smoothstep(0.08, 0.18, diamondDist).oneMinus();

  const goldMask: FloatNode = clamp(borderMask.mul(0.88).add(sigilRing).add(sigilCore), 0, 1);
  // Subtle vertical satin weave shading + soft breeze fold highlight
  const foldShade: FloatNode = mix(
    float(0.84),
    float(1.12),
    primaryWave.mul(0.5).add(0.5).mul(pinWeight),
  );
  const baseCloth: Vec3Node = BANNER_UNIFORMS.cloth.mul(foldShade);
  const trimColour: Vec3Node = BANNER_UNIFORMS.trim;

  material.colorNode = mix(baseCloth, trimColour, goldMask);
  material.roughnessNode = mix(float(0.68), float(0.28), goldMask);
  material.metalnessNode = mix(float(0.04), float(0.74), goldMask);
  // Subtle warm embroidery glow so the Starheart sigil stays crisp even in Frostspire/Stormpeak twilight.
  material.emissiveNode = trimColour
    .mul(sigilRing.mul(0.55).add(sigilCore.mul(1.1)))
    .mul(BANNER_UNIFORMS.emblemGlow)
    .mul(atmosphere.glow);

  return material;
}

export class CitadelBanners {
  readonly group = new Group();
  readonly placements: readonly BannerPlacement[];

  readonly #poleMesh: Mesh | null = null;
  readonly #clothMesh: Mesh | null = null;
  readonly #clothMaterial: MeshStandardNodeMaterial | null = null;
  readonly #ownsClothMaterial: boolean;

  constructor(
    shape: IslandShape,
    scatter: Scatter,
    surfaces: SurfaceLibrary,
    atmosphere: Atmosphere,
    sharedClothMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'citadel heraldic banners';
    this.#ownsClothMaterial = sharedClothMaterial === undefined;
    this.placements = planBannerPlacements(shape, scatter);
    if (this.placements.length === 0) return;

    const poleGeo = buildPoleGeometry(this.placements);
    const poleMesh = new Mesh(poleGeo, surfaces.material({ space: 'object' }));
    poleMesh.name = 'citadel banner standards';
    poleMesh.castShadow = true;
    poleMesh.receiveShadow = true;
    poleMesh.userData.flash = 0;
    poleMesh.userData.built = WHOLE;
    poleMesh.userData.weave = -1;
    poleMesh.userData.tier = 0;
    poleMesh.userData.damage = 0;
    this.#poleMesh = poleMesh;

    const clothGeo = buildClothGeometry(this.placements);
    this.#clothMaterial = sharedClothMaterial ?? createBannerClothMaterial(atmosphere);
    const clothMesh = new Mesh(clothGeo, this.#clothMaterial);
    clothMesh.name = 'citadel banner silk';
    clothMesh.castShadow = true;
    clothMesh.receiveShadow = true;
    this.#clothMesh = clothMesh;

    this.group.add(poleMesh, clothMesh);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#poleMesh?.geometry.dispose();
    this.#clothMesh?.geometry.dispose();
    if (this.#ownsClothMaterial) this.#clothMaterial?.dispose();
  }
}
