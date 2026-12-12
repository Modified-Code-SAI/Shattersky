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
import {
  MAX_BULK_STRUCTURES,
  type Command,
  type EntityId,
  type Facing,
  type PlayerView,
  type ResourcesView,
  type StructureView,
  type TilePos,
  type WorldView,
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
  type SelectionBoxMark,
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

/** Summary of currently multi-selected walls and gates for bulk upgrading & removal. */
export interface BulkWallSummary {
  readonly ids: readonly EntityId[];
  readonly total: number;
  readonly wallCount: number;
  readonly gateCount: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly eligible: number;
  readonly affordable: number;
  readonly cost: ResourcesView;
  readonly blocked: string | null;
}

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

/** Active drag-selection box in ground coordinates. */
interface DragBox {
  readonly startX: number;
  readonly startZ: number;
  endX: number;
  endZ: number;
  readonly additive: boolean;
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
  /** Multiple selected walls and gates for bulk upgrade/removal. */
  #selectedWalls = new Set<EntityId>();
  /** When true, left-dragging on the island selects walls/gates in a box without holding Shift. */
  #wallSelectMode = false;
  #selectBox: DragBox | null = null;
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

  /** True when the Walls drag-to-select toggle mode is active. */
  get wallSelectMode(): boolean {
    return this.#wallSelectMode && !this.defending;
  }

  /** Currently multi-selected wall and gate structures that still exist on this island. */
  get selectedWalls(): readonly StructureView[] {
    if (this.#selectedWalls.size === 0 || this.defending) return [];
    const { session, island } = this.#host;
    const local = session.localPlayer;
    const list: StructureView[] = [];
    for (const s of session.sim.world.structures) {
      if (s.island !== island.id || s.owner !== local) continue;
      if (!this.#selectedWalls.has(s.id)) continue;
      if (this.#isWall(s)) list.push(s);
    }
    return list;
  }

  /**
   * Computes lowest-level-first upgrade eligibility, exact affordable count,
   * and total cost for the currently multi-selected walls and gates.
   */
  bulkWallSummary(): BulkWallSummary | null {
    const walls = this.selectedWalls;
    if (walls.length === 0) return null;
    const { session, data } = this.#host;
    const world = session.sim.world;
    const player = localPlayerOf(this.#host);
    if (player === undefined) return null;
    const free = world.match.mode === 'provingGround';
    let wallCount = 0;
    let gateCount = 0;
    let minLevel = Infinity;
    let maxLevel = 0;
    for (const s of walls) {
      if (s.type === 'gate') gateCount += 1;
      else wallCount += 1;
      if (s.level < minLevel) minLevel = s.level;
      if (s.level > maxLevel) maxLevel = s.level;
    }

    const eligibleList: { structure: StructureView; cost: ResourcesView }[] = [];
    let anyMaxTier = false;
    let anyMaxLevel = false;
    for (const s of walls) {
      if (s.state !== 'active') continue;
      const def = data.structure(s.type);
      if (def === undefined) continue;
      const nextLevel = s.level + 1;
      if (nextLevel > def.levels.length) {
        anyMaxLevel = true;
        continue;
      }
      if (nextLevel > player.tier) {
        anyMaxTier = true;
        continue;
      }
      const nextDef = def.levels[nextLevel - 1];
      if (nextDef === undefined) continue;
      eligibleList.push({
        structure: s,
        cost: free
          ? { skystone: 0, aether: 0, starshards: 0 }
          : {
              skystone: nextDef.cost.skystone ?? 0,
              aether: nextDef.cost.aether ?? 0,
              starshards: nextDef.cost.starshards ?? 0,
            },
      });
    }
    // Lowest-level first, matching sim's applyUpgradeMany exactly.
    eligibleList.sort(
      (a, b) => a.structure.level - b.structure.level || a.structure.id - b.structure.id,
    );

    let availStone = player.resources.skystone;
    let availAether = player.resources.aether;
    let availShards = player.resources.starshards;
    let totalStone = 0;
    let totalAether = 0;
    let totalShards = 0;
    let affordable = 0;
    for (const item of eligibleList) {
      if (
        availStone < item.cost.skystone ||
        availAether < item.cost.aether ||
        availShards < item.cost.starshards
      ) {
        continue;
      }
      availStone -= item.cost.skystone;
      availAether -= item.cost.aether;
      availShards -= item.cost.starshards;
      totalStone += item.cost.skystone;
      totalAether += item.cost.aether;
      totalShards += item.cost.starshards;
      affordable += 1;
    }

    let blocked: string | null = null;
    if (this.defending) {
      blocked = rejectionText('underRaid');
    } else if (eligibleList.length === 0) {
      blocked = anyMaxTier
        ? `Ascend to tier ${player.tier + 1} to upgrade these walls further.`
        : anyMaxLevel
          ? 'All selected walls are at max level.'
          : 'No selected walls are ready to upgrade.';
    } else if (affordable === 0) {
      blocked = rejectionText('notEnoughResources');
    }

    return {
      ids: walls.map((s) => s.id),
      total: walls.length,
      wallCount,
      gateCount,
      minLevel: Number.isFinite(minLevel) ? minLevel : 1,
      maxLevel,
      eligible: eligibleList.length,
      affordable,
      cost: { skystone: totalStone, aether: totalAether, starshards: totalShards },
      blocked,
    };
  }

  /** Toggles drag-to-select Walls mode on/off (usable without holding Shift). */
  toggleWallSelectMode(): void {
    if (this.defending) return;
    this.#wallSelectMode = !this.#wallSelectMode;
    if (this.#wallSelectMode) {
      this.#piece = null;
      this.#paint = null;
      this.#grab = null;
      this.#selected = null;
    } else {
      this.#selectBox = null;
    }
    this.#host.changed();
  }

  /** Selects the contiguous horizontal or vertical wall/gate line passing through the selected wall/gate. */
  selectWallRow(): boolean {
    const anchor = this.selected;
    if (anchor === null || !this.#isWall(anchor) || this.defending) return false;
    const byTile = this.#ownWallTileMap();
    const trace = (dx: number, dy: number): StructureView[] => {
      const found: StructureView[] = [anchor];
      for (const dir of [-1, 1] as const) {
        let tx = anchor.tile.tx + dx * dir;
        let ty = anchor.tile.ty + dy * dir;
        while (found.length < MAX_BULK_STRUCTURES) {
          const hit = byTile.get(`${tx},${ty}`);
          if (hit === undefined) break;
          found.push(hit);
          tx += dx * dir;
          ty += dy * dir;
        }
      }
      return found;
    };
    const horiz = trace(1, 0);
    const vert = trace(0, 1);
    const picked = vert.length > horiz.length ? vert : horiz;
    this.#selected = null;
    this.#grab = null;
    this.#selectedWalls = new Set(picked.map((s) => s.id));
    this.#host.changed();
    return true;
  }

  /** Flood-selects all orthogonally connected own walls & gates from the currently selected wall/gate. */
  selectConnectedWalls(): boolean {
    const anchor = this.selected;
    if (anchor === null || !this.#isWall(anchor) || this.defending) return false;
    const byTile = this.#ownWallTileMap();
    const visited = new Set<EntityId>([anchor.id]);
    const queue: StructureView[] = [anchor];
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    while (queue.length > 0 && visited.size < MAX_BULK_STRUCTURES) {
      const cur = queue.shift()!;
      for (const [dx, dy] of dirs) {
        if (visited.size >= MAX_BULK_STRUCTURES) break;
        const next = byTile.get(`${cur.tile.tx + dx},${cur.tile.ty + dy}`);
        if (next !== undefined && !visited.has(next.id)) {
          visited.add(next.id);
          queue.push(next);
        }
      }
    }
    this.#selected = null;
    this.#grab = null;
    this.#selectedWalls = visited;
    this.#host.changed();
    return true;
  }

  /** Clears multi-wall selection and exits wall-select mode. */
  clearWallSelection(): void {
    if (this.#selectedWalls.size === 0 && !this.#wallSelectMode && this.#selectBox === null) return;
    this.#selectedWalls.clear();
    this.#wallSelectMode = false;
    this.#selectBox = null;
    this.#host.changed();
  }

  /** Upgrades as many multi-selected walls & gates as affordable (lowest-level first). */
  upgradeSelectedWalls(): boolean {
    const summary = this.bulkWallSummary();
    if (summary === null) return false;
    const sent = this.#send({
      type: 'upgradeStructures',
      structures: summary.ids.slice(0, MAX_BULK_STRUCTURES),
    });
    this.#host.changed();
    return sent;
  }

  /** Removes all multi-selected walls & gates in one atomic command. */
  removeSelectedWalls(): boolean {
    const walls = this.selectedWalls;
    if (walls.length === 0) return false;
    const sent = this.#send({
      type: 'removeStructures',
      structures: walls.slice(0, MAX_BULK_STRUCTURES).map((s) => s.id),
    });
    if (sent) {
      this.#selectedWalls.clear();
      this.#selectBox = null;
    }
    this.#host.changed();
    return sent;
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
    this.#selectedWalls.clear();
    this.#wallSelectMode = false;
    this.#selectBox = null;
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
      this.#selectedWalls.size > 0 ||
      this.#wallSelectMode ||
      this.#selectBox !== null ||
      this.#power !== null ||
      this.#heroPower !== null;
    this.#piece = null;
    this.#paint = null;
    this.#grab = null;
    this.#selected = null;
    this.#selectedWalls.clear();
    this.#wallSelectMode = false;
    this.#selectBox = null;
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
    if (info.ground !== null && (this.#wallSelectMode || info.shift)) return true;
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
    if (this.#wallSelectMode || info.shift) {
      this.#selectBox = {
        startX: info.ground.x,
        startZ: info.ground.z,
        endX: info.ground.x,
        endZ: info.ground.z,
        additive: info.shift,
      };
      this.#host.changed();
      return;
    }
    const structure = this.#ownStructureAt(info.ground);
    if (structure === null) return;
    this.#selectedWalls.clear();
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
    if (info.ground === null) return;
    if (this.#selectBox !== null) {
      this.#selectBox.endX = info.ground.x;
      this.#selectBox.endZ = info.ground.z;
      return;
    }
    this.#follow(info.ground);
  }

  release(info: PointerInfo, dragged = false): void {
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
    if (this.#selectBox !== null) {
      if (info.ground !== null) {
        this.#selectBox.endX = info.ground.x;
        this.#selectBox.endZ = info.ground.z;
      }
      this.#finishSelectBox(this.#selectBox, dragged, info.ground);
      this.#selectBox = null;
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
    if (this.#selected !== null || this.#selectedWalls.size > 0) {
      this.#selected = null;
      this.#selectedWalls.clear();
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
      this.#selectBox !== null ||
      this.#paint !== null ||
      this.#grab !== null ||
      this.#piece !== null ||
      this.#selectedWalls.size > 0 ||
      this.#wallSelectMode ||
      this.#selected !== null;
    if (this.#power !== null || this.#heroPower !== null) {
      this.#power = null;
      this.#heroPower = null;
    } else if (this.#selectBox !== null) {
      this.#selectBox = null;
    } else if (this.#paint !== null) {
      // Only the stroke is dropped. The piece stays in hand for another go.
      this.#paint = null;
    } else if (this.#grab !== null) {
      this.#grab = null;
    } else if (this.#piece !== null) {
      this.#piece = null;
    } else if (this.#selectedWalls.size > 0 || this.#wallSelectMode) {
      this.#selectedWalls.clear();
      this.#wallSelectMode = false;
    } else {
      this.#selected = null;
    }
    if (had) this.#host.changed();
    return had;
  }

  abandon(): void {
    this.#paint = null;
    this.#grab = null;
    this.#selectBox = null;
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
      // Not in the middle of a carry: the key means the piece(s) that are standing.
      if (this.defending || this.#grab !== null) return false;
      if (this.#selectedWalls.size > 0) {
        this.removeSelectedWalls();
        return true;
      }
      if (this.#selected === null) return false;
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

    for (const wall of this.selectedWalls) {
      highlights.push(this.#highlight(wall, 'selected'));
    }

    let selectionBox: SelectionBoxMark | null = null;
    if (this.#selectBox !== null) {
      selectionBox = {
        minX: Math.min(this.#selectBox.startX, this.#selectBox.endX),
        maxX: Math.max(this.#selectBox.startX, this.#selectBox.endX),
        minZ: Math.min(this.#selectBox.startZ, this.#selectBox.endZ),
        maxZ: Math.max(this.#selectBox.startZ, this.#selectBox.endZ),
      };
    }

    if (this.#piece === null && grab === null && this.#selectBox === null && this.#hover !== null) {
      const under = this.#ownStructureAt(this.#hover);
      if (under !== null && under.id !== this.#selected && !this.#selectedWalls.has(under.id)) {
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
      selectionBox,
      showGrid: !this.defending,
    };
  }

  // -------------------------------------------------------------------------

  #isWall(structure: StructureView): boolean {
    return this.#host.data.structure(structure.type)?.category === 'wall';
  }

  #ownWallTileMap(): Map<string, StructureView> {
    const { session, island } = this.#host;
    const local = session.localPlayer;
    const byTile = new Map<string, StructureView>();
    for (const s of session.sim.world.structures) {
      if (s.island !== island.id || s.owner !== local) continue;
      if (!this.#isWall(s)) continue;
      byTile.set(`${s.tile.tx},${s.tile.ty}`, s);
    }
    return byTile;
  }

  #finishSelectBox(box: DragBox, dragged: boolean, ground: GroundPoint | null): void {
    const dx = Math.abs(box.endX - box.startX);
    const dz = Math.abs(box.endZ - box.startZ);
    const isDrag = dragged || dx > 0.35 || dz > 0.35;
    if (!isDrag) {
      if (ground === null) return;
      const under = this.#ownStructureAt(ground);
      if (under === null || !this.#isWall(under)) {
        if (!box.additive) this.#selectedWalls.clear();
        return;
      }
      // Promote existing single-selected wall into the multi-selection when Shift-clicking another wall.
      const prev = this.selected;
      if (prev !== null && this.#isWall(prev)) {
        this.#selectedWalls.add(prev.id);
        this.#selected = null;
      }
      if (this.#selectedWalls.has(under.id)) {
        this.#selectedWalls.delete(under.id);
      } else if (this.#selectedWalls.size < MAX_BULK_STRUCTURES) {
        this.#selectedWalls.add(under.id);
      }
      return;
    }

    const minX = Math.min(box.startX, box.endX) - 0.5;
    const maxX = Math.max(box.startX, box.endX) + 0.5;
    const minZ = Math.min(box.startZ, box.endZ) - 0.5;
    const maxZ = Math.max(box.startZ, box.endZ) + 0.5;

    const next = box.additive ? new Set(this.#selectedWalls) : new Set<EntityId>();
    if (box.additive) {
      const prev = this.selected;
      if (prev !== null && this.#isWall(prev)) next.add(prev.id);
    }

    const { session, island } = this.#host;
    const local = session.localPlayer;
    for (const s of session.sim.world.structures) {
      if (next.size >= MAX_BULK_STRUCTURES) break;
      if (s.island !== island.id || s.owner !== local) continue;
      if (!this.#isWall(s)) continue;
      const cx = s.tile.tx + 0.5;
      const cz = s.tile.ty + 0.5;
      if (cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ) {
        next.add(s.id);
      }
    }
    this.#selectedWalls = next;
    if (next.size > 0) this.#selected = null;
  }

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
