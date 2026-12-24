import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  TICK_MS,
  type Command,
  type PlayerView,
  type RaidView,
  type WorldView,
} from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  EMPTY_LAYOUT,
  builderScenario,
  provingGroundScenario,
  teamScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { amount, clock, hex, roman } from './format.ts';
import {
  LAND_A_MENDER,
  LAND_A_SQUAD,
  buildBuildModel,
  buildRaidModel,
  buildTopBar,
  keyOf,
  secondsUntil,
  type RaidExtras,
} from './model.ts';
import { trapLine, weaponLine } from './weapons.ts';

const data = indexGameData(GAME_DATA);
const bindings = defaultBindings();

function demo() {
  const world = createSim(createDemoSetup(1)).world;
  const player = world.players[0];
  const raid = world.raids[0];
  if (player === undefined || raid === undefined) throw new Error('The demo has no raid.');
  return { world, player, raid };
}

const WATCHING: RaidExtras = {
  kind: 'provingGround',
  armed: null,
  autoplay: false,
  bindings,
  check: () => null,
};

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

  it('writes tiers and endless stages in Roman numerals', () => {
    expect([1, 2, 3, 4, 5, 6, 9, 14].map(roman)).toEqual([
      'I',
      'II',
      'III',
      'IV',
      'V',
      'VI',
      'IX',
      'XIV',
    ]);
    expect(roman(0)).toBe('0');
    expect(roman(400)).toBe('400');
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

  it('gives partners one number between them, where Wardens fight in teams', () => {
    const team = createSim(teamScenario(1).setup).world;
    const scored: WorldView = {
      ...team,
      players: team.players.map((seat, i) => ({ ...seat, renown: [3, 4, 2, 0][i] ?? 0 })),
    };
    const [you, partner, rival] = scored.players;
    if (you === undefined || partner === undefined || rival === undefined) {
      throw new Error('The team match has four seats.');
    }
    expect(buildTopBar(scored, you, 'skirmish').players).toEqual([
      { seat: 0, seats: [0, 1], renown: 7, local: true },
      { seat: 2, seats: [2, 3], renown: 2, local: false },
    ]);
    // The same row from the other seats: the partner's is the same side, a rival's the other.
    expect(buildTopBar(scored, partner, 'skirmish').players.map((side) => side.local)).toEqual([
      true,
      false,
    ]);
    expect(buildTopBar(scored, rival, 'skirmish').players.map((side) => side.local)).toEqual([
      false,
      true,
    ]);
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

  it('hides economy wisps and resolves army capacity fallback in Sky-Expedition', () => {
    const { world, player } = demo();
    const expeditionWorld: WorldView = {
      ...world,
      match: { ...world.match, mode: 'expedition' },
    };
    const noMusterPlayer: PlayerView = { ...player, tier: 2, armyUsed: 23, armyCapacity: 0 };
    const bar = buildTopBar(expeditionWorld, noMusterPlayer, 'provingGround', false, { data });
    expect(bar.wisps).toBeNull();
    expect(bar.army.used).toBe(23);
    expect(bar.army.capacity).toBe(Math.max(23, data.tier(2)?.armyCapacity ?? 0));
    expect(bar.army.capacity).toBeGreaterThanOrEqual(23);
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
    // Each card carries the sign of what its troop does, for its picture.
    expect(model.squads.map((card) => card.sign)).toEqual(['swarm', 'shot', 'bulwark']);
    expect(model.squads[0]?.squadSize).toBeGreaterThan(1);
    expect(model.paragon).toBeNull();
    expect(model.invocations).toEqual([]);
  });

  it('names the partners who fly the raid too', () => {
    const { world, player, raid } = demo();
    // A raid flown alone has none.
    expect(buildRaidModel(world, data, player, raid, WATCHING).partners).toEqual([]);
    const shared: RaidView = { ...raid, attackers: [player.id, 2] };
    expect(buildRaidModel(world, data, player, shared, WATCHING).partners).toEqual([2]);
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

  it('knows a troop that only mends, and says how to land it', () => {
    const { world, player, raid } = demo();
    // As if a Mendwing squad had come along.
    const withMender: PlayerView = {
      ...player,
      squads: [...player.squads, { unitType: 'mendwing', count: 1 }],
    };
    const deck = (armed: RaidExtras['armed']) =>
      buildRaidModel(world, data, withMender, raid, { ...WATCHING, armed });
    expect(deck(null).squads.map((card) => [card.unitType, card.fights])).toEqual([
      ['kindling', true],
      ['glintshot', true],
      ['cragback', true],
      ['mendwing', false],
    ]);
    expect(deck(null).squads[3]).toMatchObject({ sign: 'mender', role: 'Flying healer' });
    // A squad that fights is sent at a building. A healer has no use for one.
    expect(deck({ kind: 'squad', unitType: 'kindling' }).hint).toBe(LAND_A_SQUAD);
    expect(deck({ kind: 'squad', unitType: 'mendwing' }).hint).toBe(LAND_A_MENDER);
    expect(LAND_A_MENDER).not.toContain('building');
  });

  it('tells the player what to do next', () => {
    const { world, player, raid } = demo();
    const hint = (extras: Partial<RaidExtras>, view: RaidView = raid): string =>
      buildRaidModel(world, data, player, view, { ...WATCHING, ...extras }).hint;

    expect(hint({})).toBe('Pick a squad, then click the sandy ring to land it.');
    // With a partner on the raid, each of them lands up to 70% of their army.
    expect(hint({}, { ...raid, attackers: [...raid.attackers, 9] })).toContain(
      'each of you can land up to 70% of your army',
    );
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

  it('populates the live tactical hover inspector for visible enemy structures and hides hidden traps', () => {
    const { world, player, raid } = demo();
    const target = world.structures.find((s) => s.island === raid.island && s.type === 'starheart');
    expect(target).toBeDefined();
    if (target === undefined) return;
    const inspected = buildRaidModel(world, data, player, raid, {
      ...WATCHING,
      hoveredStructureId: target.id,
    });
    expect(inspected.hoverTarget).toMatchObject({
      id: target.id,
      name: 'Starheart',
      category: 'core',
      hp: target.hp,
      maxHp: target.maxHp,
    });
    // Hidden structures (e.g. unsprung traps) must never leak into the raider hover inspector.
    const hiddenWorld: WorldView = {
      ...world,
      structures: world.structures.map((s) => (s.id === target.id ? { ...s, hidden: true } : s)),
    };
    const hiddenModel = buildRaidModel(hiddenWorld, data, player, raid, {
      ...WATCHING,
      hoveredStructureId: target.id,
    });
    expect(hiddenModel.hoverTarget).toBeUndefined();
  });
});

describe('the Paragon and the powers in the raid deck', () => {
  /** The Proving ground with the real simulation deciding what is allowed. */
  function showcase() {
    const scenario = provingGroundScenario(1);
    const session = new Session(
      { setup: scenario.setup, localPlayer: 0, script: [], autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    );
    const model = () => {
      const world = session.sim.world;
      const player = world.players[0];
      const raid = world.raids[0];
      if (player === undefined || raid === undefined) throw new Error('No raid.');
      return buildRaidModel(world, data, player, raid, {
        ...WATCHING,
        check: (command) => session.check(command),
      });
    };
    const send = (command: Command): void => {
      session.send(command);
      session.advance(TICK_MS);
    };
    const wait = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) session.advance(TICK_MS);
    };
    return { session, model, send, wait };
  }
  const RING = { type: 'landParagon', at: { x: 22 * 65536, y: 41 * 65536 } } as Command;

  it('shows the Paragon waiting, with its key after the squads’ and its powers dark', () => {
    const { model } = showcase();
    const paragon = model().paragon;
    expect(paragon).toMatchObject({
      type: 'orrinVale',
      name: 'Orrin Vale',
      state: 'ready',
      key: '4',
      hp: 0,
    });
    expect(paragon?.powers.map((power) => [power.name, power.key, power.ready])).toEqual([
      ['Boulder Hurl', 'F', false],
      ['Ground Slam', 'G', false],
      ['Titanform', 'R', false],
    ]);
  });

  it('follows the Paragon down to the island and lights its powers', () => {
    const { session, model, send, wait } = showcase();
    send(RING);
    expect(model().paragon?.state).toBe('landing');
    wait(120);
    const paragon = model().paragon;
    const tier = session.sim.world.players[0]?.tier ?? 1;
    const levels = data.paragon('orrinVale')?.levels ?? [];
    expect(paragon?.state).toBe('fighting');
    expect(paragon?.hp).toBeGreaterThan(0);
    expect(paragon?.maxHp).toBe(levels[Math.min(tier, levels.length) - 1]?.hp);
    expect(paragon?.powers.map((power) => power.ready)).toEqual([true, true, true]);
  });

  it('points at the Paragon once no squad is left to land', () => {
    const { session, send, wait } = showcase();
    const hint = (): string => {
      const world = session.sim.world;
      const player = world.players[0];
      const raid = world.raids[0];
      if (player === undefined || raid === undefined) throw new Error('No raid.');
      // As if every squad had landed.
      const spent = { ...player, squads: player.squads.map((stock) => ({ ...stock, count: 0 })) };
      return buildRaidModel(world, data, spent, raid, WATCHING).hint;
    };
    expect(hint()).toBe("Pick Orrin Vale's card, then click the sandy ring to land your Paragon.");
    send(RING);
    expect(hint()).toBe('Orrin Vale is on the way down.');
    wait(120);
    expect(hint()).toBe('Right click sends Orrin Vale to a spot, or at a building or a defender.');
  });

  it('shows what a power costs, and its clock once it is used', () => {
    const { model, send, wait } = showcase();
    send(RING);
    wait(120);
    expect(model().paragon?.powers[2]?.price).toEqual([
      { resource: 'starshards', amount: 10, affordable: true },
    ]);
    expect(model().paragon?.powers[0]?.price).toEqual([]);

    send({ type: 'useParagonPower', slot: 2, at: null, target: null });
    const titanform = model().paragon?.powers[2];
    expect(titanform?.ready).toBe(false);
    expect(titanform?.cooldown).toBe(60);
    // The Starshards are spent, so the price reads as out of reach.
    expect(titanform?.price[0]?.affordable).toBe(false);
  });

  it('marks a power the tier has not unlocked', () => {
    const scenario = provingGroundScenario(1);
    const [raider, ...others] = scenario.setup.players;
    if (raider === undefined) throw new Error('No raider.');
    const world = createSim({
      ...scenario.setup,
      players: [{ ...raider, tier: 2 }, ...others],
    }).world;
    const player = world.players[0];
    const raid = world.raids[0];
    if (player === undefined || raid === undefined) throw new Error('No raid.');
    const powers = buildRaidModel(world, data, player, raid, WATCHING).paragon?.powers;
    expect(powers?.map((power) => power.lockedUntilTier)).toEqual([null, null, 3]);
  });

  it('lists the Invocations with their keys and how many are prepared', () => {
    const { model, send } = showcase();
    expect(
      model().invocations.map((card) => [card.name, card.key, card.count, card.ready]),
    ).toEqual([
      ['Starstrike', 'Z', 1, true],
      ['Mending Light', 'X', 1, true],
    ]);
    send({
      type: 'castInvocation',
      invocation: 'starstrike',
      at: { x: 22 * 65536, y: 22 * 65536 },
      direction: null,
    } as Command);
    expect(model().invocations.map((card) => [card.count, card.ready])).toEqual([
      [0, false],
      [1, true],
    ]);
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
    tab: 'defense' as const,
    power: null,
    heroPower: null,
    selected: null,
    canRemove: false,
    blueprint: null,
    bindings,
    sandbox: true,
    check: () => null,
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

  it('gives number keys to the cards under the open tab only', () => {
    const { world, player } = builder();
    const defenses = buildBuildModel(world, data, player, NOTHING);
    expect(defenses.tabs.map((tab) => tab.name)).toEqual([
      'Defenses',
      'Later defenses',
      'Walls and traps',
      'Economy',
      'Army',
    ]);
    expect(defenses.tabs.filter((tab) => tab.open).map((tab) => tab.id)).toEqual(['defense']);
    expect(defenses.tabKeys).toEqual({ previous: '[', next: ']' });
    expect(defenses.cards.find((card) => card.type === 'boltTurret')).toMatchObject({
      tab: 'defense',
      key: '1',
    });
    expect(defenses.cards.find((card) => card.type === 'wall')).toMatchObject({
      tab: 'walls',
      key: '',
    });

    const walls = buildBuildModel(world, data, player, { ...NOTHING, tab: 'walls' as const });
    expect(
      walls.cards.filter((card) => card.key !== '').map((card) => [card.type, card.key]),
    ).toEqual([
      ['wall', '1'],
      ['gate', '2'],
      ['snapmine', '3'],
      ['launchPlate', '4'],
      ['skyburstMine', '5'],
      ['greatCharge', '6'],
      ['whirlwindSnare', '7'],
      ['phantomCage', '8'],
    ]);
  });

  it('marks the tab that holds the piece in hand', () => {
    const { world, player } = builder();
    const model = buildBuildModel(world, data, player, {
      ...NOTHING,
      piece: 'warHall',
      tab: 'economy' as const,
    });
    expect(model.tabs.filter((tab) => tab.holdsPiece).map((tab) => tab.id)).toEqual(['army']);
    expect(model.tabs.find((tab) => tab.open)?.id).toBe('economy');
  });

  it('marks the piece in hand and explains how to place it', () => {
    const { world, player } = builder();
    const turret = buildBuildModel(world, data, player, { ...NOTHING, piece: 'boltTurret' });
    expect(turret.cards.find((card) => card.selected)?.type).toBe('boltTurret');
    // A defense's hint also says what the line drawn around it is.
    expect(turret.hint).toBe(
      'Click the grid to place it, R to turn it. The line around it is how far it reaches. ' +
        'Right click puts it away.',
    );
    const quarry = buildBuildModel(world, data, player, { ...NOTHING, piece: 'quarry' });
    expect(quarry.hint).toBe('Click the grid to place it, R to turn it. Right click puts it away.');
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
    expect(model.selection).toMatchObject({ canRemove: false, removeKey: 'Delete' });
    expect(model.hint).toBe('Drag it to move it. Click open ground to let go.');
  });

  it('says which key removes a selected structure that can be removed', () => {
    const layout = [
      ...EMPTY_LAYOUT,
      { type: 'boltTurret', tile: { tx: 12, ty: 12 }, facing: 0, level: 1 },
    ] as const;
    const world = createSim(builderScenario(1, 1, layout).setup).world;
    const player = world.players[0];
    const turret = world.structures.find((structure) => structure.type === 'boltTurret');
    if (player === undefined || turret === undefined) throw new Error('No turret.');
    const model = buildBuildModel(world, data, player, {
      ...NOTHING,
      selected: turret.id,
      canRemove: true,
    });
    expect(model.selection).toMatchObject({ name: 'Bolt Turret', canRemove: true });
    // A turret aims, so the turn key is worth a mention. The Starheart above is the same all round.
    expect(model.hint).toBe(
      'Drag it to move it, R to turn it, Delete to remove it. Click open ground to let go.',
    );
    expect(model.selection).toMatchObject({ canRotate: true, turnKey: 'R', front: null });
    // With no key bound, the hint leaves the key out.
    const unbound = buildBuildModel(world, data, player, {
      ...NOTHING,
      selected: turret.id,
      canRemove: true,
      bindings: { ...bindings, removePiece: [], rotatePiece: [] },
    });
    expect(unbound.hint).toBe('Drag it to move it. Click open ground to let go.');
    expect(unbound.selection?.removeKey).toBe('');
    expect(unbound.selection?.turnKey).toBe('');
  });

  it('says what the arrow means for a piece whose front matters', () => {
    const layout = [
      ...EMPTY_LAYOUT,
      { type: 'launchPlate', tile: { tx: 22, ty: 30 }, facing: 1, level: 1 },
      { type: 'garrisonHall', tile: { tx: 25, ty: 14 }, facing: 0, level: 1 },
      { type: 'galeHorn', tile: { tx: 14, ty: 26 }, facing: 2, level: 1 },
    ] as const;
    const world = createSim(builderScenario(1, 3, layout).setup).world;
    const player = world.players[0];
    if (player === undefined) throw new Error('The builder has no player.');
    const own = (type: string): number => {
      const found = world.structures.find((structure) => structure.type === type);
      if (found === undefined) throw new Error(`No ${type}.`);
      return found.id;
    };

    // In hand: the hint says what the arrow on the ground is for.
    const plate = buildBuildModel(world, data, player, { ...NOTHING, piece: 'launchPlate' });
    expect(plate.hint).toBe(
      'Click the grid to place it, R to turn it. It throws raiders the way the arrow points. ' +
        'Right click puts it away.',
    );
    const hall = buildBuildModel(world, data, player, { ...NOTHING, piece: 'garrisonHall' });
    expect(hall.hint).toContain('The arrow marks its door, where the garrison comes out.');
    const horn = buildBuildModel(world, data, player, { ...NOTHING, piece: 'galeHorn' });
    expect(horn.hint).toContain(
      'It blows raiders back the way the arrow points, and never turns: aim it now.',
    );

    // Standing: a square piece that turning changes all the same.
    const standing = buildBuildModel(world, data, player, {
      ...NOTHING,
      selected: own('launchPlate'),
      canRemove: true,
    });
    expect(standing.selection).toMatchObject({ canRotate: true, front: 'throws', sprung: false });
    expect(standing.hint).toContain('R to turn it');
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: own('garrisonHall') }).selection,
    ).toMatchObject({ canRotate: true, front: 'door' });
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: own('galeHorn') }).selection,
    ).toMatchObject({ canRotate: true, front: 'blows' });
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: own('starheart') }).selection,
    ).toMatchObject({ canRotate: false, front: null });
  });

  it('offers the modes of a defense that has them, and reads the weapon of the one it is in', () => {
    const repeater = {
      type: 'aetherRepeater',
      tile: { tx: 26, ty: 26 },
      facing: 0,
      level: 1,
      mode: 'skyAndGround',
    } as const;
    const world = createSim(builderScenario(1, 4, [...EMPTY_LAYOUT, repeater]).setup).world;
    const player = world.players[0];
    const standing = world.structures.find((structure) => structure.type === 'aetherRepeater');
    const def = data.structure('aetherRepeater');
    if (player === undefined || standing === undefined || def === undefined) {
      throw new Error('No Aether Repeater in the builder.');
    }
    const model = buildBuildModel(world, data, player, { ...NOTHING, selected: standing.id });
    expect(model.selection?.weapon).toBe(weaponLine(def, 1, 'skyAndGround'));
    expect(model.selection?.modes?.choices.map((choice) => [choice.name, choice.current])).toEqual([
      ['Long reach', false],
      ['Sky and ground', true],
    ]);
    // The builder pays for nothing, so it never holds its fire there.
    expect(model.selection?.holdsFire).toBeNull();
    const card = model.cards.find((entry) => entry.type === 'aetherRepeater');
    expect(card?.modes).toBe('Switch it at home between its modes: Long reach, or Sky and ground.');
    expect(model.cards.find((entry) => entry.type === 'boltTurret')?.modes).toBeNull();
  });

  it('says what a defense’s weapon does, on its card and where it stands', () => {
    const layout = [
      ...EMPTY_LAYOUT,
      { type: 'boltTurret', tile: { tx: 14, ty: 26 }, facing: 0, level: 1 },
    ] as const;
    const world = createSim(builderScenario(1, 2, layout).setup).world;
    const player = world.players[0];
    if (player === undefined) throw new Error('The builder has no player.');
    const turret = world.structures.find((structure) => structure.type === 'boltTurret');
    const def = data.structure('boltTurret');
    if (turret === undefined || def === undefined) throw new Error('No Bolt Turret.');

    // The card speaks of a new one, the panel of the one that stands, at its level.
    const model = buildBuildModel(world, data, player, { ...NOTHING, selected: turret.id });
    const card = model.cards.find((entry) => entry.type === 'boltTurret');
    expect(card?.weapon).toBe(weaponLine(def, 1));
    expect(card?.weapon).toMatch(/^Reach \S+ tiles · ground only · \d+ damage every \S+s$/);
    expect(model.selection?.weapon).toBe(weaponLine(def, turret.level));
    // A trap's card says what it does when it goes off. A piece that does neither has no such line.
    const mine = data.structure('snapmine');
    expect(mine).toBeDefined();
    expect(model.cards.find((entry) => entry.type === 'snapmine')?.weapon).toBe(
      mine === undefined ? null : trapLine(mine, 1),
    );
    expect(model.cards.find((entry) => entry.type === 'wall')?.weapon).toBeNull();
    const heart = world.structures.find((structure) => structure.type === 'starheart');
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: heart?.id ?? null }).selection,
    ).toMatchObject({ name: 'Starheart', weapon: null });

    // In hand, the hint says what the line on the ground is.
    const inHand = buildBuildModel(world, data, player, { ...NOTHING, piece: 'boltTurret' });
    expect(inHand.hint).toContain('The line around it is how far it reaches.');
    const caster = buildBuildModel(world, data, player, { ...NOTHING, piece: 'cometcaster' });
    expect(caster.hint).toContain('it cannot hit inside the inner line');
  });

  it('forgets a selection that is no longer standing', () => {
    const { world, player } = builder();
    expect(
      buildBuildModel(world, data, player, { ...NOTHING, selected: 9999 }).selection,
    ).toBeNull();
  });

  it('names the next piece of the blueprint, with its key', () => {
    const { world, player } = builder();
    const blueprint = {
      tier: 1,
      layout: [
        ...EMPTY_LAYOUT,
        { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 0 as const, level: 1 },
      ],
    };
    const model = buildBuildModel(world, data, player, { ...NOTHING, blueprint });
    expect(model.hasBlueprint).toBe(true);
    // The builder has no economy, so the piece has no price.
    expect(model.buildNext).toEqual({
      name: 'Bolt Turret',
      moves: false,
      price: [],
      ready: true,
      blocked: null,
      key: 'N',
    });
  });

  it('says why the next piece of the blueprint cannot be built', () => {
    const { world, player } = builder();
    const blueprint = {
      tier: 1,
      layout: [
        ...EMPTY_LAYOUT,
        { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 0 as const, level: 1 },
      ],
    };
    const model = buildBuildModel(world, data, player, {
      ...NOTHING,
      blueprint,
      check: () => 'locked',
    });
    expect(model.buildNext).toMatchObject({
      name: 'Bolt Turret',
      ready: false,
      blocked: 'Your Ascension tier does not unlock that yet.',
    });
  });

  it('has no next piece once the blueprint is built', () => {
    const { world, player } = builder();
    const model = buildBuildModel(world, data, player, {
      ...NOTHING,
      blueprint: { tier: 1, layout: EMPTY_LAYOUT },
    });
    expect(model.hasBlueprint).toBe(true);
    expect(model.buildNext).toBeNull();
  });
});

describe('keyOf', () => {
  it('shows the first key of an action, or nothing', () => {
    expect(keyOf(bindings, 'panForward')).toBe('W');
    expect(keyOf({ ...bindings, panForward: [] }, 'panForward')).toBe('');
  });
});

describe('Shattersky 2.0 optional HUD model fields', () => {
  it('exposes optional followCam and bountyStreak on TopBarModel when active', () => {
    const { world, player } = demo();
    const withStreak: PlayerView = { ...player, bountyStreak: 3 };
    const bar = buildTopBar(world, withStreak, 'skirmish', false, { followCam: true });
    expect(bar.followCam).toBe(true);
    expect(bar.bountyStreak).toBe(3);
  });

  it('tracks Rally Flare usage and active beacon window on RaidModel', () => {
    const { world, player, raid } = demo();
    const fresh = buildRaidModel(world, data, player, raid, {
      ...WATCHING,
      rallyFlareArmed: true,
    });
    expect(fresh.rallyFlareUsed).toBeUndefined();
    expect(fresh.rallyFlareArmed).toBe(true);

    const spent: RaidView = {
      ...raid,
      rallyFlareUsed: true,
      rallyExpiresTick: world.tick + 120,
    };
    const active = buildRaidModel(world, data, player, spent, WATCHING);
    expect(active.rallyFlareUsed).toBe(true);
    expect(active.rallyFlareActive).toBe(true);
  });

  it('enables 1-click Quick-Blueprint Deploy only during Founding when undeployed with a blueprint', () => {
    const { world, player } = demo();
    const foundingWorld: WorldView = {
      ...world,
      match: { ...world.match, phase: 'founding' },
    };
    const blueprint = { tier: 1, layout: EMPTY_LAYOUT };
    const ready = buildBuildModel(foundingWorld, data, player, {
      piece: null,
      power: null,
      heroPower: null,
      tab: 'defense',
      selected: null,
      canRemove: false,
      blueprint,
      bindings,
      sandbox: false,
      check: () => null,
    });
    expect(ready.canQuickBlueprint).toBe(true);

    const alreadyUsed = buildBuildModel(
      foundingWorld,
      data,
      { ...player, blueprintQuickDeployed: true },
      {
        piece: null,
        power: null,
        heroPower: null,
        tab: 'defense',
        selected: null,
        canRemove: false,
        blueprint,
        bindings,
        sandbox: false,
        check: () => null,
      },
    );
    expect(alreadyUsed.canQuickBlueprint).toBeUndefined();
  });
});
