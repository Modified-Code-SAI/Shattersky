/**
 * The simulation's random numbers.
 *
 * Every random choice in a match comes from here, seeded by the match seed, so
 * the same match plays out the same way on every machine. The generator is
 * sfc32. Its state is four whole numbers kept inside the simulation state, so
 * it is saved, restored and checksummed with everything else.
 *
 * Never use Math.random in the simulation.
 */

/** The generator's state: four whole numbers, each from -2^31 to 2^31 - 1. */
export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

/** Makes a generator from a seed. Any whole number works. */
export function seedRng(seed: number): RngState {
  // splitmix32 spreads the seed over the state.
  let s = seed | 0;
  const next = (): number => {
    s = (s + 0x9e3779b9) | 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) | 0;
  };
  const state: RngState = { a: next(), b: next(), c: next(), d: 1 };
  for (let i = 0; i < 12; i++) nextU32(state);
  return state;
}

/** The next random whole number from 0 to 4294967295. */
export function nextU32(state: RngState): number {
  const t = (((state.a + state.b) | 0) + state.d) | 0;
  state.d = (state.d + 1) | 0;
  state.a = state.b ^ (state.b >>> 9);
  state.b = (state.c + (state.c << 3)) | 0;
  state.c = (state.c << 21) | (state.c >>> 11);
  state.c = (state.c + t) | 0;
  return t >>> 0;
}

/** A random whole number from 0 to `n` - 1, every value equally likely. */
export function nextInt(state: RngState, n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 4294967296) {
    throw new RangeError(`nextInt needs a whole number from 1 to 4294967296, got ${n}`);
  }
  // Throw away the few top values that would make some results likelier.
  const limit = 4294967296 - (4294967296 % n);
  let value = nextU32(state);
  while (value >= limit) value = nextU32(state);
  return value % n;
}

/** A random whole number from `low` to `high`, both included. */
export function nextRange(state: RngState, low: number, high: number): number {
  return low + nextInt(state, high - low + 1);
}
