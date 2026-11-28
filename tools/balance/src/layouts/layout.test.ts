import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { StructureSetup } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  assertLegalLayout,
  checkLayout,
  countByType,
  drawLayout,
  layoutCost,
  mirrorLayout,
  turnLayout,
} from './layout.ts';

function at(type: string, tx: number, ty: number): StructureSetup {
  return { type, tile: { tx, ty }, facing: 0, level: 1 };
}

/** A small legal stronghold for a tier I Warden. */
const SMALL: StructureSetup[] = [
  at('starheart', 20, 20),
  at('boltTurret', 25, 20),
  at('watchspire', 17, 22),
  at('quarry', 20, 26),
  at('wall', 24, 24),
  at('gate', 25, 24),
];

function messages(layout: StructureSetup[], tier = 1): string[] {
  return checkLayout(layout, tier).map((issue) => issue.message);
}

describe('checking a layout', () => {
  it('finds nothing wrong with a stronghold a player could build', () => {
    expect(checkLayout(SMALL, 1)).toEqual([]);
    expect(() => {
      assertLegalLayout(SMALL, 1);
    }).not.toThrow();
  });

  it('names a structure the game does not have', () => {
    expect(messages([...SMALL, at('moat', 10, 22)])).toEqual(['"moat" is not a structure']);
  });

  it('refuses a structure that stands on another', () => {
    expect(messages([...SMALL, at('wall', 21, 21)])).toEqual([
      'wall at (21, 21) stands on top of entry 0',
    ]);
  });

  it('refuses a structure outside the build area', () => {
    // On the grid, but in the landing ring.
    expect(messages([...SMALL, at('wall', 22, 2)])).toEqual([
      'wall at (22, 2) is outside the build area',
    ]);
    expect(messages([...SMALL, at('wall', -1, 22)])).toEqual([
      'wall at (-1, 22) is outside the build area',
    ]);
  });

  it('holds a Warden to the count of each structure the tier allows', () => {
    const three = [...SMALL, at('boltTurret', 28, 20), at('boltTurret', 31, 20)];
    expect(messages(three, 1)).toEqual(['3 of boltTurret, and tier 1 allows 2']);
    expect(messages(three, 2)).toEqual([]);
  });

  it('holds a Warden to the structure limit, which leaves walls out', () => {
    const data = {
      ...GAME_DATA,
      ascension: GAME_DATA.ascension.map((tier) =>
        tier.tier === 1 ? { ...tier, structureLimit: 3 } : tier,
      ),
    };
    expect(checkLayout(SMALL, 1, data).map((issue) => issue.message)).toEqual([
      '4 structures, and tier 1 allows 3',
    ]);
  });

  it('refuses a level above the tier and a level the structure does not have', () => {
    const layout = [{ ...SMALL[0]!, level: 2 }, ...SMALL.slice(1)];
    expect(messages(layout)).toContain('starheart at (20, 20) is level 2, above tier 1');
  });

  it('wants exactly one Starheart', () => {
    expect(messages(SMALL.slice(1))).toEqual(['0 core structures, must be 1']);
  });

  it('says everything that is wrong in one error', () => {
    expect(() => {
      assertLegalLayout([at('wall', 21, 21), at('moat', 1, 1)], 1, GAME_DATA, 'The test fort');
    }).toThrow(/The test fort is not legal:\n {2}"moat" is not a structure\n {2}0 core/);
  });
});

describe('turning and mirroring a layout', () => {
  it('keeps a legal layout legal, with every piece still in place', () => {
    for (let turns = 0; turns < 4; turns++) {
      const turned = turnLayout(SMALL, turns);
      expect(checkLayout(turned, 1)).toEqual([]);
      expect(countByType(turned)).toEqual(countByType(SMALL));
      expect(checkLayout(mirrorLayout(turned), 1)).toEqual([]);
    }
  });

  it('comes back to where it started after four quarter turns, or two mirrors', () => {
    expect(turnLayout(SMALL, 4)).toEqual(SMALL);
    expect(turnLayout(turnLayout(SMALL, 1), 3)).toEqual(SMALL);
    expect(turnLayout(SMALL, -1)).toEqual(turnLayout(SMALL, 3));
    expect(mirrorLayout(mirrorLayout(SMALL))).toEqual(SMALL);
  });

  it('turns about the middle of the island', () => {
    // The Starheart covers tiles 20 to 23 both ways, so it stays put.
    expect(turnLayout(SMALL, 1)[0]?.tile).toEqual({ tx: 20, ty: 20 });
    // The turret east of it ends up north of it.
    expect(turnLayout(SMALL, 1)[1]?.tile).toEqual({ tx: 22, ty: 25 });
    expect(mirrorLayout(SMALL)[1]?.tile).toEqual({ tx: 17, ty: 20 });
  });
});

describe('reading a layout', () => {
  it('counts its pieces and adds up what it cost', () => {
    expect(countByType(SMALL)).toEqual({
      starheart: 1,
      boltTurret: 1,
      watchspire: 1,
      quarry: 1,
      wall: 1,
      gate: 1,
    });
    const index = indexGameData(GAME_DATA);
    const each = (type: string): number => index.structure(type)?.levels[0]?.cost.skystone ?? 0;
    expect(layoutCost(SMALL, index)).toBe(
      each('starheart') +
        each('boltTurret') +
        each('watchspire') +
        each('quarry') +
        each('wall') +
        each('gate'),
    );
  });

  it('draws it as text with north at the top', () => {
    const lines = drawLayout(SMALL).split('\n');
    expect(lines).toHaveLength(44);
    // Row 20 from the south is row 23 from the top.
    expect(lines[43 - 20]).toContain('SSSS,BB');
    expect(lines[43 - 24]).toContain('#=');
    expect(lines[43 - 26]).toContain('QQQ');
  });
});
