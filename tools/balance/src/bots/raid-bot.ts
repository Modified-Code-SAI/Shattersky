/**
 * The raiding bot: a computer Warden's attack, at three difficulty levels.
 *
 * It plays the way a player does. It looks at the stronghold it is raiding,
 * decides where each squad lands and what it goes for first, and sends the
 * same `landSquad` commands a player's clicks would. After that the troops
 * fight on their own, as they do for everyone. If its Paragon is at home it
 * lands that too, steers it and uses its powers, and it casts the
 * Invocations it carries: see `tactics.ts`.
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
  type ParagonDef,
  type UnitDef,
} from '@shattersky/data';
import {
  ANGLE_TURN,
  TICK_RATE,
  type Command,
  type Fixed,
  type PlayerView,
  type RaidView,
  type RallyFlareCommand,
  type SquadStockView,
  type WorldView,
} from '@shattersky/protocol';
import { createSim, nextInt, nextU32, seedRng, weaponOf, type RngState } from '@shattersky/sim';
import { imagineInSteps, worthOf, type RaidKit } from './imagine.ts';
import { personalityProfile, type BotPersonalityId } from './personalities.ts';
import {
  approachCost,
  compass,
  draftParagon,
  draftPlan,
  musterOrder,
  partOf,
  sackCost,
  type PlanChoices,
  type PlannedParagon,
  type RaidPlan,
} from './plan.ts';
import { distanceTo, landingRadius, onRing, scout, toTiles, toVec, type Scouted } from './scout.ts';
import { createRaidTactics, onTheIsland, type RaidTactics } from './tactics.ts';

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
  /** Optional rival personality modifying drop cadence, combo focus, and Rally Flare aggression. */
  readonly personality?: BotPersonalityId;
  /**
   * Explicit toggle for emitting 1-charge `rallyFlare` commands. Defaults to
   * auto-detecting whether the active `@shattersky/sim` implements `rallyFlare`.
   */
  readonly enableRallyFlare?: boolean;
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
  /**
   * How many ticks of an imagined raid one call to `act` plays while it is
   * scouting. Give it in a match that people play live: one whole imagined
   * raid can take a tenth of a second or more, and a match's clock should
   * not wait that long. With it, `trialsPerAct` no longer matters. As there,
   * the thinking that is left when the assault opens is dropped.
   */
  readonly ticksPerAct?: number;
  /**
   * False plans for a defender who is not watching: one who uses no Warden
   * powers and does not steer a Paragon. The default plans for one who does.
   */
  readonly expectDefender?: boolean;
}

/** How many directions a bot considers landing from. */
const DIRECTIONS = 16;

/**
 * True for the squads that walk in behind the tanks and fight: everything
 * but a tank, a looter and a healer.
 */
function follows(unit: UnitDef): boolean {
  const part = partOf(unit);
  return part !== 'tank' && part !== 'looter' && part !== 'healer';
}

/**
 * The squad type that makes up the bulk of the attack: the first melee or
 * ranged squad, or failing that whatever the army has.
 */
function mainUnit(army: readonly SquadStockView[], index: DataIndex): UnitDef | undefined {
  const squads = musterOrder(army, index);
  const main = squads.find((unit) => partOf(unit) === 'melee' || partOf(unit) === 'ranged');
  return main ?? squads.find(follows) ?? squads[0];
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
  paragon: ParagonDef | undefined,
): number {
  const squads = musterOrder(army, index);
  // A Paragon that leads is waited for as a tank is, when there is no tank.
  const tank = squads.find((unit) => partOf(unit) === 'tank') ?? paragon;
  const rest = squads.find(follows);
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
    paragon: 'follow',
    paragonFocus: 'none',
  };
}

/** The plan a seasoned player would start from. */
function veteranChoices(
  scouted: Scouted,
  army: readonly SquadStockView[],
  index: DataIndex,
  paragon: ParagonDef | undefined,
  personality?: BotPersonalityId,
): PlanChoices {
  const unit = mainUnit(army, index);
  const mainAngle = unit === undefined ? 0 : (rankedApproaches(scouted, unit)[0] ?? 0);
  const squads = musterOrder(army, index).length;
  const cadenceTicks =
    personality === undefined
      ? 8
      : Math.max(4, Math.round(8 * personalityProfile(personality).raidCadenceScale));
  return {
    mainAngle,
    tankLeadTicks: tankLead(scouted, army, index, mainAngle, paragon),
    cadenceTicks,
    focus: 'defenses',
    raiders: squads >= 4 ? 1 : 0,
    inOrder: true,
    spacing: 1.5,
    // The Paragon goes in first and takes the defenses' first shots.
    paragon: 'lead',
    paragonFocus: 'defenses',
  };
}

/**
 * What a seat brings to a raid besides its squads. Its Paragon comes only if
 * it is at home and on its feet as the raid is planned.
 */
function kitOf(world: WorldView, player: PlayerView, index: DataIndex): RaidKit {
  const unit =
    player.paragon?.unit == null
      ? undefined
      : world.units.find((entry) => entry.id === player.paragon?.unit);
  const paragon = unit?.island === player.id && unit.hp > 0 ? index.paragon(unit.type) : undefined;
  return {
    tier: player.tier,
    paragon: paragon?.id ?? null,
    invocations: player.invocations.filter(
      (stock) =>
        stock.count > 0 && (index.invocation(stock.invocation)?.unlockTier ?? 9) <= player.tier,
    ),
    resources: player.resources,
    research: player.research,
    carried: player.carried,
  };
}

/** The best plan a bot has found so far. The thinking changes it in place. */
interface Best {
  choices: PlanChoices;
  plan: RaidPlan;
  /** The Paragon's landing. Null when no Paragon comes on the raid. */
  paragon: PlannedParagon | null;
  worth: number;
}

/** What a bot plans a raid from. */
interface Brief {
  readonly scouted: Scouted;
  readonly army: readonly SquadStockView[];
  readonly kit: RaidKit;
  readonly index: DataIndex;
  /** The Paragon that comes on the raid, if one does. */
  readonly paragon: ParagonDef | undefined;
  /** Whether the defender is taken to be watching. */
  readonly watched: boolean;
}

/** The squads' landings and the Paragon's, for one set of choices. */
function draft(brief: Brief, choices: PlanChoices, rng: RngState): Omit<Best, 'worth'> {
  const { scouted, army, index, paragon } = brief;
  const leads = paragon !== undefined && choices.paragon === 'lead';
  return {
    choices,
    plan: draftPlan(scouted, army, index, choices, rng, leads),
    paragon: paragon === undefined ? null : draftParagon(scouted, choices),
  };
}

/**
 * A bot's thinking, one imagined raid at a time. It starts from the plan it
 * was given and changes one choice after another, keeping each change that
 * goes better. The changes that matter most come first, so a bot that thinks
 * for a short while has still tried the well-known plans: storming the
 * defenses, taking the outskirts, leaving the troops to pick their own
 * targets, and coming from another side. `best` always holds the best plan
 * found so far.
 */
function* thinkAhead(
  brief: Brief,
  rng: RngState,
  trials: number,
  best: Best,
  ticksAStep: number,
): Generator<void, void, void> {
  const { scouted, army, kit, index, paragon } = brief;
  // Every plan is tried against the same dice, so the plans are what differ.
  const seed = nextU32(rng);
  const tried = new Set<string>();
  let left = trials;
  /**
   * Plays one plan out, stopping every `ticksAStep` ticks of it. False when
   * it had been tried already, which costs nothing.
   */
  const attempt = function* (choices: PlanChoices): Generator<void, boolean, void> {
    const key = JSON.stringify(choices);
    if (tried.has(key)) return false;
    tried.add(key);
    const drafted = draft(brief, choices, rng);
    const report = yield* imagineInSteps(
      {
        scouted,
        army,
        kit,
        plan: drafted.plan,
        paragon: drafted.paragon,
        watched: brief.watched,
        data: index.data,
        seed,
      },
      ticksAStep,
    );
    const worth = worthOf(report);
    left -= 1;
    if (worth > best.worth) {
      best.choices = choices;
      best.plan = drafted.plan;
      best.paragon = drafted.paragon;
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
        : {
            ...from,
            mainAngle: angle,
            tankLeadTicks: tankLead(scouted, army, index, angle, paragon),
          };
    };
  const change =
    (changes: Partial<PlanChoices>) =>
    (from: PlanChoices): PlanChoices => ({ ...from, ...changes });
  /**
   * Taking the outskirts: from the side where half the buildings are cheapest
   * to reach, with the troops left to pick their own targets. It is the plan
   * for a stronghold whose Starheart is too well kept to storm.
   */
  const sack = (from: PlanChoices): PlanChoices | undefined => {
    if (unit === undefined) return undefined;
    const angle = compass(DIRECTIONS)
      .map((entry) => ({ angle: entry, cost: sackCost(scouted, entry, unit) }))
      .sort((a, b) => a.cost - b.cost || a.angle - b.angle)[0]!.angle;
    return {
      ...from,
      mainAngle: angle,
      tankLeadTicks: tankLead(scouted, army, index, angle, paragon),
      focus: 'none',
    };
  };

  // In the order that a count of what helped most often came out in, over a
  // few hundred raids: the outskirts first, then other sides, then who goes
  // round the back, then the finer points.
  const changes: ((from: PlanChoices) => PlanChoices | undefined)[] = [
    (from) => from,
    sack,
    side(1),
    side(2),
    (from) => ({ ...from, raiders: from.raiders === 0 ? 1 : 0 }),
    change({ focus: 'none' }),
    change({ raiders: 2 }),
    side(3),
    change({ focus: 'core' }),
    change({ spacing: 3 }),
    // With a Paragon: left to itself, or behind the tanks instead of ahead.
    ...(paragon === undefined
      ? []
      : [
          change({ paragonFocus: 'none' }),
          (from: PlanChoices): PlanChoices => ({
            ...from,
            paragon: from.paragon === 'lead' ? 'follow' : 'lead',
          }),
        ]),
    change({ focus: 'defenses' }),
    change({ spacing: 0.6 }),
    change({ cadenceTicks: 2 }),
    change({ cadenceTicks: 20 }),
    change({ tankLeadTicks: 0 }),
    (from) => ({ ...from, tankLeadTicks: from.tankLeadTicks + 2 * TICK_RATE }),
    ...sides.slice(4).map((_, i) => side(4 + i)),
  ];
  for (const next of changes) {
    if (left <= 0) return;
    const choices = next(best.choices);
    if (choices !== undefined && (yield* attempt(choices))) yield;
  }
}

/**
 * Returns true when our surviving troops on the raided island face active
 * defensive fire and lack the damage potential to earn another Sigil, so
 * sounding a retreat brings survivors home instead of losing them for nothing.
 */
export function shouldRetreat(
  world: WorldView,
  raid: RaidView,
  player: PlayerView,
  index: DataIndex,
): boolean {
  if (raid.phase !== 'assault') return false;
  if (world.landings.some((l) => l.owner === player.id && l.island === raid.island)) return false;

  const mine = world.units.filter(
    (unit) =>
      unit.island === raid.island &&
      unit.owner === player.id &&
      unit.hp > 0 &&
      unit.state !== 'falling',
  );
  if (mine.length === 0) return false;

  let myHp = 0;
  let myDps = 0;
  const mySpots: { x: number; y: number; layer: 'ground' | 'air' }[] = [];
  for (const unit of mine) {
    myHp += unit.hp;
    const def = unit.kind === 'paragon' ? index.paragon(unit.type) : index.unit(unit.type);
    if (def === undefined) continue;
    mySpots.push({
      x: unit.pos.x / 65536,
      y: unit.pos.y / 65536,
      layer: def.layer,
    });
    if (def.attack !== undefined) {
      const lvl = def.levels[Math.min(unit.level, def.levels.length) - 1] ?? def.levels[0];
      myDps += ((lvl?.damage ?? 0) * 1000) / Math.max(1, def.attack.cooldownMs);
    }
  }

  let threatDps = 0;
  let totalCountable = 0;
  let destroyedCountable = 0;
  const standingHps: number[] = [];
  let coreHp: number | null = null;

  for (const structure of world.structures) {
    if (structure.island !== raid.island || structure.hidden) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    if (def.countsForDestruction) {
      totalCountable += 1;
      if (structure.state === 'destroyed') {
        destroyedCountable += 1;
      } else {
        standingHps.push(structure.hp);
        if (def.category === 'core') coreHp = structure.hp;
      }
    }
    if (structure.state === 'active') {
      const weapon = weaponOf(def, structure.mode);
      if (weapon !== undefined) {
        const turned = structure.facing === 1 || structure.facing === 3;
        const w = turned ? def.footprint.h : def.footprint.w;
        const h = turned ? def.footprint.w : def.footprint.h;
        const cx = structure.tile.tx + w / 2;
        const cy = structure.tile.ty + h / 2;
        const reach = weapon.rangeMilli / 1000 + Math.max(w, h) / 2 + 2.5;
        const threatens = mySpots.some((spot) => {
          if (weapon.hits !== 'both' && weapon.hits !== spot.layer) return false;
          const dx = spot.x - cx;
          const dy = spot.y - cy;
          return dx * dx + dy * dy <= reach * reach;
        });
        if (threatens) {
          const lvl = def.levels[Math.min(structure.level, def.levels.length) - 1] ?? def.levels[0];
          threatDps += ((lvl?.damage ?? 0) * 1000) / Math.max(1, weapon.cooldownMs);
        }
      }
    }
  }

  for (const unit of world.units) {
    if (unit.island !== raid.island || unit.hp <= 0 || unit.state === 'falling') continue;
    if (world.players[unit.owner]?.team === player.team) continue;
    const def = unit.kind === 'paragon' ? index.paragon(unit.type) : index.unit(unit.type);
    if (def?.attack === undefined) continue;
    const ux = unit.pos.x / 65536;
    const uy = unit.pos.y / 65536;
    const reach = def.attack.rangeMilli / 1000 + 6;
    const threatens = mySpots.some((spot) => {
      if (def.attack!.hits !== 'both' && def.attack!.hits !== spot.layer) return false;
      const dx = spot.x - ux;
      const dy = spot.y - uy;
      return dx * dx + dy * dy <= reach * reach;
    });
    if (!threatens) continue;
    const lvl = def.levels[Math.min(unit.level, def.levels.length) - 1] ?? def.levels[0];
    threatDps += ((lvl?.damage ?? 0) * 1000) / Math.max(1, def.attack.cooldownMs);
  }

  // Without incoming defensive threat, troops can safely clean up remaining structures.
  if (threatDps <= 0) return false;
  if (myDps <= 0) return true;

  const timeLeftSec =
    raid.phaseEndsTick === null ? 60 : Math.max(1, (raid.phaseEndsTick - world.tick) / TICK_RATE);
  const effectiveLifetimeSec = Math.min(timeLeftSec, (myHp / threatDps) * 1.4);
  const maxDamagePotential = myDps * effectiveLifetimeSec;

  standingHps.sort((a, b) => a - b);
  let minHpNeeded = Infinity;
  if (!raid.sigils.includes('heartfall') && coreHp !== null) {
    minHpNeeded = Math.min(minHpNeeded, coreHp);
  }
  if (!raid.sigils.includes('breach')) {
    const need =
      Math.ceil((totalCountable * index.data.rules.sigils.breachPermille) / 1000) -
      destroyedCountable;
    if (need > 0 && need <= standingHps.length) {
      let sum = 0;
      for (let i = 0; i < need; i++) sum += standingHps[i]!;
      minHpNeeded = Math.min(minHpNeeded, sum);
    }
  }
  if (!raid.sigils.includes('ruin') && standingHps.length > 0) {
    let sum = 0;
    for (const hp of standingHps) sum += hp;
    minHpNeeded = Math.min(minHpNeeded, sum);
  }

  if (!Number.isFinite(minHpNeeded) || minHpNeeded <= 0) return false;
  const threshold = raid.sigils.length >= 1 ? 0.5 : 0.25;
  return maxDamagePotential < minHpNeeded * threshold;
}

const rallyFlareSupportCache = new WeakMap<GameData, boolean>();

/**
 * Checks once per `GameData` whether the loaded `@shattersky/sim` wires the
 * `rallyFlare` command, preventing pre-integration `notImplemented` rejections
 * while activating automatically once the simulation supports `rallyFlare`.
 */
function isRallyFlareSupportedBySim(data: GameData): boolean {
  const cached = rallyFlareSupportCache.get(data);
  if (cached !== undefined) return cached;
  let supported: boolean;
  try {
    const probe = createSim(
      {
        seed: 1,
        mode: 'provingGround',
        length: 'quick',
        players: [
          {
            team: 0,
            tier: 1,
            resources: { skystone: 0, aether: 0, starshards: 0 },
            layout: [],
            squads: [],
            paragon: null,
          },
          {
            team: 1,
            tier: 1,
            resources: { skystone: 0, aether: 0, starshards: 0 },
            layout: [{ type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 }],
            squads: [],
            paragon: null,
          },
        ],
        openingRaids: [],
      },
      data,
    );
    const reason = probe.check({
      player: 0,
      seq: 1,
      command: { type: 'rallyFlare', at: { x: 0 as Fixed, y: 0 as Fixed }, target: null },
    });
    supported = reason !== 'notImplemented';
  } catch {
    supported = false;
  }
  rallyFlareSupportCache.set(data, supported);
  return supported;
}

/**
 * Fires the 1-charge mid-raid `rallyFlare` onto a damaged Starheart when
 * surviving raiders have split away toward secondary targets.
 */
export function chooseRallyFlareCommand(
  world: WorldView,
  raid: RaidView,
  player: PlayerView,
  index: DataIndex,
  personality?: BotPersonalityId,
): RallyFlareCommand | undefined {
  if (raid.phase !== 'assault') return undefined;
  if (raid.rallyFlareUsed === true) return undefined;
  if (raid.sigils.includes('heartfall')) return undefined;
  if (
    raid.rallyTarget !== undefined &&
    raid.rallyTarget !== null &&
    (raid.rallyExpiresTick === undefined ||
      raid.rallyExpiresTick === null ||
      world.tick < raid.rallyExpiresTick)
  ) {
    return undefined;
  }

  // Fast precondition check before allocating a full `scout()` pass.
  const rawCore = world.structures.find(
    (structure) =>
      structure.island === raid.island &&
      structure.state !== 'destroyed' &&
      !structure.hidden &&
      index.structure(structure.type)?.category === 'core',
  );
  if (rawCore === undefined) return undefined;
  const coreMaxHp = Math.max(1, rawCore.maxHp);
  if (rawCore.hp >= coreMaxHp) return undefined;

  const aggression =
    personality === undefined ? 0.7 : personalityProfile(personality).rallyFlareAggression;
  const coreHpThreshold = 0.65 + aggression * 0.3;
  if (rawCore.hp / coreMaxHp > coreHpThreshold) return undefined;

  const raiders = world.units.filter(
    (unit) =>
      unit.island === raid.island &&
      unit.owner === player.id &&
      unit.kind === 'raider' &&
      unit.hp > 0 &&
      unit.state !== 'falling',
  );
  const minRaiders = aggression >= 0.75 ? 2 : 3;
  if (raiders.length < minRaiders) return undefined;

  const scouted = scout(world, raid.island, index);
  const core = scouted.core;
  if (core === undefined) return undefined;

  const splitDistance = aggression >= 0.8 ? 4.5 : aggression >= 0.65 ? 5.5 : 6.5;
  let onCore = 0;
  let splitAway = 0;
  for (const unit of raiders) {
    if (unit.target === core.id) {
      onCore += 1;
      continue;
    }
    const pos = { x: toTiles(unit.pos.x), y: toTiles(unit.pos.y) };
    if (distanceTo(core, pos) >= splitDistance) {
      splitAway += 1;
    }
  }
  const minSplit = aggression >= 0.8 ? 2 : Math.max(2, Math.ceil(raiders.length * 0.5));
  if (splitAway < minSplit || onCore >= Math.ceil(raiders.length / 2)) return undefined;

  return {
    type: 'rallyFlare',
    at: toVec(onTheIsland(scouted, { x: core.cx, y: core.cy })),
    target: core.id,
  };
}

/** Creates a bot that plays one seat's raids. */
export function createRaidBot(options: RaidBotOptions): Bot {
  const data = options.data ?? GAME_DATA;
  const index = indexGameData(data);
  const rng = seedRng(options.seed >>> 0);
  const profile =
    options.personality === undefined ? undefined : personalityProfile(options.personality);
  const comboFocus = options.difficulty !== 'novice' || (profile?.comboFocus ?? false);
  const rallyFlareEligible =
    options.difficulty !== 'novice' || (profile?.rallyFlareAggression ?? 0) >= 0.7;
  const rallyFlareEnabled = options.enableRallyFlare ?? isRallyFlareSupportedBySim(data);
  const trials =
    options.difficulty === 'novice' ? 0 : Math.max(0, options.trials ?? TRIALS[options.difficulty]);
  const ticksPerAct =
    options.ticksPerAct === undefined ? Infinity : Math.max(1, options.ticksPerAct);
  // In slices, one call to `act` plays one slice.
  const trialsPerAct = ticksPerAct === Infinity ? Math.max(1, options.trialsPerAct ?? Infinity) : 1;

  /** The raid being played, and how far along its plan the bot is. */
  let raidId: number | null = null;
  let best: Best | null = null;
  let thinking: Generator<void, void, void> | null = null;
  let openedTick: number | null = null;
  let landed = 0;
  /** The army capacity of the squads it has sent down on this raid. */
  let sent = 0;
  let retreated = false;
  let rallyFlareSent = false;
  let tactics: RaidTactics | null = null;

  const startPlanning = (world: WorldView, island: number, player: PlayerView): void => {
    const scouted = scout(world, island, index);
    const army = player.squads;
    const kit = kitOf(world, player, index);
    const paragon = kit.paragon === null ? undefined : index.paragon(kit.paragon);
    const brief: Brief = {
      scouted,
      army,
      kit,
      index,
      paragon,
      watched: options.expectDefender ?? true,
    };
    const choices =
      options.difficulty === 'novice'
        ? noviceChoices(rng)
        : veteranChoices(scouted, army, index, paragon, options.personality);
    best = { ...draft(brief, choices, rng), worth: -Infinity };
    thinking = trials > 0 ? thinkAhead(brief, rng, trials, best, ticksPerAct) : null;
    tactics = createRaidTactics({
      seat: options.seat,
      index,
      skilled: options.difficulty !== 'novice',
      rng,
      comboFocus,
    });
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
        sent = 0;
        retreated = false;
        rallyFlareSent = false;
        startPlanning(world, raid.island, player);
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

      const sinceOpen = world.tick - openedTick;
      const commands: Command[] = [];
      const stock = new Map(player.squads.map((entry) => [entry.unitType, entry.count]));
      while (landed < best.plan.length) {
        const landing = best.plan[landed]!;
        if (sinceOpen < landing.afterTicks) break;
        landed += 1;
        const ready = stock.get(landing.unitType) ?? 0;
        if (ready < 1) continue;
        // In a raid shared with a partner, each Warden lands squads worth half
        // the army capacity of their tier at most. A siege unit takes none of it.
        const unit = index.unit(landing.unitType);
        const size = unit?.slot === 'army' ? unit.capacity : 0;
        const capacity = index.tier(player.tier)?.armyCapacity ?? 0;
        if (raid.attackers.length > 1 && 2 * (sent + size) > capacity) continue;
        sent += size;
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
      if (tactics !== null) {
        commands.push(...tactics.act(world, raid.island, sinceOpen, best.paragon));
      }

      // 1-charge Rally Flare: converge surviving raiders that split away from a damaged Starheart.
      if (
        rallyFlareEnabled &&
        rallyFlareEligible &&
        !rallyFlareSent &&
        raid.rallyFlareUsed !== true
      ) {
        const flare = chooseRallyFlareCommand(world, raid, player, index, options.personality);
        if (flare !== undefined) {
          rallyFlareSent = true;
          commands.push(flare);
        }
      }

      // Smart retreat: once all squads/Paragon have landed and Invocations are spent,
      // extract surviving troops if another Sigil is mathematically out of reach.
      // Checked on an off-beat tick (tick % 20 === 3) so retreat never collides on
      // the same tick as a defender's tactics tick (tick % 5 === 0).
      if (
        options.difficulty !== 'novice' &&
        !retreated &&
        commands.length === 0 &&
        landed >= best.plan.length &&
        sinceOpen >= 15 * TICK_RATE &&
        world.tick % TICK_RATE === 3 &&
        (best.paragon === null || sinceOpen >= best.paragon.afterTicks + TICK_RATE) &&
        (player.invocations.every((entry) => entry.count === 0) || sinceOpen >= 35 * TICK_RATE) &&
        shouldRetreat(world, raid, player, index)
      ) {
        retreated = true;
        commands.push({ type: 'retreat' });
      }
      return commands;
    },
  };
}
