/**
 * What the interface shows of the economy: prices, Wisps at work, upgrades and
 * Ascension, the army at home, and the skyship.
 *
 * Like the rest of the model this is plain data and arithmetic. Whether a
 * button is lit is never worked out here: the simulation is asked, with
 * `check`, and its answer is turned into a sentence.
 */
import type { DataIndex, ResourceAmounts, StructureDef, UnitDef } from '@shattersky/data';
import {
  TICK_RATE,
  ticksFromMs,
  type Command,
  type PlayerView,
  type RejectReason,
  type ResourcesView,
  type StructureView,
  type WorldView,
} from '@shattersky/protocol';
import { rejectionText } from '../game/tools/tool.ts';
import { clock, roman } from './format.ts';
import { signOf, type RoleSign } from './signs.ts';

/** Asks the simulation whether it would take a command right now. Null means yes. */
export type Check = (command: Command) => RejectReason | null;

// ---------------------------------------------------------------------------
// Prices and clocks
// ---------------------------------------------------------------------------

/** One part of what something costs. */
export interface PriceModel {
  readonly resource: keyof ResourcesView;
  readonly amount: number;
  /** False when the player does not hold that much. */
  readonly affordable: boolean;
}

export const RESOURCES = ['skystone', 'aether', 'starshards'] as const;

export const RESOURCE_NAMES: Record<keyof ResourcesView, string> = {
  skystone: 'Skystone',
  aether: 'Aether',
  starshards: 'Starshards',
};

/** Amounts of resources in words: "134 Skystone and 84 Aether". Empty when there are none. */
export function resourcesInWords(amounts: Partial<ResourcesView>): string {
  const parts = RESOURCES.filter((resource) => (amounts[resource] ?? 0) > 0).map((resource) => {
    const amount = amounts[resource] ?? 0;
    // Skystone and Aether are stuff. Starshards are counted.
    const name = resource === 'starshards' && amount === 1 ? 'Starshard' : RESOURCE_NAMES[resource];
    return `${amount} ${name}`;
  });
  const last = parts.pop();
  if (last === undefined) return '';
  return parts.length === 0 ? last : `${parts.join(', ')} and ${last}`;
}

/** What something costs, part by part, and whether the player can pay each part. */
export function priceOf(cost: ResourceAmounts, held: ResourcesView): PriceModel[] {
  const price: PriceModel[] = [];
  for (const resource of RESOURCES) {
    const amount = cost[resource] ?? 0;
    if (amount > 0) price.push({ resource, amount, affordable: held[resource] >= amount });
  }
  return price;
}

/** Whole seconds from now until a tick, rounded up. Zero for a tick that has passed. */
export function secondsUntil(world: WorldView, tick: number | null): number {
  return tick === null ? 0 : Math.ceil(Math.max(0, tick - world.tick) / TICK_RATE);
}

/** Whole seconds that so many ticks take, rounded up. */
export function secondsOfTicks(ticks: number): number {
  return Math.ceil(Math.max(0, ticks) / TICK_RATE);
}

/** Whole seconds in so many milliseconds, rounded up. */
export function secondsOfMs(milliseconds: number): number {
  return Math.ceil(milliseconds / 1000);
}

/** How far along something is, from 0 to 1, with `left` ticks to go out of `total`. */
export function progressOf(left: number, total: number): number {
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - left / total));
}

/**
 * True in a match played for Renown, where building costs resources and takes
 * a Wisp's time. In the Proving ground and the builder everything is free and
 * done at once.
 */
export function hasEconomy(world: WorldView): boolean {
  const mode = world.match.mode;
  return mode === 'duel' || mode === 'freeForAll' || mode === 'teams';
}

// ---------------------------------------------------------------------------
// The price on a drawer card
// ---------------------------------------------------------------------------

export interface PlaceCostModel {
  /** What one costs to place. Empty when it is free. */
  readonly price: readonly PriceModel[];
  /** Seconds one Wisp takes to build it. Zero when it stands at once. */
  readonly buildSeconds: number;
  /**
   * Why one cannot be placed anywhere just now, as a sentence: it cannot be
   * paid for, no Wisp is free, or the stronghold is under raid. Null when
   * only the spot is left to choose.
   */
  readonly blocked: string | null;
}

/** Refusals that are about the spot or the count, which the drawer already shows another way. */
const NOT_ABOUT_MEANS: readonly RejectReason[] = [
  'malformed',
  'tileOccupied',
  'outsideBuildArea',
  'locked',
  'limitReached',
];

export function placeCostOf(
  world: WorldView,
  player: PlayerView,
  def: StructureDef,
  check: Check,
): PlaceCostModel {
  const level = def.levels[0];
  const paid = hasEconomy(world) && level !== undefined;
  // Asked for a tile that is surely taken, the island's own middle. The
  // simulation looks at the means before it looks at the spot.
  const island = world.islands[player.id];
  const reason = check({
    type: 'placeStructure',
    structureType: def.id,
    tile: {
      tx: Math.floor((island?.sizeTiles ?? 0) / 2),
      ty: Math.floor((island?.sizeTiles ?? 0) / 2),
    },
    facing: 0,
  });
  return {
    price: paid ? priceOf(level.cost, player.resources) : [],
    buildSeconds: paid ? secondsOfMs(level.buildMs) : 0,
    blocked: reason === null || NOT_ABOUT_MEANS.includes(reason) ? null : rejectionText(reason),
  };
}

// ---------------------------------------------------------------------------
// Wisps at work
// ---------------------------------------------------------------------------

export interface WorkModel {
  readonly structure: number;
  readonly structureType: string;
  readonly name: string;
  /** What is happening there. A rebuild after a raid needs no Wisp. */
  readonly kind: 'building' | 'upgrading' | 'ascending' | 'rebuilding';
  readonly secondsLeft: number;
  /** How far along it is, from 0 to 1. */
  readonly progress: number;
}

/** How many ticks the work on a structure takes from start to finish. Zero when unknown. */
function workTicks(data: DataIndex, def: StructureDef, structure: StructureView): number {
  if (structure.state === 'building') return ticksFromMs(def.levels[0]?.buildMs ?? 0);
  if (structure.state === 'upgrading') {
    if (def.category === 'core') return ticksFromMs(data.tier(structure.level + 1)?.ascendMs ?? 0);
    return ticksFromMs(def.levels[structure.level]?.buildMs ?? 0);
  }
  return 0;
}

/** Everything of a Warden's that is being built, upgraded or rebuilt, soonest done first. */
export function worksOf(world: WorldView, data: DataIndex, player: number): WorkModel[] {
  const works: WorkModel[] = [];
  for (const structure of world.structures) {
    if (structure.owner !== player || structure.state === 'active') continue;
    if (structure.stateEndsTick === null) continue;
    const def = data.structure(structure.type);
    if (def === undefined) continue;
    const left = structure.stateEndsTick - world.tick;
    const total = workTicks(data, def, structure);
    works.push({
      structure: structure.id,
      structureType: structure.type,
      name: def.name,
      kind:
        structure.state === 'destroyed'
          ? 'rebuilding'
          : structure.state === 'upgrading' && def.category === 'core'
            ? 'ascending'
            : structure.state,
      secondsLeft: secondsOfTicks(left),
      // A rebuild's length is not in the state, so its bar stays empty.
      progress: total > 0 ? progressOf(left, total) : 0,
    });
  }
  return works.sort((a, b) => a.secondsLeft - b.secondsLeft || a.structure - b.structure);
}

// ---------------------------------------------------------------------------
// Upgrading and Ascension
// ---------------------------------------------------------------------------

export interface UpgradeModel {
  /** "Upgrade to level 2", or "Ascend to tier II" on the Starheart. */
  readonly label: string;
  readonly price: readonly PriceModel[];
  /** Seconds a Wisp takes over it. Zero when it is done at once. */
  readonly seconds: number;
  /** True when the game would take it right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
  /** What it brings, for Ascension. Empty for an ordinary upgrade. */
  readonly gains: readonly string[];
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What reaching a tier brings on top of the tier before it. */
function ascensionGains(data: DataIndex, tier: number): string[] {
  const next = data.tier(tier);
  const now = data.tier(tier - 1);
  if (next === undefined || now === undefined) return [];
  const gains: string[] = [];
  const army = next.armyCapacity - now.armyCapacity;
  if (army > 0) gains.push(`${army} more army capacity`);
  const buildings = next.structureLimit - now.structureLimit;
  if (buildings > 0) gains.push(`${plural(buildings, 'more building', 'more buildings')}`);
  const wisps = next.wisps - now.wisps;
  if (wisps > 0) gains.push(`${plural(wisps, 'more Wisp', 'more Wisps')}`);
  for (const unit of data.data.units) {
    if (unit.unlockTier === tier) gains.push(`the ${unit.name}`);
  }
  for (const structure of data.data.structures) {
    if (structure.unlockTier === tier) gains.push(`the ${structure.name}`);
  }
  return gains;
}

/**
 * The next level of a structure, or the next tier for a Starheart. Null when
 * there is nothing higher to reach, and while the structure is being built,
 * upgraded or rebuilt: then its clock is shown instead.
 */
export function upgradeOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  structure: StructureView,
  check: Check,
): UpgradeModel | null {
  const def = data.structure(structure.type);
  if (def === undefined || structure.state !== 'active') return null;
  const paid = hasEconomy(world);
  const core = def.category === 'core';

  let label: string;
  let cost: ResourceAmounts;
  let milliseconds: number;
  if (core) {
    const next = data.tier(player.tier + 1);
    if (next === undefined) return null;
    label = `Ascend to tier ${roman(next.tier)}`;
    cost = next.ascendCost;
    milliseconds = next.ascendMs;
  } else {
    const next = def.levels[structure.level];
    if (next === undefined) return null;
    label = `Upgrade to level ${structure.level + 1}`;
    cost = next.cost;
    milliseconds = next.buildMs;
  }

  const reason = check({ type: 'upgradeStructure', structure: structure.id });
  let blocked: string | null = null;
  if (reason === 'locked') blocked = `Needs Ascension tier ${roman(structure.level + 1)}.`;
  else if (reason !== null) blocked = rejectionText(reason);

  return {
    label,
    price: paid ? priceOf(cost, player.resources) : [],
    seconds: paid ? secondsOfMs(milliseconds) : 0,
    ready: reason === null,
    blocked,
    gains: core ? ascensionGains(data, player.tier + 1) : [],
  };
}

// ---------------------------------------------------------------------------
// The army at home
// ---------------------------------------------------------------------------

export interface TrainCardModel {
  readonly unitType: string;
  readonly name: string;
  readonly role: string;
  /** What the troop does, as the small sign on its picture. */
  readonly sign: RoleSign;
  /** How many units one squad holds, and how much army capacity it takes. */
  readonly squadSize: number;
  readonly capacity: number;
  /** A siege unit takes the siege slot, and none of the army's capacity. */
  readonly slot: 'army' | 'siege';
  /** The army capacity of the squad it can take along. Zero for a unit that carries none. */
  readonly carries: number;
  readonly price: readonly PriceModel[];
  readonly seconds: number;
  /** Squads of this kind standing ready to land. */
  readonly count: number;
  /** True when the game would take one more into training right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
  /** The tier that unlocks it, while the player's tier is lower. Null once it is unlocked. */
  readonly lockedUntilTier: number | null;
}

/** The troops one later tier unlocks. */
export interface LaterTierModel {
  readonly tier: number;
  readonly cards: readonly TrainCardModel[];
}

/**
 * True for a troop the army list shows as a whole card: one the Warden can
 * train at this tier, or one with squads standing ready whatever the tier.
 */
export function inReach(card: TrainCardModel): boolean {
  return card.lockedUntilTier === null || card.count > 0;
}

/**
 * The troops that are still out of reach, by the tier that unlocks them,
 * lowest tier first. The army list shows these small, under everything the
 * Warden can use now, so that they do not push the training out of sight.
 */
export function laterTiers(cards: readonly TrainCardModel[]): LaterTierModel[] {
  const tiers: { tier: number; cards: TrainCardModel[] }[] = [];
  for (const card of cards) {
    const tier = card.lockedUntilTier;
    if (tier === null || inReach(card)) continue;
    const row = tiers.find((entry) => entry.tier === tier);
    if (row === undefined) tiers.push({ tier, cards: [card] });
    else row.cards.push(card);
  }
  return tiers.sort((a, b) => a.tier - b.tier);
}

export interface QueuedSquadModel {
  readonly unitType: string;
  readonly name: string;
  readonly secondsLeft: number;
  /** From 0 to 1. Only the first in line is being trained, so the rest stay at 0. */
  readonly progress: number;
}

export interface HealingSquadsModel {
  readonly unitType: string;
  readonly name: string;
  readonly count: number;
  readonly secondsLeft: number;
}

export interface ArmyModel {
  readonly used: number;
  readonly capacity: number;
  readonly cards: readonly TrainCardModel[];
  /** The training queue, first in line first. */
  readonly queue: readonly QueuedSquadModel[];
  /** Survivors of the last raids, healing until they are ready again. */
  readonly healing: readonly HealingSquadsModel[];
  /** The siege unit's squad. Null while no siege unit stands ready and nothing waits for one. */
  readonly siege: SiegeModel | null;
}

/** Why no squad can be trained while no War Hall stands and works. */
export const NO_WAR_HALL = 'Squads are trained at a War Hall. Build one, or wait for yours.';

/**
 * Why a troop the Ascension tier has unlocked cannot be trained yet: a War
 * Hall trains only the troops of its level's tier and below.
 */
export function warHallTooLow(tier: number): string {
  return `Upgrade your War Hall to level ${tier} to train this troop.`;
}

/** Said when a Warden's army has no room at all: the Muster Field gives it its room. */
export const NO_MUSTER_FIELD =
  'An army gathers on a Muster Field, and yours has none standing. Build one, or wait for yours.';

/** Said when a Warden has no working Sky Dock to launch a raid from. */
export const NO_SKY_DOCK = 'Raids are launched from a Sky Dock. Build one, or wait for yours.';

export function buildArmy(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): ArmyModel {
  const paid = hasEconomy(world);
  const cards: TrainCardModel[] = data.data.units.map((def) => {
    const locked = def.unlockTier > player.tier;
    const reason = check({ type: 'trainSquad', unitType: def.id });
    return {
      unitType: def.id,
      name: def.name,
      role: def.role,
      sign: signOf(def),
      squadSize: def.squadSize,
      capacity: def.capacity,
      slot: def.slot,
      carries: carryRoomOf(def),
      price: paid ? priceOf(def.levels[0]?.cost ?? {}, player.resources) : [],
      seconds: paid ? secondsOfMs(def.trainMs) : 0,
      count: player.squads.find((stock) => stock.unitType === def.id)?.count ?? 0,
      ready: reason === null,
      blocked:
        reason === null
          ? null
          : locked
            ? `Unlocks at tier ${roman(def.unlockTier)}.`
            : reason === 'needsStructure'
              ? NO_WAR_HALL
              : reason === 'needsUpgrade'
                ? warHallTooLow(def.unlockTier)
                : // No room for any squad at all is a missing Muster Field, not a full army.
                  reason === 'armyFull' && player.armyCapacity === 0
                  ? NO_MUSTER_FIELD
                  : rejectionText(reason),
      lockedUntilTier: locked ? def.unlockTier : null,
    };
  });

  const queue: QueuedSquadModel[] = player.training.map((entry, i) => {
    const def = data.unit(entry.unitType);
    return {
      unitType: entry.unitType,
      name: def?.name ?? entry.unitType,
      secondsLeft: secondsOfTicks(entry.ticksLeft),
      progress: i === 0 ? progressOf(entry.ticksLeft, ticksFromMs(def?.trainMs ?? 0)) : 0,
    };
  });

  const healing: HealingSquadsModel[] = player.healing.map((entry) => ({
    unitType: entry.unitType,
    name: data.unit(entry.unitType)?.name ?? entry.unitType,
    count: entry.count,
    secondsLeft: secondsUntil(world, entry.readyTick),
  }));

  return {
    used: player.armyUsed,
    capacity: player.armyCapacity,
    cards,
    queue,
    healing,
    siege: siegeOf(data, player, check),
  };
}

// ---------------------------------------------------------------------------
// The siege unit and the squad it takes along
// ---------------------------------------------------------------------------

/** One kind of squad that could ride in the siege unit. */
export interface AboardCardModel {
  readonly unitType: string;
  readonly name: string;
  /** Squads of this kind in the army, ready to go aboard. */
  readonly ready: number;
  /** True when the game would take one aboard right now. */
  readonly canSend: boolean;
  /** Why not, as a sentence. Null when it can be sent. */
  readonly blocked: string | null;
}

/** Squads of one kind that ride in the siege unit. */
export interface AboardModel {
  readonly unitType: string;
  readonly name: string;
  readonly count: number;
}

export interface SiegeModel {
  /** The siege unit that carries, by its name. */
  readonly name: string;
  /** The squads aboard, in the order each kind was first sent. */
  readonly aboard: readonly AboardModel[];
  /**
   * The kinds of squad that stand ready and are small enough to ride. Empty
   * once every siege unit has its squad, and while none stands ready at home.
   */
  readonly cards: readonly AboardCardModel[];
  /** What is said under the cards: what to do next, or what stops every card alike. */
  readonly note: string | null;
}

/** The army capacity of the squad a unit type can carry. Zero for one that carries none. */
export function carryRoomOf(def: UnitDef | undefined): number {
  for (const trait of def?.traits ?? []) {
    if (trait.kind === 'carriesSquad') return trait.capacity;
  }
  return 0;
}

/** The squads aboard in words: "1 Kindling squad aboard", or "nothing aboard". */
export function aboardInWords(aboard: readonly AboardModel[]): string {
  if (aboard.length === 0) return 'nothing aboard';
  const parts = aboard.map(
    (entry) => `${entry.count} ${entry.name} ${entry.count === 1 ? 'squad' : 'squads'}`,
  );
  const last = parts.pop() ?? '';
  return `${parts.length === 0 ? last : `${parts.join(', ')} and ${last}`} aboard`;
}

/**
 * A siege unit at home and its squad: who is aboard, and which of the player's
 * squads could go. `host` is the Warden whose siege unit it is: the player, or
 * a partner of the player's. Never a rival: a rival must not be shown what
 * rides in a siege unit.
 */
export function siegeOf(
  data: DataIndex,
  player: PlayerView,
  check: Check,
  host: PlayerView = player,
): SiegeModel | null {
  const own = host.id === player.id;
  const whose = own ? 'your' : "your partner's";
  // The siege units that carry and stand ready at home, and the room of the largest.
  let carriers = 0;
  let room = 0;
  let name: string | null = null;
  for (const stock of host.squads) {
    const def = data.unit(stock.unitType);
    const carries = carryRoomOf(def);
    if (def === undefined || carries === 0 || stock.count === 0) continue;
    carriers += stock.count;
    room = Math.max(room, carries);
    name ??= def.name;
  }
  const aboard: AboardModel[] = [];
  let squads = 0;
  for (const stock of host.carried) {
    if (stock.count === 0) continue;
    squads += stock.count;
    const def = data.unit(stock.unitType);
    // Squads of one kind from two Wardens are told as one.
    const told = aboard.find((entry) => entry.unitType === stock.unitType);
    if (told === undefined) {
      aboard.push({
        unitType: stock.unitType,
        name: def?.name ?? stock.unitType,
        count: stock.count,
      });
    } else {
      aboard[aboard.indexOf(told)] = { ...told, count: told.count + stock.count };
    }
  }
  if (carriers === 0 && squads === 0) return null;
  // A squad whose siege unit did not come home waits for the next one.
  name ??= data.data.units.find((def) => carryRoomOf(def) > 0)?.name ?? 'siege unit';
  // A partner who is out on a raid has their siege units along: there is nothing to board.
  if (!own && host.raid !== null) {
    return { name, aboard, cards: [], note: 'It is out on a raid with your partner.' };
  }
  if (carriers === 0) {
    const waits = squads === 1 ? 'It waits' : 'They wait';
    return { name, aboard, cards: [], note: `${waits} for ${whose} next ${name}.` };
  }
  const comesOut = `It comes out to fight where the ${name} falls.`;
  if (squads >= carriers) return { name, aboard, cards: [], note: comesOut };

  const cards: AboardCardModel[] = [];
  for (const def of data.data.units) {
    // A siege unit never rides in another, and a squad must fit.
    if (def.slot === 'siege' || def.capacity > room) continue;
    const ready = player.squads.find((stock) => stock.unitType === def.id)?.count ?? 0;
    if (ready === 0) continue;
    const reason = check({ type: 'loadSquad', unitType: def.id, host: host.id });
    cards.push({
      unitType: def.id,
      name: def.name,
      ready,
      canSend: reason === null,
      blocked: reason === null ? null : rejectionText(reason),
    });
  }
  if (cards.length === 0) {
    return { name, aboard, cards, note: `Train a squad to send aboard. ${comesOut}` };
  }
  const first = cards[0]?.blocked ?? null;
  const shared = first !== null && cards.every((card) => card.blocked === first) ? first : null;
  return { name, aboard, cards, note: shared };
}

// ---------------------------------------------------------------------------
// The skyship
// ---------------------------------------------------------------------------

export interface LaunchModel {
  /** The seat of the rival the skyship would go to. */
  readonly target: number;
  /** True while the skyship is over this rival. The button then leads to the raid instead. */
  readonly raiding: boolean;
  /** True when a raid can start right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready, or already there. */
  readonly blocked: string | null;
  /**
   * True when the skyship would join a raid that a partner has under way
   * there: partners fly one raid together, and share what it takes.
   */
  readonly joins: boolean;
}

/** Said of every other rival while the skyship is over one of them. */
export const SKYSHIP_OUT = 'Your skyship is out. It raids one stronghold at a time.';

/** Said when the skyship would go out empty, by a Warden with no Paragon. */
export const NO_SQUAD_TO_RAID = 'Train a squad at the War Hall first.';

/** Said when the skyship would go out empty while the Warden's Paragon is fallen. */
export const NOBODY_TO_RAID = 'Train a squad at the War Hall first, or wait for your Paragon.';

/**
 * Said when every squad that stands ready only mends, and the Warden has no
 * Paragon to send: such a raid is over the moment its assault begins.
 */
export const NO_FIGHTER_TO_RAID =
  'Your squads only mend. Train a squad that fights first: without one the raid is over at once.';

/** The same while the Warden's Paragon is fallen. */
export const NO_FIGHTER_YET =
  'Your squads only mend. Train a squad that fights first, or wait for your Paragon.';

export function buildLaunch(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  target: number,
  check: Check,
): LaunchModel {
  const out =
    player.raid === null ? undefined : world.raids.find((raid) => raid.id === player.raid);
  // A raid on the target that someone of the player's own team already flies.
  const joins = world.raids.some(
    (raid) =>
      raid.defender === target &&
      raid.phase !== 'ended' &&
      !raid.attackers.includes(player.id) &&
      raid.attackers.some((seat) => world.players[seat]?.team === player.team),
  );
  if (out !== undefined) {
    return out.defender === target
      ? { target, raiding: true, ready: false, blocked: null, joins: false }
      : { target, raiding: false, ready: false, blocked: SKYSHIP_OUT, joins };
  }
  const reason = check({ type: 'startRaid', target });
  let blocked: string | null = null;
  if (reason === 'truce') {
    const left = clock(secondsUntil(world, world.match.phaseEndsTick));
    blocked = `Founding is a truce. Raids open in ${left}.`;
  } else if (reason === 'onCooldown') {
    blocked = `Your skyship is ready again in ${clock(secondsUntil(world, player.skyshipReadyTick))}.`;
  } else if (reason === 'targetShielded') {
    const shield = world.players[target]?.shieldEndsTick ?? null;
    blocked = `That stronghold is behind its Aegis shield for ${clock(secondsUntil(world, shield))}.`;
  } else if (reason === 'needsStructure') {
    blocked = NO_SKY_DOCK;
  } else if (reason !== null) {
    blocked = rejectionText(reason);
  } else {
    // The game would let the skyship go out empty, or with nobody aboard who can
    // fight. There is nothing to gain by it: such a raid is over as its assault begins.
    const ready = player.squads.filter((stock) => stock.count > 0);
    const fighters = ready.some((stock) => data.unit(stock.unitType)?.attack !== undefined);
    const paragon =
      player.paragon === null ? 'none' : player.paragon.revivesTick !== null ? 'fallen' : 'ready';
    if (ready.length === 0) {
      if (paragon === 'none') blocked = NO_SQUAD_TO_RAID;
      else if (paragon === 'fallen') blocked = NOBODY_TO_RAID;
    } else if (!fighters && !joins) {
      // In a raid that a partner already flies, a healer has the partner's troops to tend.
      if (paragon === 'none') blocked = NO_FIGHTER_TO_RAID;
      else if (paragon === 'fallen') blocked = NO_FIGHTER_YET;
    }
  }
  return { target, raiding: false, ready: blocked === null, blocked, joins };
}
