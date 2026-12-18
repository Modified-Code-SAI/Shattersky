/**
 * Tactics: what a bot does while a raid is on, besides landing its squads.
 *
 * A raider lands its Paragon, points it at the defenses, uses its powers and
 * casts its Invocations. A defender uses the three Warden powers and the
 * powers of its own Paragon. Both look at the same readable state a player's
 * screen is drawn from, and both follow rules a player would recognise: a
 * blast goes where it does the most harm, a heal goes where the most troops
 * are hurt, and a structure is warded when it is about to fall.
 *
 * Each rule is chosen by the `behaviour` of the power in the game data, so a
 * power with new numbers needs nothing here, and a power with a new behaviour
 * is left unused until it gets a rule.
 */
import type { AbilityDef, DataIndex, InvocationDef, ResourceAmounts } from '@shattersky/data';
import {
  ANGLE_TURN,
  FIXED_ONE,
  TICK_RATE,
  ticksFromMs,
  type Angle,
  type Command,
  type Fixed,
  type PlayerView,
  type ProjectileView,
  type UnitView,
  type WorldEventView,
  type WorldView,
  type ZoneView,
} from '@shattersky/protocol';
import { fx, nextInt, type RngState } from '@shattersky/sim';
import type { PlannedParagon } from './plan.ts';
import {
  covers,
  distance,
  distanceTo,
  scout,
  toTiles,
  toVec,
  type Point,
  type Scouted,
  type SeenStructure,
} from './scout.ts';

/** How often a skilled bot looks the fight over, in ticks: four times a second. */
const SKILLED_EVERY = 5;
/** A beginner looks every two seconds. */
const UNSKILLED_EVERY = 40;

function param(def: AbilityDef, key: string): number {
  return def.params[key] ?? 0;
}

function tilesOf(milli: number | undefined): number {
  return (milli ?? 0) / 1000;
}

function at(unit: UnitView): Point {
  return { x: toTiles(unit.pos.x), y: toTiles(unit.pos.y) };
}

/** True when a unit is on its feet and can be told to do something. */
function upright(unit: UnitView): boolean {
  return (
    unit.hp > 0 && unit.state !== 'falling' && unit.state !== 'airborne' && unit.state !== 'stunned'
  );
}

/** True when a unit can still be hit or healed. */
function inTheFight(unit: UnitView): boolean {
  return unit.hp > 0 && unit.state !== 'falling';
}

/**
 * The unit of a group with the most of the group within a radius of it, and
 * how many that is. Ties go to the one first in the list.
 */
function densest(
  units: readonly UnitView[],
  radius: number,
): { spot: Point; count: number } | undefined {
  let best: { spot: Point; count: number } | undefined;
  for (const centre of units) {
    let count = 0;
    for (const unit of units) {
      if (distance(at(centre), at(unit)) <= radius) count += 1;
    }
    if (count > (best?.count ?? 0)) best = { spot: at(centre), count };
  }
  return best;
}

/** How far inside the rim an Invocation is cast at the most, in tiles. */
const INSIDE_RIM = 0.5;

/**
 * A spot to cast at, kept on the island: one past the rim, or too near it, is
 * pulled in towards the middle. A troop can stand or fly a little past the
 * rim, and the game refuses an Invocation cast off the island.
 */
export function onTheIsland(scouted: Scouted, spot: Point): Point {
  const most = Math.max(0, scouted.rimRadius - INSIDE_RIM);
  const dx = spot.x - scouted.centre.x;
  const dy = spot.y - scouted.centre.y;
  const out = Math.sqrt(dx * dx + dy * dy);
  if (out <= most) return spot;
  return { x: scouted.centre.x + (dx * most) / out, y: scouted.centre.y + (dy * most) / out };
}

/** The way from one point to another, as an `Angle`. */
function angleFrom(from: Point, to: Point): Angle {
  const angle = fx.atan2(
    Math.round((to.y - from.y) * FIXED_ONE) as Fixed,
    Math.round((to.x - from.x) * FIXED_ONE) as Fixed,
  );
  return ((Math.trunc(angle) % ANGLE_TURN) + ANGLE_TURN) % ANGLE_TURN;
}

/** True for a unit that a push of this strength throws, as a knockback weighs it. */
function thrownBy(index: DataIndex, unit: UnitView, push: number): boolean {
  const def = unit.kind === 'paragon' ? index.paragon(unit.type) : index.unit(unit.type);
  if (def === undefined) return false;
  let resist = 0;
  for (const trait of def.traits) {
    if (trait.kind === 'knockbackResist') resist = Math.min(1000, trait.permille);
  }
  const speed = Math.trunc((push * (1000 - resist)) / (Math.max(1, def.mass) * 1000));
  return speed > 0 && speed >= index.data.rules.physics.knockbackMinMilliPerSec;
}

function paragonOf(world: WorldView, player: PlayerView): UnitView | undefined {
  const id = player.paragon?.unit ?? null;
  return id === null ? undefined : world.units.find((unit) => unit.id === id);
}

function canPay(player: PlayerView, cost: ResourceAmounts, spent: ResourceAmounts = {}): boolean {
  return (
    player.resources.skystone - (spent.skystone ?? 0) >= (cost.skystone ?? 0) &&
    player.resources.aether - (spent.aether ?? 0) >= (cost.aether ?? 0) &&
    player.resources.starshards - (spent.starshards ?? 0) >= (cost.starshards ?? 0)
  );
}

/** The distance from a point to the nearest point of a line from `a` to `b`. */
function distanceToLine(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const along =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return distance(point, { x: a.x + dx * along, y: a.y + dy * along });
}

// ---------------------------------------------------------------------------
// Where a raider's blast does the most harm
// ---------------------------------------------------------------------------

/** A blast a raider can aim: a Starstrike, a boulder, a shockwave. */
interface Blast {
  readonly radius: number;
  readonly damage: number;
  /** What it does to walls, in thousandths of its damage. */
  readonly wallPermille: number;
  /**
   * The line the raiders mean to walk. Walls on it are worth breaking, and
   * walls anywhere else are not. Null for a blast that is not for walls.
   */
  readonly way: { readonly from: Point; readonly to: Point } | null;
}

/** How much a hit on a structure is worth to a raider, for each point of damage. */
function worthOfHit(structure: SeenStructure, blast: Blast): number {
  if (structure.def.category === 'wall') {
    if (blast.way === null) return 0;
    const centre = { x: structure.cx, y: structure.cy };
    return distanceToLine(centre, blast.way.from, blast.way.to) <= 1.5 ? 1 : 0;
  }
  if (structure.dps > 0) return 2;
  return structure.def.countsForDestruction ? 1 : 0;
}

/** The harm a blast would do at a spot: damage dealt, weighed by what it lands on. */
function harmAt(scouted: Scouted, guards: readonly UnitView[], spot: Point, blast: Blast): number {
  let total = 0;
  for (const structure of scouted.structures) {
    if (distanceTo(structure, spot) > blast.radius) continue;
    const wall = structure.def.category === 'wall';
    const dealt = Math.min(
      structure.hp,
      wall ? (blast.damage * blast.wallPermille) / 1000 : blast.damage,
    );
    const worth = worthOfHit(structure, blast);
    total += dealt * worth;
    // Bringing a building down is worth more than wounding it.
    if (!wall && dealt >= structure.hp) total += 100 * worth;
  }
  for (const guard of guards) {
    if (distance(at(guard), spot) <= blast.radius + 0.4) total += Math.min(guard.hp, blast.damage);
  }
  return total;
}

/**
 * The spots worth aiming a blast at: the middle of every structure, and the
 * point half way between any two buildings near enough to be caught together.
 */
function blastSpots(scouted: Scouted, radius: number): Point[] {
  const spots: Point[] = scouted.structures.map((structure) => ({
    x: structure.cx,
    y: structure.cy,
  }));
  const buildings = scouted.structures.filter((structure) => structure.def.category !== 'wall');
  for (let i = 0; i < buildings.length; i++) {
    for (let j = i + 1; j < buildings.length; j++) {
      const a = buildings[i]!;
      const b = buildings[j]!;
      if (distance({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }) > 2 * radius + 4) continue;
      spots.push({ x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 });
    }
  }
  return spots;
}

interface Aim {
  readonly spot: Point;
  readonly harm: number;
}

/**
 * True when a fallen building lies within reach of a spot, for Isolde Wren's
 * Hurl to lift: not a wall, and not a trap that has gone off. A little short
 * of the reach, so that the simulation never refuses it.
 */
function wreckageWithin(
  world: WorldView,
  index: DataIndex,
  island: number,
  here: Point,
  reach: number,
): boolean {
  const near = Math.max(0, reach - 0.05);
  for (const structure of world.structures) {
    if (structure.island !== island || structure.state !== 'destroyed' || structure.hidden) {
      continue;
    }
    const def = index.structure(structure.type);
    if (def === undefined || def.category === 'wall' || def.category === 'trap') continue;
    const turned = structure.facing === 1 || structure.facing === 3;
    const x0 = structure.tile.tx;
    const y0 = structure.tile.ty;
    const x1 = x0 + (turned ? def.footprint.h : def.footprint.w);
    const y1 = y0 + (turned ? def.footprint.w : def.footprint.h);
    const dx = Math.max(x0 - here.x, 0, here.x - x1);
    const dy = Math.max(y0 - here.y, 0, here.y - y1);
    if (dx * dx + dy * dy <= near * near) return true;
  }
  return false;
}

/** The best spot for a blast, out of those `allowed` lets through. */
function bestAim(
  scouted: Scouted,
  guards: readonly UnitView[],
  blast: Blast,
  allowed: (spot: Point) => boolean = () => true,
): Aim | undefined {
  let best: Aim | undefined;
  for (const spot of blastSpots(scouted, blast.radius)) {
    if (!allowed(spot)) continue;
    const harm = harmAt(scouted, guards, spot, blast);
    if (harm > (best?.harm ?? 0)) best = { spot, harm };
  }
  return best;
}

// ---------------------------------------------------------------------------
// The raider
// ---------------------------------------------------------------------------

/**
 * The Invocations a bot knows how to cast, by the rule each follows. One it
 * does not know stays out of its kit: a slot it would never use is a slot
 * wasted.
 */
export const CAST_BY_BOTS: readonly string[] = [
  'starstrike',
  'mendingLight',
  'tremor',
  'stasis',
  'battleHymn',
  'lightstep',
  'veil',
  'gust',
];

/** The Invocations a bot casts on the stronghold, by rule: one of these goes in every kit. */
export const STRIKES: readonly string[] = ['starstrike', 'tremor'];

/** The Invocations a bot casts to help its troops, by rule: one of these goes in every kit. */
export const AIDS: readonly string[] = [
  'mendingLight',
  'battleHymn',
  'lightstep',
  'stasis',
  'veil',
  'gust',
];

/**
 * Fallback aids used only if none of `AIDS` are unlocked. Now empty because
 * reworked Battle Hymn, Lightstep and Gust belong to the full `AIDS` rotation.
 */
export const LESSER_AIDS: readonly string[] = [];

/** True for an Invocation the raiding bot can cast. */
export function castByBots(def: AbilityDef): boolean {
  return CAST_BY_BOTS.includes(def.behaviour);
}

/**
 * The Invocations a raiding bot brings at a tier: one strike and one aid, of
 * those its tier has unlocked, so that its slots go two by two. Balance runs
 * showed two of a kind are worth more than one of each of four, since two
 * strikes on one knot of defenses destroy it where one often does not.
 * `choice` picks the pair: the strike follows it fastest, then the aid. A
 * lesser aid comes only when no other aid is in the game. Any Invocation the
 * bots can cast that is none of these comes along too.
 */
export function invocationsToBring(
  invocations: readonly InvocationDef[],
  tier: number,
  choice: number,
): InvocationDef[] {
  const known = invocations.filter((def) => def.unlockTier <= tier && castByBots(def));
  const strikes = known.filter((def) => STRIKES.includes(def.behaviour));
  const better = known.filter((def) => AIDS.includes(def.behaviour));
  const aids =
    better.length > 0 ? better : known.filter((def) => LESSER_AIDS.includes(def.behaviour));
  const at = (n: number, length: number): number => ((n % length) + length) % length;
  const strike = strikes.length === 0 ? null : strikes[at(choice, strikes.length)]!;
  const aid =
    aids.length === 0
      ? null
      : aids[at(Math.trunc(choice / Math.max(1, strikes.length)), aids.length)]!;
  return known.filter(
    (def) =>
      def === strike ||
      def === aid ||
      (!STRIKES.includes(def.behaviour) &&
        !AIDS.includes(def.behaviour) &&
        !LESSER_AIDS.includes(def.behaviour)),
  );
}

/**
 * Active friendly zones on `island` matching a combo setup ability
 * (`'gravityWell'` for Singularity, `'staticField'` for Arc Overload).
 */
export function findActiveComboZones(
  world: WorldView,
  island: number,
  team: number,
  ability: 'gravityWell' | 'staticField',
): ZoneView[] {
  return world.zones.filter(
    (zone) =>
      zone.island === island &&
      zone.ability === ability &&
      world.tick < zone.endTick &&
      world.players[zone.owner]?.team === team,
  );
}

/**
 * Picks an optimal Starstrike aim point overlapping an active friendly
 * `Gravity Well` zone to detonate the Singularity combo, preferring spots that
 * also catch enemy defenses, structures, or guards.
 */
export function findGravityWellStarstrikeSpot(
  world: WorldView,
  island: number,
  player: PlayerView,
  scouted: Scouted,
  guards: readonly UnitView[],
  def: InvocationDef,
): Point | null {
  const wells = findActiveComboZones(world, island, player.team, 'gravityWell');
  if (wells.length === 0) return null;

  const strikeRadius = tilesOf(def.radiusMilli);
  const fallTicks = Math.max(1, ticksFromMs(param(def, 'fallMs')));
  const blast: Blast = {
    radius: strikeRadius,
    damage: param(def, 'damage'),
    wallPermille: 1000,
    way: null,
  };

  let best: { spot: Point; score: number } | undefined;
  for (const well of wells) {
    if (world.tick - well.startTick > 50) continue;
    const centre: Point = { x: toTiles(well.at.x), y: toTiles(well.at.y) };
    const wellRadius = toTiles(well.radius);
    const maxOverlap = Math.max(0.5, wellRadius + strikeRadius - 0.25);

    const candidates: Point[] = [centre];
    for (const structure of scouted.structures) {
      if (structure.def.category === 'wall') continue;
      const pos: Point = { x: structure.cx, y: structure.cy };
      if (distance(centre, pos) <= maxOverlap) {
        candidates.push(pos);
        candidates.push({ x: (centre.x + pos.x) / 2, y: (centre.y + pos.y) / 2 });
      }
    }
    for (const guard of guards) {
      const pos = at(guard);
      if (distance(centre, pos) <= maxOverlap) candidates.push(pos);
    }

    const timingBonus = world.tick + fallTicks - well.startTick <= 50 ? 120 : 0;
    for (const rawSpot of candidates) {
      const spot = onTheIsland(scouted, rawSpot);
      if (distance(spot, centre) > maxOverlap + 0.05) continue;
      const coreOverlapBonus = distance(spot, centre) <= wellRadius ? 250 : 120;
      const score = harmAt(scouted, guards, spot, blast) + coreOverlapBonus + timingBonus;
      if (score > (best?.score ?? -Infinity)) {
        best = { spot, score };
      }
    }
  }
  return best?.spot ?? null;
}

/**
 * Picks a `Lightning Dash` target that streaks into or across an active
 * friendly `Static Field` zone to trigger the Arc Overload chain-stun combo.
 */
export function findStaticFieldDashTarget(
  world: WorldView,
  island: number,
  player: PlayerView,
  unit: UnitView,
  scouted: Scouted,
  guards: readonly UnitView[],
  power: AbilityDef,
): Point | null {
  const fields = findActiveComboZones(world, island, player.team, 'staticField');
  if (fields.length === 0) return null;

  const here = at(unit);
  const range = tilesOf(power.rangeMilli);
  const dashWidth = Math.max(0.8, tilesOf(power.radiusMilli));

  let best: { spot: Point; score: number } | undefined;
  for (const field of fields) {
    const centre: Point = { x: toTiles(field.at.x), y: toTiles(field.at.y) };
    const fieldRadius = toTiles(field.radius);
    if (distance(here, centre) > range + fieldRadius) continue;

    const candidates: Point[] = [];
    if (distance(here, centre) >= 1.0 && distance(here, centre) <= range) {
      candidates.push(centre);
    }
    for (const guard of guards) {
      const pos = at(guard);
      if (distance(pos, centre) <= fieldRadius + 1.5 && distance(here, pos) <= range) {
        if (distance(here, pos) >= 0.75) candidates.push(pos);
      }
    }
    for (const structure of scouted.structures) {
      if (structure.def.category === 'wall') continue;
      const pos: Point = { x: structure.cx, y: structure.cy };
      if (distance(pos, centre) <= fieldRadius + 1.5 && distance(here, pos) <= range) {
        if (distance(here, pos) >= 0.75) candidates.push(pos);
      }
    }
    // When Vessa is standing right on her own Static Field, dash across the zone
    // toward the nearest defense or enemy guard so the line triggers Arc Overload.
    if (candidates.length === 0) {
      const anchor =
        guards[0] !== undefined
          ? at(guards[0])
          : scouted.defenses[0] !== undefined
            ? { x: scouted.defenses[0].cx, y: scouted.defenses[0].cy }
            : scouted.core !== undefined
              ? { x: scouted.core.cx, y: scouted.core.cy }
              : { x: centre.x + 2.5, y: centre.y };
      const dx = anchor.x - here.x;
      const dy = anchor.y - here.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      const step = Math.min(range, Math.max(2.0, fieldRadius));
      const target =
        len > 0.1
          ? { x: here.x + (dx * step) / len, y: here.y + (dy * step) / len }
          : { x: here.x + step, y: here.y };
      candidates.push(target);
    }

    for (const rawSpot of candidates) {
      const spot = onTheIsland(scouted, rawSpot);
      const dashDist = distance(here, spot);
      if (dashDist < 0.75 || dashDist > range + 0.05) continue;
      // Verify the dash path passes through or lands inside the Static Field.
      if (distanceToLine(centre, here, spot) > fieldRadius + 0.25) continue;

      let score = 200;
      if (distance(spot, centre) <= fieldRadius) score += 100;
      for (const guard of guards) {
        if (distanceToLine(at(guard), here, spot) <= dashWidth + 0.5) {
          score += 180;
        }
      }
      for (const structure of scouted.structures) {
        if (structure.def.category === 'wall') continue;
        if (distanceToLine({ x: structure.cx, y: structure.cy }, here, spot) <= dashWidth + 1.2) {
          score += structure.dps > 0 ? 140 : 60;
        }
      }
      if (score > (best?.score ?? -Infinity)) {
        best = { spot, score };
      }
    }
  }
  return best?.spot ?? null;
}

export interface RaidTacticsOptions {
  readonly seat: number;
  readonly index: DataIndex;
  /**
   * A skilled bot aims its blasts, holds its heal until troops are hurt and
   * steers its Paragon. An unskilled one uses whatever is ready on whatever
   * is in front of it.
   */
  readonly skilled: boolean;
  /** Only an unskilled bot rolls dice. */
  readonly rng: RngState;
  /**
   * Enables Elemental Ability Combo follow-ups (`Gravity Well` + `Starstrike`,
   * `Static Field` + `Lightning Dash`). Defaults to `skilled`.
   */
  readonly comboFocus?: boolean;
}

export interface RaidTactics {
  /**
   * Call once on every tick of the assault. `sinceOpen` is how many ticks ago
   * the assault opened. `paragon` says when and where the Paragon lands, or
   * is null when it stays at home.
   */
  act(
    world: WorldView,
    island: number,
    sinceOpen: number,
    paragon: PlannedParagon | null,
  ): Command[];
}

/** The tactics of one seat's raid. Make a new one for each raid. */
export function createRaidTactics(options: RaidTacticsOptions): RaidTactics {
  const { seat, index, skilled, rng } = options;
  const comboAware = options.comboFocus ?? skilled;
  const every = skilled ? SKILLED_EVERY : UNSKILLED_EVERY;
  let landingSent = false;
  /** The defense the Paragon was last pointed at. */
  let ordered: number | null = null;
  /** The Paragon is in the middle of a power until this tick. */
  let busyUntil = 0;
  /** No Invocation before this tick, so that the last one is seen to land first. */
  let nextCast = 0;

  /** The raid's own units on the island: the squads and the Paragon. */
  const troopsOn = (world: WorldView, island: number): UnitView[] =>
    world.units.filter((unit) => unit.island === island && unit.owner === seat && inTheFight(unit));

  /** Units that guard the island: a Paragon at home, a defending squad. */
  const guardsOn = (world: WorldView, island: number, team: number): UnitView[] =>
    world.units.filter(
      (unit) =>
        unit.island === island && world.players[unit.owner]?.team !== team && inTheFight(unit),
    );

  const usePowers = (
    world: WorldView,
    player: PlayerView,
    unit: UnitView,
    scouted: Scouted,
    guards: readonly UnitView[],
  ): Command | undefined => {
    const def = index.paragon(unit.type);
    const view = player.paragon;
    if (def === undefined || view === null) return undefined;
    const here = at(unit);
    const goal =
      scouted.structures.find((structure) => structure.id === (ordered ?? unit.target)) ??
      scouted.core;
    // The ultimate first, then the others in the order of their slots.
    for (const slot of [2, 0, 1] as const) {
      const power = def.powers[slot];
      if (power === undefined || power.unlockTier > player.tier) continue;
      if (world.tick < (view.powerReadyTicks[slot] ?? 0) || !canPay(player, power.cost)) continue;
      const use = (spot: Point | null): Command => {
        // A Tempest Run keeps the Paragon busy until its last leap.
        const run =
          power.behaviour === 'tempestRun'
            ? param(power, 'strikes') * ticksFromMs(param(power, 'everyMs'))
            : 0;
        busyUntil = world.tick + 2 + ticksFromMs(power.windupMs ?? 0) + run;
        return {
          type: 'useParagonPower',
          slot,
          at: spot === null ? null : toVec(spot),
          target: null,
        };
      };
      switch (power.behaviour) {
        case 'boulderHurl':
        case 'wreckageHurl':
        case 'skyfall': {
          // A Hurl needs wreckage near enough to lift.
          if (
            power.behaviour === 'wreckageHurl' &&
            !wreckageWithin(world, index, unit.island, here, tilesOf(param(power, 'reachMilli')))
          ) {
            break;
          }
          const range = tilesOf(power.rangeMilli);
          const blast: Blast = {
            radius: tilesOf(power.radiusMilli),
            damage: param(power, 'damage'),
            wallPermille: param(power, 'wallDamagePermille'),
            way: goal === undefined ? null : { from: here, to: { x: goal.cx, y: goal.cy } },
          };
          const inRange = (spot: Point): boolean => distance(here, spot) <= range;
          if (!skilled) {
            // At whatever it is walking to, as soon as that is in range.
            if (goal !== undefined && inRange({ x: goal.cx, y: goal.cy })) {
              return use({ x: goal.cx, y: goal.cy });
            }
            break;
          }
          const aim = bestAim(scouted, guards, blast, inRange);
          // Worth a throw: most of its damage on a defense, or a way through a
          // wall. A Skyfall, which costs Starshards, is kept for twice its damage.
          const enough = power.behaviour === 'skyfall' ? 2 : 1.5;
          if (aim !== undefined && aim.harm >= blast.damage * enough) return use(aim.spot);
          break;
        }
        case 'groundSlam': {
          const blast: Blast = {
            radius: tilesOf(power.radiusMilli),
            damage: param(power, 'damage'),
            wallPermille: 1000,
            way: null,
          };
          const harm = harmAt(scouted, guards, here, blast);
          // Two buildings at least, or a defense and something else.
          if (harm >= blast.damage * (skilled ? 3 : 1)) return use(null);
          break;
        }
        case 'titanform': {
          // Kept for the fight: when a defense is close.
          const near = scouted.defenses.some((defense) => distanceTo(defense, here) <= 5);
          if (near || (scouted.defenses.length === 0 && scouted.structures.length > 0)) {
            return use(null);
          }
          break;
        }
        case 'lightningDash': {
          // Combo follow-up: streak through an active friendly Static Field to trigger Arc Overload.
          if (comboAware) {
            const comboSpot = findStaticFieldDashTarget(
              world,
              unit.island,
              player,
              unit,
              scouted,
              guards,
              power,
            );
            if (comboSpot !== null) return use(comboSpot);
          }
          // Across the open ground to whatever it is walking to, when that is
          // a good way off and still in range.
          if (goal === undefined) break;
          const way = distanceTo(goal, here);
          if (way < 3 || way > tilesOf(power.rangeMilli)) break;
          return use({ x: goal.cx, y: goal.cy });
        }
        case 'staticField': {
          // It costs nothing, so as soon as a defense is near enough to slow.
          const radius = tilesOf(power.radiusMilli);
          if (scouted.defenses.some((defense) => distanceTo(defense, here) <= radius)) {
            return use(null);
          }
          break;
        }
        case 'gravityWell': {
          // Over its own troops and the island's where the defenses reach them:
          // the shots at its troops come down in the middle, and the island's
          // troops are drawn together.
          const range = tilesOf(power.rangeMilli);
          const radius = tilesOf(power.radiusMilli);
          const all = [
            ...troopsOn(world, unit.island).filter((troop) => troop.id !== unit.id),
            ...guards,
          ];
          const covered = (spot: Point): boolean =>
            scouted.defenses.some((defense) => distanceTo(defense, spot) <= defense.range);
          let best: { spot: Point; count: number } | undefined;
          for (const centre of all) {
            const spot = at(centre);
            if (distance(here, spot) > range || !covered(spot)) continue;
            let count = 0;
            for (const other of all) if (distance(spot, at(other)) <= radius) count += 1;
            if (count > (best?.count ?? 0)) best = { spot, count };
          }
          if (best !== undefined && best.count >= (skilled ? 3 : 1)) return use(best.spot);
          break;
        }
        case 'hardlightWall': {
          // Round its own troops where a defense outside the ring reaches
          // them: the ring stops that defense's shots at them.
          const range = tilesOf(power.rangeMilli);
          const radius = tilesOf(power.radiusMilli);
          const troops = troopsOn(world, unit.island);
          const shotAt = (spot: Point): boolean =>
            scouted.defenses.some((defense) => {
              const far = distanceTo(defense, spot);
              return far <= defense.range && far > radius;
            });
          let best: { spot: Point; count: number } | undefined;
          for (const centre of troops) {
            const spot = at(centre);
            if (distance(here, spot) > range || !shotAt(spot)) continue;
            let count = 0;
            for (const other of troops) if (distance(spot, at(other)) <= radius) count += 1;
            if (count > (best?.count ?? 0)) best = { spot, count };
          }
          if (best !== undefined && best.count >= (skilled ? 3 : 1)) return use(best.spot);
          break;
        }
        case 'radiance': {
          // When the troops round it, the Paragon too, are hurt enough to be worth it.
          const radius = tilesOf(power.radiusMilli);
          const heal = param(power, 'heal');
          let hurt = 0;
          for (const troop of troopsOn(world, unit.island)) {
            if (distance(here, at(troop)) > radius) continue;
            hurt += Math.min(troop.maxHp - troop.hp, heal);
          }
          if (hurt >= (skilled ? heal * 2 : 1)) return use(null);
          break;
        }
        case 'dawnbreak': {
          // In the thick of the fight: its troops round it, and a defense near
          // enough to dazzle.
          const radius = tilesOf(power.radiusMilli);
          const near = scouted.defenses.some((defense) => distanceTo(defense, here) <= radius);
          const round = troopsOn(world, unit.island).filter(
            (troop) => distance(here, at(troop)) <= radius,
          ).length;
          if (near && round >= (skilled ? 3 : 1)) return use(null);
          break;
        }
        case 'tempestRun': {
          // When there is plenty in its reach to strike.
          const reach = tilesOf(param(power, 'reachMilli'));
          const marks =
            scouted.structures.filter(
              (structure) =>
                structure.def.category !== 'wall' && distanceTo(structure, here) <= reach,
            ).length + guards.filter((guard) => distance(here, at(guard)) <= reach).length;
          if (marks >= (skilled ? param(power, 'strikes') / 2 : 1)) return use(null);
          break;
        }
        default:
          break;
      }
    }
    return undefined;
  };

  const tryComboInvocation = (
    world: WorldView,
    player: PlayerView,
    scouted: Scouted,
    guards: readonly UnitView[],
  ): Command | undefined => {
    if (!comboAware) return undefined;
    for (const stock of player.invocations) {
      if (stock.count < 1) continue;
      const def = index.invocation(stock.invocation);
      if (def === undefined || def.unlockTier > player.tier || def.behaviour !== 'starstrike') {
        continue;
      }
      const comboSpot = findGravityWellStarstrikeSpot(
        world,
        scouted.island,
        player,
        scouted,
        guards,
        def,
      );
      if (comboSpot === null) continue;
      const wait = ticksFromMs(param(def, 'fallMs')) + 2 * SKILLED_EVERY;
      nextCast = world.tick + wait;
      return {
        type: 'castInvocation',
        invocation: def.id,
        at: toVec(onTheIsland(scouted, comboSpot)),
        direction: null,
      };
    }
    return undefined;
  };

  const castInvocation = (
    world: WorldView,
    player: PlayerView,
    scouted: Scouted,
    troops: readonly UnitView[],
    guards: readonly UnitView[],
  ): Command | undefined => {
    const comboCast = tryComboInvocation(world, player, scouted, guards);
    if (comboCast !== undefined) return comboCast;
    for (const stock of player.invocations) {
      if (stock.count < 1) continue;
      const def = index.invocation(stock.invocation);
      if (def === undefined || def.unlockTier > player.tier) continue;
      const cast = (spot: Point, wait: number, direction: Angle | null = null): Command => {
        nextCast = world.tick + wait;
        return {
          type: 'castInvocation',
          invocation: def.id,
          at: toVec(onTheIsland(scouted, spot)),
          direction,
        };
      };
      switch (def.behaviour) {
        case 'starstrike': {
          const blast: Blast = {
            radius: tilesOf(def.radiusMilli),
            damage: param(def, 'damage'),
            wallPermille: 1000,
            way: null,
          };
          const wait = ticksFromMs(param(def, 'fallMs')) + 2 * every;
          if (!skilled) {
            // On any building at all, at some point in the first half minute.
            if (scouted.structures.length === 0 || nextInt(rng, 15) !== 0) break;
            const any = scouted.structures[nextInt(rng, scouted.structures.length)]!;
            return cast({ x: any.cx, y: any.cy }, wait);
          }
          const aim = bestAim(scouted, guards, blast);
          // Its whole damage on a defense, or on two other buildings.
          if (aim !== undefined && aim.harm >= blast.damage * 2) return cast(aim.spot, wait);
          break;
        }
        case 'mendingLight': {
          const radius = tilesOf(def.radiusMilli);
          const most = param(def, 'healPerSecond') * ((def.durationMs ?? 0) / 1000);
          let whole = 0;
          for (const unit of troops) whole += unit.maxHp;
          let best: { spot: Point; hurt: number; count: number } | undefined;
          for (const centre of troops) {
            let hurt = 0;
            let count = 0;
            for (const unit of troops) {
              if (distance(at(centre), at(unit)) > radius) continue;
              count += 1;
              hurt += Math.min(unit.maxHp - unit.hp, most);
            }
            if (hurt > (best?.hurt ?? 0)) best = { spot: at(centre), hurt, count };
          }
          if (best === undefined) break;
          // A beginner heals the first scratch. A veteran waits for a real wound
          // on a group worth healing.
          const enough = skilled ? Math.min(300, whole * 0.15) : 1;
          if (best.hurt >= enough && (best.count >= 3 || !skilled)) {
            return cast(best.spot, ticksFromMs(def.durationMs ?? 0));
          }
          break;
        }
        case 'tremor': {
          // A share off what every building in reach has left, and more off
          // walls: best on a knot of defenses before the troops get there, and
          // worth less on one that has been shaken already.
          const radius = tilesOf(def.radiusMilli);
          const share = param(def, 'sharePermille');
          let best: { spot: Point; harm: number; defenses: number; counted: number } | undefined;
          for (const spot of blastSpots(scouted, radius)) {
            let harm = 0;
            let defenses = 0;
            let counted = 0;
            for (const structure of scouted.structures) {
              if (structure.def.category === 'wall') continue;
              if (distanceTo(structure, spot) > radius) continue;
              const worth = structure.dps > 0 ? 2 : structure.def.countsForDestruction ? 1 : 0;
              harm += ((structure.hp * share) / 1000) * worth;
              if (structure.dps > 0) defenses += 1;
              if (worth > 0) counted += 1;
            }
            if (harm > (best?.harm ?? 0)) best = { spot, harm, defenses, counted };
          }
          if (best === undefined) break;
          if (!skilled) {
            // Wherever it does the most, at some point in the first half minute.
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, 2 * every);
          }
          // Two defenses, or a defense and two more buildings that count.
          if (best.defenses >= 2 || (best.defenses >= 1 && best.counted >= 3)) {
            return cast(best.spot, 2 * every);
          }
          break;
        }
        case 'stasis': {
          // Holds the defenses that are shooting at the troops now.
          const radius = tilesOf(def.radiusMilli);
          const firing = scouted.defenses.filter((defense) =>
            troops.some((unit) => {
              const type = index.unit(unit.type);
              return type !== undefined && inTheFight(unit) && covers(defense, at(unit), type);
            }),
          );
          if (firing.length === 0) break;
          const spots: Point[] = firing.map((defense) => ({ x: defense.cx, y: defense.cy }));
          for (let i = 0; i < firing.length; i++) {
            for (let j = i + 1; j < firing.length; j++) {
              const a = firing[i]!;
              const b = firing[j]!;
              spots.push({ x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 });
            }
          }
          let best: { spot: Point; held: number; dps: number } | undefined;
          for (const spot of spots) {
            let held = 0;
            let dps = 0;
            for (const defense of firing) {
              if (distanceTo(defense, spot) > radius) continue;
              held += 1;
              dps += defense.dps;
            }
            if (dps > (best?.dps ?? 0)) best = { spot, held, dps };
          }
          if (best === undefined) break;
          const wait = ticksFromMs(def.durationMs ?? 0);
          if (!skilled) {
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, wait);
          }
          // Two defenses at once, or the one that does most of the harm.
          let all = 0;
          for (const defense of firing) all += defense.dps;
          if (best.held >= 2 || best.dps * 2 >= all) return cast(best.spot, wait);
          break;
        }
        case 'battleHymn': {
          // Stronger and quicker troops where the fighting is: on troops that
          // stand and strike at a defense, for they stay in it, and a defense
          // that falls sooner shoots less.
          const radius = tilesOf(def.radiusMilli);
          const shooters = new Set(scouted.defenses.map((defense) => defense.id));
          const fighting = troops.filter(
            (unit) =>
              unit.hp > 0 &&
              unit.state === 'attacking' &&
              unit.target !== null &&
              shooters.has(unit.target),
          );
          const best = densest(fighting, radius);
          if (best === undefined) break;
          const wait = ticksFromMs(def.durationMs ?? 0);
          if (!skilled) {
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, wait);
          }
          // Three troops or more on defenses together.
          if (best.count >= 3) return cast(best.spot, wait);
          break;
        }
        case 'veil': {
          // Hides the troops that the defenses are shooting at.
          const radius = tilesOf(def.radiusMilli);
          const shot = troops.filter((unit) => {
            const type = index.unit(unit.type);
            return (
              type !== undefined &&
              inTheFight(unit) &&
              scouted.defenses.some((defense) => covers(defense, at(unit), type))
            );
          });
          const best = densest(shot, radius);
          if (best === undefined) break;
          const wait = ticksFromMs(def.durationMs ?? 0);
          if (!skilled) {
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, wait);
          }
          // Three troops or more under fire together.
          if (best.count >= 3) return cast(best.spot, wait);
          break;
        }
        case 'lightstep': {
          // Lifts the troops that a wall holds up over it.
          const radius = tilesOf(def.radiusMilli);
          const walls = new Set(
            scouted.structures
              .filter((structure) => structure.def.category === 'wall')
              .map((structure) => structure.id),
          );
          const held = troops.filter(
            (unit) =>
              upright(unit) && unit.height === 0 && unit.target !== null && walls.has(unit.target),
          );
          const best = densest(held, radius);
          if (best === undefined) break;
          const wait = ticksFromMs(def.durationMs ?? 0);
          if (!skilled) {
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, wait);
          }
          // Three troops or more at one wall.
          if (best.count >= 3) return cast(best.spot, wait);
          break;
        }
        case 'gust': {
          // A wind that throws whatever stands in it, the raid's own troops as
          // well, and bends the shots that fly through it. Balance runs found
          // it worth nothing in a raid, however it is aimed: see docs/balance.md.
          const radius = tilesOf(def.radiusMilli);
          const push = param(def, 'push');
          // First the island's own fighters: each beat throws them, which
          // breaks off whatever blow they were winding up, so for its whole
          // time they strike nothing. Blowing outwards, towards the rim.
          if (skilled) {
            let most: { spot: Point; worth: number } | undefined;
            for (const centre of guards) {
              if (!thrownBy(index, centre, push)) continue;
              const spot = at(centre);
              let worth = 0;
              for (const guard of guards) {
                if (distance(at(guard), spot) > radius || !thrownBy(index, guard, push)) continue;
                worth += weightOf(guard, index);
              }
              let caught = 0;
              for (const unit of troops) {
                if (distance(at(unit), spot) <= radius + 0.5 && thrownBy(index, unit, push)) {
                  caught += weightOf(unit, index);
                }
              }
              worth -= caught / 2;
              if (worth > (most?.worth ?? 0)) most = { spot, worth };
            }
            // A Paragon, or a squad's worth, with few of the raid's own troops in the wind.
            if (most !== undefined && most.worth >= 4) {
              const outwards = angleFrom(scouted.centre, most.spot);
              return cast(most.spot, ticksFromMs(def.durationMs ?? 0), outwards);
            }
          }
          // Then the defenses that shoot at the troops from a way off: blowing
          // across the way their shots fly, so that the shots come down beside
          // the troops, with few of the troops in the wind themselves.
          const targets = new Map<number, UnitView[]>();
          for (const defense of scouted.defenses) {
            const under = troops.filter((unit) => {
              const type = index.unit(unit.type);
              return type !== undefined && inTheFight(unit) && covers(defense, at(unit), type);
            });
            if (under.length > 0) targets.set(defense.id, under);
          }
          const firing = scouted.defenses.filter((defense) => targets.has(defense.id));
          if (firing.length === 0) break;
          let all = 0;
          for (const defense of firing) all += defense.dps;
          let best: { spot: Point; dps: number; caught: number; aim: Point } | undefined;
          for (const centre of firing) {
            const spot = { x: centre.cx, y: centre.cy };
            let dps = 0;
            for (const defense of firing) {
              if (distanceTo(defense, spot) <= radius) dps += defense.dps;
            }
            let caught = 0;
            for (const unit of troops) {
              if (distance(at(unit), spot) <= radius + 0.5 && thrownBy(index, unit, push)) {
                caught += 1;
              }
            }
            // Where the shots from here are going: the middle of the troops it covers.
            const under = targets.get(centre.id) ?? [];
            let x = 0;
            let y = 0;
            for (const unit of under) {
              x += at(unit).x;
              y += at(unit).y;
            }
            const aim = { x: x / Math.max(1, under.length), y: y / Math.max(1, under.length) };
            const better =
              best === undefined ||
              caught < best.caught ||
              (caught === best.caught && dps > best.dps);
            if (better) best = { spot, dps, caught, aim };
          }
          if (best === undefined) break;
          const wait = ticksFromMs(def.durationMs ?? 0);
          // Across the way the shots fly, on the side of the island's middle,
          // so that what it throws stays on the island.
          const along = angleFrom(best.spot, best.aim);
          const left = (along + ANGLE_TURN / 4) % ANGLE_TURN;
          const right = (along + (3 * ANGLE_TURN) / 4) % ANGLE_TURN;
          const inward = (way: Angle): number =>
            (fx.cos(way) / FIXED_ONE) * (scouted.centre.x - best.spot.x) +
            (fx.sin(way) / FIXED_ONE) * (scouted.centre.y - best.spot.y);
          const direction = inward(left) >= inward(right) ? left : right;
          if (!skilled) {
            if (nextInt(rng, 15) !== 0) break;
            return cast(best.spot, wait, nextInt(rng, ANGLE_TURN));
          }
          // Most of the fire on the troops, with no more than one of them in the wind.
          if (best.caught <= 1 && best.dps * 2 >= all) return cast(best.spot, wait, direction);
          break;
        }
        default:
          break;
      }
    }
    return undefined;
  };

  return {
    act(world, island, sinceOpen, paragon) {
      const player = world.players[seat];
      if (player === undefined) return [];
      const commands: Command[] = [];
      const unit = paragonOf(world, player);

      // The Paragon comes down on the tick the plan names.
      if (paragon !== null && !landingSent && sinceOpen >= paragon.afterTicks) {
        landingSent = true;
        if (unit?.island === seat && upright(unit)) {
          commands.push({ type: 'landParagon', at: toVec(paragon.at) });
          return commands;
        }
      }
      if (world.tick % every !== 0) {
        if (!comboAware) return commands;
        const hasGravityWell =
          world.tick >= nextCast &&
          findActiveComboZones(world, island, player.team, 'gravityWell').length > 0;
        const hasStaticField =
          unit?.island === island &&
          upright(unit) &&
          world.tick >= busyUntil &&
          findActiveComboZones(world, island, player.team, 'staticField').length > 0;
        if (!hasGravityWell && !hasStaticField) return commands;
        const scouted = scout(world, island, index);
        const guards = guardsOn(world, island, player.team);
        if (hasStaticField && unit !== undefined && player.paragon !== null) {
          const def = index.paragon(unit.type);
          if (def !== undefined) {
            for (const slot of [0, 1, 2] as const) {
              const power = def.powers[slot];
              if (power?.behaviour !== 'lightningDash' || power.unlockTier > player.tier) continue;
              if (
                world.tick < (player.paragon.powerReadyTicks[slot] ?? 0) ||
                !canPay(player, power.cost)
              ) {
                continue;
              }
              const comboSpot = findStaticFieldDashTarget(
                world,
                island,
                player,
                unit,
                scouted,
                guards,
                power,
              );
              if (comboSpot !== null) {
                busyUntil = world.tick + 2 + ticksFromMs(power.windupMs ?? 0);
                commands.push({
                  type: 'useParagonPower',
                  slot,
                  at: toVec(comboSpot),
                  target: null,
                });
                break;
              }
            }
          }
        }
        if (hasGravityWell) {
          const comboCast = tryComboInvocation(world, player, scouted, guards);
          if (comboCast !== undefined) commands.push(comboCast);
        }
        return commands;
      }

      const scouted = scout(world, island, index);
      const guards = guardsOn(world, island, player.team);
      if (unit?.island === island && upright(unit)) {
        // Pointed at the nearest defense, and at the next when that one falls.
        if (skilled && paragon?.focus === 'defenses') {
          const here = at(unit);
          const standing = scouted.defenses.some((defense) => defense.id === ordered);
          if (!standing) {
            let nearest: SeenStructure | undefined;
            for (const defense of scouted.defenses) {
              if (nearest === undefined || distanceTo(defense, here) < distanceTo(nearest, here)) {
                nearest = defense;
              }
            }
            ordered = nearest?.id ?? null;
            if (nearest !== undefined) {
              commands.push({
                type: 'orderParagon',
                order: { kind: 'attack', target: nearest.id },
              });
            }
          }
        }
        if (world.tick >= busyUntil) {
          const power = usePowers(world, player, unit, scouted, guards);
          if (power !== undefined) commands.push(power);
        }
      }
      if (world.tick >= nextCast) {
        const cast = castInvocation(world, player, scouted, troopsOn(world, island), guards);
        if (cast !== undefined) commands.push(cast);
      }
      return commands;
    },
  };
}

// ---------------------------------------------------------------------------
// The defender
// ---------------------------------------------------------------------------

/** An imminent heavy strike on a priority defense or Starheart within the Perfect-Ward window. */
export interface PerfectWardThreat {
  readonly structure: SeenStructure;
  readonly damage: number;
  readonly ticksLeft: number;
  readonly reason: 'projectile' | 'paragon';
}

/**
 * Estimates damage, splash radius (in tiles), and Paragon origin of an in-flight
 * projectile purely from `WorldView` and `DataIndex`.
 */
export function estimateProjectileThreat(
  world: WorldView,
  projectile: ProjectileView,
  index: DataIndex,
): { readonly damage: number; readonly splash: number; readonly fromParagon: boolean } {
  const caster = world.players[projectile.owner];
  const visual = projectile.visual;

  const inv = index.invocation(visual);
  if (inv !== undefined) {
    const level = caster?.research.find((entry) => entry.subject === inv.id)?.level ?? 1;
    const upgraded = level > 1 ? inv.upgrades?.[level - 2] : undefined;
    const damage = upgraded?.params?.damage ?? param(inv, 'damage');
    return { damage, splash: tilesOf(inv.radiusMilli), fromParagon: false };
  }

  for (const paragon of index.data.paragons) {
    for (const power of paragon.powers) {
      if (power.id !== visual) continue;
      const unit = world.units.find(
        (entry) => entry.owner === projectile.owner && entry.kind === 'paragon',
      );
      const level = unit?.level ?? caster?.tier ?? 1;
      const baseDamage = param(power, 'damage');
      // Paragon powers scale ~10% per level above 1 in sim (`scaleParagonPower`).
      const scaled = Math.round(baseDamage * (1 + Math.max(0, level - 1) * 0.1));
      return { damage: scaled, splash: tilesOf(power.radiusMilli), fromParagon: true };
    }
    if (
      paragon.attack?.delivery.kind === 'projectile' &&
      paragon.attack.delivery.visual === visual
    ) {
      const unit = world.units.find(
        (entry) => entry.owner === projectile.owner && entry.kind === 'paragon',
      );
      const level = unit?.level ?? caster?.tier ?? 1;
      const lvl = paragon.levels[Math.min(level, paragon.levels.length) - 1] ?? paragon.levels[0];
      const boost = unit !== undefined && unit.formEndsTick > world.tick ? 2 : 1;
      return {
        damage: (lvl?.damage ?? 0) * boost,
        splash: tilesOf(paragon.attack.splashRadiusMilli),
        fromParagon: true,
      };
    }
  }

  for (const unitDef of index.data.units) {
    if (
      unitDef.attack?.delivery.kind !== 'projectile' ||
      unitDef.attack.delivery.visual !== visual
    ) {
      continue;
    }
    const level = caster?.research.find((entry) => entry.subject === unitDef.id)?.level ?? 1;
    const lvl = unitDef.levels[Math.min(level, unitDef.levels.length) - 1] ?? unitDef.levels[0];
    return {
      damage: lvl?.damage ?? 0,
      splash: tilesOf(unitDef.attack.splashRadiusMilli),
      fromParagon: false,
    };
  }

  return { damage: 0, splash: 0, fromParagon: false };
}

/**
 * Finds the highest-priority defense or Starheart about to take a heavy
 * projectile or Paragon hit within `windowTicks` (4-5 ticks), suitable for a
 * timed 250ms Perfect-Ward parry.
 */
export function findPerfectWardTarget(
  world: WorldView,
  player: PlayerView,
  targetIsland: number,
  scouted: Scouted,
  index: DataIndex,
  options: {
    readonly windowTicks?: number;
    readonly minDamage?: number;
    readonly paragonAttackStart?: ReadonlyMap<number, number>;
    readonly allowFreshParagonSwing?: boolean;
  } = {},
): PerfectWardThreat | undefined {
  const windowTicks = Math.max(1, Math.min(5, options.windowTicks ?? 5));
  const minDamage = Math.max(1, options.minDamage ?? 60);

  let hasCandidateShot = false;
  for (const projectile of world.projectiles) {
    if (projectile.island !== targetIsland) continue;
    if (world.players[projectile.owner]?.team === player.team) continue;
    const ticksLeft = projectile.landTick - world.tick;
    if (ticksLeft >= 1 && ticksLeft <= windowTicks) {
      hasCandidateShot = true;
      break;
    }
  }
  let hasAttackingParagon = false;
  if (!hasCandidateShot) {
    for (const unit of world.units) {
      if (
        unit.island === targetIsland &&
        unit.kind === 'paragon' &&
        unit.state === 'attacking' &&
        inTheFight(unit) &&
        world.players[unit.owner]?.team !== player.team
      ) {
        hasAttackingParagon = true;
        break;
      }
    }
  }
  if (!hasCandidateShot && !hasAttackingParagon) return undefined;

  // Skip structures already covered by an active Ward zone on this island.
  const wardZones = world.zones.filter(
    (zone) => zone.island === targetIsland && zone.ability === 'ward' && world.tick < zone.endTick,
  );
  const alreadyWarded = (structure: SeenStructure): boolean =>
    wardZones.some(
      (zone) =>
        distance(
          { x: structure.cx, y: structure.cy },
          { x: toTiles(zone.at.x), y: toTiles(zone.at.y) },
        ) <= Math.max(0.5, toTiles(zone.radius)),
    );

  const guarded = scouted.structures.filter(
    (structure) =>
      (structure.dps > 0 || structure.def.category === 'core') && !alreadyWarded(structure),
  );
  if (guarded.length === 0) return undefined;

  let best: { threat: PerfectWardThreat; priority: number } | undefined;
  const consider = (
    structure: SeenStructure,
    damage: number,
    ticksLeft: number,
    reason: 'projectile' | 'paragon',
  ): void => {
    if (damage < minDamage || ticksLeft < 1 || ticksLeft > windowTicks) return;
    const coreWeight = structure.def.category === 'core' ? 1.4 : 1.0;
    const priority = damage * coreWeight + structure.dps * 2 + (windowTicks - ticksLeft) * 5;
    const better =
      best === undefined ||
      priority > best.priority ||
      (priority === best.priority && structure.id < best.threat.structure.id);
    if (better) {
      best = { threat: { structure, damage, ticksLeft, reason }, priority };
    }
  };

  // 1. Incoming high-damage hostile projectiles landing within 1..windowTicks ticks.
  for (const projectile of world.projectiles) {
    if (projectile.island !== targetIsland) continue;
    if (world.players[projectile.owner]?.team === player.team) continue;
    const ticksLeft = projectile.landTick - world.tick;
    if (ticksLeft < 1 || ticksLeft > windowTicks) continue;
    const threat = estimateProjectileThreat(world, projectile, index);
    if (threat.damage < minDamage) continue;
    const impact: Point = { x: toTiles(projectile.to.x), y: toTiles(projectile.to.y) };
    for (const structure of guarded) {
      const directHit = projectile.target === structure.id;
      const splashHit = threat.splash > 0 && distanceTo(structure, impact) <= threat.splash + 0.15;
      if (!directHit && !splashHit) continue;
      consider(structure, threat.damage, ticksLeft, threat.fromParagon ? 'paragon' : 'projectile');
    }
  }

  // 2. Hostile Paragon winding up a heavy melee/instant attack or burst power on a priority structure.
  for (const unit of world.units) {
    if (unit.island !== targetIsland || unit.kind !== 'paragon' || !inTheFight(unit)) continue;
    if (world.players[unit.owner]?.team === player.team) continue;
    if (unit.state !== 'attacking') continue;
    const def = index.paragon(unit.type);
    if (def === undefined) continue;
    const pos = at(unit);
    const ownerTier = world.players[unit.owner]?.tier ?? unit.level;
    const lvl = def.levels[Math.min(unit.level, def.levels.length) - 1] ?? def.levels[0];
    const titanBoost = unit.formEndsTick > world.tick ? 2 : 1;
    const attackDamage = (lvl?.damage ?? 0) * titanBoost;

    if (unit.target !== null && def.attack !== undefined) {
      const target = guarded.find((structure) => structure.id === unit.target);
      if (target !== undefined && attackDamage >= minDamage) {
        const reach = tilesOf(def.attack.rangeMilli) + 1.0;
        if (distanceTo(target, pos) <= reach) {
          const windupTicks = Math.max(1, ticksFromMs(def.attack.windupMs));
          const cooldownTicks = Math.max(1, ticksFromMs(def.attack.cooldownMs));
          const startedAt = options.paragonAttackStart?.get(unit.id);
          let ticksLeft: number;
          if (startedAt !== undefined) {
            const elapsed = Math.max(0, world.tick - startedAt);
            const cyclePos = elapsed % cooldownTicks;
            ticksLeft = windupTicks - cyclePos;
          } else if (options.allowFreshParagonSwing === true) {
            ticksLeft = Math.min(windowTicks, windupTicks);
          } else {
            ticksLeft = windupTicks;
          }
          consider(target, attackDamage, ticksLeft, 'paragon');
        }
      }
    } else if (unit.target === null) {
      // A Paragon with `state === 'attacking'` and `target === null` is winding up a Paragon power.
      for (const power of def.powers) {
        if (power.unlockTier > ownerTier) continue;
        if (
          power.behaviour !== 'groundSlam' &&
          power.behaviour !== 'lightningDash' &&
          power.behaviour !== 'tempestRun'
        ) {
          continue;
        }
        const powerDamage = Math.round(
          param(power, 'damage') * (1 + Math.max(0, unit.level - 1) * 0.1),
        );
        if (powerDamage < minDamage) continue;
        const reach =
          power.behaviour === 'tempestRun'
            ? tilesOf(param(power, 'reachMilli'))
            : power.behaviour === 'lightningDash'
              ? tilesOf(power.rangeMilli)
              : tilesOf(power.radiusMilli);
        const windupTicks = Math.max(1, ticksFromMs(power.windupMs ?? 500));
        const startedAt = options.paragonAttackStart?.get(unit.id);
        const ticksLeft =
          startedAt !== undefined
            ? windupTicks - Math.max(0, world.tick - startedAt)
            : options.allowFreshParagonSwing === true
              ? Math.min(windowTicks, windupTicks)
              : windupTicks;
        for (const structure of guarded) {
          if (distanceTo(structure, pos) <= reach + 0.5) {
            consider(structure, powerDamage, ticksLeft, 'paragon');
          }
        }
      }
    }
  }

  return best?.threat;
}

/**
 * Picks a nearby unclaimed `worldEvent` that is safe to claim (either on our
 * own island without immediate raider/projectile danger around it, or right
 * beside our living forces on an active contested island).
 */
export function findSafeWorldEvent(
  world: WorldView,
  player: PlayerView,
  seat: number,
): WorldEventView | undefined {
  const events = world.worldEvents;
  if (events === undefined || events.length === 0) return undefined;
  const activeRaid =
    player.raid === null ? undefined : world.raids.find((entry) => entry.id === player.raid);

  let best: { event: WorldEventView; value: number } | undefined;
  for (const event of events) {
    // Commands execute on the next tick, so require at least 1 tick left before expiry.
    if (event.claimedBy !== null || world.tick + 1 >= event.expiresTick) continue;
    const spot: Point = { x: toTiles(event.at.x), y: toTiles(event.at.y) };

    let safeAndNearby = false;
    if (event.island === seat) {
      const hostiles = world.units.filter(
        (unit) =>
          unit.island === seat &&
          world.players[unit.owner]?.team !== player.team &&
          inTheFight(unit),
      );
      if (hostiles.length === 0) {
        safeAndNearby = true;
      } else {
        const starheart = world.structures.find(
          (structure) =>
            structure.island === seat &&
            structure.type === 'starheart' &&
            structure.state !== 'destroyed',
        );
        const coreHealthy =
          starheart === undefined || starheart.hp > Math.max(1, starheart.maxHp) * 0.4;
        const clearOfHostiles = hostiles.every((unit) => distance(at(unit), spot) > 5.5);
        const clearOfShots = world.projectiles.every(
          (shot) =>
            shot.island !== seat ||
            world.players[shot.owner]?.team === player.team ||
            distance({ x: toTiles(shot.to.x), y: toTiles(shot.to.y) }, spot) > 4.0,
        );
        safeAndNearby = coreHealthy && clearOfHostiles && clearOfShots;
      }
    } else {
      // Allied island (defending team) or island we are actively raiding:
      // only claim if eligible per sim rules and our forces are right beside it safely.
      const eligible =
        world.players[event.island]?.team === player.team ||
        (activeRaid?.phase !== 'ended' && activeRaid?.island === event.island);
      if (eligible) {
        const ownNear = world.units.some(
          (unit) =>
            unit.island === event.island &&
            unit.owner === seat &&
            inTheFight(unit) &&
            distance(at(unit), spot) <= 6.0,
        );
        if (ownNear) {
          const hostileNear = world.units.some(
            (unit) =>
              unit.island === event.island &&
              world.players[unit.owner]?.team !== player.team &&
              inTheFight(unit) &&
              distance(at(unit), spot) <= 4.5,
          );
          safeAndNearby = !hostileNear;
        }
      }
    }

    if (!safeAndNearby) continue;
    const value = event.renownReward * 100 + event.starshardsReward;
    const better =
      best === undefined ||
      value > best.value ||
      (value === best.value &&
        (event.expiresTick < best.event.expiresTick ||
          (event.expiresTick === best.event.expiresTick && event.id < best.event.id)));
    if (better) best = { event, value };
  }

  return best?.event;
}

export interface DefenseTacticsOptions {
  readonly seat: number;
  readonly index: DataIndex;
  /**
   * A skilled defender uses all three Warden powers and its Paragon's powers
   * at the right moment. An unskilled one only mends, and late.
   */
  readonly skilled: boolean;
  /** Lead window in ticks (4-5) when timing Perfect-Ward parries. Defaults to 5. */
  readonly perfectWardWindowTicks?: number;
  /** Minimum estimated incoming hit damage to trigger Perfect-Ward. Defaults to 60. */
  readonly perfectWardMinDamage?: number;
}

export interface DefenseTactics {
  /** Call once on every tick. Defends under assault and claims safe nearby World Events. */
  act(world: WorldView): Command[];
}

/** How much of the fight one raider is: a Paragon counts for a squad and a tank for several. */
function weightOf(unit: UnitView, index: DataIndex): number {
  if (unit.kind === 'paragon') return 5;
  const def = index.unit(unit.type);
  return def === undefined ? 1 : def.capacity / Math.max(1, def.squadSize);
}

/** The tactics of one seat's defense: its own island, and Warden power aid for a partner's. */
export function createDefenseTactics(options: DefenseTacticsOptions): DefenseTactics {
  const { seat, index, skilled } = options;
  const perfectWardWindowTicks = Math.max(1, Math.min(5, options.perfectWardWindowTicks ?? 5));
  const perfectWardMinDamage = Math.max(1, options.perfectWardMinDamage ?? 60);
  const every = skilled ? SKILLED_EVERY : UNSKILLED_EVERY;
  /** Per-island structure hit points at the last look, to tell what is under attack. */
  const beforeByIsland = new Map<number, Map<number, number>>();
  /** Per-island tick each structure was last seen to have lost hit points. */
  const lastHurtByIsland = new Map<number, Map<number, number>>();
  /** Tick each hostile Paragon entered its current attacking cycle. */
  const paragonAttackStart = new Map<number, number>();
  /** Recent tick each world event claim was emitted, avoiding redundant same-window claims. */
  const claimedEventTicks = new Map<number, number>();
  let hasObservedTicks = false;
  let lastWardSentTick = -Infinity;
  let busyUntil = 0;
  let defendTarget: number | null = null;
  let lastOrderTick = -Infinity;

  /**
   * The spot where a blast of a radius catches the most raiders, by weight.
   * A raider on the move counts for less: it will not be there when a slow
   * blast lands.
   */
  const thickest = (
    raiders: readonly UnitView[],
    radius: number,
    worth: (unit: UnitView) => number,
    allowed: (spot: Point) => boolean = () => true,
  ): { spot: Point; worth: number } | undefined => {
    let best: { spot: Point; worth: number } | undefined;
    for (const centre of raiders) {
      const spot = at(centre);
      if (!allowed(spot)) continue;
      let total = 0;
      for (const unit of raiders) {
        if (distance(spot, at(unit)) <= radius + 0.3) total += worth(unit);
      }
      if (total > (best?.worth ?? 0)) best = { spot, worth: total };
    }
    return best;
  };

  const wardenPowers = (
    world: WorldView,
    player: PlayerView,
    targetIsland: number,
    scouted: Scouted,
    raiders: readonly UnitView[],
    lastHurt: Map<number, number>,
    allowFreshParagonSwing: boolean,
  ): Command[] => {
    const commands: Command[] = [];
    const spent = { aether: 0, skystone: 0, starshards: 0 };
    /** The first power with a behaviour that is off its cooldown and can be paid for. */
    const ready = (behaviour: string): AbilityDef | undefined => {
      const slot = index.data.wardenPowers.findIndex((def) => def.behaviour === behaviour);
      const def = index.data.wardenPowers[slot];
      if (def === undefined || world.tick < (player.wardenPowerReadyTicks[slot] ?? 0)) {
        return undefined;
      }
      return canPay(player, def.cost, spent) ? def : undefined;
    };
    const use = (def: AbilityDef, spot: Point | null, structure: number | null): void => {
      spent.aether += def.cost.aether ?? 0;
      spent.skystone += def.cost.skystone ?? 0;
      spent.starshards += def.cost.starshards ?? 0;
      commands.push({
        type: 'useWardenPower',
        power: def.id,
        island: targetIsland,
        at: spot === null ? null : toVec(onTheIsland(scouted, spot)),
        structure,
      });
    };
    /** What is worth saving: the defenses and the Starheart, the most dangerous first. */
    const guarded = scouted.structures
      .filter((structure) => structure.dps > 0 || structure.def.category === 'core')
      .sort((a, b) => b.dps - a.dps || a.id - b.id);
    const share = (structure: SeenStructure): number =>
      structure.hp / Math.max(1, structure.def.levels[structure.level - 1]?.hp ?? structure.hp);
    /** True when a structure lost hit points in the last two seconds. */
    const pressed = (structure: SeenStructure): boolean =>
      world.tick - (lastHurt.get(structure.id) ?? -Infinity) <= 2 * TICK_RATE;
    let warded: number | null = null;

    // A ward first: time a 250ms Perfect-Ward parry on an imminent heavy
    // projectile or Paragon attack within 4-5 ticks, or ward a priority
    // structure under fire at half health.
    const ward = skilled && world.tick > lastWardSentTick ? ready('ward') : undefined;
    if (ward !== undefined) {
      const parry = findPerfectWardTarget(world, player, targetIsland, scouted, index, {
        windowTicks: perfectWardWindowTicks,
        minDamage: perfectWardMinDamage,
        paragonAttackStart,
        allowFreshParagonSwing,
      });
      const target =
        parry?.structure ??
        guarded.find((structure) => pressed(structure) && share(structure) <= 0.5);
      if (target !== undefined) {
        warded = target.id;
        lastWardSentTick = world.tick;
        use(ward, null, target.id);
      }
    }
    // Then a mend. The structure that was just warded mends in peace.
    // Otherwise the most dangerous one that is hurt.
    const mend = ready('mend');
    if (mend !== undefined) {
      const hurt = guarded.filter((structure) => share(structure) <= (skilled ? 0.6 : 0.3));
      const target = hurt.find((structure) => structure.id === warded) ?? hurt[0];
      if (target !== undefined) use(mend, null, target.id);
    }
    // And a stun where the raiders are thickest under the guns.
    const clap = skilled ? ready('thunderclap') : undefined;
    if (clap !== undefined) {
      const radius = tilesOf(clap.radiusMilli);
      // Only raiders some defense can shoot are worth stunning.
      const covered = (spot: Point): boolean =>
        scouted.defenses.some((defense) => distanceTo(defense, spot) <= defense.range);
      const awake = raiders.filter((unit) => unit.state !== 'stunned');
      let whole = 0;
      for (const unit of awake) whole += weightOf(unit, index);
      const aim = thickest(awake, radius, (unit) => weightOf(unit, index), covered);
      if (aim !== undefined && aim.worth >= Math.max(4, whole * 0.25)) use(clap, aim.spot, null);
    }
    return commands;
  };

  const paragonPowers = (
    world: WorldView,
    player: PlayerView,
    unit: UnitView,
    scouted: Scouted,
    raiders: readonly UnitView[],
    lastHurt: Map<number, number>,
  ): Command | undefined => {
    const def = index.paragon(unit.type);
    const view = player.paragon;
    if (def === undefined || view === null) return undefined;
    const here = at(unit);
    // A raider standing still to fight will be there when the blow lands.
    const still = (target: UnitView): number => (target.state === 'attacking' ? 1 : 0.35);
    // Ultimate first when a high-value moment arrives, then active powers.
    for (const slot of [2, 0, 1] as const) {
      const power = def.powers[slot];
      if (power === undefined || power.unlockTier > player.tier) continue;
      if (world.tick < (view.powerReadyTicks[slot] ?? 0) || !canPay(player, power.cost)) continue;
      const damage = param(power, 'damage');
      const use = (spot: Point | null): Command => {
        const run =
          power.behaviour === 'tempestRun'
            ? param(power, 'strikes') * ticksFromMs(param(power, 'everyMs'))
            : 0;
        busyUntil = world.tick + 2 + ticksFromMs(power.windupMs ?? 0) + run;
        return {
          type: 'useParagonPower',
          slot,
          at: spot === null ? null : toVec(onTheIsland(scouted, spot)),
          target: null,
        };
      };
      // A Hurl needs wreckage near enough to lift, and is thrown as a boulder is.
      const wreckage =
        power.behaviour === 'wreckageHurl' &&
        wreckageWithin(world, index, seat, here, tilesOf(param(power, 'reachMilli')));
      if (power.behaviour === 'boulderHurl' || wreckage) {
        const range = tilesOf(power.rangeMilli);
        const aim = thickest(
          raiders,
          tilesOf(power.radiusMilli),
          (target) => Math.min(target.hp, damage) * still(target),
          (spot) => distance(here, spot) <= range,
        );
        // Most of its damage twice over: three Kindlings, or a tank and a friend.
        if (aim !== undefined && aim.worth >= damage * 0.8) return use(aim.spot);
      } else if (power.behaviour === 'skyfall') {
        // Isolde's ultimate: drop a boulder onto a dense pack of raiders.
        const range = tilesOf(power.rangeMilli);
        const aim = thickest(
          raiders,
          tilesOf(power.radiusMilli),
          (target) => Math.min(target.hp, damage) * still(target),
          (spot) => distance(here, spot) <= range,
        );
        if (aim !== undefined && aim.worth >= damage * 1.5) return use(aim.spot);
      } else if (power.behaviour === 'groundSlam') {
        const radius = tilesOf(power.radiusMilli);
        let harm = 0;
        for (const target of raiders) {
          if (distance(here, at(target)) <= radius) harm += Math.min(target.hp, damage);
        }
        if (harm >= damage * 2.5) return use(null);
      } else if (power.behaviour === 'titanform') {
        // Orrin's ultimate: transform when a strong push or rival Paragon closes in.
        let nearWeight = 0;
        let rivalParagon = false;
        for (const target of raiders) {
          if (distance(here, at(target)) > 5) continue;
          nearWeight += weightOf(target, index);
          if (target.kind === 'paragon') rivalParagon = true;
        }
        if (rivalParagon || nearWeight >= 5) return use(null);
      } else if (power.behaviour === 'lightningDash') {
        // Through the thick of them: the line strikes and stuns what it passes.
        const range = tilesOf(power.rangeMilli);
        const aim = thickest(
          raiders,
          tilesOf(power.radiusMilli),
          (target) => Math.min(target.hp, damage),
          (spot) => distance(here, spot) <= range,
        );
        if (aim !== undefined && aim.worth >= damage * 1.5) return use(aim.spot);
      } else if (power.behaviour === 'staticField') {
        // Vessa's Static Field slows enemy raiders' attack speed while defending.
        const radius = tilesOf(power.radiusMilli);
        let nearWeight = 0;
        let attackers = 0;
        for (const target of raiders) {
          if (distance(here, at(target)) > radius) continue;
          nearWeight += weightOf(target, index);
          if (target.state === 'attacking') attackers += 1;
        }
        if (nearWeight >= 3 || attackers >= 2) return use(null);
      } else if (power.behaviour === 'tempestRun') {
        // Vessa's ultimate: chain-strike a swarm of raiders within reach.
        const reach = tilesOf(param(power, 'reachMilli'));
        let count = 0;
        let weight = 0;
        for (const target of raiders) {
          if (distance(here, at(target)) > reach) continue;
          count += 1;
          weight += weightOf(target, index);
        }
        if (count >= Math.max(3, Math.floor(param(power, 'strikes') / 2)) || weight >= 6) {
          return use(null);
        }
      } else if (power.behaviour === 'gravityWell') {
        // Where the raiders are thickest under the guns: drawn together, they
        // are there for the splash of every defense that reaches them.
        const range = tilesOf(power.rangeMilli);
        const covered = (spot: Point): boolean =>
          scouted.defenses.some((defense) => distanceTo(defense, spot) <= defense.range);
        const aim = thickest(
          raiders,
          tilesOf(power.radiusMilli),
          (target) => weightOf(target, index),
          (spot) => distance(here, spot) <= range && covered(spot),
        );
        if (aim !== undefined && aim.worth >= 4) return use(aim.spot);
      } else if (power.behaviour === 'hardlightWall') {
        // Over what the raiders are breaking, when some of them shoot at it
        // from outside the ring: the ring stops their shots. The most
        // dangerous building hurt in the last two seconds first.
        const range = tilesOf(power.rangeMilli);
        const radius = tilesOf(power.radiusMilli);
        const shooters = raiders.filter((raider) => {
          const kind = (index.unit(raider.type) ?? index.paragon(raider.type))?.attack?.delivery
            .kind;
          return kind !== undefined && kind !== 'melee';
        });
        const target = scouted.structures
          .filter(
            (structure) =>
              (structure.dps > 0 || structure.def.category === 'core') &&
              world.tick - (lastHurt.get(structure.id) ?? -Infinity) <= 2 * TICK_RATE &&
              distance(here, { x: structure.cx, y: structure.cy }) <= range &&
              shooters.some((raider) => distanceTo(structure, at(raider)) > radius),
          )
          .sort((a, b) => b.dps - a.dps || a.id - b.id)[0];
        if (target !== undefined) return use({ x: target.cx, y: target.cy });
      } else if (power.behaviour === 'radiance') {
        // When the island's troops round it, the Paragon too, are hurt enough.
        const radius = tilesOf(power.radiusMilli);
        const heal = param(power, 'heal');
        let hurt = 0;
        for (const ally of world.units) {
          if (ally.island !== seat || !inTheFight(ally)) continue;
          if (world.players[ally.owner]?.team !== player.team) continue;
          if (distance(here, at(ally)) > radius) continue;
          hurt += Math.min(ally.maxHp - ally.hp, heal);
        }
        if (hurt >= heal) return use(null);
      } else if (power.behaviour === 'dawnbreak') {
        // Sol Maren's ultimate: wards nearby threatened structures and shields allies.
        const radius = tilesOf(power.radiusMilli);
        const threatened = scouted.structures.some((structure) => {
          if (structure.dps <= 0 && structure.def.category !== 'core') return false;
          if (distanceTo(structure, here) > radius) return false;
          const maxHp = Math.max(1, structure.def.levels[structure.level - 1]?.hp ?? structure.hp);
          return (
            world.tick - (lastHurt.get(structure.id) ?? -Infinity) <= 2 * TICK_RATE &&
            structure.hp <= maxHp * 0.6
          );
        });
        const nearRaiders = raiders.some((raider) => distance(here, at(raider)) <= radius + 2);
        const hurtAlly =
          nearRaiders &&
          world.units.some(
            (ally) =>
              ally.island === seat &&
              inTheFight(ally) &&
              world.players[ally.owner]?.team === player.team &&
              distance(here, at(ally)) <= radius &&
              ally.hp <= ally.maxHp * 0.5,
          );
        if (threatened || hurtAlly) return use(null);
      }
    }
    return undefined;
  };

  /** Steer our defending Paragon onto priority raiders or toward threatened defenses. */
  const steerParagon = (
    world: WorldView,
    unit: UnitView,
    scouted: Scouted,
    raiders: readonly UnitView[],
    lastHurt: Map<number, number>,
  ): Command | undefined => {
    if (raiders.length === 0) return undefined;
    const def = index.paragon(unit.type);
    const weapon = def?.attack;
    if (def === undefined || weapon === undefined) return undefined;
    const here = at(unit);

    const priorityIds = new Set<number>();
    for (const structure of scouted.structures) {
      if (structure.dps > 0 || structure.def.category === 'core') priorityIds.add(structure.id);
    }

    let bestFoe: UnitView | undefined;
    let bestScore = -Infinity;
    for (const raider of raiders) {
      const foeBody =
        raider.kind === 'paragon' ? index.paragon(raider.type) : index.unit(raider.type);
      if (foeBody === undefined) continue;
      if (weapon.hits !== 'both' && weapon.hits !== foeBody.layer) continue;
      let score = weightOf(raider, index) * 2 - distance(here, at(raider)) * 3;
      if (raider.kind === 'paragon') score += 40;
      else if (foeBody.attack === undefined) score += 25;
      if (raider.target !== null && priorityIds.has(raider.target)) score += 20;
      if (score > bestScore) {
        bestScore = score;
        bestFoe = raider;
      }
    }

    if (bestFoe !== undefined) {
      if (bestFoe.id !== defendTarget || world.tick - lastOrderTick >= 20) {
        defendTarget = bestFoe.id;
        lastOrderTick = world.tick;
        return { type: 'orderParagon', order: { kind: 'attack', target: bestFoe.id } };
      }
      return undefined;
    }

    // No directly hittable raider (e.g. ground Paragon vs flyers): move near threatened buildings
    // so aura/defensive powers cover the fight.
    if (world.tick - lastOrderTick < 20) return undefined;
    const pressed = scouted.structures
      .filter(
        (structure) =>
          (structure.dps > 0 || structure.def.category === 'core') &&
          world.tick - (lastHurt.get(structure.id) ?? -Infinity) <= 2 * TICK_RATE,
      )
      .sort((a, b) => b.dps - a.dps || a.id - b.id)[0];
    const dest = pressed !== undefined ? { x: pressed.cx, y: pressed.cy } : at(raiders[0]!);
    if (distance(here, dest) <= 3) return undefined;
    defendTarget = null;
    lastOrderTick = world.tick;
    return { type: 'orderParagon', order: { kind: 'move', to: toVec(onTheIsland(scouted, dest)) } };
  };

  const claimWorldEventIfSafe = (world: WorldView, player: PlayerView): Command | undefined => {
    if (!skilled || world.match.phase === 'ended') return undefined;
    const event = findSafeWorldEvent(world, player, seat);
    if (event === undefined) return undefined;
    const prevTick = claimedEventTicks.get(event.id);
    if (prevTick !== undefined && world.tick - prevTick < 5) return undefined;
    claimedEventTicks.set(event.id, world.tick);
    return { type: 'claimWorldEvent', eventId: event.id };
  };

  return {
    act(world) {
      const player = world.players[seat];
      if (player === undefined) {
        beforeByIsland.clear();
        lastHurtByIsland.clear();
        paragonAttackStart.clear();
        claimedEventTicks.clear();
        defendTarget = null;
        return [];
      }

      const allowFreshParagonSwing = !hasObservedTicks;
      const assaultIslands: number[] = [];
      const underAssault = (owner: PlayerView): boolean => {
        if (owner.raidedBy === null) return false;
        const raid = world.raids.find((entry) => entry.id === owner.raidedBy);
        return raid?.phase === 'assault';
      };
      if (underAssault(player)) assaultIslands.push(seat);
      if (skilled) {
        for (const ally of world.players) {
          if (ally.id !== seat && ally.team === player.team && underAssault(ally)) {
            assaultIslands.push(ally.id);
          }
        }
      }

      const activeSet = new Set(assaultIslands);
      for (const id of beforeByIsland.keys()) {
        if (!activeSet.has(id)) {
          beforeByIsland.delete(id);
          lastHurtByIsland.delete(id);
        }
      }
      if (!activeSet.has(seat)) defendTarget = null;

      const eventCmd = claimWorldEventIfSafe(world, player);
      if (assaultIslands.length === 0) {
        if (paragonAttackStart.size > 0) paragonAttackStart.clear();
        hasObservedTicks = true;
        return eventCmd === undefined ? [] : [eventCmd];
      }

      // Track hostile Paragon attack windup starts across ticks for precise 4-5 tick parries.
      if (skilled) {
        let attackingParagons: Set<number> | null = null;
        for (const unit of world.units) {
          if (
            !activeSet.has(unit.island) ||
            unit.kind !== 'paragon' ||
            !inTheFight(unit) ||
            world.players[unit.owner]?.team === player.team
          ) {
            continue;
          }
          if (unit.state === 'attacking') {
            attackingParagons ??= new Set<number>();
            attackingParagons.add(unit.id);
            if (!allowFreshParagonSwing && !paragonAttackStart.has(unit.id)) {
              paragonAttackStart.set(unit.id, world.tick);
            }
          }
        }
        if (paragonAttackStart.size > 0) {
          for (const id of paragonAttackStart.keys()) {
            if (!attackingParagons?.has(id)) {
              paragonAttackStart.delete(id);
            }
          }
        }
      }

      // Off-beat tick: still fire an urgent Perfect-Ward parry within the 4-5 tick window
      // (and claim any safe World Event) without disturbing the regular 5-tick cadence.
      if (world.tick % every !== 0) {
        const commands: Command[] = [];
        if (skilled && world.tick > lastWardSentTick) {
          const wardSlot = index.data.wardenPowers.findIndex((def) => def.behaviour === 'ward');
          const wardDef = index.data.wardenPowers[wardSlot];
          const primaryIsland = assaultIslands[0]!;
          if (
            wardDef !== undefined &&
            world.tick >= (player.wardenPowerReadyTicks[wardSlot] ?? 0) &&
            canPay(player, wardDef.cost)
          ) {
            const hasImminentThreat =
              world.projectiles.some(
                (shot) =>
                  shot.island === primaryIsland &&
                  shot.landTick - world.tick >= 1 &&
                  shot.landTick - world.tick <= perfectWardWindowTicks &&
                  world.players[shot.owner]?.team !== player.team,
              ) ||
              world.units.some(
                (unit) =>
                  unit.island === primaryIsland &&
                  unit.kind === 'paragon' &&
                  unit.state === 'attacking' &&
                  inTheFight(unit) &&
                  world.players[unit.owner]?.team !== player.team,
              );
            if (hasImminentThreat) {
              const primaryScouted = scout(world, primaryIsland, index);
              const parry = findPerfectWardTarget(
                world,
                player,
                primaryIsland,
                primaryScouted,
                index,
                {
                  windowTicks: perfectWardWindowTicks,
                  minDamage: perfectWardMinDamage,
                  paragonAttackStart,
                  allowFreshParagonSwing,
                },
              );
              if (parry !== undefined) {
                lastWardSentTick = world.tick;
                commands.push({
                  type: 'useWardenPower',
                  power: wardDef.id,
                  island: primaryIsland,
                  at: null,
                  structure: parry.structure.id,
                });
              }
            }
          }
        }
        if (eventCmd !== undefined) commands.push(eventCmd);
        hasObservedTicks = true;
        return commands;
      }

      // Update HP tracking across all active friendly islands under assault.
      const scoutedByIsland = new Map<number, Scouted>();
      const raidersByIsland = new Map<number, UnitView[]>();
      for (const islandId of assaultIslands) {
        const scouted = scout(world, islandId, index);
        scoutedByIsland.set(islandId, scouted);
        const before = beforeByIsland.get(islandId) ?? new Map<number, number>();
        let lastHurt = lastHurtByIsland.get(islandId);
        if (lastHurt === undefined) {
          lastHurt = new Map<number, number>();
          lastHurtByIsland.set(islandId, lastHurt);
        }
        for (const structure of scouted.structures) {
          if (structure.hp < (before.get(structure.id) ?? structure.hp)) {
            lastHurt.set(structure.id, world.tick);
          }
        }
        beforeByIsland.set(
          islandId,
          new Map(scouted.structures.map((structure) => [structure.id, structure.hp])),
        );
        raidersByIsland.set(
          islandId,
          world.units.filter(
            (unit) =>
              unit.island === islandId &&
              world.players[unit.owner]?.team !== player.team &&
              inTheFight(unit),
          ),
        );
      }

      // Cast Warden powers on our own island first, or assist a teammate's island in 2v2.
      const primaryIsland = assaultIslands[0]!;
      const commands = wardenPowers(
        world,
        player,
        primaryIsland,
        scoutedByIsland.get(primaryIsland)!,
        raidersByIsland.get(primaryIsland)!,
        lastHurtByIsland.get(primaryIsland)!,
        allowFreshParagonSwing,
      );

      // Paragon powers and micro apply strictly on our own island when our Paragon is home.
      if (activeSet.has(seat)) {
        const unit = paragonOf(world, player);
        const ownScouted = scoutedByIsland.get(seat)!;
        const ownRaiders = raidersByIsland.get(seat)!;
        const ownLastHurt = lastHurtByIsland.get(seat)!;
        if (skilled && unit?.island === seat && upright(unit) && world.tick >= busyUntil) {
          const power = paragonPowers(world, player, unit, ownScouted, ownRaiders, ownLastHurt);
          if (power !== undefined) {
            commands.push(power);
          } else {
            const order = steerParagon(world, unit, ownScouted, ownRaiders, ownLastHurt);
            if (order !== undefined) commands.push(order);
          }
        }
      }
      if (eventCmd !== undefined) commands.push(eventCmd);
      hasObservedTicks = true;
      return commands;
    },
  };
}
