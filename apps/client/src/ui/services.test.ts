import { GAME_DATA, indexGameData, type GameData } from '@shattersky/data';
import type { Command, PlayerView, StructureView, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  provingGroundScenario,
  type Scenario,
  SKIRMISH_RIVAL,
  skirmishScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { rejectionText } from '../game/tools/tool.ts';
import { buildBuildModel, buildRaidModel, type BuildExtras } from './model.ts';
import {
  NO_SQUAD_FOR_GARRISON,
  forgeOf,
  garrisonOf,
  makingOf,
  rearmOf,
  researchOf,
  sprungInWords,
} from './services.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

/** A match with nobody watching, and a few ways to ask about it. */
function play(scenario: Scenario, content: GameData = GAME_DATA) {
  const data = indexGameData(content);
  const session = new Session(
    { ...scenario, autoplay: false, data: content },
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
    data,
    session,
    check,
    player,
    get world() {
      return session.sim.world;
    },
    skip: (ticks: number) => session.skip(ticks),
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
    /** The panel of one of the player's buildings, as if it were clicked. */
    selection(type: string) {
      const selection = this.model({ selected: this.own(type).id }).selection;
      if (selection === null) throw new Error(`The ${type} was not selected.`);
      return selection;
    },
    forge: () => forgeOf(session.sim.world, data, player(), check),
    research: () => researchOf(session.sim.world, data, player(), check),
    garrison: () => garrisonOf(session.sim.world, data, player(), check),
    rearm: () => rearmOf(session.sim.world, data, player(), check),
  };
}

/**
 * The skirmish, but the player starts at a later tier with all the Skystone
 * and Aether they could want. With `rival`, the rival raids as it does in the
 * skirmish. Without, nobody comes.
 */
function rich(tier: number, rival = false): Scenario {
  const base = skirmishScenario(1);
  const [first, ...rest] = base.setup.players;
  if (first === undefined) throw new Error('The skirmish has no player.');
  return {
    ...base,
    rivals: rival ? base.rivals : [],
    setup: {
      ...base.setup,
      players: [
        { ...first, tier, resources: { skystone: 5000, aether: 5000, starshards: 0 } },
        ...rest,
      ],
    },
  };
}

/** The first of something, for a test that knows there is one. */
function cardOf<T extends object>(cards: readonly T[], key: keyof T, id: string): T {
  const found = cards.find((card) => card[key] === id);
  if (found === undefined) throw new Error(`There is no card for ${id}.`);
  return found;
}

// ---------------------------------------------------------------------------

describe('traps that have gone off', () => {
  it('shows nothing while every trap is still set', () => {
    const match = play(skirmishScenario(1));
    match.place('snapmine', 21, 30);
    expect(match.rearm()).toBeNull();
    expect(match.model().rearm).toBeNull();
    expect(match.selection('snapmine').sprung).toBe(false);
  });

  it('offers to re-arm a trap the rival set off, for what it costs', () => {
    // A Snapmine that fells everyone who sets it off, so the raid is over at once.
    const deadly: GameData = {
      ...GAME_DATA,
      structures: GAME_DATA.structures.map((def) =>
        def.id === 'snapmine'
          ? { ...def, levels: def.levels.map((level) => ({ ...level, damage: 5000 })) }
          : def,
      ),
    };
    // A rival with no Paragon, whose raid is its squad alone. A Paragon would fight on after it.
    const base = skirmishScenario(1);
    const squadOnly: Scenario = {
      ...base,
      rivals: base.rivals.filter((entry) => entry.command.command.type !== 'landParagon'),
      setup: {
        ...base.setup,
        players: base.setup.players.map((seat, i) =>
          i === SKIRMISH_RIVAL ? { ...seat, paragon: null } : seat,
        ),
      },
    };
    const match = play(squadOnly, deadly);
    // On the way from where the rival lands to the Starheart.
    match.place('snapmine', 21, 30);
    // The rival lands 450 ticks into open war and walks into it.
    match.skip(OPEN_WAR_TICK + 560);
    expect(match.own('snapmine').state).toBe('destroyed');
    expect(match.selection('snapmine').sprung).toBe(true);
    // It is not being rebuilt, so it is not among the work under way.
    expect(match.model().works).toEqual([]);

    expect(match.rearm()).toEqual({
      sprung: 1,
      payable: 1,
      price: [{ resource: 'skystone', amount: 15, affordable: true }],
      ready: true,
      blocked: null,
    });
    const before = match.player().resources.skystone;
    match.send({ type: 'rearmTraps' });
    expect(match.own('snapmine').state).toBe('active');
    expect(match.player().resources.skystone).toBe(before - 15);
    expect(match.rearm()).toBeNull();
  });

  /** A world in which two of the player's traps have gone off: a Launch Plate, then a Snapmine. */
  function twoSprung() {
    const match = play(rich(2));
    match.place('launchPlate', 22, 32);
    match.place('snapmine', 21, 30);
    const world: WorldView = {
      ...match.world,
      structures: match.world.structures.map((structure) =>
        match.data.structure(structure.type)?.trap === undefined
          ? structure
          : { ...structure, state: 'destroyed', stateEndsTick: null, hp: 0, hidden: false },
      ),
    };
    const holding = (skystone: number): PlayerView => ({
      ...match.player(),
      resources: { skystone, aether: 0, starshards: 0 },
    });
    return { match, world, holding };
  }

  it('adds up what all of them cost', () => {
    const { match, world, holding } = twoSprung();
    expect(rearmOf(world, match.data, holding(100), () => null)).toEqual({
      sprung: 2,
      payable: 2,
      price: [{ resource: 'skystone', amount: 35, affordable: true }],
      ready: true,
      blocked: null,
    });
  });

  it('passes over a trap that cannot be paid for and still counts a cheaper one after it', () => {
    const { match, world, holding } = twoSprung();
    // The Launch Plate was built first and costs 20. The Snapmine costs 15.
    const some = rearmOf(world, match.data, holding(18), () => null);
    expect(some).toMatchObject({ sprung: 2, payable: 1, ready: true });
    expect(some?.price).toEqual([{ resource: 'skystone', amount: 15, affordable: true }]);
  });

  it('shows the whole price in red when none can be paid for', () => {
    const { match, world, holding } = twoSprung();
    const none = rearmOf(world, match.data, holding(5), () => 'notEnoughResources');
    expect(none).toMatchObject({ sprung: 2, payable: 0, ready: false });
    expect(none?.price).toEqual([{ resource: 'skystone', amount: 35, affordable: false }]);
    expect(none?.blocked).toBe(rejectionText('notEnoughResources'));
  });

  it('says that re-arming waits for the raid to end', () => {
    const { match, world, holding } = twoSprung();
    const waiting = rearmOf(world, match.data, holding(100), () => 'underRaid');
    expect(waiting?.ready).toBe(false);
    expect(waiting?.blocked).toBe('Traps are re-armed once the raid on you is over.');
  });

  it('counts traps in words', () => {
    expect(sprungInWords(1)).toBe('1 trap has gone off');
    expect(sprungInWords(3)).toBe('3 traps have gone off');
  });
});

// ---------------------------------------------------------------------------

describe('the Invocation Forge', () => {
  it('is locked at tier I', () => {
    const forge = play(skirmishScenario(1)).forge();
    expect(forge.slots).toBe(0);
    expect(forge.carried).toBe(0);
    const numerals = ['I', 'II', 'III', 'IV', 'V'];
    for (const card of forge.cards) {
      // Each says the tier that unlocks it: II for the first two, later for the rest.
      const tier = GAME_DATA.invocations.find((def) => def.id === card.invocation)!.unlockTier;
      expect(card).toMatchObject({
        ready: false,
        lockedUntilTier: tier,
        blocked: `Unlocks at tier ${numerals[tier - 1]}.`,
      });
    }
    expect(cardOf(forge.cards, 'invocation', 'starstrike').lockedUntilTier).toBe(2);
  });

  it('has a panel once it is built, and none while a Wisp still builds it', () => {
    const match = play(rich(2));
    match.place('invocationForge', 25, 26);
    expect(match.selection('invocationForge').forge).toBeNull();
    expect(match.forge().cards[0]?.blocked).toMatch(/^The Invocation Forge is not at work/);
    match.skip(seconds(15) + 1);
    const forge = match.selection('invocationForge').forge;
    expect(forge).toMatchObject({ carried: 0, slots: 2, queue: [] });
    expect(cardOf(forge?.cards ?? [], 'invocation', 'starstrike')).toEqual({
      invocation: 'starstrike',
      name: 'Starstrike',
      price: [{ resource: 'aether', amount: 120, affordable: true }],
      seconds: 10,
      count: 0,
      ready: true,
      blocked: null,
      lockedUntilTier: null,
    });
    // Other buildings have no such panel.
    expect(match.selection('starheart').forge).toBeNull();
  });

  it('prepares Invocations one after another, and holds only so many', () => {
    const match = play(rich(2));
    match.place('invocationForge', 25, 26);
    match.skip(seconds(15) + 1);

    const aether = match.player().resources.aether;
    match.send({ type: 'prepareInvocation', invocation: 'starstrike' });
    // It is paid for when it goes into the queue.
    expect(match.player().resources.aether).toBe(aether - 120);
    let forge = match.forge();
    expect(forge.carried).toBe(1);
    expect(forge.queue).toMatchObject([{ invocation: 'starstrike', name: 'Starstrike' }]);
    expect(forge.queue[0]?.secondsLeft).toBe(10);
    expect(makingOf(match.data, match.player())).toMatchObject([
      { kind: 'preparing', label: 'Preparing Starstrike' },
    ]);

    match.send({ type: 'prepareInvocation', invocation: 'mendingLight' });
    forge = match.forge();
    expect(forge.carried).toBe(2);
    expect(forge.queue.map((entry) => entry.invocation)).toEqual(['starstrike', 'mendingLight']);
    // Only the first in line comes along.
    expect(forge.queue[1]?.progress).toBe(0);
    expect(match.model().making[0]?.label).toBe('Preparing Starstrike, and 1 more');
    // Two is all this Forge lets a Warden carry, ready or not. An Invocation
    // of a later tier says that it is locked instead.
    const unlocked = forge.cards.filter((card) => card.lockedUntilTier === null);
    expect(unlocked.map((card) => card.invocation)).toEqual(['starstrike', 'mendingLight']);
    for (const card of unlocked) {
      expect(card.ready).toBe(false);
      expect(card.blocked).toBe(rejectionText('invocationsFull'));
    }

    match.skip(seconds(5));
    expect(match.forge().queue[0]?.progress).toBeCloseTo(0.5, 1);
    match.skip(seconds(5));
    forge = match.forge();
    expect(cardOf(forge.cards, 'invocation', 'starstrike').count).toBe(1);
    expect(forge.queue.map((entry) => entry.invocation)).toEqual(['mendingLight']);
    match.skip(seconds(10));
    forge = match.forge();
    expect(cardOf(forge.cards, 'invocation', 'mendingLight').count).toBe(1);
    expect(forge).toMatchObject({ carried: 2, queue: [] });
    expect(match.model().making).toEqual([]);
  });

  it('has no panel in the builder, where nothing is prepared', () => {
    const builder = play(builderScenario(1, 2, EMPTY_LAYOUT));
    builder.place('invocationForge', 25, 26);
    const selection = builder.selection('invocationForge');
    expect(selection.forge).toBeNull();
    expect(builder.model().making).toEqual([]);
    expect(builder.model().rearm).toBeNull();
  });
});

// ---------------------------------------------------------------------------

/** The game's own data with every unit and invocation cut to its first level, so nothing can be researched. */
const FLAT: GameData = {
  ...GAME_DATA,
  units: GAME_DATA.units.map((unit) => ({ ...unit, levels: unit.levels.slice(0, 1) })),
  invocations: GAME_DATA.invocations.map((invocation) => ({ ...invocation, upgrades: [] })),
};

/**
 * That data with a few levels of the tests' own: a second level for the
 * Kindling and for Starstrike, and three levels for the Glintshot.
 */
const LEVELLED: GameData = {
  ...FLAT,
  units: FLAT.units.map((unit) => {
    const first = unit.levels[0];
    if (first === undefined) return unit;
    const higher = { ...first, researchCost: { aether: 150 }, researchMs: 20_000 };
    if (unit.id === 'kindling') return { ...unit, levels: [first, higher] };
    if (unit.id === 'glintshot') return { ...unit, levels: [first, higher, higher] };
    return unit;
  }),
  invocations: FLAT.invocations.map((invocation) =>
    invocation.id === 'starstrike'
      ? {
          ...invocation,
          upgrades: [
            { params: { damage: 400 }, researchCost: { aether: 200 }, researchMs: 30_000 },
          ],
        }
      : invocation,
  ),
};

/** The units a Warden of a tier may have, in the order the game data lists them. */
function unitsUnlockedAt(tier: number): string[] {
  return GAME_DATA.units.filter((unit) => unit.unlockTier <= tier).map((unit) => unit.id);
}

describe('the Research Spire', () => {
  it('lists what the tier has unlocked, and says so when the game has no higher level', () => {
    const match = play(rich(2), FLAT);
    match.place('researchSpire', 16, 26);
    expect(match.selection('researchSpire').research).toBeNull();
    match.skip(seconds(15) + 1);
    const research = match.selection('researchSpire').research;
    expect(research?.cards.map((card) => card.subject)).toEqual([
      ...unitsUnlockedAt(2),
      'starstrike',
      'mendingLight',
    ]);
    for (const card of research?.cards ?? []) {
      expect(card).toMatchObject({
        level: 1,
        highest: 1,
        price: [],
        ready: false,
        blocked: 'At its highest level.',
      });
    }
    expect(research?.nothingHigher).toBe(true);
    expect(research?.current).toBeNull();
  });

  it('researches a level once the game data has one, one thing at a time', () => {
    const match = play(rich(2), LEVELLED);
    match.place('researchSpire', 16, 26);
    match.skip(seconds(15) + 1);
    let research = match.research();
    expect(research.nothingHigher).toBe(false);
    expect(cardOf(research.cards, 'subject', 'kindling')).toEqual({
      subject: 'kindling',
      name: 'Kindling',
      kind: 'unit',
      level: 1,
      highest: 2,
      price: [{ resource: 'aether', amount: 150, affordable: true }],
      seconds: 20,
      ready: true,
      blocked: null,
    });
    expect(cardOf(research.cards, 'subject', 'starstrike')).toMatchObject({
      kind: 'invocation',
      highest: 2,
      price: [{ resource: 'aether', amount: 200, affordable: true }],
      seconds: 30,
      ready: true,
    });
    // The Cragback has no second level yet.
    expect(cardOf(research.cards, 'subject', 'cragback').blocked).toBe('At its highest level.');

    match.send({ type: 'startResearch', subject: 'kindling' });
    research = match.research();
    expect(research.current).toMatchObject({ subject: 'kindling', name: 'Kindling', level: 2 });
    expect(research.current?.secondsLeft).toBe(20);
    expect(cardOf(research.cards, 'subject', 'starstrike')).toMatchObject({
      ready: false,
      blocked: rejectionText('alreadyResearching'),
    });
    expect(match.model().making).toMatchObject([
      { kind: 'researching', label: 'Researching Kindling level 2' },
    ]);

    match.skip(seconds(10));
    expect(match.research().current?.progress).toBeCloseTo(0.5, 1);
    match.skip(seconds(10));
    research = match.research();
    expect(research.current).toBeNull();
    expect(cardOf(research.cards, 'subject', 'kindling')).toMatchObject({
      level: 2,
      ready: false,
      blocked: 'At its highest level.',
    });
    expect(cardOf(research.cards, 'subject', 'starstrike').ready).toBe(true);
  });

  it('holds a level back until the Warden has reached its tier', () => {
    const match = play(rich(2), LEVELLED);
    match.place('researchSpire', 16, 26);
    match.skip(seconds(15) + 1);
    match.send({ type: 'startResearch', subject: 'glintshot' });
    match.skip(seconds(20));
    expect(cardOf(match.research().cards, 'subject', 'glintshot')).toMatchObject({
      level: 2,
      highest: 3,
      ready: false,
      blocked: 'Level 3 needs Ascension tier III.',
    });
  });
});

// ---------------------------------------------------------------------------

describe('the Garrison Hall', () => {
  /** A tier III stronghold with a Garrison Hall and three Kindling squads ready. */
  function garrisoned(rival = false) {
    const match = play(rich(3, rival));
    match.place('warHall', 20, 13);
    match.place('garrisonHall', 25, 26);
    match.skip(seconds(20) + 1);
    for (let i = 0; i < 3; i++) match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.skip(seconds(15) + 1);
    return match;
  }

  it('shows who could go in, and takes a ready squad out of the army', () => {
    const match = garrisoned();
    let garrison = match.selection('garrisonHall').garrison;
    expect(garrison).toMatchObject({ used: 0, capacity: 10 });
    expect(garrison?.cards.map((card) => card.unitType)).toEqual(unitsUnlockedAt(3));
    expect(cardOf(garrison?.cards ?? [], 'unitType', 'kindling')).toEqual({
      unitType: 'kindling',
      name: 'Kindling',
      capacity: 5,
      ready: 3,
      inside: 0,
      canSend: true,
      blocked: null,
    });
    expect(cardOf(garrison?.cards ?? [], 'unitType', 'glintshot')).toMatchObject({
      ready: 0,
      canSend: false,
      blocked: NO_SQUAD_FOR_GARRISON,
    });

    expect(match.player().armyUsed).toBe(15);
    match.send({ type: 'garrisonSquad', unitType: 'kindling', host: 0 });
    garrison = match.garrison();
    expect(garrison).toMatchObject({ used: 5, capacity: 10 });
    expect(cardOf(garrison.cards, 'unitType', 'kindling')).toMatchObject({ ready: 2, inside: 1 });
    // It has left the army for good, and its room there is free again.
    expect(match.player().armyUsed).toBe(10);
  });

  it('takes no more than it has room for', () => {
    const match = garrisoned();
    match.send({ type: 'garrisonSquad', unitType: 'kindling', host: 0 });
    match.send({ type: 'garrisonSquad', unitType: 'kindling', host: 0 });
    const garrison = match.garrison();
    expect(garrison).toMatchObject({ used: 10, capacity: 10 });
    expect(cardOf(garrison.cards, 'unitType', 'kindling')).toMatchObject({
      ready: 1,
      inside: 2,
      canSend: false,
      blocked: rejectionText('garrisonFull'),
    });
  });

  it('takes nobody in once a rival is scouting the stronghold', () => {
    const match = garrisoned(true);
    // The rival's skyship arrives 100 ticks into open war.
    match.skip(OPEN_WAR_TICK + 110 - match.world.tick);
    expect(match.player().raidedBy).toBe(SKIRMISH_RIVAL);
    expect(cardOf(match.garrison().cards, 'unitType', 'kindling')).toMatchObject({
      ready: 3,
      canSend: false,
      blocked: 'Nothing goes in while you are under raid.',
    });
  });

  it('has no panel while the hall is still being built', () => {
    const match = play(rich(3));
    match.place('garrisonHall', 25, 26);
    expect(match.selection('garrisonHall').garrison).toBeNull();
  });

  it('never tells a raider what waits inside a rival hall', () => {
    const scenario = provingGroundScenario(1);
    const match = play(scenario);
    const raid = match.world.raids[0];
    if (raid === undefined) throw new Error('The Proving ground has no raid.');
    // As if the defender had filled a hall. The scout cannot see inside it.
    const world: WorldView = {
      ...match.world,
      players: match.world.players.map((entry) =>
        entry.id === match.session.localPlayer
          ? entry
          : { ...entry, garrison: [{ owner: entry.id, unitType: 'kindling', count: 2 }] },
      ),
    };
    const shown = buildRaidModel(world, match.data, match.player(), raid, {
      kind: scenario.kind,
      armed: null,
      autoplay: false,
      bindings: defaultBindings(),
      check: match.check,
    });
    expect(JSON.stringify(shown)).not.toMatch(/garrison/i);
    // And the player's own panel counts only their own hall.
    expect(garrisonOf(world, match.data, match.player(), match.check).used).toBe(0);
  });
});
