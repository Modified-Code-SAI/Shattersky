import { GAME_DATA, indexGameData, type StructureDef } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { checkLayout, countByType } from './layout.ts';
import { PATTERN_IDS, PATTERN_NOTES, buildStronghold, kitFor } from './patterns.ts';

const TIERS = [1, 2, 3, 4, 5];

/** A building that homes a Paragon or holds the garrison, which the kit always keeps. */
function guards(role: StructureDef['role']): boolean {
  return role === 'homesParagon' || role === 'holdsGarrison';
}

describe('stronghold patterns', () => {
  it('builds a legal stronghold from every pattern, at every tier', () => {
    for (const pattern of PATTERN_IDS) {
      for (const tier of TIERS) {
        for (let seed = 1; seed <= 6; seed++) {
          const layout = buildStronghold({ pattern, tier, seed });
          expect(checkLayout(layout, tier), `${pattern}, tier ${tier}, seed ${seed}`).toEqual([]);
        }
      }
    }
  });

  it('finds room for every building the tier allows', () => {
    for (const pattern of PATTERN_IDS) {
      for (const tier of TIERS) {
        const counts = countByType(buildStronghold({ pattern, tier, seed: 3 }));
        const somethingFlies = GAME_DATA.units.some(
          (unit) => unit.layer === 'air' && unit.unlockTier <= tier,
        );
        // Over the tier's structure limit, the kit leaves out a few of the
        // buildings that neither fight nor guard. See the next test.
        const kit = kitFor(GAME_DATA, tier).others;
        for (const def of GAME_DATA.structures) {
          if (def.category === 'wall' || def.category === 'trap') continue;
          // A defense against flyers alone is not built while nothing flies.
          const idle = def.weapon?.hits === 'air' && !somethingFlies;
          const allowed = def.unlockTier > tier || idle ? 0 : (def.maxCount[tier - 1] ?? 0);
          const other = def.category !== 'defense' && def.category !== 'core' && !guards(def.role);
          const wanted = other ? kit.filter((type) => type === def.id).length : allowed;
          expect(counts[def.id] ?? 0, `${def.id} in ${pattern} at tier ${tier}`).toBe(wanted);
        }
      }
    }
  });

  it('keeps every defense and guard, and thins the other buildings to the structure limit', () => {
    for (const tier of TIERS) {
      const kit = kitFor(GAME_DATA, tier);
      const limit = GAME_DATA.ascension.find((entry) => entry.tier === tier)!.structureLimit;
      const size = kit.defenses.length + kit.guards.length + kit.others.length;
      // The Starheart takes one place of the limit.
      expect(size, `tier ${tier}`).toBeLessThanOrEqual(limit - 1);
      for (const def of GAME_DATA.structures) {
        if (def.category === 'defense' || def.category === 'core' || guards(def.role)) continue;
        if (def.category === 'wall' || def.category === 'trap' || def.unlockTier > tier) continue;
        const kept = kit.others.filter((type) => type === def.id).length;
        const allowed = def.maxCount[tier - 1] ?? 0;
        expect(kept, `${def.id} at tier ${tier}`).toBeLessThanOrEqual(allowed);
        // A building is left out only to keep the stronghold under its limit.
        if (kept < allowed) expect(size, `tier ${tier}`).toBe(limit - 1);
      }
    }
    // Today it is tier V that allows more than its limit holds.
    expect(kitFor(GAME_DATA, 5).others.length).toBeLessThan(
      GAME_DATA.structures
        .filter(
          (def) =>
            def.category !== 'defense' &&
            def.category !== 'core' &&
            def.category !== 'wall' &&
            def.category !== 'trap' &&
            !guards(def.role),
        )
        .reduce((sum, def) => sum + (def.maxCount[4] ?? 0), 0),
    );
  });

  it('builds a crowded stronghold with tighter gaps before it leaves a building out', () => {
    // A game with one more of every defense than this one allows at tier V:
    // more than a pattern that spreads its buildings out has room for.
    const data = {
      ...GAME_DATA,
      structures: GAME_DATA.structures.map((def) =>
        def.category === 'defense'
          ? { ...def, maxCount: def.maxCount.map((most, i) => (i === 4 ? most + 1 : most)) }
          : def,
      ),
    };
    const kit = kitFor(data, 5);
    const wanted = kit.defenses.length + kit.guards.length + kit.others.length;
    expect(kit.defenses.length).toBeGreaterThan(kitFor(GAME_DATA, 5).defenses.length);
    const index = indexGameData(data);
    for (const pattern of PATTERN_IDS) {
      for (let seed = 1; seed <= 12; seed++) {
        const layout = buildStronghold({ pattern, tier: 5, seed, data });
        expect(checkLayout(layout, 5, data), `${pattern}, seed ${seed}`).toEqual([]);
        const built = layout.filter((entry) => {
          const category = index.structure(entry.type)?.category;
          return category !== 'wall' && category !== 'core' && category !== 'trap';
        });
        expect(built, `${pattern}, seed ${seed}`).toHaveLength(wanted);
      }
    }
  });

  it('builds no defense against flyers at a tier where nothing flies', () => {
    const stormpiercer = GAME_DATA.structures.find((def) => def.id === 'stormpiercer')!;
    // It can be built a tier before the first flyer comes.
    expect(stormpiercer.maxCount[1]).toBeGreaterThan(0);
    expect(kitFor(GAME_DATA, 2).defenses).not.toContain('stormpiercer');
    expect(kitFor(GAME_DATA, 3).defenses).toContain('stormpiercer');
    // Asked for by name, as the defense duels do, it is still left out.
    expect(kitFor(GAME_DATA, 2, { stormpiercer: 1 }).defenses).toEqual([]);
  });

  it('puts up walls with a gate in them', () => {
    for (const pattern of PATTERN_IDS) {
      const counts = countByType(buildStronghold({ pattern, tier: 2, seed: 1 }));
      expect(counts.wall ?? 0, pattern).toBeGreaterThan(10);
      expect(counts.gate ?? 0, pattern).toBeGreaterThan(0);
    }
  });

  it('builds the same stronghold from the same seed, and another from another', () => {
    for (const pattern of PATTERN_IDS) {
      const one = buildStronghold({ pattern, tier: 2, seed: 11 });
      expect(buildStronghold({ pattern, tier: 2, seed: 11 })).toEqual(one);
      const others = [12, 13, 14, 15].map((seed) => buildStronghold({ pattern, tier: 2, seed }));
      expect(others.some((other) => JSON.stringify(other) !== JSON.stringify(one))).toBe(true);
    }
  });

  it('builds with only the defenses it is told to', () => {
    const layout = buildStronghold({
      pattern: 'bastions',
      tier: 2,
      seed: 4,
      defenses: { boltTurret: 3 },
    });
    const counts = countByType(layout);
    expect(counts.boltTurret).toBe(3);
    expect(counts.watchspire).toBeUndefined();
    // Everything that is not a defense is still there.
    expect(counts.quarry).toBe(3);
    expect(checkLayout(layout, 2)).toEqual([]);
  });

  it('never asks for more of a defense than the tier allows', () => {
    const kit = kitFor(GAME_DATA, 1, { boltTurret: 9, watchspire: 0 });
    expect(kit.defenses).toEqual(['boltTurret', 'boltTurret']);
  });

  it('keeps to the structure limit by leaving out other buildings before defenses', () => {
    const limitedTo = (structureLimit: number) => ({
      ...GAME_DATA,
      ascension: GAME_DATA.ascension.map((entry) =>
        entry.tier === 2 ? { ...entry, structureLimit } : entry,
      ),
    });
    const full = kitFor(GAME_DATA, 2);
    // Room for the Starheart, the defenses, the Paragon's home and four more.
    const tight = kitFor(limitedTo(1 + full.defenses.length + full.guards.length + 4), 2);
    expect(tight.defenses).toEqual(full.defenses);
    expect(tight.guards).toEqual(['paragonSanctum']);
    expect(tight.others).toHaveLength(4);
    // It thins evenly: one of each kind is still there, not four of the first.
    expect(new Set(tight.others).size).toBe(4);
    // With no room for anything else, defenses go too.
    const bare = kitFor(limitedTo(3), 2);
    expect(bare.others).toEqual([]);
    expect(bare.guards).toEqual([]);
    expect(bare.defenses).toHaveLength(2);
    // And a stronghold built from a thinned kit is still a legal one.
    const data = limitedTo(12);
    const layout = buildStronghold({ pattern: 'keep', tier: 2, seed: 1, data });
    expect(checkLayout(layout, 2, data)).toEqual([]);
  });

  it('stands the Paragon Sanctum and the Garrison Hall close to the Starheart', () => {
    const index = indexGameData(GAME_DATA);
    for (const pattern of PATTERN_IDS) {
      for (const tier of [1, 3]) {
        for (let seed = 1; seed <= 6; seed++) {
          const layout = buildStronghold({ pattern, tier, seed });
          const core = layout.find((entry) => entry.type === 'starheart')!;
          const coreSize = index.structure('starheart')!.footprint.w;
          const guards = layout.filter(
            (entry) => entry.type === 'paragonSanctum' || entry.type === 'garrisonHall',
          );
          expect(guards, `${pattern}, tier ${tier}`).toHaveLength(tier === 1 ? 1 : 2);
          for (const guard of guards) {
            const size = index.structure(guard.type)!.footprint.w;
            // The bare ground between the two buildings, in tiles.
            const gap = Math.max(
              core.tile.tx - (guard.tile.tx + size),
              guard.tile.tx - (core.tile.tx + coreSize),
              core.tile.ty - (guard.tile.ty + size),
              guard.tile.ty - (core.tile.ty + coreSize),
            );
            expect(gap, `${guard.type} in ${pattern}, tier ${tier}, seed ${seed}`).toBeLessThan(8);
          }
        }
      }
    }
  });

  it('has a sentence about every pattern', () => {
    for (const pattern of PATTERN_IDS) expect(PATTERN_NOTES[pattern].length).toBeGreaterThan(20);
  });

  it('lays the patterns out differently', () => {
    const index = indexGameData(GAME_DATA);
    // How far the defenses stand from the Starheart, on average.
    const reach = (pattern: (typeof PATTERN_IDS)[number]): number => {
      let total = 0;
      let count = 0;
      for (let seed = 1; seed <= 4; seed++) {
        const layout = buildStronghold({ pattern, tier: 2, seed });
        const core = layout.find((entry) => entry.type === 'starheart')!;
        for (const entry of layout) {
          if (index.structure(entry.type)?.category !== 'defense') continue;
          // The Starheart is four tiles wide and a defense two.
          total += Math.hypot(
            entry.tile.tx + 1 - (core.tile.tx + 2),
            entry.tile.ty + 1 - (core.tile.ty + 2),
          );
          count += 1;
        }
      }
      return total / count;
    };
    expect(reach('keep')).toBeLessThan(reach('sprawl'));
    expect(reach('sprawl')).toBeLessThan(reach('outposts'));
  });
});
