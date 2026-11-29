/**
 * The blueprint check: what a saved stronghold layout may hold at its tier.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { StructureSetup } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { checkBlueprint, type BlueprintProblem } from './blueprint.ts';
import { nextInt, seedRng } from './rng.ts';
import { createSim } from './sim.ts';
import { at, duel } from './testing.ts';

const INDEX = indexGameData(GAME_DATA);
/** The Starheart in the middle of the island. */
const HEART = at('starheart', 20, 20);

function check(tier: number, layout: readonly unknown[]): BlueprintProblem[] {
  return checkBlueprint(INDEX, { tier, layout: layout as StructureSetup[] });
}

/** True when a match can start with the layout as seat 1's stronghold. */
function starts(tier: number, layout: readonly StructureSetup[]): boolean {
  try {
    createSim(duel({}, { tier, layout }));
    return true;
  } catch {
    return false;
  }
}

describe('the blueprint check', () => {
  it('finds nothing wrong with a blueprint that can stand, and it starts a match', () => {
    const layout = [
      HEART,
      at('boltTurret', 14, 20),
      at('boltTurret', 14, 23),
      { ...at('boltTurret', 26, 20), facing: 1 as const },
      { ...at('cometcaster', 26, 24), level: 2 },
      at('wall', 19, 19),
      at('wall', 20, 19),
      at('snapmine', 18, 26),
      at('musterField', 14, 10),
    ];
    expect(check(2, layout)).toEqual([]);
    expect(starts(2, layout)).toBe(true);
  });

  it('names each piece that cannot stand, and why', () => {
    const layout = [
      HEART,
      { type: 5, tile: { tx: 14, ty: 14 }, facing: 0, level: 1 },
      at('moonCannon', 14, 14),
      at('cometcaster', 14, 14),
      { ...at('boltTurret', 14, 14), level: 2 },
      { ...at('boltTurret', 14, 14), mode: 'split' },
      at('boltTurret', 0, 0),
      at('boltTurret', 21, 21),
      at('boltTurret', 14, 20),
      at('boltTurret', 14, 24),
      at('boltTurret', 14, 28),
      { ...at('boltTurret', 26, 20), facing: 4 },
      { ...at('boltTurret', 26, 20), tile: { tx: 26.5, ty: 20 } },
      null,
    ];
    expect(check(1, layout)).toEqual([
      { piece: 1, problem: 'malformed' },
      { piece: 2, problem: 'unknownType' },
      // A Cometcaster needs tier II.
      { piece: 3, problem: 'locked' },
      { piece: 4, problem: 'badLevel' },
      // A Bolt Turret has no modes.
      { piece: 5, problem: 'unknownMode' },
      { piece: 6, problem: 'outsideBuildArea' },
      // On the Starheart.
      { piece: 7, problem: 'tileOccupied' },
      // Tier I has two Bolt Turrets.
      { piece: 10, problem: 'limitReached' },
      { piece: 11, problem: 'malformed' },
      { piece: 12, problem: 'malformed' },
      { piece: 13, problem: 'malformed' },
    ]);
  });

  it('takes a mode the defense has', () => {
    const repeater = { ...at('aetherRepeater', 14, 20), mode: 'skyAndGround' };
    expect(check(4, [HEART, repeater])).toEqual([]);
    expect(check(4, [HEART, { ...repeater, mode: 'single' }])).toEqual([
      { piece: 1, problem: 'unknownMode' },
    ]);
    expect(starts(4, [HEART, repeater])).toBe(true);
  });

  it('leaves a piece with a problem out of the checks of the pieces after it', () => {
    const layout = [
      HEART,
      // Neither takes the ground or a turret's place.
      at('cometcaster', 14, 14),
      { ...at('boltTurret', 14, 20), level: 3 },
      at('boltTurret', 14, 14),
      at('boltTurret', 14, 20),
    ];
    expect(check(1, layout)).toEqual([
      { piece: 1, problem: 'locked' },
      { piece: 2, problem: 'badLevel' },
    ]);
  });

  it('holds the tier’s structure limit, which walls and traps do not count toward', () => {
    const ascension = GAME_DATA.ascension.map((tier) =>
      tier.tier === 1 ? { ...tier, structureLimit: 3 } : tier,
    );
    const index = indexGameData({ ...GAME_DATA, ascension });
    const layout = [
      HEART,
      at('wall', 19, 19),
      at('boltTurret', 14, 20),
      at('snapmine', 18, 26),
      at('quarry', 26, 20),
      at('aetherWell', 26, 24),
      at('wall', 20, 19),
    ];
    expect(checkBlueprint(index, { tier: 1, layout })).toEqual([
      { piece: 5, problem: 'limitReached' },
    ]);
    // The Starheart counts, as it does in a match: three, with the turret and the quarry.
    expect(checkBlueprint(index, { tier: 1, layout: layout.slice(0, 5) })).toEqual([]);
  });

  it('wants one Starheart, at whatever level its piece names', () => {
    expect(check(1, [at('boltTurret', 14, 20)])).toEqual([{ piece: null, problem: 'noStarheart' }]);
    expect(check(1, [at('starheart', 0, 0)])).toEqual([
      { piece: 0, problem: 'outsideBuildArea' },
      { piece: null, problem: 'noStarheart' },
    ]);
    expect(check(1, [HEART, at('starheart', 14, 14)])).toEqual([
      { piece: 1, problem: 'limitReached' },
    ]);
    // It stands at its Warden's tier, but its level must be one it has.
    const high = { ...HEART, level: 5 };
    expect(check(1, [high])).toEqual([]);
    expect(starts(1, [high])).toBe(true);
    expect(check(1, [{ ...HEART, level: 6 }])).toEqual([
      { piece: 0, problem: 'badLevel' },
      { piece: null, problem: 'noStarheart' },
    ]);
  });

  it('knows only the game’s tiers, and checks nothing else without one', () => {
    for (const tier of [0, 6, 1.5, Number.NaN, '2' as unknown as number]) {
      expect(check(tier, [null])).toEqual([{ piece: null, problem: 'unknownTier' }]);
    }
    expect(checkBlueprint(INDEX, { tier: 1, layout: 'none' as unknown as [] })).toEqual([
      { piece: null, problem: 'noStarheart' },
    ]);
  });

  it('passes nothing a match would refuse, and what it passes still stands without the pieces it names', () => {
    const rng = seedRng(7);
    const ids = [...GAME_DATA.structures.map((def) => def.id), 'moonCannon'];
    const modes = ['longReach', 'single', 'split', 'skyAndGround', 'none'];
    let stood = 0;
    let kept = 0;
    for (let n = 0; n < 200; n += 1) {
      const tier = 1 + nextInt(rng, 5);
      const layout: StructureSetup[] = [];
      for (let i = 0; i < 40; i += 1) {
        const type = i === 0 ? 'starheart' : ids[nextInt(rng, ids.length)]!;
        const mode = nextInt(rng, 6) === 0 ? { mode: modes[nextInt(rng, modes.length)]! } : {};
        layout.push({
          type,
          tile: { tx: 4 + nextInt(rng, 36), ty: 4 + nextInt(rng, 36) },
          facing: nextInt(rng, 4) as 0 | 1 | 2 | 3,
          level: 1 + nextInt(rng, 4),
          ...mode,
        });
      }
      const problems = checkBlueprint(INDEX, { tier, layout });
      if (problems.length === 0) expect(starts(tier, layout), `blueprint ${n}`).toBe(true);
      const named = new Set(problems.map((problem) => problem.piece));
      const rest = layout.filter((_, piece) => !named.has(piece));
      kept += rest.length;
      const hasHeart = !named.has(null);
      expect(checkBlueprint(INDEX, { tier, layout: rest }), `blueprint ${n}`).toEqual(
        hasHeart ? [] : [{ piece: null, problem: 'noStarheart' }],
      );
      if (!hasHeart) continue;
      stood += 1;
      expect(starts(tier, rest), `blueprint ${n}`).toBe(true);
    }
    // Enough of them stand, in part, for the test to mean something.
    expect(stood).toBeGreaterThan(100);
    expect(kept).toBeGreaterThan(200 * 8);
  });
});
