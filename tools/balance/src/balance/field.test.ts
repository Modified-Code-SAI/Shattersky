import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { PATTERN_IDS } from '../layouts/patterns.ts';
import {
  PARAGON_SIDES,
  armiesFor,
  buildField,
  coreArmiesFor,
  defenseDuelsFor,
  fullMix,
  invocationSlots,
  powerKitFor,
} from './field.ts';

const index = indexGameData(GAME_DATA);

describe('the armies of the field', () => {
  it('fills each army as near to the tier capacity as its squads allow', () => {
    for (const tier of [1, 2, 3, 4, 5]) {
      const capacity = index.tier(tier)!.armyCapacity;
      for (const army of armiesFor(GAME_DATA, tier)) {
        const used = army.squads.reduce(
          (sum, stock) => sum + stock.count * index.unit(stock.unitType)!.capacity,
          0,
        );
        expect(used, army.id).toBe(army.capacity);
        expect(used, army.id).toBeLessThanOrEqual(capacity);
        // Not room for one more squad of the smallest kind it holds.
        const smallest = Math.min(
          ...army.squads.map((stock) => index.unit(stock.unitType)!.capacity),
        );
        expect(capacity - used, army.id).toBeLessThan(smallest);
        const shares = Object.values(army.shares).reduce((sum, share) => sum + share, 0);
        expect(Math.abs(shares - 1000), army.id).toBeLessThanOrEqual(2);
      }
    }
  });

  it('leaves out a mix that cannot fill nine tenths of the capacity', () => {
    for (const tier of [1, 2, 3, 4, 5]) {
      const capacity = index.tier(tier)!.armyCapacity;
      for (const army of armiesFor(GAME_DATA, tier)) {
        expect(army.capacity * 10, army.id).toBeGreaterThanOrEqual(capacity * 9);
      }
    }
    // A unit so big that one squad leaves two fifths of a tier I army empty.
    const cragback = GAME_DATA.units.find((unit) => unit.id === 'cragback')!;
    const giant = { ...cragback, id: 'giant', unlockTier: 1 as const, capacity: 12 };
    const ids = armiesFor({ ...GAME_DATA, units: [...GAME_DATA.units, giant] }, 1).map(
      (army) => army.id,
    );
    expect(ids).not.toContain('1 giant');
    expect(ids.some((id) => id.includes('giant'))).toBe(true);
  });

  it('holds no army that cannot fight', () => {
    const healers = GAME_DATA.units.filter((unit) => unit.attack === undefined);
    expect(healers.map((unit) => unit.id)).toContain('mendwing');
    for (const tier of [4, 5]) {
      for (const armies of [armiesFor(GAME_DATA, tier), coreArmiesFor(GAME_DATA, tier)]) {
        for (const army of armies) {
          const fighters = army.squads.filter(
            (stock) => index.unit(stock.unitType)!.attack !== undefined,
          );
          expect(fighters.length, army.id).toBeGreaterThan(0);
        }
      }
      // A healer is brought beside those who fight.
      expect(armiesFor(GAME_DATA, tier).some((army) => army.shares.mendwing !== undefined)).toBe(
        true,
      );
    }
  });

  it('holds only units the tier has unlocked, and no army twice', () => {
    const tierOne = armiesFor(GAME_DATA, 1);
    expect(tierOne.every((army) => army.shares.cragback === undefined)).toBe(true);
    const ids = armiesFor(GAME_DATA, 2).map((army) => army.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('7 cragback');
    expect(ids).toContain('8 glintshot');
  });

  it('spreads from all of one unit to an even mix', () => {
    // As many kinds of unit as tier II has unlocked.
    const kinds = GAME_DATA.units.filter((unit) => unit.unlockTier <= 2).length;
    const tierTwo = armiesFor(GAME_DATA, 2);
    const mixed = tierTwo.filter((army) => army.squads.length === kinds);
    expect(mixed.length).toBeGreaterThan(0);
    expect(tierTwo.filter((army) => army.squads.length === 1)).toHaveLength(kinds);
    // With more than three kinds, two at a time: three to one, even, and one to three.
    const pair = (a: string, b: string): number[] =>
      tierTwo
        .filter((army) => army.squads.length === 2 && army.shares[a] && army.shares[b])
        .map((army) => army.shares[a]!)
        .sort((x, y) => x - y);
    expect(kinds).toBeGreaterThan(3);
    const shares = pair('kindling', 'cragback');
    expect(shares).toHaveLength(3);
    expect(shares[0]).toBeLessThan(400);
    expect(shares[2]).toBeGreaterThan(600);
    // The duels are fought with the armies of one unit and one even mix.
    const core = coreArmiesFor(GAME_DATA, 2);
    expect(core.filter((army) => army.squads.length === 1)).toHaveLength(kinds);
    expect(core.filter((army) => army.squads.length === kinds)).toHaveLength(1);
  });
});

describe('the defense duels of the field', () => {
  it('pairs sets of one defense each that cost the same', () => {
    const duels = defenseDuelsFor(GAME_DATA, 2);
    expect(duels.length).toBeGreaterThan(0);
    for (const [a, b] of duels) {
      expect(a.cost).toBe(b.cost);
      expect(Object.keys(a.counts!)).toHaveLength(1);
      expect(Object.keys(b.counts!)).toHaveLength(1);
      for (const mix of [a, b]) {
        const [type, count] = Object.entries(mix.counts!)[0]!;
        const def = index.structure(type)!;
        expect(count * def.levels[0]!.cost.skystone!).toBe(mix.cost);
        expect(count).toBeLessThanOrEqual(def.maxCount[1]!);
      }
    }
  });

  it('leaves a defense that shoots only at the air out of the duels', () => {
    const skyward = GAME_DATA.structures
      .filter((def) => def.category === 'defense' && def.weapon?.hits === 'air')
      .map((def) => def.id);
    expect(skyward).toContain('stormpiercer');
    for (const tier of [2, 3, 4, 5]) {
      for (const duel of defenseDuelsFor(GAME_DATA, tier)) {
        for (const mix of duel) {
          expect(skyward).not.toContain(Object.keys(mix.counts!)[0]);
        }
      }
    }
    // It is in the full stronghold all the same, and in its price, from the
    // tier at which something flies.
    const bolt = index.structure('boltTurret')!;
    const cheap = {
      ...GAME_DATA,
      structures: GAME_DATA.structures.map((def) =>
        def.id === 'stormpiercer' ? { ...def, levels: bolt.levels } : def,
      ),
    };
    expect(fullMix(cheap, 3).cost).toBeLessThan(fullMix(GAME_DATA, 3).cost);
    expect(fullMix(cheap, 2).cost).toBe(fullMix(GAME_DATA, 2).cost);
  });

  it('prices a full stronghold by everything the tier allows', () => {
    const full = fullMix(GAME_DATA, 1);
    expect(full.id).toBe('full');
    expect(full.counts).toBeUndefined();
    let cost = 0;
    for (const def of GAME_DATA.structures) {
      if (def.category === 'defense') cost += def.maxCount[0]! * def.levels[0]!.cost.skystone!;
    }
    expect(full.cost).toBe(cost);
  });
});

describe('the field', () => {
  it('sets every army against every pattern, and every duel against the core armies', () => {
    const jobs = buildField(GAME_DATA, { tiers: [2], seeds: 2, difficulty: 'veteran' });
    const armies = armiesFor(GAME_DATA, 2).length;
    const duelMixes = new Set(
      defenseDuelsFor(GAME_DATA, 2).flatMap((duel) => duel.map((mix) => mix.id)),
    ).size;
    const core = coreArmiesFor(GAME_DATA, 2).length;
    expect(jobs).toHaveLength(PATTERN_IDS.length * 2 * (armies + duelMixes * core));
    expect(new Set(jobs.map((job) => job.seed))).toEqual(new Set([1, 2]));
    expect(jobs.every((job) => job.tier === 2 && job.difficulty === 'veteran')).toBe(true);
    // Without the duels, only the full strongholds are left.
    const quick = buildField(GAME_DATA, {
      tiers: [2],
      seeds: 2,
      difficulty: 'veteran',
      duels: false,
    });
    expect(quick).toHaveLength(PATTERN_IDS.length * 2 * armies);
    expect(quick.every((job) => job.mix.id === 'full')).toBe(true);
  });

  it('leaves a unit out of every army when it is told to', () => {
    const options = { tiers: [2], seeds: 1, difficulty: 'veteran' } as const;
    const all = buildField(GAME_DATA, options);
    const some = buildField(GAME_DATA, { ...options, without: ['cragback'] });
    expect(all.some((job) => job.army.shares.cragback !== undefined)).toBe(true);
    expect(some.every((job) => job.army.shares.cragback === undefined)).toBe(true);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(all.length);
    // The strongholds are the same ones, defense for defense.
    expect(new Set(some.map((job) => job.mix.id))).toEqual(new Set(all.map((job) => job.mix.id)));
  });

  it('is the same list every time, and takes its options', () => {
    const options = { tiers: [1, 2], seeds: 1, difficulty: 'novice' } as const;
    expect(buildField(GAME_DATA, options)).toEqual(buildField(GAME_DATA, options));
    const narrow = buildField(GAME_DATA, { ...options, firstSeed: 40, patterns: ['keep'] });
    expect(narrow.every((job) => job.pattern === 'keep' && job.seed === 40)).toBe(true);
    expect(narrow.length).toBeLessThan(buildField(GAME_DATA, options).length);
  });

  it('plays with powers unless it is told to leave them out', () => {
    const options = { tiers: [1], seeds: 1, difficulty: 'novice' } as const;
    expect(buildField(GAME_DATA, options).every((job) => job.powers)).toBe(true);
    const plain = buildField(GAME_DATA, { ...options, powers: false });
    expect(plain.every((job) => !job.powers)).toBe(true);
    expect(plain).toHaveLength(buildField(GAME_DATA, options).length);
  });

  it('shares the raids out evenly by whose Paragon is in them', () => {
    const options = { tiers: [1, 2], seeds: 8, difficulty: 'novice' } as const;
    const jobs = buildField(GAME_DATA, options);
    // Every raid on one variation of a stronghold is played the same way, so
    // that two armies are always compared in the same fight.
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const sides = new Set(jobs.filter((job) => job.seed === seed).map((job) => job.paragons));
      expect([...sides]).toEqual([PARAGON_SIDES[(seed - 1) % 4]]);
    }
    for (const sides of PARAGON_SIDES) {
      expect(jobs.filter((job) => job.paragons === sides)).toHaveLength(jobs.length / 4);
    }
    // One way only, when it is asked for.
    const home = buildField(GAME_DATA, { ...options, paragons: 'home' });
    expect(home.every((job) => job.paragons === 'home')).toBe(true);
    expect(home).toHaveLength(jobs.length);
    // And with troops only there is no Paragon to place.
    const plain = buildField(GAME_DATA, { ...options, powers: false, paragons: 'both' });
    expect(plain.every((job) => job.paragons === 'neither')).toBe(true);
  });
});

describe('the powers of the field', () => {
  it('gives a Warden as many Invocations as its Forge holds at its tier', () => {
    // The design: none before the Forge at tier II, then 2, 3, 4 and 5.
    expect([1, 2, 3, 4, 5].map((tier) => invocationSlots(GAME_DATA, tier))).toEqual([
      0, 2, 3, 4, 5,
    ]);
    // It is read from the data, so a Forge that holds more gives more.
    const roomy = {
      ...GAME_DATA,
      structures: GAME_DATA.structures.map((def) => ({
        ...def,
        levels: def.levels.map((level) =>
          level.invocationSlots === undefined ? level : { ...level, invocationSlots: 6 },
        ),
      })),
    };
    expect(invocationSlots(roomy, 2)).toBe(6);
    expect(invocationSlots(roomy, 1)).toBe(0);
  });

  it('leaves a Paragon out on the side that does not have it in the raid', () => {
    const both = powerKitFor(GAME_DATA, 2, 7, 'both');
    expect(powerKitFor(GAME_DATA, 2, 7)).toEqual(both);
    expect(powerKitFor(GAME_DATA, 2, 7, 'raider')).toEqual({ ...both, guard: null });
    expect(powerKitFor(GAME_DATA, 2, 7, 'home')).toEqual({ ...both, raider: null });
    // The Invocations do not go away with the Paragon.
    expect(powerKitFor(GAME_DATA, 2, 7, 'neither')).toEqual({
      ...both,
      raider: null,
      guard: null,
    });
    expect(both.invocations.length).toBeGreaterThan(0);
  });

  it('gives each side a Paragon, and the raider the Invocations of its tier', () => {
    const paragons = GAME_DATA.paragons.map((def) => def.id);
    for (const tier of [1, 2, 3, 4, 5]) {
      for (const seed of [1, 2, 3, 50]) {
        const kit = powerKitFor(GAME_DATA, tier, seed);
        expect(paragons).toContain(kit.raider);
        expect(paragons).toContain(kit.guard);
        const carried = kit.invocations.reduce((sum, stock) => sum + stock.count, 0);
        const unlocked = GAME_DATA.invocations.filter((def) => def.unlockTier <= tier);
        expect(carried, `tier ${tier}`).toBe(
          unlocked.length === 0 ? 0 : invocationSlots(GAME_DATA, tier),
        );
        for (const stock of kit.invocations) {
          expect(index.invocation(stock.invocation)!.unlockTier).toBeLessThanOrEqual(tier);
          expect(stock.count).toBeGreaterThan(0);
        }
      }
    }
    // Tier II today: one of each of its two Invocations.
    expect(powerKitFor(GAME_DATA, 2, 1).invocations).toEqual([
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ]);
  });

  it('brings a pair of Invocations, a strike and an aid, and every pair meets every Paragon', () => {
    const met = new Set<string>();
    const tier4Aids = ['mendingLight', 'battleHymn', 'lightstep', 'stasis'];
    for (let seed = 1; seed <= 32; seed++) {
      const kit = powerKitFor(GAME_DATA, 4, seed);
      // Two of each of a pair at tier IV, where the Forge holds four.
      expect(kit.invocations.map((stock) => stock.count)).toEqual([2, 2]);
      const pair = kit.invocations.map((stock) => stock.invocation).join('+');
      expect(['starstrike', 'tremor']).toContain(
        kit.invocations.find((stock) => ['starstrike', 'tremor'].includes(stock.invocation))
          ?.invocation,
      );
      expect(tier4Aids).toContain(
        kit.invocations.find((stock) => tier4Aids.includes(stock.invocation))?.invocation,
      );
      met.add(`${pair} with ${kit.raider}`);
      met.add(`${pair} against ${kit.guard}`);
    }
    // Eight pairs (2 strikes x 4 aids), each with each of the four Paragons on each side.
    expect(met.size).toBe(8 * GAME_DATA.paragons.length * 2);
  });

  it('has nothing to give when the data holds no Paragons or Invocations', () => {
    const bare = { ...GAME_DATA, paragons: [], invocations: [] };
    expect(powerKitFor(bare, 3, 1)).toEqual({ raider: null, guard: null, invocations: [] });
  });
});
