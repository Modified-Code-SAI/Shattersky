/**
 * Walls of light: a zone that stands as a ring of light round its edge, such
 * as Sol Maren's Hardlight Wall, which stops the shots of her foes.
 *
 * A wall is an open drum of hard gold light, made of panels laid like
 * bricks, with a bright seam round each. It rises from the ground as it goes
 * up, a band of light climbs it now and then while it stands, and it thins
 * toward its top, because it is open to the sky. It is light, so it adds to
 * what is behind it and hides nothing.
 *
 * All the walls together are one drawing command.
 */
import {
  abs,
  attribute,
  dot,
  float,
  floor,
  fract,
  hash,
  max,
  min,
  mix,
  normalView,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  type Node,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';

type FloatNode = Node<'float'>;

/** The most walls drawn at once. */
const MAX_WALLS = 16;
/** About how wide and how tall each panel is, in tiles. */
const PANEL = 0.62;
/** How many rows of panels a wall has, whatever its height. */
const ROWS = 5;
/** How bright the seams between panels are. Above 1 they bloom a little. */
const SEAM_BRIGHT = 0.85;

const _matrix = new Matrix4();
const _colour = new Color();

export class HardlightWalls {
  readonly mesh: InstancedMesh;

  readonly #material: MeshBasicNodeMaterial;
  /** Each wall's colour. */
  readonly #tint: InstancedBufferAttribute;
  /** Each wall's state: how much shows, how far it has risen, its own seed, and how many panels go round it. */
  readonly #state: InstancedBufferAttribute;
  readonly #time = uniform(0);
  #count = 0;

  constructor() {
    // An open drum one tile across and one tall, standing on the ground: its
    // `uv.x` runs once round it, and its `uv.y` from 0 at its foot to 1 at its top.
    const geometry = new CylinderGeometry(1, 1, 1, 72, 1, true);
    geometry.translate(0, 0.5, 0);
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_WALLS * 3), 3);
    this.#tint.setUsage(DynamicDrawUsage);
    this.#state = new InstancedBufferAttribute(new Float32Array(MAX_WALLS * 4), 4);
    this.#state.setUsage(DynamicDrawUsage);
    geometry.setAttribute('wallTint', this.#tint);
    geometry.setAttribute('wallState', this.#state);

    const tint = attribute('wallTint', 'vec3');
    const state = attribute('wallState', 'vec4');
    const shown: FloatNode = state.x;
    const raised: FloatNode = state.y;
    const seed: FloatNode = state.z;
    const around: FloatNode = state.w;
    const height: FloatNode = uv().y;

    // The panels, laid like bricks: every other row is half a panel round.
    const row = floor(height.mul(ROWS));
    const across = uv().x.mul(around).add(row.mod(2).mul(0.5));
    const inU = fract(across);
    const inV = fract(height.mul(ROWS));
    // How near the edge of its panel a point is: 0 on the seam, 0.5 in the middle.
    const fromSeam = min(min(inU, inU.oneMinus()), min(inV, inV.oneMinus()));
    const seam = smoothstep(0.005, 0.045, fromSeam).oneMinus();
    // Each panel glows a little brighter and dimmer than its neighbours, slowly.
    const cell = floor(across).add(row.mul(131)).add(seed);
    const flicker = sin(this.#time.mul(1.6).add(hash(cell).mul(6.283)))
      .mul(0.5)
      .add(0.5);
    const fill = flicker.mul(0.08).add(0.08);
    // Now and then a band of light climbs the wall.
    const climb = fract(this.#time.mul(0.33).add(seed.mul(0.17)));
    const band = smoothstep(0, 0.1, abs(height.sub(climb)))
      .oneMinus()
      .mul(0.35);
    // Brightest where the wall turns away from the eye: its outline.
    const facing = abs(dot(normalView, positionViewDirection));
    const outline = pow(max(facing.oneMinus(), 1e-5), float(2.4)).mul(0.5);
    // A hard bright line where it meets the ground, and open to the sky above.
    const foot = smoothstep(0.0, 0.07, height).oneMinus().mul(1.6);
    const thins = smoothstep(0.15, 1, height).oneMinus();
    // While it rises, only what is below its rising edge shows, and the edge is bright.
    const below = step(height, raised);
    const edge = smoothstep(raised.sub(0.08), raised, height).mul(step(raised, 0.999)).mul(1.6);

    const amount = seam
      .mul(SEAM_BRIGHT)
      .add(fill)
      .add(band)
      .add(outline)
      .mul(thins)
      .add(foot)
      .add(edge);
    // The seams and the foot are nearly white, the panels between them gold.
    const whiter = max(seam.mul(0.4), max(foot, edge).mul(0.3)).clamp(0, 1);
    const material = new MeshBasicNodeMaterial();
    material.colorNode = mix(tint, vec3(1), whiter).mul(amount.mul(below).mul(shown));
    // It is light, so the haze does not dim it, and it adds to what is behind it.
    material.fog = false;
    material.blending = AdditiveBlending;
    material.transparent = true;
    material.depthWrite = false;
    material.side = DoubleSide;
    this.#material = material;

    this.mesh = new InstancedMesh(geometry, material, MAX_WALLS);
    this.mesh.name = 'hardlight walls';
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.layers.set(LAYER_FINE);
    // Drawn after everything solid and after the water, so it lies over them.
    this.mesh.renderOrder = 5;
  }

  /** How many walls stand this frame. */
  get count(): number {
    return this.#count;
  }

  /** Starts a frame's walls. Each `add` stands one, and `end` shows them. */
  begin(time: number): void {
    this.#count = 0;
    this.#time.value = time;
  }

  /**
   * Stands a wall round a spot. `shown` is how much of it shows, from 0 to 1,
   * and `raised` how far it has risen, from 0 at the ground to 1 whole. `id`
   * keeps each wall's flicker its own.
   */
  add(
    x: number,
    z: number,
    radius: number,
    height: number,
    colour: number,
    shown: number,
    raised: number,
    id: number,
  ): void {
    if (this.#count >= MAX_WALLS || shown <= 0 || radius <= 0) return;
    const index = this.#count++;
    _matrix.makeScale(radius, height, radius).setPosition(x, 0, z);
    this.mesh.setMatrixAt(index, _matrix);
    _colour.setHex(colour);
    this.#tint.setXYZ(index, _colour.r, _colour.g, _colour.b);
    const around = Math.max(6, Math.round((Math.PI * 2 * radius) / PANEL));
    this.#state.setXYZW(index, shown, raised, (id % 97) * 7, around);
  }

  end(): void {
    this.mesh.count = this.#count;
    this.mesh.visible = this.#count > 0;
    if (this.#count === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#tint.needsUpdate = true;
    this.#state.needsUpdate = true;
  }

  /**
   * Draws one wall too small to see in the next picture, when none stands,
   * so that the graphics card has its program ready before the first wall.
   * The next frame puts it away again.
   */
  prime(): void {
    if (this.#count > 0) return;
    _matrix.makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -1000, 0);
    this.mesh.setMatrixAt(0, _matrix);
    this.#tint.setXYZ(0, 0, 0, 0);
    this.#state.setXYZW(0, 0, 0, 0, 6);
    this.mesh.count = 1;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#tint.needsUpdate = true;
    this.#state.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.#material.dispose();
  }
}
