/**
 * A small kit for building shapes out of blocks, drums and roofs.
 *
 * It is used for the stand-in buildings that are shown until the real models
 * arrive, and for rubble. Every shape it makes carries what the shared
 * surface material needs: a tint, a kind of surface, and how much of it takes
 * the player's colour, glows or is metal.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { SURFACE_NAMES, type SurfaceName } from '../materials/surface.ts';

export interface Style {
  readonly surface: SurfaceName;
  /** The colour, as an ordinary sRGB hex value. */
  readonly tint: number;
  /** How much it takes the owning player's colour, 0 to 1. */
  readonly team?: number;
  /** How strongly it glows. */
  readonly glow?: number;
  /** How metallic it is, 0 to 1. */
  readonly metal?: number;
}

type Point = readonly [number, number, number];

export interface Placement {
  /** A turn about the vertical axis, in radians. */
  readonly yaw?: number;
  /** A lean about the east-west axis, applied before the turn. */
  readonly pitch?: number;
}

const _colour = new Color();

export class ShapeBuilder {
  readonly #positions: number[] = [];
  readonly #normals: number[] = [];
  readonly #colours: number[] = [];
  readonly #surfaces: number[] = [];
  readonly #paints: number[] = [];
  readonly #bones: number[] = [];

  /**
   * For characters: the bone that the shapes added from now on move with.
   * Leave at -1 for things without a skeleton.
   */
  bone = -1;

  /** True when nothing has been added. */
  get empty(): boolean {
    return this.#positions.length === 0;
  }

  /**
   * A block. `centre` is the middle of its base. `taper` narrows the top:
   * 1 is straight sides, 0.5 a top half as wide.
   */
  box(
    centre: Point,
    size: Point,
    style: Style,
    options: Placement & { readonly taper?: number } = {},
  ): this {
    const [w, h, d] = size;
    const t = options.taper ?? 1;
    const hw = w / 2;
    const hd = d / 2;
    const b: Point[] = [
      [-hw, 0, -hd],
      [hw, 0, -hd],
      [hw, 0, hd],
      [-hw, 0, hd],
    ];
    const u: Point[] = b.map(([x, , z]) => [x * t, h, z * t] as const);
    const place = this.#placer(centre, options);
    const p = (point: Point | undefined): Point => place(point ?? [0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.#quad(p(b[j]), p(b[i]), p(u[i]), p(u[j]), style);
    }
    this.#quad(p(u[0]), p(u[3]), p(u[2]), p(u[1]), style);
    this.#quad(p(b[0]), p(b[1]), p(b[2]), p(b[3]), style);
    return this;
  }

  /**
   * A drum, a cone or anything between: a shape with `sides` flat faces
   * round a vertical axis. `centre` is the middle of its base.
   */
  drum(
    centre: Point,
    radiusBottom: number,
    radiusTop: number,
    height: number,
    sides: number,
    style: Style,
    options: Placement = {},
  ): this {
    const place = this.#placer(centre, options);
    const ring = (radius: number, y: number): Point[] =>
      Array.from({ length: sides }, (_, i) => {
        const angle = ((i + 0.5) / sides) * Math.PI * 2;
        return [Math.cos(angle) * radius, y, Math.sin(angle) * radius] as const;
      });
    const bottom = ring(radiusBottom, 0);
    const top = ring(radiusTop, height);
    const at = (points: Point[], i: number): Point => place(points[i % sides] ?? [0, 0, 0]);
    for (let i = 0; i < sides; i++) {
      if (radiusTop > 0) {
        this.#quad(at(bottom, i + 1), at(bottom, i), at(top, i), at(top, i + 1), style);
      } else {
        this.#triangle(at(bottom, i + 1), at(bottom, i), place([0, height, 0]), style);
      }
    }
    if (radiusTop > 0) {
      const middle = place([0, height, 0]);
      for (let i = 0; i < sides; i++) this.#triangle(at(top, i + 1), at(top, i), middle, style);
    }
    const under = place([0, 0, 0]);
    for (let i = 0; i < sides; i++) this.#triangle(at(bottom, i), at(bottom, i + 1), under, style);
    return this;
  }

  /**
   * A pitched roof: two slopes meeting at a ridge that runs east to west,
   * with the two end walls filled in. `centre` is the middle of its base.
   */
  gable(centre: Point, size: Point, style: Style, ends: Style, options: Placement = {}): this {
    const [w, h, d] = size;
    const hw = w / 2;
    const hd = d / 2;
    const place = this.#placer(centre, options);
    const a = place([-hw, 0, -hd]);
    const b = place([hw, 0, -hd]);
    const c = place([hw, 0, hd]);
    const e = place([-hw, 0, hd]);
    const r0 = place([-hw, h, 0]);
    const r1 = place([hw, h, 0]);
    this.#quad(b, a, r0, r1, style);
    this.#quad(e, c, r1, r0, style);
    this.#triangle(a, e, r0, ends);
    this.#triangle(c, b, r1, ends);
    this.#quad(a, b, c, e, ends);
    return this;
  }

  /** A crystal: two pointed halves joined at a waist. `centre` is its lowest point. */
  crystal(
    centre: Point,
    radius: number,
    height: number,
    sides: number,
    style: Style,
    options: Placement = {},
  ): this {
    const place = this.#placer(centre, options);
    const waist = height * 0.42;
    const ring = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      return [Math.cos(angle) * radius, waist, Math.sin(angle) * radius] as const;
    });
    const at = (i: number): Point => place(ring[i % sides] ?? [0, 0, 0]);
    const tip = place([0, height, 0]);
    const foot = place([0, 0, 0]);
    for (let i = 0; i < sides; i++) {
      this.#triangle(at(i + 1), at(i), tip, style);
      this.#triangle(at(i), at(i + 1), foot, style);
    }
    return this;
  }

  /** The finished shape, ready to draw with the surface material. */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.#positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.#normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.#colours), 3));
    geometry.setAttribute('surface', new BufferAttribute(new Float32Array(this.#surfaces), 1));
    geometry.setAttribute('paint', new BufferAttribute(new Float32Array(this.#paints), 3));
    if (this.#bones.length > 0) {
      // Up to two bones may pull on a point: their numbers, then how hard each pulls.
      // They share one attribute, because a graphics card takes only eight a mesh.
      // These shapes are rigid: one bone each.
      const count = this.#bones.length;
      const skin = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        skin[i * 4] = Math.max(0, this.#bones[i] ?? 0);
        skin[i * 4 + 2] = 1;
      }
      geometry.setAttribute('skin', new BufferAttribute(skin, 4));
    }
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }

  #placer(centre: Point, options: Placement): (point: Point) => Point {
    const yaw = options.yaw ?? 0;
    const pitch = options.pitch ?? 0;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    return ([x, y, z]) => {
      const y1 = y * cp - z * sp;
      const z1 = y * sp + z * cp;
      return [centre[0] + x * cy + z1 * sy, centre[1] + y1, centre[2] - x * sy + z1 * cy];
    };
  }

  #quad(a: Point, b: Point, c: Point, d: Point, style: Style): void {
    this.#triangle(a, b, c, style);
    this.#triangle(a, c, d, style);
  }

  /** One flat triangle. Its corners go anticlockwise as seen from outside. */
  #triangle(a: Point, b: Point, c: Point, style: Style): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    _colour.setHex(style.tint);
    const surface = SURFACE_NAMES.indexOf(style.surface);
    for (const point of [a, b, c]) {
      this.#positions.push(point[0], point[1], point[2]);
      this.#normals.push(nx, ny, nz);
      this.#colours.push(_colour.r, _colour.g, _colour.b);
      this.#surfaces.push(surface);
      this.#paints.push(style.team ?? 0, style.glow ?? 0, style.metal ?? 0);
      if (this.bone >= 0 || this.#bones.length > 0) this.#bones.push(this.bone);
    }
  }
}
