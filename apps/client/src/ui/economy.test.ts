import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView, StructureView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  EMPTY_LAYOUT,
  SKIRMISH_RIVAL,
  builderScenario,
  skirmishScenario,
  type Scenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { rejectionText } from '../game/tools/tool.ts';
import {
  NO_MUSTER_FIELD,
  NO_SKY_DOCK,
  NO_WAR_HALL,
  buildArmy,
  buildLaunch,
  hasEconomy,
  matchOverOf,
  resourcesInWords,
  upgradeOf,
  worksOf,
} from './economy.ts';
import { buildBuildModel, buildTopBar, type BuildExtras } from './model.ts';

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
    selected: null,
    canRemove: false,
    blueprint: null,
    blueprintNext: null,
    bindings: defaultBindings(),
    sandbox: scenario.kind === 'builder',
    rival: scenario.kind === 'skirmish' ? SKIRMISH_RIVAL : null,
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
    expect(GAME_DATA.structures.find((def) => def.id === 'quarry')?.levels.length).toBe(1);
    expect(upgradeOf(match.world, data, match.player(), quarry, match.check)).toBeNull();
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

  it('is left out of the builder, which has no army', () => {
    expect(builder().model().army).toBeNull();
    expect(skirmish().model().army).not.toBeNull();
  });
});

describe('the skyship', () => {
  it('waits for the truce, then for a squad, then goes', () => {
    const match = skirmish();
    const launch = () => buildLaunch(match.world, match.player(), SKIRMISH_RIVAL, match.check);
    expect(launch()).toEqual({
      target: SKIRMISH_RIVAL,
      raiding: false,
      ready: false,
      blocked: 'Founding is a truce. Raids open in 1:00.',
    });

    match.place('warHall', 20, 13);
    match.session.skip(1200);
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
    });
  });

  it('says that a raid needs a Sky Dock while none stands', () => {
    const match = skirmish();
    match.session.skip(1200);
    expect(match.world.match.phase).toBe('openWar');
    const launch = () => buildLaunch(match.world, match.player(), SKIRMISH_RIVAL, match.check);
    // With a Sky Dock, all that is missing is a squad.
    expect(launch()).toMatchObject({ blocked: 'Train a squad at the War Hall first.' });

    match.send({ type: 'removeStructure', structure: match.own('skyDock').id });
    expect(launch()).toMatchObject({ ready: false, blocked: NO_SKY_DOCK });
  });

  it('is left out where there is nobody to raid', () => {
    expect(builder().model().launch).toBeNull();
    expect(skirmish().model().launch?.target).toBe(SKIRMISH_RIVAL);
  });
});

describe('the rival', () => {
  it('trains a squad and raids the player once, whatever the player does', () => {
    const match = skirmish();
    match.session.skip(1400);
    const raid = match.world.raids.find((entry) => entry.defender === match.session.localPlayer);
    expect(raid?.attackers).toEqual([SKIRMISH_RIVAL]);
    // A command of the player's does not stop the rival, as it stops a raid that plays itself.
    expect(match.player().raidedBy).not.toBeNull();
  });
});

describe('the end of the match', () => {
  it('is nothing while the match is played, and a draw when nobody has Renown', () => {
    const match = skirmish();
    expect(matchOverOf(match.world, match.player())).toBeNull();
    // A quick match lasts twelve minutes.
    match.session.skip(12 * 60 * 20 + 5);
    expect(match.world.match.phase).toBe('ended');
    const over = matchOverOf(match.world, match.player());
    expect(over?.standings.map((entry) => entry.seat).sort()).toEqual([0, 1]);
    expect(over?.standings.find((entry) => entry.local)?.seat).toBe(0);
    const renown = match.world.players.map((entry) => entry.renown);
    const expected =
      renown[0] === renown[1] ? 'drawn' : (renown[0] ?? 0) > (renown[1] ?? 0) ? 'won' : 'lost';
    expect(over?.outcome).toBe(expected);
  });
});
