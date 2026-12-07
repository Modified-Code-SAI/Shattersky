import { ANGLE_TURN, fixedFromInt, fixedFromMilli, type Fixed } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { ARCTANGENT, SINE_QUARTER } from './trig-tables.ts';

const f = (value: number): Fixed => Math.round(value * 65536) as Fixed;

describe('fixed-point arithmetic', () => {
  it('multiplies and divides', () => {
    expect(fx.mul(f(1.5), f(2))).toBe(f(3));
    expect(fx.mul(f(-1.5), f(2))).toBe(f(-3));
    expect(fx.div(f(3), f(2))).toBe(f(1.5));
    expect(fx.div(f(1), f(3))).toBe(21845);
    expect(fx.scale(f(3), 1, 20)).toBe(9830);
  });

  it('rounds toward zero, the same for negative numbers', () => {
    expect(fx.mul(1 as Fixed, 1 as Fixed)).toBe(0);
    // Plain zero, never "negative zero".
    expect(Object.is(fx.mul(-1 as Fixed, 1 as Fixed), 0)).toBe(true);
    expect(Object.is(fx.div(-1 as Fixed, f(3)), 0)).toBe(true);
    expect(Object.is(fx.neg(fx.ZERO), 0)).toBe(true);
    expect(fx.div(f(-1), f(3))).toBe(-21845);
  });

  it('never produces a fraction', () => {
    const values = [f(0.1), f(7.77), f(-3.3), f(21.999), 1 as Fixed, f(300)];
    for (const a of values) {
      for (const b of values) {
        expect(Number.isInteger(fx.mul(a, b))).toBe(true);
        expect(Number.isInteger(fx.div(a, b))).toBe(true);
        expect(Number.isInteger(fx.length(a, b))).toBe(true);
        expect(Number.isInteger(fx.atan2(a, b))).toBe(true);
      }
    }
  });

  it('refuses to divide by zero', () => {
    expect(() => fx.div(fx.ONE, fx.ZERO)).toThrow(RangeError);
  });

  it('clamps and floors', () => {
    expect(fx.clamp(f(5), f(0), f(3))).toBe(f(3));
    expect(fx.clamp(f(-5), f(0), f(3))).toBe(f(0));
    expect(fx.floorToInt(f(2.75))).toBe(2);
    expect(fx.floorToInt(f(-0.25))).toBe(-1);
  });
});

describe('square roots', () => {
  it('finds exact whole roots', () => {
    expect(fx.isqrt(0)).toBe(0);
    expect(fx.isqrt(1)).toBe(1);
    expect(fx.isqrt(15)).toBe(3);
    expect(fx.isqrt(16)).toBe(4);
    expect(fx.isqrt(17)).toBe(4);
  });

  it('stays exact for very large numbers', () => {
    const root = 94906265;
    expect(fx.isqrt(root * root)).toBe(root);
    expect(fx.isqrt(root * root - 1)).toBe(root - 1);
    expect(fx.isqrt(root * root + 1)).toBe(root);
  });

  it('throws RangeError for negative and non-finite inputs without hanging', () => {
    expect(() => fx.isqrt(-1)).toThrow(RangeError);
    expect(() => fx.isqrt(Number.NaN)).toThrow(RangeError);
    expect(() => fx.isqrt(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => fx.isqrt(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });

  it('measures lengths', () => {
    expect(fx.length(fixedFromInt(3), fixedFromInt(4))).toBe(fixedFromInt(5));
    expect(fx.length(fixedFromInt(44), fixedFromInt(44))).toBe(4078003);
    expect(fx.sqrt(fixedFromInt(9))).toBe(fixedFromInt(3));
    expect(fx.sqrt(fixedFromMilli(250))).toBe(fixedFromMilli(500));
  });
});

describe('sine and cosine', () => {
  it('hits the exact values at the quarter turns', () => {
    expect(fx.sin(0)).toBe(0);
    expect(fx.sin(ANGLE_TURN / 4)).toBe(fx.ONE);
    expect(fx.sin(ANGLE_TURN / 2)).toBe(0);
    expect(fx.sin((ANGLE_TURN * 3) / 4)).toBe(fx.neg(fx.ONE));
    expect(fx.cos(0)).toBe(fx.ONE);
    expect(fx.cos(ANGLE_TURN / 4)).toBe(0);
    expect(fx.cos(ANGLE_TURN / 2)).toBe(fx.neg(fx.ONE));
  });

  it('wraps angles outside one turn', () => {
    expect(fx.sin(ANGLE_TURN + 1234)).toBe(fx.sin(1234));
    expect(fx.sin(-1234)).toBe(fx.neg(fx.sin(1234)));
  });

  it('stays close to the true curve all the way round', () => {
    let worst = 0;
    for (let angle = 0; angle < ANGLE_TURN; angle += 7) {
      const truth = Math.sin((angle / ANGLE_TURN) * Math.PI * 2);
      worst = Math.max(worst, Math.abs(fx.sin(angle) / 65536 - truth));
    }
    expect(worst).toBeLessThan(0.0001);
  });
});

describe('directions', () => {
  it('points east at 0 and turns toward north', () => {
    expect(fx.atan2(fx.ZERO, fx.ONE)).toBe(0);
    expect(fx.atan2(fx.ONE, fx.ONE)).toBe(ANGLE_TURN / 8);
    expect(fx.atan2(fx.ONE, fx.ZERO)).toBe(ANGLE_TURN / 4);
    expect(fx.atan2(fx.ZERO, fx.neg(fx.ONE))).toBe(ANGLE_TURN / 2);
    expect(fx.atan2(fx.neg(fx.ONE), fx.ZERO)).toBe((ANGLE_TURN * 3) / 4);
    expect(fx.atan2(fx.ZERO, fx.ZERO)).toBe(0);
  });

  it('stays close to the true direction everywhere', () => {
    let worst = 0;
    for (let step = 0; step < 720; step++) {
      const radians = (step / 720) * Math.PI * 2;
      const x = f(Math.cos(radians) * 13);
      const y = f(Math.sin(radians) * 13);
      const truth = (step / 720) * ANGLE_TURN;
      let error = Math.abs(fx.atan2(y, x) - truth);
      if (error > ANGLE_TURN / 2) error = ANGLE_TURN - error;
      worst = Math.max(worst, error);
    }
    // 12 angle units is about a fifteenth of a degree.
    expect(worst).toBeLessThan(12);
  });
});

describe('the committed tables', () => {
  it('have the expected size and end points', () => {
    expect(SINE_QUARTER).toHaveLength(1025);
    expect(SINE_QUARTER[0]).toBe(0);
    expect(SINE_QUARTER[1024]).toBe(65536);
    expect(ARCTANGENT).toHaveLength(1025);
    expect(ARCTANGENT[0]).toBe(0);
    expect(ARCTANGENT[1024]).toBe(8192);
  });

  it('hold only whole numbers that never go down', () => {
    for (const table of [SINE_QUARTER, ARCTANGENT]) {
      let previous = -1;
      for (const value of table) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    }
  });

  it('have not changed', () => {
    // If this fails, a table was regenerated or edited. That changes every
    // replay and checksum, so it must be a deliberate decision.
    let sum = 0;
    for (const value of SINE_QUARTER) sum = (Math.imul(sum, 31) + value) | 0;
    for (const value of ARCTANGENT) sum = (Math.imul(sum, 31) + value) | 0;
    expect(sum >>> 0).toMatchInlineSnapshot(`787410242`);
  });
});
