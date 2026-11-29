/**
 * The field: every raid a balance run plays.
 *
 * A balance run sets many armies against many strongholds and looks at who
 * comes out ahead. The field is the list of those match-ups. It is built from
 * the game data alone, so a new unit or defense joins the field the moment it
 * is added to the data.
 */
import { indexGameData, type DataIndex, type GameData, type UnitDef } from '@shattersky/data';
import type { InvocationStockView, SquadStockView } from '@shattersky/protocol';
import type { Difficulty } from '../bots/raid-bot.ts';
import { invocationsToBring } from '../bots/tactics.ts';
import { PATTERN_IDS, kitFor, type PatternId } from '../layouts/patterns.ts';

/** An army: the squads one Warden brings to a raid. */
export interface Army {
  /** For example `2 kindling + 2 glintshot`. */
  readonly id: string;
  readonly squads: readonly SquadStockView[];
  /** Army capacity used. */
  readonly capacity: number;
  /** The share of that capacity each unit type takes, in thousandths. */
  readonly shares: Readonly<Record<string, number>>;
}

/** Which defenses a stronghold is built with. */
export interface DefenseMix {
  /** `full` for everything the tier allows, or for example `3 boltTurret`. */
  readonly id: string;
  /** How many of each defense. Undefined means all the tier allows. */
  readonly counts: Readonly<Record<string, number>> | undefined;
  /** What the defenses cost to build, in Skystone. */
  readonly cost: number;
}

/**
 * Whose Paragon is in a raid. A Warden has one Paragon, and sending it on a
 * raid leaves the stronghold without it, so a raid may have one on both
 * sides, on one side only, or on neither.
 */
export const PARAGON_SIDES = ['both', 'raider', 'home', 'neither'] as const;

/** `raider`: only the raider brought one. `home`: only the stronghold has one. */
export type ParagonSides = (typeof PARAGON_SIDES)[number];

/** One raid of the field. */
export interface Job {
  readonly tier: number;
  readonly pattern: PatternId;
  readonly mix: DefenseMix;
  readonly army: Army;
  /** Picks the variation of the stronghold, the bot's choices and the raid's dice. */
  readonly seed: number;
  readonly difficulty: Difficulty;
  /**
   * True plays the whole game: the raider carries Invocations, the defender
   * uses the Warden powers, and each side has its Paragon or not as
   * `paragons` says. False plays squads against buildings and nothing else.
   */
  readonly powers: boolean;
  /** Whose Paragon is in the raid. Always `neither` when `powers` is false. */
  readonly paragons: ParagonSides;
  /** False builds the stronghold without its traps. */
  readonly traps: boolean;
}

export interface FieldOptions {
  /** The Ascension tiers to play at. Attacker and defender are always of the same tier. */
  readonly tiers: readonly number[];
  /** How many variations of each stronghold to raid. */
  readonly seeds: number;
  readonly difficulty: Difficulty;
  /** The first seed. Change it to play a different set of raids. */
  readonly firstSeed?: number;
  readonly patterns?: readonly PatternId[];
  /**
   * False leaves out Paragons, Invocations and Warden powers, to see what the
   * squads and the buildings do on their own. Defaults to true.
   */
  readonly powers?: boolean;
  /**
   * Whose Paragon is in every raid. Leave it out for an even share of all
   * four: each variation of a stronghold is raided in the next one in turn,
   * so four variations play each once.
   */
  readonly paragons?: ParagonSides;
  /**
   * False leaves the traps out of every stronghold, to see what they are
   * worth. Defaults to true.
   */
  readonly traps?: boolean;
  /**
   * False leaves out the defense duels, which are four raids in ten of a run.
   * For when only the units and the patterns are being judged. Defaults to true.
   */
  readonly duels?: boolean;
  /**
   * Units to leave out of every army, by id. For judging the others while
   * one unit is not tuned yet and would be in every winning army.
   */
  readonly without?: readonly string[];
}

/** What a Warden brings to a raid besides squads, on either side of it. */
export interface PowerKit {
  /** The raider's Paragon. */
  readonly raider: string | null;
  /** The Paragon that guards the stronghold. */
  readonly guard: string | null;
  /** The Invocations the raider carries. */
  readonly invocations: readonly InvocationStockView[];
}

/**
 * How many Invocations a Warden of a tier carries: what its Invocation Forge
 * holds, with the Forge raised as far as the tier allows. None before the
 * tier that unlocks a Forge.
 */
export function invocationSlots(data: GameData, tier: number): number {
  let most = 0;
  for (const def of data.structures) {
    if (def.unlockTier > tier || (def.maxCount[tier - 1] ?? 0) < 1) continue;
    // A structure's level goes no higher than its Warden's tier.
    const level = def.levels[Math.min(tier, def.levels.length) - 1];
    most = Math.max(most, level?.invocationSlots ?? 0);
  }
  return most;
}

/**
 * The powers in play in one raid of the field. The seed picks each side's
 * Paragon, so every Paragon in the data meets every other, and `paragons`
 * says which sides have theirs in this raid. The raider's Invocation slots
 * are shared out evenly among the Invocations its tier has unlocked and the
 * bots know how to cast.
 */
export function powerKitFor(
  data: GameData,
  tier: number,
  seed: number,
  sides: ParagonSides = 'both',
): PowerKit {
  const paragons = data.paragons;
  const pick = (n: number): string | null =>
    paragons.length === 0 ? null : paragons[n % paragons.length]!.id;
  // The pair follows the seed as fast as the raider's Paragon does, but in a
  // different order, so that over enough seeds each pair meets each Paragon
  // on both sides.
  const choice = seed + Math.trunc(seed / Math.max(1, paragons.length));
  const unlocked = invocationsToBring(data.invocations, tier, choice);
  const invocations: InvocationStockView[] = [];
  if (unlocked.length > 0) {
    const slots = invocationSlots(data, tier);
    unlocked.forEach((def, i) => {
      // The first ones in the list take what is left over.
      const count = Math.floor(slots / unlocked.length) + (i < slots % unlocked.length ? 1 : 0);
      if (count > 0) invocations.push({ invocation: def.id, count });
    });
  }
  return {
    raider: sides === 'both' || sides === 'raider' ? pick(seed) : null,
    guard:
      sides === 'both' || sides === 'home'
        ? pick(Math.trunc(seed / Math.max(1, paragons.length)))
        : null,
    invocations,
  };
}

function unitsAt(data: GameData, tier: number): UnitDef[] {
  return data.units.filter((unit) => unit.unlockTier <= tier && unit.slot === 'army');
}

/** Fills an army up to a capacity from shares of it, in thousandths, by unit type. */
function muster(units: readonly UnitDef[], shares: readonly number[], capacity: number): Army {
  const counts = units.map((unit, i) =>
    Math.floor((capacity * (shares[i] ?? 0)) / (1000 * unit.capacity)),
  );
  let used = counts.reduce((sum, count, i) => sum + count * units[i]!.capacity, 0);
  // What is left over goes to whichever unit is furthest below its share and still fits.
  for (;;) {
    let pick = -1;
    let pickShort = -Infinity;
    units.forEach((unit, i) => {
      if ((shares[i] ?? 0) === 0 || used + unit.capacity > capacity) return;
      const short = (capacity * (shares[i] ?? 0)) / 1000 - counts[i]! * unit.capacity;
      if (short > pickShort) {
        pick = i;
        pickShort = short;
      }
    });
    if (pick < 0) break;
    counts[pick]! += 1;
    used += units[pick]!.capacity;
  }
  const squads: SquadStockView[] = [];
  const realShares: Record<string, number> = {};
  units.forEach((unit, i) => {
    const count = counts[i] ?? 0;
    if (count === 0) return;
    squads.push({ unitType: unit.id, count });
    realShares[unit.id] = Math.round((count * unit.capacity * 1000) / Math.max(1, used));
  });
  return {
    id: squads.map((stock) => `${stock.count} ${stock.unitType}`).join(' + '),
    squads,
    capacity: used,
    shares: realShares,
  };
}

/**
 * The armies a Warden of a tier could bring, as a spread of mixes.
 *
 * With up to three unit types that is every mix in quarter steps: all of
 * one, three quarters and a quarter, half and half, and so on. With more it
 * is every army of one type, every pair in quarter steps, and one even mix of
 * everything. The three-to-one pairs are there for the units that are brought
 * a few at a time, such as a wall breaker. Each army fills the tier's
 * capacity as nearly as it can, and a mix that cannot fill nine tenths of it
 * is left out.
 */
export function armiesFor(data: GameData, tier: number): Army[] {
  const index = indexGameData(data);
  const capacity = index.tier(tier)?.armyCapacity ?? 0;
  const units = unitsAt(data, tier);
  const mixes: number[][] = [];
  if (units.length <= 3) {
    const walk = (at: number, left: number, shares: number[]): void => {
      if (at === units.length - 1) {
        mixes.push([...shares, left]);
        return;
      }
      for (let share = 0; share <= left; share += 250)
        walk(at + 1, left - share, [...shares, share]);
    };
    if (units.length > 0) walk(0, 1000, []);
  } else {
    units.forEach((_, i) => mixes.push(units.map((_unit, j) => (i === j ? 1000 : 0))));
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        for (const share of [750, 500, 250]) {
          mixes.push(units.map((_unit, k) => (k === i ? share : k === j ? 1000 - share : 0)));
        }
      }
    }
    mixes.push(units.map(() => Math.floor(1000 / units.length)));
  }
  const armies: Army[] = [];
  for (const shares of mixes) {
    const army = muster(units, shares, capacity);
    // Squads come in whole numbers, so some mixes cannot fill the capacity.
    // One that leaves more than a tenth of it empty is an army nobody would
    // bring, and comparing it with a full one would say nothing about its units.
    if (army.capacity * 10 < capacity * 9) continue;
    if (!fights(army, index)) continue;
    if (army.squads.length > 0 && !armies.some((other) => other.id === army.id)) armies.push(army);
  }
  return armies;
}

/**
 * True when an army holds a squad that can attack. A raid is over the moment
 * nobody is left who can, so an army of healers alone is no army.
 */
function fights(army: Army, index: DataIndex): boolean {
  return army.squads.some((stock) => index.unit(stock.unitType)?.attack !== undefined);
}

/** The armies of one unit type, and the even mix: the ones the defense duels are fought with. */
export function coreArmiesFor(data: GameData, tier: number): Army[] {
  const units = unitsAt(data, tier);
  const index = indexGameData(data);
  const capacity = index.tier(tier)?.armyCapacity ?? 0;
  const armies = units.map((_, i) =>
    muster(
      units,
      units.map((_unit, j) => (i === j ? 1000 : 0)),
      capacity,
    ),
  );
  if (units.length > 1) {
    armies.push(
      muster(
        units,
        units.map(() => Math.floor(1000 / units.length)),
        capacity,
      ),
    );
  }
  return armies.filter(
    (army, i) =>
      army.squads.length > 0 &&
      fights(army, index) &&
      armies.findIndex((a) => a.id === army.id) === i,
  );
}

function costOf(index: DataIndex, type: string): number {
  return index.structure(type)?.levels[0]?.cost.skystone ?? 0;
}

/**
 * Pairs of defense sets that cost the same and each hold one type of
 * defense: three Bolt Turrets against two Watchspires, say. Raiding a
 * stronghold built with one and then the other shows which defense is the
 * better buy. A pair is only made where the tier allows both sets.
 */
export function defenseDuelsFor(data: GameData, tier: number): [DefenseMix, DefenseMix][] {
  const index = indexGameData(data);
  // A defense that shoots only at the air has nothing to say to an army on
  // foot, so a duel would only show that. It is judged by what the flyers do
  // with it in the strongholds and without it.
  const defenses = data.structures.filter(
    (def) =>
      def.category === 'defense' &&
      def.unlockTier <= tier &&
      costOf(index, def.id) > 0 &&
      def.weapon?.hits !== 'air',
  );
  const duels: [DefenseMix, DefenseMix][] = [];
  for (let i = 0; i < defenses.length; i++) {
    for (let j = i + 1; j < defenses.length; j++) {
      const a = defenses[i]!;
      const b = defenses[j]!;
      // The dearest budget both can spend exactly.
      let best: [number, number] | null = null;
      for (let na = 1; na <= (a.maxCount[tier - 1] ?? 0); na++) {
        for (let nb = 1; nb <= (b.maxCount[tier - 1] ?? 0); nb++) {
          if (na * costOf(index, a.id) === nb * costOf(index, b.id)) best = [na, nb];
        }
      }
      if (best === null) continue;
      const cost = best[0] * costOf(index, a.id);
      duels.push([
        { id: `${best[0]} ${a.id}`, counts: { [a.id]: best[0] }, cost },
        { id: `${best[1]} ${b.id}`, counts: { [b.id]: best[1] }, cost },
      ]);
    }
  }
  return duels;
}

/** Every defense a full stronghold of the tier builds, and what they cost together. */
export function fullMix(data: GameData, tier: number): DefenseMix {
  const index = indexGameData(data);
  let cost = 0;
  for (const type of kitFor(data, tier).defenses) cost += costOf(index, type);
  return { id: 'full', counts: undefined, cost };
}

/** Lists every raid of a balance run, in a fixed order. */
export function buildField(data: GameData, options: FieldOptions): Job[] {
  const jobs: Job[] = [];
  const patterns = options.patterns ?? PATTERN_IDS;
  const firstSeed = options.firstSeed ?? 1;
  const powers = options.powers ?? true;
  const traps = options.traps ?? true;
  const { difficulty } = options;
  // Only the armies change. The strongholds are laid out for the whole game.
  const without = options.without ?? [];
  const fielded =
    without.length === 0
      ? data
      : { ...data, units: data.units.filter((unit) => !without.includes(unit.id)) };
  for (const tier of options.tiers) {
    const full = fullMix(data, tier);
    const armies = armiesFor(fielded, tier);
    const duelMixes: DefenseMix[] = [];
    for (const duel of options.duels === false ? [] : defenseDuelsFor(data, tier)) {
      for (const mix of duel) {
        if (!duelMixes.some((other) => other.id === mix.id)) duelMixes.push(mix);
      }
    }
    const duelArmies = coreArmiesFor(fielded, tier);
    for (const pattern of patterns) {
      for (let s = 0; s < options.seeds; s++) {
        const seed = firstSeed + s;
        const paragons: ParagonSides = powers
          ? (options.paragons ?? PARAGON_SIDES[s % PARAGON_SIDES.length]!)
          : 'neither';
        for (const army of armies) {
          jobs.push({ tier, pattern, mix: full, army, seed, difficulty, powers, paragons, traps });
        }
        for (const mix of duelMixes) {
          for (const army of duelArmies) {
            jobs.push({ tier, pattern, mix, army, seed, difficulty, powers, paragons, traps });
          }
        }
      }
    }
  }
  return jobs;
}
