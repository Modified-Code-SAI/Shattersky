import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { RaidView, WorldView } from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import { EMPTY_LAYOUT, builderScenario } from '../game/scenarios.ts';
import { amount, clock, hex, roman } from './format.ts';
import {
  buildBuildModel,
  buildRaidModel,
  buildTopBar,
  keyOf,
  secondsUntil,
  type RaidExtras,
} from './model.ts';

const data = indexGameData(GAME_DATA);
const bindings = defaultBindings();

function demo() {
  const world = createSim(createDemoSetup(1)).world;
  const player = world.players[0];
  const raid = world.raids[0];
  if (player === undefined || raid === undefined) throw new Error('The demo has no raid.');
  return { world, player, raid };
}

const WATCHING: RaidExtras = { kind: 'provingGround', armed: null, autoplay: false, bindings };

describe('writing numbers', () => {
  it('writes a clock as minutes and seconds', () => {
    expect(clock(125)).toBe('2:05');
    expect(clock(59.9)).toBe('0:59');
    expect(clock(-4)).toBe('0:00');
  });

  it('writes a checksum as eight capital hex digits', () => {
    expect(hex(255)).toBe('000000FF');
    expect(hex(0xdeadbeef)).toBe('DEADBEEF');
  });

  it('writes tiers in Roman numerals', () => {
    expect([1, 2, 3, 4, 5].map(roman)).toEqual(['I', 'II', 'III', 'IV', 'V']);
    expect(roman(9)).toBe('9');
  });

  it('shortens large amounts', () => {
    expect(amount(950)).toBe('950');
    expect(amount(9999)).toBe('9999');
    expect(amount(12_400)).toBe('12.4k');
    expect(amount(250_000)).toBe('250k');
    expect(amount(3_200_000)).toBe('3.2m');
  });
});

describe('secondsUntil', () => {
  it('counts whole seconds, rounded up, and never below zero', () => {
    const world = { tick: 100 } as WorldView;
    expect(secondsUntil(world, 100)).toBe(0);
    expect(secondsUntil(world, 101)).toBe(1);
    expect(secondsUntil(world, 140)).toBe(2);
    expect(secondsUntil(world, 20)).toBe(0);
    expect(secondsUntil(world, null)).toBe(0);
  });
});

describe('the top bar', () => {
  it('shows what the player holds and can hold', () => {
    const { world, player } = demo();
    const bar = buildTopBar(world, player, 'provingGround');
    expect(bar.skystone).toEqual({
      amount: player.resources.skystone,
      capacity: player.storage.skystone,
    });
    expect(bar.tier).toBe(player.tier);
    expect(bar.army).toEqual({ used: player.armyUsed, capacity: player.armyCapacity });
  });

  it('lists every seat’s Renown and marks the player’s own', () => {
    const { world, player } = demo();
    const bar = buildTopBar(world, player, 'provingGround');
    expect(bar.players.map((seat) => seat.seat)).toEqual(world.players.map((seat) => seat.id));
    expect(bar.players.filter((seat) => seat.local)).toHaveLength(1);
    expect(bar.players.find((seat) => seat.local)?.seat).toBe(player.id);
  });

  it('names the solo mode when the match has no clock, and the phase when it has', () => {
    const { world, player } = demo();
    expect(buildTopBar(world, player, 'builder')).toMatchObject({
      phase: 'Stronghold builder',
      secondsLeft: null,
    });
    const clocked = {
      ...world,
      tick: 0,
      match: { ...world.match, phase: 'founding', phaseEndsTick: 1200 },
    } as WorldView;
    expect(buildTopBar(clocked, player, 'provingGround')).toMatchObject({
      phase: 'Founding',
      secondsLeft: 60,
    });
  });
});

describe('the raid deck', () => {
  it('has a card for each kind of squad, with its key and how many are left', () => {
    const { world, player, raid } = demo();
    const model = buildRaidModel(world, data, player, raid, WATCHING);
    expect(model.squads.map((card) => [card.unitType, card.count, card.key])).toEqual([
      ['kindling', 3, '1'],
      ['glintshot', 2, '2'],
      ['cragback', 2, '3'],
    ]);
    expect(model.squads[0]).toMatchObject({ name: 'Kindling', selected: false });
    expect(model.squads[0]?.squadSize).toBeGreaterThan(1);
    expect(model.paragon).toBeNull();
    expect(model.invocations).toEqual([]);
  });

  it('marks the card in hand', () => {
    const { world, player, raid } = demo();
    const model = buildRaidModel(world, data, player, raid, {
      ...WATCHING,
      armed: { kind: 'squad', unitType: 'glintshot' },
    });
    expect(model.squads.map((card) => card.selected)).toEqual([false, true, false]);
  });

  it('shows a card with no key when the player has unbound it', () => {
    const { world, player, raid } = demo();
    const model = buildRaidModel(world, data, player, raid, {
      ...WATCHING,
      bindings: { ...bindings, slot1: [] },
    });
    expect(model.squads[0]?.key).toBe('');
  });

  it('reports the raid’s clock and progress', () => {
    const { world, player, raid } = demo();
    const model = buildRaidModel(world, data, player, raid, WATCHING);
    expect(model.phase).toBe(raid.phase);
    expect(model.secondsLeft).toBe(secondsUntil(world, raid.phaseEndsTick));
    expect(model.destroyed).toBe(0);
    expect(model.destructible).toBe(raid.destructible);
    expect(model.sigils).toEqual([]);
  });

  it('tells the player what to do next', () => {
    const { world, player, raid } = demo();
    const hint = (extras: Partial<RaidExtras>, view: RaidView = raid): string =>
      buildRaidModel(world, data, player, view, { ...WATCHING, ...extras }).hint;

    expect(hint({})).toBe('Pick a squad, then click the sandy ring to land it.');
    expect(hint({ autoplay: true })).toContain('playing itself');
    expect(hint({ armed: { kind: 'squad', unitType: 'kindling' } })).toContain('sandy ring');
    expect(hint({ armed: { kind: 'paragon' } })).toContain('Paragon');
    expect(hint({ armed: { kind: 'invocation', invocation: 'any' } })).toContain('strike');
    expect(hint({}, { ...raid, phase: 'scout' })).toContain('Scouting');

    const spent = { ...player, squads: player.squads.map((stock) => ({ ...stock, count: 0 })) };
    expect(buildRaidModel(world, data, spent, raid, WATCHING).hint).toBe(
      'All squads have landed. They fight on their own.',
    );
  });
});

describe('the build drawer', () => {
  function builder() {
    const world = createSim(builderScenario(1, 1, EMPTY_LAYOUT).setup).world;
    const player = world.players[0];
    if (player === undefined) throw new Error('The builder has no player.');
    return { world, player };
  }
  const NOTHING = {
    piece: null,
    selected: null,
    blueprint: null,
    blueprintNext: null,
    bindings,
  };

  it('offers the pieces with number keys and counts the buildings', () => {
    const { world, player } = builder();
    const model = buildBuildModel(world, data, player, NOTHING);
    expect(model.tier).toBe(1);
    expect(model.cards.length).toBeGreaterThan(3);
    expect(model.cards[0]?.key).toBe('1');
    expect(model.cards.every((card) => !card.selected)).toBe(true);
    expect(model.structures.count).toBe(1);
    expect(model.structures.limit).toBeGreaterThan(1);
    expect(model.selection).toBeNull();
    expect(model.hasBlueprint).toBe(false);
    expect(model.buildNext).toBeNull();
  });

  it('marks the piece in hand and explains how to place it', () => {
    const { world, player } = builder();
    const turret = buildBuildModel(world, data, player, { ...NOTHING, piece: 'boltTurret' });
    expect(turret.cards.find((card) => card.selected)?.type).toBe('boltTurret');
    expect(turret.hint).toBe('Click the grid to place it, R to turn it. Right click puts it away.');
    const wall = buildBuildModel(world, data, player, { ...NOTHING, piece: 'wall' });
    expect(wall.hint).toContain('paint a wall');
  });

  it('describes the selected structure', () => {
    const { world, player } = builder();
    const starheart = world.structures[0];
    if (starheart === undefined) throw new Error('No Starheart.');
    const model = buildBuildModel(world, data, player, { ...NOTHING, selected: starheart.id });
    expect(model.selection).toMatchObject({
      name: 'Starheart',
      category: 'core',
      level: 1,
      hp: starheart.hp,
      maxHp: starheart.maxHp,
    });
    expect(model.hint).toContain('Drag it');
  });

  it('forgets a selection that is no longer standing', () => {
    const { world, player } = builder();
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: 9999 }).selection,
    ).toBeNull();
  });

  it('names the next piece of the blueprint', () => {
    const { world, player } = builder();
    const model = buildBuildModel(world, data, player, {
      ...NOTHING,
      blueprint: { tier: 1, layout: EMPTY_LAYOUT },
      blueprintNext: 'Bolt Turret',
    });
    expect(model.hasBlueprint).toBe(true);
    expect(model.buildNext).toBe('Bolt Turret');
  });
});

describe('keyOf', () => {
  it('shows the first key of an action, or nothing', () => {
    expect(keyOf(bindings, 'panForward')).toBe('W');
    expect(keyOf({ ...bindings, panForward: [] }, 'panForward')).toBe('');
  });
});
