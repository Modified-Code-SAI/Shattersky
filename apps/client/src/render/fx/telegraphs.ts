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
  min,
  mix,
  positionGeometry,
  pow,
  select,
  smoothstep,
  vec2,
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

export type BossTelegraphShape = 'hexSlam' | 'lineSweep' | 'ringNova' | 'meteorSalvo';
export type TelegraphKind = 'hazard' | 'invocation' | 'pulse' | BossTelegraphShape;

/** A live Boss Titan telegraph synced directly from `BossTitanView.telegraph` each frame. */
export interface LiveBossTelegraph {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Progress from `0` (start of wind-up) to `1` (impact). */
  readonly progress: number;
  readonly colour: number;
  readonly kind: BossTelegraphShape;
  /** Sweep direction in radians (`0` = +X east, `PI/2` = +Z north). */
  readonly direction: number;
}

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
  cosDir: number;
  sinDir: number;
}

interface BossEntry {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly progress: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly kind: BossTelegraphShape;
  readonly cosDir: number;
  readonly sinDir: number;
}

function patternCode(kind: TelegraphKind): { pattern: number; dashes: number } {
  switch (kind) {
    case 'invocation':
      return { pattern: 1, dashes: 16 };
    case 'pulse':
      return { pattern: 2, dashes: 8 };
    case 'hexSlam':
      return { pattern: 3, dashes: 6 };
    case 'lineSweep':
      return { pattern: 4, dashes: 8 };
    case 'ringNova':
      return { pattern: 5, dashes: 12 };
    case 'meteorSalvo':
      return { pattern: 6, dashes: 16 };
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
  readonly #dir: InstancedBufferAttribute;
  readonly #entries: TelegraphEntry[] = [];
  readonly #bossEntries: BossEntry[] = [];
  #evictCursor = 0;
  #enabled = true;
  #elapsed = 0;

  constructor() {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    geometry.setIndex(new BufferAttribute(QUAD_INDEX, 1));

    // telePlace: x, z, radius, progress (0..1)
    this.#place = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    // teleTint: r, g, b, alpha
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    // teleStyle: pattern (0..6), pulse, dashCount, phase
    this.#style = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 4), 4);
    // teleDir: cos(direction), sin(direction) for oriented lanes (`lineSweep`)
    this.#dir = new InstancedBufferAttribute(new Float32Array(MAX_TELEGRAPHS * 2), 2);
    this.#place.setUsage(DynamicDrawUsage);
    this.#tint.setUsage(DynamicDrawUsage);
    this.#style.setUsage(DynamicDrawUsage);
    this.#dir.setUsage(DynamicDrawUsage);

    geometry.setAttribute('telePlace', this.#place);
    geometry.setAttribute('teleTint', this.#tint);
    geometry.setAttribute('teleStyle', this.#style);
    geometry.setAttribute('teleDir', this.#dir);
    geometry.instanceCount = 0;
    this.#geometry = geometry;

    const material = new MeshBasicNodeMaterial();
    const place: Vec4Node = attribute('telePlace', 'vec4');
    const tint: Vec4Node = attribute('teleTint', 'vec4');
    const style: Vec4Node = attribute('teleStyle', 'vec4');
    const dir: Vec2Node = attribute('teleDir', 'vec2');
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

    // Pattern masks: 0 hazard, 1 invocation, 2 pulse, 3 hexSlam, 4 lineSweep, 5 ringNova, 6 meteorSalvo.
    const pat = style.x;
    const isInvocation = smoothstep(float(0.4), float(0.6), pat).mul(
      smoothstep(float(1.4), float(1.6), pat).oneMinus(),
    );
    const isPulse = smoothstep(float(1.4), float(1.6), pat).mul(
      smoothstep(float(2.4), float(2.6), pat).oneMinus(),
    );
    const isHex = smoothstep(float(2.4), float(2.6), pat).mul(
      smoothstep(float(3.4), float(3.6), pat).oneMinus(),
    );
    const isLine = smoothstep(float(3.4), float(3.6), pat).mul(
      smoothstep(float(4.4), float(4.6), pat).oneMinus(),
    );
    const isNova = smoothstep(float(4.4), float(4.6), pat).mul(
      smoothstep(float(5.4), float(5.6), pat).oneMinus(),
    );
    const isMeteor = smoothstep(float(5.4), float(5.6), pat);
    const isBoss = smoothstep(float(2.4), float(2.6), pat);
    const isHazard = float(1.0).sub(isInvocation).sub(isPulse).sub(isBoss).clamp(0.0, 1.0);

    // --- Standard Circular Telegraphs (hazard / invocation / pulse) ---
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

    const secondRingBand = smoothstep(float(0.68), float(0.73), dist).mul(
      smoothstep(float(0.76), float(0.8), dist).oneMinus(),
    );
    const counterSeg = abs(fract(angle.mul(style.z).sub(style.w.mul(float(1.4)))).sub(float(0.5)));
    const counterDash = smoothstep(float(0.2), float(0.28), counterSeg).oneMinus();
    const secondaryRing = secondRingBand
      .mul(counterDash)
      .mul(isInvocation.mul(float(0.85)).add(isPulse.mul(float(0.55))));

    const fillEdge = max(progress.mul(float(0.92)), float(0.03));
    const fillMask = smoothstep(fillEdge.sub(float(0.04)), fillEdge.add(float(0.02)), dist)
      .oneMinus()
      .mul(insideDisc);
    const fillWavefront = smoothstep(fillEdge.sub(float(0.06)), fillEdge.sub(float(0.015)), dist)
      .mul(smoothstep(fillEdge.sub(float(0.005)), fillEdge.add(float(0.03)), dist).oneMinus())
      .mul(smoothstep(float(0.04), float(0.14), progress));
    const radialGrad = pow(max(clamp(dist, float(0.0), float(1.0)), float(1e-5)), float(1.35));
    const fillGlow = fillMask.mul(mix(float(0.14), float(0.34), radialGrad)).add(fillWavefront);

    const centerDot = smoothstep(float(0.055), float(0.095), dist).oneMinus();
    const axisX = smoothstep(float(0.018), float(0.032), abs(corner.y)).oneMinus();
    const axisY = smoothstep(float(0.018), float(0.032), abs(corner.x)).oneMinus();
    const reticleSpan = smoothstep(float(0.08), float(0.11), dist).mul(
      smoothstep(float(0.2), float(0.24), dist).oneMinus(),
    );
    const reticle = max(centerDot, max(axisX, axisY).mul(reticleSpan).mul(float(0.8)));
    const standardSignal = clamp(
      outerRing
        .mul(float(1.15))
        .add(secondaryRing)
        .add(fillGlow)
        .add(reticle.mul(float(0.95))),
      float(0.0),
      float(1.0),
    );
    const standardDarkRim = smoothstep(float(0.81), float(0.86), dist)
      .mul(smoothstep(float(0.96), float(1.0), dist).oneMinus())
      .mul(float(0.45));

    // --- Boss Shape 1: `hexSlam` (colorblind-safe crisp hexagonal ring + hex progress fill) ---
    const ax = abs(corner.x);
    const ay = abs(corner.y);
    const hexNorm = max(ax.mul(float(0.8660254)).add(ay.mul(float(0.5))), ay).mul(float(1.08));
    const insideHex = smoothstep(float(0.98), float(1.0), hexNorm).oneMinus();
    const hexBorder = smoothstep(float(0.85), float(0.9), hexNorm).mul(
      smoothstep(float(0.955), float(0.99), hexNorm).oneMinus(),
    );
    const hexInnerLine = smoothstep(float(0.62), float(0.66), hexNorm)
      .mul(smoothstep(float(0.69), float(0.73), hexNorm).oneMinus())
      .mul(counterDash);
    const hexFillEdge = max(progress.mul(float(0.88)), float(0.04));
    const hexFill = smoothstep(hexFillEdge.sub(float(0.04)), hexFillEdge.add(float(0.02)), hexNorm)
      .oneMinus()
      .mul(insideHex)
      .mul(float(0.28));
    const hexWave = smoothstep(
      hexFillEdge.sub(float(0.06)),
      hexFillEdge.sub(float(0.015)),
      hexNorm,
    ).mul(
      smoothstep(hexFillEdge.sub(float(0.005)), hexFillEdge.add(float(0.03)), hexNorm).oneMinus(),
    );
    const hexSignal = clamp(
      hexBorder
        .mul(float(1.2))
        .add(hexInnerLine.mul(float(0.7)))
        .add(hexFill)
        .add(hexWave)
        .add(reticle),
      float(0.0),
      float(1.0),
    );
    const hexDarkRim = smoothstep(float(0.78), float(0.84), hexNorm)
      .mul(smoothstep(float(0.96), float(1.0), hexNorm).oneMinus())
      .mul(float(0.55));

    // --- Boss Shape 2: `lineSweep` (directional chevron corridor with forward progress fill) ---
    const along = corner.x.mul(dir.x).add(corner.y.mul(dir.y));
    const across = corner.y.mul(dir.x).sub(corner.x.mul(dir.y));
    const absAlong = abs(along);
    const absAcross = abs(across);
    const insideLane = smoothstep(float(0.45), float(0.48), absAcross)
      .oneMinus()
      .mul(smoothstep(float(0.96), float(0.99), absAlong).oneMinus());
    const sideRail = smoothstep(float(0.35), float(0.39), absAcross)
      .mul(smoothstep(float(0.44), float(0.48), absAcross).oneMinus())
      .mul(smoothstep(float(0.96), float(0.99), absAlong).oneMinus());
    const endBar = smoothstep(float(0.88), float(0.92), absAlong)
      .mul(smoothstep(float(0.96), float(0.99), absAlong).oneMinus())
      .mul(smoothstep(float(0.45), float(0.48), absAcross).oneMinus());
    const chevCoord = fract(
      along
        .mul(float(3.0))
        .sub(absAcross.mul(float(2.4)))
        .sub(style.w.mul(float(2.4))),
    );
    const chevMarks = smoothstep(float(0.14), float(0.24), abs(chevCoord.sub(float(0.5))))
      .oneMinus()
      .mul(insideLane)
      .mul(float(0.78));
    const sweepFront = mix(float(-0.92), float(0.92), progress);
    const sweepFill = smoothstep(sweepFront.sub(float(0.06)), sweepFront.add(float(0.03)), along)
      .oneMinus()
      .mul(insideLane)
      .mul(float(0.3));
    const sweepCrest = smoothstep(float(0.0), float(0.085), abs(along.sub(sweepFront)))
      .oneMinus()
      .mul(insideLane);
    const lineSignal = clamp(
      max(sideRail, endBar).mul(float(1.2)).add(chevMarks).add(sweepFill).add(sweepCrest),
      float(0.0),
      float(1.0),
    );
    const lineDarkRim = insideLane.mul(float(0.48));

    // --- Boss Shape 3: `ringNova` (triple concentric geometric annulus + shock crest) ---
    const novaR1 = smoothstep(float(0.87), float(0.92), dist).mul(
      smoothstep(float(0.955), float(0.99), dist).oneMinus(),
    );
    const novaR2 = smoothstep(float(0.6), float(0.64), dist)
      .mul(smoothstep(float(0.68), float(0.72), dist).oneMinus())
      .mul(dashMask.max(float(0.3)));
    const novaR3 = smoothstep(float(0.33), float(0.37), dist)
      .mul(smoothstep(float(0.4), float(0.44), dist).oneMinus())
      .mul(counterDash.max(float(0.35)));
    const novaSignal = clamp(
      novaR1.mul(float(1.15)).add(novaR2).add(novaR3).add(fillGlow).add(reticle),
      float(0.0),
      float(1.0),
    );
    const novaDarkRim = max(
      standardDarkRim,
      smoothstep(float(0.55), float(0.6), dist)
        .mul(smoothstep(float(0.7), float(0.75), dist).oneMinus())
        .mul(float(0.42)),
    );

    // --- Boss Shape 4: `meteorSalvo` (outer perimeter + 5 synchronized impact target reticles) ---
    const satDelta = vec2(ax, ay).sub(vec2(0.45, 0.45));
    const satDist = length(satDelta);
    const targetDist = min(dist, satDist);
    const targetOuter = smoothstep(float(0.18), float(0.21), targetDist).mul(
      smoothstep(float(0.23), float(0.26), targetDist).oneMinus(),
    );
    const lockR = mix(float(0.22), float(0.03), progress);
    const lockRing = smoothstep(float(0.0), float(0.035), abs(targetDist.sub(lockR)))
      .oneMinus()
      .mul(smoothstep(float(0.24), float(0.27), targetDist).oneMinus());
    const targetDot = smoothstep(float(0.035), float(0.065), targetDist).oneMinus();
    const meteorPerimeter = outerBand.mul(dashMask.max(float(0.25)));
    const meteorSignal = clamp(
      meteorPerimeter
        .mul(float(0.95))
        .add(targetOuter.mul(float(1.15)))
        .add(lockRing)
        .add(targetDot),
      float(0.0),
      float(1.0),
    );
    const meteorDarkRim = max(
      standardDarkRim,
      smoothstep(float(0.14), float(0.18), targetDist)
        .mul(smoothstep(float(0.24), float(0.28), targetDist).oneMinus())
        .mul(float(0.52)),
    );

    const bossSignal = hexSignal
      .mul(isHex)
      .add(lineSignal.mul(isLine))
      .add(novaSignal.mul(isNova))
      .add(meteorSignal.mul(isMeteor));
    const bossDarkRim = hexDarkRim
      .mul(isHex)
      .add(lineDarkRim.mul(isLine))
      .add(novaDarkRim.mul(isNova))
      .add(meteorDarkRim.mul(isMeteor));

    const signal = mix(standardSignal, bossSignal, isBoss);
    const darkRim = mix(standardDarkRim, bossDarkRim, isBoss);
    const shapeClip = mix(mix(insideDisc, insideHex, isHex), insideLane, isLine);

    const imminent = smoothstep(float(0.76), float(0.98), progress);
    const boost = float(1.0)
      .add(style.y.mul(float(0.45)))
      .add(imminent.mul(float(0.55)));
    const brightColour: Vec3Node = mix(
      tint.rgb,
      vec3(1.0, 0.96, 0.86),
      imminent.mul(float(0.42)),
    ).mul(boost);
    const darkContrast: Vec3Node = vec3(0.06, 0.05, 0.07);
    const colourMix = clamp(signal.mul(float(1.4)), float(0.0), float(1.0));

    material.colorNode = mix(darkContrast, brightColour, colourMix);
    const rawAlpha = max(signal, darkRim).mul(tint.w).mul(shapeClip);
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

  /** Number of active ground telegraphs (timed + live Boss Titan telegraphs). */
  get count(): number {
    return this.#entries.length + this.#bossEntries.length;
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

  /** Spawns a timed ground impact telegraph at `(x, z)` for `duration` seconds. */
  add(
    x: number,
    z: number,
    radius: number,
    duration: number,
    colour: number,
    kind: TelegraphKind = 'hazard',
    direction = 0,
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
    const angle = Number.isFinite(direction) ? direction : 0;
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
      cosDir: Math.cos(angle),
      sinDir: Math.sin(angle),
    };
    if (this.#entries.length < MAX_TELEGRAPHS) {
      this.#entries.push(entry);
    } else {
      this.#entries[this.#evictCursor % MAX_TELEGRAPHS] = entry;
      this.#evictCursor = (this.#evictCursor + 1) % MAX_TELEGRAPHS;
    }
  }

  /**
   * Synchronizes active Boss Titan geometric telegraphs directly from simulation
   * state each frame (drawn in the same single instanced pass).
   */
  setBossTelegraphs(telegraphs: readonly LiveBossTelegraph[]): void {
    this.#bossEntries.length = 0;
    if (!this.#enabled) return;
    for (const item of telegraphs) {
      if (this.#bossEntries.length >= MAX_TELEGRAPHS) break;
      if (
        !Number.isFinite(item.x) ||
        !Number.isFinite(item.z) ||
        !Number.isFinite(item.radius) ||
        !Number.isFinite(item.progress)
      ) {
        continue;
      }
      _colour.setHex(Number.isFinite(item.colour) ? item.colour : 0x38bdf8);
      const angle = Number.isFinite(item.direction) ? item.direction : 0;
      this.#bossEntries.push({
        x: item.x,
        z: item.z,
        radius: Math.max(0.8, item.radius),
        progress: Math.min(1, Math.max(0, item.progress)),
        r: _colour.r,
        g: _colour.g,
        b: _colour.b,
        kind: item.kind,
        cosDir: Math.cos(angle),
        sinDir: Math.sin(angle),
      });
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
    this.#elapsed += dt;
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
      this.#dir.setXY(write, entry.cosDir, entry.sinDir);
      write++;
    }
    this.#entries.length = write;

    for (const boss of this.#bossEntries) {
      if (write >= MAX_TELEGRAPHS) break;
      const progress = boss.progress;
      const fadeIn = Math.min(1, progress / 0.06);
      const alpha = (0.8 + progress * 0.16) * Math.max(0.35, fadeIn);
      const pulse = 0.5 + 0.5 * Math.sin(this.#elapsed * (9 + progress * 12));
      const { pattern, dashes } = patternCode(boss.kind);
      const spin = this.#elapsed * (boss.kind === 'lineSweep' ? 0.65 : 0.28);

      this.#place.setXYZW(write, boss.x, boss.z, boss.radius, progress);
      this.#tint.setXYZW(write, boss.r, boss.g, boss.b, alpha);
      this.#style.setXYZW(write, pattern, pulse, dashes, spin);
      this.#dir.setXY(write, boss.cosDir, boss.sinDir);
      write++;
    }

    this.#geometry.instanceCount = write;
    this.mesh.visible = write > 0;
    if (write > 0) {
      this.#place.needsUpdate = true;
      this.#tint.needsUpdate = true;
      this.#style.needsUpdate = true;
      this.#dir.needsUpdate = true;
    }
  }

  /** Warms up shader programs with one hidden instance when empty and enabled. */
  prime(): void {
    if (!this.#enabled || this.count > 0) return;
    this.#place.setXYZW(0, 0, -1000, 1e-6, 0);
    this.#tint.setXYZW(0, 0, 0, 0, 0);
    this.#style.setXYZW(0, 0, 0, 12, 0);
    this.#dir.setXY(0, 1, 0);
    this.#geometry.instanceCount = 1;
    this.mesh.visible = true;
    this.#place.needsUpdate = true;
    this.#tint.needsUpdate = true;
    this.#style.needsUpdate = true;
    this.#dir.needsUpdate = true;
  }

  clear(): void {
    this.#entries.length = 0;
    this.#bossEntries.length = 0;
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
