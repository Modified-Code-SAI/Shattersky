import { GAME_DATA, indexGameData, type UnitDef } from '@shattersky/data';
import type { PlayerView, StructureView, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { counterAdvice, islandLook, mixAdvice, winningChoices, type IslandLook } from './advice.ts';

const data = indexGameData(GAME_DATA);

function unit(id: string): UnitDef {
  const def = data.unit(id);
  if (def === undefined) throw new Error(`No troop ${id} in the game data.`);
  return def;
}

/** An island with nothing that stands out. */
const PLAIN: IslandLook = {
  groundOnly: 1,
  antiAir: 1,
  airOnly: 0,
  walls: 0,
  pushers: [],
  bursts: [],
};

let next = 1;
function standing(type: string, owner = 1, more: Partial<StructureView> = {}): StructureView {
  return {
    id: next++,
    type,
    owner,
    island: owner,
    tile: { tx: 0, ty: 0 },
    facing: 0,
    level: 1,
    hp: 100,
    maxHp: 100,
    state: 'active',
    stateEndsTick: null,
    hidden: false,
    target: null,
    mode: null,
    focus: 0,
    ...more,
  };
}

describe("what a raider sees of a rival's island", () => {
  it('counts the defenses in sight by what they hit, and the walls', () => {
    const world = {
      structures: [
        standing('boltTurret'),
        standing('boltTurret'),
        standing('stormpiercer'),
        standing('watchspire'),
        standing('galeHorn'),
        standing('cometcaster'),
        ...Array.from({ length: 4 }, () => standing('wall')),
        standing('gate'),
        // Another seat's defense is not this island's.
        standing('stormpiercer', 0),
      ],
    } as unknown as WorldView;
    expect(islandLook(world, data, 1)).toEqual({
      groundOnly: 3,
      antiAir: 3,
      airOnly: 1,
      walls: 5,
      pushers: ['Gale Horn'],
      bursts: ['Gale Horn', 'Cometcaster'],
    });
  });

  it('counts a defense with modes by the way its Warden set it', () => {
    const world = {
      structures: [
        standing('aetherRepeater', 1, { mode: 'longReach' }),
        standing('aetherRepeater', 1, { mode: 'skyAndGround' }),
      ],
    } as unknown as WorldView;
    expect(islandLook(world, data, 1)).toMatchObject({ groundOnly: 1, antiAir: 1, airOnly: 0 });
  });

  it('never shows a hidden trap, a sleeping Ambush Coil or rubble', () => {
    const world = {
      structures: [
        standing('ambushCoil', 1, { hidden: true }),
        standing('snapmine', 1, { hidden: true }),
        standing('stormpiercer', 1, { state: 'destroyed', hp: 0 }),
      ],
    } as unknown as WorldView;
    const look = islandLook(world, data, 1);
    expect(look.antiAir).toBe(0);
    expect(look.bursts).toEqual([]);
  });
});

describe('which troops suit an island', () => {
  const early = [unit('kindling'), unit('glintshot'), unit('cragback'), unit('tuskram')];
  const withFlyers = [...early, unit('thunderManta')];

  it('sends flyers where nothing can shoot them', () => {
    const open = { ...PLAIN, groundOnly: 3, antiAir: 0 };
    const train = counterAdvice(open, withFlyers, 'train', 'Brindle');
    expect(train?.text).toBe(
      "No defense on Brindle's island can shoot flyers. Train the Thunder Manta: it flies, so nothing there can hit it.",
    );
    expect(train?.unit).toBe('thunderManta');
    expect(counterAdvice(open, withFlyers, 'land', 'Brindle')?.text).toBe(
      'No defense here can shoot flyers. Land your Thunder Manta first: nothing will shoot back at it.',
    );
    // Without a flyer to send, the open sky is no help.
    expect(counterAdvice(open, early, 'train', 'Brindle')).toBeNull();
  });

  it('sends ground troops where many defenses shoot flyers', () => {
    const guarded = { ...PLAIN, groundOnly: 1, antiAir: 3, airOnly: 2 };
    const train = counterAdvice(guarded, withFlyers, 'train', 'Brindle');
    expect(train?.text).toBe(
      "Brindle's island has three defenses that shoot flyers. Train ground troops such as the Kindling for a raid there.",
    );
    expect(train?.unit).toBe('kindling');
    expect(counterAdvice(guarded, withFlyers, 'land', 'Brindle')?.text).toContain(
      'Three defenses here shoot flyers. Land your ground troops first',
    );
  });

  it('names the troop that gets past walls', () => {
    const walled = { ...PLAIN, walls: 24 };
    const train = counterAdvice(walled, early, 'train', 'Brindle');
    expect(train?.text).toBe(
      "Walls ring the buildings on Brindle's island. Train the Tuskram: it breaks walls.",
    );
    expect(train?.unit).toBe('tuskram');
    expect(counterAdvice(walled, early, 'land', 'Brindle')?.text).toContain(
      'Land your Tuskram by a wall first: it breaks a way in for the rest.',
    );
    const leaping = counterAdvice(walled, [unit('kindling'), unit('vaulter')], 'land', 'Brindle');
    expect(leaping?.text).toContain('Your Vaulter jumps over them');
  });

  it('names a troop that stands firm against a hard push', () => {
    const windy = { ...PLAIN, pushers: ['Gale Horn'], bursts: ['Gale Horn'] };
    const train = counterAdvice(windy, early, 'train', 'Brindle');
    expect(train?.text).toBe(
      'Brindle has a Gale Horn, which blows light troops away. Train the Cragback: it stands firm.',
    );
    expect(train?.unit).toBe('cragback');
  });

  it('spreads a crowd out where one shot hits a whole group', () => {
    const bursting = { ...PLAIN, bursts: ['Cometcaster'] };
    expect(counterAdvice(bursting, early, 'land', 'Brindle')).toEqual({
      text: 'The Cometcaster here hits a whole group at once. Land your Kindling squads in different places, not all in one spot.',
      unit: 'kindling',
    });
    expect(counterAdvice(bursting, early, 'train', 'Brindle')?.unit).toBe('cragback');
  });

  it('says nothing when nothing stands out', () => {
    expect(counterAdvice(PLAIN, withFlyers, 'train', 'Brindle')).toBeNull();
    expect(counterAdvice(PLAIN, withFlyers, 'land', 'Brindle')).toBeNull();
  });
});

describe('a mix of troops', () => {
  const player = (squads: PlayerView['squads']): PlayerView =>
    ({ squads, training: [], healing: [] }) as unknown as PlayerView;
  const trainable = [unit('kindling'), unit('glintshot')];

  it('names another kind when every squad is of one', () => {
    const advice = mixAdvice(data, player([{ unitType: 'kindling', count: 3 }]), trainable);
    expect(advice).toEqual({
      text: 'All your squads are Kindling. A mix does better: the Glintshot shoots from a distance.',
      unit: 'glintshot',
    });
  });

  it('says nothing to an army that is mixed already, or has no squads', () => {
    const mixed = player([
      { unitType: 'kindling', count: 2 },
      { unitType: 'glintshot', count: 1 },
    ]);
    expect(mixAdvice(data, mixed, trainable)).toBeNull();
    expect(mixAdvice(data, player([]), trainable)).toBeNull();
  });
});

describe('the choices that win, on the help page', () => {
  it('names defenses and troops from the game data', () => {
    const lines = winningChoices(GAME_DATA);
    // The first three of a kind, in the order of the game data, which grows.
    expect(lines[0]).toMatch(
      /^Look before you land\. Some defenses shoot only at the ground, such as the Bolt Turret, the [A-Z][a-z]+( [A-Z][a-z]+)? and the [A-Z][a-z]+( [A-Z][a-z]+)?, and some only at flyers, such as the Stormpiercer\. /,
    );
    expect(lines[0]).toContain(
      'Send flyers such as the Thunder Manta and the Skywhale where few defenses can hit them, and ground troops where many can.',
    );
    expect(lines).toContain(
      'Walls slow troops down: the Tuskram breaks them, the Vaulter jumps over them and the Phasewalker slips through them, and flyers pass over them.',
    );
    expect(lines).toContain(
      'The Gale Horn and the Repulsor Pylon blow light troops away, but the Cragback and the Colossus stand firm.',
    );
    expect(lines.length).toBeGreaterThanOrEqual(6);
  });
});
