import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type PlayerView,
  type StructureView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  type Scenario,
  SKIRMISH_RIVAL,
  skirmishScenario,
  teamScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { rejectionText } from '../game/tools/tool.ts';
import {
  NO_FIGHTER_TO_RAID,
  NO_FIGHTER_YET,
  NO_MUSTER_FIELD,
  NO_SKY_DOCK,
  NO_SQUAD_TO_RAID,
  NO_WAR_HALL,
  NOBODY_TO_RAID,
  warHallTooLow,
  aboardInWords,
  buildArmy,
  buildLaunch,
  hasEconomy,
  inReach,
  laterTiers,
  resourcesInWords,
  siegeOf,
  upgradeOf,
  worksOf,
} from './economy.ts';
import { buildBuildModel, buildRaidModel, buildTopBar, type BuildExtras } from './model.ts';

const data = indexGameData(GAME_DATA);

/** A match with nobody watching, and a few ways to ask about it. */
function play(scenario: Scenario) {
  const session = new Session(
    { ...scenario, autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const check = (command: Command) => session.check(command);
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  const extras: BuildExtras = {
    piece: null,
    tab: 'defense',
    power: null,
    heroPower: null,
    selected: null,
    canRemove: false,
    blueprint: null,
    bindings: defaultBindings(),
    sandbox: scenario.kind === 'builder',
    check,
  };
  return {
    session,
    check,
    player,
    get world() {
      return session.sim.world;
    },
    /** Sends a command and runs the tick that takes it. */
    send(command: Command): void {
      session.send(command);
      session.skip(1);
    },
    place(structureType: string, tx: number, ty: number): void {
      this.send({ type: 'placeStructure', structureType, tile: { tx, ty }, facing: 0 });
    },
    own(type: string): StructureView {
      const found = session.sim.world.structures.find(
        (structure) => structure.owner === session.localPlayer && structure.type === type,
      );
      if (found === undefined) throw new Error(`The player has no ${type}.`);
      return found;
    },
    model(more: Partial<BuildExtras> = {}) {
      return buildBuildModel(session.sim.world, data, player(), { ...extras, ...more });
    },
    card(type: string, more: Partial<BuildExtras> = {}) {
      const found = this.model(more).cards.find((card) => card.type === type);
      if (found === undefined) throw new Error(`The drawer has no ${type}.`);
      return found;
    },
  };
}

const skirmish = () => play(skirmishScenario(1));

/**
 * The skirmish for Wardens who have no Paragon. With a Paragon at home the
 * skyship has someone to carry from the start, so this is the match that
 * shows what a Warden is told who has nothing to raid with.
 */
function skirmishWithoutParagons() {
  const base = skirmishScenario(1);
  return play({
    ...base,
    rivals: base.rivals.filter((entry) => entry.command.command.type !== 'landParagon'),
    setup: {
      ...base.setup,
      players: base.setup.players.map((seat) => ({ ...seat, paragon: null })),
    },
  });
}
const builder = () => play(builderScenario(1, 1, EMPTY_LAYOUT));

describe('where the economy runs', () => {
  it('runs in a skirmish and not in the builder', () => {
    expect(hasEconomy(skirmish().world)).toBe(true);
    expect(hasEconomy(builder().world)).toBe(false);
  });

  it('shows Wisps in the top bar only where building takes one', () => {
    const match = skirmish();
    expect(buildTopBar(match.world, match.player(), 'skirmish').wisps).toEqual({
      free: 2,
      total: 2,
    });
    match.place('quarry', 25, 24);
    expect(buildTopBar(match.world, match.player(), 'skirmish').wisps).toEqual({
      free: 1,
      total: 2,
    });
    const free = builder();
    expect(buildTopBar(free.world, free.player(), 'builder').wisps).toBeNull();
  });
});

describe('resources in words', () => {
  it('lists what there is, and nothing of what there is none of', () => {
    expect(resourcesInWords({ skystone: 134, aether: 84, starshards: 0 })).toBe(
      '134 Skystone and 84 Aether',
    );
    expect(resourcesInWords({ skystone: 80, aether: 20, starshards: 1 })).toBe(
      '80 Skystone, 20 Aether and 1 Starshard',
    );
    expect(resourcesInWords({ aether: 40 })).toBe('40 Aether');
    expect(resourcesInWords({ skystone: 0, aether: 0, starshards: 0 })).toBe('');
  });
});

describe('the price on a drawer card', () => {
  it('says what a piece costs and how long a Wisp takes over it', () => {
    const match = skirmish();
    const quarry = match.card('quarry');
    expect(quarry.price).toEqual([{ resource: 'skystone', amount: 80, affordable: true }]);
    expect(quarry.buildSeconds).toBe(8);
    expect(quarry.blocked).toBeNull();
    expect(quarry.available).toBe(true);
    // A wall stands at once.
    expect(match.card('wall').buildSeconds).toBe(0);
  });

  it('is free and instant in the builder', () => {
    const quarry = builder().card('quarry');
    expect(quarry.price).toEqual([]);
    expect(quarry.buildSeconds).toBe(0);
    expect(quarry.blocked).toBeNull();
  });

  it('greys a piece that needs a Wisp while every Wisp is busy', () => {
    const match = skirmish();
    match.place('quarry', 25, 24);
    match.place('warHall', 20, 13);
    const turret = match.card('boltTurret');
    expect(turret.blocked).toBe(rejectionText('noWispFree'));
    expect(turret.available).toBe(false);
    // A wall needs no Wisp.
    expect(match.card('wall').available).toBe(true);
    // The Quarry is done after 8 seconds, and its Wisp is free again.
    match.session.skip(160);
    expect(match.card('boltTurret').available).toBe(true);
  });

  it('greys a piece the player cannot pay for, and marks the part that is short', () => {
    const match = skirmish();
    // 900 Skystone to begin with: these leave 30.
    match.place('watchspire', 26, 17);
    match.session.skip(300);
    match.place('boltTurret', 16, 25);
    match.place('warHall', 20, 13);
    match.session.skip(300);
    match.place('quarry', 25, 24);
    match.place('boltTurret', 12, 20);
    match.session.skip(1);
    for (let tx = 10; tx < 21; tx++) {
      match.place('wall', tx, 30);
      match.place('wall', tx, 31);
    }
    expect(match.player().resources.skystone).toBe(30);
    const vault = match.card('stoneVault');
    expect(vault.price[0]?.affordable).toBe(false);
    expect(vault.blocked).toBe(rejectionText('notEnoughResources'));
    expect(vault.available).toBe(false);
  });
});

describe('work under way', () => {
  it('follows a building from the first tick to the last', () => {
    const match = skirmish();
    expect(worksOf(match.world, data, 0)).toEqual([]);
    match.place('quarry', 25, 24);
    const [started] = worksOf(match.world, data, 0);
    expect(started).toMatchObject({
      structureType: 'quarry',
      name: 'Quarry',
      kind: 'building',
      secondsLeft: 8,
    });
    expect(started?.progress).toBe(0);

    match.session.skip(80);
    const [half] = worksOf(match.world, data, 0);
    expect(half?.secondsLeft).toBe(4);
    expect(half?.progress).toBeCloseTo(0.5, 5);

    match.session.skip(80);
    expect(worksOf(match.world, data, 0)).toEqual([]);
    expect(match.own('quarry').state).toBe('active');
  });

  it('lists the soonest done first', () => {
    const match = skirmish();
    match.place('warHall', 20, 13);
    match.place('quarry', 25, 24);
    expect(worksOf(match.world, data, 0).map((work) => work.structureType)).toEqual([
      'quarry',
      'warHall',
    ]);
    expect(match.model().works.map((work) => work.structureType)).toEqual(['quarry', 'warHall']);
  });

  it('shows the work on the selected building', () => {
    const match = skirmish();
    match.place('quarry', 25, 24);
    const selection = match.model({ selected: match.own('quarry').id }).selection;
    expect(selection?.state).toBe('building');
    expect(selection?.work?.secondsLeft).toBe(8);
    // Nothing can be done to it until the Wisp is finished.
    expect(selection?.upgrade).toBeNull();
  });
});

describe('upgrading and Ascension', () => {
  it('offers Ascension on the Starheart, with its price and what it brings', () => {
    const match = skirmish();
    const heart = match.own('starheart');
    const upgrade = upgradeOf(match.world, data, match.player(), heart, match.check);
    expect(upgrade).toMatchObject({
      label: 'Ascend to tier II',
      seconds: 30,
      ready: true,
      blocked: null,
    });
    expect(upgrade?.price).toEqual([
      { resource: 'skystone', amount: 300, affordable: true },
      { resource: 'aether', amount: 200, affordable: true },
    ]);
    const gains = upgrade?.gains ?? [];
    expect(gains.slice(0, 3)).toEqual([
      '15 more army capacity',
      '10 more buildings',
      '1 more Wisp',
    ]);
    // Then everything the new tier unlocks, troops before buildings.
    expect(gains).toContain('the Cragback');
    expect(gains).toContain('the Invocation Forge');
    expect(gains.indexOf('the Cragback')).toBeLessThan(gains.indexOf('the Invocation Forge'));
  });

  it('shows the Starheart ascending, and the new tier when it is done', () => {
    const match = skirmish();
    const heart = match.own('starheart').id;
    match.send({ type: 'upgradeStructure', structure: heart });
    const selection = match.model({ selected: heart }).selection;
    expect(selection?.upgrade).toBeNull();
    expect(selection?.work).toMatchObject({ kind: 'ascending', secondsLeft: 30 });

    match.session.skip(600);
    expect(match.player().tier).toBe(2);
    expect(match.model({ selected: heart }).selection?.upgrade?.label).toBe('Ascend to tier III');
  });

  it('says why Ascension cannot start', () => {
    const match = skirmish();
    match.place('watchspire', 26, 17);
    match.place('warHall', 20, 13);
    match.session.skip(1);
    const heart = match.own('starheart');
    // Both Wisps are at work.
    expect(upgradeOf(match.world, data, match.player(), heart, match.check)).toMatchObject({
      ready: false,
      blocked: rejectionText('noWispFree'),
    });
  });

  it('offers nothing on a building with no higher level', () => {
    const match = skirmish();
    match.place('quarry', 25, 24);
    match.session.skip(160);
    const quarry = match.own('quarry');
    // The game's Quarry has a level for every tier, so here it is cut to its first.
    const flat = indexGameData({
      ...GAME_DATA,
      structures: GAME_DATA.structures.map((def) =>
        def.id === 'quarry' ? { ...def, levels: def.levels.slice(0, 1) } : def,
      ),
    });
    expect(upgradeOf(match.world, flat, match.player(), quarry, match.check)).toBeNull();
  });

  it('is free and instant in the builder', () => {
    const free = builder();
    const upgrade = upgradeOf(free.world, data, free.player(), free.own('starheart'), free.check);
    expect(upgrade).toMatchObject({ label: 'Ascend to tier II', seconds: 0, ready: true });
    expect(upgrade?.price).toEqual([]);
  });
});

describe('the army at home', () => {
  it('needs a War Hall before anything can be trained', () => {
    const match = skirmish();
    const army = buildArmy(match.world, data, match.player(), match.check);
    expect(army).toMatchObject({ used: 0, capacity: 20, queue: [], healing: [] });
    const kindling = army.cards.find((card) => card.unitType === 'kindling');
    expect(kindling).toMatchObject({
      name: 'Kindling',
      sign: 'swarm',
      seconds: 5,
      count: 0,
      ready: false,
      blocked: NO_WAR_HALL,
      lockedUntilTier: null,
    });
    expect(kindling?.price).toEqual([{ resource: 'aether', amount: 40, affordable: true }]);
    // The Cragback comes with tier II, and says so rather than asking for a War Hall.
    expect(army.cards.find((card) => card.unitType === 'cragback')).toMatchObject({
      ready: false,
      blocked: 'Unlocks at tier II.',
      lockedUntilTier: 2,
    });
  });

  it('says which level of the War Hall a troop of a higher tier needs', () => {
    const base = skirmishScenario(1);
    const [first, ...rest] = base.setup.players;
    if (first === undefined) throw new Error('The skirmish has no player.');
    const hall = { type: 'warHall', tile: { tx: 20, ty: 13 }, facing: 0 as const, level: 1 };
    const match = play({
      ...base,
      rivals: [],
      setup: {
        ...base.setup,
        players: [{ ...first, tier: 3, layout: [...first.layout, hall] }, ...rest],
      },
    });
    const card = (unitType: string) =>
      buildArmy(match.world, data, match.player(), match.check).cards.find(
        (entry) => entry.unitType === unitType,
      );
    expect(card('kindling')).toMatchObject({ ready: true, blocked: null });
    expect(card('cragback')).toMatchObject({
      ready: false,
      blocked: warHallTooLow(2),
      lockedUntilTier: null,
    });
    expect(warHallTooLow(2)).toBe('Upgrade your War Hall to level 2 to train this troop.');
    expect(card('flarecaster')).toMatchObject({ blocked: warHallTooLow(3) });
    // What the tier has not unlocked still says when it comes.
    expect(card('mendwing')).toMatchObject({ blocked: 'Unlocks at tier IV.', lockedUntilTier: 4 });
  });

  it('trains squads one after another and counts them when they are ready', () => {
    const match = skirmish();
    match.place('warHall', 20, 13);
    match.session.skip(240);
    const ready = () => buildArmy(match.world, data, match.player(), match.check);
    expect(ready().cards.find((card) => card.unitType === 'kindling')?.ready).toBe(true);

    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.send({ type: 'trainSquad', unitType: 'glintshot' });
    let army = ready();
    expect(army.used).toBe(9);
    expect(army.queue.map((entry) => entry.name)).toEqual(['Kindling', 'Glintshot']);
    expect(army.queue[0]?.secondsLeft).toBe(5);
    // Only the first in line is being trained.
    expect(army.queue[1]?.progress).toBe(0);

    match.session.skip(50);
    army = ready();
    expect(army.queue[0]?.progress).toBeGreaterThan(0.4);
    expect(army.queue[0]?.progress).toBeLessThan(0.6);

    match.session.skip(60);
    army = ready();
    expect(army.queue.map((entry) => entry.name)).toEqual(['Glintshot']);
    expect(army.cards.find((card) => card.unitType === 'kindling')?.count).toBe(1);
  });

  it('says that the army has no room while no Muster Field stands', () => {
    const match = skirmish();
    match.place('warHall', 20, 13);
    match.session.skip(241);
    const kindling = () =>
      buildArmy(match.world, data, match.player(), match.check).cards.find(
        (card) => card.unitType === 'kindling',
      );
    expect(kindling()).toMatchObject({ ready: true, blocked: null });

    match.send({ type: 'removeStructure', structure: match.own('musterField').id });
    expect(match.player().armyCapacity).toBe(0);
    expect(kindling()).toMatchObject({ ready: false, blocked: NO_MUSTER_FIELD });

    // With a Muster Field going up again the army has its room back when it is done.
    match.place('musterField', 14, 20);
    match.session.skip(161);
    expect(match.player().armyCapacity).toBe(20);
    expect(kindling()).toMatchObject({ ready: true, blocked: null });
  });

  it('sorts the troops of later tiers by the tier that unlocks them', () => {
    const match = skirmish();
    const army = buildArmy(match.world, data, match.player(), match.check);
    // At tier I a Warden trains the first two. Every other troop waits for its tier.
    expect(army.cards.filter(inReach).map((card) => card.unitType)).toEqual([
      'kindling',
      'glintshot',
    ]);
    const later = laterTiers(army.cards);
    expect(later.map((row) => row.tier)).toEqual([2, 3, 4, 5]);
    expect(later[0]?.cards.map((card) => card.unitType)).toContain('cragback');
    expect(later[3]?.cards.map((card) => card.unitType)).toContain('siegeTortoise');
    // Every troop is in one place or the other, and in one only.
    const small = later.flatMap((row) => row.cards);
    expect(small.length + army.cards.filter(inReach).length).toBe(army.cards.length);
    expect(small.every((card) => !inReach(card))).toBe(true);
  });

  it('keeps a troop with squads ready as a whole card, whatever its tier', () => {
    const match = skirmish();
    const army = buildArmy(match.world, data, match.player(), match.check);
    const cards = army.cards.map((card) =>
      card.unitType === 'cragback' ? { ...card, count: 1 } : card,
    );
    expect(cards.filter(inReach).map((card) => card.unitType)).toContain('cragback');
    expect(
      laterTiers(cards)
        .flatMap((row) => row.cards)
        .map((card) => card.unitType),
    ).not.toContain('cragback');
  });

  it('is left out of the builder, which has no army', () => {
    expect(builder().model().army).toBeNull();
    expect(skirmish().model().army).not.toBeNull();
  });
});

describe('the siege unit and its squad', () => {
  const COMES_OUT = 'It comes out to fight where the Siege Tortoise falls.';

  /**
   * The skirmish from Ascension tier V, with all the Skystone and Aether a
   * Warden could want, a War Hall of level 5 that trains every troop, and
   * nobody raiding.
   */
  function atTierFive() {
    const base = skirmishScenario(1);
    const [first, ...rest] = base.setup.players;
    if (first === undefined) throw new Error('The skirmish has no player.');
    const hall = { type: 'warHall', tile: { tx: 20, ty: 13 }, facing: 0 as const, level: 5 };
    return play({
      ...base,
      rivals: [],
      setup: {
        ...base.setup,
        players: [
          {
            ...first,
            tier: 5,
            resources: { skystone: 5000, aether: 5000, starshards: 0 },
            layout: [...first.layout, hall],
          },
          ...rest,
        ],
      },
    });
  }

  /** Trains squads one after another and waits until the last stands ready. */
  function train(match: ReturnType<typeof atTierFive>, ...unitTypes: string[]): void {
    let ms = 0;
    for (const unitType of unitTypes) {
      match.send({ type: 'trainSquad', unitType });
      ms += data.unit(unitType)?.trainMs ?? 0;
    }
    match.session.skip(ms / 50 + 1);
  }

  it('takes the siege slot and none of the army capacity', () => {
    const match = atTierFive();
    const army = () => buildArmy(match.world, data, match.player(), match.check);
    const card = (unitType: string) => army().cards.find((entry) => entry.unitType === unitType);
    expect(card('kindling')).toMatchObject({ slot: 'army', capacity: 5, carries: 0 });
    expect(card('siegeTortoise')).toMatchObject({
      slot: 'siege',
      capacity: 0,
      carries: 10,
      ready: true,
      lockedUntilTier: null,
    });
    // Nothing is said of a siege unit's squad before there is a siege unit.
    expect(army().siege).toBeNull();

    match.send({ type: 'trainSquad', unitType: 'siegeTortoise' });
    expect(army().used).toBe(0);
    expect(army().queue.map((entry) => entry.name)).toEqual(['Siege Tortoise']);
    // One at a time, and the one in training counts.
    expect(card('siegeTortoise')).toMatchObject({
      ready: false,
      blocked: rejectionText('siegeSlotTaken'),
    });
    expect(army().siege).toBeNull();

    match.session.skip(401);
    expect(card('siegeTortoise')).toMatchObject({ count: 1, ready: false });
    expect(army().siege).toEqual({
      name: 'Siege Tortoise',
      aboard: [],
      cards: [],
      note: `Train a squad to send aboard. ${COMES_OUT}`,
    });
  });

  it('offers the ready squads that fit, and takes one aboard for good', () => {
    const match = atTierFive();
    train(match, 'siegeTortoise', 'kindling', 'kindling', 'cragback');
    const army = () => buildArmy(match.world, data, match.player(), match.check);
    const before = army();
    // Only what stands ready is offered: no Glintshot was trained.
    expect(before.siege).toEqual({
      name: 'Siege Tortoise',
      aboard: [],
      cards: [
        { unitType: 'kindling', name: 'Kindling', ready: 2, canSend: true, blocked: null },
        { unitType: 'cragback', name: 'Cragback', ready: 1, canSend: true, blocked: null },
      ],
      note: null,
    });

    match.send({ type: 'loadSquad', unitType: 'kindling', host: match.session.localPlayer });
    const after = army();
    // The squad left the army, and its room is free again.
    expect(before.used - after.used).toBe(5);
    expect(after.cards.find((entry) => entry.unitType === 'kindling')?.count).toBe(1);
    // One squad to a siege unit: with it aboard, no other is offered.
    expect(after.siege).toEqual({
      name: 'Siege Tortoise',
      aboard: [{ unitType: 'kindling', name: 'Kindling', count: 1 }],
      cards: [],
      note: COMES_OUT,
    });
    expect(match.check({ type: 'loadSquad', unitType: 'cragback', host: 0 })).toBe('siegeFull');
  });

  it('shows on the raid deck which squad the siege unit takes along', () => {
    const match = atTierFive();
    train(match, 'siegeTortoise', 'kindling', 'kindling');
    match.send({ type: 'loadSquad', unitType: 'kindling', host: 0 });
    // Out of the truce, and off to the rival.
    match.session.skip(OPEN_WAR_TICK);
    match.send({ type: 'startRaid', target: SKIRMISH_RIVAL });
    const deck = () => {
      const raid = match.world.raids[0];
      if (raid === undefined) throw new Error('The raid did not start.');
      return buildRaidModel(match.world, data, match.player(), raid, {
        kind: 'skirmish',
        armed: null,
        autoplay: false,
        bindings: defaultBindings(),
        check: match.check,
      }).squads;
    };
    const card = (unitType: string) => deck().find((squad) => squad.unitType === unitType);
    expect(card('siegeTortoise')).toMatchObject({ count: 1, carrying: 'Kindling' });
    // The squads that walk carry nobody.
    expect(card('kindling')).toMatchObject({ count: 1, carrying: null });

    // Once it has landed there is no siege unit left on the deck to carry anyone.
    match.session.skip(301);
    match.send({
      type: 'landSquad',
      unitType: 'siegeTortoise',
      at: { x: fixedFromMilli(22000), y: fixedFromMilli(41500) },
      firstTarget: null,
    });
    expect(card('siegeTortoise')).toMatchObject({ count: 0, carrying: null });
    expect(match.player().carried).toMatchObject([{ owner: 0, unitType: 'kindling', count: 0 }]);
  });

  it('keeps a squad whose siege unit is gone for the next one', () => {
    const match = atTierFive();
    const alone: PlayerView = {
      ...match.player(),
      carried: [{ owner: 0, unitType: 'kindling', count: 1 }],
    };
    expect(siegeOf(data, alone, match.check)).toEqual({
      name: 'Siege Tortoise',
      aboard: [{ unitType: 'kindling', name: 'Kindling', count: 1 }],
      cards: [],
      note: 'It waits for your next Siege Tortoise.',
    });
    // While the squad is away on a raid it is counted as zero, and nothing is shown.
    const away: PlayerView = {
      ...match.player(),
      carried: [{ owner: 0, unitType: 'kindling', count: 0 }],
    };
    expect(siegeOf(data, away, match.check)).toBeNull();
  });

  it('says once what stops every squad alike', () => {
    const match = atTierFive();
    train(match, 'siegeTortoise', 'kindling', 'cragback');
    // As the game answers while the Warden is away on a raid.
    const siege = siegeOf(data, match.player(), () => 'noSiegeUnit');
    expect(siege?.cards.map((card) => card.canSend)).toEqual([false, false]);
    expect(siege?.note).toBe(rejectionText('noSiegeUnit'));
  });

  it('says in words what is aboard', () => {
    expect(aboardInWords([])).toBe('nothing aboard');
    expect(aboardInWords([{ unitType: 'kindling', name: 'Kindling', count: 1 }])).toBe(
      '1 Kindling squad aboard',
    );
    expect(
      aboardInWords([
        { unitType: 'kindling', name: 'Kindling', count: 1 },
        { unitType: 'glintshot', name: 'Glintshot', count: 2 },
      ]),
    ).toBe('1 Kindling squad and 2 Glintshot squads aboard');
  });
});

describe('the skyship', () => {
  it('waits for the truce, then for a squad, then goes', () => {
    const match = skirmishWithoutParagons();
    const launch = () =>
      buildLaunch(match.world, data, match.player(), SKIRMISH_RIVAL, match.check);
    expect(launch()).toEqual({
      target: SKIRMISH_RIVAL,
      raiding: false,
      ready: false,
      blocked: 'Founding is a truce. Raids open in 3:00.',
      joins: false,
    });

    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
    expect(match.world.match.phase).toBe('openWar');
    expect(launch()).toMatchObject({
      ready: false,
      blocked: 'Train a squad at the War Hall first.',
    });

    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(100);
    expect(launch()).toMatchObject({ ready: true, blocked: null });

    match.send({ type: 'startRaid', target: SKIRMISH_RIVAL });
    expect(launch()).toEqual({
      target: SKIRMISH_RIVAL,
      raiding: true,
      ready: false,
      blocked: null,
      joins: false,
    });
  });

  it('goes with the Paragon alone when no squad is trained', () => {
    const match = skirmish();
    match.session.skip(OPEN_WAR_TICK);
    expect(match.player().squads.some((stock) => stock.count > 0)).toBe(false);
    expect(
      buildLaunch(match.world, data, match.player(), SKIRMISH_RIVAL, match.check),
    ).toMatchObject({
      ready: true,
      blocked: null,
    });
  });

  it('goes with the Paragon alone, but not while the Paragon is fallen', () => {
    const match = skirmish();
    match.session.skip(OPEN_WAR_TICK);
    const launch = (player: PlayerView) =>
      buildLaunch(match.world, data, player, SKIRMISH_RIVAL, match.check);
    // No squad was trained, and the Paragon is enough.
    expect(launch(match.player())).toMatchObject({ ready: true, blocked: null });

    const own = match.player().paragon;
    if (own === null) throw new Error('The player has no Paragon.');
    // The game would let the skyship go out empty. The button does not.
    const fallen: PlayerView = {
      ...match.player(),
      paragon: { ...own, unit: null, revivesTick: match.world.tick + 600 },
    };
    expect(launch(fallen)).toMatchObject({ ready: false, blocked: NOBODY_TO_RAID });
  });

  it('does not go with squads that only mend, unless the Paragon can come', () => {
    const match = skirmish();
    match.session.skip(OPEN_WAR_TICK);
    const launch = (player: PlayerView) =>
      buildLaunch(match.world, data, player, SKIRMISH_RIVAL, match.check);
    const own = match.player().paragon;
    if (own === null) throw new Error('The player has no Paragon.');
    // As if the only squad that stands ready were a Mendwing.
    const menders: PlayerView = {
      ...match.player(),
      squads: [{ unitType: 'mendwing', count: 1 }],
    };
    // The Paragon fights, so the raid has someone to keep it going.
    expect(launch(menders)).toMatchObject({ ready: true, blocked: null });
    // With no Paragon, or a fallen one, the raid would be over as its assault begins.
    expect(launch({ ...menders, paragon: null })).toMatchObject({
      ready: false,
      blocked: NO_FIGHTER_TO_RAID,
    });
    const fallen = { ...own, unit: null, revivesTick: match.world.tick + 600 };
    expect(launch({ ...menders, paragon: fallen })).toMatchObject({
      ready: false,
      blocked: NO_FIGHTER_YET,
    });
    // One squad that fights beside the healer is enough.
    const mixed: PlayerView = {
      ...menders,
      paragon: null,
      squads: [...menders.squads, { unitType: 'kindling', count: 1 }],
    };
    expect(launch(mixed)).toMatchObject({ ready: true, blocked: null });
  });

  it('lets a healer join the raid a partner flies, where it has troops to tend', () => {
    const session = new Session(
      { ...teamScenario(1), autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    );
    // The partner's skyship is over the first rival from 100 ticks into open war.
    session.skip(OPEN_WAR_TICK + 110);
    const world = session.sim.world;
    const player = world.players[0];
    if (player === undefined) throw new Error('The team match has no player.');
    const menders: PlayerView = {
      ...player,
      paragon: null,
      squads: [{ unitType: 'mendwing', count: 1 }],
    };
    const check = (command: Command) => session.check(command);
    expect(buildLaunch(world, data, menders, 2, check)).toMatchObject({
      ready: true,
      blocked: null,
      joins: true,
    });
    // Alone at the other rival it would have nobody to tend.
    expect(buildLaunch(world, data, menders, 3, check)).toMatchObject({
      ready: false,
      blocked: NO_FIGHTER_TO_RAID,
      joins: false,
    });
    // An empty skyship joins nothing either.
    expect(buildLaunch(world, data, { ...menders, squads: [] }, 2, check)).toMatchObject({
      ready: false,
      blocked: NO_SQUAD_TO_RAID,
    });
  });

  it('says that a raid needs a Sky Dock while none stands', () => {
    const match = skirmishWithoutParagons();
    match.session.skip(OPEN_WAR_TICK);
    expect(match.world.match.phase).toBe('openWar');
    const launch = () =>
      buildLaunch(match.world, data, match.player(), SKIRMISH_RIVAL, match.check);
    // With a Sky Dock, all that is missing is a squad.
    expect(launch()).toMatchObject({ blocked: 'Train a squad at the War Hall first.' });

    match.send({ type: 'removeStructure', structure: match.own('skyDock').id });
    expect(launch()).toMatchObject({ ready: false, blocked: NO_SKY_DOCK });
  });
});

describe('the rival', () => {
  it('trains a squad and raids the player once, whatever the player does', () => {
    const match = skirmish();
    match.session.skip(OPEN_WAR_TICK + 200);
    const raid = match.world.raids.find((entry) => entry.defender === match.session.localPlayer);
    expect(raid?.attackers).toEqual([SKIRMISH_RIVAL]);
    // A command of the player's does not stop the rival, as it stops a raid that plays itself.
    expect(match.player().raidedBy).not.toBeNull();
  });
});
