/**
 * Grounded contact shadows beneath every troop and glowing heroic floor auras
 * beneath active Paragons.
 *
 * Renders all unit contact shadows in a single instanced draw call (eliminating
 * floating-boot artifacts on every quality tier, including Low and Software)
 * and renders crisp, faction-tinted runic compass rings beneath active Paragons
 * in a second single instanced draw call so heroes stay unmistakable inside
 * massive pitched raids.
 */
import type { DataIndex } from '@shattersky/data';
import type { WorldView } from '@shattersky/protocol';
import {
  abs,
  atan,
  attribute,
  cos,
  exp,
  float,
  length,
  max,
  positionGeometry,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  NormalBlending,
  type Node,
} from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { LAYER_FINE } from '../layers.ts';

type Vec4Node = Node<'vec4'>;

const MAX_UNIT_SHADOWS = 256;
const MAX_PARAGON_AURAS = 12;
const SHADOW_Y = 0.036;
const AURA_Y = 0.05;
const SHADOW_SIGMA = 0.44;
const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);

const PARAGON_AURA_COLOURS: Readonly<Record<string, number>> = {
  orrinVale: 0xf4c152,
  vessaKirin: 0x59d7ff,
  isoldeWren: 0xc48bff,
  solMaren: 0xffd86b,
};

const BOSS_AURA_COLOURS: Readonly<Record<string, number>> = {
  verdantWarden: 0x4ee894,
  solarWyrm: 0xffa642,
  glacialSovereign: 0x6ce5ff,
  tempestLeviathan: 0xc98bff,
};

/** Computes grounding runic halo color, radius, and brightness for a live Boss Titan by phase & weak-point state. */
export function bossAuraSpec(
  bossId: string,
  phase: 1 | 2 | 3,
  weakPointExposed: boolean,
): { readonly hex: number; readonly radius: number; readonly alpha: number } {
  if (weakPointExposed) {
    return { hex: 0xfff2b8, radius: 3.15, alpha: 1.2 };
  }
  if (phase >= 3) {
    return { hex: 0xff5c48, radius: 3.0, alpha: 1.05 };
  }
  const baseHex = BOSS_AURA_COLOURS[bossId] ?? 0xffa642;
  if (phase === 2) {
    return { hex: baseHex, radius: 2.8, alpha: 0.92 };
  }
  return { hex: baseHex, radius: 2.55, alpha: 0.78 };
}

/**
 * Pure Gaussian contact-shadow radial falloff (`r = distance / radius`).
 * Guarantees `f(0) = 1`, `f(r >= 1) = 0`, zero seam edge, and strictly monotone decay.
 */
export function contactShadowFalloff(r: number, sigma = SHADOW_SIGMA): number {
  if (!Number.isFinite(r) || r <= 0) return 1;
  if (r >= 1) return 0;
  const safeSigma = Math.max(0.05, sigma);
  const gauss = Math.exp(-(r * r) / (2 * safeSigma * safeSigma));
  const u = Math.max(0, Math.min(1, (r - 0.52) / 0.48));
  const taper = 1 - u * u * (3 - 2 * u);
  return gauss * taper;
}

/** Computes grounding contact-shadow radius and opacity for a unit's type & altitude. */
export function unitShadowSpec(
  unitType: string,
  kind: string,
  airborne: boolean,
): { readonly radius: number; readonly opacity: number } {
  if (kind === 'paragon') return { radius: 1.08, opacity: 0.48 };
  if (unitType === 'colossus' || unitType === 'siegeTortoise') {
    return { radius: 1.32, opacity: 0.5 };
  }
  if (unitType === 'skywhale') return { radius: 1.75, opacity: 0.28 };
  if (unitType === 'cragback' || unitType === 'tuskram') {
    return { radius: 0.86, opacity: 0.44 };
  }
  if (airborne) return { radius: 0.88, opacity: 0.24 };
  return { radius: 0.62, opacity: 0.42 };
}

const _colour = new Color();

export class UnitGrounding {
  readonly shadowMesh: Mesh;
  readonly auraMesh: Mesh;

  readonly #shadowGeo: InstancedBufferGeometry;
  readonly #shadowMat: MeshBasicNodeMaterial;
  readonly #shadowPlace: InstancedBufferAttribute;

  readonly #auraGeo: InstancedBufferGeometry;
  readonly #auraMat: MeshBasicNodeMaterial;
  readonly #auraPlace: InstancedBufferAttribute;
  readonly #auraTint: InstancedBufferAttribute;
  readonly #time = uniform(0);

  #shadowCount = 0;
  #auraCount = 0;

  constructor() {
    // 1. Instanced soft contact shadows beneath all troops & Paragons.
    const shadowGeo = new InstancedBufferGeometry();
    shadowGeo.setAttribute('position', new BufferAttribute(QUAD, 3));
    shadowGeo.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#shadowPlace = new InstancedBufferAttribute(new Float32Array(MAX_UNIT_SHADOWS * 4), 4);
    this.#shadowPlace.setUsage(DynamicDrawUsage);
    shadowGeo.setAttribute('shadowPlace', this.#shadowPlace);
    shadowGeo.instanceCount = 0;
    this.#shadowGeo = shadowGeo;

    const shadowMat = new MeshBasicNodeMaterial();
    shadowMat.transparent = true;
    shadowMat.depthWrite = false;
    shadowMat.fog = false;
    shadowMat.blending = NormalBlending;
    shadowMat.polygonOffset = true;
    shadowMat.polygonOffsetFactor = -2;
    shadowMat.polygonOffsetUnits = -2;

    const sPlace: Vec4Node = attribute('shadowPlace', 'vec4');
    const sCorner = positionGeometry.xz;
    shadowMat.positionNode = vec3(
      sPlace.x.add(sCorner.x.mul(sPlace.z)),
      float(SHADOW_Y),
      sPlace.y.add(sCorner.y.mul(sPlace.z)),
    );
    const sr = length(sCorner);
    const sGauss = exp(
      sr
        .mul(sr)
        .negate()
        .div(float(2 * SHADOW_SIGMA * SHADOW_SIGMA)),
    );
    // Strictly ascending smoothstep edges inverted for clean zero-slope outer taper.
    const sTaper = smoothstep(0.52, 1.0, sr).oneMinus();
    const sAlpha = sGauss.mul(sTaper).mul(sPlace.w);
    // Cool ambient sky-shadow tint instead of muddy black.
    shadowMat.colorNode = vec3(0.055, 0.08, 0.14);
    shadowMat.opacityNode = sAlpha;
    this.#shadowMat = shadowMat;

    this.shadowMesh = new Mesh(shadowGeo, shadowMat);
    this.shadowMesh.name = 'unit contact shadows';
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.layers.set(LAYER_FINE);
    this.shadowMesh.renderOrder = 1;
    this.shadowMesh.visible = false;
    this.shadowMesh.userData.excludeFromGtao = true;

    // 2. Instanced Heroic Paragon Runic Floor Aura rings.
    const auraGeo = new InstancedBufferGeometry();
    auraGeo.setAttribute('position', new BufferAttribute(QUAD, 3));
    auraGeo.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#auraPlace = new InstancedBufferAttribute(new Float32Array(MAX_PARAGON_AURAS * 4), 4);
    this.#auraTint = new InstancedBufferAttribute(new Float32Array(MAX_PARAGON_AURAS * 4), 4);
    this.#auraPlace.setUsage(DynamicDrawUsage);
    this.#auraTint.setUsage(DynamicDrawUsage);
    auraGeo.setAttribute('auraPlace', this.#auraPlace);
    auraGeo.setAttribute('auraTint', this.#auraTint);
    auraGeo.instanceCount = 0;
    this.#auraGeo = auraGeo;

    const auraMat = new MeshBasicNodeMaterial();
    auraMat.transparent = true;
    auraMat.depthWrite = false;
    auraMat.fog = false;
    auraMat.blending = AdditiveBlending;
    auraMat.polygonOffset = true;
    auraMat.polygonOffsetFactor = -4;
    auraMat.polygonOffsetUnits = -4;

    const aPlace: Vec4Node = attribute('auraPlace', 'vec4');
    const aTint: Vec4Node = attribute('auraTint', 'vec4');
    const aCorner = positionGeometry.xz;
    auraMat.positionNode = vec3(
      aPlace.x.add(aCorner.x.mul(aPlace.z)),
      float(AURA_Y),
      aPlace.y.add(aCorner.y.mul(aPlace.z)),
    );

    const ar = length(aCorner);
    const angle = atan(aCorner.y, aCorner.x);
    const breath = sin(this.#time.mul(2.4)).mul(0.08).add(0.92);
    // Crisp concentric astrolabe ring + rotating cardinal ticks + gentle inner bloom.
    const outerRing = smoothstep(0.66, 0.78, ar).mul(smoothstep(0.8, 0.94, ar).oneMinus());
    const innerRing = smoothstep(0.42, 0.49, ar)
      .mul(smoothstep(0.5, 0.58, ar).oneMinus())
      .mul(0.55);
    const compassTicks = smoothstep(0.75, 0.96, abs(cos(angle.mul(2.0).add(this.#time.mul(0.55)))))
      .mul(smoothstep(0.56, 0.88, ar))
      .mul(smoothstep(0.88, 0.98, ar).oneMinus())
      .mul(0.75);
    const centerWash = smoothstep(0.0, 0.75, ar).oneMinus().mul(0.18);
    const rimClip = smoothstep(0.92, 1.0, ar).oneMinus();
    const intensity = max(outerRing.add(innerRing).add(compassTicks).add(centerWash), float(0))
      .mul(rimClip)
      .mul(breath)
      .mul(aTint.a);

    auraMat.colorNode = aTint.rgb.mul(intensity);
    auraMat.opacityNode = float(1);
    this.#auraMat = auraMat;

    this.auraMesh = new Mesh(auraGeo, auraMat);
    this.auraMesh.name = 'paragon floor auras';
    this.auraMesh.frustumCulled = false;
    this.auraMesh.layers.set(LAYER_FINE);
    this.auraMesh.renderOrder = 3;
    this.auraMesh.visible = false;
    this.auraMesh.userData.excludeFromGtao = true;
  }

  get shadowCount(): number {
    return this.#shadowCount;
  }

  get auraCount(): number {
    return this.#auraCount;
  }

  sync(world: WorldView, islandId: number, data: DataIndex, timeSec: number): void {
    this.#time.value = timeSec;
    let shadows = 0;
    let auras = 0;

    for (const unit of world.units) {
      if (unit.island !== islandId || unit.hp <= 0) continue;
      if (unit.state === 'falling') continue;
      const ux = toFloat(unit.pos.x);
      const uz = toFloat(unit.pos.y);

      if (shadows < MAX_UNIT_SHADOWS) {
        const def = unit.kind === 'paragon' ? undefined : data.unit(unit.type);
        const airborne = def?.layer === 'air';
        const spec = unitShadowSpec(unit.type, unit.kind, airborne);
        const heightFade = unit.height > 0 ? Math.max(0.35, 1 - toFloat(unit.height) * 0.14) : 1;
        this.#shadowPlace.setXYZW(
          shadows,
          ux,
          uz,
          spec.radius * (unit.height > 0 ? 1 + toFloat(unit.height) * 0.08 : 1),
          spec.opacity * heightFade,
        );
        shadows += 1;
      }

      if (unit.kind === 'paragon' && auras < MAX_PARAGON_AURAS) {
        const hex = PARAGON_AURA_COLOURS[unit.type] ?? 0xf4cd78;
        _colour.setHex(hex);
        this.#auraPlace.setXYZW(auras, ux, uz, 1.52, 0);
        this.#auraTint.setXYZW(auras, _colour.r, _colour.g, _colour.b, 0.72);
        auras += 1;
      }
    }

    // Ground every active Boss Titan with a deep contact shadow and phase-reactive runic floor sigil (0 extra draw calls).
    for (const boss of world.bosses ?? []) {
      if (boss.island !== islandId || boss.defeated || boss.hp <= 0) continue;
      const bx = toFloat(boss.pos.x);
      const bz = toFloat(boss.pos.y);
      if (shadows < MAX_UNIT_SHADOWS) {
        this.#shadowPlace.setXYZW(shadows, bx, bz, 2.05, 0.54);
        shadows += 1;
      }
      if (auras < MAX_PARAGON_AURAS) {
        const spec = bossAuraSpec(boss.bossId, boss.phase, boss.weakPointExposed);
        _colour.setHex(spec.hex);
        this.#auraPlace.setXYZW(auras, bx, bz, spec.radius, 0);
        this.#auraTint.setXYZW(auras, _colour.r, _colour.g, _colour.b, spec.alpha);
        auras += 1;
      }
    }

    this.#shadowCount = shadows;
    this.#shadowGeo.instanceCount = shadows;
    this.shadowMesh.visible = shadows > 0;
    if (shadows > 0) this.#shadowPlace.needsUpdate = true;

    this.#auraCount = auras;
    this.#auraGeo.instanceCount = auras;
    this.auraMesh.visible = auras > 0;
    if (auras > 0) {
      this.#auraPlace.needsUpdate = true;
      this.#auraTint.needsUpdate = true;
    }
  }

  clear(): void {
    this.#shadowCount = 0;
    this.#auraCount = 0;
    this.#shadowGeo.instanceCount = 0;
    this.#auraGeo.instanceCount = 0;
    this.shadowMesh.visible = false;
    this.auraMesh.visible = false;
  }

  dispose(): void {
    this.shadowMesh.removeFromParent();
    this.auraMesh.removeFromParent();
    this.#shadowGeo.dispose();
    this.#shadowMat.dispose();
    this.#auraGeo.dispose();
    this.#auraMat.dispose();
  }
}
