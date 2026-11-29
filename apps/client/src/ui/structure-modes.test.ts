import { GAME_DATA, indexGameData, type StructureDef } from '@shattersky/data';
import type { Command, PlayerView, StructureView, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { holdingFireLine } from './defense.ts';
import {
  MODES_UNDER_RAID,
  holdingFire,
  holdsFireOf,
  modesNote,
  modesOf,
} from './structure-modes.ts';
import { weaponLine } from './weapons.ts';

const data = indexGameData(GAME_DATA);

function structure(id: string): StructureDef {
  const found = data.structure(id);
  if (found === undefined) throw new Error(`The game data has no ${id}.`);
  return found;
}

const repeater = structure('aetherRepeater');

function standing(mode: string | null, more: Partial<StructureView> = {}): StructureView {
  return {
    id: 7,
    type: 'aetherRepeater',
    owner: 0,
    level: 2,
    state: 'active',
    mode,
    ...more,
  } as StructureView;
}

const fine = () => null;

describe('the modes of the selected defense', () => {
  it('has a button for each, with what it does that way, the one it is in lit', () => {
    const modes = modesOf(repeater, standing('skyAndGround'), fine);
    expect(modes?.blocked).toBeNull();
    expect(modes?.choices).toEqual([
      {
        id: 'longReach',
        name: 'Long reach',
        line: weaponLine(repeater, 2, 'longReach'),
        current: false,
      },
      {
        id: 'skyAndGround',
        name: 'Sky and ground',
        line: weaponLine(repeater, 2, 'skyAndGround'),
        current: true,
      },
    ]);
    // A new one is in its first mode.
    expect(modesOf(repeater, standing(null), fine)?.choices[0]?.current).toBe(true);
    expect(modesOf(structure('boltTurret'), standing(null), fine)).toBeNull();
  });

  it('asks the game about the other mode, and says why it cannot be switched', () => {
    const asked: Command[] = [];
    const underRaid = (command: Command) => {
      asked.push(command);
      return 'underRaid' as const;
    };
    expect(modesOf(repeater, standing('longReach'), underRaid)?.blocked).toBe(MODES_UNDER_RAID);
    expect(asked).toEqual([{ type: 'setStructureMode', structure: 7, mode: 'skyAndGround' }]);
    const notYours = () => 'notYours' as const;
    expect(modesOf(repeater, standing(null), notYours)?.blocked).toBe(
      'That belongs to another Warden.',
    );
  });

  it('names the modes on the card in the drawer', () => {
    expect(modesNote(repeater.modes ?? [])).toBe(
      'Switch it at home between its modes: Long reach, or Sky and ground.',
    );
  });
});

describe('a defense that runs short of Aether', () => {
  const inMatch = { match: { mode: 'duel' } } as unknown as WorldView;
  const alone = { match: { mode: 'provingGround' } } as unknown as WorldView;
  const holding = (aether: number) =>
    ({ id: 0, resources: { skystone: 500, aether, starshards: 0 } }) as unknown as PlayerView;

  it('holds its fire while the stores hold less than a shot, in a match on the clock', () => {
    expect(holdsFireOf(inMatch, repeater, holding(1))).toBe(
      'It holds its fire: each shot takes 2 Aether, and your stores hold less.',
    );
    expect(holdsFireOf(inMatch, repeater, holding(2))).toBeNull();
    // Where nothing is paid for, it fires for free.
    expect(holdsFireOf(alone, repeater, holding(0))).toBeNull();
    expect(holdsFireOf(inMatch, structure('boltTurret'), holding(0))).toBeNull();
  });

  it('is named once in the defense panel, whatever stands of it', () => {
    const world = {
      ...inMatch,
      structures: [
        standing(null, { id: 1 }),
        standing(null, { id: 2 }),
        // A fallen one, and another Warden's, are not the player's worry.
        standing(null, { id: 3, state: 'destroyed' }),
        standing(null, { id: 4, owner: 1 }),
        { id: 5, type: 'boltTurret', owner: 0, state: 'active' },
      ],
    } as unknown as WorldView;
    expect(holdingFire(world, data, holding(0))).toEqual(['Aether Repeater']);
    expect(holdingFire(world, data, holding(50))).toEqual([]);
    expect(holdingFireLine(['Aether Repeater'])).toBe(
      'Your Aether Repeater holds its fire: your stores are too low for a shot.',
    );
    expect(holdingFireLine(['Aether Repeater', 'Sunlance'])).toBe(
      'Your Aether Repeater and Sunlance hold their fire: your stores are too low for a shot.',
    );
    expect(holdingFireLine([])).toBeNull();
  });
});
