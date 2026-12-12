/**
 * The marks the controls draw on the world, in the game's own look: where a
 * squad will land and what it will go for first, the building in the
 * player's hand and its plot, what a defense reaches, which way a building
 * faces, the wedge a wind blows over, and the reach of a power.
 *
 * The controls describe them afresh each frame as one plain object
 * (`OverlayState`, in game/overlay.ts), and this draws it. Each mark is a soft
 * line of light lying on the grass (see mark-material.ts). A building in hand
 * is its own model, as a pale see-through likeness of itself. The tile grid,
 * and the glow on the landing ring while a squad is aimed, are painted into
 * the ground itself (terrain/island.ts): this says how strongly.
 */
import { uniform } from 'three/tsl';
import {
  BoxGeometry,
  Color,
  Group,
  Mesh,
  PlaneGeometry,
  type BufferGeometry,
  type Object3D,
  type UniformNode,
} from 'three/webgpu';
import type {
  FrontMark,
  HighlightTone,
  OverlayState,
  OverlayView,
  PingMark,
  RingMark,
  SynergyLinkMark,
} from '../../game/overlay.ts';
import { LAYER_FINE } from '../layers.ts';
import {
  dashesAround,
  facingStep,
  facingTurn,
  ghostPlace,
  ringLine,
  turnToward,
} from './mark-layout.ts';
import {
  ghostMaterial,
  markMaterial,
  type GhostMaterial,
  type MarkMaterial,
  type MarkShape,
} from './mark-material.ts';

/** A building's shape as it first stands, for its likeness: its body and its parts in their places. */
export interface GhostShape {
  readonly body: BufferGeometry;
  readonly parts: readonly {
    readonly geometry: BufferGeometry;
    readonly pivot: readonly [number, number, number];
  }[];
  /** A piece of wall, which is not turned to its facing. */
  readonly wall: boolean;
}

/** Looks up a building's shape by its kind. Null when there is none to show. */
export type GhostShapes = (type: string) => GhostShape | null;

// The colours of the marks. Warm gold is "yes", a soft coral "no".
const GOOD = new Color(0xffd27a);
const BAD = new Color(0xff765a);
const GHOST_GOOD = new Color(0xb4f0c2);
const HIGHLIGHTS: Record<HighlightTone, Color> = {
  hover: new Color(0xfff6e2),
  selected: new Color(0xffd66b),
  target: new Color(0xffa65a),
  guide: new Color(0xffe066),
};
const RINGS: Record<RingMark['tone'], Color> = {
  cast: new Color(0x8fe6ff),
  range: new Color(0xfff3dc),
  blocked: BAD,
  guide: new Color(0xffe066),
};
const FRONTS: Record<FrontMark['tone'], Color> = {
  good: GHOST_GOOD,
  bad: BAD,
  selected: HIGHLIGHTS.selected,
};
const SYNERGIES: Record<SynergyLinkMark['kind'], Color> = {
  forgeLink: new Color(0xffd35c),
  bastionRampart: new Color(0x7fd8ff),
  heartwellAura: new Color(0x6ff0a8),
  garrisonWatch: new Color(0xff9f68),
};
const PINGS: Record<PingMark['kind'], Color> = {
  attack: new Color(0xff6b57),
  defend: new Color(0x5cc8ff),
  rally: new Color(0x5ee89c),
  warning: new Color(0xffd257),
  needResources: new Color(0xffb84d),
  onMyWay: new Color(0x7fe8ff),
};

/** How wide a landing ring is, in tiles from its middle. */
const LANDING_RADIUS = 1.6;
/** The arrow at a building's front: how far out from the wall it starts, and how long it is. */
const FRONT_GAP = 0.12;
const FRONT_LENGTH = 1.4;
/** How far past a mark's line the square it is drawn on reaches, for its glow. */
const MARGIN = 0.6;
/** How quickly the grid and the ring's glow come and go: the share of the way they go in a second. */
const EASE = 7;

/**
 * How high each kind of mark lies above the grass's roots. They are close
 * enough to read as on the ground, and apart enough that the ones that matter
 * most lie on top.
 */
const LIFT = {
  plot: 0.035,
  frame: 0.045,
  reach: 0.05,
  wedge: 0.055,
  ring: 0.06,
  landing: 0.065,
  arrow: 0.07,
  front: 0.075,
} as const;

/** A flat square one tile across, lying on the ground, with its own x across and z along. */
const SQUARE = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
/** What a building with no shape to show stands as: a box on the ground. */
const BOX = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

type Mark = Mesh<PlaneGeometry, MarkMaterial['material']> & { readonly mark: MarkMaterial };

/** Marks of one shape, made as needed and hidden when not used. */
class MarkPool {
  readonly #items: Mark[] = [];
  readonly #parent: Group;
  readonly #shape: MarkShape;
  readonly #time: UniformNode<'float', number>;
  #used = 0;

  constructor(parent: Group, shape: MarkShape, time: UniformNode<'float', number>) {
    this.#parent = parent;
    this.#shape = shape;
    this.#time = time;
  }

  begin(): void {
    this.#used = 0;
  }

  /** The next mark, shown, set to the size of square it needs: `halfX` across and `halfZ` along. */
  next(x: number, y: number, z: number, halfX: number, halfZ: number, turn: number): MarkMaterial {
    let item = this.#items[this.#used];
    if (item === undefined) {
      const made = markMaterial(this.#shape, this.#time);
      item = Object.assign(new Mesh(SQUARE, made.material), { mark: made });
      item.name = `mark ${this.#shape}`;
      item.frustumCulled = false;
      item.layers.set(LAYER_FINE);
      item.renderOrder = 4;
      this.#items.push(item);
      this.#parent.add(item);
    }
    this.#used += 1;
    item.visible = true;
    item.position.set(x, y, z);
    item.rotation.set(0, turn, 0);
    item.scale.set(halfX * 2, 1, halfZ * 2);
    item.mark.half.value.set(halfX, halfZ);
    item.mark.alpha.value = 1;
    return item.mark;
  }

  end(): void {
    for (let i = this.#used; i < this.#items.length; i++) {
      const item = this.#items[i];
      if (item !== undefined) item.visible = false;
    }
  }

  dispose(): void {
    for (const item of this.#items) {
      item.removeFromParent();
      item.material.dispose();
    }
    this.#items.length = 0;
  }
}

/** One likeness of a building in hand: its group, and which kind it is showing. */
interface Ghost {
  readonly group: Group;
  type: string;
  valid: boolean;
}

export class Marks implements OverlayView {
  readonly group = new Group();

  /** How strongly the tile grid shows on the ground, 0 to 1. */
  grid = 0;
  /** How strongly the landing ring glows, 0 to 1. */
  ringGlow = 0;
  /** Where the grid is brightest, round the building in hand: x, z, and how strongly. */
  readonly focus = { x: 0, z: 0, strength: 0 };

  readonly #time = uniform(0);
  readonly #rings: MarkPool;
  readonly #frames: MarkPool;
  readonly #wedges: MarkPool;
  readonly #arrows: MarkPool;
  readonly #ghostGood: GhostMaterial;
  readonly #ghostBad: GhostMaterial;
  readonly #ghosts: Ghost[] = [];
  #ghostsUsed = 0;
  #shapes: GhostShapes = () => null;
  #seconds = 0;
  /** Set after `prime` until the next `show`, so that what it drew is put away. */
  #priming = false;

  constructor() {
    this.group.name = 'marks';
    this.#rings = new MarkPool(this.group, 'ring', this.#time);
    this.#frames = new MarkPool(this.group, 'frame', this.#time);
    this.#wedges = new MarkPool(this.group, 'wedge', this.#time);
    this.#arrows = new MarkPool(this.group, 'arrow', this.#time);
    this.#ghostGood = ghostMaterial(this.#time);
    this.#ghostGood.colour.value.copy(GHOST_GOOD);
    this.#ghostBad = ghostMaterial(this.#time);
    this.#ghostBad.colour.value.copy(BAD).multiplyScalar(0.8);
  }

  /**
   * Says where to find the shapes of buildings, for their likenesses. The
   * shapes of the last island shown are forgotten, as they may be gone.
   */
  set shapes(shapes: GhostShapes) {
    this.#shapes = shapes;
    for (const ghost of this.#ghosts) ghost.type = '';
  }

  show(state: OverlayState, seconds: number): void {
    this.#priming = false;
    this.group.position.y = 0;
    this.#seconds += seconds;
    this.#time.value = this.#seconds;
    const ease = Math.min(1, seconds * EASE);

    this.#rings.begin();
    this.#frames.begin();
    this.#wedges.begin();
    this.#arrows.begin();
    this.#ghostsUsed = 0;

    // The ground under the building in hand, and the building itself.
    for (const mark of state.ghosts) {
      const colour = mark.valid ? GHOST_GOOD : BAD;
      const x = mark.tile.tx + mark.size.w / 2;
      const z = mark.tile.ty + mark.size.h / 2;
      const plot = this.#frames.next(
        x,
        LIFT.plot,
        z,
        mark.size.w / 2 + MARGIN,
        mark.size.h / 2 + MARGIN,
        0,
      );
      plot.colour.value.copy(colour);
      plot.shape.value.set(mark.size.w / 2, mark.size.h / 2, 0.03, 0.07);
      plot.look.value.set(0.22, 1.2, 0, 0.4);
      this.#ghost(mark.structureType, mark.tile, mark.size, mark.facing, mark.height, mark.valid);
    }

    for (const mark of state.highlights) {
      const guided = mark.tone === 'guide';
      const pad = guided ? 0.35 : 0.15;
      const frame = this.#frames.next(
        mark.tile.tx + mark.size.w / 2,
        LIFT.frame,
        mark.tile.ty + mark.size.h / 2,
        mark.size.w / 2 + MARGIN + pad,
        mark.size.h / 2 + MARGIN + pad,
        0,
      );
      frame.colour.value.copy(HIGHLIGHTS[mark.tone]);
      frame.shape.value.set(
        mark.size.w / 2,
        mark.size.h / 2,
        guided ? 0.24 : 0.14,
        guided ? 0.14 : 0.08,
      );
      const wash = mark.tone === 'hover' ? 0.05 : guided ? 0.24 : 0.1;
      frame.look.value.set(wash, guided ? 1.5 : 1, 0, guided ? 0.7 : 0.45);
      // A target or guide beacon beats so it catches the eye at once.
      if (mark.tone === 'target') frame.alpha.value = 0.85 + Math.sin(this.#seconds * 5) * 0.15;
      if (guided) frame.alpha.value = 0.72 + Math.sin(this.#seconds * 5.5) * 0.28;
    }

    for (const mark of state.reaches) {
      const colour = FRONTS[mark.tone];
      const far = this.#frames.next(
        mark.x,
        LIFT.reach,
        mark.z,
        mark.w / 2 + mark.range + MARGIN,
        mark.h / 2 + mark.range + MARGIN,
        0,
      );
      far.colour.value.copy(colour);
      far.shape.value.set(mark.w / 2, mark.h / 2, mark.range, 0.1);
      far.look.value.set(0.07, 0, 0, 0.35);
      if (mark.blind <= 0) continue;
      // Where the blind spot ends: a fainter, broken line.
      const near = this.#frames.next(
        mark.x,
        LIFT.reach,
        mark.z,
        mark.w / 2 + mark.blind + MARGIN,
        mark.h / 2 + mark.blind + MARGIN,
        0,
      );
      near.colour.value.copy(colour);
      near.shape.value.set(mark.w / 2, mark.h / 2, mark.blind, 0.06);
      near.look.value.set(0, 0, dashesAround(mark.w, mark.h, mark.blind), 0.2);
      near.alpha.value = 0.6;
    }

    for (const mark of state.cones) {
      const wedge = this.#wedges.next(
        mark.x,
        LIFT.wedge,
        mark.z,
        mark.length + MARGIN,
        mark.width / 2 + MARGIN,
        facingTurn(mark.facing),
      );
      wedge.colour.value.copy(FRONTS[mark.tone]);
      wedge.shape.value.set(mark.length, mark.width / 2, 0.07, 0);
      wedge.look.value.set(0.16, 0.22, 0.35, 0);
    }

    for (const mark of state.fronts) {
      const step = facingStep(mark.facing);
      const middle = FRONT_GAP + FRONT_LENGTH / 2;
      const front = this.#arrows.next(
        mark.x + step.x * middle,
        LIFT.front,
        mark.z + step.z * middle,
        FRONT_LENGTH / 2 + MARGIN,
        0.4 + MARGIN,
        facingTurn(mark.facing),
      );
      front.colour.value.copy(FRONTS[mark.tone]);
      front.shape.value.set(FRONT_LENGTH, 0.12, 0.6, 0);
      front.look.value.set(0.25, 0.5, 0.36, 1);
    }

    for (const mark of state.rings) {
      const guided = mark.tone === 'guide';
      const pulse = guided ? 1 + Math.sin(this.#seconds * 5) * 0.12 : 1;
      const radius = mark.radius * pulse;
      const line = guided ? 0.16 : ringLine(radius);
      const ring = this.#rings.next(mark.x, LIFT.ring, mark.z, radius + MARGIN, radius + MARGIN, 0);
      ring.colour.value.copy(RINGS[mark.tone]);
      ring.shape.value.set(radius, line, 0, 0);
      const wash = mark.tone === 'range' ? 0.04 : guided ? 0.24 : 0.14;
      ring.look.value.set(
        wash,
        mark.tone === 'range' ? 0.3 : guided ? 1.2 : 0.6,
        0,
        guided ? 0.45 : 0.05,
      );
      if (guided) ring.alpha.value = 0.72 + Math.sin(this.#seconds * 5.5) * 0.28;
    }

    for (const mark of state.landings) {
      const ring = this.#rings.next(
        mark.x,
        LIFT.landing,
        mark.z,
        LANDING_RADIUS + MARGIN,
        LANDING_RADIUS + MARGIN,
        0,
      );
      ring.colour.value.copy(mark.valid ? GOOD : BAD);
      ring.shape.value.set(LANDING_RADIUS, 0.14, 0.72, 14);
      ring.look.value.set(0.14, 0.7, 0.6, 0.08);
    }

    const arrow = state.arrow;
    if (arrow !== null) {
      const length = Math.hypot(arrow.toX - arrow.fromX, arrow.toZ - arrow.fromZ);
      if (length > 0.6) {
        const along = this.#arrows.next(
          (arrow.fromX + arrow.toX) / 2,
          LIFT.arrow,
          (arrow.fromZ + arrow.toZ) / 2,
          length / 2 + MARGIN,
          0.4 + MARGIN,
          turnToward(arrow.fromX, arrow.fromZ, arrow.toX, arrow.toZ),
        );
        along.colour.value.copy(HIGHLIGHTS.target);
        along.shape.value.set(length, 0.13, 0.75, 1.2);
        along.look.value.set(Math.min(1, length * 0.3), 0.45, 0.38, 0.25);
      }
    }

    if (state.synergyLinks !== undefined) {
      for (const link of state.synergyLinks) {
        const length = Math.hypot(link.toX - link.fromX, link.toZ - link.fromZ);
        if (length <= 0.4) continue;
        const beam = this.#arrows.next(
          (link.fromX + link.toX) / 2,
          LIFT.arrow,
          (link.fromZ + link.toZ) / 2,
          length / 2 + MARGIN,
          0.32 + MARGIN,
          turnToward(link.fromX, link.fromZ, link.toX, link.toZ),
        );
        beam.colour.value.copy(SYNERGIES[link.kind]);
        beam.shape.value.set(length, 0.1, 0.52, 0.9);
        beam.look.value.set(0.28, 0.55, 0.28, 0.65);
        beam.alpha.value = link.preview
          ? 0.8 + Math.sin(this.#seconds * 6) * 0.2
          : 0.78 + Math.sin(this.#seconds * 3.5) * 0.14;
      }
    }

    if (state.pings !== undefined) {
      for (const ping of state.pings) {
        const fade = Math.min(1, ping.remainingMs / 1200);
        const phase = (this.#seconds * 1.4) % 1;
        const outerRadius = 1.2 + phase * 2.2;
        const outer = this.#rings.next(
          ping.x,
          LIFT.landing,
          ping.z,
          outerRadius + MARGIN,
          outerRadius + MARGIN,
          0,
        );
        outer.colour.value.copy(PINGS[ping.kind]);
        outer.shape.value.set(outerRadius, 0.16, 0, 0);
        outer.look.value.set(0.18, 1.1, 0, 0.35);
        outer.alpha.value = fade * (1 - phase * 0.75);

        const innerRadius = 0.75 + Math.sin(this.#seconds * 6) * 0.12;
        const inner = this.#rings.next(
          ping.x,
          LIFT.front,
          ping.z,
          innerRadius + MARGIN,
          innerRadius + MARGIN,
          0,
        );
        inner.colour.value.copy(PINGS[ping.kind]);
        inner.shape.value.set(innerRadius, 0.14, 0, 0);
        inner.look.value.set(0.32, 1.4, 0, 0.55);
        inner.alpha.value = fade;
      }
    }

    if (state.selectionBox !== undefined && state.selectionBox !== null) {
      const box = state.selectionBox;
      const halfX = Math.max(0.5, (box.maxX - box.minX) / 2);
      const halfZ = Math.max(0.5, (box.maxZ - box.minZ) / 2);
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      const frame = this.#frames.next(
        cx,
        LIFT.frame,
        cz,
        halfX + MARGIN + 0.15,
        halfZ + MARGIN + 0.15,
        0,
      );
      frame.colour.value.copy(HIGHLIGHTS.selected);
      frame.shape.value.set(halfX, halfZ, 0.08, 0.1);
      frame.look.value.set(0.12, 1.2, 0, 0.5);
      frame.alpha.value = 0.9;
    }

    this.#rings.end();
    this.#frames.end();
    this.#wedges.end();
    this.#arrows.end();
    for (let i = this.#ghostsUsed; i < this.#ghosts.length; i++) {
      const ghost = this.#ghosts[i];
      if (ghost !== undefined) ghost.group.visible = false;
    }

    // The ground's own marks come and go gently.
    this.grid += ((state.showGrid ? 1 : 0) - this.grid) * ease;
    this.ringGlow += ((state.landings.length > 0 ? 1 : 0) - this.ringGlow) * ease;
    const held = state.ghosts[0];
    if (held !== undefined) {
      this.focus.x = held.tile.tx + held.size.w / 2;
      this.focus.z = held.tile.ty + held.size.h / 2;
    }
    this.focus.strength += ((held !== undefined ? 1 : 0) - this.focus.strength) * ease;
  }

  /**
   * Draws one mark of each shape, and one likeness, out of sight for the next
   * picture, so that the graphics card has their programs ready before the
   * player first aims or builds. `sample` is a kind of building to use for the
   * likeness. The next `show`, or `settle`, puts them away.
   */
  prime(sample: string): void {
    // Do not clobber real player marks already drawn for this frame.
    if (this.#ghostsUsed > 0 || this.grid > 0 || this.ringGlow > 0) return;
    this.show(
      {
        landings: [{ x: 0, z: 0, valid: true }],
        arrow: { fromX: 0, fromZ: 0, toX: 2, toZ: 0 },
        highlights: [],
        ghosts: [
          {
            structureType: sample,
            tile: { tx: 0, ty: 0 },
            facing: 0,
            size: { w: 1, h: 1 },
            height: 1,
            valid: true,
          },
          {
            structureType: sample,
            tile: { tx: 2, ty: 0 },
            facing: 0,
            size: { w: 1, h: 1 },
            height: 1,
            valid: false,
          },
        ],
        fronts: [],
        cones: [{ x: 0, z: 0, facing: 0, length: 2, width: 1, tone: 'good' }],
        reaches: [],
        rings: [],
        showGrid: false,
      },
      0,
    );
    this.grid = 0;
    this.ringGlow = 0;
    this.focus.strength = 0;
    this.group.position.y = -1000;
    this.#priming = true;
  }

  /** Puts away what `prime` drew, if nothing has been shown since. Call once a frame, before drawing. */
  settle(): void {
    if (!this.#priming) return;
    this.show(EMPTY, 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const pool of [this.#rings, this.#frames, this.#wedges, this.#arrows]) pool.dispose();
    for (const ghost of this.#ghosts) ghost.group.removeFromParent();
    this.#ghosts.length = 0;
    this.#ghostGood.material.dispose();
    this.#ghostBad.material.dispose();
  }

  /** Stands the next likeness of a building in hand. */
  #ghost(
    type: string,
    tile: { readonly tx: number; readonly ty: number },
    size: { readonly w: number; readonly h: number },
    facing: number,
    height: number,
    valid: boolean,
  ): void {
    let ghost = this.#ghosts[this.#ghostsUsed];
    if (ghost === undefined) {
      const group = new Group();
      group.name = 'mark likeness';
      this.group.add(group);
      ghost = { group, type: '', valid };
      this.#ghosts.push(ghost);
    }
    this.#ghostsUsed += 1;
    const shape = this.#shapes(type);
    if (ghost.type !== type) this.#dress(ghost, type, shape);
    if (ghost.valid !== valid) {
      ghost.valid = valid;
      const material = (valid ? this.#ghostGood : this.#ghostBad).material;
      for (const child of ghost.group.children) (child as Mesh).material = material;
    }
    const place = ghostPlace(tile, size, facing, shape?.wall ?? false);
    ghost.group.visible = true;
    ghost.group.position.set(place.x, 0, place.z);
    ghost.group.rotation.set(0, place.turn, 0);
    // With no shape of its own, a box stands for it, the size of its plot.
    if (shape === null) ghost.group.scale.set(size.w - 0.06, Math.max(0.4, height), size.h - 0.06);
    else ghost.group.scale.set(1, 1, 1);
  }

  /** Gives a likeness the shape of a kind of building. */
  #dress(ghost: Ghost, type: string, shape: GhostShape | null): void {
    ghost.type = type;
    for (const child of [...ghost.group.children]) child.removeFromParent();
    const material = (ghost.valid ? this.#ghostGood : this.#ghostBad).material;
    const add = (geometry: BufferGeometry, at: readonly [number, number, number]): Object3D => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(at[0], at[1], at[2]);
      mesh.frustumCulled = false;
      mesh.layers.set(LAYER_FINE);
      mesh.renderOrder = 5;
      ghost.group.add(mesh);
      return mesh;
    };
    if (shape === null) {
      add(BOX, [0, 0, 0]);
      return;
    }
    add(shape.body, [0, 0, 0]);
    for (const part of shape.parts) add(part.geometry, part.pivot);
  }
}

const EMPTY: OverlayState = {
  landings: [],
  arrow: null,
  highlights: [],
  ghosts: [],
  fronts: [],
  cones: [],
  reaches: [],
  rings: [],
  showGrid: false,
};
