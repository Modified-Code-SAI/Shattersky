/**
 * The Warden bot: a computer player for a whole match.
 *
 * It is four bots at one seat. The builder grows the stronghold, the raid
 * bot lands the army, the defense bot watches over the island, and the
 * general in this file does what lies between: it trains squads, researches,
 * prepares Invocations and decides when to launch the skyship and at whom.
 * Seat it wherever a match needs a player and has none: beside a lone player
 * in the browser, or in an empty seat of an online match on the server.
 *
 * - A **novice** trains whatever its tier has, in no order, raids with half
 *   an army, at anyone, and researches nothing. It leaves everyone a minute
 *   of peace after the truce.
 * - A **veteran** trains the mix of troops that does well at its tier in the
 *   balance runs, waits for a full army, and raids whoever leads.
 * - A **master** does the same, sooner, and thinks longer before it lands.
 *
 * It never raids a Warden of its own team. Every call to `act` is short: the
 * strongholds are planned when the bot is created, and while it scouts the
 * raid bot plays a few ticks of an imagined raid in each call, never a whole
 * one.
 */
import {
  GAME_DATA,
  indexGameData,
  type DataIndex,
  type GameData,
  type ResourceAmounts,
  type UnitDef,
} from '@shattersky/data';
import { TICK_RATE, type Command, type PlayerView, type WorldView } from '@shattersky/protocol';
import { carryRoomOf, nextInt, seedRng, weaponOf } from '@shattersky/sim';
import type { PatternId } from '../layouts/patterns.ts';
import { createBuilderBot } from './builder-bot.ts';
import { createDefenseBot } from './defense-bot.ts';
import { partOf } from './plan.ts';
import { createRaidBot, type Bot, type Difficulty } from './raid-bot.ts';
import { invocationsToBring } from './tactics.ts';

export interface WardenBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  /** Seeds its stronghold and its choices. Has nothing to do with the match's seed. */
  readonly seed: number;
  readonly data?: GameData;
  /** The stronghold pattern to build. Left out, the level and the seed choose one. */
  readonly pattern?: PatternId;
  /**
   * False leaves the stronghold as it stands: the bot trains, raids and
   * defends, and builds, moves and upgrades nothing. For a seat whose player
   * has gone and may come back to find their stronghold as they left it.
   */
  readonly builds?: boolean;
  /**
   * How many raids a veteran or a master plays out in its head before it
   * lands. The default is small, since a match is played live: 3 and 8.
   */
  readonly trials?: number;
}

/** Imagined raids before landing, for a match played live. */
export const LIVE_TRIALS: Readonly<Record<Difficulty, number>> = {
  novice: 0,
  veteran: 3,
  master: 8,
};

/**
 * The army a veteran or a master raises at each tier: the share of its army
 * room each troop gets. These are the mixes that stand in the better half of
 * the balance reports: a tank in front, ranged troops behind, and from tier
 * IV one healer behind them.
 */
export const ARMY_MIX: readonly Readonly<Record<string, number>>[] = [
  { kindling: 0.5, glintshot: 0.5 },
  { cragback: 0.3, kindling: 0.35, glintshot: 0.35 },
  { cragback: 0.25, glintshot: 0.25, flarecaster: 0.25, kindling: 0.15, thunderManta: 0.1 },
  { cragback: 0.2, phasewalker: 0.25, flarecaster: 0.2, glintshot: 0.2, mendwing: 0.15 },
  { colossus: 0.28, phasewalker: 0.22, flarecaster: 0.2, glintshot: 0.19, mendwing: 0.11 },
];

/** How much of its army room must stand ready before it raids. */
const READY_SHARE: Readonly<Record<Difficulty, number>> = {
  novice: 0.5,
  veteran: 0.9,
  master: 0.9,
};

/** How long it waits between two looks at its army. */
const PACE: Readonly<Record<Difficulty, number>> = {
  novice: 2 * TICK_RATE,
  veteran: TICK_RATE,
  master: TICK_RATE,
};

/**
 * How long after the truce it leaves everyone in peace, in seconds. A novice
 * gives a new player a minute to find their feet, a master none.
 */
const GRACE_S: Readonly<Record<Difficulty, number>> = { novice: 60, veteran: 20, master: 0 };

/** Aether it keeps back from research, so that training never waits for it. */
const RESEARCH_RESERVE = 300;

/** Aether it keeps back from an Invocation, so that training never waits for one. */
const INVOCATION_RESERVE = 100;

/**
 * The share of its army room it fills before it starts to save for the next
 * tier. Half an army keeps it in the fight while the Aether collects.
 */
const ARMY_BEFORE_SAVING = 0.5;

interface GeneralOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  readonly seed: number;
  readonly index: DataIndex;
  /** False for a stand-in bot, so a returning player finds their stronghold untouched. */
  readonly managesStronghold: boolean;
  /** The resources the builder at the same seat is saving for the next tier. */
  readonly saving: () => ResourceAmounts;
}

/** The part of a Warden bot that raises the army and sends it out. */
function createGeneral(options: GeneralOptions): Bot {
  const { seat, difficulty, index } = options;
  const rng = seedRng((options.seed ^ 0x9e3779b9) >>> 0);
  const pace = PACE[difficulty];
  /** The tick it last asked for a raid, so that it can tell when the ask came to nothing. */
  let askedTick = -1;
  /** The first tick it saw the truce over. */
  let warSince = -1;

  const works = (world: WorldView, role: string): boolean =>
    world.structures.some(
      (structure) =>
        structure.owner === seat &&
        structure.state === 'active' &&
        index.structure(structure.type)?.role === role,
    );

  /**
   * The highest tier of troops it can train: its Ascension tier, or the level
   * of its War Hall if that is lower, since a War Hall trains only the troops
   * of its level's tier and below.
   */
  const trainsUpTo = (world: WorldView, player: PlayerView): number => {
    let hall = 0;
    for (const structure of world.structures) {
      if (structure.owner !== seat || structure.state !== 'active') continue;
      if (index.structure(structure.type)?.role !== 'trainsSquads') continue;
      hall = Math.max(hall, structure.level);
    }
    return Math.min(player.tier, hall);
  };

  /** Units of the army (no siege unit) up to a tier. */
  const unlocked = (tier: number): UnitDef[] =>
    index.data.units.filter((unit) => unit.slot === 'army' && unit.unlockTier <= tier);

  /** The army room each unit type holds: ready, in training and healing. */
  const roomHeld = (player: PlayerView): Map<string, number> => {
    const held = new Map<string, number>();
    const add = (unitType: string, count: number): void => {
      const capacity = index.unit(unitType)?.capacity ?? 0;
      held.set(unitType, (held.get(unitType) ?? 0) + capacity * count);
    };
    for (const stock of player.squads) add(stock.unitType, stock.count);
    for (const queued of player.training) add(queued.unitType, 1);
    for (const healing of player.healing) add(healing.unitType, healing.count);
    return held;
  };

  /** Cost of a unit at the level this Warden has researched it to. */
  const unitCostOf = (player: PlayerView, unit: UnitDef): ResourceAmounts => {
    const rank = player.research.find((entry) => entry.subject === unit.id)?.level ?? 1;
    return (unit.levels[Math.min(rank, unit.levels.length) - 1] ?? unit.levels[0])?.cost ?? {};
  };

  /** Siege units this Warden holds: ready, away, queued in training, or healing. */
  const siegeUnitsHeld = (player: PlayerView): number => {
    let units = 0;
    for (const stock of player.squads) {
      if (index.unit(stock.unitType)?.slot === 'siege') units += stock.count;
    }
    for (const queued of player.training) {
      if (index.unit(queued.unitType)?.slot === 'siege') units += 1;
    }
    for (const healing of player.healing) {
      if (index.unit(healing.unitType)?.slot === 'siege') units += healing.count;
    }
    return units;
  };

  /**
   * The next squad to train, of the troops up to `tier`, or undefined when
   * nothing fits or can be paid for.
   */
  const nextSquad = (
    player: PlayerView,
    tier: number,
    budget: { skystone: number; aether: number; starshards: number },
  ): UnitDef | undefined => {
    const room = player.armyCapacity - player.armyUsed;
    // Past half an army, a squad must leave the next tier's saved resources alone.
    const saved =
      player.armyUsed < ARMY_BEFORE_SAVING * player.armyCapacity ? {} : options.saving();
    const fits = (unit: UnitDef): boolean => {
      const cost = unitCostOf(player, unit);
      return (
        unit.capacity <= room &&
        budget.aether >= (cost.aether ?? 0) + (saved.aether ?? 0) &&
        budget.skystone >= (cost.skystone ?? 0) + (saved.skystone ?? 0) &&
        budget.starshards >= (cost.starshards ?? 0) + (saved.starshards ?? 0)
      );
    };
    if (difficulty === 'novice') {
      const choices = unlocked(tier).filter(fits);
      // A healer alone wins nothing, so a novice at least never trains one first.
      const fighters = choices.filter((unit) => partOf(unit) !== 'healer');
      const from = player.armyUsed === 0 ? fighters : choices;
      return from.length === 0 ? undefined : from[nextInt(rng, from.length)];
    }
    const mix = ARMY_MIX[Math.min(tier, ARMY_MIX.length) - 1] ?? {};
    const held = roomHeld(player);
    // The troop that is furthest behind its share comes next.
    let best: UnitDef | undefined;
    let bestGap = 0;
    for (const [unitType, share] of Object.entries(mix)) {
      const unit = index.unit(unitType);
      if (unit === undefined || unit.unlockTier > tier || !fits(unit)) continue;
      const gap = share * player.armyCapacity - (held.get(unitType) ?? 0);
      if (gap > bestGap) {
        best = unit;
        bestGap = gap;
      }
    }
    if (best !== undefined) return best;
    // Every share is met and there is room left: the cheapest fighter fills it.
    return unlocked(tier)
      .filter((unit) => fits(unit) && mix[unit.id] !== undefined && partOf(unit) !== 'healer')
      .sort((a, b) => a.capacity - b.capacity)[0];
  };

  /** Whom to raid: a rival who can be raided now. Undefined when there is none. */
  const pickRival = (world: WorldView, player: PlayerView): PlayerView | undefined => {
    // A stronghold is left alone until it has put itself back together.
    const inRuins = new Set<number>();
    for (const structure of world.structures) {
      if (structure.state !== 'destroyed') continue;
      if (index.structure(structure.type)?.category !== 'trap') inRuins.add(structure.island);
    }
    // A raid that is under way may be joined by a partner of whoever began it.
    const open = (other: PlayerView): boolean => {
      if (other.raidedBy === null) return !inRuins.has(other.id);
      const raid = world.raids.find((entry) => entry.id === other.raidedBy);
      return (
        raid !== undefined &&
        raid.phase !== 'ended' &&
        raid.attackers.every((attacker) => world.players[attacker]?.team === player.team)
      );
    };
    const rivals = world.players.filter(
      (other) =>
        other.id !== seat &&
        other.team !== player.team &&
        (other.shieldEndsTick === null || other.shieldEndsTick <= world.tick) &&
        open(other),
    );
    if (rivals.length === 0) return undefined;
    // When its last ask came to nothing, someone else had the same idea: anyone will do.
    const refused = askedTick >= 0 && world.tick - askedTick <= pace;
    if (difficulty === 'novice' || refused) return rivals[nextInt(rng, rivals.length)];
    // Whoever leads. Among equals the dice choose, so that no seat is always first.
    const most = rivals.reduce((best, other) => Math.max(best, other.renown), 0);
    const leaders = rivals.filter((other) => other.renown === most);
    return leaders[nextInt(rng, leaders.length)];
  };

  const act = (world: WorldView): Command[] => {
    const player = world.players[seat];
    if (player === undefined || world.match.phase === 'ended') return [];
    // One tick after the builder's look, so that it sees what the builder spent.
    if (world.tick % pace !== 1) return [];
    const commands: Command[] = [];

    // 1. Claim Sky-Drop relics that landed on our island.
    for (const drop of world.skyDrops) {
      if (drop.island !== seat) continue;
      commands.push({ type: 'claimSkyDrop', drop: drop.id });
      if (difficulty === 'novice') break;
    }

    // 2. Switch multi-mode defenses to cover air when rivals field flyers.
    if (difficulty !== 'novice' && options.managesStronghold && player.raidedBy === null) {
      let rivalAirRoom = 0;
      let rivalArmyRoom = 0;
      for (const other of world.players) {
        if (other.team === player.team) continue;
        for (const stock of other.squads) {
          const count = stock.count;
          if (count === 0) continue;
          const unit = index.unit(stock.unitType);
          if (unit?.slot !== 'army') continue;
          const cap = count * unit.capacity;
          rivalArmyRoom += cap;
          if (unit.layer === 'air') rivalAirRoom += cap;
        }
      }
      const wantAntiAir =
        rivalAirRoom >= 4 || (rivalArmyRoom > 0 && rivalAirRoom / rivalArmyRoom >= 0.2);
      for (const structure of world.structures) {
        if (structure.owner !== seat || structure.island !== seat) continue;
        const def = index.structure(structure.type);
        if (def?.modes === undefined || def.modes.length < 2) continue;
        const currentModeId = structure.mode ?? def.modes[0]!.id;
        const currentWeapon = weaponOf(def, currentModeId);
        if (wantAntiAir) {
          if (currentWeapon?.hits === 'ground') {
            const airMode = def.modes.find((mode) => {
              const w = weaponOf(def, mode.id);
              return w?.hits === 'both' || w?.hits === 'air';
            });
            if (airMode !== undefined && airMode.id !== structure.mode) {
              commands.push({
                type: 'setStructureMode',
                structure: structure.id,
                mode: airMode.id,
              });
            }
          }
        } else if (rivalAirRoom === 0) {
          const defaultMode = def.modes[0]!;
          const defaultWeapon = weaponOf(def, defaultMode.id);
          if (
            structure.mode !== null &&
            structure.mode !== defaultMode.id &&
            defaultWeapon?.hits === 'ground'
          ) {
            commands.push({
              type: 'setStructureMode',
              structure: structure.id,
              mode: defaultMode.id,
            });
          }
        }
      }
    }

    // What is left of the stores after what this call has already asked for.
    const budget = {
      skystone: player.resources.skystone,
      aether: player.resources.aether,
      starshards: player.resources.starshards,
    };
    const maxTier = trainsUpTo(world, player);
    let queuedNow = 0;

    // 3. Train a siege carrier when unlocked, at home, and a siege slot is free.
    if (
      difficulty !== 'novice' &&
      player.raid === null &&
      works(world, 'trainsSquads') &&
      player.training.length + queuedNow < 2 &&
      siegeUnitsHeld(player) < index.data.rules.raid.siegeSlots
    ) {
      const saved = options.saving();
      const siegeUnit = index.data.units.find((unit) => {
        if (unit.slot !== 'siege' || unit.unlockTier > maxTier) return false;
        const cost = unitCostOf(player, unit);
        return (
          budget.aether >= (cost.aether ?? 0) + (saved.aether ?? 0) &&
          budget.skystone >= (cost.skystone ?? 0) + (saved.skystone ?? 0) &&
          budget.starshards >= (cost.starshards ?? 0) + (saved.starshards ?? 0)
        );
      });
      if (siegeUnit !== undefined) {
        const cost = unitCostOf(player, siegeUnit);
        commands.push({ type: 'trainSquad', unitType: siegeUnit.id });
        budget.aether -= cost.aether ?? 0;
        budget.skystone -= cost.skystone ?? 0;
        budget.starshards -= cost.starshards ?? 0;
        queuedNow += 1;
      }
    }

    // 4. Train army squads, one at a time, with one more waiting behind it.
    if (works(world, 'trainsSquads') && player.training.length + queuedNow < 2) {
      const unit = nextSquad(player, maxTier, budget);
      if (unit !== undefined) {
        const cost = unitCostOf(player, unit);
        commands.push({ type: 'trainSquad', unitType: unit.id });
        budget.aether -= cost.aether ?? 0;
        budget.skystone -= cost.skystone ?? 0;
        budget.starshards -= cost.starshards ?? 0;
        queuedNow += 1;
      }
    }

    // Track ready squads locally so loading/garrisoning and launching agree on this tick.
    const readyCounts = new Map<string, number>();
    for (const stock of player.squads) readyCounts.set(stock.unitType, stock.count);
    let assignedCapacity = 0;

    if (difficulty !== 'novice' && options.managesStronghold) {
      // 5. Load a strike squad aboard any empty siege carrier at home.
      if (player.raid === null) {
        let carriers = 0;
        let largestRoom = 0;
        for (const stock of player.squads) {
          const room = carryRoomOf(index.unit(stock.unitType));
          if (room === 0 || stock.count === 0) continue;
          carriers += stock.count;
          largestRoom = Math.max(largestRoom, room);
        }
        const aboard = player.carried.reduce((sum, stock) => sum + stock.count, 0);
        if (carriers > 0 && aboard < carriers) {
          const passenger = index.data.units
            .filter(
              (unit) =>
                unit.slot === 'army' &&
                unit.capacity <= largestRoom &&
                partOf(unit) !== 'healer' &&
                (readyCounts.get(unit.id) ?? 0) >= 1,
            )
            .sort((a, b) => b.capacity - a.capacity)[0];
          if (passenger !== undefined) {
            commands.push({ type: 'loadSquad', unitType: passenger.id, host: seat });
            readyCounts.set(passenger.id, (readyCounts.get(passenger.id) ?? 1) - 1);
            assignedCapacity += passenger.capacity;
          }
        }
      }

      // 6. Garrison a defensive squad in the Garrison Hall once half an army stands ready.
      if (
        player.raidedBy === null &&
        player.armyUsed - assignedCapacity >= ARMY_BEFORE_SAVING * player.armyCapacity
      ) {
        let garrisonCap = 0;
        for (const structure of world.structures) {
          if (structure.owner !== seat) continue;
          if (structure.state !== 'active' && structure.state !== 'upgrading') continue;
          const def = index.structure(structure.type);
          if (def?.role !== 'holdsGarrison') continue;
          garrisonCap += def.levels[structure.level - 1]?.garrisonCapacity ?? 0;
        }
        const garrisonUsed = player.garrison.reduce(
          (sum, stock) => sum + stock.count * (index.unit(stock.unitType)?.capacity ?? 0),
          0,
        );
        const freeGarrison = garrisonCap - garrisonUsed;
        if (freeGarrison > 0) {
          const guardRank = (unit: UnitDef): number => {
            const part = partOf(unit);
            return part === 'ranged' ? 0 : part === 'melee' ? 1 : part === 'tank' ? 2 : 3;
          };
          const guard = index.data.units
            .filter(
              (unit) =>
                unit.slot === 'army' &&
                unit.capacity <= freeGarrison &&
                partOf(unit) !== 'healer' &&
                partOf(unit) !== 'looter' &&
                (readyCounts.get(unit.id) ?? 0) >= 1,
            )
            .sort((a, b) => guardRank(a) - guardRank(b) || b.capacity - a.capacity)[0];
          if (guard !== undefined) {
            commands.push({ type: 'garrisonSquad', unitType: guard.id, host: seat });
            readyCounts.set(guard.id, (readyCounts.get(guard.id) ?? 1) - 1);
            assignedCapacity += guard.capacity;
          }
        }
      }

      // 7. Research the troop it fields most that can still go up a level.
      const saved = options.saving();
      if (player.researching === null && works(world, 'researches')) {
        const held = roomHeld(player);
        const subject = [...held.entries()]
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
          .map(([unitType]) => index.unit(unitType))
          .find((unit) => {
            if (unit === undefined) return false;
            const level = player.research.find((entry) => entry.subject === unit.id)?.level ?? 1;
            const next = unit.levels[level];
            if (next?.researchCost === undefined || level + 1 > player.tier) return false;
            return (
              budget.aether >=
                (next.researchCost.aether ?? 0) + RESEARCH_RESERVE + (saved.aether ?? 0) &&
              budget.skystone >= (next.researchCost.skystone ?? 0) + (saved.skystone ?? 0) &&
              budget.starshards >= (next.researchCost.starshards ?? 0) + (saved.starshards ?? 0)
            );
          });
        if (subject !== undefined) {
          commands.push({ type: 'startResearch', subject: subject.id });
          const level = player.research.find((entry) => entry.subject === subject.id)?.level ?? 1;
          budget.aether -= subject.levels[level]?.researchCost?.aether ?? 0;
          budget.skystone -= subject.levels[level]?.researchCost?.skystone ?? 0;
          budget.starshards -= subject.levels[level]?.researchCost?.starshards ?? 0;
        }
      }
      // 8. Carry one of each of the pair of Invocations its seed picked, up to Forge capacity.
      if (works(world, 'preparesInvocations') && player.preparing.length === 0) {
        let forgeSlots = 0;
        for (const structure of world.structures) {
          if (structure.owner !== seat || structure.state !== 'active') continue;
          const def = index.structure(structure.type);
          if (def?.role !== 'preparesInvocations') continue;
          const slots = def.levels[structure.level - 1]?.invocationSlots ?? 0;
          if (slots > forgeSlots) forgeSlots = slots;
        }
        const carriedInvocations = player.invocations.reduce(
          (sum, stock) => sum + stock.count,
          player.preparing.length,
        );
        if (carriedInvocations < forgeSlots) {
          const wanted = invocationsToBring(index.data.invocations, player.tier, options.seed).find(
            (def) =>
              !player.invocations.some((stock) => stock.invocation === def.id && stock.count > 0),
          );
          if (
            wanted !== undefined &&
            budget.aether >= (wanted.cost.aether ?? 0) + INVOCATION_RESERVE + (saved.aether ?? 0) &&
            budget.skystone >= (wanted.cost.skystone ?? 0) + (saved.skystone ?? 0) &&
            budget.starshards >= (wanted.cost.starshards ?? 0) + (saved.starshards ?? 0)
          ) {
            commands.push({ type: 'prepareInvocation', invocation: wanted.id });
          }
        }
      }
    }

    // Launch when the army stands ready, the truce is well over and the skyship is home.
    const atWar = world.match.phase === 'openWar' || world.match.phase === 'starfall';
    if (atWar && warSince < 0) warSince = world.tick;
    const peace = warSince < 0 || world.tick < warSince + GRACE_S[difficulty] * TICK_RATE;
    if (!peace && player.raid === null && world.tick >= player.skyshipReadyTick) {
      let ready = 0;
      let fighters = 0;
      for (const [unitType, count] of readyCounts) {
        if (count <= 0) continue;
        const unit = index.unit(unitType);
        if (unit?.slot !== 'army') continue;
        ready += unit.capacity * count;
        if (partOf(unit) !== 'healer') fighters += count;
      }
      const enough = ready >= READY_SHARE[difficulty] * player.armyCapacity;
      // Nothing more is coming: the queue is empty and nobody is healing.
      const all =
        ready > 0 && player.training.length + queuedNow === 0 && player.healing.length === 0;
      const full = all && player.armyCapacity - (player.armyUsed - assignedCapacity) < 4;
      if (fighters > 0 && (enough || full) && works(world, 'launchesRaids')) {
        const rival = pickRival(world, player);
        if (rival !== undefined) {
          askedTick = world.tick;
          commands.push({ type: 'startRaid', target: rival.id });
        }
      }
    }
    return commands;
  };

  return { seat, act };
}

/** Creates a bot that plays one seat's whole match. */
export function createWardenBot(options: WardenBotOptions): Bot {
  const data = options.data ?? GAME_DATA;
  const { seat, difficulty, seed } = options;
  const trials = options.trials ?? LIVE_TRIALS[difficulty];
  const { scoutMs, assaultMs } = data.rules.raid;
  const builder =
    options.builds === false
      ? null
      : createBuilderBot({
          seat,
          difficulty,
          seed,
          data,
          ...(options.pattern === undefined ? {} : { pattern: options.pattern }),
        });
  const parts: Bot[] = [
    ...(builder === null ? [] : [builder]),
    createGeneral({
      seat,
      difficulty,
      seed,
      index: indexGameData(data),
      managesStronghold: options.builds !== false,
      saving: () => builder?.saving() ?? {},
    }),
    createRaidBot({
      seat,
      difficulty,
      seed,
      data,
      trials,
      // Enough of an imagined raid on every tick of the scout to play every
      // plan to its end, and a tenth more for the ticks that planning takes.
      ticksPerAct: Math.max(1, Math.ceil((trials * (scoutMs + assaultMs) * 1.1) / scoutMs)),
    }),
    createDefenseBot({ seat, difficulty, data }),
  ];
  return {
    seat,
    act: (world) => parts.flatMap((part) => part.act(world)),
  };
}
