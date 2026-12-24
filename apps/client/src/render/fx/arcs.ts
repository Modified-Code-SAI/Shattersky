/**
 * Strokes of light from one point to another: the leaps of the Ambush Coil's
 * lightning and the legs of the Prism Tower's beam.
 *
 * A stroke is over in a fifth of a second. It is a run of thin glowing bars,
 * laid end to end along a crooked path for lightning or as one straight bar
 * for a beam, and it thins away to nothing as it ends. All the strokes
 * together are one drawing command.
 */
import {
  abs,
  attribute,
  dot,
  float,
  max,
  mix,
  normalView,
  normalize,
  positionViewDirection,
  pow,
  vec3,
} from 'three/tsl';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { seededRandom } from '../noise.ts';

export interface ArcLook {
  /** An ordinary sRGB hex colour. */
  readonly colour: number;
  /** Multiplies the colour. Above 1 it is bright enough to bloom. */
  readonly bright: number;
  /** How thick the stroke is as it strikes, in tiles. */
  readonly width: number;
  /** How long it lasts, in seconds. */
  readonly life: number;
  /**
   * How crooked its path is: the farthest a corner strays from the straight
   * line, as a share of the stroke's length. 0 for a beam.
   */
  readonly jag: number;
  /** Seconds until it strikes a second time along a new path, as lightning does. 0 for once. */
  readonly again: number;
  /** The size of the glow where it lands, in tiles. */
  readonly glow: number;
  /**
   * The colours of the strokes after the first, in turn: a beam that a prism
   * splits comes apart into its colours. Left out, every stroke has `colour`.
   */
  readonly split?: readonly number[];
  /**
   * How bright the strokes after the first are, when the look splits. Dimmer
   * than the first, so that each keeps its colour and does not burn to white.
   */
  readonly splitBright?: number;
  /**
   * How far above where the simulation starts it the first stroke leaves, in
   * tiles. A defense's shot starts in the middle of its head, and the
   * Sunlance's beam leaves its lens, a little above that.
   */
  readonly lift?: number;
}

/** How each chain looks, by the `visual` name in the game data. */
export const ARC_LOOKS: Readonly<Record<string, ArcLook>> = {
  // The Ambush Coil: blue-white lightning that leaps from raider to raider.
  coilLightning: {
    colour: 0xbcd6ff,
    bright: 6,
    width: 0.1,
    life: 0.17,
    jag: 0.13,
    again: 0.07,
    glow: 0.9,
  },
  // The Prism Tower: one white beam that splits, where it strikes, into its colours.
  prismBeam: {
    colour: 0xfff6ff,
    bright: 5,
    width: 0.085,
    life: 0.26,
    jag: 0,
    again: 0,
    glow: 0.7,
    split: [0xff7eb6, 0xffd166, 0x5fe8c8, 0x8ea2ff],
    splitBright: 2.4,
  },
  // The Sunlance's single beam: a straight shaft of sunlight from its lens.
  // It grows thicker and brighter with every strike in a row on one raider
  // (see `focusedLook`).
  sunlanceBeam: {
    colour: 0xfff0c0,
    bright: 4.5,
    width: 0.08,
    life: 0.24,
    jag: 0,
    again: 0,
    glow: 0.7,
    lift: 0.41,
  },
  // The Sunlance's split beam: sunlight that breaks, at the raider it strikes
  // first, into four warmer beams of gold and amber.
  sunlanceSplit: {
    colour: 0xfff2c8,
    bright: 5.5,
    width: 0.1,
    life: 0.3,
    jag: 0,
    again: 0,
    glow: 0.8,
    split: [0xffd27a, 0xffb36b, 0xffe6a0, 0xffc48a],
    splitBright: 2.6,
    lift: 0.41,
  },
  // Sol Maren's attack: a slim ray of morning gold from her staff.
  dawnRay: {
    colour: 0xffdc98,
    bright: 4,
    width: 0.065,
    life: 0.22,
    jag: 0,
    again: 0,
    glow: 0.55,
  },
};

/**
 * How a Paragon's dash is streaked from where it was to where it is, by the
 * rule of the power that carried it: Vessa Kirin's blue-white lightning, all
 * but straight along her line, and flickering once more along a new path.
 * Each leap of her Tempest Run is a thinner, quicker streak than her dash.
 */
export const DASH_LOOKS: Readonly<Record<string, ArcLook>> = {
  lightningDash: {
    colour: 0xb8d2ff,
    bright: 5,
    width: 0.13,
    life: 0.34,
    jag: 0.035,
    again: 0.07,
    glow: 1.1,
  },
  tempestRun: {
    colour: 0xb8d2ff,
    bright: 4.6,
    width: 0.1,
    life: 0.26,
    jag: 0.05,
    again: 0.06,
    glow: 0.85,
  },
};

/** The streak of a dash whose rule nobody has given a look: Vessa Kirin's own. */
export const DEFAULT_DASH: ArcLook = DASH_LOOKS.lightningDash ?? {
  colour: 0xb8d2ff,
  bright: 5,
  width: 0.13,
  life: 0.3,
  jag: 0.04,
  again: 0.07,
  glow: 1,
};

/**
 * A beam that grows on one raider, as it is drawn at `rise`: 0 for its first
 * strike, 1 for its strongest. It grows to well over twice as thick, near
 * twice as bright, and its glow where it lands to more than twice as wide.
 */
export function focusedLook(look: ArcLook, rise: number): ArcLook {
  const share = Math.min(1, Math.max(0, rise));
  if (share === 0) return look;
  return {
    ...look,
    width: look.width * (1 + share * 1.6),
    bright: look.bright * (1 + share * 0.8),
    glow: look.glow * (1 + share * 1.3),
    life: look.life * (1 + share * 0.3),
  };
}

/** A chain the look of which nobody has named yet: plain pale lightning. */
export const DEFAULT_ARC: ArcLook = {
  colour: 0xe6ecff,
  bright: 5,
  width: 0.09,
  life: 0.18,
  jag: 0.1,
  again: 0,
  glow: 1,
};

/** The colour of the stroke at `index` of a chain: the look's own, or one of the colours it splits into. */
export function arcColour(look: ArcLook, index: number): number {
  if (index === 0 || look.split === undefined || look.split.length === 0) return look.colour;
  return look.split[(index - 1) % look.split.length] ?? look.colour;
}

/** How bright the stroke at `index` of a chain is: the look's own, or what its split colours have. */
export function arcBright(look: ArcLook, index: number): number {
  if (index === 0 || look.split === undefined || look.split.length === 0) return look.bright;
  return look.splitBright ?? look.bright;
}

/** The longest and shortest a bar of a crooked stroke is, in tiles, and the most bars one stroke has. */
const BAR_LENGTH = 0.55;
const MOST_BARS = 9;

/**
 * Lays a path from one point to another and writes its corners into `out`,
 * three numbers a corner, the two ends included. Returns how many corners.
 *
 * With `jag` 0 it is the straight line: two corners. Otherwise the corners
 * between the ends stray sideways by up to `jag` of the path's length, least
 * near the ends, so that a stroke leaves and lands exactly where it should.
 * `random` gives numbers from 0 to 1.
 */
export function jaggedPath(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
  jag: number,
  random: () => number,
  out: number[],
): number {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dz = toZ - fromZ;
  const length = Math.hypot(dx, dy, dz);
  const bars =
    jag <= 0 || length < 1e-4
      ? 1
      : Math.min(MOST_BARS, Math.max(2, Math.round(length / BAR_LENGTH)));
  // Two directions square to the path and to each other, to stray along.
  let ax = 0;
  const ay = 0;
  let az = 0;
  let bx = 0;
  let by = 0;
  let bz = 0;
  if (bars > 1) {
    // Square to the path and level with the ground, unless the path stands upright.
    const level = Math.hypot(dx, dz);
    if (level > length * 0.05) {
      ax = -dz / level;
      az = dx / level;
    } else ax = 1;
    // And square to both.
    bx = (dy * az - dz * ay) / length;
    by = (dz * ax - dx * az) / length;
    bz = (dx * ay - dy * ax) / length;
  }
  for (let i = 0; i <= bars; i++) {
    const t = i / bars;
    // Nothing at the ends, most in the middle.
    const stray = i === 0 || i === bars ? 0 : jag * length * Math.sqrt(Math.sin(Math.PI * t));
    const a = (random() * 2 - 1) * stray;
    const b = (random() * 2 - 1) * stray;
    out[i * 3] = fromX + dx * t + ax * a + bx * b;
    out[i * 3 + 1] = fromY + dy * t + ay * a + by * b;
    out[i * 3 + 2] = fromZ + dz * t + az * a + bz * b;
  }
  return bars + 1;
}

/** How thick and how bright a stroke still is, from 1 to 0, when `t` of its life is over. */
export function arcFade(t: number): number {
  const left = Math.min(1, Math.max(0, 1 - t));
  return left * left;
}

/** The most bars alive at once. A beam is one, a leap of lightning up to nine. */
const MAX_BARS = 320;

/** A square bar one unit long along +Z and one unit thick, open at its ends, with smooth radial normals. */
function barGeometry(): BufferGeometry {
  const corners: readonly (readonly [number, number])[] = [
    [0.5, 0],
    [0, 0.5],
    [-0.5, 0],
    [0, -0.5],
  ];
  const origin = [0, 0] as const;
  const points: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i] ?? origin;
    const [bx, by] = corners[(i + 1) % 4] ?? origin;
    points.push(ax, ay, -0.5, bx, by, -0.5, bx, by, 0.5);
    points.push(ax, ay, -0.5, bx, by, 0.5, ax, ay, 0.5);
    // Outward radial normals let the fragment shader isolate the white-hot inner filament core.
    const anx = ax * 2;
    const any = ay * 2;
    const bnx = bx * 2;
    const bny = by * 2;
    normals.push(anx, any, 0, bnx, bny, 0, bnx, bny, 0);
    normals.push(anx, any, 0, bnx, bny, 0, anx, any, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  return geometry;
}

const FORWARD = new Vector3(0, 0, 1);
const _colour = new Color();
const _at = new Vector3();
const _way = new Vector3();
const _size = new Vector3();
const _turn = new Quaternion();
const _matrix = new Matrix4();
const _path: number[] = [];

export class Arcs {
  readonly group = new Group();

  readonly #bars: InstancedMesh;
  readonly #tint: InstancedBufferAttribute;
  readonly #material: MeshBasicNodeMaterial;
  /** Each bar's two ends: six numbers a bar. */
  readonly #ends = new Float32Array(MAX_BARS * 6);
  /** Each bar's width, life, age and brightness: four numbers a bar. */
  readonly #form = new Float32Array(MAX_BARS * 4);
  /** Each bar's colour, before its brightness: three numbers a bar. */
  readonly #paint = new Float32Array(MAX_BARS * 3);
  #count = 0;
  readonly #random = seededRandom(0x5eed);

  constructor() {
    this.group.name = 'arcs';
    const geometry = barGeometry();
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_BARS * 3), 3);
    this.#tint.setUsage(DynamicDrawUsage);
    geometry.setAttribute('arcTint', this.#tint);
    this.#material = new MeshBasicNodeMaterial();
    // Dual-core incandescent plasma filament (0 extra draw calls): white-hot centerline
    // core surrounded by rich colored electric corona along grazing edges.
    const arcTint = attribute('arcTint', 'vec3');
    const facingCore = pow(
      max(abs(dot(normalize(normalView), positionViewDirection)), float(1e-5)),
      float(1.8),
    );
    const hotCore = max(arcTint, vec3(0.95, 0.94, 0.92)).mul(1.45);
    this.#material.colorNode = mix(arcTint.mul(0.82), hotCore, facingCore.mul(0.68));
    // A stroke is light, so the haze does not dim it. It adds to what is
    // behind it, so that as it fades toward black it fades out, and does not
    // leave a dark line hanging in the air for its last moments.
    this.#material.fog = false;
    this.#material.blending = AdditiveBlending;
    this.#material.transparent = true;
    this.#material.depthWrite = false;
    this.#bars = new InstancedMesh(geometry, this.#material, MAX_BARS);
    this.#bars.name = 'arc bars';
    this.#bars.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#bars.frustumCulled = false;
    this.#bars.layers.set(LAYER_FINE);
    this.#bars.count = 0;
    this.#bars.visible = false;
    this.group.add(this.#bars);
  }

  /** How many bars are alight. */
  get count(): number {
    return this.#count;
  }

  /**
   * Strikes once from one point to another. `colour` and `bright` are the
   * stroke's own, for a look that splits into several. When every bar is
   * taken, the stroke is left out: the ones alight are over in a moment.
   */
  strike(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
    look: ArcLook,
    colour = look.colour,
    bright = look.bright,
  ): void {
    const corners = jaggedPath(fromX, fromY, fromZ, toX, toY, toZ, look.jag, this.#random, _path);
    if (this.#count + corners - 1 > MAX_BARS) return;
    _colour.setHex(colour);
    for (let i = 0; i + 1 < corners; i++) {
      const bar = this.#count++;
      for (let k = 0; k < 6; k++) this.#ends[bar * 6 + k] = _path[i * 3 + k] ?? 0;
      this.#form[bar * 4] = look.width;
      this.#form[bar * 4 + 1] = look.life;
      // Not yet drawn: its first frame shows it whole, however long that frame took.
      this.#form[bar * 4 + 2] = -1;
      this.#form[bar * 4 + 3] = bright;
      this.#paint[bar * 3] = _colour.r;
      this.#paint[bar * 3 + 1] = _colour.g;
      this.#paint[bar * 3 + 2] = _colour.b;
    }
  }

  /** Ages every stroke by the seconds since the last frame, and places what is left. */
  update(seconds: number): void {
    const ends = this.#ends;
    const form = this.#form;
    const paint = this.#paint;
    let kept = 0;
    for (let bar = 0; bar < this.#count; bar++) {
      const life = form[bar * 4 + 1] ?? 0;
      const before = form[bar * 4 + 2] ?? 0;
      const age = before < 0 ? 0 : before + seconds;
      if (age >= life) continue;
      if (kept !== bar) {
        ends.copyWithin(kept * 6, bar * 6, bar * 6 + 6);
        form.copyWithin(kept * 4, bar * 4, bar * 4 + 4);
        paint.copyWithin(kept * 3, bar * 3, bar * 3 + 3);
      }
      form[kept * 4 + 2] = age;
      kept++;
    }
    this.#count = kept;
    for (let bar = 0; bar < kept; bar++) {
      const fade = arcFade((form[bar * 4 + 2] ?? 0) / (form[bar * 4 + 1] ?? 1));
      const width = (form[bar * 4] ?? 0) * (0.35 + 0.65 * fade);
      const e = bar * 6;
      _at.set(ends[e] ?? 0, ends[e + 1] ?? 0, ends[e + 2] ?? 0);
      _way.set(ends[e + 3] ?? 0, ends[e + 4] ?? 0, ends[e + 5] ?? 0).sub(_at);
      const length = _way.length();
      if (length < 1e-5) _way.set(0, 0, 1);
      else _way.multiplyScalar(1 / length);
      _turn.setFromUnitVectors(FORWARD, _way);
      // A little longer than the gap, so that the bars of a crooked stroke meet at its corners.
      _size.set(width, width, length + width);
      _at.addScaledVector(_way, length * 0.5);
      _matrix.compose(_at, _turn, _size);
      this.#bars.setMatrixAt(bar, _matrix);
      const bright = (form[bar * 4 + 3] ?? 1) * fade;
      this.#tint.setXYZ(
        bar,
        (paint[bar * 3] ?? 0) * bright,
        (paint[bar * 3 + 1] ?? 0) * bright,
        (paint[bar * 3 + 2] ?? 0) * bright,
      );
    }
    this.#bars.count = kept;
    this.#bars.visible = kept > 0;
    if (kept > 0) {
      this.#bars.instanceMatrix.needsUpdate = true;
      this.#tint.needsUpdate = true;
    }
  }

  /**
   * Draws one bar too small to see in the next picture, when none is alight,
   * so that the graphics card has its program ready before the first real
   * stroke and that stroke does not make the picture wait. The next `update`
   * puts it out again.
   */
  prime(): void {
    if (this.#count > 0) return;
    _matrix.makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -1000, 0);
    this.#bars.setMatrixAt(0, _matrix);
    this.#tint.setXYZ(0, 0, 0, 0);
    this.#bars.count = 1;
    this.#bars.visible = true;
    this.#bars.instanceMatrix.needsUpdate = true;
    this.#tint.needsUpdate = true;
  }

  /** Puts every stroke out at once. */
  clear(): void {
    this.#count = 0;
    this.#bars.count = 0;
    this.#bars.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#bars.geometry.dispose();
    this.#bars.dispose();
    this.#material.dispose();
  }
}
