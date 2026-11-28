/**
 * The soak's own dice.
 *
 * The soak makes up commands at random, and it must make up exactly the same
 * ones on every machine and in every browser, so that their results can be
 * compared. These dice use whole-number steps only, so they roll the same
 * everywhere. They are separate from the simulation's generator on purpose: a
 * change to the simulation must not change what the soak throws at it.
 */
export interface Dice {
  /** A whole number from 0 to 4294967295. */
  u32(): number;
  /** A whole number from 0 up to, but not including, `limit`. */
  below(limit: number): number;
  /** A whole number from `low` to `high`, both included. */
  between(low: number, high: number): number;
  /** True this many times in a thousand. */
  chance(permille: number): boolean;
  /** One entry of a list that is not empty. */
  pick<T>(list: readonly T[]): T;
}

export function createDice(seed: number): Dice {
  let state = seed >>> 0;
  const u32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  const below = (limit: number): number => (limit <= 1 ? 0 : u32() % limit);
  return {
    u32,
    below,
    between: (low, high) => low + below(high - low + 1),
    chance: (permille) => below(1000) < permille,
    pick: <T>(list: readonly T[]): T => {
      const item = list[below(list.length)];
      if (item === undefined) throw new Error('The dice were asked to pick from an empty list.');
      return item;
    },
  };
}

/** Folds one more whole number into a running digest. The same on every machine. */
export function fold(digest: number, value: number): number {
  let h = (digest ^ (value >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) + 0x9e3779b9) >>> 0;
}
