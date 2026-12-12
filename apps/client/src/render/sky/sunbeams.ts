/**
 * Soft additive volumetric sun-shaft cones streaming diagonally across the
 * floating island along `atmosphere.sunDirection`.
 *
 * Rendered in 1 single draw call on `LAYER_FINE` (excluded from the AO
 * pre-pass), tinted by `atmosphere.sunColour`, with smooth view-angle Fresnel
 * edge falloff and vertical fade so golden morning, afternoon, and Starfall
 * light feels painterly without washing out tactical readability.
 * Automatically disabled on `low` quality and software WebGL.
 */
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  dot,
  float,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  transformNormalByViewMatrix,
  uv,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
  type Node,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import type { Atmosphere } from './atmosphere.ts';

type Vec3Node = Node<'vec3'>;
type FloatNode = Node<'float'>;

interface ShaftSpec {
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly topRadius: number;
  readonly bottomRadius: number;
  readonly length: number;
  readonly phase: number;
}

/** Five asymmetric sun shafts framing the island meadow and shoulders gracefully. */
const SHAFTS: readonly ShaftSpec[] = [
  { offsetX: -10.5, offsetZ: -6.5, topRadius: 1.9, bottomRadius: 5.4, length: 40, phase: 0.4 },
  { offsetX: 0.8, offsetZ: -11.0, topRadius: 2.4, bottomRadius: 6.8, length: 44, phase: 1.9 },
  { offsetX: 11.2, offsetZ: -2.0, topRadius: 1.8, bottomRadius: 5.1, length: 38, phase: 3.1 },
  { offsetX: -5.4, offsetZ: 8.6, topRadius: 2.1, bottomRadius: 6.2, length: 42, phase: 4.5 },
  { offsetX: 7.4, offsetZ: 9.8, topRadius: 1.7, bottomRadius: 4.9, length: 36, phase: 5.6 },
];

const RADIAL_SEGMENTS = 14;
const _up = new Vector3(0, 1, 0);
const _sunDir = new Vector3();
const _quat = new Quaternion();

/**
 * Merges open-ended tapered sun-shaft cones into a single `BufferGeometry`
 * along local `+Y` (base at `y = 0`, sunward top at `y = length`).
 */
export function buildSunbeamGeometry(shaftCount = SHAFTS.length): BufferGeometry {
  const active = SHAFTS.slice(0, Math.max(1, Math.min(SHAFTS.length, shaftCount)));
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const phases: number[] = [];
  const indices: number[] = [];

  for (const shaft of active) {
    const baseVertex = positions.length / 3;
    const slope = (shaft.bottomRadius - shaft.topRadius) / shaft.length;
    const ny = slope / Math.hypot(1, slope);
    const nr = 1 / Math.hypot(1, slope);

    for (let i = 0; i <= RADIAL_SEGMENTS; i++) {
      const u = i / RADIAL_SEGMENTS;
      const theta = u * Math.PI * 2;
      const cos = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Bottom ring (y = 0, near island canopy/meadow).
      positions.push(
        shaft.offsetX + cos * shaft.bottomRadius,
        0,
        shaft.offsetZ + sinT * shaft.bottomRadius,
      );
      normals.push(cos * nr, ny, sinT * nr);
      uvs.push(u, 0);
      phases.push(shaft.phase);

      // Top ring (y = shaft.length, toward the sun).
      positions.push(
        shaft.offsetX + cos * shaft.topRadius,
        shaft.length,
        shaft.offsetZ + sinT * shaft.topRadius,
      );
      normals.push(cos * nr, ny, sinT * nr);
      uvs.push(u, 1);
      phases.push(shaft.phase);
    }

    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const b0 = baseVertex + i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      indices.push(b0, b1, t0, b1, t1, t0);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('beamPhase', new BufferAttribute(new Float32Array(phases), 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

export class Sunbeams {
  readonly mesh: Mesh;

  readonly #atmosphere: Atmosphere;
  readonly #geometry: BufferGeometry;
  readonly #material: MeshBasicNodeMaterial;
  #enabled = true;

  constructor(atmosphere: Atmosphere) {
    this.#atmosphere = atmosphere;
    this.#geometry = buildSunbeamGeometry();
    this.#material = this.#createMaterial(atmosphere);
    this.mesh = new Mesh(this.#geometry, this.#material);
    this.mesh.name = 'sunbeams';
    this.mesh.layers.set(LAYER_FINE);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  /** Enables or hides sunbeams (hidden on `low` quality or software WebGL). */
  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    if (!enabled) this.mesh.visible = false;
  }

  /** Aligns the sun-shaft cones along `atmosphere.sunDirection` over the active island. */
  update(centreX: number, centreZ: number, rimRadius: number, enabled = this.#enabled): void {
    this.#enabled = enabled;
    const sun = this.#atmosphere.sunDirection.value;
    const finiteSun = Number.isFinite(sun.x) && Number.isFinite(sun.y) && Number.isFinite(sun.z);
    const len = finiteSun ? sun.length() : 0;
    if (!enabled || !finiteSun || !(len > 1e-4) || !(sun.y / len >= 0.05)) {
      this.mesh.visible = false;
      return;
    }

    _sunDir.copy(sun).divideScalar(len);
    _quat.setFromUnitVectors(_up, _sunDir);
    const scale = Math.max(0.6, rimRadius / 22);

    this.mesh.visible = true;
    this.mesh.quaternion.copy(_quat);
    this.mesh.scale.setScalar(scale);
    // Anchor slightly below canopy level so bottom vertical fade blends softly above the meadow.
    this.mesh.position.set(
      centreX - _sunDir.x * 3.5 * scale,
      -2.0,
      centreZ - _sunDir.z * 3.5 * scale,
    );
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.#material.dispose();
  }

  #createMaterial(atmosphere: Atmosphere): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial();
    material.transparent = true;
    material.depthWrite = false;
    material.blending = AdditiveBlending;
    material.side = DoubleSide;
    material.fog = false;

    const viewNormal: Vec3Node = normalize(
      transformNormalByViewMatrix(normalize(normalWorldGeometry), cameraViewMatrix),
    );
    // Brightest along the shaft axis, fading to 0 at grazing silhouette edges.
    const facing: FloatNode = abs(dot(viewNormal, positionViewDirection));
    const edgeFade: FloatNode = pow(max(facing, 1e-5), float(2.2));

    // Smooth vertical fade at both top and bottom so no flat cap boundary ever reads.
    const v: FloatNode = uv().y;
    const verticalFade: FloatNode = smoothstep(0.0, 0.28, v).mul(
      smoothstep(0.56, 1.0, v).oneMinus(),
    );

    // Rich golden rays in morning/afternoon/Starfall, fading smoothly near the horizon.
    const sunElevation: FloatNode = clamp(atmosphere.sunDirection.y, 0, 1);
    const elevationFade: FloatNode = smoothstep(0.06, 0.24, sunElevation).mul(
      mix(float(1.0), float(0.68), smoothstep(0.62, 0.95, sunElevation)),
    );
    const intensityScale: FloatNode = clamp(atmosphere.sunIntensity.div(3.8), 0.25, 1.3);

    const phase: FloatNode = attribute('beamPhase', 'float');
    const shimmer: FloatNode = sin(atmosphere.time.mul(0.42).add(phase)).mul(0.18).add(0.82);

    const tint: Vec3Node = mix(atmosphere.sunColour.rgb, atmosphere.horizon.rgb, 0.2);
    material.colorNode = tint;
    material.opacityNode = edgeFade
      .mul(verticalFade)
      .mul(elevationFade)
      .mul(intensityScale)
      .mul(shimmer)
      .mul(0.085);
    return material;
  }
}
