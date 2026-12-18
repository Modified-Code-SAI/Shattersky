/**
 * Refractive shockwaves, crystalline impact domes, and signal beacons for
 * Shattersky 2.0 combat events.
 *
 * Renders entirely in two lightweight instanced draw calls on `LAYER_FINE`
 * (planar chromatic shockwave rings + 3D Fresnel energy domes/beacons) with
 * zero render-target copies or heavy post-passes, staying 100% compatible with
 * both WebGPU (WGSL) and WebGL 2 (GLSL).
 */
import type { BiomeHazardKind, BossTitanId, ComboKind, WorldEventKind } from '@shattersky/protocol';
import {
  abs,
  atan,
  attribute,
  cameraViewMatrix,
  clamp,
  dot,
  float,
  length,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionViewDirection,
  pow,
  select,
  sin,
  smoothstep,
  transformNormalByViewMatrix,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

export const MAX_REFRACTION_WAVES = 48;
export const MAX_REFRACTION_DOMES = 24;
export const REFRACTION_RING_Y = 0.12;

export type RefractionWaveKind = 'ring' | 'implosion' | 'vortex' | 'crystal';
export type RefractionDomeKind = 'dome' | 'beacon';

export interface RefractionRingOptions {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly duration: number;
  readonly colour: number;
  readonly accentColour?: number;
  readonly kind?: RefractionWaveKind;
  readonly intensity?: number;
  readonly y?: number;
}

export interface RefractionDomeOptions {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly duration: number;
  readonly colour: number;
  readonly accentColour?: number;
  readonly kind?: RefractionDomeKind;
  readonly intensity?: number;
}

interface RingEntry {
  x: number;
  z: number;
  y: number;
  radius: number;
  duration: number;
  age: number;
  r: number;
  g: number;
  b: number;
  ar: number;
  ag: number;
  ab: number;
  kind: RefractionWaveKind;
  intensity: number;
}

interface DomeEntry {
  x: number;
  z: number;
  radius: number;
  height: number;
  duration: number;
  age: number;
  r: number;
  g: number;
  b: number;
  ar: number;
  ag: number;
  ab: number;
  kind: RefractionDomeKind;
  intensity: number;
}

const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 2, 1, 0, 3, 2]);
const _colour = new Color();
const _accent = new Color();

/** Style B & biome accent palette for Shattersky 2.0 refractive event VFX. */
export const REFRACTION_COLOURS = {
  aetherCyan: 0x38bdf8,
  voidIndigo: 0x6d28d9,
  stormBlue: 0x60b8ff,
  stormWhite: 0xd2e4ff,
  emberOrange: 0xff6a1f,
  emberGold: 0xffd166,
  brassGold: 0xf4cd78,
  brassHighlight: 0xfff3c4,
  stoneDust: 0xb9a083,
  stoneRim: 0xe8d5b5,
  windEmerald: 0xbef2d4,
  frostIce: 0x7dd3fc,
  frostPrism: 0xe0f7ff,
  tempestViolet: 0xa78bfa,
} as const;

export const BOSS_REFRACTION_PALETTE: Readonly<
  Record<BossTitanId, { readonly primary: number; readonly accent: number }>
> = {
  verdantWarden: { primary: 0x38bdf8, accent: 0x9ec94f },
  solarWyrm: { primary: 0xf59e0b, accent: 0xff5a1f },
  glacialSovereign: { primary: 0x7dd3fc, accent: 0xe0f7ff },
  tempestLeviathan: { primary: 0xa78bfa, accent: 0x38bdf8 },
};

function waveModeCode(kind: RefractionWaveKind): { mode: number; facets: number } {
  switch (kind) {
    case 'implosion':
      return { mode: 1, facets: 6 };
    case 'vortex':
      return { mode: 2, facets: 5 };
    case 'crystal':
      return { mode: 3, facets: 6 };
    case 'ring':
      return { mode: 0, facets: 8 };
  }
}

/** Builds a lightweight open-bottom unit hemisphere (`y ∈ [0, 1]`, radius `1`) for energy domes/beacons. */
function buildDomeGeometry(): InstancedBufferGeometry {
  const segs = 16;
  const rings = 7;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const phi = v * Math.PI * 0.5;
    const y = Math.sin(phi);
    const rad = Math.cos(phi);
    for (let s = 0; s <= segs; s++) {
      const theta = (s / segs) * Math.PI * 2;
      const x = Math.cos(theta) * rad;
      const z = Math.sin(theta) * rad;
      positions.push(x, y, z);
      normals.push(x, y, z);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(new BufferAttribute(new Uint16Array(indices), 1));
  return geometry;
}

export class RefractionWaves {
  readonly group = new Group();
  readonly ringMesh: Mesh;
  readonly domeMesh: Mesh;

  readonly #ringGeometry: InstancedBufferGeometry;
  readonly #ringMaterial: MeshBasicNodeMaterial;
  readonly #wavePlace: InstancedBufferAttribute;
  readonly #waveTint: InstancedBufferAttribute;
  readonly #waveAccent: InstancedBufferAttribute;
  readonly #waveStyle: InstancedBufferAttribute;
  readonly #rings: RingEntry[] = [];
  #ringEvict = 0;

  readonly #domeGeometry: InstancedBufferGeometry;
  readonly #domeMaterial: MeshBasicNodeMaterial;
  readonly #domePlace: InstancedBufferAttribute;
  readonly #domeTint: InstancedBufferAttribute;
  readonly #domeAccent: InstancedBufferAttribute;
  readonly #domeStyle: InstancedBufferAttribute;
  readonly #domes: DomeEntry[] = [];
  #domeEvict = 0;

  #enabled = true;
  #reducedMotion = false;

  constructor() {
    this.group.name = 'refraction waves';

    // --- Batch 1: Planar refractive shockwave rings ---
    const ringGeo = new InstancedBufferGeometry();
    ringGeo.setAttribute('position', new BufferAttribute(QUAD, 3));
    ringGeo.setIndex(new BufferAttribute(QUAD_INDEX, 1));
    this.#wavePlace = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_WAVES * 4), 4);
    this.#waveTint = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_WAVES * 4), 4);
    this.#waveAccent = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_WAVES * 4), 4);
    this.#waveStyle = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_WAVES * 4), 4);
    this.#wavePlace.setUsage(DynamicDrawUsage);
    this.#waveTint.setUsage(DynamicDrawUsage);
    this.#waveAccent.setUsage(DynamicDrawUsage);
    this.#waveStyle.setUsage(DynamicDrawUsage);
    ringGeo.setAttribute('wavePlace', this.#wavePlace);
    ringGeo.setAttribute('waveTint', this.#waveTint);
    ringGeo.setAttribute('waveAccent', this.#waveAccent);
    ringGeo.setAttribute('waveStyle', this.#waveStyle);
    ringGeo.instanceCount = 0;
    this.#ringGeometry = ringGeo;

    const ringMat = new MeshBasicNodeMaterial();
    const wPlace: Vec4Node = attribute('wavePlace', 'vec4');
    const wTint: Vec4Node = attribute('waveTint', 'vec4');
    const wAccent: Vec4Node = attribute('waveAccent', 'vec4');
    const wStyle: Vec4Node = attribute('waveStyle', 'vec4');
    const corner: Vec2Node = positionGeometry.xz;

    ringMat.positionNode = vec3(
      wPlace.x.add(corner.x.mul(wPlace.z)),
      wAccent.w,
      wPlace.y.add(corner.y.mul(wPlace.z)),
    );

    const dist = length(corner);
    const progress = clamp(wPlace.w, float(0.0), float(1.0));
    const safeCornerX = select(dist.lessThan(float(1e-5)), float(1e-5), corner.x);
    const angle = atan(corner.y, safeCornerX);

    // Mode selectors: 0 = ring, 1 = implosion, 2 = vortex, 3 = crystal.
    const isImplosion = smoothstep(float(0.4), float(0.6), wStyle.x).mul(
      smoothstep(float(1.4), float(1.6), wStyle.x).oneMinus(),
    );
    const isVortex = smoothstep(float(1.4), float(1.6), wStyle.x).mul(
      smoothstep(float(2.4), float(2.6), wStyle.x).oneMinus(),
    );
    const isCrystal = smoothstep(float(2.4), float(2.6), wStyle.x);

    const easedExpand = pow(max(progress, float(1e-5)), float(0.72));
    const easedImplode = pow(max(progress, float(1e-5)), float(0.78));
    const expandFront = mix(float(0.14), float(0.94), easedExpand);
    const implodeFront = mix(float(0.94), float(0.08), easedImplode);
    const front = mix(expandFront, implodeFront, isImplosion);

    // Chromatic refractive dispersion: primary leading crest + shifted inner caustic rim.
    const chroma = wStyle.z;
    const bandWidth = mix(float(0.11), float(0.16), isVortex);
    const primaryBand = smoothstep(float(0.0), bandWidth, abs(dist.sub(front))).oneMinus();
    const causticBand = smoothstep(
      float(0.0),
      bandWidth.mul(float(1.25)),
      abs(dist.sub(front.sub(chroma))),
    ).oneMinus();
    const trailFront = clamp(front.sub(float(0.14)), float(0.02), float(0.95));
    const trailBand = smoothstep(float(0.0), float(0.09), abs(dist.sub(trailFront)))
      .oneMinus()
      .mul(float(0.55));

    // Faceted caustic modulation: spiral arms for vortex, prism facets for crystal, subtle ripple for ring.
    const facets = wStyle.w;
    const phase = wStyle.y;
    const prismWave = abs(sin(angle.mul(facets).add(phase.mul(float(1.4)))));
    const spiralWave = sin(
      angle
        .mul(facets)
        .add(dist.mul(float(8.5)))
        .sub(phase.mul(float(5.5))),
    )
      .mul(float(0.5))
      .add(float(0.5));
    const rippleWave = sin(angle.mul(facets).sub(phase.mul(float(2.2))))
      .mul(float(0.22))
      .add(float(0.78));

    const shimmer = mix(
      mix(rippleWave, spiralWave.mul(float(0.85)).add(float(0.25)), isVortex),
      prismWave.mul(float(0.75)).add(float(0.35)),
      isCrystal,
    );

    // Implosion singularity core glow at epicenter.
    const coreEye = smoothstep(float(0.08), float(0.34), dist)
      .oneMinus()
      .mul(isImplosion)
      .mul(float(0.55).add(progress.mul(float(0.75))));

    const insideDisc = smoothstep(float(0.97), float(1.0), dist).oneMinus();
    const primaryWeight = primaryBand.mul(shimmer);
    const causticWeight = causticBand.mul(float(0.72)).add(trailBand);

    const hotCrest = pow(max(primaryBand, float(1e-5)), float(3.2)).mul(float(0.55));
    const colourOut: Vec3Node = wTint.rgb
      .mul(primaryWeight.add(coreEye))
      .add(wAccent.rgb.mul(causticWeight))
      .add(vec3(1.0, 0.98, 0.94).mul(hotCrest));

    const alphaOut = clamp(
      max(primaryWeight.add(coreEye), causticWeight.mul(float(0.78)))
        .mul(wTint.w)
        .mul(insideDisc),
      float(0.0),
      float(0.95),
    );

    ringMat.colorNode = colourOut;
    ringMat.opacityNode = alphaOut;
    ringMat.transparent = true;
    ringMat.depthWrite = false;
    ringMat.blending = AdditiveBlending;
    ringMat.side = DoubleSide;
    ringMat.fog = false;
    this.#ringMaterial = ringMat;

    this.ringMesh = new Mesh(ringGeo, ringMat);
    this.ringMesh.name = 'refraction:rings';
    this.ringMesh.frustumCulled = false;
    this.ringMesh.layers.set(LAYER_FINE);
    this.ringMesh.renderOrder = 6;
    this.ringMesh.visible = false;

    // --- Batch 2: 3D Fresnel refractive energy domes & signal beacons ---
    const domeGeo = buildDomeGeometry();
    this.#domePlace = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_DOMES * 4), 4);
    this.#domeTint = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_DOMES * 4), 4);
    this.#domeAccent = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_DOMES * 4), 4);
    this.#domeStyle = new InstancedBufferAttribute(new Float32Array(MAX_REFRACTION_DOMES * 4), 4);
    this.#domePlace.setUsage(DynamicDrawUsage);
    this.#domeTint.setUsage(DynamicDrawUsage);
    this.#domeAccent.setUsage(DynamicDrawUsage);
    this.#domeStyle.setUsage(DynamicDrawUsage);
    domeGeo.setAttribute('domePlace', this.#domePlace);
    domeGeo.setAttribute('domeTint', this.#domeTint);
    domeGeo.setAttribute('domeAccent', this.#domeAccent);
    domeGeo.setAttribute('domeStyle', this.#domeStyle);
    domeGeo.instanceCount = 0;
    this.#domeGeometry = domeGeo;

    const domeMat = new MeshBasicNodeMaterial();
    const dPlace: Vec4Node = attribute('domePlace', 'vec4');
    const dTint: Vec4Node = attribute('domeTint', 'vec4');
    const dAccent: Vec4Node = attribute('domeAccent', 'vec4');
    const dStyle: Vec4Node = attribute('domeStyle', 'vec4');
    const localPos: Vec3Node = positionGeometry;

    domeMat.positionNode = vec3(
      dPlace.x.add(localPos.x.mul(dPlace.z)),
      float(0.06).add(localPos.y.mul(dPlace.w)),
      dPlace.y.add(localPos.z.mul(dPlace.z)),
    );

    const viewNormal: Vec3Node = normalize(
      transformNormalByViewMatrix(normalize(normalGeometry), cameraViewMatrix),
    );
    const isBeacon = smoothstep(float(0.4), float(0.6), dStyle.x);
    const fresnel = pow(
      max(abs(dot(viewNormal, positionViewDirection)).oneMinus(), float(1e-5)),
      max(dStyle.z, float(1.1)),
    );
    const scanBand = sin(localPos.y.mul(float(14.0)).sub(dStyle.y.mul(float(5.5))))
      .mul(float(0.5))
      .add(float(0.5));
    const groundFade = smoothstep(float(0.0), float(0.14), localPos.y);
    const topFade = smoothstep(float(0.82), float(1.0), localPos.y).oneMinus();
    const beaconBody = mix(float(0.28), float(0.92), fresnel).mul(topFade);
    const domeBody = fresnel.mul(float(1.15)).add(scanBand.mul(dStyle.w).mul(float(0.32)));
    const shapeSignal = mix(domeBody, beaconBody.add(scanBand.mul(float(0.25))), isBeacon).mul(
      groundFade,
    );

    const domeColour: Vec3Node = mix(dTint.rgb, dAccent.rgb, scanBand.mul(float(0.55))).mul(
      shapeSignal.add(float(0.25)),
    );
    domeMat.colorNode = domeColour;
    domeMat.opacityNode = clamp(shapeSignal.mul(dTint.w), float(0.0), float(0.92));
    domeMat.transparent = true;
    domeMat.depthWrite = false;
    domeMat.blending = AdditiveBlending;
    domeMat.side = DoubleSide;
    domeMat.fog = false;
    this.#domeMaterial = domeMat;

    this.domeMesh = new Mesh(domeGeo, domeMat);
    this.domeMesh.name = 'refraction:domes';
    this.domeMesh.frustumCulled = false;
    this.domeMesh.layers.set(LAYER_FINE);
    this.domeMesh.renderOrder = 7;
    this.domeMesh.visible = false;

    this.group.add(this.ringMesh, this.domeMesh);
  }

  /** Total active refractive shockwave rings + domes. */
  get count(): number {
    return this.#rings.length + this.#domes.length;
  }

  get ringCount(): number {
    return this.#rings.length;
  }

  get domeCount(): number {
    return this.#domes.length;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    if (!enabled) this.clear();
  }

  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  setReducedMotion(reduced: boolean): void {
    this.#reducedMotion = reduced;
  }

  /** Spawns a planar refractive shockwave ring (`ring | implosion | vortex | crystal`). */
  spawnRing(options: RefractionRingOptions): void {
    if (!this.#enabled) return;
    if (
      !Number.isFinite(options.x) ||
      !Number.isFinite(options.z) ||
      !Number.isFinite(options.radius) ||
      !Number.isFinite(options.duration)
    ) {
      return;
    }
    _colour.setHex(
      Number.isFinite(options.colour) ? options.colour : REFRACTION_COLOURS.aetherCyan,
    );
    _accent.setHex(
      options.accentColour !== undefined && Number.isFinite(options.accentColour)
        ? options.accentColour
        : REFRACTION_COLOURS.brassGold,
    );
    const entry: RingEntry = {
      x: options.x,
      z: options.z,
      y: options.y !== undefined && Number.isFinite(options.y) ? options.y : REFRACTION_RING_Y,
      radius: Math.max(0.5, options.radius),
      duration: Math.max(0.1, options.duration),
      age: 0,
      r: _colour.r,
      g: _colour.g,
      b: _colour.b,
      ar: _accent.r,
      ag: _accent.g,
      ab: _accent.b,
      kind: options.kind ?? 'ring',
      intensity:
        options.intensity !== undefined && Number.isFinite(options.intensity)
          ? Math.max(0.1, Math.min(3, options.intensity))
          : 1.25,
    };
    if (this.#rings.length < MAX_REFRACTION_WAVES) {
      this.#rings.push(entry);
    } else {
      this.#rings[this.#ringEvict % MAX_REFRACTION_WAVES] = entry;
      this.#ringEvict = (this.#ringEvict + 1) % MAX_REFRACTION_WAVES;
    }
  }

  /** Spawns a 3D Fresnel refractive energy dome or towering signal beacon. */
  spawnDome(options: RefractionDomeOptions): void {
    if (!this.#enabled) return;
    if (
      !Number.isFinite(options.x) ||
      !Number.isFinite(options.z) ||
      !Number.isFinite(options.radius) ||
      !Number.isFinite(options.height) ||
      !Number.isFinite(options.duration)
    ) {
      return;
    }
    _colour.setHex(Number.isFinite(options.colour) ? options.colour : REFRACTION_COLOURS.brassGold);
    _accent.setHex(
      options.accentColour !== undefined && Number.isFinite(options.accentColour)
        ? options.accentColour
        : REFRACTION_COLOURS.aetherCyan,
    );
    const entry: DomeEntry = {
      x: options.x,
      z: options.z,
      radius: Math.max(0.4, options.radius),
      height: Math.max(0.5, options.height),
      duration: Math.max(0.12, options.duration),
      age: 0,
      r: _colour.r,
      g: _colour.g,
      b: _colour.b,
      ar: _accent.r,
      ag: _accent.g,
      ab: _accent.b,
      kind: options.kind ?? 'dome',
      intensity:
        options.intensity !== undefined && Number.isFinite(options.intensity)
          ? Math.max(0.1, Math.min(3, options.intensity))
          : 1.2,
    };
    if (this.#domes.length < MAX_REFRACTION_DOMES) {
      this.#domes.push(entry);
    } else {
      this.#domes[this.#domeEvict % MAX_REFRACTION_DOMES] = entry;
      this.#domeEvict = (this.#domeEvict + 1) % MAX_REFRACTION_DOMES;
    }
  }

  /** 1. Elemental cross-ability combo detonation (`singularity`, `arcOverload`, `firestormSweep`). */
  triggerCombo(kind: ComboKind, x: number, z: number, radius: number): void {
    const r = Math.max(2.5, radius);
    if (kind === 'singularity') {
      this.spawnRing({
        x,
        z,
        radius: r * 1.18,
        duration: 0.62,
        colour: REFRACTION_COLOURS.aetherCyan,
        accentColour: REFRACTION_COLOURS.voidIndigo,
        kind: 'implosion',
        intensity: 1.8,
      });
      this.spawnDome({
        x,
        z,
        radius: r * 0.82,
        height: r * 0.68,
        duration: 0.56,
        colour: REFRACTION_COLOURS.voidIndigo,
        accentColour: REFRACTION_COLOURS.aetherCyan,
        kind: 'dome',
        intensity: 1.5,
      });
      return;
    }
    if (kind === 'arcOverload') {
      this.spawnDome({
        x,
        z,
        radius: r * 1.05,
        height: r * 0.78,
        duration: 0.58,
        colour: REFRACTION_COLOURS.stormBlue,
        accentColour: REFRACTION_COLOURS.stormWhite,
        kind: 'dome',
        intensity: 1.75,
      });
      this.spawnRing({
        x,
        z,
        radius: r * 1.2,
        duration: 0.52,
        colour: REFRACTION_COLOURS.stormBlue,
        accentColour: REFRACTION_COLOURS.stormWhite,
        kind: 'crystal',
        intensity: 1.65,
      });
      return;
    }
    // firestormSweep
    this.spawnRing({
      x,
      z,
      radius: r * 1.25,
      duration: 0.68,
      colour: REFRACTION_COLOURS.emberOrange,
      accentColour: REFRACTION_COLOURS.emberGold,
      kind: 'vortex',
      intensity: 1.75,
    });
    this.spawnDome({
      x,
      z,
      radius: r * 0.72,
      height: r * 0.52,
      duration: 0.52,
      colour: REFRACTION_COLOURS.emberGold,
      accentColour: REFRACTION_COLOURS.emberOrange,
      kind: 'dome',
      intensity: 1.35,
    });
  }

  /** 2. Gilded brass Perfect-Ward parry shockwave dome. */
  triggerPerfectWard(x: number, z: number, radius = 3.8): void {
    this.spawnDome({
      x,
      z,
      radius,
      height: radius * 0.85,
      duration: 0.62,
      colour: REFRACTION_COLOURS.brassGold,
      accentColour: REFRACTION_COLOURS.brassHighlight,
      kind: 'dome',
      intensity: 1.85,
    });
    this.spawnRing({
      x,
      z,
      radius: radius * 1.28,
      duration: 0.55,
      colour: REFRACTION_COLOURS.brassHighlight,
      accentColour: REFRACTION_COLOURS.brassGold,
      kind: 'crystal',
      intensity: 1.7,
    });
  }

  /** 3. Biome Boss Titan phase transition or weak-point exposure pulse. */
  triggerBossPhaseShift(
    bossId: BossTitanId,
    x: number,
    z: number,
    phase: 1 | 2 | 3,
    weakPointExposed: boolean,
  ): void {
    const palette = BOSS_REFRACTION_PALETTE[bossId] ?? BOSS_REFRACTION_PALETTE.verdantWarden;
    if (weakPointExposed) {
      this.spawnRing({
        x,
        z,
        radius: 5.2,
        duration: 0.65,
        colour: REFRACTION_COLOURS.brassGold,
        accentColour: palette.primary,
        kind: 'crystal',
        intensity: 1.5,
      });
      return;
    }
    const scale = phase === 3 ? 9.5 : 7.4;
    this.spawnDome({
      x,
      z,
      radius: scale * 0.78,
      height: scale * 0.62,
      duration: 0.85,
      colour: palette.primary,
      accentColour: palette.accent,
      kind: 'dome',
      intensity: phase === 3 ? 2.1 : 1.75,
    });
    this.spawnRing({
      x,
      z,
      radius: scale * 1.12,
      duration: 0.78,
      colour: palette.primary,
      accentColour: palette.accent,
      kind: 'crystal',
      intensity: phase === 3 ? 2.0 : 1.65,
    });
  }

  /** 4. Domino chain-topple shockwave ring. */
  triggerChainTopple(x: number, z: number, radius = 3.4): void {
    this.spawnRing({
      x,
      z,
      radius,
      duration: 0.52,
      colour: REFRACTION_COLOURS.stoneRim,
      accentColour: REFRACTION_COLOURS.brassGold,
      kind: 'ring',
      intensity: 1.35,
    });
  }

  /** 5. Destructible cliff rim crumble fracture ring. */
  triggerRimCrumble(x: number, z: number, radius: number): void {
    const r = Math.max(2.2, radius * 1.35);
    this.spawnRing({
      x,
      z,
      radius: r,
      duration: 0.62,
      colour: REFRACTION_COLOURS.stoneDust,
      accentColour: REFRACTION_COLOURS.aetherCyan,
      kind: 'crystal',
      intensity: 1.45,
    });
  }

  /** 6. Soaring brass-gold mid-raid Rally Flare signal beacon. */
  triggerRallyFlare(x: number, z: number): void {
    this.spawnDome({
      x,
      z,
      radius: 1.35,
      height: 15,
      duration: 1.35,
      colour: REFRACTION_COLOURS.brassGold,
      accentColour: REFRACTION_COLOURS.brassHighlight,
      kind: 'beacon',
      intensity: 1.85,
    });
    this.spawnRing({
      x,
      z,
      radius: 4.4,
      duration: 0.72,
      colour: REFRACTION_COLOURS.brassGold,
      accentColour: REFRACTION_COLOURS.brassHighlight,
      kind: 'crystal',
      intensity: 1.5,
    });
  }

  /** 7. Interactive biome hazard pulse (`tailwindGust`, `magmaFissure`, `frostSquall`, `lightningConduit`). */
  triggerBiomeHazard(kind: BiomeHazardKind, x: number, z: number, radius: number): void {
    const r = Math.max(2.2, radius);
    switch (kind) {
      case 'tailwindGust':
        this.spawnRing({
          x,
          z,
          radius: r * 1.12,
          duration: 0.68,
          colour: REFRACTION_COLOURS.windEmerald,
          accentColour: REFRACTION_COLOURS.aetherCyan,
          kind: 'vortex',
          intensity: 1.25,
        });
        break;
      case 'magmaFissure':
        this.spawnRing({
          x,
          z,
          radius: r * 1.08,
          duration: 0.62,
          colour: REFRACTION_COLOURS.emberOrange,
          accentColour: REFRACTION_COLOURS.emberGold,
          kind: 'ring',
          intensity: 1.55,
        });
        break;
      case 'frostSquall':
        this.spawnRing({
          x,
          z,
          radius: r * 1.12,
          duration: 0.68,
          colour: REFRACTION_COLOURS.frostIce,
          accentColour: REFRACTION_COLOURS.frostPrism,
          kind: 'crystal',
          intensity: 1.45,
        });
        break;
      case 'lightningConduit':
        this.spawnDome({
          x,
          z,
          radius: r * 0.7,
          height: r * 0.75,
          duration: 0.48,
          colour: REFRACTION_COLOURS.tempestViolet,
          accentColour: REFRACTION_COLOURS.stormWhite,
          kind: 'dome',
          intensity: 1.6,
        });
        this.spawnRing({
          x,
          z,
          radius: r * 1.15,
          duration: 0.5,
          colour: REFRACTION_COLOURS.stormBlue,
          accentColour: REFRACTION_COLOURS.tempestViolet,
          kind: 'crystal',
          intensity: 1.55,
        });
        break;
    }
  }

  /** 8. Descending Starheart meteor sky-beacon or claim burst. */
  triggerWorldEvent(kind: WorldEventKind, x: number, z: number, claimed: boolean): void {
    const primary =
      kind === 'starheartMeteor' ? REFRACTION_COLOURS.aetherCyan : REFRACTION_COLOURS.brassGold;
    const accent =
      kind === 'starheartMeteor' ? REFRACTION_COLOURS.brassGold : REFRACTION_COLOURS.emberGold;
    if (!claimed) {
      this.spawnDome({
        x,
        z,
        radius: 1.6,
        height: 18,
        duration: 1.5,
        colour: primary,
        accentColour: accent,
        kind: 'beacon',
        intensity: 1.9,
      });
    }
    this.spawnRing({
      x,
      z,
      radius: claimed ? 5.2 : 4.6,
      duration: 0.78,
      colour: primary,
      accentColour: accent,
      kind: 'crystal',
      intensity: claimed ? 1.75 : 1.55,
    });
  }

  /** 9. Gilded Roguelite Sky-Expedition relic selection shimmer wave. */
  triggerRelicDraft(x: number, z: number): void {
    this.spawnDome({
      x,
      z,
      radius: 4.5,
      height: 3.4,
      duration: 0.82,
      colour: REFRACTION_COLOURS.brassGold,
      accentColour: REFRACTION_COLOURS.aetherCyan,
      kind: 'dome',
      intensity: 1.55,
    });
    this.spawnRing({
      x,
      z,
      radius: 6.0,
      duration: 0.85,
      colour: REFRACTION_COLOURS.brassHighlight,
      accentColour: REFRACTION_COLOURS.aetherCyan,
      kind: 'crystal',
      intensity: 1.5,
    });
  }

  /** Advances wave/dome timers and uploads GPU instanced buffers. */
  update(seconds: number): void {
    if (!this.#enabled) {
      this.ringMesh.visible = false;
      this.domeMesh.visible = false;
      this.#ringGeometry.instanceCount = 0;
      this.#domeGeometry.instanceCount = 0;
      return;
    }
    const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const motionBright = this.#reducedMotion ? 0.52 : 1;
    const motionSpeed = this.#reducedMotion ? 0.35 : 1;
    const chromaScale = this.#reducedMotion ? 0.015 : 0.045;

    // Rings
    let writeRings = 0;
    for (const entry of this.#rings) {
      entry.age += dt;
      if (entry.age >= entry.duration) continue;
      this.#rings[writeRings] = entry;
      const progress = Math.min(1, Math.max(0, entry.age / entry.duration));
      const fadeIn = Math.min(1, progress / 0.1);
      const fadeOut = (1 - progress) * (1 - progress);
      const alpha = 0.88 * fadeIn * fadeOut * motionBright;
      const bright = entry.intensity * motionBright;
      const { mode, facets } = waveModeCode(entry.kind);

      this.#wavePlace.setXYZW(writeRings, entry.x, entry.z, entry.radius, progress);
      this.#waveTint.setXYZW(
        writeRings,
        entry.r * bright,
        entry.g * bright,
        entry.b * bright,
        alpha,
      );
      this.#waveAccent.setXYZW(
        writeRings,
        entry.ar * bright,
        entry.ag * bright,
        entry.ab * bright,
        entry.y,
      );
      this.#waveStyle.setXYZW(writeRings, mode, entry.age * motionSpeed, chromaScale, facets);
      writeRings++;
    }
    this.#rings.length = writeRings;
    this.#ringGeometry.instanceCount = writeRings;
    this.ringMesh.visible = writeRings > 0;
    if (writeRings > 0) {
      this.#wavePlace.needsUpdate = true;
      this.#waveTint.needsUpdate = true;
      this.#waveAccent.needsUpdate = true;
      this.#waveStyle.needsUpdate = true;
    }

    // Domes & Beacons
    let writeDomes = 0;
    for (const entry of this.#domes) {
      entry.age += dt;
      if (entry.age >= entry.duration) continue;
      this.#domes[writeDomes] = entry;
      const progress = Math.min(1, Math.max(0, entry.age / entry.duration));
      const isBeacon = entry.kind === 'beacon';
      const expand = isBeacon
        ? 0.85 + Math.sin(progress * Math.PI) * 0.25
        : 0.25 + 0.75 * Math.sqrt(progress);
      const heightScale = isBeacon ? 0.35 + Math.min(1, progress * 3.2) * 0.65 : expand;
      const fadeIn = Math.min(1, progress / 0.12);
      const fadeOut = (1 - progress) * (1 - progress);
      const alpha = (isBeacon ? 0.76 : 0.82) * fadeIn * fadeOut * motionBright;
      const bright = entry.intensity * motionBright;

      this.#domePlace.setXYZW(
        writeDomes,
        entry.x,
        entry.z,
        entry.radius * expand,
        entry.height * heightScale,
      );
      this.#domeTint.setXYZW(
        writeDomes,
        entry.r * bright,
        entry.g * bright,
        entry.b * bright,
        alpha,
      );
      this.#domeAccent.setXYZW(
        writeDomes,
        entry.ar * bright,
        entry.ag * bright,
        entry.ab * bright,
        progress,
      );
      this.#domeStyle.setXYZW(
        writeDomes,
        isBeacon ? 1 : 0,
        entry.age * motionSpeed,
        isBeacon ? 1.8 : 2.3,
        this.#reducedMotion ? 0.35 : 0.9,
      );
      writeDomes++;
    }
    this.#domes.length = writeDomes;
    this.#domeGeometry.instanceCount = writeDomes;
    this.domeMesh.visible = writeDomes > 0;
    if (writeDomes > 0) {
      this.#domePlace.needsUpdate = true;
      this.#domeTint.needsUpdate = true;
      this.#domeAccent.needsUpdate = true;
      this.#domeStyle.needsUpdate = true;
    }
  }

  /** Warms up shader pipelines with one unseen instance when empty and enabled. */
  prime(): void {
    if (!this.#enabled) return;
    if (this.#rings.length === 0) {
      this.#wavePlace.setXYZW(0, 0, -1000, 1e-6, 0);
      this.#waveTint.setXYZW(0, 0, 0, 0, 0);
      this.#waveAccent.setXYZW(0, 0, 0, 0, -100);
      this.#waveStyle.setXYZW(0, 0, 0, 0.02, 6);
      this.#ringGeometry.instanceCount = 1;
      this.ringMesh.visible = true;
      this.#wavePlace.needsUpdate = true;
      this.#waveTint.needsUpdate = true;
      this.#waveAccent.needsUpdate = true;
      this.#waveStyle.needsUpdate = true;
    }
    if (this.#domes.length === 0) {
      this.#domePlace.setXYZW(0, 0, -1000, 1e-6, 1e-6);
      this.#domeTint.setXYZW(0, 0, 0, 0, 0);
      this.#domeAccent.setXYZW(0, 0, 0, 0, 0);
      this.#domeStyle.setXYZW(0, 0, 0, 2.2, 0);
      this.#domeGeometry.instanceCount = 1;
      this.domeMesh.visible = true;
      this.#domePlace.needsUpdate = true;
      this.#domeTint.needsUpdate = true;
      this.#domeAccent.needsUpdate = true;
      this.#domeStyle.needsUpdate = true;
    }
  }

  clear(): void {
    this.#rings.length = 0;
    this.#domes.length = 0;
    this.#ringEvict = 0;
    this.#domeEvict = 0;
    this.#ringGeometry.instanceCount = 0;
    this.#domeGeometry.instanceCount = 0;
    this.ringMesh.visible = false;
    this.domeMesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
    this.#ringGeometry.dispose();
    this.#ringMaterial.dispose();
    this.#domeGeometry.dispose();
    this.#domeMaterial.dispose();
  }
}
