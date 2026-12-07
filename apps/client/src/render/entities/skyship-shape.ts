/**
 * The shape of a raider's skyship, and the way it flies in and out.
 *
 * The design says raiders "launch from a skyship and land as comets". The art
 * pipeline has no skyship model, so this one is built here from a few curved
 * skins and blocks: a planked hull hanging under a long gas bag, with fins and
 * a band of cloth in the raider's colour. It is drawn with the same painted
 * surfaces as the buildings, so it sits in the same picture.
 *
 * Nothing in this file touches the graphics card: it only works out numbers,
 * so that it can be tested.
 */
import { Color } from 'three/webgpu';
import { SURFACE_NAMES, type SurfaceName } from '../materials/surface.ts';

/** The ship's length from stern to bow, in tiles. Its bow points along +Z. */
export const SHIP_LENGTH = 9;
/** Where squads leave the ship, measured from its middle at deck height. */
export const HATCH = { x: 0, y: -1.4, z: 0 } as const;
/** Where the ship's engine glows, measured the same way. */
export const ENGINE = { x: 0, y: -1.5, z: -3.4 } as const;
/** Where the port and starboard side rotors spin on brass outriggers. */
export const PORT_ROTOR = { x: -1.92, y: 0.05, z: -1.65 } as const;
export const STARBOARD_ROTOR = { x: 1.92, y: 0.05, z: -1.65 } as const;
/** Where the shimmering crystal thruster ring spins around the stern engine. */
export const THRUSTER_RING = { x: ENGINE.x, y: ENGINE.y + 0.1, z: ENGINE.z - 0.1 } as const;
/** Where the swaying bow and stern lanterns hang. */
export const BOW_LANTERN = { x: 0, y: 1.62, z: 4.55 } as const;
export const STERN_LANTERN = { x: 0, y: 0.92, z: -4.45 } as const;

/** How high above the island's top the ship waits. */
export const HOVER_HEIGHT = 15;
/** How much higher it flies when it is far away. */
const CRUISE_CLIMB = 14;
/** How far off it comes into sight and goes out of it. */
const FAR = 150;
export const ARRIVE_SECONDS = 4.5;
export const LEAVE_SECONDS = 7;

export interface ShipShape {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Colours in linear light. Cloth in the raider's colour is filled in by `paintCloth`. */
  readonly colours: Float32Array;
  readonly surfaces: Float32Array;
  readonly paints: Float32Array;
  /** For each point, how light the cloth is there. 0 where there is no cloth. */
  readonly cloth: Float32Array;
}

type Point = readonly [number, number, number];

interface Finish {
  readonly surface: SurfaceName;
  /** An ordinary sRGB hex colour. Ignored where `cloth` is set. */
  readonly tint: number;
  /** Above 0 this is cloth in the raider's colour, and the number is how light it is. */
  readonly cloth?: number;
  readonly glow?: number;
  readonly metal?: number;
}

const _colour = new Color();

class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly surfaces: number[] = [];
  readonly paints: number[] = [];
  readonly cloth: number[] = [];

  point(at: Point, normal: Point, finish: Finish): void {
    this.positions.push(at[0], at[1], at[2]);
    this.normals.push(normal[0], normal[1], normal[2]);
    _colour.setHex(finish.tint);
    this.colours.push(_colour.r, _colour.g, _colour.b);
    this.surfaces.push(SURFACE_NAMES.indexOf(finish.surface));
    this.paints.push(0, finish.glow ?? 0, finish.metal ?? 0);
    this.cloth.push(finish.cloth ?? 0);
  }

  /** One flat triangle, turned so that it faces away from `inside`. */
  flat(a: Point, b: Point, c: Point, inside: Point, finish: Finish): void {
    let n = faceNormal(a, b, c);
    const out: Point = [
      (a[0] + b[0] + c[0]) / 3 - inside[0],
      (a[1] + b[1] + c[1]) / 3 - inside[1],
      (a[2] + b[2] + c[2]) / 3 - inside[2],
    ];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) {
      [b, c] = [c, b];
      n = [-n[0], -n[1], -n[2]];
    }
    this.point(a, n, finish);
    this.point(b, n, finish);
    this.point(c, n, finish);
  }

  /** A block with its sides square to the ship. `centre` is the middle of the block. */
  block(centre: Point, size: Point, finish: Finish): void {
    const [cx, cy, cz] = centre;
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const corner = (i: number): Point => [
      cx + (i & 1 ? hx : -hx),
      cy + (i & 2 ? hy : -hy),
      cz + (i & 4 ? hz : -hz),
    ];
    const faces = [
      [0, 1, 3, 2],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 3, 7, 6],
      [0, 2, 6, 4],
      [1, 3, 7, 5],
    ];
    for (const face of faces) {
      const [a, b, c, d] = face.map((i) => corner(i)) as [Point, Point, Point, Point];
      this.flat(a, b, c, centre, finish);
      this.flat(a, c, d, centre, finish);
    }
  }

  /**
   * A curved skin stretched over rings of points. `rings[i][j]` is point `j`
   * of ring `i`, and every ring has as many points. `inside(i)` is a place
   * within ring `i`, which the skin faces away from. `finish(i, j)` chooses
   * the paint of each point. The skin is smooth: each point's facing is the
   * average of the faces round it.
   */
  skin(
    rings: readonly (readonly Point[])[],
    inside: (ring: number) => Point,
    finish: (ring: number, point: number) => Finish,
  ): void {
    const across = rings[0]?.length ?? 0;
    const at = (i: number, j: number): Point => rings[i]?.[j] ?? [0, 0, 0];
    const facing = rings.map(() => Array.from({ length: across }, () => [0, 0, 0]));
    const cells: [number, number, number, number, number, number][] = [];
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let j = 0; j + 1 < across; j++) {
        cells.push([i, j, i + 1, j, i + 1, j + 1], [i, j, i + 1, j + 1, i, j + 1]);
      }
    }
    const turned: boolean[] = [];
    for (const [ai, aj, bi, bj, ci, cj] of cells) {
      const a = at(ai, aj);
      const b = at(bi, bj);
      const c = at(ci, cj);
      let n = faceNormal(a, b, c, false);
      const within = inside(ai);
      const out: Point = [
        (a[0] + b[0] + c[0]) / 3 - within[0],
        (a[1] + b[1] + c[1]) / 3 - within[1],
        (a[2] + b[2] + c[2]) / 3 - within[2],
      ];
      const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0;
      if (flip) n = [-n[0], -n[1], -n[2]];
      turned.push(flip);
      for (const [i, j] of [
        [ai, aj],
        [bi, bj],
        [ci, cj],
      ] as const) {
        const sum = facing[i]?.[j];
        if (sum === undefined) continue;
        sum[0] = (sum[0] ?? 0) + n[0];
        sum[1] = (sum[1] ?? 0) + n[1];
        sum[2] = (sum[2] ?? 0) + n[2];
      }
    }
    const normalAt = (i: number, j: number): Point => {
      const sum = facing[i]?.[j] ?? [0, 1, 0];
      const length = Math.hypot(sum[0] ?? 0, sum[1] ?? 0, sum[2] ?? 0);
      // Where a skin closes to a point its faces have no size: such a point faces straight out.
      if (length < 1e-9) {
        const within = inside(i);
        const p = at(i, j);
        const out: Point = [p[0] - within[0], p[1] - within[1], p[2] - within[2]];
        const reach = Math.hypot(out[0], out[1], out[2]);
        if (reach < 1e-9) return [0, 0, i === 0 ? -1 : 1];
        return [out[0] / reach, out[1] / reach, out[2] / reach];
      }
      return [(sum[0] ?? 0) / length, (sum[1] ?? 0) / length, (sum[2] ?? 0) / length];
    };
    cells.forEach(([ai, aj, bi, bj, ci, cj], index) => {
      const order: (readonly [number, number])[] = turned[index]
        ? [
            [ai, aj],
            [ci, cj],
            [bi, bj],
          ]
        : [
            [ai, aj],
            [bi, bj],
            [ci, cj],
          ];
      for (const [i, j] of order) this.point(at(i, j), normalAt(i, j), finish(i, j));
    });
  }

  build(): ShipShape {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      colours: new Float32Array(this.colours),
      surfaces: new Float32Array(this.surfaces),
      paints: new Float32Array(this.paints),
      cloth: new Float32Array(this.cloth),
    };
  }
}

/** Which way a triangle faces. With `unit` false its length is twice the triangle's area. */
function faceNormal(a: Point, b: Point, c: Point, unit = true): Point {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  if (!unit) return n;
  const length = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / length, n[1] / length, n[2] / length];
}

// The hull: how wide, deep and high it is at each place along its length, from 0 (stern) to 1 (bow).
const HULL_HALF_WIDTH = 1.45;
const HULL_DEPTH = 1.55;
const hullZ = (s: number): number => (s - 0.5) * SHIP_LENGTH;
/** Half the hull's width: a broad stern, widest before the middle, closing to a point at the bow. */
export const hullHalfWidth = (s: number): number =>
  HULL_HALF_WIDTH * Math.sin(Math.PI * (0.13 + 0.87 * s)) ** 0.62;
const hullDepth = (s: number): number =>
  HULL_DEPTH * (0.38 + 0.62 * Math.sin(Math.PI * (0.1 + 0.9 * s)) ** 0.7);
/** The height of the hull's top edge: it sweeps up toward both ends, most at the bow. */
export const deckHeight = (s: number): number => (2 * s - 1) ** 2 * (s > 0.5 ? 1.05 : 0.55);

// The gas bag: a long drop shape above the hull.
const BAG_LENGTH = 11;
const BAG_RADIUS = 2.05;
const BAG_HEIGHT = 4.9;
const bagZ = (s: number): number => (s - 0.5) * BAG_LENGTH + 0.2;
const bagRadius = (s: number): number => BAG_RADIUS * Math.sin(Math.PI * s ** 0.82) ** 0.62;

const PLANK_LIGHT = 0x9a6a40;
const PLANK_DARK = 0x7d5231;
const KEEL = 0x5c3a24;
const DECK = 0xb08a5c;
const CANVAS_LIGHT = 0xeadfc6;
const CANVAS_DARK = 0xd8c8a4;
const ROPE = 0x6b5740;
const BRASS = 0xc9a45a;

/** Builds the whole ship. Its middle at deck height is the origin and its bow points along +Z. */
export function buildSkyship(): ShipShape {
  const builder = new Builder();

  // The hull, from one top edge down round the keel and up to the other.
  const ALONG = 18;
  const ROUND = 12;
  const hull: Point[][] = [];
  for (let i = 0; i <= ALONG; i++) {
    const s = i / ALONG;
    const ring: Point[] = [];
    for (let j = 0; j <= ROUND; j++) {
      const a = (j / ROUND) * Math.PI;
      ring.push([
        hullHalfWidth(s) * Math.cos(a),
        deckHeight(s) - hullDepth(s) * Math.sin(a) ** 0.75,
        hullZ(s),
      ]);
    }
    hull.push(ring);
  }
  // A place well within the hull, never at its very ends, where "outward" would lose its meaning.
  const hullInside = (i: number): Point => {
    const s = Math.min(0.9, Math.max(0.1, i / ALONG));
    return [0, deckHeight(s) - hullDepth(s) * 0.35, hullZ(s)];
  };
  builder.skin(hull, hullInside, (_, j) => {
    // The top plank on each side is a band of cloth in the raider's colour.
    if (j === 0 || j === ROUND) return { surface: 'timber', tint: 0xffffff, cloth: 0.95 };
    const low = Math.sin((j / ROUND) * Math.PI);
    if (low > 0.94) return { surface: 'timber', tint: KEEL };
    return { surface: 'timber', tint: j % 2 === 0 ? PLANK_LIGHT : PLANK_DARK };
  });
  // The flat stern, and the deck a little below the top edge.
  const stern = hull[0] ?? [];
  const sternMiddle: Point = [0, deckHeight(0) - hullDepth(0) * 0.4, hullZ(0)];
  for (let j = 0; j + 1 < stern.length; j++) {
    builder.flat(stern[j] ?? sternMiddle, stern[j + 1] ?? sternMiddle, sternMiddle, [0, 0, 0], {
      surface: 'timber',
      tint: PLANK_DARK,
    });
  }
  for (let i = 0; i < ALONG; i++) {
    const s0 = i / ALONG;
    const s1 = (i + 1) / ALONG;
    const y0 = deckHeight(s0) - 0.16;
    const y1 = deckHeight(s1) - 0.16;
    const w0 = hullHalfWidth(s0) * 0.97;
    const w1 = hullHalfWidth(s1) * 0.97;
    const below: Point = [0, -5, hullZ(s0)];
    const finish: Finish = { surface: 'timber', tint: DECK };
    builder.flat([-w0, y0, hullZ(s0)], [w0, y0, hullZ(s0)], [w1, y1, hullZ(s1)], below, finish);
    builder.flat([-w0, y0, hullZ(s0)], [w1, y1, hullZ(s1)], [-w1, y1, hullZ(s1)], below, finish);
  }

  // The gas bag: stripes of lighter and darker canvas, with a broad band of the raider's cloth.
  const BAG_ALONG = 20;
  const BAG_ROUND = 16;
  const bag: Point[][] = [];
  for (let i = 0; i <= BAG_ALONG; i++) {
    const s = i / BAG_ALONG;
    const ring: Point[] = [];
    for (let j = 0; j <= BAG_ROUND; j++) {
      const a = (j / BAG_ROUND) * Math.PI * 2;
      ring.push([
        bagRadius(s) * Math.cos(a),
        BAG_HEIGHT + bagRadius(s) * 0.88 * Math.sin(a),
        bagZ(s),
      ]);
    }
    bag.push(ring);
  }
  builder.skin(
    bag,
    (i) => [0, BAG_HEIGHT, bagZ(Math.min(0.8, Math.max(0.2, i / BAG_ALONG)))],
    (i, j) => {
      const s = i / BAG_ALONG;
      if (s > 0.4 && s < 0.6) return { surface: 'plaster', tint: 0xffffff, cloth: 0.92 };
      if (s > 0.9) return { surface: 'plaster', tint: 0xffffff, cloth: 0.8 };
      return {
        surface: 'plaster',
        tint: Math.floor(j / 2) % 2 === 0 ? CANVAS_LIGHT : CANVAS_DARK,
      };
    },
  );

  // Tail fins on the gas bag, in the raider's cloth.
  const fin: Finish = { surface: 'plaster', tint: 0xffffff, cloth: 0.85 };
  const tail = bagZ(0.07);
  builder.block([0, BAG_HEIGHT + 1.25, tail], [0.14, 1.9, 1.7], fin);
  builder.block([0, BAG_HEIGHT - 1.25, tail], [0.14, 1.5, 1.5], fin);
  builder.block([1.3, BAG_HEIGHT, tail], [1.9, 0.14, 1.6], fin);
  builder.block([-1.3, BAG_HEIGHT, tail], [1.9, 0.14, 1.6], fin);

  // Ropes from the hull's top edge up to the gas bag.
  for (const s of [0.16, 0.36, 0.58, 0.8]) {
    const w = hullHalfWidth(s) * 0.98;
    const from = deckHeight(s);
    // The place along the bag that lies above this place on the hull.
    const above = Math.min(0.97, Math.max(0.03, (hullZ(s) - 0.2) / BAG_LENGTH + 0.5));
    const radius = bagRadius(above);
    const to = BAG_HEIGHT - Math.sqrt(Math.max(0, radius * radius - w * w)) * 0.88 + 0.1;
    for (const side of [-1, 1]) {
      builder.block([w * side, (from + to) / 2, hullZ(s)], [0.07, to - from, 0.07], {
        surface: 'timber',
        tint: ROPE,
      });
    }
  }

  // A cabin at the stern with a brass lamp, and a lamp at the bow.
  builder.block([0, deckHeight(0.14) + 0.38, hullZ(0.14)], [1.5, 0.95, 1.5], {
    surface: 'timber',
    tint: PLANK_LIGHT,
  });
  builder.block([0, deckHeight(0.14) + 0.93, hullZ(0.14)], [1.75, 0.16, 1.75], {
    surface: 'roof',
    tint: 0x8c4a34,
  });
  builder.block([0, deckHeight(0.97) + 0.3, hullZ(0.97)], [0.1, 0.6, 0.1], {
    surface: 'metal',
    tint: BRASS,
    metal: 0.8,
  });
  builder.block([0, deckHeight(0.97) + 0.7, hullZ(0.97)], [0.24, 0.24, 0.24], {
    surface: 'metal',
    tint: 0xffd98a,
    glow: 1,
  });
  // Brass outriggers holding the spinning port & starboard rotors.
  for (const side of [-1, 1]) {
    builder.block([side * 1.48, 0.05, -1.65], [0.95, 0.14, 0.18], {
      surface: 'metal',
      tint: BRASS,
      metal: 0.82,
    });
    builder.block([side * 1.92, 0.05, -1.52], [0.22, 0.22, 0.28], {
      surface: 'metal',
      tint: BRASS,
      metal: 0.85,
    });
  }
  // The engine under the stern: a brass cradle round a stone that glows.
  builder.block([ENGINE.x, ENGINE.y + 0.55, ENGINE.z], [0.9, 0.3, 0.9], {
    surface: 'metal',
    tint: BRASS,
    metal: 0.8,
  });
  builder.block([ENGINE.x, ENGINE.y + 0.1, ENGINE.z], [0.4, 0.6, 0.4], {
    surface: 'stone',
    tint: 0x9fe8ff,
    glow: 1,
  });

  return builder.build();
}

/** A 4-blade brass-and-canvas propeller rotor centred on the origin, spinning about Z. */
export function buildRotorShape(): ShipShape {
  const builder = new Builder();
  const brass: Finish = { surface: 'metal', tint: BRASS, metal: 0.85 };
  const blade: Finish = { surface: 'timber', tint: CANVAS_LIGHT };
  const tip: Finish = { surface: 'metal', tint: 0x9fe8ff, glow: 0.85, metal: 0.3 };
  builder.block([0, 0, 0], [0.24, 0.24, 0.18], brass);
  // Four symmetrical blades radiating along +X, -X, +Y, -Y.
  builder.block([0.52, 0, 0], [0.82, 0.18, 0.04], blade);
  builder.block([-0.52, 0, 0], [0.82, 0.18, 0.04], blade);
  builder.block([0, 0.52, 0], [0.18, 0.82, 0.04], blade);
  builder.block([0, -0.52, 0], [0.18, 0.82, 0.04], blade);
  builder.block([0.92, 0, 0], [0.1, 0.16, 0.05], tip);
  builder.block([-0.92, 0, 0], [0.1, 0.16, 0.05], tip);
  builder.block([0, 0.92, 0], [0.16, 0.1, 0.05], tip);
  builder.block([0, -0.92, 0], [0.16, 0.1, 0.05], tip);
  return builder.build();
}

/** Shimmering 8-segment brass and glowing crystal thruster ring centred on the origin. */
export function buildThrusterRingShape(): ShipShape {
  const builder = new Builder();
  const brass: Finish = { surface: 'metal', tint: BRASS, metal: 0.86 };
  const crystal: Finish = { surface: 'plaster', tint: 0x92ecff, glow: 0.95, metal: 0.35 };
  const count = 8;
  const radius = 0.72;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    const isCrystal = i % 2 === 0;
    builder.block(
      [x, y, 0],
      isCrystal ? [0.18, 0.18, 0.22] : [0.24, 0.14, 0.14],
      isCrystal ? crystal : brass,
    );
  }
  return builder.build();
}

/** A hanging brass-framed glowing lantern suspended from its top pivot [0, 0, 0]. */
export function buildLanternShape(): ShipShape {
  const builder = new Builder();
  const brass: Finish = { surface: 'metal', tint: BRASS, metal: 0.85 };
  const ember: Finish = { surface: 'plaster', tint: 0xffd67a, glow: 1.25 };
  builder.block([0, -0.14, 0], [0.04, 0.28, 0.04], brass);
  builder.block([0, -0.3, 0], [0.24, 0.07, 0.24], brass);
  builder.block([0, -0.46, 0], [0.2, 0.26, 0.2], ember);
  builder.block([0, -0.61, 0], [0.22, 0.06, 0.22], brass);
  return builder.build();
}

/**
 * Fills in the colour of every point of cloth for one raider. `cloth` is the
 * raider's colour as cloth is painted in it (see `clothColour`), in linear light.
 */
export function paintCloth(shape: ShipShape, cloth: { r: number; g: number; b: number }): void {
  for (let i = 0; i < shape.cloth.length; i++) {
    const shade = shape.cloth[i] ?? 0;
    if (shade <= 0) continue;
    shape.colours[i * 3] = cloth.r * shade;
    shape.colours[i * 3 + 1] = cloth.g * shade;
    shape.colours[i * 3 + 2] = cloth.b * shade;
  }
}

/** Where the ship waits over an island, and which way lies home. */
export interface Station {
  /** The place it waits, over the island's shoulder. */
  readonly x: number;
  readonly z: number;
  /** One tile's step from the island toward the raider's own island. */
  readonly outX: number;
  readonly outZ: number;
}

/**
 * Where a ship waits when it raids the island at `centre` from an island at
 * `home`. It stands off the side that faces home, clear of the trees.
 */
export function stationFor(
  centreX: number,
  centreZ: number,
  standOff: number,
  homeX: number,
  homeZ: number,
): Station {
  let outX = homeX - centreX;
  let outZ = homeZ - centreZ;
  const length = Math.hypot(outX, outZ);
  // An island cannot raid itself, but a made-up world for a test might ask.
  if (length < 1e-6) {
    outX = 1;
    outZ = 0;
  } else {
    outX /= length;
    outZ /= length;
  }
  return { x: centreX + outX * standOff, z: centreZ + outZ * standOff, outX, outZ };
}

/**
 * Which of an island's neighbours is a seat's home: the other seats in
 * rising order take the neighbours in order.
 */
export function neighbourOf(seat: number, owner: number): number {
  return seat < owner ? seat : Math.max(0, seat - 1);
}

export interface ShipPose {
  x: number;
  y: number;
  z: number;
  /** The turn about the vertical axis that points the bow the way it flies. */
  yaw: number;
  /** A slight lean to one side. */
  roll: number;
}

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Where the ship is. `away` runs from 1 (out of sight) to 0 (waiting at its
 * station). It flies in bow first from the raider's island and swings side on
 * to the island as it stops. `leaving` turns that swing the other way, so
 * that it flies home bow first too. `time` is in seconds, for its slow bob.
 */
export function skyshipPose(
  station: Station,
  away: number,
  leaving: boolean,
  time: number,
  out: ShipPose,
): ShipPose {
  const a = Math.min(1, Math.max(0, away));
  const far = FAR * a * a;
  out.x = station.x + station.outX * far;
  out.z = station.z + station.outZ * far;
  out.y = HOVER_HEIGHT + CRUISE_CLIMB * smooth(a) + Math.sin(time * 0.9) * 0.22;
  // Side on to the island at rest: the bow along the rim.
  const restX = -station.outZ;
  const restZ = station.outX;
  // Under way, the bow points along the way it flies: inward to arrive, outward to go.
  const sign = leaving ? 1 : -1;
  const swing = smooth(a / 0.4);
  const wayX = restX + (station.outX * sign - restX) * swing;
  const wayZ = restZ + (station.outZ * sign - restZ) * swing;
  out.yaw = Math.atan2(wayX, wayZ);
  out.roll = Math.sin(time * 0.6 + 1.3) * 0.03;
  return out;
}

/**
 * Moves `away` on by `seconds`: toward 0 while a raid is on, toward 1 when
 * it is over.
 */
export function stepAway(away: number, seconds: number, raiding: boolean): number {
  return raiding
    ? Math.max(0, away - seconds / ARRIVE_SECONDS)
    : Math.min(1, away + seconds / LEAVE_SECONDS);
}

/**
 * Where a squad's comet is on its way from the ship's hatch to the ground.
 * `p` runs from 0 as it leaves to 1 as it lands. It leaves level and plunges,
 * as a thing dropped from a moving ship does.
 */
export function cometFrom(
  hatch: { x: number; y: number; z: number },
  groundX: number,
  groundZ: number,
  p: number,
  out: { x: number; y: number; z: number },
): void {
  const t = Math.min(1, Math.max(0, p));
  out.x = hatch.x + (groundX - hatch.x) * t;
  out.z = hatch.z + (groundZ - hatch.z) * t;
  out.y = 0.5 + (hatch.y - 0.5) * (1 - t * t);
}
