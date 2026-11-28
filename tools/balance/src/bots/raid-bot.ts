/**
 * The raiding bot: a computer Warden's attack, at three difficulty levels.
 *
 * It plays the way a player does. It looks at the stronghold it is raiding,
 * decides where each squad lands and what it goes for first, and sends the
 * same `landSquad` commands a player's clicks would. After that the troops
 * fight on their own, as they do for everyone.
 *
 * - A **novice** picks a side at random and trickles its squads in one at a
 *   time, in no order, with no targets.
 * - A **veteran** reads the stronghold: it comes from the side that looks
 *   cheapest, lands its tanks first to draw the defenses, follows with the
 *   rest in a tight group, and sends a squad round the back for easy
 *   buildings. Then it plays that plan and a few other well-known ones out
 *   in its head, on a copy of what it can see, and uses the one that went
 *   best.
 * - A **master** does the same with many more plans, and then fine-tunes the
 *   best of them: the timing, the spacing, who leads.
 *
 * The same seed and the same raid give the same play, on every machine.
 */
import {
  GAME_DATA,
  indexGameData,
  type DataIndex,
  type GameData,
  type UnitDef,
} from '@shattersky/data';
import {
  ANGLE_TURN,
  TICK_RATE,
  type Command,
  type SquadStockView,
  type WorldView,
} from '@shattersky/protocol';
import { nextInt, nextU32, seedRng, type RngState } from '@shattersky/sim';
import { imagine, worthOf } from './imagine.ts';
import {
  approachCost,
  compass,
  draftPlan,
  musterOrder,
  partOf,
  type PlanChoices,
  type RaidPlan,
} from './plan.ts';
import { distanceTo, landingRadius, onRing, scout, toVec, type Scouted } from './scout.ts';

export const DIFFICULTIES = ['novice', 'veteran', 'master'] as const;

/** How well a bot plays. */
export type Difficulty = (typeof DIFFICULTIES)[number];

/** A computer player. It holds a seat and sends that seat's commands. */
export interface Bot {
  readonly seat: number;
  /**
   * Looks at the world as of the latest tick and returns what the seat does
   * next. Call it once every tick.
   */
  act(world: WorldView): Command[];
}

/** How many plans each level plays out in its head before it attacks. */
export const TRIALS: Readonly<Record<Difficulty, number>> = { novice: 0, veteran: 4, master: 24 };

export interface RaidBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  /** Seeds the bot's own choices. Has nothing to do with the match's seed. */
  readonly seed: number;
  readonly data?: GameData;
  /**
   * How many plans a veteran or a master plays out in its head. Defaults to
   * the level's own number in `TRIALS`. A novice never thinks ahead.
   */
  readonly trials?: number;
  /**
   * How many of those it plays out in one call to `act` while it is
   * scouting. The default is all of them at once, which suits the balance
   * tools. A game that must not stall a frame should give a small number:
   * whatever thinking is left when the assault opens is dropped, and the
   * best plan so far is used.
   */
  readonly trialsPerAct?: number;
}

/** How many directions a bot considers landing from. */
const DIRECTIONS = 16;

/** The squad type that makes up the bulk of the attack: the first that is not a tank. */
function mainUnit(army: readonly SquadStockView[], index: DataIndex): UnitDef | undefined {
  const squads = musterOrder(army, index);
  return squads.find((unit) => partOf(unit) !== 'tank') ?? squads[0];
}

/** Directions from the cheapest-looking to the dearest. */
function rankedApproaches(scouted: Scouted, unit: UnitDef): number[] {
  return compass(DIRECTIONS)
    .map((angle) => ({ angle, cost: approachCost(scouted, angle, unit) }))
    .sort((a, b) => a.cost - b.cost || a.angle - b.angle)
    .map((entry) => entry.angle);
}

/**
 * The same directions with the truly different sides first: the cheapest,
 * then the cheapest that is not next to it, and so on. Neighbouring
 * directions make nearly the same raid, so they are tried last.
 */
function distinctSides(ranked: readonly number[]): number[] {
  const apart = (a: number, b: number): number => {
    const turn = Math.abs(a - b) % ANGLE_TURN;
    return Math.min(turn, ANGLE_TURN - turn);
  };
  const quarter = ANGLE_TURN / 4;
  const first = ranked.filter(
    (angle, i) => !ranked.slice(0, i).some((other) => apart(angle, other) < quarter),
  );
  return [...first, ...ranked.filter((angle) => !first.includes(angle))];
}

/**
 * How many ticks the tanks should lead by, so that they walk into the
 * defenses' reach about a second before the faster troops behind them.
 */
function tankLead(
  scouted: Scouted,
  army: readonly SquadStockView[],
  index: DataIndex,
  angle: number,
): number {
  const squads = musterOrder(army, index);
  const tank = squads.find((unit) => partOf(unit) === 'tank');
  const rest = squads.find((unit) => partOf(unit) !== 'tank');
  if (tank === undefined || rest === undefined) return 0;
  const from = onRing(scouted, angle, landingRadius(scouted));
  let walk = Infinity;
  for (const defense of scouted.defenses) {
    walk = Math.min(walk, Math.max(0, distanceTo(defense, from) - defense.range));
  }
  if (walk === Infinity) return 0;
  const gap = walk / (tank.speedMilliPerSec / 1000) - walk / (rest.speedMilliPerSec / 1000);
  return Math.max(0, Math.min(8 * TICK_RATE, Math.round((gap + 1) * TICK_RATE)));
}

function noviceChoices(rng: RngState): PlanChoices {
  return {
    mainAngle: Math.trunc((ANGLE_TURN * nextInt(rng, DIRECTIONS)) / DIRECTIONS),
    tankLeadTicks: 0,
    // Two and a half to four seconds between squads: each one fights alone.
    cadenceTicks: 50 + nextInt(rng, 31),
    focus: 'none',
    raiders: 0,
    inOrder: false,
    spacing: 0.4,
  };
}

/** The plan a seasoned player would start from. */
function veteranChoices(
  scouted: Scouted,
  army: readonly SquadStockView[],
  index: DataIndex,
): PlanChoices {
  const unit = mainUnit(army, index);
  const mainAngle = unit === undefined ? 0 : (rankedApproaches(scouted, unit)[0] ?? 0);
  const squads = musterOrder(army, index).length;
  return {
    mainAngle,
    tankLeadTicks: tankLead(scouted, army, index, mainAngle),
    cadenceTicks: 8,
    focus: 'defenses',
    raiders: squads >= 4 ? 1 : 0,
    inOrder: true,
    spacing: 1.5,
  };
}

/** The best plan a bot has found so far. The thinking changes it in place. */
interface Best {
  choices: PlanChoices;
  plan: RaidPlan;
  worth: number;
}

/**
 * A bot's thinking, one imagined raid at a time. It starts from the plan it
 * was given and changes one choice after another, keeping each change that
 * goes better. The changes that matter most come first, so a bot that thinks
 * for a short while has still tried the well-known plans: storming the
 * defenses, leaving the troops to pick their own targets, and coming from
 * another side. `best` always holds the best plan found so far.
 */
function* thinkAhead(
  scouted: Scouted,
  army: readonly SquadStockView[],
  index: DataIndex,
  rng: RngState,
  trials: number,
  best: Best,
): Generator<void, void, void> {
  // Every plan is tried against the same dice, so the plans are what differ.
  const seed = nextU32(rng);
  const tried = new Set<string>();
  let left = trials;
  /** Plays one plan out. False when it had been tried already, which costs nothing. */
  const attempt = (choices: PlanChoices): boolean => {
    const key = JSON.stringify(choices);
    if (tried.has(key)) return false;
    tried.add(key);
    const plan = draftPlan(scouted, army, index, choices, rng);
    const worth = worthOf(imagine(scouted, army, plan, index.data, seed));
    left -= 1;
    if (worth > best.worth) {
      best.choices = choices;
      best.plan = plan;
      best.worth = worth;
    }
    return true;
  };

  const unit = mainUnit(army, index);
  const sides = unit === undefined ? [] : distinctSides(rankedApproaches(scouted, unit));
  const side =
    (n: number) =>
    (from: PlanChoices): PlanChoices | undefined => {
      const angle = sides[n];
      return angle === undefined
        ? undefined
        : { ...from, mainAngle: angle, tankLeadTicks: tankLead(scouted, army, index, angle) };
    };
  const change =
    (changes: Partial<PlanChoices>) =>
    (from: PlanChoices): PlanChoices => ({ ...from, ...changes });

  const changes: ((from: PlanChoices) => PlanChoices | undefined)[] = [
    (from) => from,
    change({ focus: 'none' }),
    side(1),
    change({ focus: 'core' }),
    (from) => ({ ...from, raiders: from.raiders === 0 ? 1 : 0 }),
    side(2),
    change({ raiders: 2 }),
    side(3),
    change({ focus: 'defenses' }),
    change({ tankLeadTicks: 0 }),
    change({ cadenceTicks: 2 }),
    change({ spacing: 3 }),
    change({ focus: 'none' }),
    change({ spacing: 0.6 }),
    change({ cadenceTicks: 20 }),
    (from) => ({ ...from, tankLeadTicks: from.tankLeadTicks + 2 * TICK_RATE }),
    change({ focus: 'core' }),
    ...sides.slice(4).map((_, i) => side(4 + i)),
  ];
  for (const next of changes) {
    if (left <= 0) return;
    const choices = next(best.choices);
    if (choices !== undefined && attempt(choices)) yield;
  }
}

/** Creates a bot that plays one seat's raids. */
export function createRaidBot(options: RaidBotOptions): Bot {
  const data = options.data ?? GAME_DATA;
  const index = indexGameData(data);
  const rng = seedRng(options.seed >>> 0);
  const trials =
    options.difficulty === 'novice' ? 0 : Math.max(0, options.trials ?? TRIALS[options.difficulty]);
  const trialsPerAct = Math.max(1, options.trialsPerAct ?? Infinity);

  /** The raid being played, and how far along its plan the bot is. */
  let raidId: number | null = null;
  let best: Best | null = null;
  let thinking: Generator<void, void, void> | null = null;
  let openedTick: number | null = null;
  let landed = 0;

  const startPlanning = (
    world: WorldView,
    island: number,
    army: readonly SquadStockView[],
  ): void => {
    const scouted = scout(world, island, index);
    const choices =
      options.difficulty === 'novice' ? noviceChoices(rng) : veteranChoices(scouted, army, index);
    best = { choices, plan: draftPlan(scouted, army, index, choices, rng), worth: -Infinity };
    thinking = trials > 0 ? thinkAhead(scouted, army, index, rng, trials, best) : null;
  };

  const think = (steps: number): void => {
    for (let i = 0; i < steps && thinking !== null; i++) {
      if (thinking.next().done === true) thinking = null;
    }
  };

  return {
    seat: options.seat,
    act(world: WorldView): Command[] {
      const player = world.players[options.seat];
      const raid =
        player === undefined || player.raid === null
          ? undefined
          : world.raids.find((entry) => entry.id === player.raid);
      if (player === undefined || raid === undefined || raid.phase === 'ended') {
        raidId = null;
        return [];
      }
      if (raidId !== raid.id) {
        raidId = raid.id;
        openedTick = null;
        landed = 0;
        startPlanning(world, raid.island, player.squads);
      }
      if (raid.phase === 'scout') {
        think(trialsPerAct);
        return [];
      }
      if (openedTick === null) {
        // A raid that opens with no scouting leaves no time to think ahead,
        // so the thinking is done now. Otherwise what is left is dropped.
        if (world.tick === 0 || trialsPerAct === Infinity) think(Infinity);
        thinking = null;
        openedTick = world.tick;
      }
      if (best === null) return [];

      const commands: Command[] = [];
      const stock = new Map(player.squads.map((entry) => [entry.unitType, entry.count]));
      while (landed < best.plan.length) {
        const landing = best.plan[landed]!;
        if (world.tick - openedTick < landing.afterTicks) break;
        landed += 1;
        const ready = stock.get(landing.unitType) ?? 0;
        if (ready < 1) continue;
        stock.set(landing.unitType, ready - 1);
        // A target that has fallen since the plan was made is dropped.
        const target =
          landing.firstTarget === null
            ? undefined
            : world.structures.find(
                (structure) =>
                  structure.id === landing.firstTarget &&
                  structure.state !== 'destroyed' &&
                  !structure.hidden,
              );
        commands.push({
          type: 'landSquad',
          unitType: landing.unitType,
          at: toVec(landing.at),
          firstTarget: target === undefined ? null : { kind: 'structure', structure: target.id },
        });
      }
      return commands;
    },
  };
}
