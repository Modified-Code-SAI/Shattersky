/**
 * Fixed-point arithmetic: the only maths the simulation may do on positions.
 *
 * A `Fixed` is a whole number of 1/65536ths (see `@shattersky/protocol`).
 * Every function here takes whole numbers and returns whole numbers, using
 * only +, -, *, / and square root, which every machine works out the same way.
 * Nothing here calls Math.sin, Math.cos or the other functions whose last
 * digits can differ between machines.
 *
 * Limits: products must stay below 2^53, where JavaScript numbers stop being
 * exact. That allows distances up to about 1,000 tiles, far more than an
 * island needs.
 */
import { ANGLE_TURN, type Angle, type Fixed } from '@shattersky/protocol';
import { ARCTANGENT, SINE_QUARTER } from './trig-tables.ts';

export const ONE = 65536 as Fixed;
export const ZERO = 0 as Fixed;

const QUARTER_TURN = ANGLE_TURN / 4;

/**
 * Drops the fraction, rounding toward zero. The `+ 0` turns "negative zero"
 * into plain zero, so the state never holds a value that a save would change.
 */
function whole(value: number): number {
  return Math.trunc(value) + 0;
}

/** a + b. */
export function add(a: Fixed, b: Fixed): Fixed {
  return (a + b) as Fixed;
}

/** a - b. */
export function sub(a: Fixed, b: Fixed): Fixed {
  return (a - b) as Fixed;
}

/** The value with its sign flipped. */
export function neg(a: Fixed): Fixed {
  return (0 - a) as Fixed;
}

/** a times b, rounded toward zero. */
export function mul(a: Fixed, b: Fixed): Fixed {
  return whole((a * b) / 65536) as Fixed;
}

/** a divided by b, rounded toward zero. */
export function div(a: Fixed, b: Fixed): Fixed {
  if (b === 0) throw new RangeError('Fixed-point division by zero');
  return whole((a * 65536) / b) as Fixed;
}

/** A `Fixed` times a whole number, divided by a whole number, rounded toward zero. */
export function scale(a: Fixed, numerator: number, denominator: number): Fixed {
  if (denominator === 0) throw new RangeError('Fixed-point division by zero');
  return whole((a * numerator) / denominator) as Fixed;
}

export function min(a: Fixed, b: Fixed): Fixed {
  return a < b ? a : b;
}

export function max(a: Fixed, b: Fixed): Fixed {
  return a > b ? a : b;
}

export function clamp(value: Fixed, low: Fixed, high: Fixed): Fixed {
  return value < low ? low : value > high ? high : value;
}

/** The whole tiles in a `Fixed`, rounded down. */
export function floorToInt(a: Fixed): number {
  return Math.floor(a / 65536);
}

/**
 * The largest whole number whose square is not above `n`. `n` must be a whole
 * number from 0 to 2^53.
 */
export function isqrt(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new RangeError('Square root requires a non-negative safe integer');
  }
  // Math.sqrt gives a first guess. The loops make the answer exact.
  let root = Math.floor(Math.sqrt(n));
  while (root * root > n) root -= 1;
  while ((root + 1) * (root + 1) <= n) root += 1;
  return root;
}

/** Square root of a `Fixed`. */
export function sqrt(a: Fixed): Fixed {
  return isqrt(a * 65536) as Fixed;
}

/** The squared length of (dx, dy), as a plain whole number for comparing distances. */
export function lengthSq(dx: Fixed, dy: Fixed): number {
  return dx * dx + dy * dy;
}

/** The length of (dx, dy). */
export function length(dx: Fixed, dy: Fixed): Fixed {
  return isqrt(dx * dx + dy * dy) as Fixed;
}

/** Sine of a quarter-turn angle from 0 to 16384, by table with blending between entries. */
function sineQuarter(angle: number): number {
  const index = angle >> 4;
  const low = SINE_QUARTER[index] ?? 0;
  if (index >= 1024) return low;
  const high = SINE_QUARTER[index + 1] ?? low;
  return low + whole(((high - low) * (angle & 15)) / 16);
}

/** Sine of an angle. Any whole number is accepted and wrapped into one turn. */
export function sin(angle: Angle): Fixed {
  const wrapped = angle & (ANGLE_TURN - 1);
  const quadrant = wrapped >> 14;
  const rest = wrapped & (QUARTER_TURN - 1);
  switch (quadrant) {
    case 0:
      return sineQuarter(rest) as Fixed;
    case 1:
      return sineQuarter(QUARTER_TURN - rest) as Fixed;
    case 2:
      return (0 - sineQuarter(rest)) as Fixed;
    default:
      return (0 - sineQuarter(QUARTER_TURN - rest)) as Fixed;
  }
}

/** Cosine of an angle. */
export function cos(angle: Angle): Fixed {
  return sin(angle + QUARTER_TURN);
}

/**
 * The direction of (x, y) as an angle: 0 east, 16384 north. Accurate to about
 * a twentieth of a degree. (0, 0) gives 0.
 */
export function atan2(y: Fixed, x: Fixed): Angle {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  let angle: number;
  if (ax >= ay) {
    angle = ARCTANGENT[whole((ay * 1024) / ax)] ?? 0;
  } else {
    angle = QUARTER_TURN - (ARCTANGENT[whole((ax * 1024) / ay)] ?? 0);
  }
  if (x < 0) angle = ANGLE_TURN / 2 - angle;
  if (y < 0) angle = ANGLE_TURN - angle;
  return angle & (ANGLE_TURN - 1);
}
