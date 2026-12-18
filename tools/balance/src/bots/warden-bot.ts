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
import {
  TICK_RATE,
  type Command,
  type IslandId,
  type PlayerId,
  type PlayerView,
  type TeamPingKind,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import { carryRoomOf, nextInt, seedRng, weaponOf } from '@shattersky/sim';
import type { PatternId } from '../layouts/patterns.ts';
import { createBuilderBot } from './builder-bot.ts';
import { createDefenseBot } from './defense-bot.ts';
import {
  invocationsForPersonality,
  personalityForSeat,
  personalityProfile,
  type BotPersonalityId,
} from './personalities.ts';
import { partOf } from './plan.ts';
import { createRaidBot, type Bot, type Difficulty } from './raid-bot.ts';

/** Tactical ping delivered from a human teammate to a bot partner. */
export interface BotTeamPing {
  readonly from: PlayerId;
  readonly kind: TeamPingKind;
  readonly island: IslandId;
  readonly at: Vec2 | null;
  readonly target: PlayerId | null;
}

/** A Warden bot with optional team-ping awareness. */
export interface TeamAwareBot extends Bot {
  onTeamPing?(ping: BotTeamPing): void;
}

export interface WardenBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  /** Seeds its stronghold and its choices. Has nothing to do with the match's seed. */
  readonly seed: number;
  readonly data?: GameData;
  /** The stronghold pattern to build. Left out, the level and the seed choose one. */
  readonly pattern?: PatternId;
  /**
   * Rival AI personality archetype (`'rusher' | 'architect' | 'combo'`).
   * Left out, `personalityForSeat(seat, seed)` chooses one deterministically.
   */
  readonly personality?: BotPersonalityId;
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
 * The base army a veteran or a master raises at each tier: the share of its
 * army room each troop gets. Across tiers I–V (plus the Siege Tortoise in the
 * siege slot), every unit type in the game is represented; `counterMix` then
 * shifts these shares against each rival's actual defenses.
 */
export const ARMY_MIX: readonly Readonly<Record<string, number>>[] = [
  { kindling: 0.5, glintshot: 0.5 },
  { cragback: 0.28, kindling: 0.26, glintshot: 0.26, tuskram: 0.1, magpie: 0.1 },
  {
    cragback: 0.2,
    glintshot: 0.2,
    flarecaster: 0.2,
    vaulter: 0.14,
    thunderManta: 0.14,
    kindling: 0.12,
  },
  {
    cragback: 0.16,
    skywhale: 0.18,
    phasewalker: 0.2,
    flarecaster: 0.18,
    glintshot: 0.14,
    mendwing: 0.14,
  },
  {
    colossus: 0.24,
    skywhale: 0.18,
    phasewalker: 0.18,
    flarecaster: 0.16,
    glintshot: 0.12,
    mendwing: 0.12,
  },
];

/**
 * Adapts the base tier army mix to counter rivals' visible strongholds:
 * - Heavy walls / Bastion Towers -> Tuskram, Vaulter, Phasewalker
 * - Light anti-air coverage -> Thunder Manta, Skywhale
 * - Exposed collectors/stores -> Magpie
 * - Single-target tower lines -> Cragback / Colossus + Mendwing
 */
export function counterMix(
  world: WorldView,
  seat: number,
  tier: number,
  index: DataIndex,
): Readonly<Record<string, number>> {
  const base = ARMY_MIX[Math.min(Math.max(1, tier), ARMY_MIX.length) - 1] ?? {};
  if (tier <= 1) return base;
  const self = world.players[seat];
  if (self === undefined) return base;
  const rivals = world.players.filter((other) => other.id !== seat && other.team !== self.team);
  if (rivals.length === 0) return base;

  let walls = 0;
  let bastions = 0;
  let defenses = 0;
  let antiAir = 0;
  let singleTarget = 0;
  let exposedResources = 0;

  for (const rival of rivals) {
    const islandDefenses: { cx: number; cy: number; range: number }[] = [];
    const islandResources: { cx: number; cy: number }[] = [];
    for (const s of world.structures) {
      if (s.island !== rival.id || s.state === 'destroyed' || s.hidden) continue;
      const def = index.structure(s.type);
      if (def === undefined) continue;
      const turned = s.facing === 1 || s.facing === 3;
      const w = turned ? def.footprint.h : def.footprint.w;
      const h = turned ? def.footprint.w : def.footprint.h;
      const cx = s.tile.tx + w / 2;
      const cy = s.tile.ty + h / 2;
      if (def.category === 'wall') {
        walls += 1;
      } else if (def.category === 'defense') {
        defenses += 1;
        if (s.type === 'bastionTower') bastions += 1;
        const weapon = weaponOf(def, s.mode);
        if (weapon !== undefined) {
          if (weapon.hits === 'air' || weapon.hits === 'both') antiAir += 1;
          const kind = weapon.delivery.kind;
          if (
            weapon.splashRadiusMilli === undefined &&
            kind !== 'cone' &&
            kind !== 'pulse' &&
            kind !== 'chain'
          ) {
            singleTarget += 1;
          }
          islandDefenses.push({ cx, cy, range: weapon.rangeMilli / 1000 + Math.max(w, h) / 2 });
        }
      } else if (def.category === 'resource') {
        islandResources.push({ cx, cy });
      }
    }
    for (const res of islandResources) {
      const covered = islandDefenses.some((d) => {
        const dx = res.cx - d.cx;
        const dy = res.cy - d.cy;
        return dx * dx + dy * dy <= d.range * d.range;
      });
      if (!covered) exposedResources += 1;
    }
  }

  const n = rivals.length;
  const avgWalls = walls / n;
  const avgBastions = bastions / n;
  const avgDefenses = defenses / n;
  const avgAntiAir = antiAir / n;
  const avgSingleTarget = singleTarget / n;
  const avgExposedResources = exposedResources / n;

  const adjusted: Record<string, number> = { ...base };
  const boost = (unitType: string, amount: number): void => {
    const unit = index.unit(unitType);
    if (unit?.slot !== 'army' || unit.unlockTier > tier) return;
    adjusted[unitType] = (adjusted[unitType] ?? 0) + amount;
  };

  // Heavy walls or Bastion Ramparts -> wall breakers and wall-bypassing squads.
  if (avgWalls >= 18 || (avgBastions >= 1 && avgWalls >= 10)) {
    if (tier === 2) boost('tuskram', 0.14);
    else if (tier === 3) {
      boost('vaulter', 0.14);
      boost('tuskram', 0.08);
    } else {
      boost('phasewalker', 0.12);
      boost('vaulter', 0.08);
    }
  }

  // Light anti-air -> air bombers and Skywhales.
  if (tier >= 3 && avgDefenses >= 2 && (avgAntiAir <= 2 || avgAntiAir / avgDefenses < 0.35)) {
    if (tier === 3) {
      boost('thunderManta', 0.16);
    } else {
      boost('skywhale', 0.14);
      boost('thunderManta', 0.1);
    }
  }

  // Exposed collectors/vaults -> Magpie raiders.
  if (avgExposedResources >= 2) {
    boost('magpie', tier <= 3 ? 0.12 : 0.08);
  }

  // Heavy single-target tower line -> armored tanks + Mendwing sustain.
  if (avgDefenses >= 3 && avgSingleTarget / avgDefenses >= 0.6) {
    if (tier < 5) boost('cragback', 0.12);
    else boost('colossus', 0.12);
    if (tier >= 4) boost('mendwing', 0.08);
  }

  let total = 0;
  for (const share of Object.values(adjusted)) total += share;
  if (total <= 0) return base;
  const normalized: Record<string, number> = {};
  for (const [unitType, share] of Object.entries(adjusted)) {
    normalized[unitType] = share / total;
  }
  return normalized;
}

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

interface GeneralOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  readonly seed: number;
  readonly index: DataIndex;
  readonly personality: BotPersonalityId;
  /** False for a stand-in bot, so a returning player finds their stronghold untouched. */
  readonly managesStronghold: boolean;
  /** The resources the builder at the same seat is saving for the next tier. */
  readonly saving: () => ResourceAmounts;
}

/** The part of a Warden bot that raises the army and sends it out. */
function createGeneral(options: GeneralOptions): TeamAwareBot {
  const { seat, difficulty, index, personality } = options;
  const profile = personalityProfile(personality);
  const armyBeforeSaving = profile.armyBeforeSaving;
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
    world: WorldView,
    player: PlayerView,
    tier: number,
    budget: { skystone: number; aether: number; starshards: number },
  ): UnitDef | undefined => {
    const room = player.armyCapacity - player.armyUsed;
    // Past its saving share of the army, a squad leaves the next tier's saved resources alone.
    const saved = player.armyUsed < armyBeforeSaving * player.armyCapacity ? {} : options.saving();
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
    const mix = counterMix(world, seat, tier, index);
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

  /** Free army capacity in a seat's Garrison Hall (0 if raided, unbuilt, or full). */
  const freeGarrisonOf = (world: WorldView, hostSeat: number): number => {
    const host = world.players[hostSeat];
    if (host?.raidedBy !== null) return 0;
    let garrisonCap = 0;
    for (const structure of world.structures) {
      if (structure.owner !== hostSeat) continue;
      if (structure.state !== 'active' && structure.state !== 'upgrading') continue;
      const def = index.structure(structure.type);
      if (def?.role !== 'holdsGarrison') continue;
      garrisonCap += def.levels[structure.level - 1]?.garrisonCapacity ?? 0;
    }
    if (garrisonCap === 0) return 0;
    const garrisonUsed = host.garrison.reduce(
      (sum, stock) => sum + stock.count * (index.unit(stock.unitType)?.capacity ?? 0),
      0,
    );
    return Math.max(0, garrisonCap - garrisonUsed);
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

  let lastTickSeen = 0;
  let attackPingTarget: PlayerId | null = null;
  let attackPingUntilTick = -1;
  let defendPingUntilTick = -1;
  let needResourcesUntilTick = -1;
  let lastAllyReinforceTick = -1000;

  const act = (world: WorldView): Command[] => {
    lastTickSeen = world.tick;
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

    // 2. Switch multi-mode defenses (Aether Repeater anti-air, Sunlance single/split).
    if (difficulty !== 'novice' && options.managesStronghold && player.raidedBy === null) {
      let rivalAirRoom = 0;
      let rivalArmyRoom = 0;
      let rivalSwarmRoom = 0;
      let rivalHeavyRoom = 0;
      for (const other of world.players) {
        if (other.team === player.team) continue;
        if (other.paragon !== null) rivalHeavyRoom += 10;
        for (const stock of other.squads) {
          const count = stock.count;
          if (count === 0) continue;
          const unit = index.unit(stock.unitType);
          if (unit === undefined) continue;
          if (unit.slot === 'siege') {
            rivalHeavyRoom += count * 12;
            continue;
          }
          if (unit.slot !== 'army') continue;
          const cap = count * unit.capacity;
          rivalArmyRoom += cap;
          if (unit.layer === 'air') rivalAirRoom += cap;
          if (unit.squadSize >= 3) rivalSwarmRoom += cap;
          if (partOf(unit) === 'tank') rivalHeavyRoom += cap;
        }
      }
      const wantAntiAir =
        rivalAirRoom >= 4 || (rivalArmyRoom > 0 && rivalAirRoom / rivalArmyRoom >= 0.2);
      const wantSplitBeam = rivalSwarmRoom > rivalHeavyRoom && rivalSwarmRoom >= 8;
      for (const structure of world.structures) {
        if (structure.owner !== seat || structure.island !== seat) continue;
        const def = index.structure(structure.type);
        if (def?.modes === undefined || def.modes.length < 2) continue;
        const currentModeId = structure.mode ?? def.modes[0]!.id;
        const currentWeapon = weaponOf(def, currentModeId);

        // Sunlance single (focused beam vs tanks/Paragons) vs split (chain beam vs swarms).
        const singleMode = def.modes.find((mode) => weaponOf(def, mode.id)?.focus !== undefined);
        const splitMode = def.modes.find(
          (mode) => weaponOf(def, mode.id)?.delivery.kind === 'chain',
        );
        if (singleMode !== undefined && splitMode !== undefined) {
          const desired = wantSplitBeam ? splitMode.id : singleMode.id;
          if (desired !== currentModeId) {
            commands.push({
              type: 'setStructureMode',
              structure: structure.id,
              mode: desired,
            });
          }
          continue;
        }

        // Ground vs air-and-ground modes (e.g. Aether Repeater).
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
      const unit = nextSquad(world, player, maxTier, budget);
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

      // 6. Garrison a defensive squad in our Garrison Hall, or reinforce a teammate's when ours is full.
      if (
        player.raid === null &&
        player.armyUsed - assignedCapacity >= Math.min(0.5, armyBeforeSaving) * player.armyCapacity
      ) {
        const guardRank = (unit: UnitDef): number => {
          const part = partOf(unit);
          return part === 'ranged' ? 0 : part === 'melee' ? 1 : part === 'tank' ? 2 : 3;
        };
        const pickGuard = (freeRoom: number): UnitDef | undefined =>
          index.data.units
            .filter(
              (unit) =>
                unit.slot === 'army' &&
                unit.capacity <= freeRoom &&
                partOf(unit) !== 'healer' &&
                partOf(unit) !== 'looter' &&
                (readyCounts.get(unit.id) ?? 0) >= 1,
            )
            .sort((a, b) => guardRank(a) - guardRank(b) || b.capacity - a.capacity)[0];

        const ownFree = freeGarrisonOf(world, seat);
        const ownGuard = ownFree > 0 ? pickGuard(ownFree) : undefined;
        if (ownGuard !== undefined) {
          commands.push({ type: 'garrisonSquad', unitType: ownGuard.id, host: seat });
          readyCounts.set(ownGuard.id, (readyCounts.get(ownGuard.id) ?? 1) - 1);
          assignedCapacity += ownGuard.capacity;
        } else if (ownFree === 0) {
          // Our hall is full (or not built): reinforce an ally's Garrison Hall in 2v2.
          const allies = world.players
            .filter((other) => other.id !== seat && other.team === player.team)
            .map((other) => ({ id: other.id, free: freeGarrisonOf(world, other.id) }))
            .filter((entry) => entry.free > 0)
            .sort((a, b) => b.free - a.free || a.id - b.id);
          for (const ally of allies) {
            const allyGuard = pickGuard(ally.free);
            if (allyGuard === undefined) continue;
            commands.push({ type: 'garrisonSquad', unitType: allyGuard.id, host: ally.id });
            readyCounts.set(allyGuard.id, (readyCounts.get(allyGuard.id) ?? 1) - 1);
            assignedCapacity += allyGuard.capacity;
            break;
          }
        }
      }

      // 7. Research the troops and Invocations it fields that can still go up a level.
      const saved = options.saving();
      if (player.researching === null && works(world, 'researches')) {
        const held = roomHeld(player);
        interface ResearchCandidate {
          readonly id: string;
          readonly level: number;
          readonly priority: number;
          readonly cost: ResourceAmounts;
        }
        const candidates: ResearchCandidate[] = [];
        const canAfford = (cost: ResourceAmounts): boolean =>
          budget.aether >= (cost.aether ?? 0) + RESEARCH_RESERVE + (saved.aether ?? 0) &&
          budget.skystone >= (cost.skystone ?? 0) + (saved.skystone ?? 0) &&
          budget.starshards >= (cost.starshards ?? 0) + (saved.starshards ?? 0);

        for (const [unitType, room] of held.entries()) {
          const unit = index.unit(unitType);
          if (unit === undefined || unit.unlockTier > player.tier) continue;
          const level = player.research.find((entry) => entry.subject === unit.id)?.level ?? 1;
          const next = unit.levels[level];
          if (next?.researchCost === undefined || level + 1 > player.tier) continue;
          if (!canAfford(next.researchCost)) continue;
          candidates.push({ id: unit.id, level, priority: room, cost: next.researchCost });
        }

        // Also research Invocations we carry or bring for our personality at this tier.
        const invIds = new Set<string>(
          invocationsForPersonality(
            index.data.invocations,
            player.tier,
            personality,
            options.seed,
          ).map((d) => d.id),
        );
        for (const stock of player.invocations) {
          if (stock.count > 0) invIds.add(stock.invocation);
        }
        const invPriority = Math.max(12, Math.round(player.armyCapacity * 0.2));
        for (const invId of invIds) {
          const inv = index.invocation(invId);
          if (inv === undefined || inv.unlockTier > player.tier) continue;
          const level = player.research.find((entry) => entry.subject === inv.id)?.level ?? 1;
          const upgrade = inv.upgrades?.[level - 1];
          if (upgrade === undefined || level + 1 > player.tier) continue;
          if (!canAfford(upgrade.researchCost)) continue;
          candidates.push({
            id: inv.id,
            level,
            priority: invPriority,
            cost: upgrade.researchCost,
          });
        }

        candidates.sort(
          (a, b) => a.level - b.level || b.priority - a.priority || (a.id < b.id ? -1 : 1),
        );
        const pick = candidates[0];
        if (pick !== undefined) {
          commands.push({ type: 'startResearch', subject: pick.id });
          budget.aether -= pick.cost.aether ?? 0;
          budget.skystone -= pick.cost.skystone ?? 0;
          budget.starshards -= pick.cost.starshards ?? 0;
        }
      }
      // 8. Carry one of each of the pair of Invocations its personality picked, up to Forge capacity.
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
          const wanted = invocationsForPersonality(
            index.data.invocations,
            player.tier,
            personality,
            options.seed,
          ).find(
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

    // 9. Team cooperation: aid partner when raided, share surplus on ping, and lend idle Wisps.
    const partners = world.players.filter(
      (other) => other.id !== seat && other.team === player.team,
    );
    for (const partner of partners) {
      // Lend a free Wisp if partner is actively upgrading/building and we have 2+ free Wisps.
      const partnerWorking = world.structures.some(
        (s) =>
          s.owner === partner.id &&
          s.state !== 'destroyed' &&
          (s.state === 'building' || s.state === 'upgrading'),
      );
      if (
        partnerWorking &&
        player.lentWispTo === null &&
        player.wisps - player.wispsBusy >= 2 &&
        world.match.mode !== 'provingGround' &&
        world.match.mode !== 'campaign'
      ) {
        commands.push({ type: 'lendWisp', recipient: partner.id });
      }

      // Respond to a teammate's "Need resources" ping if we hold comfortable surplus.
      if (
        needResourcesUntilTick >= world.tick &&
        world.tick >= player.resourceAidReadyTick &&
        world.match.mode !== 'provingGround' &&
        world.match.mode !== 'campaign'
      ) {
        const res =
          player.resources.skystone >= Math.max(300, Math.floor(player.storage.skystone * 0.5)) &&
          partner.storage.skystone - partner.resources.skystone >= 100
            ? 'skystone'
            : player.resources.aether >= Math.max(250, Math.floor(player.storage.aether * 0.5)) &&
                partner.storage.aether - partner.resources.aether >= 100
              ? 'aether'
              : null;
        if (res !== null) {
          commands.push({
            type: 'sendResources',
            recipient: partner.id,
            resource: res,
            amount: 250,
          });
          needResourcesUntilTick = -1;
        }
      }

      // Active ally defense when partner is under active assault!
      const partnerRaid = world.raids.find((r) => r.island === partner.id && r.phase === 'assault');
      if (partnerRaid !== undefined) {
        const partnerIsland = world.islands[partner.id];
        if (partnerIsland !== undefined) {
          // Send our Champion if it is standing idle at home.
          const hero =
            player.paragon?.unit == null
              ? undefined
              : world.units.find((u) => u.id === player.paragon?.unit);
          if (
            hero?.island === seat &&
            player.raid === null &&
            (defendPingUntilTick >= world.tick || partnerRaid.destroyed > 0)
          ) {
            commands.push({
              type: 'aidParagon',
              island: partner.id,
              at: { x: partnerIsland.centre.x, y: partnerIsland.centre.y },
            });
          }
          // Drop one emergency reinforcement squad if partner is taking heavy hits or pinged defend.
          if (
            defendPingUntilTick >= world.tick &&
            world.tick >= lastAllyReinforceTick + 5 * TICK_RATE
          ) {
            const capLimit = Math.floor(
              ((index.tier(player.tier)?.armyCapacity ?? 0) * 350) / 1000,
            );
            const squadPick = index.data.units
              .filter(
                (unit) =>
                  unit.slot === 'army' &&
                  unit.capacity <= capLimit &&
                  partOf(unit) !== 'healer' &&
                  (readyCounts.get(unit.id) ?? 0) >= 1,
              )
              .sort((a, b) => b.capacity - a.capacity)[0];
            if (squadPick !== undefined) {
              lastAllyReinforceTick = world.tick;
              readyCounts.set(squadPick.id, (readyCounts.get(squadPick.id) ?? 1) - 1);
              commands.push({
                type: 'reinforceAlly',
                island: partner.id,
                unitType: squadPick.id,
                at: { x: partnerIsland.centre.x, y: partnerIsland.centre.y },
              });
            }
          }
        }
      }
    }

    // Launch when the army stands ready, the truce is well over and the skyship is home.
    const atWar = world.match.phase === 'openWar' || world.match.phase === 'starfall';
    if (atWar && warSince < 0) warSince = world.tick;
    const graceSec = GRACE_S[difficulty] + (difficulty === 'novice' ? 0 : profile.extraGraceSec);
    const peace = warSince < 0 || world.tick < warSince + graceSec * TICK_RATE;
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
      const pingedTarget =
        attackPingUntilTick >= world.tick && attackPingTarget !== null
          ? world.players[attackPingTarget]
          : undefined;
      const readyShare = Math.max(
        0.45,
        Math.min(0.98, READY_SHARE[difficulty] * profile.armyThresholdScale),
      );
      const enough =
        ready >= readyShare * player.armyCapacity ||
        (pingedTarget !== undefined && ready >= 0.45 * player.armyCapacity);
      // Nothing more is coming: the queue is empty and nobody is healing.
      const all =
        ready > 0 && player.training.length + queuedNow === 0 && player.healing.length === 0;
      const full = all && player.armyCapacity - (player.armyUsed - assignedCapacity) < 4;
      if (fighters > 0 && (enough || full) && works(world, 'launchesRaids')) {
        const chosen =
          pingedTarget !== undefined &&
          pingedTarget.id !== seat &&
          pingedTarget.team !== player.team &&
          pingedTarget.shieldEndsTick === null
            ? pingedTarget
            : pickRival(world, player);
        if (chosen !== undefined) {
          askedTick = world.tick;
          if (chosen.id === attackPingTarget) attackPingUntilTick = -1;
          commands.push({ type: 'startRaid', target: chosen.id });
        }
      }
    }
    return commands;
  };

  return {
    seat,
    act,
    onTeamPing(ping: BotTeamPing) {
      const expire = lastTickSeen + 20 * TICK_RATE;
      if (ping.kind === 'attack') {
        attackPingTarget = ping.target ?? ping.island;
        attackPingUntilTick = expire;
      } else if (ping.kind === 'defend' || ping.kind === 'warning') {
        defendPingUntilTick = expire;
      } else if (ping.kind === 'needResources') {
        needResourcesUntilTick = expire;
      }
    },
  };
}

/** Creates a bot that plays one seat's whole match. */
export function createWardenBot(options: WardenBotOptions): TeamAwareBot {
  const data = options.data ?? GAME_DATA;
  const { seat, difficulty, seed } = options;
  const personality = options.personality ?? personalityForSeat(seat, seed);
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
          personality,
          ...(options.pattern === undefined ? {} : { pattern: options.pattern }),
        });
  const general = createGeneral({
    seat,
    difficulty,
    seed,
    index: indexGameData(data),
    personality,
    managesStronghold: options.builds !== false,
    saving: () => builder?.saving() ?? {},
  });
  const parts: Bot[] = [
    ...(builder === null ? [] : [builder]),
    general,
    createRaidBot({
      seat,
      difficulty,
      seed,
      data,
      trials,
      personality,
      // Enough of an imagined raid on every tick of the scout to play every
      // plan to its end, and a tenth more for the ticks that planning takes.
      ticksPerAct: Math.max(1, Math.ceil((trials * (scoutMs + assaultMs) * 1.1) / scoutMs)),
    }),
    createDefenseBot({ seat, difficulty, data, personality }),
  ];
  return {
    seat,
    act: (world) => parts.flatMap((part) => part.act(world)),
    onTeamPing: (ping) => general.onTeamPing?.(ping),
  };
}
