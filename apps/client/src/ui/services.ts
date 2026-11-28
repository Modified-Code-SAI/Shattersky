/**
 * What the interface shows of the buildings that do a job for their Warden,
 * and of the traps: preparing Invocations at the Invocation Forge, research at
 * the Research Spire, the squads inside the Garrison Hall, and re-arming traps
 * that have gone off.
 *
 * As in `economy.ts`, whether a button is lit is never worked out here: the
 * simulation is asked, with `check`, and its answer is turned into a sentence.
 *
 * Only the player's own seat is ever read, and a partner's for the squads the
 * player may send to their Garrison Hall. A rival's hall is closed to a
 * scout, so nothing here takes a rival's `garrison`.
 */
import type { DataIndex, ResourceAmounts, StructureDef } from '@shattersky/data';
import {
  ticksFromMs,
  type PlayerView,
  type RejectReason,
  type StructureView,
  type WorldView,
} from '@shattersky/protocol';
import { rejectionText } from '../game/tools/tool.ts';
import {
  RESOURCES,
  hasEconomy,
  priceOf,
  progressOf,
  secondsOfMs,
  secondsOfTicks,
  type Check,
  type PriceModel,
} from './economy.ts';
import { roman } from './format.ts';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * True for one of the player's buildings that stands, whether at work or
 * being upgraded. Its panel is shown then. One that is still being built, or
 * lies in ruins, has only its clock to show.
 */
function stands(structure: StructureView): boolean {
  return structure.state === 'active' || structure.state === 'upgrading';
}

/** What to say when a building's job waits because the building is not at work. */
function notAtWork(def: StructureDef | undefined): string {
  return `The ${def?.name ?? 'building'} is not at work just now. It carries on when it is.`;
}

/** The first of the player's buildings with a role, standing or not. */
function buildingWith(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  role: NonNullable<StructureDef['role']>,
): StructureDef | undefined {
  for (const structure of world.structures) {
    if (structure.owner !== player.id) continue;
    const def = data.structure(structure.type);
    if (def?.role === role) return def;
  }
  return data.data.structures.find((def) => def.role === role);
}

// ---------------------------------------------------------------------------
// Traps that have gone off
// ---------------------------------------------------------------------------

export interface RearmModel {
  /** Traps that have gone off and wait to be re-armed. */
  readonly sprung: number;
  /**
   * How many of them the player can pay for now. One press re-arms these and
   * leaves the rest for later.
   */
  readonly payable: number;
  /**
   * What one press costs: the traps that can be paid for, or all of them when
   * none can. Empty where re-arming is free.
   */
  readonly price: readonly PriceModel[];
  /** True when the game would re-arm at least one right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
}

/** True for a trap of the player's that has gone off and waits to be re-armed. */
export function isSprung(data: DataIndex, player: number, structure: StructureView): boolean {
  return (
    structure.owner === player &&
    structure.state === 'destroyed' &&
    data.structure(structure.type)?.trap !== undefined
  );
}

/** The player's traps that have gone off. Null when none has. */
export function rearmOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): RearmModel | null {
  const paid = hasEconomy(world);
  const left = { ...player.resources };
  const some = { skystone: 0, aether: 0, starshards: 0 };
  const all = { skystone: 0, aether: 0, starshards: 0 };
  let sprung = 0;
  let payable = 0;
  // In id order, as the game re-arms them: one that cannot be paid for is
  // passed over, and a cheaper one after it is still re-armed.
  for (const structure of world.structures) {
    if (!isSprung(data, player.id, structure)) continue;
    const cost = data.structure(structure.type)?.trap?.rearmCost ?? {};
    sprung += 1;
    for (const resource of RESOURCES) all[resource] += cost[resource] ?? 0;
    if (paid && !RESOURCES.every((resource) => left[resource] >= (cost[resource] ?? 0))) continue;
    payable += 1;
    for (const resource of RESOURCES) {
      left[resource] -= cost[resource] ?? 0;
      some[resource] += cost[resource] ?? 0;
    }
  }
  if (sprung === 0) return null;

  const reason = check({ type: 'rearmTraps' });
  let blocked: string | null = null;
  if (reason === 'underRaid') blocked = 'Traps are re-armed once the raid on you is over.';
  else if (reason !== null) blocked = rejectionText(reason);
  return {
    sprung,
    payable,
    price: paid ? priceOf(payable > 0 ? some : all, player.resources) : [],
    ready: reason === null,
    blocked,
  };
}

// ---------------------------------------------------------------------------
// The Invocation Forge
// ---------------------------------------------------------------------------

export interface InvocationCardModel {
  readonly invocation: string;
  readonly name: string;
  /** What preparing one costs. Empty where it is free. */
  readonly price: readonly PriceModel[];
  /** Seconds the Forge takes over one. */
  readonly seconds: number;
  /** How many are prepared and ready to cast on a raid. */
  readonly count: number;
  /** True when the game would take one more into the Forge's queue right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
  /** The tier that unlocks it, while the player's tier is lower. Null once it is unlocked. */
  readonly lockedUntilTier: number | null;
}

export interface QueuedInvocationModel {
  readonly invocation: string;
  readonly name: string;
  readonly secondsLeft: number;
  /** From 0 to 1. Only the first in line is being prepared, so the rest stay at 0. */
  readonly progress: number;
}

export interface ForgeModel {
  /** Invocations the Warden carries: the ones ready to cast, and the ones in the queue. */
  readonly carried: number;
  /** How many the Forge lets them carry. Zero while no Forge is at work. */
  readonly slots: number;
  readonly cards: readonly InvocationCardModel[];
  /** The Forge's queue, first in line first. */
  readonly queue: readonly QueuedInvocationModel[];
}

/** How many Invocations the player's Forge lets them carry: the most of any Forge at work. */
function forgeSlots(world: WorldView, data: DataIndex, player: PlayerView): number {
  let slots = 0;
  for (const structure of world.structures) {
    if (structure.owner !== player.id || structure.state !== 'active') continue;
    const def = data.structure(structure.type);
    if (def?.role !== 'preparesInvocations') continue;
    slots = Math.max(slots, def.levels[structure.level - 1]?.invocationSlots ?? 0);
  }
  return slots;
}

export function forgeOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): ForgeModel {
  const paid = hasEconomy(world);
  const forge = buildingWith(world, data, player, 'preparesInvocations');
  const cards: InvocationCardModel[] = data.data.invocations.map((def) => {
    const locked = def.unlockTier > player.tier;
    const reason = check({ type: 'prepareInvocation', invocation: def.id });
    let blocked: string | null = null;
    if (locked) blocked = `Unlocks at tier ${roman(def.unlockTier)}.`;
    else if (reason === 'needsStructure') blocked = notAtWork(forge);
    else if (reason !== null) blocked = rejectionText(reason);
    return {
      invocation: def.id,
      name: def.name,
      price: paid ? priceOf(def.cost, player.resources) : [],
      seconds: paid ? secondsOfMs(def.prepareMs) : 0,
      count: player.invocations.find((stock) => stock.invocation === def.id)?.count ?? 0,
      ready: reason === null,
      blocked,
      lockedUntilTier: locked ? def.unlockTier : null,
    };
  });

  const queue: QueuedInvocationModel[] = player.preparing.map((entry, i) => {
    const def = data.invocation(entry.invocation);
    return {
      invocation: entry.invocation,
      name: def?.name ?? entry.invocation,
      secondsLeft: secondsOfTicks(entry.ticksLeft),
      progress: i === 0 ? progressOf(entry.ticksLeft, ticksFromMs(def?.prepareMs ?? 0)) : 0,
    };
  });

  let carried = player.preparing.length;
  for (const stock of player.invocations) carried += stock.count;
  return { carried, slots: forgeSlots(world, data, player), cards, queue };
}

// ---------------------------------------------------------------------------
// The Research Spire
// ---------------------------------------------------------------------------

export interface ResearchCardModel {
  /** The id of the unit type or the Invocation. */
  readonly subject: string;
  readonly name: string;
  readonly kind: 'unit' | 'invocation';
  /** The level it is at now. */
  readonly level: number;
  /** The highest level the game has numbers for. */
  readonly highest: number;
  /** What researching its next level costs. Empty when there is none, or where it is free. */
  readonly price: readonly PriceModel[];
  readonly seconds: number;
  /** True when the game would start on its next level right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
}

export interface ResearchModel {
  /** Everything the player's tier has unlocked: unit types first, then Invocations. */
  readonly cards: readonly ResearchCardModel[];
  /** What the Spire is working on. Null when it is idle. */
  readonly current: {
    readonly subject: string;
    readonly name: string;
    readonly level: number;
    readonly secondsLeft: number;
    readonly progress: number;
  } | null;
  /** True when nothing on offer has a higher level to reach in this build of the game. */
  readonly nothingHigher: boolean;
}

/** One level of research: what it costs and how long it takes. */
interface Step {
  readonly cost: ResourceAmounts;
  readonly milliseconds: number;
}

/** The step up to a level of a unit type or an Invocation. Undefined when the game has none. */
function stepTo(data: DataIndex, subject: string, level: number): Step | undefined {
  const unit = data.unit(subject);
  if (unit !== undefined) {
    const numbers = unit.levels[level - 1];
    if (numbers?.researchCost === undefined) return undefined;
    return { cost: numbers.researchCost, milliseconds: numbers.researchMs ?? 0 };
  }
  // An Invocation's first upgrade is its level 2.
  const upgrade = data.invocation(subject)?.upgrades?.[level - 2];
  if (upgrade === undefined) return undefined;
  return { cost: upgrade.researchCost, milliseconds: upgrade.researchMs };
}

/** The level a Warden has researched something to. Anything not researched is at level 1. */
export function researchedLevel(player: PlayerView, subject: string): number {
  return player.research.find((entry) => entry.subject === subject)?.level ?? 1;
}

/** Why the game would not start a piece of research, as a sentence. */
function researchRefusal(
  reason: RejectReason,
  next: number,
  spire: StructureDef | undefined,
): string {
  if (reason === 'limitReached') return 'At its highest level.';
  // Levels run no higher than the Warden's tier.
  if (reason === 'locked') return `Level ${next} needs Ascension tier ${roman(next)}.`;
  if (reason === 'needsStructure') return notAtWork(spire);
  return rejectionText(reason);
}

export function researchOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): ResearchModel {
  const paid = hasEconomy(world);
  const spire = buildingWith(world, data, player, 'researches');
  const subjects = [
    ...data.data.units.map((def) => ({ def, kind: 'unit' as const, highest: def.levels.length })),
    ...data.data.invocations.map((def) => ({
      def,
      kind: 'invocation' as const,
      highest: 1 + (def.upgrades?.length ?? 0),
    })),
  ].filter((subject) => subject.def.unlockTier <= player.tier);

  const cards: ResearchCardModel[] = subjects.map(({ def, kind, highest }) => {
    const level = researchedLevel(player, def.id);
    const step = stepTo(data, def.id, level + 1);
    const reason = check({ type: 'startResearch', subject: def.id });
    return {
      subject: def.id,
      name: def.name,
      kind,
      level,
      highest,
      price: paid && step !== undefined ? priceOf(step.cost, player.resources) : [],
      seconds: paid && step !== undefined ? secondsOfMs(step.milliseconds) : 0,
      ready: reason === null,
      blocked: reason === null ? null : researchRefusal(reason, level + 1, spire),
    };
  });

  const now = player.researching;
  const total =
    now === null ? 0 : ticksFromMs(stepTo(data, now.subject, now.level)?.milliseconds ?? 0);
  return {
    cards,
    current:
      now === null
        ? null
        : {
            subject: now.subject,
            name: (data.unit(now.subject) ?? data.invocation(now.subject))?.name ?? now.subject,
            level: now.level,
            secondsLeft: secondsOfTicks(now.ticksLeft),
            progress: progressOf(now.ticksLeft, total),
          },
    nothingHigher: cards.every((card) => card.level >= card.highest),
  };
}

// ---------------------------------------------------------------------------
// The Garrison Hall
// ---------------------------------------------------------------------------

export interface GarrisonCardModel {
  readonly unitType: string;
  readonly name: string;
  /** How much of the hall's room one squad takes. */
  readonly capacity: number;
  /** Squads of this kind in the army, ready to be sent in. */
  readonly ready: number;
  /** Squads of this kind inside the hall. */
  readonly inside: number;
  /** True when the game would take one more inside right now. */
  readonly canSend: boolean;
  /** Why not, as a sentence. Null when it can be sent. */
  readonly blocked: string | null;
}

export interface GarrisonModel {
  /** The room the squads inside take, and the room there is. */
  readonly used: number;
  readonly capacity: number;
  /** Every unit type that can stand in a garrison and that the player's tier has unlocked. */
  readonly cards: readonly GarrisonCardModel[];
}

/** What a squad needs before it can go in, said once for all of them. */
export const NO_SQUAD_FOR_GARRISON =
  'No squad of that kind is ready. Train one at the War Hall, then send it in.';

/** The player's own Garrison Hall: who is inside, and who could go in. */
export function garrisonOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): GarrisonModel {
  let capacity = 0;
  for (const structure of world.structures) {
    if (structure.owner !== player.id || !stands(structure)) continue;
    const def = data.structure(structure.type);
    if (def?.role !== 'holdsGarrison') continue;
    capacity += def.levels[structure.level - 1]?.garrisonCapacity ?? 0;
  }
  let used = 0;
  for (const stock of player.garrison) {
    used += stock.count * (data.unit(stock.unitType)?.capacity ?? 0);
  }
  const hall = buildingWith(world, data, player, 'holdsGarrison');

  const cards: GarrisonCardModel[] = [];
  for (const def of data.data.units) {
    // Siege units wait at the Sky Dock, not here.
    if (def.slot === 'siege') continue;
    let inside = 0;
    for (const stock of player.garrison) {
      if (stock.unitType === def.id) inside += stock.count;
    }
    if (def.unlockTier > player.tier && inside === 0) continue;
    const reason = check({ type: 'garrisonSquad', unitType: def.id, host: player.id });
    let blocked: string | null = null;
    if (reason === 'noSquadReady') blocked = NO_SQUAD_FOR_GARRISON;
    else if (reason === 'underRaid') blocked = 'Nothing goes in while you are under raid.';
    else if (reason === 'needsStructure') blocked = notAtWork(hall);
    else if (reason !== null) blocked = rejectionText(reason);
    cards.push({
      unitType: def.id,
      name: def.name,
      capacity: def.capacity,
      ready: player.squads.find((stock) => stock.unitType === def.id)?.count ?? 0,
      inside,
      canSend: reason === null,
      blocked,
    });
  }
  return { used, capacity, cards };
}

/** One kind of squad the player has ready and could send to a partner's hall. */
export interface SendCardModel {
  readonly unitType: string;
  readonly name: string;
  /** How much of the hall's room one squad takes. */
  readonly capacity: number;
  /** Squads of this kind in the player's army, ready to be sent. */
  readonly ready: number;
  /** True when the game would take one more inside right now. */
  readonly canSend: boolean;
  /** Why not, as a sentence. Null when it can be sent. */
  readonly blocked: string | null;
}

/** A partner's Garrison Hall, as the player sees it: its room, and who could go in. */
export interface PartnerHallModel {
  /** The hall by its name. */
  readonly name: string;
  /** The room the squads inside take, and the room there is. */
  readonly used: number;
  readonly capacity: number;
  /** Squads inside that the player sent, of every kind together. */
  readonly yours: number;
  /** The kinds of squad the player has ready. Empty while none is. */
  readonly cards: readonly SendCardModel[];
  /** What is said under the cards: what to do next, or what stops every card alike. */
  readonly note: string | null;
}

/** Said when the player has no squad to send to a partner's hall. */
export const NO_SQUAD_FOR_PARTNER =
  "Train a squad to send in. It stays to defend your partner's stronghold.";

/**
 * A partner's Garrison Hall: how full it is, and which of the player's ready
 * squads could go in. Null while the partner has no hall that stands. Only
 * ever built for a partner of the player's: a rival's hall is closed.
 */
export function partnerHallOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  partner: PlayerView,
  check: Check,
): PartnerHallModel | null {
  let capacity = 0;
  let name: string | null = null;
  for (const structure of world.structures) {
    if (structure.owner !== partner.id || !stands(structure)) continue;
    const def = data.structure(structure.type);
    if (def?.role !== 'holdsGarrison') continue;
    capacity += def.levels[structure.level - 1]?.garrisonCapacity ?? 0;
    name ??= def.name;
  }
  if (capacity === 0 || name === null) return null;
  let used = 0;
  let yours = 0;
  for (const stock of partner.garrison) {
    used += stock.count * (data.unit(stock.unitType)?.capacity ?? 0);
    if (stock.owner === player.id) yours += stock.count;
  }

  const cards: SendCardModel[] = [];
  for (const def of data.data.units) {
    // Siege units wait at the Sky Dock, not in a hall.
    if (def.slot === 'siege') continue;
    const ready = player.squads.find((stock) => stock.unitType === def.id)?.count ?? 0;
    if (ready === 0) continue;
    const reason = check({ type: 'garrisonSquad', unitType: def.id, host: partner.id });
    let blocked: string | null = null;
    if (reason === 'underRaid') blocked = 'Nothing goes in while your partner is under raid.';
    else if (reason === 'garrisonFull') blocked = `Your partner's ${name} has no room for it.`;
    else if (reason !== null) blocked = rejectionText(reason);
    cards.push({
      unitType: def.id,
      name: def.name,
      capacity: def.capacity,
      ready,
      canSend: reason === null,
      blocked,
    });
  }
  if (cards.length === 0) return { name, used, capacity, yours, cards, note: NO_SQUAD_FOR_PARTNER };
  const first = cards[0]?.blocked ?? null;
  const shared = first !== null && cards.every((card) => card.blocked === first) ? first : null;
  return { name, used, capacity, yours, cards, note: shared };
}

// ---------------------------------------------------------------------------
// What the Forge and the Spire are busy with
// ---------------------------------------------------------------------------

/** One line for the list of work under way: something being made that is not a building. */
export interface MakingModel {
  readonly kind: 'preparing' | 'researching';
  /** "Preparing Starstrike", or "Researching Kindling level 2". */
  readonly label: string;
  readonly secondsLeft: number;
}

/** What the player's Forge and Spire are working on now. */
export function makingOf(data: DataIndex, player: PlayerView): MakingModel[] {
  const making: MakingModel[] = [];
  const first = player.preparing[0];
  if (first !== undefined) {
    const name = data.invocation(first.invocation)?.name ?? first.invocation;
    const more = player.preparing.length - 1;
    making.push({
      kind: 'preparing',
      label: `Preparing ${name}${more > 0 ? `, and ${more} more` : ''}`,
      secondsLeft: secondsOfTicks(first.ticksLeft),
    });
  }
  const research = player.researching;
  if (research !== null) {
    const name =
      (data.unit(research.subject) ?? data.invocation(research.subject))?.name ?? research.subject;
    making.push({
      kind: 'researching',
      label: `Researching ${name} level ${research.level}`,
      secondsLeft: secondsOfTicks(research.ticksLeft),
    });
  }
  return making;
}

// ---------------------------------------------------------------------------
// The panel of a selected building
// ---------------------------------------------------------------------------

/** What the selected building does for its Warden. Each is null unless it is that building. */
export interface ServiceModels {
  readonly forge: ForgeModel | null;
  readonly research: ResearchModel | null;
  readonly garrison: GarrisonModel | null;
}

export const NO_SERVICE: ServiceModels = { forge: null, research: null, garrison: null };

/**
 * The panel that goes with a selected building of the player's: the Forge's
 * Invocations, the Spire's research or the hall's garrison. Nothing for any
 * other building, nor for one that is still being built or lies in ruins.
 */
export function serviceOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  structure: StructureView,
  check: Check,
): ServiceModels {
  if (structure.owner !== player.id || !stands(structure)) return NO_SERVICE;
  const role = data.structure(structure.type)?.role;
  if (role === 'preparesInvocations') {
    return { ...NO_SERVICE, forge: forgeOf(world, data, player, check) };
  }
  if (role === 'researches') {
    return { ...NO_SERVICE, research: researchOf(world, data, player, check) };
  }
  if (role === 'holdsGarrison') {
    return { ...NO_SERVICE, garrison: garrisonOf(world, data, player, check) };
  }
  return NO_SERVICE;
}

/** "2 traps have gone off", for the panel and the log. */
export function sprungInWords(count: number): string {
  return `${plural(count, 'trap has', 'traps have')} gone off`;
}
