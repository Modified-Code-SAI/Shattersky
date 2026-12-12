/**
 * Colorblind-safe instanced ground impact telegraphs for incoming heavy threats
 * (comets, invocations, structure windups, Paragon slams, and sprung traps).
 *
 * Each telegraph renders in one instanced draw call on `LAYER_FINE` with:
 * - A shape-coded outer dashed / chevron / double-ring perimeter (`kind`)
 * - An inner filling timing disc showing exact impact progress (`0..1`)
 * - A dark contrast halo so rings stay legible on bright snow and sand biomes
 * - A crisp center reticle marking the epicenter
 */
import {
  abs,
  atan,
  attribute,
  clamp,
  float,
  fract,
  length,
  max,
  mix,
  positionGeometry,
  pow,
  select,
  smoothstep,
  vec3,
} from 'three/tsl';
import {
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
import { LAYER_FINE } from '../layers.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

export const MAX_TELEGRAPHS = 48;
export const TELEGRAPH_Y = 0.048;

export type TelegraphKind = 'hazard' | 'invocation' | 'pulse';

const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);
const _colour = new Color();

interface TelegraphEntry {
  x: number;
  z: number;
  radius: number;
  duration: number;
  age: number;
  r: number;
  g: number;
  b: number;
  kind: TelegraphKind;
}

function patternCode(kind: TelegraphKind): { pattern: number; dashes: number } {
  switch (kind) {
    case 'invocation':
      return { pattern: 1, dashes: 16 };
    case 'pulse':
      return { pattern: 2, dashes: 8 };
    case 'hazard':
      return { pattern: 0, dashes: 12 };
  }
}

export class GroundTelegraphs {
  readonly mesh: Mesh;

  readonly #geometry: InstancedBufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  readonly #place: InstancedBufferAttribute;
  readonly #tint: InstancedBufferAttribute;
  readonly #style: InstancedBufferAttribute;
  readonly #entries: TelegraphEntry[] = [];
  #evictCursor = 0;
  #enabled = true;

  constructor() {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    geometry.setIndex(new BufferAttribute(QUAD_INDEX, 1));

    // telePlace: x, z, radius, progress (0..1)
    this.#place = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    // teleTint: r, g, b, alpha
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    // teleStyle: pattern (0 hazard | 1 invocation | 2 pulse), pulse, dashCount, phase
    this.#style = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    this.#place.setUsage(DynamicDrawUsage);
    this.#tint.setUsage(DynamicDrawUsage);
    this.#style.setUsage(DynamicDrawUsage);

    geometry.setAttribute('telePlace', this.#place);
    geometry.setAttribute('teleTint', this.#tint);
    geometry.setAttribute('teleStyle', this.#style);
    geometry.instanceCount = 0;
    this.#geometry = geometry;

    const material = new MeshBasicNodeMaterial();
    const place: Vec4Node = attribute('telePlace', 'vec4');
    const tint: Vec4Node = attribute('teleTint', 'vec4');
    const style: Vec4Node = attribute('teleStyle', 'vec4');
    const corner: Vec2Node = positionGeometry.xz;

    material.positionNode = vec3(
      place.x.add(corner.x.mul(place.z)),
      float(TELEGRAPH_Y),
      place.y.add(corner.y.mul(place.z)),
    );

    const dist = length(corner);
    const progress = clamp(place.w, float(0.0), float(1.0));
    const safeCornerX = select(dist.lessThan(float(1e-5)), float(1e-5), corner.x);
    const angle = atan(corner.y, safeCornerX)
      .div(float(Math.PI * 2))
      .add(float(0.5));
    const seg = fract(angle.mul(style.z).add(style.w));
    const segDist = abs(seg.sub(float(0.5)));

    // Strictly ascending smoothstep edges everywhere; use .oneMinus() for falloffs.
    const insideDisc = smoothstep(float(0.985), float(1.0), dist).oneMinus();

    // Pattern masks by kind: hazard (0), invocation (1), pulse (2).
    const isInvocation = smoothstep(float(0.4), float(0.6), style.x).mul(
      smoothstep(float(1.4), float(1.6), style.x).oneMinus(),
    );
    const isPulse = smoothstep(float(1.4), float(1.6), style.x);
    const isHazard = float(1.0).sub(isInvocation).sub(isPulse).clamp(0.0, 1.0);

    // Outer dashed/chevron ring: chevron sawtooth indentation for hazard, clean arc dashes for invocation/pulse.
    const chevronOffset = segDist.mul(float(0.065)).mul(isHazard);
    const outerRadius = float(0.92).sub(chevronOffset);
    const outerInner = smoothstep(outerRadius.sub(float(0.08)), outerRadius.sub(float(0.02)), dist);
    const outerOuter = smoothstep(float(0.955), float(0.995), dist).oneMinus();
    const outerBand = outerInner.mul(outerOuter);

    const dashDuty = mix(float(0.32), float(0.38), isPulse);
    const dashMask = smoothstep(dashDuty.sub(float(0.04)), dashDuty.add(float(0.04)), segDist)
      .oneMinus()
      .max(isInvocation.mul(float(0.35)));
    const outerRing = outerBand.mul(dashMask);

    // Secondary inner dotted/arcane ring for invocations and pulses so shape differs clearly without colour.
    const secondRingBand = smoothstep(float(0.68), float(0.73), dist).mul(
      smoothstep(float(0.76), float(0.8), dist).oneMinus(),
    );
    const counterSeg = abs(fract(angle.mul(style.z).sub(style.w.mul(float(1.4)))).sub(float(0.5)));
    const counterDash = smoothstep(float(0.2), float(0.28), counterSeg).oneMinus();
    const secondaryRing = secondRingBand
      .mul(counterDash)
      .mul(isInvocation.mul(float(0.85)).add(isPulse.mul(float(0.55))));

    // Inner expanding timing disc filling toward the outer perimeter as impact approaches.
    const fillEdge = max(progress.mul(float(0.92)), float(0.03));
    const fillMask = smoothstep(fillEdge.sub(float(0.04)), fillEdge.add(float(0.02)), dist)
      .oneMinus()
      .mul(insideDisc);
    const fillWavefront = smoothstep(fillEdge.sub(float(0.06)), fillEdge.sub(float(0.015)), dist)
      .mul(smoothstep(fillEdge.sub(float(0.005)), fillEdge.add(float(0.03)), dist).oneMinus())
      .mul(smoothstep(float(0.04), float(0.14), progress));
    const radialGrad = pow(max(clamp(dist, float(0.0), float(1.0)), float(1e-5)), float(1.35));
    const fillGlow = fillMask.mul(mix(float(0.14), float(0.34), radialGrad)).add(fillWavefront);

    // Crisp center reticle (dot + crosshair ticks) for exact epicenter readability.
    const centerDot = smoothstep(float(0.055), float(0.095), dist).oneMinus();
    const axisX = smoothstep(float(0.018), float(0.032), abs(corner.y)).oneMinus();
    const axisY = smoothstep(float(0.018), float(0.032), abs(corner.x)).oneMinus();
    const reticleSpan = smoothstep(float(0.08), float(0.11), dist).mul(
      smoothstep(float(0.2), float(0.24), dist).oneMinus(),
    );
    const reticle = max(centerDot, max(axisX, axisY).mul(reticleSpan).mul(float(0.8)));

    // Dark contrast halo around the outer rim so rings remain visible on bright snow/sand.
    const darkRim = smoothstep(float(0.81), float(0.86), dist)
      .mul(smoothstep(float(0.96), float(1.0), dist).oneMinus())
      .mul(float(0.45));

    const signal = clamp(
      outerRing
        .mul(float(1.15))
        .add(secondaryRing)
        .add(fillGlow)
        .add(reticle.mul(float(0.95))),
      float(0.0),
      float(1.0),
    );
    const boost = float(1.0).add(style.y.mul(float(0.45)));
    const brightColour: Vec3Node = tint.rgb.mul(boost);
    const darkContrast: Vec3Node = vec3(0.06, 0.05, 0.07);
    const colourMix = clamp(signal.mul(float(1.4)), float(0.0), float(1.0));

    material.colorNode = mix(darkContrast, brightColour, colourMix);
    const rawAlpha = max(signal, darkRim).mul(tint.w).mul(insideDisc);
    material.opacityNode = clamp(rawAlpha, float(0.0), float(0.92));
    material.transparent = true;
    material.depthWrite = false;
    material.blending = NormalBlending;
    material.fog = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
    this.#material = material;

    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'ground telegraphs';
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Number of active ground telegraphs. */
  get count(): number {
    return this.#entries.length;
  }

  /** Whether ground telegraphs are enabled for the active graphics quality / renderer. */
  get enabled(): boolean {
    return this.#enabled;
  }

  /** Enables or disables ground telegraphs (disabled on `low` quality or software renderers). */
  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  /** Spawns a ground impact telegraph at `(x, z)` for `duration` seconds. */
  add(
    x: number,
    z: number,
    radius: number,
    duration: number,
    colour: number,
    kind: TelegraphKind = 'hazard',
  ): void {
    if (!this.#enabled) return;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(radius) ||
      !Number.isFinite(duration)
    ) {
      return;
    }
    _colour.setHex(Number.isFinite(colour) ? colour : 0xff9a3c);
    const entry: TelegraphEntry = {
      x,
      z,
      radius: Math.max(0.4, radius),
      duration: Math.max(0.08, duration),
      age: 0,
      r: _colour.r,
      g: _colour.g,
      b: _colour.b,
      kind,
    };
    if (this.#entries.length < MAX_TELEGRAPHS) {
      this.#entries.push(entry);
    } else {
      this.#entries[this.#evictCursor % MAX_TELEGRAPHS] = entry;
      this.#evictCursor = (this.#evictCursor + 1) % MAX_TELEGRAPHS;
    }
  }

  /** Advances telegraph timers and uploads active GPU instance data. */
  update(seconds: number): void {
    if (!this.#enabled) {
      this.mesh.visible = false;
      this.#geometry.instanceCount = 0;
      return;
    }
    const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    let write = 0;
    for (const entry of this.#entries) {
      entry.age += dt;
      if (entry.age >= entry.duration) continue;
      this.#entries[write] = entry;

      const progress = Math.min(1, Math.max(0, entry.age / entry.duration));
      // Quick fade-in over first 8%, bright final warning urgency near impact, smooth tail drop.
      const fadeIn = Math.min(1, progress / 0.08);
      const fadeOut = progress > 0.92 ? Math.max(0, (1 - progress) / 0.08) : 1;
      const alpha = (0.72 + progress * 0.24) * fadeIn * fadeOut;
      const pulse = 0.5 + 0.5 * Math.sin(entry.age * (8 + progress * 10));
      const { pattern, dashes } = patternCode(entry.kind);
      const spin = entry.age * (entry.kind === 'invocation' ? 0.35 : 0.2);

      this.#place.setXYZW(write, entry.x, entry.z, entry.radius, progress);
      this.#tint.setXYZW(write, entry.r, entry.g, entry.b, alpha);
      this.#style.setXYZW(write, pattern, pulse, dashes, spin);
      write++;
    }
    this.#entries.length = write;
    this.#geometry.instanceCount = write;
    this.mesh.visible = write > 0;
    if (write > 0) {
      this.#place.needsUpdate = true;
      this.#tint.needsUpdate = true;
      this.#style.needsUpdate = true;
    }
  }

  /** Warms up shader programs with one hidden instance when empty and enabled. */
  prime(): void {
    if (!this.#enabled || this.#entries.length > 0) return;
    this.#place.setXYZW(0, 0, -1000, 1e-6, 0);
    this.#tint.setXYZW(0, 0, 0, 0, 0);
    this.#style.setXYZW(0, 0, 0, 12, 0);
    this.#geometry.instanceCount = 1;
    this.mesh.visible = true;
    this.#place.needsUpdate = true;
    this.#tint.needsUpdate = true;
    this.#style.needsUpdate = true;
  }

  clear(): void {
    this.#entries.length = 0;
    this.#evictCursor = 0;
    this.#geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
