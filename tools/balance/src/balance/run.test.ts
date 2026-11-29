import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { createDefenseBot } from '../bots/defense-bot.ts';
import { driveBots } from '../bots/drive.ts';
import { createRaidBot } from '../bots/raid-bot.ts';
import { runRaid } from '../raid.ts';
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
    // Only what was brought can have done damage: the army's unit types and the Paragon.
    const brought = [...Object.keys(job.army.shares), setupFor(job).players[0]!.paragon];
    for (const type of Object.keys(entry.damageByUnit)) expect(brought).toContain(type);
    // And only defenses and traps hurt a raider.
    const traps = GAME_DATA.structures.filter((def) => def.category === 'trap');
    for (const type of Object.keys(entry.damageByDefense)) {
      if (traps.some((def) => def.id === type)) continue;
      expect(entry.defenses).toHaveProperty(type);
    }
    const dealt = Object.values(entry.damageByUnit).reduce((sum, amount) => sum + amount, 0);
    expect(dealt).toBeGreaterThan(0);
  });

  it('plays the whole game: both Paragons, the Invocations and the Warden powers', () => {
    // The even mix of every kind of unit that tier II has unlocked.
    const kinds = GAME_DATA.units.filter((unit) => unit.unlockTier <= 2).length;
    const job = buildField(GAME_DATA, {
      tiers: [2],
      seeds: 1,
      difficulty: 'veteran',
      patterns: ['bastions'],
    }).find((entry) => entry.mix.id === 'full' && entry.army.squads.length === kinds)!;
    expect(job.powers).toBe(true);
    const setup = setupFor(job);
    // The Paragons take turns by seed: seed 1 sends the second on the raid
    // and keeps the first at home.
    expect(setup.players[0]?.paragon).toBe('vessaKirin');
    expect(setup.players[1]?.paragon).toBe('orrinVale');
    expect(setup.players[0]?.invocations).toEqual([
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ]);
    // Aether for the Warden powers.
    expect(setup.players[1]?.resources.aether).toBeGreaterThan(0);

    const entry = playJob(job);
    expect(entry.powers).toBe(true);
    expect(entry.rejected).toBe(0);
    const used = Object.keys(entry.powersUsed);
    // Something of each Paragon's, something of the Warden's.
    expect(used).toContain('lightningDash');
    expect(used).toContain('boulderHurl');
    expect(used.some((id) => GAME_DATA.wardenPowers.some((power) => power.id === id))).toBe(true);
  });

  it('plays a raid with a Paragon on one side only when the field says so', () => {
    const field = (paragons: 'raider' | 'home') =>
      buildField(GAME_DATA, {
        tiers: [1],
        seeds: 1,
        difficulty: 'novice',
        patterns: ['sprawl'],
        paragons,
      })[0]!;
    const away = setupFor(field('raider'));
    expect(away.players.map((player) => player.paragon)).toEqual(['vessaKirin', null]);
    const home = setupFor(field('home'));
    expect(home.players.map((player) => player.paragon)).toEqual([null, 'orrinVale']);
    // The Warden still has its powers when its Paragon is away.
    expect(away.players[1]?.resources.aether).toBeGreaterThan(0);

    const entry = playJob(field('home'));
    expect(entry.paragons).toBe('home');
    expect(entry.powers).toBe(true);
    expect(entry.rejected).toBe(0);
  });

  it('counts the troops a raider lost apart from what the stronghold lost', () => {
    // Raiders tough enough to reach the Paragon at home, and a Paragon they can bring down.
    const data = withChanges(GAME_DATA, [
      'paragons.orrinVale.levels.0.hp=60',
      'paragons.orrinVale.levels.0.damage=1',
      'units.kindling.levels.0.hp=2000',
    ]);
    const job = buildField(data, {
      tiers: [1],
      seeds: 1,
      difficulty: 'veteran',
      // A stronghold whose Paragon stands where the raiders walk.
      patterns: ['twin'],
      paragons: 'home',
    }).find((entry) => entry.mix.id === 'full' && entry.army.id === '4 kindling')!;
    const report = runRaid({
      setup: setupFor(job, data),
      script: [],
      data,
      drive: driveBots([
        createRaidBot({ seat: 0, difficulty: 'veteran', seed: 5, data }),
        createDefenseBot({ seat: 1, difficulty: 'veteran', data }),
      ]),
    });
    expect(report.ended).toBe(true);
    // The Paragon fell, and it is not one of the raider's troops.
    expect(report.guardsLost.slain).toBeGreaterThan(0);
    const lost = report.unitsLost;
    expect(lost.slain + lost.fell + lost.crushed + lost.retreated).toBe(report.unitsLanded);
    expect(playJob(job, data).unitsLost).toBeLessThanOrEqual(report.unitsLanded);
  });

  it('leaves the powers out when the field says troops only', () => {
    const job = buildField(GAME_DATA, {
      tiers: [2],
      seeds: 1,
      difficulty: 'novice',
      patterns: ['bastions'],
      powers: false,
    })[0]!;
    const setup = setupFor(job);
    expect(setup.players.map((player) => player.paragon)).toEqual([null, null]);
    expect(setup.players[0]?.invocations ?? []).toEqual([]);
    const entry = playJob(job);
    expect(entry.powers).toBe(false);
    expect(entry.paragons).toBe('neither');
    expect(entry.powersUsed).toEqual({});
    expect(entry.rejected).toBe(0);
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
