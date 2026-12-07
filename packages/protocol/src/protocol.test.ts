import { describe, expect, it } from 'vitest';
import {
  ANGLE_TURN,
  COMMAND_TYPES,
  EVENT_TYPES,
  FIXED_ONE,
  REJECT_REASONS,
  SIGILS,
  TICK_MS,
  TICK_RATE,
  angleFromRadians,
  angleToRadians,
  fixedFromFloat,
  fixedFromInt,
  fixedFromMilli,
  fixedToFloat,
  msFromTicks,
  ticksFromMs,
} from './index.ts';

describe('fixed-point conversions', () => {
  it('turns whole numbers and thousandths into whole counts of 1/65536', () => {
    expect(fixedFromInt(1)).toBe(FIXED_ONE);
    expect(fixedFromInt(22)).toBe(22 * 65536);
    expect(fixedFromMilli(1000)).toBe(65536);
    expect(fixedFromMilli(1500)).toBe(98304);
    expect(fixedFromMilli(-1500)).toBe(-98304);
    expect(Number.isInteger(fixedFromMilli(333))).toBe(true);
  });

  it('goes to ordinary numbers and back', () => {
    expect(fixedToFloat(fixedFromFloat(12.5))).toBe(12.5);
    expect(Number.isInteger(fixedFromFloat(0.1))).toBe(true);
    expect(() => fixedFromInt(1.5)).toThrow(RangeError);
    expect(() => fixedFromFloat(Number.NaN)).toThrow(RangeError);
    expect(() => fixedFromFloat(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('time', () => {
  it('runs 20 ticks a second', () => {
    expect(TICK_RATE * TICK_MS).toBe(1000);
    expect(ticksFromMs(1000)).toBe(20);
    expect(msFromTicks(20)).toBe(1000);
  });

  it('refuses a duration that does not fall on a tick', () => {
    expect(() => ticksFromMs(75)).toThrow(RangeError);
    expect(() => ticksFromMs(-50)).toThrow(RangeError);
  });
});

describe('angles', () => {
  it('counts 65536 to the turn, with east at 0 and north at a quarter', () => {
    expect(angleFromRadians(0)).toBe(0);
    expect(angleFromRadians(Math.PI / 2)).toBe(ANGLE_TURN / 4);
    expect(angleFromRadians(-Math.PI / 2)).toBe((ANGLE_TURN * 3) / 4);
    expect(angleFromRadians(Math.PI * 2)).toBe(0);
    expect(angleToRadians(ANGLE_TURN / 2)).toBeCloseTo(Math.PI);
    expect(() => angleFromRadians(Number.NaN)).toThrow(RangeError);
  });
});

describe('the fixed lists', () => {
  it('have no repeats', () => {
    for (const list of [COMMAND_TYPES, EVENT_TYPES, REJECT_REASONS, SIGILS]) {
      expect(new Set<string>(list).size).toBe(list.length);
    }
  });

  it('name every command and every event', () => {
    expect(COMMAND_TYPES).toHaveLength(20);
    expect(EVENT_TYPES).toHaveLength(56);
  });
});
