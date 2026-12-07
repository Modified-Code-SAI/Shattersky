/**
 * The build controls: placing, painting and moving the stronghold.
 *
 * Pick a piece from the drawer and click the grid to place it. Walls are
 * painted: press and drag, and a wall follows the pointer tile by tile. With
 * nothing in hand, click a structure to select it and drag it to move it.
 * The piece in hand shows green where it may stand and red where it may not,
 * and the simulation is the one that decides which.
 *
 * While the stronghold is raided nothing can be built, and the same pointer
 * aims the Warden's powers instead: pick one, then click a building or a spot.
 */
import type { DataIndex, StructureCategory, StructureDef, WardenPowerDef } from '@shattersky/data';
import type {
  Command,
  EntityId,
  Facing,
  PlayerView,
  StructureView,
  TilePos,
  WorldView,
} from '@shattersky/protocol';
import { nextStep, type Blueprint } from '../blueprint.ts';
import {
  anchorTile,
  footprintOf,
  fixedReachOf,
  frontOf,
  reachOf,
  sameTile,
  structureAt,
  tileAt,
  tileLine,
  toVec2,
} from '../ground.ts';
import { computeIslandSynergies, previewPlacementSynergies } from '@shattersky/sim';
import {
  NO_OVERLAY,
  type ConeMark,
  type FrontMark,
  type GhostMark,
  type HighlightMark,
  type OverlayState,
  type ReachMark,
  type RingMark,
  type SynergyLinkMark,
} from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import {
  checkParagonPowerReady,
  paragonNameOf,
  paragonOrderAt,
  paragonPowerCommand,
  paragonPowerOf,
  paragonUnitOf,
  powerRings,
  type PowerSlot,
} from './paragon.ts';
import {
  localPlayerOf,
  rejectionText,
  type PointerInfo,
  type Tool,
  type ToolHost,
} from './tool.ts';
import {
  AT_PEACE,
  checkWardenPowerArm,
  executeWardenPower,
  raidOn,
  wardable,
  wardenCommand,
} from './warden.ts';

/** One piece on offer in the build drawer. */
export interface DrawerCard {
  readonly type: string;
  readonly name: string;
  readonly category: StructureCategory;
  /** The Ascension tier that unlocks it, 1 to 5. */
  readonly tier: number;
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
export type DrawerTab = 'defense' | 'laterDefense' | 'walls' | 'economy' | 'army';

export interface DrawerTabDef {
  readonly id: DrawerTab;
  readonly name: string;
  /** The categories of piece under this tab, in the order the drawer shows them. */
  readonly categories: readonly StructureCategory[];
  /**
   * The Ascension tiers whose pieces are under this tab: the first and the
   * last. Left out for a tab that holds its categories at every tier.
   */
  readonly tiers?: readonly [first: number, last: number];
}

/**
 * The drawer's tabs, in the order they are shown. Every piece of the drawer
 * is under exactly one.
 *
 * The defenses are too many for one row and for the nine number keys, so they
 * have two tabs: the ones a Warden meets in the first three tiers, and the
 * ones that come later. A new defense goes under its tier's tab by itself.
 */
export const DRAWER_TABS: readonly DrawerTabDef[] = [
  { id: 'defense', name: 'Defenses', categories: ['defense'], tiers: [1, 3] },
  { id: 'laterDefense', name: 'Later defenses', categories: ['defense'], tiers: [4, 5] },
  { id: 'walls', name: 'Walls and traps', categories: ['wall', 'trap'] },
  { id: 'economy', name: 'Economy', categories: ['resource'] },
  { id: 'army', name: 'Army', categories: ['army'] },
];

/** What decides the tab of a piece: its category, and the tier that unlocks it. */
export interface TabbedPiece {
  readonly category: StructureCategory;
  readonly tier: number;
}

/** The tab a piece is under. */
export function tabOf(piece: TabbedPiece): DrawerTab {
  const tab = DRAWER_TABS.find(
    (entry) =>
      entry.categories.includes(piece.category) &&
      (entry.tiers === undefined || (piece.tier >= entry.tiers[0] && piece.tier <= entry.tiers[1])),
  );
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
export function cardsOfTab<Card extends TabbedPiece>(
  cards: readonly Card[],
  tab: DrawerTab,
): Card[] {
  return cards.filter((card) => tabOf(card) === tab);
}

/**
 * What the front of a piece means to the player, for a piece whose front
 * matters: a trap that throws raiders the way it faces, a hall whose garrison
 * comes out of its door, or a defense whose weapon never turns and blows the
 * way it was built to face. Null for every other piece.
 */
export type FrontMeaning = 'throws' | 'door' | 'blows';

export function frontMeaningOf(def: StructureDef): FrontMeaning | null {
  if (def.trap?.effect.kind === 'launch') return 'throws';
  if (def.role === 'holdsGarrison') return 'door';
  if (def.weapon?.delivery.kind === 'cone' && def.weapon.delivery.fixed === true) return 'blows';
  return null;
}

/**
 * True for a piece that turning changes: one that is not square, that aims, or
 * whose front matters. The Starheart's wave, which comes with growth, goes out
 * all round it.
 */
export function facingMatters(def: StructureDef): boolean {
  const aims = def.weapon !== undefined && def.weaponFromLevel === undefined;
  return def.footprint.w !== def.footprint.h || aims || frontMeaningOf(def) !== null;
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
        tier: def.unlockTier,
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
  /** The Warden power in hand, waiting to be aimed. */
  #power: string | null = null;
  /** The Paragon's power in hand, waiting to be aimed. */
  #heroPower: PowerSlot | null = null;
  #synCache: {
    readonly structures: WorldView['structures'];
    readonly island: number;
    readonly result: ReturnType<typeof computeIslandSynergies>;
  } | null = null;
  #previewSynCache: {
    readonly structures: WorldView['structures'];
    readonly island: number;
    readonly type: string;
    readonly tx: number;
    readonly ty: number;
    readonly facing: Facing;
    readonly excludeId: EntityId | undefined;
    readonly links: readonly SynergyLinkMark[];
  } | null = null;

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

  /** True while a piece is in hand or a structure is picked out at peace: the turn key then turns it. */
  get placing(): boolean {
    if (this.defending) return false;
    return this.#piece !== null || this.#grab?.lifted === true || this.#selected !== null;
  }

  /** Takes a piece from the drawer, or puts it back if it is already in hand. */
  pick(type: string): void {
    this.#paint = null;
    this.#grab = null;
    this.#selected = null;
    this.#power = null;
    this.#heroPower = null;
    this.#piece = this.#piece === type ? null : type;
    this.#host.changed();
  }

  /** True while the island on screen is raided: scouted, or under assault. */
  get defending(): boolean {
    return raidOn(this.#host.session.sim.world, this.#host.island.id) !== undefined;
  }

  /** The Warden power in hand. Null when there is none, and whenever no raid is on. */
  get power(): string | null {
    return this.#power !== null && this.defending ? this.#power : null;
  }

  /**
   * Takes a Warden power in hand, to be aimed with the next click, or puts it
   * back if it is already there. Says why when it is not ready or not paid
   * for. Returns true when the power in hand changed.
   */
  armPower(id: string): boolean {
    const { session, data, island } = this.#host;
    const def = data.data.wardenPowers.find((entry) => entry.id === id);
    const player = localPlayerOf(this.#host);
    if (def === undefined || player === undefined) return false;
    if (!this.defending) {
      this.#host.say(AT_PEACE);
      return false;
    }
    if (this.#power === id) {
      this.#power = null;
      this.#host.changed();
      return true;
    }
    if (
      !checkWardenPowerArm(
        session.sim.world,
        data,
        player,
        def,
        island.id,
        (cmd) => session.check(cmd),
        (line) => this.#host.say(line),
      )
    ) {
      return false;
    }
    this.putAway();
    this.#power = id;
    this.#host.changed();
    return true;
  }

  /** The Paragon's power in hand. Null when there is none, and whenever no raid is on. */
  get heroPower(): PowerSlot | null {
    return this.#heroPower !== null && this.defending ? this.#heroPower : null;
  }

  /**
   * Readies one of the Paragon's powers to defend the stronghold with, or puts
   * it back if it is already in hand. A power with nothing to aim goes off at
   * once. One that cannot be used just now says why and is not picked up.
   * Returns false when there is no such power, or no raid to use it in.
   */
  pickHeroPower(slot: PowerSlot): boolean {
    const def = paragonPowerOf(this.#host, slot);
    // At peace the keys stay quiet: a power is not spent on an island with no raiders.
    if (def === undefined || !this.defending) return false;
    if (this.#heroPower === slot) {
      this.#heroPower = null;
      this.#host.changed();
      return true;
    }
    const unit = paragonUnitOf(this.#host);
    if (unit === null) {
      const name = paragonNameOf(this.#host);
      const fallen = localPlayerOf(this.#host)?.paragon?.revivesTick != null;
      this.#host.say(fallen ? `${name} has fallen.` : `${name} is away on your raid.`);
    } else if (def.targeting === 'none') {
      this.#send({ type: 'useParagonPower', slot, at: null, target: null });
    } else {
      // Asked as if aimed at the Paragon's own feet: is the power itself ready?
      const reason = checkParagonPowerReady(this.#host, slot, unit.pos);
      if (reason !== null) {
        this.#host.say(rejectionText(reason));
      } else {
        this.putAway();
        this.#heroPower = slot;
      }
    }
    this.#host.changed();
    return true;
  }

  /**
   * Puts down whatever is in hand: a piece, a wall half painted, a structure
   * being carried, a power, or a selection. The game calls it when a raid on the stronghold
   * begins and ends, because what the hand may hold changes then.
   */
  putAway(): void {
    const had =
      this.#piece !== null ||
      this.#paint !== null ||
      this.#grab !== null ||
      this.#selected !== null ||
      this.#power !== null ||
      this.#heroPower !== null;
    this.#piece = null;
    this.#paint = null;
    this.#grab = null;
    this.#selected = null;
    this.#power = null;
    this.#heroPower = null;
    if (had) this.#host.changed();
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

  /** Switches the selected defense to another of its modes. */
  setSelectedMode(mode: string): boolean {
    const structure = this.selected;
    if (structure === null) return false;
    const sent = this.#send({ type: 'setStructureMode', structure: structure.id, mode });
    this.#host.changed();
    return sent;
  }

  /**
   * Takes the next step toward a blueprint: builds the next piece the game
   * would take, or moves it into place. When the game would take none, it
   * says why the first one is refused.
   */
  buildNext(blueprint: Blueprint): boolean {
    const { session, island } = this.#host;
    const step = nextStep(blueprint, session.sim.world, island.id, (command) =>
      session.check(command),
    );
    if (step === null) {
      this.#host.say('Your blueprint is fully built.');
      return false;
    }
    const sent = this.#send(step.command);
    this.#host.changed();
    return sent;
  }

  wantsPress(info: PointerInfo): boolean {
    if (this.power !== null || this.heroPower !== null) return true;
    // During a raid on home, buildings cannot be placed or dragged: dragging orbits the camera instead.
    if (this.defending) return false;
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
    // A power is used where the button comes up, so the press itself does nothing.
    if (this.power !== null || this.heroPower !== null) return;
    if (this.defending) return;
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
    if (this.power !== null) {
      if (info.ground !== null) this.#usePower(this.power, info.ground);
      this.#host.changed();
      return;
    }
    const heroPower = this.heroPower;
    if (heroPower !== null) {
      // It stays in hand when the game would not take it, to be aimed again.
      const command =
        info.ground === null ? null : paragonPowerCommand(this.#host, heroPower, info.ground);
      if (command !== null && this.#send(command)) this.#heroPower = null;
      this.#host.changed();
      return;
    }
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

  click(info: PointerInfo): void {
    // While defending, a plain click on a building still lets the player inspect it.
    if (this.defending && info.ground !== null) {
      const under = this.#ownStructureAt(info.ground);
      const next = under?.id ?? null;
      if (next !== this.#selected) {
        this.#selected = next;
        this.#host.changed();
      }
      return;
    }
    // A click on open ground lets go of the selection.
    if (this.#selected !== null) {
      this.#selected = null;
      this.#host.changed();
    }
  }

  secondary(info: PointerInfo): void {
    if (this.cancel()) return;
    // With nothing in hand, a right click during a raid orders the Paragon, as on a raid.
    if (!this.defending || info.ground === null) return;
    const command = paragonOrderAt(this.#host, info.ground);
    if (command !== null) this.#send(command);
  }

  cancel(): boolean {
    const had =
      this.#power !== null ||
      this.#heroPower !== null ||
      this.#paint !== null ||
      this.#grab !== null ||
      this.#piece !== null ||
      this.#selected !== null;
    if (this.#power !== null || this.#heroPower !== null) {
      this.#power = null;
      this.#heroPower = null;
    } else if (this.#paint !== null) {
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
      if (this.defending) return false;
      if (this.#grab?.lifted === true) this.#grab.facing = nextFacing(this.#grab.facing);
      else if (this.#piece !== null) this.#facing = nextFacing(this.#facing);
      else if (this.#selected !== null) this.rotateSelected();
      else return false;
      this.#host.changed();
      return true;
    }
    if (action === 'removePiece') {
      // Not in the middle of a carry: the key means the piece that is standing.
      if (this.defending || this.#grab !== null || this.#selected === null) return false;
      this.removeSelected();
      return true;
    }
    if (action === 'nextDrawerTab' || action === 'prevDrawerTab') {
      this.openTab(neighbourTab(this.#tab, action === 'nextDrawerTab' ? 1 : -1));
      return true;
    }
    const warden = /^wardenPower([1-9])$/.exec(action);
    if (warden !== null) {
      const def = this.#host.data.data.wardenPowers[Number(warden[1]) - 1];
      if (def === undefined) return false;
      this.armPower(def.id);
      return true;
    }
    const hero = /^paragonPower([1-3])$/.exec(action);
    if (hero !== null) return this.pickHeroPower((Number(hero[1]) - 1) as PowerSlot);
    const slot = /^slot([1-9])$/.exec(action);
    if (slot !== null) {
      const player = localPlayerOf(this.#host);
      // Nothing is built during a raid, and the drawer's cards are off the screen.
      if (player === undefined || this.defending) return false;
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
    const cones: ConeMark[] = [];
    const reaches: ReachMark[] = [];
    const synergyLinks: SynergyLinkMark[] = [];
    const { session, data, island } = this.#host;
    const power = this.#powerDef();
    if (power !== undefined) return this.#aimOverlay(power);
    const heroPower = this.heroPower;
    if (heroPower !== null) {
      const rings = this.#hover === null ? [] : powerRings(this.#host, heroPower, this.#hover);
      return { ...NO_OVERLAY, rings, showGrid: false };
    }
    /**
     * An arrow at the front of a piece whose front matters, wherever the piece
     * is shown, and the ground a defense's weapon reaches: a line around a
     * weapon that turns to its target, a wedge for one that never turns.
     */
    const front = (
      def: StructureDef,
      tile: TilePos,
      facing: Facing,
      tone: FrontMark['tone'],
      mode: string | null = null,
    ) => {
      if (frontMeaningOf(def) !== null)
        fronts.push({ ...frontOf(def, tile, facing), facing, tone });
      const wedge = fixedReachOf(def, tile, facing, mode);
      if (wedge !== null) cones.push({ ...wedge, facing, tone });
      const reach = reachOf(def, tile, facing, mode);
      if (reach !== null) reaches.push({ ...reach, tone });
    };

    const worldStructures = session.sim.world.structures;

    if (this.#paint !== null && this.#piece !== null) {
      ghosts.push(...this.#paintMarks(this.#piece, this.#paint));
    } else if (this.#piece !== null && this.#hover !== null) {
      const def = data.structure(this.#piece);
      if (def !== undefined) {
        const tile = anchorTile(def, this.#facing, this.#hover);
        const valid = session.check(this.#placeCommand(def.id, tile, this.#facing)) === null;
        ghosts.push(this.#ghost(def, tile, this.#facing, valid));
        front(def, tile, this.#facing, valid ? 'good' : 'bad');
        if (valid) {
          synergyLinks.push(
            ...this.#previewSynergies(worldStructures, island.id, def.id, tile, this.#facing),
          );
        }
      }
    }

    const grab = this.#grab;
    const selected = this.selected;
    if (grab?.lifted === true && selected !== null) {
      const def = data.structure(selected.type);
      if (def !== undefined) {
        const valid = session.check(this.#moveCommand(grab)) === null;
        ghosts.push(this.#ghost(def, grab.tile, grab.facing, valid));
        front(def, grab.tile, grab.facing, valid ? 'good' : 'bad', selected.mode);
        if (valid) {
          synergyLinks.push(
            ...this.#previewSynergies(
              worldStructures,
              island.id,
              def.id,
              grab.tile,
              grab.facing,
              selected.id,
            ),
          );
        }
      }
    }
    if (selected !== null) {
      highlights.push(this.#highlight(selected, 'selected'));
      const def = data.structure(selected.type);
      // While it is carried, the arrow goes with it. Otherwise it shows how it stands.
      if (def !== undefined && grab?.lifted !== true) {
        front(def, selected.tile, selected.facing, 'selected', selected.mode);
        const islandSyn = this.#islandSynergies(worldStructures, island.id);
        for (const link of islandSyn.links) {
          if (link.fromId === selected.id || link.toId === selected.id) {
            synergyLinks.push({
              kind: link.kind,
              fromX: link.fromX,
              fromZ: link.fromZ,
              toX: link.toX,
              toZ: link.toZ,
            });
          }
        }
      }
    }

    if (this.#piece === null && grab === null && this.#hover !== null) {
      const under = this.#ownStructureAt(this.#hover);
      if (under !== null && under.id !== this.#selected) {
        highlights.push(this.#highlight(under, 'hover'));
        if (selected === null) {
          const islandSyn = this.#islandSynergies(worldStructures, island.id);
          for (const link of islandSyn.links) {
            if (link.fromId === under.id || link.toId === under.id) {
              synergyLinks.push({
                kind: link.kind,
                fromX: link.fromX,
                fromZ: link.fromZ,
                toX: link.toX,
                toZ: link.toZ,
              });
            }
          }
        }
      }
    }

    // The grid is for building, and nothing is built while a raid is on.
    return {
      ...NO_OVERLAY,
      ghosts,
      highlights,
      fronts,
      cones,
      reaches,
      synergyLinks,
      showGrid: !this.defending,
    };
  }

  // -------------------------------------------------------------------------

  #islandSynergies(
    structures: WorldView['structures'],
    islandId: number,
  ): ReturnType<typeof computeIslandSynergies> {
    const cached = this.#synCache;
    if (cached !== null && cached.structures === structures && cached.island === islandId) {
      return cached.result;
    }
    const result = computeIslandSynergies(structures, this.#host.data, islandId);
    this.#synCache = { structures, island: islandId, result };
    return result;
  }

  #previewSynergies(
    structures: WorldView['structures'],
    islandId: number,
    type: string,
    tile: TilePos,
    facing: Facing,
    excludeId?: EntityId,
  ): readonly SynergyLinkMark[] {
    const cached = this.#previewSynCache;
    if (
      cached !== null &&
      cached.structures === structures &&
      cached.island === islandId &&
      cached.type === type &&
      cached.tx === tile.tx &&
      cached.ty === tile.ty &&
      cached.facing === facing &&
      cached.excludeId === excludeId
    ) {
      return cached.links;
    }
    const links: SynergyLinkMark[] = previewPlacementSynergies(
      structures,
      this.#host.data,
      islandId,
      { type, tile, facing },
      excludeId,
    ).map((link) => ({
      kind: link.kind,
      fromX: link.fromX,
      fromZ: link.fromZ,
      toX: link.toX,
      toZ: link.toZ,
      preview: true,
    }));
    this.#previewSynCache = {
      structures,
      island: islandId,
      type,
      tx: tile.tx,
      ty: tile.ty,
      facing,
      excludeId,
      links,
    };
    return links;
  }

  /** The data of the power in hand. */
  #powerDef(): WardenPowerDef | undefined {
    const id = this.power;
    return id === null
      ? undefined
      : this.#host.data.data.wardenPowers.find((entry) => entry.id === id);
  }

  /** The building of the player's own that a power would be used on from a spot. */
  #wardable(point: GroundPoint): StructureView | null {
    const { session, data } = this.#host;
    const local = session.localPlayer;
    return wardable(session.sim.world, data, local, local, point);
  }

  /** The marks while a power is aimed: the building it would fall on, or the circle it would fill. */
  #aimOverlay(def: WardenPowerDef): OverlayState {
    const highlights: HighlightMark[] = [];
    const rings: RingMark[] = [];
    const { session, island } = this.#host;
    if (this.#hover !== null) {
      if (def.targeting === 'structure') {
        const under = this.#wardable(this.#hover);
        if (under !== null) highlights.push(this.#highlight(under, 'target'));
      } else {
        const command = wardenCommand(def, island.id, { at: toVec2(this.#hover) });
        rings.push({
          x: this.#hover.x,
          z: this.#hover.z,
          radius: (def.radiusMilli ?? 0) / 1000,
          tone: session.check(command) === null ? 'cast' : 'blocked',
        });
      }
    }
    return { ...NO_OVERLAY, highlights, rings, showGrid: false };
  }

  /** Uses the power in hand where the player clicked. It stays in hand when the click missed. */
  #usePower(id: string, point: GroundPoint): void {
    const { session, data, island } = this.#host;
    const def = data.data.wardenPowers.find((entry) => entry.id === id);
    const player = localPlayerOf(this.#host);
    if (def === undefined || player === undefined) return;
    const outcome = executeWardenPower(
      session.sim.world,
      data,
      player,
      def,
      island.id,
      session.localPlayer,
      point,
      (cmd) => session.check(cmd),
      (cmd) => session.send(cmd),
      (line) => this.#host.say(line),
    );
    if (outcome !== 'keep') this.#power = null;
  }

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

  /** One mark per painted tile: good while it fits, the limit allows, and resources cover it. */
  #paintMarks(type: string, tiles: readonly TilePos[]): GhostMark[] {
    const def = this.#host.data.structure(type);
    if (def === undefined) return [];
    let room = this.#roomFor(type);
    const world = this.#host.session.sim.world;
    const player = localPlayerOf(this.#host);
    const free = world.match.mode === 'provingGround';
    const cost = def.levels[0]?.cost;
    let skystone = player?.resources.skystone ?? 0;
    let aether = player?.resources.aether ?? 0;
    let starshards = player?.resources.starshards ?? 0;
    const stepStone = free ? 0 : (cost?.skystone ?? 0);
    const stepAether = free ? 0 : (cost?.aether ?? 0);
    const stepShards = free ? 0 : (cost?.starshards ?? 0);
    return tiles.map((tile) => {
      const fits = this.#host.session.check(this.#placeCommand(type, tile, this.#facing)) === null;
      const canAfford = skystone >= stepStone && aether >= stepAether && starshards >= stepShards;
      const valid = fits && room > 0 && canAfford;
      if (valid) {
        room -= 1;
        skystone -= stepStone;
        aether -= stepAether;
        starshards -= stepShards;
      }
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
