/**
 * A plot: an island being built on, one structure at a time.
 *
 * It keeps count of what the Ascension tier still allows and of which tiles
 * are taken, so whatever is built on it is a stronghold a player could have
 * built too. The stronghold patterns and the bots build through it.
 */
import { indexGameData, type DataIndex, type GameData, type StructureDef } from '@shattersky/data';
import type { Facing, StructureSetup, TilePos } from '@shattersky/protocol';
import { footprint, insideBuildArea, type Layout } from './layout.ts';

/** What stands on a tile of a plot. */
const EMPTY = 0;
const BUILDING = 1;
const WALL = 2;
const TRAP = 3;

/** A rectangle of whole tiles, from (x0, y0) to (x1, y1), both included. */
export interface TileBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Plot {
  readonly data: GameData;
  readonly index: DataIndex;
  readonly tier: number;
  /** The island is `size` by `size` tiles. */
  readonly size: number;
  /** Everything built so far, in the order it was built. */
  readonly entries: StructureSetup[];

  /** How many more of a structure type the tier allows. */
  left(type: string): number;
  /**
   * True when a structure of this type may stand with its near corner on a
   * tile: the tier allows another, the ground is free and inside the build
   * area, and no building stands within `gap` tiles of it.
   */
  fits(type: string, tx: number, ty: number, gap?: number, facing?: Facing): boolean;
  /**
   * Builds a structure if it fits. Returns whether it did. Everything faces
   * east unless a facing is given, which matters to a Launch Plate: it throws
   * raiders the way it faces.
   */
  place(type: string, tx: number, ty: number, gap?: number, facing?: Facing): boolean;
  /** True when nothing stands on a tile of the island. */
  bare(tx: number, ty: number): boolean;
  /**
   * The ground a raider can walk to from the landing ring without breaking
   * anything: one entry a tile, row by row, 1 for open ground. Walls and
   * buildings close it off. A trap does not.
   */
  openGround(): Uint8Array;
  /**
   * Builds a structure as near as it can to a spot, given as the tile its
   * middle should be on. Returns the tile it went on, or null when the tier
   * allows no more or there is no room anywhere.
   */
  placeNear(type: string, cx: number, cy: number, gap?: number): TilePos | null;
  /** The tiles a structure built on this plot covers. */
  boxOf(entry: StructureSetup): TileBox;
  /**
   * Walls a box in: one wall on every free tile around it, corners included,
   * `margin` tiles out. Up to `gates` of the pieces are gates, set in the
   * middle of its sides. Builds nothing and returns false when the tier does
   * not allow enough pieces for the whole ring.
   */
  wallRing(box: TileBox, margin: number, gates: number): boolean;
  /** Builds walls along a straight line of tiles. Returns how many it built. */
  wallLine(x0: number, y0: number, x1: number, y1: number): number;
  /** The finished layout. */
  layout(): Layout;
}

/** The smallest box that holds all the given boxes. */
export function boxAround(boxes: readonly TileBox[]): TileBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const box of boxes) {
    x0 = Math.min(x0, box.x0);
    y0 = Math.min(y0, box.y0);
    x1 = Math.max(x1, box.x1);
    y1 = Math.max(y1, box.y1);
  }
  return { x0, y0, x1, y1 };
}

/** Starts an empty plot for a Warden of the given Ascension tier. */
export function createPlot(data: GameData, tier: number): Plot {
  const index = indexGameData(data);
  const tierDef = index.tier(tier);
  if (tierDef === undefined) throw new Error(`There is no Ascension tier ${tier}`);
  const size = data.rules.island.sizeTiles;
  const taken = new Uint8Array(size * size);
  const counts = new Map<string, number>();
  const entries: StructureSetup[] = [];
  const facing: Facing = 0;
  let counted = 0;

  const limited = (def: StructureDef): boolean =>
    def.category !== 'wall' && def.category !== 'trap';

  const left = (type: string): number => {
    const def = index.structure(type);
    if (def === undefined || def.unlockTier > tier) return 0;
    const ofType = (def.maxCount[tier - 1] ?? 0) - (counts.get(type) ?? 0);
    const ofAll = limited(def) ? tierDef.structureLimit - counted : ofType;
    return Math.max(0, Math.min(ofType, ofAll));
  };

  const at = (tx: number, ty: number): number =>
    tx < 0 || ty < 0 || tx >= size || ty >= size ? EMPTY : taken[ty * size + tx]!;

  const fits = (type: string, tx: number, ty: number, gap = 0, faces: Facing = facing): boolean => {
    const def = index.structure(type);
    if (def === undefined || left(type) < 1) return false;
    const { w, h } = footprint(def, faces);
    if (!insideBuildArea(data, tx, ty, w, h)) return false;
    for (let y = ty - gap; y < ty + h + gap; y++) {
      for (let x = tx - gap; x < tx + w + gap; x++) {
        const what = at(x, y);
        const inside = x >= tx && x < tx + w && y >= ty && y < ty + h;
        // Its own ground must be bare. Around it, only walls may stand.
        if (inside ? what !== EMPTY : what === BUILDING) return false;
      }
    }
    return true;
  };

  const place = (
    type: string,
    tx: number,
    ty: number,
    gap = 0,
    faces: Facing = facing,
  ): boolean => {
    const def = index.structure(type);
    if (def === undefined || !fits(type, tx, ty, gap, faces)) return false;
    const { w, h } = footprint(def, faces);
    // A trap lies flat: raiders walk over it, and it is in nobody's way.
    const mark = def.category === 'wall' ? WALL : def.category === 'trap' ? TRAP : BUILDING;
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) taken[y * size + x] = mark;
    }
    counts.set(type, (counts.get(type) ?? 0) + 1);
    if (limited(def)) counted += 1;
    entries.push({ type, tile: { tx, ty }, facing: faces, level: 1 });
    return true;
  };

  const bare = (tx: number, ty: number): boolean =>
    tx >= 0 && ty >= 0 && tx < size && ty < size && taken[ty * size + tx] === EMPTY;

  const openGround = (): Uint8Array => {
    const open = new Uint8Array(size * size);
    const walkable = (tx: number, ty: number): boolean => {
      const what = taken[ty * size + tx]!;
      return what === EMPTY || what === TRAP;
    };
    // Flood in from the border of the grid, which is always outside the build area.
    const queue: number[] = [];
    const visit = (tx: number, ty: number): void => {
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) return;
      if (open[ty * size + tx] === 1 || !walkable(tx, ty)) return;
      open[ty * size + tx] = 1;
      queue.push(tx, ty);
    };
    for (let i = 0; i < size; i++) {
      visit(i, 0);
      visit(i, size - 1);
      visit(0, i);
      visit(size - 1, i);
    }
    for (let next = 0; next < queue.length; next += 2) {
      const tx = queue[next]!;
      const ty = queue[next + 1]!;
      visit(tx + 1, ty);
      visit(tx - 1, ty);
      visit(tx, ty + 1);
      visit(tx, ty - 1);
    }
    return open;
  };

  const placeNear = (type: string, cx: number, cy: number, gap = 0): TilePos | null => {
    const def = index.structure(type);
    if (def === undefined || left(type) < 1) return null;
    const { w, h } = footprint(def, facing);
    let best: TilePos | null = null;
    let bestDistance = Infinity;
    // Doubled, so that the middle of an even-sized footprint is a whole number.
    const wantX = cx * 2 + 1;
    const wantY = cy * 2 + 1;
    for (let ty = 0; ty + h <= size; ty++) {
      for (let tx = 0; tx + w <= size; tx++) {
        const dx = tx * 2 + w - wantX;
        const dy = ty * 2 + h - wantY;
        const distance = dx * dx + dy * dy;
        // Rows and columns are walked in order, so equal distances go to the first found.
        if (distance >= bestDistance || !fits(type, tx, ty, gap)) continue;
        best = { tx, ty };
        bestDistance = distance;
      }
    }
    if (best === null) return null;
    place(type, best.tx, best.ty, gap);
    return best;
  };

  const boxOf = (entry: StructureSetup): TileBox => {
    const def = index.structure(entry.type);
    const { w, h } = def === undefined ? { w: 1, h: 1 } : footprint(def, entry.facing);
    return {
      x0: entry.tile.tx,
      y0: entry.tile.ty,
      x1: entry.tile.tx + w - 1,
      y1: entry.tile.ty + h - 1,
    };
  };

  const wallRing = (box: TileBox, margin: number, gates: number): boolean => {
    const x0 = box.x0 - margin - 1;
    const y0 = box.y0 - margin - 1;
    const x1 = box.x1 + margin + 1;
    const y1 = box.y1 + margin + 1;
    const ring: TilePos[] = [];
    for (let tx = x0; tx <= x1; tx++) ring.push({ tx, ty: y0 }, { tx, ty: y1 });
    for (let ty = y0 + 1; ty < y1; ty++) ring.push({ tx: x0, ty }, { tx: x1, ty });
    // A piece that would stand on a building is not needed: the building closes the ring.
    const open = ring.filter((tile) => at(tile.tx, tile.ty) === EMPTY);
    if (open.some((tile) => !insideBuildArea(data, tile.tx, tile.ty, 1, 1))) return false;

    // Gates go in the middle of the sides: south, north, west, then east.
    const midX = Math.floor((x0 + x1) / 2);
    const midY = Math.floor((y0 + y1) / 2);
    const gateSpots: TilePos[] = [
      { tx: midX, ty: y0 },
      { tx: midX, ty: y1 },
      { tx: x0, ty: midY },
      { tx: x1, ty: midY },
    ];
    const gateCount = Math.min(gates, left('gate'), gateSpots.length);
    const isGate = (tile: TilePos): boolean =>
      gateSpots.slice(0, gateCount).some((spot) => spot.tx === tile.tx && spot.ty === tile.ty);
    const gatesNeeded = open.filter(isGate).length;
    if (left('wall') < open.length - gatesNeeded) return false;
    for (const tile of open) place(isGate(tile) ? 'gate' : 'wall', tile.tx, tile.ty);
    return true;
  };

  const wallLine = (x0: number, y0: number, x1: number, y1: number): number => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const stepX = Math.sign(x1 - x0);
    const stepY = Math.sign(y1 - y0);
    let built = 0;
    for (let i = 0; i <= steps; i++) {
      if (place('wall', x0 + stepX * i, y0 + stepY * i)) built += 1;
    }
    return built;
  };

  return {
    data,
    index,
    tier,
    size,
    entries,
    left,
    fits,
    place,
    bare,
    openGround,
    placeNear,
    boxOf,
    wallRing,
    wallLine,
    layout: () => entries.map((entry) => ({ ...entry, tile: { ...entry.tile } })),
  };
}
