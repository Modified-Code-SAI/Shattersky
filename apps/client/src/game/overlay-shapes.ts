/**
 * A stand-in drawing of the controls' marks, in plain glowing shapes: rings
 * where squads land, an arrow to a first target, boxes for pieces in hand.
 *
 * It exists so the controls can be built and played before the real look is
 * ready. The renderer thread replaces it with marks drawn in the game's own
 * style, fed by the same `OverlayState`.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  GridHelper,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import type { FrontMark, HighlightTone, OverlayState, OverlayView, RingMark } from './overlay.ts';

const GOOD = new Color(0xffe9ad);
const BAD = new Color(0xff5a48);
const GHOST_GOOD = new Color(0x9df0a0);
const HIGHLIGHTS: Record<HighlightTone, Color> = {
  hover: new Color(0xffffff),
  selected: new Color(0xffd66b),
  target: new Color(0xff9a4a),
};
const RINGS: Record<RingMark['tone'], Color> = {
  cast: new Color(0x8fe6ff),
  range: new Color(0xffffff),
  blocked: BAD,
};

const FRONTS: Record<FrontMark['tone'], Color> = {
  good: GHOST_GOOD,
  bad: BAD,
  selected: HIGHLIGHTS.selected,
};

const LANDING_RADIUS = 1.6;
/** The arrow at a structure's front: how far from the wall it starts, and how long it is. */
const FRONT_GAP = 0.12;
const FRONT_SHAFT = 0.8;
const FRONT_HEAD = 0.65;

const FLAT_RING = new RingGeometry(0.84, 1, 64);
const FLAT_SQUARE = new PlaneGeometry(1, 1);
const TRIANGLE = new CircleGeometry(1, 3);
/** A wedge one tile long and one tile wide at its far end, from a point at its start. */
const WEDGE = new BufferGeometry().setAttribute(
  'position',
  new Float32BufferAttribute([0, 0, 0, 1, -0.5, 0, 1, 0.5, 0], 3),
);
const WEDGE_EDGES = new BufferGeometry().setAttribute(
  'position',
  new Float32BufferAttribute([0, 0, 0, 1, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 1, 0.5, 0, 0, 0, 0], 3),
);
const BOX = new BoxGeometry(1, 1, 1);
const BOX_EDGES = new EdgesGeometry(BOX);
const SQUARE_EDGES = new EdgesGeometry(FLAT_SQUARE);

/** A ring's line as a share of its radius, for a ring big enough that this is the wider. */
const RING_LINE_SHARE = 0.03;
/** The least width of a ring's line, in tiles. A small ring must still be seen from far up. */
const RING_LINE = 0.12;

const ringShapes = new Map<number, RingGeometry>();

/**
 * A ring of radius 1 to be scaled to `radius` tiles. Its line keeps its share
 * of a wide ring, as a power's reach is drawn, but never gets thinner than
 * `RING_LINE` on the ground: the ring of a small power is only a tile or two
 * across, and a line of three hundredths of that cannot be seen.
 */
function thinRing(radius: number): RingGeometry {
  const share = Math.min(0.5, Math.max(RING_LINE_SHARE, RING_LINE / Math.max(radius, 0.01)));
  // Kept by the thousandth, so that a few shapes serve every radius.
  const key = Math.round(share * 1000);
  let shape = ringShapes.get(key);
  if (shape === undefined) {
    shape = new RingGeometry(1 - key / 1000, 1, 96);
    ringShapes.set(key, shape);
  }
  return shape;
}

function glow(opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    transparent: true,
    opacity,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
}

/** Lies a flat shape down on the ground. */
function flat<T extends Object3D>(object: T): T {
  object.rotation.x = -Math.PI / 2;
  return object;
}

/** A list of shapes that grows as needed and hides what it does not use. */
class Pool<T extends Object3D> {
  readonly #items: T[] = [];
  readonly #parent: Group;
  readonly #make: () => T;
  #used = 0;

  constructor(parent: Group, make: () => T) {
    this.#parent = parent;
    this.#make = make;
  }

  begin(): void {
    this.#used = 0;
  }

  next(): T {
    let item = this.#items[this.#used];
    if (item === undefined) {
      item = this.#make();
      this.#items.push(item);
      this.#parent.add(item);
    }
    item.visible = true;
    this.#used += 1;
    return item;
  }

  end(): void {
    for (let i = this.#used; i < this.#items.length; i++) {
      const item = this.#items[i];
      if (item !== undefined) item.visible = false;
    }
  }
}

interface Ghost {
  readonly group: Group;
  readonly body: Mesh<BoxGeometry, MeshBasicMaterial>;
  readonly edges: LineSegments<EdgesGeometry, LineBasicMaterial>;
}

/** An arrow lying on the ground. It points along its own x, from its origin. */
interface FrontArrow {
  readonly group: Group;
  readonly shaft: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly head: Mesh<CircleGeometry, MeshBasicMaterial>;
}

interface Frame {
  readonly group: Group;
  readonly fill: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly edges: LineSegments<EdgesGeometry, LineBasicMaterial>;
}

interface Wedge {
  readonly group: Group;
  readonly fill: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly edges: LineSegments<BufferGeometry, LineBasicMaterial>;
}

export class OverlayShapes implements OverlayView {
  readonly #root = new Group();
  readonly #landings: Pool<Mesh<RingGeometry, MeshBasicMaterial>>;
  readonly #rings: Pool<Mesh<RingGeometry, MeshBasicMaterial>>;
  readonly #ghosts: Pool<Group>;
  readonly #frames: Pool<Group>;
  readonly #fronts: Pool<Group>;
  readonly #frontParts = new Map<Group, FrontArrow>();
  readonly #cones: Pool<Group>;
  readonly #coneParts = new Map<Group, Wedge>();
  readonly #ghostParts = new Map<Group, Ghost>();
  readonly #frameParts = new Map<Group, Frame>();
  readonly #shaft: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly #head: Mesh<CircleGeometry, MeshBasicMaterial>;
  readonly #grid: GridHelper;
  #time = 0;

  constructor(scene: Scene, island: { centreX: number; centreZ: number; sizeTiles: number }) {
    this.#root.renderOrder = 10;
    scene.add(this.#root);

    this.#landings = new Pool(this.#root, () => flat(new Mesh(FLAT_RING, glow(0.9))));
    this.#rings = new Pool(this.#root, () => flat(new Mesh(thinRing(1), glow(0.85))));

    this.#ghosts = new Pool(this.#root, () => {
      const group = new Group();
      const body = new Mesh(BOX, glow(0.38));
      const edges = new LineSegments(
        BOX_EDGES,
        new LineBasicMaterial({ transparent: true, opacity: 0.95, fog: false }),
      );
      group.add(body, edges);
      this.#ghostParts.set(group, { group, body, edges });
      return group;
    });

    this.#frames = new Pool(this.#root, () => {
      const group = flat(new Group());
      const fill = new Mesh(FLAT_SQUARE, glow(0.16));
      const edges = new LineSegments(
        SQUARE_EDGES,
        new LineBasicMaterial({ transparent: true, opacity: 0.95, fog: false }),
      );
      group.add(fill, edges);
      this.#frameParts.set(group, { group, fill, edges });
      return group;
    });

    this.#fronts = new Pool(this.#root, () => {
      const group = flat(new Group());
      const shaft = new Mesh(FLAT_SQUARE, glow(0.9));
      shaft.position.x = FRONT_GAP + FRONT_SHAFT / 2;
      shaft.scale.set(FRONT_SHAFT, 0.26, 1);
      const head = new Mesh(TRIANGLE, glow(0.95));
      // The triangle's middle is a third of the way from its back to its point.
      head.position.x = FRONT_GAP + FRONT_SHAFT + FRONT_HEAD / 3;
      head.scale.setScalar(FRONT_HEAD / 1.5);
      group.add(shaft, head);
      this.#frontParts.set(group, { group, shaft, head });
      return group;
    });

    this.#cones = new Pool(this.#root, () => {
      const group = flat(new Group());
      // Faint, so that the buildings and the grid under it can still be read.
      const fill = new Mesh(WEDGE, glow(0.2));
      const edges = new LineSegments(
        WEDGE_EDGES,
        new LineBasicMaterial({ transparent: true, opacity: 0.9, fog: false }),
      );
      group.add(fill, edges);
      this.#coneParts.set(group, { group, fill, edges });
      return group;
    });

    this.#shaft = flat(new Mesh(FLAT_SQUARE, glow(0.85)));
    this.#head = flat(new Mesh(TRIANGLE, glow(0.95)));
    this.#shaft.material.color.copy(HIGHLIGHTS.target);
    this.#head.material.color.copy(HIGHLIGHTS.target);
    this.#root.add(this.#shaft, this.#head);

    this.#grid = new GridHelper(island.sizeTiles, island.sizeTiles, 0xffffff, 0xffffff);
    this.#grid.position.set(island.centreX, 0.025, island.centreZ);
    const lines = this.#grid.material;
    lines.transparent = true;
    lines.opacity = 0.16;
    lines.depthWrite = false;
    this.#grid.visible = false;
    this.#root.add(this.#grid);
  }

  show(state: OverlayState, seconds: number): void {
    this.#time += seconds;
    const pulse = 1 + Math.sin(this.#time * 6) * 0.05;

    this.#landings.begin();
    for (const mark of state.landings) {
      const ring = this.#landings.next();
      ring.position.set(mark.x, 0.07, mark.z);
      ring.scale.setScalar(LANDING_RADIUS * pulse);
      ring.material.color.copy(mark.valid ? GOOD : BAD);
    }
    this.#landings.end();

    this.#rings.begin();
    for (const mark of state.rings) {
      const ring = this.#rings.next();
      ring.geometry = thinRing(mark.radius);
      ring.position.set(mark.x, 0.06, mark.z);
      ring.scale.setScalar(mark.radius);
      ring.material.color.copy(RINGS[mark.tone]);
    }
    this.#rings.end();

    this.#ghosts.begin();
    for (const mark of state.ghosts) {
      const parts = this.#ghostParts.get(this.#ghosts.next());
      if (parts === undefined) continue;
      const height = Math.max(0.4, mark.height);
      parts.group.position.set(
        mark.tile.tx + mark.size.w / 2,
        height / 2 + 0.02,
        mark.tile.ty + mark.size.h / 2,
      );
      parts.group.scale.set(mark.size.w - 0.06, height, mark.size.h - 0.06);
      const colour = mark.valid ? GHOST_GOOD : BAD;
      parts.body.material.color.copy(colour);
      parts.edges.material.color.copy(colour);
    }
    this.#ghosts.end();

    this.#frames.begin();
    for (const mark of state.highlights) {
      const parts = this.#frameParts.get(this.#frames.next());
      if (parts === undefined) continue;
      parts.group.position.set(
        mark.tile.tx + mark.size.w / 2,
        0.05,
        mark.tile.ty + mark.size.h / 2,
      );
      // The frame lies flat, so its own "up" is the ground's north.
      parts.group.scale.set(mark.size.w + 0.3, mark.size.h + 0.3, 1);
      const colour = HIGHLIGHTS[mark.tone];
      parts.fill.material.color.copy(colour);
      parts.edges.material.color.copy(colour);
    }
    this.#frames.end();

    this.#fronts.begin();
    for (const mark of state.fronts) {
      const parts = this.#frontParts.get(this.#fronts.next());
      if (parts === undefined) continue;
      parts.group.position.set(mark.x, 0.08, mark.z);
      // Lying flat, a turn about the group's own z is a turn about the vertical.
      // Facing 0 looks along x, and each step is a quarter turn towards z.
      parts.group.rotation.set(-Math.PI / 2, 0, (-mark.facing * Math.PI) / 2);
      const colour = FRONTS[mark.tone];
      parts.shaft.material.color.copy(colour);
      parts.head.material.color.copy(colour);
    }
    this.#fronts.end();

    this.#cones.begin();
    for (const mark of state.cones) {
      const parts = this.#coneParts.get(this.#cones.next());
      if (parts === undefined) continue;
      // Just under the arrow at the front, and turned as it is.
      parts.group.position.set(mark.x, 0.065, mark.z);
      parts.group.rotation.set(-Math.PI / 2, 0, (-mark.facing * Math.PI) / 2);
      parts.group.scale.set(mark.length, mark.width, 1);
      const colour = FRONTS[mark.tone];
      parts.fill.material.color.copy(colour);
      parts.edges.material.color.copy(colour);
    }
    this.#cones.end();

    const arrow = state.arrow;
    const length =
      arrow === null ? 0 : Math.hypot(arrow.toX - arrow.fromX, arrow.toZ - arrow.fromZ);
    const drawn = arrow !== null && length > 0.6;
    this.#shaft.visible = drawn;
    this.#head.visible = drawn;
    if (arrow !== null && drawn) {
      const headSize = 0.7;
      const shaftLength = Math.max(0.1, length - headSize);
      const ux = (arrow.toX - arrow.fromX) / length;
      const uz = (arrow.toZ - arrow.fromZ) / length;
      // Turned about the vertical so that the shape's long side runs along the arrow.
      const turn = Math.atan2(-uz, ux);
      this.#shaft.position.set(
        arrow.fromX + (ux * shaftLength) / 2,
        0.09,
        arrow.fromZ + (uz * shaftLength) / 2,
      );
      this.#shaft.rotation.set(-Math.PI / 2, 0, turn);
      this.#shaft.scale.set(shaftLength, 0.28, 1);
      this.#head.position.set(
        arrow.toX - ux * headSize * 0.5,
        0.09,
        arrow.toZ - uz * headSize * 0.5,
      );
      this.#head.rotation.set(-Math.PI / 2, 0, turn);
      this.#head.scale.setScalar(headSize);
    }

    this.#grid.visible = state.showGrid;
  }
}
