/**
 * Raid plans: which squad lands where, when, and what it goes for first.
 *
 * A plan is drafted from a handful of choices (`PlanChoices`): which side to
 * come from, how long the tanks lead, how quickly the squads follow one
 * another, what the main force aims at and how many squads are sent round
 * the back. The three difficulty levels differ only in how they make those
 * choices. A beginner guesses, a veteran reads the stronghold, and a master
 * tries several plans out in its head first.
 */
import type { DataIndex, UnitDef } from '@shattersky/data';
import { ANGLE_TURN, type Angle, type SquadStockView } from '@shattersky/protocol';
import { nextInt, type RngState } from '@shattersky/sim';
import {
  angleOf,
  dangerAlong,
  dangerAt,
  distanceTo,
  firstChoice,
  landingRadius,
  onRing,
  wallsAlong,
  wanted,
  type Point,
  type Scouted,
  type SeenStructure,
} from './scout.ts';

/** One squad's part in a plan. */
export interface PlannedLanding {
  /** Ticks after the assault opens. */
  readonly afterTicks: number;
  readonly unitType: string;
  readonly at: Point;
  /** The structure to go for first. Null lets the squad choose for itself. */
  readonly firstTarget: number | null;
}

/** A whole raid, squad by squad, in the order they land. */
export type RaidPlan = readonly PlannedLanding[];

/** The Paragon's part in a plan. What it does once it is down is a matter of tactics. */
export interface PlannedParagon {
  /** Ticks after the assault opens. */
  readonly afterTicks: number;
  readonly at: Point;
  /** `defenses` keeps it pointed at the nearest defense. `none` leaves it to itself. */
  readonly focus: 'defenses' | 'none';
}

/** What the main force is pointed at as it lands. */
export type Focus = 'none' | 'defenses' | 'core';

/** The choices a plan is drafted from. */
export interface PlanChoices {
  /** The side the main force lands on. */
  readonly mainAngle: Angle;
  /** Ticks the tanks land ahead of everyone else, to draw the defenses' fire. */
  readonly tankLeadTicks: number;
  /** Ticks between one landing and the next. */
  readonly cadenceTicks: number;
  readonly focus: Focus;
  /** Squads sent away from the main force, at buildings no defense covers. */
  readonly raiders: number;
  /** False lands the squads in whatever order they come to hand. */
  readonly inOrder: boolean;
  /** How far apart along the ring the squads of the main force land, in tiles. */
  readonly spacing: number;
  /**
   * When the Paragon comes down: `lead` ahead of everyone, to take the first
   * fire, or `follow` with the troops that come in behind the tanks.
   */
  readonly paragon: 'lead' | 'follow';
  /** What the Paragon is pointed at. */
  readonly paragonFocus: 'defenses' | 'none';
}

/**
 * The part a unit type plays in a landing, read from its data. A tank goes
 * in first and takes the fire. A breaker opens the walls for those behind
 * it. Melee and ranged squads are the main force. A looter keeps away from
 * the fight and goes for the stores.
 */
export type Part = 'tank' | 'breaker' | 'melee' | 'ranged' | 'healer' | 'looter';

/**
 * The hit points a squad needs for every point of capacity it takes to be
 * worth putting between the defenses and everyone else. A Cragback has 150
 * and a Colossus 108. A Thunder Manta has 84, a squad of Kindlings 80 and a
 * Vaulter 64.
 */
const TANK_HP_PER_CAPACITY = 100;

export function partOf(unit: UnitDef): Part {
  if (unit.attack === undefined) return 'healer';
  if (unit.seeks === 'resources') return 'looter';
  if (unit.seeks === 'walls') return 'breaker';
  // Whatever is heavy goes in first, even when it reaches a little way: a
  // Skywhale's breath carries two tiles, and it is still the one to take the
  // first bolts.
  const squadHp = (unit.levels[0]?.hp ?? 0) * unit.squadSize;
  if (squadHp >= TANK_HP_PER_CAPACITY * Math.max(1, unit.capacity)) return 'tank';
  return (unit.attack?.rangeMilli ?? 0) >= 2000 ? 'ranged' : 'melee';
}

/** True for the two parts that make up the main force. */
function fights(unit: UnitDef): boolean {
  const part = partOf(unit);
  return part === 'melee' || part === 'ranged';
}

/** True for a unit that a wall does not stop: it flies over, leaps it, or blinks or walks through. */
export function passesWalls(unit: UnitDef): boolean {
  if (unit.layer === 'air') return true;
  return unit.traits.some(
    (trait) =>
      trait.kind === 'leapsWalls' ||
      trait.kind === 'blinksThroughWalls' ||
      trait.kind === 'walksThroughWalls',
  );
}

/** The squads of an army one by one: tanks, breakers, melee, ranged, then looters. */
export function musterOrder(army: readonly SquadStockView[], index: DataIndex): UnitDef[] {
  const order: Part[] = ['tank', 'breaker', 'melee', 'ranged', 'healer', 'looter'];
  const squads: UnitDef[] = [];
  for (const part of order) {
    for (const stock of army) {
      const unit = index.unit(stock.unitType);
      if (unit === undefined || partOf(unit) !== part) continue;
      for (let i = 0; i < stock.count; i++) squads.push(unit);
    }
  }
  return squads;
}

/** The directions a bot considers landing from: `count` of them, evenly spaced. */
export function compass(count: number): Angle[] {
  const angles: Angle[] = [];
  for (let i = 0; i < count; i++) angles.push(Math.trunc((ANGLE_TURN * i) / count));
  return angles;
}

/**
 * How costly it looks to reach the Starheart from one side: the walk, the
 * walls in the way and the fire taken on the way in, as rough seconds.
 */
export function approachCost(scouted: Scouted, angle: Angle, unit: UnitDef): number {
  const from = onRing(scouted, angle, landingRadius(scouted));
  const goal = scouted.core ?? firstChoice(scouted, from, unit);
  if (goal === undefined) return 0;
  const to = { x: goal.cx, y: goal.cy };
  const speed = unit.speedMilliPerSec / 1000;
  const walk = distanceTo(goal, from) / speed;
  const squadDps =
    ((unit.levels[0]?.damage ?? 0) * unit.squadSize * 1000) / (unit.attack?.cooldownMs ?? 1000);
  const breaking = passesWalls(unit) ? 0 : wallsAlong(scouted, from, to) / Math.max(1, squadDps);
  // Fire taken is weighed against the squad's own hit points.
  const squadHp = (unit.levels[0]?.hp ?? 1) * unit.squadSize;
  const hurt = (dangerAlong(scouted, from, to, unit) / squadHp) * 10;
  return walk + breaking + hurt;
}

/**
 * How costly it looks to take half the stronghold from one side: for the
 * nearer half of the buildings that count, the walk to each, the walls in the
 * way and the fire taken while knocking it down, as rough seconds. A side
 * that is cheap by this measure is one to win a Breach from, whether or not
 * the Starheart can be reached from it.
 */
export function sackCost(scouted: Scouted, angle: Angle, unit: UnitDef): number {
  const from = onRing(scouted, angle, landingRadius(scouted));
  const speed = unit.speedMilliPerSec / 1000;
  const squadDps =
    ((unit.levels[0]?.damage ?? 0) * unit.squadSize * 1000) / (unit.attack?.cooldownMs ?? 1000);
  const squadHp = (unit.levels[0]?.hp ?? 1) * unit.squadSize;
  const costs: number[] = [];
  for (const structure of scouted.structures) {
    if (!structure.def.countsForDestruction) continue;
    const to = { x: structure.cx, y: structure.cy };
    const walk = distanceTo(structure, from) / speed;
    const breaking = passesWalls(unit) ? 0 : wallsAlong(scouted, from, to) / Math.max(1, squadDps);
    // The fire taken for as long as it takes one squad to bring it down.
    const knock = structure.hp / Math.max(1, squadDps);
    const hurt = ((dangerAt(scouted, to, unit) * knock) / squadHp) * 10;
    costs.push(walk + breaking + hurt);
  }
  if (costs.length === 0) return 0;
  costs.sort((a, b) => a - b);
  const half = Math.ceil(costs.length / 2);
  let total = 0;
  for (let i = 0; i < half; i++) total += costs[i]!;
  return total / half;
}

/** The side that looks cheapest to attack from, out of `count` directions. */
export function bestApproach(scouted: Scouted, unit: UnitDef, count = 16): Angle {
  let best: Angle = 0;
  let bestCost = Infinity;
  for (const angle of compass(count)) {
    const cost = approachCost(scouted, angle, unit);
    if (cost < bestCost) {
      best = angle;
      bestCost = cost;
    }
  }
  return best;
}

/** Defenses in the order they threaten a squad that lands at a point: the nearest first. */
function defensesNear(scouted: Scouted, from: Point): SeenStructure[] {
  return [...scouted.defenses].sort(
    (a, b) => distanceTo(a, from) - distanceTo(b, from) || a.id - b.id,
  );
}

/** A structure with the spot on the ring nearest to it, and the fire a squad takes attacking it from there. */
interface Approached {
  readonly structure: SeenStructure;
  readonly at: Point;
  readonly danger: number;
}

function approached(scouted: Scouted, structure: SeenStructure, unit: UnitDef): Approached {
  const radius = landingRadius(scouted);
  const at = onRing(scouted, angleOf(scouted, { x: structure.cx, y: structure.cy }), radius);
  // Judged at the edge a squad would stand at to attack it.
  const stand = {
    x: structure.cx + ((at.x - structure.cx) * 2) / Math.max(1, distanceTo(structure, at) + 2),
    y: structure.cy + ((at.y - structure.cy) * 2) / Math.max(1, distanceTo(structure, at) + 2),
  };
  return { structure, at, danger: dangerAt(scouted, stand, unit) };
}

/**
 * Buildings that count for destruction and that no defense covers, each with
 * the spot on the ring nearest to it. The furthest from the main landing
 * come first, since those are the ones the main force is slowest to reach.
 */
function looseBuildings(scouted: Scouted, unit: UnitDef, mainAngle: Angle): Approached[] {
  const radius = landingRadius(scouted);
  const main = onRing(scouted, mainAngle, radius);
  return scouted.structures
    .filter((structure) => structure.def.countsForDestruction && structure.dps === 0)
    .map((structure) => approached(scouted, structure, unit))
    .filter((entry) => entry.danger === 0)
    .sort(
      (a, b) =>
        distanceTo(b.structure, main) - distanceTo(a.structure, main) ||
        a.structure.id - b.structure.id,
    );
}

/**
 * Where looters should come down: beside the collectors and stores that no
 * defense covers, the nearest to the edge first. When every one of them is
 * covered, beside the one that is covered least.
 */
function lootSpots(scouted: Scouted, unit: UnitDef): Approached[] {
  const spots = scouted.structures
    .filter((structure) => wanted(unit.seeks, structure.def))
    .map((structure) => approached(scouted, structure, unit))
    .sort(
      (a, b) =>
        a.danger - b.danger ||
        distanceTo(a.structure, a.at) - distanceTo(b.structure, b.at) ||
        a.structure.id - b.structure.id,
    );
  const safe = spots.filter((spot) => spot.danger === 0);
  return safe.length > 0 ? safe : spots.slice(0, 1);
}

/**
 * Drafts a plan from a set of choices. `rng` is only used when `inOrder` is
 * false. `paragonLeads` says that a Paragon lands ahead of the army, so the
 * troops hold back for it as they would for a tank.
 */
export function draftPlan(
  scouted: Scouted,
  army: readonly SquadStockView[],
  index: DataIndex,
  choices: PlanChoices,
  rng: RngState,
  paragonLeads = false,
): RaidPlan {
  const squads = musterOrder(army, index);
  if (!choices.inOrder) {
    for (let i = squads.length - 1; i > 0; i--) {
      const j = nextInt(rng, i + 1);
      const held = squads[i]!;
      squads[i] = squads[j]!;
      squads[j] = held;
    }
  }
  const radius = landingRadius(scouted);
  const plan: PlannedLanding[] = [];

  // Squads sent round the back come off the end of the melee and ranged
  // squads, so the tanks and the wall breakers always stay with the main force.
  const spare = squads.filter(fights);
  const sample = spare[0];
  const loose = sample === undefined ? [] : looseBuildings(scouted, sample, choices.mainAngle);
  const sent = Math.min(choices.raiders, loose.length, Math.max(0, spare.length - 1));
  const away = new Set<number>();
  for (let i = 0; i < sent; i++) {
    // The last of the melee squads first, then whatever is left.
    let pick = -1;
    for (let s = squads.length - 1; s >= 0; s--) {
      if (away.has(s) || !fights(squads[s]!)) continue;
      if (pick < 0) pick = s;
      if (partOf(squads[s]!) === 'melee') {
        pick = s;
        break;
      }
    }
    if (pick < 0) break;
    away.add(pick);
    const target = loose[i]!;
    plan.push({
      afterTicks: i * choices.cadenceTicks,
      unitType: squads[pick]!.id,
      at: target.at,
      firstTarget: target.structure.id,
    });
  }

  const main = onRing(scouted, choices.mainAngle, radius);
  const threats = defensesNear(scouted, main);
  // One step along the ring, as an angle.
  const step = Math.trunc((choices.spacing / radius) * (ANGLE_TURN / 6.283185307179586));
  // Looters keep out of the fight: a player who plans lands them by the
  // stores, once the main force has the defenses' attention.
  const looter = squads.find((unit) => partOf(unit) === 'looter');
  const stores = choices.inOrder && looter !== undefined ? lootSpots(scouted, looter) : [];
  let tanks = 0;
  let followers = 0;
  let looters = 0;
  let slot = 0;
  squads.forEach((unit, s) => {
    if (away.has(s)) return;
    const part = partOf(unit);
    if (part === 'looter' && stores.length > 0) {
      const spot = stores[looters % stores.length]!;
      const lead = tanks > 0 || paragonLeads ? choices.tankLeadTicks : 0;
      plan.push({
        afterTicks: lead + looters * choices.cadenceTicks,
        unitType: unit.id,
        at: spot.at,
        firstTarget: spot.structure.id,
      });
      looters += 1;
      return;
    }
    // Alternating left and right of the main spot: 0, +1, -1, +2, -2 and so on.
    const side = slot === 0 ? 0 : slot % 2 === 1 ? (slot + 1) / 2 : -slot / 2;
    slot += 1;
    const at = onRing(scouted, choices.mainAngle + side * step, radius);

    let firstTarget: number | null = null;
    if (choices.focus !== 'none') {
      if (part === 'tank') {
        // Each tank takes a defense of its own, the nearest first.
        firstTarget = threats.length === 0 ? null : threats[tanks % threats.length]!.id;
      } else if (part === 'breaker' || part === 'looter' || part === 'healer') {
        // Left to itself it goes for what it is good at.
        firstTarget = null;
      } else if (choices.focus === 'core') {
        firstTarget = scouted.core?.id ?? null;
      } else {
        firstTarget = defensesNear(scouted, at)[0]?.id ?? null;
      }
    }

    let afterTicks: number;
    if (!choices.inOrder) {
      afterTicks = (tanks + followers) * choices.cadenceTicks;
      followers += 1;
    } else if (part === 'tank') {
      afterTicks = tanks * choices.cadenceTicks;
      tanks += 1;
    } else {
      const lead = tanks > 0 || paragonLeads ? choices.tankLeadTicks : 0;
      afterTicks = lead + followers * choices.cadenceTicks;
      followers += 1;
    }
    plan.push({ afterTicks, unitType: unit.id, at, firstTarget });
  });

  return plan.sort((a, b) => a.afterTicks - b.afterTicks);
}

/**
 * The Paragon's landing for a set of choices. It comes down on the main
 * side, one step along the ring from the first squad, so that the two do not
 * land on top of each other.
 */
export function draftParagon(scouted: Scouted, choices: PlanChoices): PlannedParagon {
  const radius = landingRadius(scouted);
  const step = Math.trunc((1.5 / radius) * (ANGLE_TURN / 6.283185307179586));
  return {
    afterTicks: choices.paragon === 'follow' ? choices.tankLeadTicks : 0,
    at: onRing(scouted, choices.mainAngle - step, radius),
    focus: choices.paragonFocus,
  };
}
