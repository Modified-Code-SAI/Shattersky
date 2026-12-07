/**
 * The buildings a stronghold leans on in a match: the Muster Field for the
 * army's room, the Sky Dock for raids, and the Paragon Sanctum for the
 * Paragon's home and its return.
 */
import { GAME_DATA, indexGameData, type StructureLevel } from '@shattersky/data';
import {
  ANGLE_TURN,
  ticksFromMs,
  type Command,
  type Facing,
  type MatchSetup,
  type ResourcesView,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { damageStructure } from './combat.ts';
import { newCache, type Ctx } from './context.ts';
import { openRaid } from './create.ts';
import { endRaid } from './raids.ts';
import { createSim } from './sim.ts';
import {
  at,
  ctxFor,
  dataWith,
  duel,
  from,
  matchOf,
  ofType,
  paragonOf,
  raidSetup,
  runTicks,
  spot,
  stateOf,
  type SeatOptions,
} from './testing.ts';

const place = (structureType: string, tx: number, ty: number): Command => ({
  type: 'placeStructure',
  structureType,
  tile: { tx, ty },
  facing: 0,
});
const upgrade = (structure: number): Command => ({ type: 'upgradeStructure', structure });
const train = (unitType: string): Command => ({ type: 'trainSquad', unitType });
const raid = (target: number): Command => ({ type: 'startRaid', target });

const levelOne = (id: string): StructureLevel =>
  GAME_DATA.structures.find((def) => def.id === id)!.levels[0]!;

const [TIER_ONE, TIER_TWO] = GAME_DATA.ascension;
const HOME = [at('starheart', 20, 20)];
const HALL = at('warHall', 20, 13);
/** East of the Starheart, on tiles 26 to 29. */
const FIELD = at('musterField', 26, 20);
const DOCK = at('skyDock', 26, 20);
const RICH: ResourcesView = { skystone: 900, aether: 900, starshards: 0 };

/** Runs a match to the end of its Founding truce. */
function openWar(sim: Simulation): void {
  while (sim.world.match.phase === 'founding') sim.step([]);
}

/** What the rules work with, for a blow struck straight at a running match. */
function ctxOf(sim: Simulation, data = GAME_DATA): Ctx {
  return {
    state: stateOf(sim),
    index: indexGameData(data),
    events: [],
    cache: newCache(),
    unitsOn: [],
    raidersOn: [],
    structuresOn: [],
    unitsLeft: false,
  };
}

/** Destroys a structure with one blow. With no raid on, the Starheart has it back in 20 seconds. */
function fell(sim: Simulation, id: number): void {
  const ctx = ctxOf(sim);
  const structure = ctx.state.structures.find((entry) => entry.id === id)!;
  damageStructure(ctx, structure, ctx.index.structure(structure.type)!, 1_000_000, null, 0);
}

const REBUILD = ticksFromMs(GAME_DATA.rules.rebuild.minMs);

describe('the Muster Field', () => {
  const BUILD = ticksFromMs(levelOne('musterField').buildMs);
  /** Seat 0 has a Starheart (1) and a War Hall (2). Seat 1's Starheart comes after them. */
  const without = (options: SeatOptions = {}): MatchSetup =>
    matchOf({ resources: RICH, layout: [...HOME, HALL], ...options }, { layout: HOME });
  /** The same with a Muster Field (3). */
  const withField = (options: SeatOptions = {}): MatchSetup =>
    without({ layout: [...HOME, HALL, FIELD], ...options });

  it('gives the army the room of its tier, once it is built', () => {
    const sim = createSim(without());
    expect(sim.world.players[0]!.armyCapacity).toBe(0);
    // The War Hall is there, so it is room that is missing.
    expect(sim.check(from(0, train('kindling')))).toBe('armyFull');

    // One that is still being built gives no room yet.
    sim.step([from(0, place('musterField', 26, 20))]);
    runTicks(sim, BUILD - 1);
    expect(sim.world.players[0]!.armyCapacity).toBe(0);
    expect(sim.check(from(0, train('kindling')))).toBe('armyFull');
    sim.step([]);
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_ONE!.armyCapacity);
    expect(sim.check(from(0, train('kindling')))).toBeNull();
  });

  it('has the room from the start when the stronghold begins with one', () => {
    const sim = createSim(withField());
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_ONE!.armyCapacity);
    // The other Warden has none.
    expect(sim.world.players[1]!.armyCapacity).toBe(0);
  });

  it('keeps its room while it is upgraded', () => {
    const level = levelOne('musterField');
    const data = dataWith({ structures: { musterField: { levels: [level, level] } } });
    const sim = createSim(withField({ tier: 2 }), data);
    sim.step([from(0, upgrade(3))]);
    expect(sim.world.structures[2]).toMatchObject({ type: 'musterField', state: 'upgrading' });
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_TWO!.armyCapacity);
    runTicks(sim, BUILD);
    expect(sim.world.structures[2]).toMatchObject({ state: 'active', level: 2 });
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_TWO!.armyCapacity);
  });

  it('has no room while it lies in ruins, and the squads there are stay', () => {
    const sim = createSim(withField({ squads: [{ unitType: 'kindling', count: 2 }] }));
    sim.step([from(0, train('kindling'))]);
    fell(sim, 3);
    expect(sim.world.players[0]).toMatchObject({
      armyCapacity: 0,
      armyUsed: 15,
      squads: [{ unitType: 'kindling', count: 2 }],
    });
    expect(sim.check(from(0, train('kindling')))).toBe('armyFull');

    // The squad in training is finished all the same: the War Hall still works.
    const events = runTicks(sim, REBUILD - 1);
    expect(ofType(events, 'squadTrained')).toHaveLength(1);
    expect(sim.world.players[0]).toMatchObject({
      armyCapacity: 0,
      armyUsed: 15,
      squads: [{ unitType: 'kindling', count: 3 }],
    });

    // The Starheart puts the field back, and the room with it.
    expect(ofType(sim.step([]), 'structureRebuilt')).toMatchObject([{ structure: 3 }]);
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_ONE!.armyCapacity);
    expect(sim.check(from(0, train('kindling')))).toBeNull();
  });

  it('takes its room with it when it is removed', () => {
    const sim = createSim(withField());
    sim.step([from(0, { type: 'removeStructure', structure: 3 })]);
    expect(sim.world.players[0]!.armyCapacity).toBe(0);
  });

  it('is what Ascension gives more room through', () => {
    const bare = createSim(without());
    bare.step([from(0, upgrade(1))]);
    runTicks(bare, ticksFromMs(TIER_TWO!.ascendMs));
    expect(bare.world.players[0]).toMatchObject({ tier: 2, armyCapacity: 0 });
    // Built afterwards, it gives the room of the tier its Warden has by then.
    bare.step([from(0, place('musterField', 26, 20))]);
    runTicks(bare, BUILD);
    expect(bare.world.players[0]!.armyCapacity).toBe(TIER_TWO!.armyCapacity);

    const mustered = createSim(withField());
    mustered.step([from(0, upgrade(1))]);
    runTicks(mustered, ticksFromMs(TIER_TWO!.ascendMs));
    expect(mustered.world.players[0]).toMatchObject({
      tier: 2,
      armyCapacity: TIER_TWO!.armyCapacity,
    });
  });

  it('is not needed where nothing is paid for', () => {
    const sim = createSim(duel({ tier: 2, layout: HOME }, { layout: HOME }));
    expect(sim.world.players[0]!.armyCapacity).toBe(TIER_TWO!.armyCapacity);
    expect(sim.check(from(0, train('kindling')))).toBeNull();
  });
});

describe('the Sky Dock', () => {
  const BUILD = ticksFromMs(levelOne('skyDock').buildMs);
  const RULES = ticksFromMs(GAME_DATA.rules.raid.skyshipRechargeMs);
  /** A dock whose skyship recharges in 20 seconds, a third of what the match rules say. */
  const QUICK = dataWith({
    structures: { skyDock: { levels: [{ ...levelOne('skyDock'), skyshipRechargeMs: 20_000 }] } },
  });
  const QUICK_TICKS = ticksFromMs(20_000);
  /** Seat 0, who has a Starheart (1) and a Sky Dock (2), raids seat 1 in the Proving ground. */
  const raidFromDock = (): MatchSetup => {
    const setup = raidSetup(HOME);
    const [raider, target] = setup.players;
    return { ...setup, players: [{ ...raider!, layout: [...HOME, DOCK] }, target!] };
  };

  it('is what a raid is launched from in a match', () => {
    const sim = createSim(matchOf({ resources: RICH, layout: HOME }, { layout: HOME }));
    // The truce comes first, dock or no dock.
    expect(sim.check(from(0, raid(1)))).toBe('truce');
    openWar(sim);
    expect(sim.check(from(0, raid(1)))).toBe('needsStructure');

    // One that is still being built launches nothing yet.
    sim.step([from(0, place('skyDock', 26, 20))]);
    runTicks(sim, BUILD - 1);
    expect(sim.check(from(0, raid(1)))).toBe('needsStructure');
    sim.step([]);
    expect(sim.check(from(0, raid(1)))).toBeNull();
    expect(ofType(sim.step([from(0, raid(1))]), 'raidStarted')).toHaveLength(1);
  });

  it('launches nothing while it is upgraded or lies in ruins', () => {
    const sim = createSim(matchOf({ layout: [...HOME, DOCK] }, { layout: HOME }));
    openWar(sim);
    const dock = stateOf(sim).structures[1]!;
    expect(dock.type).toBe('skyDock');
    expect(sim.check(from(0, raid(1)))).toBeNull();
    for (const state of ['upgrading', 'destroyed', 'building'] as const) {
      dock.state = state;
      expect(sim.check(from(0, raid(1)))).toBe('needsStructure');
    }
    dock.state = 'active';
    expect(sim.check(from(0, raid(1)))).toBeNull();
  });

  it('lets a raid that is under way go on when it falls', () => {
    const sim = createSim(matchOf({ layout: [...HOME, DOCK] }, { layout: HOME }));
    openWar(sim);
    sim.step([from(0, raid(1))]);
    fell(sim, 2);
    runTicks(sim, 10);
    expect(sim.world.raids[0]!.phase).toBe('scout');
    expect(sim.world.players[0]!.raid).toBe(sim.world.raids[0]!.id);
  });

  it("is needed to join a partner's raid as well", () => {
    const teams = (partner: readonly StructureSetup[]): Simulation => {
      const setup = matchOf(
        { layout: [...HOME, DOCK] },
        { layout: partner },
        { layout: HOME },
        { layout: HOME },
      );
      const sim = createSim({
        ...setup,
        mode: 'teams',
        players: setup.players.map((player, seat) => ({ ...player, team: seat < 2 ? 0 : 1 })),
      });
      openWar(sim);
      sim.step([from(0, raid(2))]);
      return sim;
    };
    expect(teams(HOME).check(from(1, raid(2)))).toBe('needsStructure');
    const sim = teams([...HOME, DOCK]);
    expect(sim.check(from(1, raid(2)))).toBeNull();
    sim.step([from(1, raid(2))]);
    expect(sim.world.raids[0]!.attackers).toEqual([0, 1]);
  });

  it('says by its level how long the skyship recharges after a raid', () => {
    const sim = createSim(matchOf({ layout: [...HOME, DOCK] }, { layout: HOME }), QUICK);
    openWar(sim);
    sim.step([from(0, raid(1))]);
    runTicks(sim, 5);
    sim.step([from(0, { type: 'retreat' })]);
    const ended = sim.world.tick;
    expect(sim.world.players[0]!.skyshipReadyTick).toBe(ended + QUICK_TICKS);
    expect(QUICK_TICKS).toBeLessThan(RULES);

    // `check` answers for the coming tick. Once the skyship is ready the answer
    // is another one: the stronghold it raided has its Aegis shield up.
    runTicks(sim, QUICK_TICKS - 2);
    expect(sim.check(from(0, raid(1)))).toBe('onCooldown');
    sim.step([]);
    expect(sim.check(from(0, raid(1)))).not.toBe('onCooldown');
  });

  it('goes by the level of a dock in ruins too, and is twice as quick in Starfall', () => {
    const ctx = ctxFor({ ...raidFromDock(), mode: 'duel' }, QUICK);
    ctx.state.structures[1]!.state = 'destroyed';
    endRaid(ctx, ctx.state.raids[0]!, 'retreat');
    expect(ctx.state.players[0]!.skyshipReadyTick).toBe(QUICK_TICKS);

    ctx.state.match.phase = 'starfall';
    endRaid(ctx, openRaid(ctx.state, ctx.index, 0, 1, 'assault'), 'retreat');
    expect(ctx.state.players[0]!.skyshipReadyTick).toBe(QUICK_TICKS / 2);
  });

  it('is not needed where nothing is paid for, and a Warden with none goes by the match rules', () => {
    // Seat 1 has a dock, and seat 0, who raids, has none.
    const setup = { ...raidSetup([...HOME, DOCK]), openingRaids: [] };
    expect(setup.mode).toBe('provingGround');
    expect(createSim(setup, QUICK).check(from(0, raid(1)))).toBeNull();
    const none = ctxFor(setup, QUICK);
    endRaid(none, openRaid(none.state, none.index, 0, 1, 'assault'), 'retreat');
    expect(none.state.players[0]!.skyshipReadyTick).toBe(RULES);

    // A dock in the Proving ground still says how long its own skyship rests.
    const ctx = ctxFor(raidFromDock(), QUICK);
    endRaid(ctx, ctx.state.raids[0]!, 'retreat');
    expect(ctx.state.players[0]!.skyshipReadyTick).toBe(QUICK_TICKS);
  });
});

describe('the Paragon Sanctum', () => {
  const REVIVE = ticksFromMs(GAME_DATA.rules.paragon.reviveMs);
  const BUILD = ticksFromMs(levelOne('paragonSanctum').buildMs);
  const sanctum = (facing: Facing = 3): StructureSetup => ({
    type: 'paragonSanctum',
    // East of the Starheart, on tiles 26 to 28.
    tile: { tx: 26, ty: 20 },
    facing,
    level: 1,
  });
  /** Orrin Vale's place at the door of a Sanctum that faces south: half a tile and his own body out. */
  const DOOR = spot(27_500, 19_000);

  /** Throws seat 0's Paragon off its island. Returns the tick on which it is lost. */
  function lose(sim: Simulation): number {
    const orrin = stateOf(sim).units.find((unit) => unit.kind === 'paragon' && unit.owner === 0)!;
    orrin.pos.x = spot(43_000, 0).x;
    orrin.vel.x = spot(400, 0).x;
    orrin.height = spot(500, 0).x;
    orrin.state = 'airborne';
    for (let i = 0; i < 100; i++) {
      const died = ofType(sim.step([]), 'unitDied');
      if (died.length > 0) return sim.world.tick;
    }
    throw new Error('the Paragon did not fall');
  }

  it('has its Paragon at the door, facing the way the door faces', () => {
    const quarter = ANGLE_TURN / 4;
    const doors = [
      [0, 30_000, 21_500],
      [1, 27_500, 24_000],
      [2, 25_000, 21_500],
      [3, 27_500, 19_000],
    ] as const;
    for (const [facing, x, y] of doors) {
      const sim = createSim(
        duel({ paragon: 'orrinVale', layout: [...HOME, sanctum(facing)] }, { layout: HOME }),
      );
      expect(paragonOf(sim, 0)).toMatchObject({ pos: spot(x, y), facing: facing * quarter });
    }
    // A Warden with no Sanctum has theirs beside the Starheart, facing south,
    // wherever another Warden's Sanctum may be.
    const sim = createSim(
      duel(
        { paragon: 'orrinVale', layout: [...HOME, sanctum(0)] },
        { paragon: 'orrinVale', layout: HOME },
      ),
    );
    expect(paragonOf(sim, 1)).toMatchObject({ pos: spot(22_000, 19_000), facing: 3 * quarter });
  });

  it('stands on the nearest free ground when the doorstep is built on', () => {
    // The door faces east, and a wall stands right in front of it.
    const layout = [...HOME, sanctum(0), at('wall', 30, 21)];
    const sim = createSim(duel({ paragon: 'orrinVale', layout }, { layout: HOME }));
    // Between the wall and the Sanctum, with just room for it, and still facing east.
    expect(paragonOf(sim, 0)).toMatchObject({ pos: spot(29_500, 21_500), facing: 0 });
  });

  it('is where its Paragon comes home to from a raid', () => {
    const sim = createSim(
      duel({ paragon: 'orrinVale', layout: [...HOME, sanctum(1)] }, { layout: HOME }),
    );
    sim.step([from(0, { type: 'landParagon', at: spot(22_000, 3_000) })]);
    runTicks(sim, 40);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 1 });
    sim.step([from(0, { type: 'retreat' })]);
    expect(paragonOf(sim, 0)).toMatchObject({
      island: 0,
      pos: spot(27_500, 24_000),
      facing: ANGLE_TURN / 4,
      state: 'idle',
    });
  });

  it('brings its Paragon back to life at the door, 45 seconds after it fell', () => {
    const sim = createSim(
      matchOf({ paragon: 'orrinVale', layout: [...HOME, sanctum()] }, { layout: HOME }),
    );
    const lost = lose(sim);
    expect(sim.world.players[0]!.paragon).toMatchObject({ unit: null, revivesTick: lost + REVIVE });
    const events = runTicks(sim, REVIVE);
    expect(ofType(events, 'paragonRevived')).toMatchObject([{ player: 0, tick: lost + REVIVE }]);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: DOOR });
  });

  it('is the only way back in a match: with none, the wait stands still', () => {
    const sim = createSim(
      matchOf({ resources: RICH, paragon: 'orrinVale', layout: HOME }, { layout: HOME }),
    );
    const lost = lose(sim);
    const waited = runTicks(sim, REVIVE + 100);
    expect(ofType(waited, 'paragonRevived')).toEqual([]);
    // Still the whole 45 seconds away.
    expect(sim.world.players[0]!.paragon).toMatchObject({
      unit: null,
      revivesTick: sim.world.tick + REVIVE,
    });
    expect(sim.world.tick).toBe(lost + REVIVE + 100);

    // A Sanctum is built, and the wait starts to count when it is done.
    sim.step([from(0, place('paragonSanctum', 26, 20))]);
    runTicks(sim, BUILD);
    const done = sim.world.tick;
    expect(sim.world.structures.at(-1)).toMatchObject({ type: 'paragonSanctum', state: 'active' });
    const events = runTicks(sim, REVIVE);
    expect(ofType(events, 'paragonRevived')).toMatchObject([{ tick: done + REVIVE - 1 }]);
    // A Sanctum placed by command faces east, and so does its door.
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: spot(30_000, 21_500) });
  });

  it('stops the wait while it lies in ruins or is upgraded, and takes it up again', () => {
    const sim = createSim(
      matchOf({ paragon: 'orrinVale', layout: [...HOME, sanctum()] }, { layout: HOME }),
    );
    const lost = lose(sim);
    runTicks(sim, 300);
    // It falls with no raid on, and the Starheart has it back 20 seconds later.
    fell(sim, 2);
    runTicks(sim, REBUILD - 1);
    expect(sim.world.structures[1]).toMatchObject({ type: 'paragonSanctum', state: 'destroyed' });
    expect(sim.world.players[0]!.paragon!.revivesTick).toBe(lost + REVIVE + REBUILD - 1);
    sim.step([]);
    expect(sim.world.structures[1]!.state).toBe('active');
    expect(sim.world.players[0]!.paragon!.revivesTick).toBe(lost + REVIVE + REBUILD - 1);

    // Ten ticks with a Wisp at work on it do not count either.
    stateOf(sim).structures[1]!.state = 'upgrading';
    runTicks(sim, 10);
    stateOf(sim).structures[1]!.state = 'active';
    const back = lost + REVIVE + REBUILD - 1 + 10;
    expect(sim.world.players[0]!.paragon!.revivesTick).toBe(back);

    const events = runTicks(sim, back - sim.world.tick);
    expect(ofType(events, 'paragonRevived')).toMatchObject([{ tick: back }]);
    expect(paragonOf(sim, 0)).toMatchObject({ pos: DOOR });
  });

  it('is not needed where nothing is paid for, and its door is kept while it lies in ruins', () => {
    const sim = createSim(
      duel({ paragon: 'orrinVale', layout: [...HOME, sanctum()] }, { layout: HOME }),
    );
    stateOf(sim).structures[1]!.state = 'destroyed';
    const lost = lose(sim);
    const events = runTicks(sim, REVIVE);
    expect(ofType(events, 'paragonRevived')).toMatchObject([{ tick: lost + REVIVE }]);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: DOOR });
  });
});
