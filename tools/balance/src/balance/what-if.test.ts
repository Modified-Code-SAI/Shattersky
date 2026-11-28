import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { withChanges } from './what-if.ts';

describe('trying a number out', () => {
  it('changes a copy and leaves the game data alone', () => {
    const before = JSON.stringify(GAME_DATA);
    const changed = withChanges(GAME_DATA, [
      'units.glintshot.levels.0.hp=41',
      'structures.boltTurret.weapon.rangeMilli=5000',
      'rules.raid.assaultMs=90000',
    ]);
    expect(changed.units.find((unit) => unit.id === 'glintshot')?.levels[0]?.hp).toBe(41);
    expect(changed.structures.find((def) => def.id === 'boltTurret')?.weapon?.rangeMilli).toBe(
      5000,
    );
    expect(changed.rules.raid.assaultMs).toBe(90_000);
    expect(JSON.stringify(GAME_DATA)).toBe(before);
  });

  it('hands the data back untouched when there is nothing to change', () => {
    expect(withChanges(GAME_DATA, [])).toBe(GAME_DATA);
  });

  it('names an entry of a list by its position too', () => {
    const changed = withChanges(GAME_DATA, ['ascension.1.armyCapacity=40']);
    expect(changed.ascension[1]?.armyCapacity).toBe(40);
  });

  it('says what is wrong with a change it cannot make', () => {
    expect(() => withChanges(GAME_DATA, ['units.dragon.levels.0.hp=9'])).toThrow(
      'nothing in the list is called "dragon"',
    );
    expect(() => withChanges(GAME_DATA, ['units.glintshot.wings=2'])).toThrow(
      'there is no "wings"',
    );
    expect(() => withChanges(GAME_DATA, ['units.glintshot.levels.0.hp=4.5'])).toThrow(
      'path=whole number',
    );
    expect(() => withChanges(GAME_DATA, ['units.glintshot.levels.0.hp'])).toThrow(
      'path=whole number',
    );
    expect(() => withChanges(GAME_DATA, ['units.glintshot.name=7'])).toThrow('is not a number');
  });

  it('refuses a change that leaves the game data broken', () => {
    expect(() => withChanges(GAME_DATA, ['units.glintshot.levels.0.hp=0'])).toThrow();
  });
});
