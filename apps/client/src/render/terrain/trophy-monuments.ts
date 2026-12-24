/**
 * 3D Citadel Boss Trophy Monuments erected around the Home Citadel & Menu
 * Diorama outer terrace as the player conquers each of the four Act Boss
 * Fortresses (`hm-3`, `sc-3`, `fs-3`, `sp-3`).
 *
 * Strictly placed outside `rimRadius + 2.1` tiles so gameplay footprints and
 * landing rings are never obstructed, rendered in at most 2 draw calls
 * (static plinths + animated levitating/spinning golden finials).
 */
import { type BufferGeometry, Group, Mesh } from 'three/webgpu';
import { ShapeBuilder, type Style } from '../entities/shapes.ts';
import { WHOLE } from '../entities/work.ts';
import type { Particles } from '../fx/particles.ts';
import type { SurfaceLibrary } from '../materials/surface.ts';
import { edgeRadius, landHeight, type IslandShape } from './island-shape.ts';

export type BossMissionId = 'hm-3' | 'sc-3' | 'fs-3' | 'sp-3';

export const BOSS_TROPHY_ORDER: readonly BossMissionId[] = ['hm-3', 'sc-3', 'fs-3', 'sp-3'];

export interface TrophyPlacement {
  readonly missionId: BossMissionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly glowHex: number;
}

const TROPHY_ANGLES: Readonly<
  Record<BossMissionId, { readonly angle: number; readonly glowHex: number }>
> = {
  'hm-3': { angle: -Math.PI * 0.72, glowHex: 0x6ce89c },
  'sc-3': { angle: -Math.PI * 0.28, glowHex: 0xffc65c },
  'fs-3': { angle: Math.PI * 0.28, glowHex: 0x7ee4ff },
  'sp-3': { angle: Math.PI * 0.72, glowHex: 0xd18aff },
};

const MARBLE_PLINTH: Style = { surface: 'masonry', tint: 0xd8d2c4 };
const OBSIDIAN_PLINTH: Style = { surface: 'stone', tint: 0x2d3240 };
const GOLD_RELIEF: Style = { surface: 'metal', tint: 0xf0c256, metal: 0.85 };
const EMERALD_GEM: Style = { surface: 'plaster', tint: 0x62f09a, glow: 1.35, metal: 0.2 };
const SOLAR_GEM: Style = { surface: 'plaster', tint: 0xffc95c, glow: 1.45, metal: 0.3 };
const GLACIAL_GEM: Style = { surface: 'plaster', tint: 0x8ae6ff, glow: 1.35, metal: 0.35 };
const CROWN_GEM: Style = { surface: 'plaster', tint: 0xd68cff, glow: 1.55, metal: 0.3 };

/** Computes deterministic outer-terrace world anchors strictly on solid island shoulders for unlocked Boss Trophy Monuments. */
export function planTrophyPlacements(
  shape: IslandShape,
  conqueredBossIds: readonly string[],
): TrophyPlacement[] {
  const unique = new Set(conqueredBossIds);
  const placements: TrophyPlacement[] = [];
  for (const missionId of BOSS_TROPHY_ORDER) {
    if (!unique.has(missionId)) continue;
    const spec = TROPHY_ANGLES[missionId];
    // Scan around the quadrant target angle to pick the widest solid terrace shoulder.
    let bestAngle = spec.angle;
    let bestWidth = edgeRadius(shape, spec.angle) - shape.rimRadius;
    for (let step = -14; step <= 14; step += 1) {
      const candidate = spec.angle + step * 0.035;
      const width = edgeRadius(shape, candidate) - shape.rimRadius;
      if (width > bestWidth) {
        bestWidth = width;
        bestAngle = candidate;
      }
    }
    const maxSafeBeyond = Math.max(0.95, bestWidth - 1.15);
    const beyond = Math.min(maxSafeBeyond, Math.max(1.25, bestWidth * 0.44));
    const r = shape.rimRadius + beyond;
    const x = shape.centreX + Math.cos(bestAngle) * r;
    const z = shape.centreZ + Math.sin(bestAngle) * r;
    const y = landHeight(shape, x, z) - 0.05;
    placements.push({
      missionId,
      x,
      y,
      z,
      yaw: bestAngle + Math.PI,
      glowHex: spec.glowHex,
    });
  }
  return placements;
}

function buildMonumentGeometries(placements: readonly TrophyPlacement[]): {
  readonly staticGeo: BufferGeometry | null;
  readonly finials: readonly {
    readonly geo: BufferGeometry;
    readonly pivot: readonly [number, number, number];
    readonly phase: number;
  }[];
} {
  if (placements.length === 0) return { staticGeo: null, finials: [] };
  const base = new ShapeBuilder();
  const finials: {
    readonly geo: BufferGeometry;
    readonly pivot: readonly [number, number, number];
    readonly phase: number;
  }[] = [];

  placements.forEach((p, idx) => {
    const isObsidian = p.missionId === 'sp-3' || p.missionId === 'fs-3';
    const stone = isObsidian ? OBSIDIAN_PLINTH : MARBLE_PLINTH;

    // Stepped octagonal monument dais + gilded collar trim + central column.
    base.drum([p.x, p.y, p.z], 1.15, 1.0, 0.32, 8, stone, { yaw: p.yaw });
    base.drum([p.x, p.y + 0.3, p.z], 0.92, 0.84, 0.14, 8, GOLD_RELIEF, { yaw: p.yaw });
    base.drum([p.x, p.y + 0.42, p.z], 0.62, 0.46, 1.28, 6, stone, { yaw: p.yaw });
    base.drum([p.x, p.y + 1.68, p.z], 0.56, 0.52, 0.14, 6, GOLD_RELIEF, { yaw: p.yaw });

    // Build centered floating/spinning trophy finial around local origin (0,0,0).
    const top = new ShapeBuilder();
    if (p.missionId === 'hm-3') {
      // Crown of Highmeadow: Emerald Verdant Spire crystal + brass antlers/wings
      top.drum([0, -0.45, 0], 0.05, 0.34, 0.45, 6, EMERALD_GEM);
      top.drum([0, 0, 0], 0.34, 0.04, 0.58, 6, EMERALD_GEM);
      top.box([-0.36, 0.05, 0], [0.1, 0.56, 0.1], GOLD_RELIEF, { yaw: Math.PI * 0.5, pitch: 0.38 });
      top.box([0.36, 0.05, 0], [0.1, 0.56, 0.1], GOLD_RELIEF, { yaw: -Math.PI * 0.5, pitch: 0.38 });
    } else if (p.missionId === 'sc-3') {
      // Sunblade Sanctum: Solar Armillary orb + crossed gilded equatorial bands
      top.drum([0, -0.32, 0], 0.04, 0.34, 0.32, 8, SOLAR_GEM);
      top.drum([0, 0, 0], 0.34, 0.04, 0.32, 8, SOLAR_GEM);
      top.box([0, 0, 0], [1.05, 0.08, 0.08], GOLD_RELIEF, { yaw: Math.PI * 0.25, pitch: 0.45 });
      top.box([0, 0, 0], [0.08, 0.08, 1.05], GOLD_RELIEF, { yaw: -Math.PI * 0.25, pitch: 0.45 });
    } else if (p.missionId === 'fs-3') {
      // Glacier Throne: Tall levitating glacial octahedron prism + ice collar
      top.drum([0, -0.5, 0], 0.04, 0.36, 0.5, 4, GLACIAL_GEM);
      top.drum([0, 0, 0], 0.36, 0.04, 0.65, 4, GLACIAL_GEM);
      top.drum([0, -0.06, 0], 0.5, 0.5, 0.09, 4, GOLD_RELIEF);
    } else {
      // Citadel of the Sovereign: Floating Shattered Crown Reliquary!
      top.drum([0, -0.34, 0], 0.05, 0.36, 0.34, 8, CROWN_GEM);
      top.drum([0, 0, 0], 0.36, 0.05, 0.44, 8, CROWN_GEM);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        top.box([Math.cos(a) * 0.48, 0.16, Math.sin(a) * 0.48], [0.12, 0.44, 0.12], GOLD_RELIEF, {
          yaw: a,
        });
      }
    }

    finials.push({
      geo: top.build(),
      pivot: [p.x, p.y + 2.48, p.z],
      phase: idx * 1.4,
    });
  });

  return { staticGeo: base.build(), finials };
}

function initTrophyMesh(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.flash = 0;
  mesh.userData.built = WHOLE;
  mesh.userData.weave = -1;
  mesh.userData.tier = 0;
  mesh.userData.damage = 0;
}

export class TrophyMonuments {
  readonly group = new Group();

  readonly #shape: IslandShape;
  readonly #material: ReturnType<SurfaceLibrary['material']>;
  #signature = '';
  #placements: TrophyPlacement[] = [];
  #staticMesh: Mesh | null = null;
  #finialMeshes: {
    readonly mesh: Mesh;
    readonly baseY: number;
    readonly phase: number;
    readonly glowHex: number;
  }[] = [];
  #moteDue = 0;

  constructor(shape: IslandShape, surfaces: SurfaceLibrary) {
    this.#shape = shape;
    this.#material = surfaces.material({ space: 'object' });
    this.group.name = 'citadel boss trophy monuments';
  }

  get placements(): readonly TrophyPlacement[] {
    return this.#placements;
  }

  setConqueredBosses(bossIds: readonly string[]): void {
    const clean = BOSS_TROPHY_ORDER.filter((id) => bossIds.includes(id));
    const sig = clean.join(',');
    if (sig === this.#signature) return;
    this.#signature = sig;
    this.#clearMeshes();

    this.#placements = planTrophyPlacements(this.#shape, clean);
    const built = buildMonumentGeometries(this.#placements);
    if (built.staticGeo !== null) {
      const mesh = new Mesh(built.staticGeo, this.#material);
      initTrophyMesh(mesh);
      this.group.add(mesh);
      this.#staticMesh = mesh;
    }
    for (let i = 0; i < built.finials.length; i++) {
      const entry = built.finials[i]!;
      const placement = this.#placements[i];
      const mesh = new Mesh(entry.geo, this.#material);
      mesh.position.set(entry.pivot[0], entry.pivot[1], entry.pivot[2]);
      initTrophyMesh(mesh);
      this.group.add(mesh);
      this.#finialMeshes.push({
        mesh,
        baseY: entry.pivot[1],
        phase: entry.phase,
        glowHex: placement?.glowHex ?? 0xffd27a,
      });
    }
  }

  update(timeSec: number, reducedMotion = false, seconds = 0, particles?: Particles): void {
    if (this.#finialMeshes.length === 0) return;
    for (const item of this.#finialMeshes) {
      if (reducedMotion) {
        item.mesh.position.y = item.baseY;
      } else {
        item.mesh.rotation.y = timeSec * 0.72 + item.phase;
        item.mesh.position.y = item.baseY + Math.sin(timeSec * 1.9 + item.phase) * 0.14;
      }
    }
    if (reducedMotion || particles === undefined || seconds <= 0) return;
    const cap = typeof particles.capacity === 'number' ? particles.capacity : 1408;
    if (particles.count >= cap * 0.55) return;
    this.#moteDue = Math.min(2, this.#moteDue + seconds * (1.8 * this.#finialMeshes.length));
    const random = particles.random;
    while (this.#moteDue >= 1) {
      this.#moteDue -= 1;
      const pick = this.#finialMeshes[Math.floor(random() * this.#finialMeshes.length)];
      if (pick === undefined) break;
      const angle = random() * Math.PI * 2;
      const r = 0.25 + random() * 0.42;
      particles.light({
        x: pick.mesh.position.x + Math.cos(angle) * r,
        y: pick.mesh.position.y - 0.1 + random() * 0.5,
        z: pick.mesh.position.z + Math.sin(angle) * r,
        vx: (random() - 0.5) * 0.18,
        vy: 0.45 + random() * 0.45,
        vz: (random() - 0.5) * 0.18,
        size: 0.11 + random() * 0.08,
        grow: -0.05,
        life: 1.1 + random() * 0.6,
        colour: pick.glowHex,
        bright: 1.75,
        alpha: 0.85,
        drag: 0.4,
      });
    }
  }

  #clearMeshes(): void {
    if (this.#staticMesh !== null) {
      this.#staticMesh.removeFromParent();
      this.#staticMesh.geometry.dispose();
      this.#staticMesh = null;
    }
    for (const item of this.#finialMeshes) {
      item.mesh.removeFromParent();
      item.mesh.geometry.dispose();
    }
    this.#finialMeshes = [];
  }

  dispose(): void {
    this.#clearMeshes();
    this.group.removeFromParent();
  }
}
