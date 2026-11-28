import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { analyse } from './analyse.ts';
import { buildField } from './field.ts';
import { writeReport } from './report.ts';
import { playField, playJob, setupFor } from './run.ts';
import { withChanges } from './what-if.ts';

/** A small corner of the field: tier I, two patterns, one variation, the quick bot. */
function smallField() {
  return buildField(GAME_DATA, {
    tiers: [1],
    seeds: 1,
    difficulty: 'novice',
    patterns: ['keep', 'sprawl'],
  });
}

describe('playing the field', () => {
  it('plays every raid and keeps a record of each', () => {
    const jobs = smallField();
    const seen: number[] = [];
    const records = playField(jobs, GAME_DATA, (done, total) => {
      expect(total).toBe(jobs.length);
      seen.push(done);
    });
    expect(records).toHaveLength(jobs.length);
    expect(seen).toEqual(jobs.map((_, i) => i + 1));
    for (const [i, entry] of records.entries()) {
      const job = jobs[i]!;
      expect(entry).toMatchObject({
        tier: 1,
        pattern: job.pattern,
        mix: 'full',
        army: job.army.id,
        armyCapacity: job.army.capacity,
        seed: 1,
        difficulty: 'novice',
        rejected: 0,
      });
      expect(entry.sigils).toBeGreaterThanOrEqual(0);
      expect(entry.sigils).toBeLessThanOrEqual(3);
      expect(entry.unitsLanded).toBeGreaterThan(0);
      expect(entry.unitsLost).toBeLessThanOrEqual(entry.unitsLanded);
      // A full tier I stronghold has both kinds of defense.
      expect(entry.defenses).toEqual({ boltTurret: 2, watchspire: 1 });
    }
  });

  it('gives the same report every time', () => {
    const run = (): string => writeReport(analyse(playField(smallField())), 'Twice');
    expect(run()).toBe(run());
  });

  it('says who did the damage', () => {
    const job = smallField().find((entry) => entry.army.squads.length === 2)!;
    const entry = playJob(job);
    // Only the unit types that were brought can have done damage, and only defenses shoot back.
    for (const type of Object.keys(entry.damageByUnit))
      expect(job.army.shares).toHaveProperty(type);
    for (const type of Object.keys(entry.damageByDefense)) {
      expect(entry.defenses).toHaveProperty(type);
    }
    const dealt = Object.values(entry.damageByUnit).reduce((sum, amount) => sum + amount, 0);
    expect(dealt).toBeGreaterThan(0);
  });

  it('sets attacker and defender at the same tier, with loot to take', () => {
    const job = smallField()[0]!;
    const setup = setupFor(job);
    expect(setup.players.map((player) => player.tier)).toEqual([1, 1]);
    expect(setup.players[0]?.squads).toEqual(job.army.squads);
    expect(setup.players[1]?.resources.skystone).toBeGreaterThan(0);
    expect(setup.openingRaids).toEqual([{ attacker: 0, defender: 1 }]);
  });

  it('plays with changed numbers when it is given them', () => {
    // Turrets that cannot be knocked down in time hold the raid to less.
    const job = smallField().find((entry) => entry.pattern === 'keep')!;
    const hard = withChanges(GAME_DATA, [
      'structures.boltTurret.levels.0.hp=60000',
      'structures.boltTurret.levels.0.damage=200',
    ]);
    const usual = playJob(job);
    const walled = playJob(job, hard);
    expect(walled.destructionPermille).toBeLessThan(usual.destructionPermille + 1);
    expect(walled.damageByDefense.boltTurret ?? 0).toBeGreaterThan(
      usual.damageByDefense.boltTurret ?? 0,
    );
  });

  it('finds a unit that has been made far too strong', () => {
    const data = withChanges(GAME_DATA, [
      'units.kindling.levels.0.hp=6000',
      'units.kindling.levels.0.damage=400',
    ]);
    const jobs = buildField(data, {
      tiers: [1],
      seeds: 2,
      difficulty: 'novice',
      patterns: ['keep', 'sprawl'],
    });
    const report = analyse(playField(jobs, data));
    expect(report.findings).toContainEqual(
      expect.objectContaining({ kind: 'unit', id: 'kindling', verdict: 'strong' }),
    );
    expect(report.rejected).toBe(0);
  });
});
