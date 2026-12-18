import { describe, expect, it } from 'vitest';
import {
  ANGLE_TURN,
  CAMPAIGN_MUTATORS,
  COMMAND_TYPES,
  EVENT_TYPES,
  FIXED_ONE,
  MS_PER_MINUTE,
  REJECT_REASONS,
  SIGILS,
  TARGET_PRIORITIES,
  TICK_MS,
  TICK_RATE,
  angleFromRadians,
  angleToRadians,
  fixedFromFloat,
  fixedFromInt,
  fixedFromMilli,
  fixedToFloat,
  msFromTicks,
  renownTargetFor,
  ticksFromMs,
  validateCommand,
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
    for (const list of [
      COMMAND_TYPES,
      EVENT_TYPES,
      REJECT_REASONS,
      SIGILS,
      TARGET_PRIORITIES,
      CAMPAIGN_MUTATORS,
    ]) {
      expect(new Set<string>(list).size).toBe(list.length);
    }
  });

  it('name every command and every event', () => {
    expect(COMMAND_TYPES).toHaveLength(39);
    expect(EVENT_TYPES).toHaveLength(71);
    expect(TARGET_PRIORITIES).toHaveLength(3);
    expect(CAMPAIGN_MUTATORS).toHaveLength(7);
  });
});

describe('validateCommand', () => {
  it('accepts valid new RTS commands and rejects malformed ones', () => {
    expect(validateCommand({ type: 'cancelWork', structure: 4 })).toBe(true);
    expect(validateCommand({ type: 'cancelWork', structure: 4.5 })).toBe(false);
    expect(validateCommand({ type: 'cancelTraining', index: null })).toBe(true);
    expect(validateCommand({ type: 'cancelTraining', index: 0 })).toBe(true);
    expect(validateCommand({ type: 'cancelTraining', index: -1 })).toBe(false);
    expect(validateCommand({ type: 'cancelInvocation', index: null })).toBe(true);
    expect(validateCommand({ type: 'cancelInvocation', index: 2 })).toBe(true);
    expect(validateCommand({ type: 'cancelInvocation', index: '0' })).toBe(false);
    expect(validateCommand({ type: 'cancelResearch' })).toBe(true);
    expect(validateCommand({ type: 'dismissSquad', unitType: 'kindling' })).toBe(true);
    expect(validateCommand({ type: 'dismissSquad', unitType: 123 })).toBe(false);
    expect(validateCommand({ type: 'unloadGarrison', unitType: 'kindling' })).toBe(true);
    expect(validateCommand({ type: 'unloadSiege', unitType: 'cragback' })).toBe(true);
    expect(
      validateCommand({ type: 'setTargetPriority', structure: 3, priority: 'strongest' }),
    ).toBe(true);
    expect(validateCommand({ type: 'setTargetPriority', structure: 3, priority: 'random' })).toBe(
      false,
    );
    expect(validateCommand({ type: 'upgradeStructures', structures: [1, 2, 3] })).toBe(true);
    expect(validateCommand({ type: 'upgradeStructures', structures: [] })).toBe(false);
    expect(validateCommand({ type: 'removeStructures', structures: [4, 5] })).toBe(true);
    expect(
      validateCommand({ type: 'sendResources', recipient: 1, resource: 'skystone', amount: 250 }),
    ).toBe(true);
    expect(
      validateCommand({ type: 'sendResources', recipient: 1, resource: 'gold', amount: 250 }),
    ).toBe(false);
    expect(validateCommand({ type: 'lendWisp', recipient: 1 })).toBe(true);
    expect(validateCommand({ type: 'lendWisp', recipient: null })).toBe(true);
    expect(validateCommand({ type: 'aidParagon', island: 1, at: { x: 65536, y: 65536 } })).toBe(
      true,
    );
    expect(
      validateCommand({
        type: 'reinforceAlly',
        island: 1,
        unitType: 'kindling',
        at: { x: 65536, y: 65536 },
      }),
    ).toBe(true);
    expect(validateCommand({ type: 'recallAid' })).toBe(true);
    expect(validateCommand({ type: 'rallyFlare', at: { x: 65536, y: 65536 }, target: null })).toBe(
      true,
    );
    expect(validateCommand({ type: 'rallyFlare', at: { x: 65536, y: 65536 }, target: 9 })).toBe(
      true,
    );
    expect(validateCommand({ type: 'draftRelic', relicId: 'aetherPrism' })).toBe(true);
    expect(validateCommand({ type: 'draftRelic', relicId: '' })).toBe(false);
    expect(
      validateCommand({
        type: 'quickBlueprint',
        structures: [{ structureType: 'wall', tile: { tx: 10, ty: 10 }, facing: 0 }],
      }),
    ).toBe(true);
    expect(validateCommand({ type: 'quickBlueprint', structures: [] })).toBe(false);
    expect(validateCommand({ type: 'claimWorldEvent', eventId: 42 })).toBe(true);
    expect(validateCommand({ type: 'claimWorldEvent', eventId: 4.2 })).toBe(false);
    expect(validateCommand({ type: 'unknownCommand' })).toBe(false);
    expect(validateCommand(null)).toBe(false);
  });
});

describe('match pacing', () => {
  it('scales renown targets cleanly for Standard and Quick matches', () => {
    expect(renownTargetFor('provingGround', 14 * MS_PER_MINUTE)).toBeNull();
    expect(renownTargetFor('campaign', 14 * MS_PER_MINUTE)).toBeNull();
    expect(renownTargetFor('expedition', 14 * MS_PER_MINUTE)).toBeNull();
    expect(renownTargetFor('duel', 21 * MS_PER_MINUTE)).toBeGreaterThanOrEqual(22);
    expect(renownTargetFor('teams', 21 * MS_PER_MINUTE)).toBeGreaterThan(
      renownTargetFor('duel', 21 * MS_PER_MINUTE)!,
    );
  });
});
