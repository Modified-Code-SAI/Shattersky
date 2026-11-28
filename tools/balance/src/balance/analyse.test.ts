import { describe, expect, it } from 'vitest';
import {
  analyse,
  breaksTheRule,
  defenseWinRates,
  patternWinRates,
  summarise,
  unitWinRates,
} from './analyse.ts';
import { writeReport } from './report.ts';
import type { RaidRecord } from './run.ts';

/** A raid record with only what a test cares about filled in. */
function record(changes: Partial<RaidRecord>): RaidRecord {
  return {
    tier: 1,
    pattern: 'keep',
    mix: 'full',
    mixCost: 0,
    defenses: {},
    army: '4 a',
    armyCapacity: 20,
    shares: { a: 1000 },
    seed: 1,
    difficulty: 'veteran',
    powers: false,
    paragons: 'neither',
    powersUsed: {},
    sigils: 0,
    destructionPermille: 0,
    seconds: 60,
    unitsLanded: 20,
    unitsLost: 20,
    damageByUnit: {},
    damageByDefense: {},
    rejected: 0,
    ...changes,
  };
}

const ALL_A = { army: '4 a', shares: { a: 1000 } };
const ALL_B = { army: '4 b', shares: { b: 1000 } };
const HALF = { army: '2 a + 2 b', shares: { a: 500, b: 500 } };

/** Raids of three armies on the same strongholds, with the Sigils each one earns. */
function threeArmies(sigils: { a: number; half: number; b: number }, seeds = 4): RaidRecord[] {
  const records: RaidRecord[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    records.push(
      record({ ...ALL_A, seed, sigils: sigils.a }),
      record({ ...HALF, seed, sigils: sigils.half }),
      record({ ...ALL_B, seed, sigils: sigils.b }),
    );
  }
  return records;
}

function rateOf(rates: readonly { id: string; rate: number }[], id: string): number {
  return rates.find((entry) => entry.id === id)!.rate;
}

describe('unit win rates', () => {
  it('gives 50% to units whose armies all do as well as each other', () => {
    const rates = unitWinRates(threeArmies({ a: 2, half: 2, b: 2 }));
    expect(rateOf(rates, 'a')).toBe(0.5);
    expect(rateOf(rates, 'b')).toBe(0.5);
  });

  it('gives a high rate to a unit that makes every army better the more it holds', () => {
    const rates = unitWinRates(threeArmies({ a: 3, half: 2, b: 1 }));
    expect(rateOf(rates, 'a')).toBe(1);
    expect(rateOf(rates, 'b')).toBe(0);
    expect(rates.find((entry) => entry.id === 'a')?.margin).toBe(0);
  });

  it('always averages 50% between two units', () => {
    const rates = unitWinRates(threeArmies({ a: 1, half: 3, b: 2 }));
    expect(rateOf(rates, 'a') + rateOf(rates, 'b')).toBeCloseTo(1);
  });

  it('breaks a tie in Sigils by destruction', () => {
    const records = [
      record({ ...ALL_A, sigils: 1, destructionPermille: 700 }),
      record({ ...ALL_B, sigils: 1, destructionPermille: 550 }),
    ];
    expect(rateOf(unitWinRates(records), 'a')).toBe(1);
  });

  it('only compares armies that raided the same stronghold', () => {
    const records = [
      record({ ...ALL_A, pattern: 'keep', sigils: 3 }),
      record({ ...ALL_B, pattern: 'sprawl', sigils: 0 }),
    ];
    expect(unitWinRates(records)).toEqual([]);
  });

  it('counts an army nobody would bring for little', () => {
    // An army of nothing but c loses to everything. Half c and half a is the best army there is.
    const armies: Partial<RaidRecord>[] = [
      { army: '4 a', shares: { a: 1000 }, sigils: 2 },
      { army: '4 b', shares: { b: 1000 }, sigils: 2 },
      { army: '2 a + 2 b', shares: { a: 500, b: 500 }, sigils: 2 },
      { army: '2 a + 2 c', shares: { a: 500, c: 500 }, sigils: 3 },
      { army: '4 c', shares: { c: 1000 }, sigils: 0 },
    ];
    const records: RaidRecord[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      for (const army of armies) records.push(record({ ...army, seed }));
    }
    const rates = unitWinRates(records);
    // By a plain count c would be at 30%, dragged down by the army nobody would bring.
    expect(rateOf(rates, 'c')).toBeGreaterThan(0.6);
    const report = analyse(records);
    const standing = (id: string): number =>
      report.byArmy.find((entry) => entry.army === id)!.standing;
    expect(standing('4 c')).toBe(0);
    expect(standing('2 a + 2 c')).toBe(1);
    expect(standing('4 a')).toBe(0.5);
  });

  it('widens the margin when the variations disagree', () => {
    const records = [
      record({ ...ALL_A, seed: 1, sigils: 3 }),
      record({ ...ALL_B, seed: 1, sigils: 0 }),
      record({ ...ALL_A, seed: 2, sigils: 0 }),
      record({ ...ALL_B, seed: 2, sigils: 3 }),
    ];
    const a = unitWinRates(records).find((entry) => entry.id === 'a')!;
    expect(a.rate).toBe(0.5);
    expect(a.margin).toBe(1);
    // One variation alone says nothing about chance.
    expect(unitWinRates(records.slice(0, 2))[0]?.margin).toBe(1);
  });
});

describe('defense and pattern win rates', () => {
  it('gives the win to the defense that holds the raider to less', () => {
    const duel = { tier: 2, mixCost: 360, army: '8 a' };
    const records: RaidRecord[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      records.push(
        record({ ...duel, seed, mix: '3 turret', defenses: { turret: 3 }, sigils: 1 }),
        record({ ...duel, seed, mix: '2 spire', defenses: { spire: 2 }, sigils: 2 }),
      );
    }
    const rates = defenseWinRates(records);
    expect(rateOf(rates, 'turret')).toBe(1);
    expect(rateOf(rates, 'spire')).toBe(0);
    // Full strongholds are not part of a duel.
    expect(defenseWinRates(threeArmies({ a: 1, half: 2, b: 3 }))).toEqual([]);
  });

  it('never compares two duels of different budgets', () => {
    const records = [
      record({ mix: '3 turret', mixCost: 360, defenses: { turret: 3 }, sigils: 0 }),
      record({ mix: '4 spire', mixCost: 720, defenses: { spire: 4 }, sigils: 3 }),
    ];
    expect(defenseWinRates(records)).toEqual([]);
  });

  it('gives the win to the pattern that holds the same army to less', () => {
    const records: RaidRecord[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      records.push(
        record({ seed, pattern: 'keep', sigils: 0 }),
        record({ seed, pattern: 'sprawl', sigils: 2 }),
        record({ seed, pattern: 'twin', sigils: 2 }),
      );
    }
    const rates = patternWinRates(records);
    expect(rateOf(rates, 'keep')).toBe(1);
    expect(rateOf(rates, 'sprawl')).toBe(0.25);
    expect(rateOf(rates, 'twin')).toBe(0.25);
  });
});

describe('reading a run', () => {
  it('sums up how the raids went', () => {
    const summary = summarise([
      record({ sigils: 0, destructionPermille: 200, seconds: 40, unitsLanded: 10, unitsLost: 10 }),
      record({ sigils: 3, destructionPermille: 1000, seconds: 80, unitsLanded: 10, unitsLost: 2 }),
    ]);
    expect(summary).toEqual({
      raids: 2,
      meanSigils: 1.5,
      sigilShares: [0.5, 0, 0, 0.5],
      meanDestruction: 0.6,
      meanSeconds: 60,
      lostShare: 0.6,
    });
    expect(summarise([]).raids).toBe(0);
  });

  it('finds what is over the limit, and says whether it is sure', () => {
    const report = analyse(threeArmies({ a: 3, half: 2, b: 1 }));
    expect(report.findings).toEqual([
      { kind: 'unit', id: 'a', rate: 1, margin: 0, verdict: 'strong', sure: true },
      { kind: 'unit', id: 'b', rate: 0, margin: 0, verdict: 'weak', sure: true },
    ]);
    expect(breaksTheRule(report)).toBe(true);

    const even = analyse(threeArmies({ a: 2, half: 2, b: 2 }));
    expect(even.findings).toEqual([]);
    expect(breaksTheRule(even)).toBe(false);
  });

  it('does not call a rule broken on a result chance could explain', () => {
    // a wins three variations of five: 60%, but with a wide margin.
    const records: RaidRecord[] = [];
    for (let seed = 1; seed <= 5; seed++) {
      records.push(
        record({ ...ALL_A, seed, sigils: seed <= 3 ? 2 : 1 }),
        record({ ...ALL_B, seed, sigils: seed <= 3 ? 1 : 2 }),
      );
    }
    const report = analyse(records);
    const finding = report.findings.find((entry) => entry.id === 'a');
    expect(finding).toMatchObject({ verdict: 'strong', sure: false });
    expect(finding?.rate).toBeCloseTo(0.6);
    expect(breaksTheRule(report)).toBe(false);
  });

  it('counts refused commands, which always fail a run', () => {
    const report = analyse([record({ rejected: 2 }), record({ ...ALL_B, rejected: 1 })]);
    expect(report.rejected).toBe(3);
    expect(breaksTheRule(report)).toBe(true);
  });

  it('works out the damage done for what was spent', () => {
    const report = analyse(
      [
        record({
          ...HALF,
          armyCapacity: 20,
          damageByUnit: { a: 500, b: 100 },
          defenses: { turret: 2 },
          damageByDefense: { turret: 480 },
        }),
      ],
      { turret: 120 },
    );
    expect(report.damagePerCapacity).toEqual({ a: 50, b: 10 });
    expect(report.damagePerSkystone).toEqual({ turret: 2 });
  });

  it('counts how often each power is used in a raid that has powers', () => {
    const report = analyse([
      record({ powers: true, powersUsed: { mend: 2, boulderHurl: 3 } }),
      record({ ...ALL_B, powers: true, powersUsed: { boulderHurl: 1 } }),
      // A raid with troops only says nothing about powers.
      record({ ...HALF, powers: false }),
    ]);
    expect(report.powersPerRaid).toEqual({ boulderHurl: 2, mend: 1 });
    expect(writeReport(report, 'Powers')).toContain('POWERS');
    const plain = analyse([record({}), record(ALL_B)]);
    expect(plain.powersPerRaid).toEqual({});
    expect(writeReport(plain, 'No powers')).not.toContain('POWERS');
  });

  it('takes the readings apart by whose Paragon was in the raid', () => {
    // With a Paragon at home the army of b does better, and with none the army of a.
    const records: RaidRecord[] = [];
    for (let seed = 1; seed <= 4; seed++) {
      const home = { seed, powers: true, paragons: 'home' } as const;
      const none = { seed: seed + 4, powers: true, paragons: 'neither' } as const;
      records.push(
        record({ ...ALL_A, ...home, sigils: 0 }),
        record({ ...ALL_B, ...home, sigils: 1 }),
        record({ ...ALL_A, ...none, sigils: 3 }),
        record({ ...ALL_B, ...none, sigils: 2 }),
      );
    }
    const report = analyse(records);
    // In the order the situations are always listed in.
    expect(report.byParagons.map((entry) => entry.paragons)).toEqual(['home', 'neither']);
    const [home, none] = report.byParagons;
    expect(home!.byTier).toHaveLength(1);
    expect(home!.byTier[0]!.summary.meanSigils).toBe(0.5);
    expect(none!.byTier[0]!.summary.meanSigils).toBe(2.5);
    expect(home!.units.find((unit) => unit.id === 'b')!.rate).toBe(1);
    expect(none!.units.find((unit) => unit.id === 'b')!.rate).toBe(0);
    // Over the whole field the two are even, and that is what the rule judges.
    expect(report.units.find((unit) => unit.id === 'b')!.rate).toBeCloseTo(0.5);
    expect(report.findings).toEqual([]);

    const text = writeReport(report, 'Paragons');
    expect(text).toContain('PARAGONS');
    expect(text).toContain('the stronghold only');
    expect(text).toContain('neither side');
    expect(text).not.toContain('the raider only');

    // Raids all played one way have nothing to take apart, and troops-only raids no Paragon.
    const oneWay = analyse(records.filter((entry) => entry.paragons === 'home'));
    expect(oneWay.byParagons).toHaveLength(1);
    expect(writeReport(oneWay, 'One way')).not.toContain('PARAGONS');
    expect(analyse([record({}), record(ALL_B)]).byParagons).toEqual([]);
  });

  it('writes the report as text', () => {
    const text = writeReport(analyse(threeArmies({ a: 3, half: 2, b: 1 })), 'A test run');
    const lines = text.split('\n');
    expect(lines[0]).toBe('A test run');
    expect(text).toContain('HOW RAIDS GO');
    expect(text).toContain('1     12     2.00');
    expect(text).toContain('a     100%  +/- 0');
    expect(text).toContain('TOO STRONG');
    expect(text).toContain('The unit a wins 100% (+/- 0). The limit is 55%.');
    expect(text).toContain('The unit b wins only 0% (+/- 0). It is seldom worth choosing.');
    expect(text).toContain('No two defenses can be bought for the same Skystone at these tiers.');
    // No line ends in spaces.
    expect(lines.every((line) => line === line.trimEnd())).toBe(true);

    const calm = writeReport(analyse(threeArmies({ a: 2, half: 2, b: 2 })), 'A calm run');
    expect(calm).toContain('Nothing wins more than 55% or less than 45%.');
  });
});
