import { GAME_DATA, type StructureDef } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { modeOf, weaponOf } from './modes.ts';

function structure(id: string): StructureDef {
  const found = GAME_DATA.structures.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`The game data has no ${id}.`);
  return found;
}

describe('the modes of a defense', () => {
  it('finds the mode named, or the first one', () => {
    const repeater = structure('aetherRepeater');
    expect(modeOf(repeater, 'skyAndGround')?.id).toBe('skyAndGround');
    expect(modeOf(repeater, null)?.id).toBe('longReach');
    expect(modeOf(repeater, 'nothing')?.id).toBe('longReach');
    expect(modeOf(structure('boltTurret'), null)).toBeNull();
  });

  it('fights with the structure’s own weapon in the first mode, and the mode’s in another', () => {
    const repeater = structure('aetherRepeater');
    expect(weaponOf(repeater, 'longReach')).toBe(repeater.weapon);
    expect(weaponOf(repeater, null)).toBe(repeater.weapon);
    expect(weaponOf(repeater, 'skyAndGround')).toBe(repeater.modes?.[1]?.weapon);
    expect(weaponOf(structure('boltTurret'), null)).toBe(structure('boltTurret').weapon);
    expect(weaponOf(structure('wall'))).toBeUndefined();
  });
});
