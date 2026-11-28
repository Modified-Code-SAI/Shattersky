/**
 * The build controls: placing, painting and moving the stronghold.
 *
 * Pick a piece from the drawer and click the grid to place it. Walls are
 * painted: press and drag, and a wall follows the pointer tile by tile. With
 * nothing in hand, click a structure to select it and drag it to move it.
 * The piece in hand shows green where it may stand and red where it may not,
 * and the simulation is the one that decides which.
 */
import type { DataIndex, StructureCategory, StructureDef } from '@shattersky/data';
import type {
  Command,
  EntityId,
  Facing,
  PlayerView,
  StructureView,
  TilePos,
  WorldView,
} from '@shattersky/protocol';
import { nextPiece, type Blueprint } from '../blueprint.ts';
import {
  anchorTile,
  footprintOf,
  frontOf,
  sameTile,
  structureAt,
  tileAt,
  tileLine,
} from '../ground.ts';
import {
  NO_OVERLAY,
  type FrontMark,
  type GhostMark,
  type HighlightMark,
  type OverlayState,
} from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import {
  localPlayerOf,
  rejectionText,
  type PointerInfo,
  type Tool,
  type ToolHost,
} from './tool.ts';

/** One piece on offer in the build drawer. */
export interface DrawerCard {
  readonly type: string;
  readonly name: string;
  readonly category: StructureCategory;
  readonly footprint: { readonly w: number; readonly h: number };
  /** How many the player has, and may have at this tier. */
  readonly owned: number;
  readonly limit: number;
  /** The tier that unlocks it, when the player's tier is lower. Null when unlocked. */
  readonly lockedUntilTier: number | null;
  /** True when one more can be placed right now. */
  readonly available: boolean;
}

/** The order the drawer shows its categories in. The Starheart is never on offer. */
export const DRAWER_CATEGORIES: readonly StructureCategory[] = [
  'defense',
  'wall',
  'trap',
  'resource',
  'army',
];

/**
 * A tab of the build drawer. The drawer shows one tab at a time, so it stays
 * one row of cards however many pieces the game has.
 */
export type DrawerTab = 'defense' | 'walls' | 'economy' | 'army';

export interface DrawerTabDef {
  readonly id: DrawerTab;
  readonly name: string;
  /** The categories of piece under this tab, in the order the drawer shows them. */
  readonly categories: readonly StructureCategory[];
}

/** The drawer's tabs, in the order they are shown. Every drawer category is under one. */
export const DRAWER_TABS: readonly DrawerTabDef[] = [
  { id: 'defense', name: 'Defenses', categories: ['defense'] },
  { id: 'walls', name: 'Walls and traps', categories: ['wall', 'trap'] },
  { id: 'economy', name: 'Economy', categories: ['resource'] },
  { id: 'army', name: 'Army', categories: ['army'] },
];

/** The tab a category of piece is under. */
export function tabOf(category: StructureCategory): DrawerTab {
  const tab = DRAWER_TABS.find((entry) => entry.categories.includes(category));
  return tab?.id ?? 'defense';
}

/** The tab a number of steps to the right of another, going round at the ends. */
export function neighbourTab(tab: DrawerTab, steps: number): DrawerTab {
  const count = DRAWER_TABS.length;
  const from = DRAWER_TABS.findIndex((entry) => entry.id === tab);
  const to = (((from + steps) % count) + count) % count;
  return DRAWER_TABS[to]?.id ?? tab;
}

/** The cards under one tab, in the drawer's order. The number keys pick from these. */
export function cardsOfTab<Card extends { readonly category: StructureCategory }>(
  cards: readonly Card[],
  tab: DrawerTab,
): Card[] {
  return cards.filter((card) => tabOf(card.category) === tab);
}

/**
 * What the front of a piece means to the player, for a piece whose front
 * matters: a trap that throws raiders the way it faces, or a hall whose
 * garrison comes out of its door. Null for every other piece.
 */
export type FrontMeaning = 'throws' | 'door';

export function frontMeaningOf(def: StructureDef): FrontMeaning | null {
  if (def.trap?.effect.kind === 'launch') return 'throws';
  if (def.role === 'holdsGarrison') return 'door';
  return null;
}

/** True for a piece that turning changes: one that is not square, that aims, or whose front matters. */
export function facingMatters(def: StructureDef): boolean {
  return (
    def.footprint.w !== def.footprint.h || def.weapon !== undefined || frontMeaningOf(def) !== null
  );
}

/** A structure being carried to a new spot. */
interface Grab {
  readonly structure: EntityId;
  /** Where on the structure the pointer took hold, from its corner, in tiles. */
  readonly holdX: number;
  readonly holdZ: number;
  tile: TilePos;
  facing: Facing;
  /** False until the pointer has moved: a press that never moves is a click. */
  lifted: boolean;
}

/** The longest wall one drag may paint. */
const MAX_PAINT = 160;

function nextFacing(facing: Facing): Facing {
  return ((facing + 1) % 4) as Facing;
}

/** How many structures a seat owns that count toward its tier's structure limit. */
export function countedStructures(world: WorldView, data: DataIndex, player: number): number {
  let counted = 0;
  for (const structure of world.structures) {
    if (structure.owner !== player) continue;
    const category = data.structure(structure.type)?.category;
    if (category !== 'wall' && category !== 'trap') counted += 1;
  }
  return counted;
}

/** Everything the build drawer offers a seat, with what it already has. */
export function buildDrawer(world: WorldView, data: DataIndex, player: PlayerView): DrawerCard[] {
  const owned = new Map<string, number>();
  for (const structure of world.structures) {
    if (structure.owner !== player.id) continue;
    owned.set(structure.type, (owned.get(structure.type) ?? 0) + 1);
  }
  const structureLimit = data.tier(player.tier)?.structureLimit ?? 0;
  const roomLeft = countedStructures(world, data, player.id) < structureLimit;

  const cards: DrawerCard[] = [];
  for (const category of DRAWER_CATEGORIES) {
    for (const def of data.data.structures) {
      if (def.category !== category) continue;
      const have = owned.get(def.id) ?? 0;
      const limit = def.maxCount[player.tier - 1] ?? 0;
      const locked = def.unlockTier > player.tier;
      const counts = category !== 'wall' && category !== 'trap';
      cards.push({
        type: def.id,
        name: def.name,
        category,
        footprint: def.footprint,
        owned: have,
        limit,
        lockedUntilTier: locked ? def.unlockTier : null,
        available: !locked && have < limit && (!counts || roomLeft),
      });
    }
  }
  return cards;
}

export class BuildTool implements Tool {
  readonly #host: ToolHost;
  #tab: DrawerTab;
  #piece: string | null = null;
  #facing: Facing = 0;
  #paint: TilePos[] | null = null;
  #selected: EntityId | null = null;
  #grab: Grab | null = null;
  #hover: GroundPoint | null = null;

  constructor(host: ToolHost, tab: DrawerTab = 'defense') {
    this.#host = host;
    this.#tab = tab;
  }

  /** The drawer tab that is open. The number keys pick from its cards. */
  get tab(): DrawerTab {
    return this.#tab;
  }

  /** Opens a tab of the drawer. A piece in hand stays in hand. */
  openTab(tab: DrawerTab): void {
    if (this.#tab === tab) return;
    this.#tab = tab;
    this.#host.changed();
  }

  /** The type of piece in hand. */
  get piece(): string | null {
    return this.#piece;
  }

  /** The structure the player has clicked on. */
  get selected(): StructureView | null {
    if (this.#selected === null) return null;
    const found = this.#host.session.sim.world.structures.find(
      (structure) => structure.id === this.#selected,
    );
    return found ?? null;
  }

  /** True while a piece is in hand or a structure is picked out: the turn key then turns it. */
  get placing(): boolean {
    return this.#piece !== null || this.#grab?.lifted === true || this.#selected !== null;
  }

  /** Takes a piece from the drawer, or puts it back if it is already in hand. */
  pick(type: string): void {
    this.#paint = null;
    this.#grab = null;
    this.#selected = null;
    this.#piece = this.#piece === type ? null : type;
    this.#host.changed();
  }

  /** Turns the selected structure a quarter turn where it stands. */
  rotateSelected(): void {
    const structure = this.selected;
    if (structure === null) return;
    this.#send({
      type: 'moveStructure',
      structure: structure.id,
      tile: structure.tile,
      facing: nextFacing(structure.facing),
    });
    this.#host.changed();
  }

  /**
   * True when the selected structure can be taken off the island. The
   * Starheart cannot: a stronghold always has one.
   */
  get canRemoveSelected(): boolean {
    const structure = this.selected;
    if (structure === null) return false;
    return this.#host.data.structure(structure.type)?.category !== 'core';
  }

  /** Takes the selected structure off the island. Returns true when it was sent. */
  removeSelected(): boolean {
    const structure = this.selected;
    if (structure === null) return false;
    if (!this.canRemoveSelected) {
      const name = this.#host.data.structure(structure.type)?.name ?? 'That';
      this.#host.say(`The ${name} cannot be removed. Drag it to move it.`);
      return false;
    }
    const sent = this.#send({ type: 'removeStructure', structure: structure.id });
    if (sent) {
      this.#grab = null;
      this.#selected = null;
    }
    this.#host.changed();
    return sent;
  }

  /**
   * Raises the selected structure one level. On the Starheart this is
   * Ascension. Returns true when it was sent.
   */
  upgradeSelected(): boolean {
    const structure = this.selected;
    if (structure === null) return false;
    const sent = this.#send({ type: 'upgradeStructure', structure: structure.id });
    this.#host.changed();
    return sent;
  }

  /** Places the next piece of a blueprint that is not standing yet. */
  buildNext(blueprint: Blueprint): boolean {
    const { session, data, island } = this.#host;
    const world = session.sim.world;
    const piece = nextPiece(blueprint, world, island.id);
    if (piece === null) {
      this.#host.say('Your blueprint is fully built.');
      return false;
    }
    const def = data.structure(piece.type);
    // There is only ever one Starheart, so the blueprint's one is a move.
    const core =
      def?.category === 'core'
        ? world.structures.find(
            (structure) => structure.island === island.id && structure.type === piece.type,
          )
        : undefined;
    const sent = this.#send(
      core !== undefined
        ? { type: 'moveStructure', structure: core.id, tile: piece.tile, facing: piece.facing }
        : {
            type: 'placeStructure',
            structureType: piece.type,
            tile: piece.tile,
            facing: piece.facing,
          },
    );
    this.#host.changed();
    return sent;
  }

  wantsPress(info: PointerInfo): boolean {
    if (this.#piece !== null) return true;
    return info.ground !== null && this.#ownStructureAt(info.ground) !== null;
  }

  hover(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  leave(): void {
    this.#hover = null;
  }

  press(info: PointerInfo): void {
    this.#hover = info.ground;
    if (info.ground === null) return;
    if (this.#piece !== null) {
      if (this.#isPainted(this.#piece)) this.#paint = [tileAt(info.ground)];
      return;
    }
    const structure = this.#ownStructureAt(info.ground);
    if (structure === null) return;
    this.#selected = structure.id;
    this.#grab = {
      structure: structure.id,
      holdX: info.ground.x - structure.tile.tx,
      holdZ: info.ground.z - structure.tile.ty,
      tile: structure.tile,
      facing: structure.facing,
      lifted: false,
    };
    this.#host.changed();
  }

  drag(info: PointerInfo): void {
    this.#hover = info.ground;
    if (info.ground !== null) this.#follow(info.ground);
  }

  release(info: PointerInfo): void {
    this.#hover = info.ground;
    // Where the button came up is where the stroke or the carry ends, whether
    // or not a drag was ever reported there.
    if (info.ground !== null) this.#follow(info.ground);
    if (this.#paint !== null) {
      this.#placePainted();
    } else if (this.#grab !== null) {
      this.#dropGrabbed();
    } else if (this.#piece !== null && info.ground !== null) {
      this.#placePiece(this.#piece, info.ground);
    }
    this.#paint = null;
    this.#grab = null;
    this.#host.changed();
  }

  click(): void {
    // A click on open ground lets go of the selection.
    if (this.#selected !== null) {
      this.#selected = null;
      this.#host.changed();
    }
  }

  secondary(): void {
    this.cancel();
  }

  cancel(): boolean {
    const had =
      this.#paint !== null ||
      this.#grab !== null ||
      this.#piece !== null ||
      this.#selected !== null;
    if (this.#paint !== null) {
      // Only the stroke is dropped. The piece stays in hand for another go.
      this.#paint = null;
    } else if (this.#grab !== null) {
      this.#grab = null;
    } else if (this.#piece !== null) {
      this.#piece = null;
    } else {
      this.#selected = null;
    }
    if (had) this.#host.changed();
    return had;
  }

  abandon(): void {
    this.#paint = null;
    this.#grab = null;
  }

  act(action: string): boolean {
    if (action === 'rotatePiece') {
      if (this.#grab?.lifted === true) this.#grab.facing = nextFacing(this.#grab.facing);
      else if (this.#piece !== null) this.#facing = nextFacing(this.#facing);
      else if (this.#selected !== null) this.rotateSelected();
      else return false;
      this.#host.changed();
      return true;
    }
    if (action === 'removePiece') {
      // Not in the middle of a carry: the key means the piece that is standing.
      if (this.#grab !== null || this.#selected === null) return false;
      this.removeSelected();
      return true;
    }
    if (action === 'nextDrawerTab' || action === 'prevDrawerTab') {
      this.openTab(neighbourTab(this.#tab, action === 'nextDrawerTab' ? 1 : -1));
      return true;
    }
    const slot = /^slot([1-9])$/.exec(action);
    if (slot !== null) {
      const player = localPlayerOf(this.#host);
      if (player === undefined) return false;
      const { session, data } = this.#host;
      // The keys count along the open tab, as the cards on screen do.
      const cards = cardsOfTab(buildDrawer(session.sim.world, data, player), this.#tab);
      const card = cards[Number(slot[1]) - 1];
      if (card?.available !== true) return false;
      this.pick(card.type);
      return true;
    }
    return false;
  }

  overlay(): OverlayState {
    const ghosts: GhostMark[] = [];
    const highlights: HighlightMark[] = [];
    const fronts: FrontMark[] = [];
    const { session, data } = this.#host;
    /** An arrow at the front of a piece whose front matters, wherever the piece is shown. */
    const front = (def: StructureDef, tile: TilePos, facing: Facing, tone: FrontMark['tone']) => {
      if (frontMeaningOf(def) !== null)
        fronts.push({ ...frontOf(def, tile, facing), facing, tone });
    };

    if (this.#paint !== null && this.#piece !== null) {
      ghosts.push(...this.#paintMarks(this.#piece, this.#paint));
    } else if (this.#piece !== null && this.#hover !== null) {
      const def = data.structure(this.#piece);
      if (def !== undefined) {
        const tile = anchorTile(def, this.#facing, this.#hover);
        const valid = session.check(this.#placeCommand(def.id, tile, this.#facing)) === null;
        ghosts.push(this.#ghost(def, tile, this.#facing, valid));
        front(def, tile, this.#facing, valid ? 'good' : 'bad');
      }
    }

    const grab = this.#grab;
    const selected = this.selected;
    if (grab?.lifted === true && selected !== null) {
      const def = data.structure(selected.type);
      if (def !== undefined) {
        const valid = session.check(this.#moveCommand(grab)) === null;
        ghosts.push(this.#ghost(def, grab.tile, grab.facing, valid));
        front(def, grab.tile, grab.facing, valid ? 'good' : 'bad');
      }
    }
    if (selected !== null) {
      highlights.push(this.#highlight(selected, 'selected'));
      const def = data.structure(selected.type);
      // While it is carried, the arrow goes with it. Otherwise it shows how it stands.
      if (def !== undefined && grab?.lifted !== true) {
        front(def, selected.tile, selected.facing, 'selected');
      }
    }

    if (this.#piece === null && grab === null && this.#hover !== null) {
      const under = this.#ownStructureAt(this.#hover);
      if (under !== null && under.id !== this.#selected) {
        highlights.push(this.#highlight(under, 'hover'));
      }
    }

    return { ...NO_OVERLAY, ghosts, highlights, fronts, showGrid: true };
  }

  // -------------------------------------------------------------------------

  /** Brings the wall being painted, or the structure being carried, to where the pointer is. */
  #follow(ground: GroundPoint): void {
    if (this.#paint !== null) {
      const last = this.#paint[this.#paint.length - 1];
      if (last === undefined) return;
      for (const tile of tileLine(last, tileAt(ground)).slice(1)) {
        if (this.#paint.length >= MAX_PAINT) break;
        if (!this.#paint.some((painted) => sameTile(painted, tile))) this.#paint.push(tile);
      }
      return;
    }
    const grab = this.#grab;
    if (grab !== null) {
      const tile = {
        tx: Math.round(ground.x - grab.holdX),
        ty: Math.round(ground.z - grab.holdZ),
      };
      // The pointer is reported every frame, moved or not. A structure is only
      // lifted once the pointer has carried it to another tile.
      if (!grab.lifted && sameTile(tile, grab.tile)) return;
      grab.lifted = true;
      grab.tile = tile;
    }
  }

  #isPainted(type: string): boolean {
    return this.#host.data.structure(type)?.category === 'wall';
  }

  #ownStructureAt(point: GroundPoint): StructureView | null {
    const { session, data, island } = this.#host;
    const structure = structureAt(session.sim.world, data, island.id, point, {
      viewer: session.localPlayer,
      standingOnly: false,
      reach: 0,
    });
    return structure?.owner === session.localPlayer ? structure : null;
  }

  #placeCommand(structureType: string, tile: TilePos, facing: Facing): Command {
    return { type: 'placeStructure', structureType, tile, facing };
  }

  #moveCommand(grab: Grab): Command {
    return {
      type: 'moveStructure',
      structure: grab.structure,
      tile: grab.tile,
      facing: grab.facing,
    };
  }

  #ghost(def: StructureDef, tile: TilePos, facing: Facing, valid: boolean): GhostMark {
    return {
      structureType: def.id,
      tile,
      facing,
      size: footprintOf(def, facing),
      height: def.heightMilli / 1000,
      valid,
    };
  }

  #highlight(structure: StructureView, tone: HighlightMark['tone']): HighlightMark {
    const def = this.#host.data.structure(structure.type);
    return {
      structure: structure.id,
      tile: structure.tile,
      size: def === undefined ? { w: 1, h: 1 } : footprintOf(def, structure.facing),
      tone,
    };
  }

  /** How many more of a type the player may place right now. */
  #roomFor(type: string): number {
    const player = localPlayerOf(this.#host);
    const def = this.#host.data.structure(type);
    if (player === undefined || def === undefined) return 0;
    const world = this.#host.session.sim.world;
    let owned = 0;
    for (const structure of world.structures) {
      if (structure.owner === player.id && structure.type === type) owned += 1;
    }
    return Math.max(0, (def.maxCount[player.tier - 1] ?? 0) - owned);
  }

  /** One mark per painted tile: good while it fits and the limit allows, bad after. */
  #paintMarks(type: string, tiles: readonly TilePos[]): GhostMark[] {
    const def = this.#host.data.structure(type);
    if (def === undefined) return [];
    let room = this.#roomFor(type);
    return tiles.map((tile) => {
      const fits = this.#host.session.check(this.#placeCommand(type, tile, this.#facing)) === null;
      const valid = fits && room > 0;
      if (valid) room -= 1;
      return this.#ghost(def, tile, this.#facing, valid);
    });
  }

  #placePainted(): void {
    const type = this.#piece;
    if (type === null || this.#paint === null) return;
    const marks = this.#paintMarks(type, this.#paint);
    let placed = 0;
    for (const mark of marks) {
      if (!mark.valid) continue;
      this.#host.session.send(this.#placeCommand(type, mark.tile, mark.facing));
      placed += 1;
    }
    if (placed === 0 && marks[0] !== undefined) {
      // Say why the first tile would not take, so a failed stroke is not silent.
      const reason = this.#host.session.check(
        this.#placeCommand(type, marks[0].tile, this.#facing),
      );
      this.#host.say(rejectionText(reason ?? 'limitReached'));
    }
    if (this.#roomFor(type) - placed <= 0) this.#piece = null;
  }

  #placePiece(type: string, point: GroundPoint): void {
    const def = this.#host.data.structure(type);
    if (def === undefined) return;
    const tile = anchorTile(def, this.#facing, point);
    const room = this.#roomFor(type);
    if (!this.#send(this.#placeCommand(type, tile, this.#facing))) return;
    // That was the last one the tier allows.
    if (room <= 1) this.#piece = null;
  }

  #dropGrabbed(): void {
    const grab = this.#grab;
    const structure = this.selected;
    if (grab === null || structure === null || !grab.lifted) return;
    if (sameTile(grab.tile, structure.tile) && grab.facing === structure.facing) return;
    this.#send(this.#moveCommand(grab));
  }

  /** Sends a command if the simulation would take it. Says why when it would not. */
  #send(command: Command): boolean {
    const reason = this.#host.session.check(command);
    if (reason !== null) {
      this.#host.say(rejectionText(reason));
      return false;
    }
    this.#host.session.send(command);
    return true;
  }
}
