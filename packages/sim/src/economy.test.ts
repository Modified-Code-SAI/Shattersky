/**
 * The economy: collectors and stores, Wisps and build times, upgrades and
 * Ascension, the army at home, and what happens after a raid.
 */
import { GAME_DATA, indexGameData, type GameData, type StructureLevel } from '@shattersky/data';
import {
  ticksFromMs,
  type Command,
  type MatchSetup,
  type PlayerView,
  type ResourcesView,
  type StructureView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { damageStructure } from './combat.ts';
import { applyCommand, checkCommand } from './commands.ts';
import { findById, type Ctx } from './context.ts';
import { openRaid } from './create.ts';
import { advanceDefenses } from './defenses.ts';
import { advanceEconomy } from './economy.ts';
import { endRaid } from './raids.ts';
import { createSim } from './sim.ts';
import { matchStandings, renownSigilsAgainst } from './standings.ts';
import {
  NOTHING,
  at,
  ctxFor,
  dataWith,
  duel,
  EVERY_SIGIL_PAYS,
  from,
  gather,
  land,
  matchOf,
  ofType,
  raidSetup,
  raiderAt,
  runTicks,
  stateOf,
} from './testing.ts';

const place = (structureType: string, tx: number, ty: number): Command => ({
  type: 'placeStructure',
  structureType,
  tile: { tx, ty },
  facing: 0,
});
const upgrade = (structure: number): Command => ({ type: 'upgradeStructure', structure });
const train = (unitType: string): Command => ({ type: 'trainSquad', unitType });

const levelOne = (id: string): StructureLevel =>
  GAME_DATA.structures.find((def) => def.id === id)!.levels[0]!;

const HOME = [at('starheart', 20, 20)];
/** East of the Starheart, clear of everything the tests below build. */
const FIELD = at('musterField', 26, 20);
const RICH: ResourcesView = { skystone: 400, aether: 300, starshards: 10 };
const QUARRY = levelOne('quarry');
const QUARRY_BUILD = ticksFromMs(QUARRY.buildMs);
const MINUTE = ticksFromMs(60_000);

/** Destroys a structure with one blow. */
function fell(ctx: Ctx, id: number): void {
  const structure = findById(ctx.state.structures, id)!;
  damageStructure(ctx, structure, ctx.index.structure(structure.type)!, 1_000_000, null, 0);
}

describe('collectors', () => {
  it('fill the stores at their rate, and the Starheart gives a trickle of Starshards', () => {
    const sim = createSim(matchOf({ layout: [...HOME, at('quarry', 25, 24)] }, { layout: HOME }));
    // 240 a minute is one every five ticks.
    runTicks(sim, 5);
    expect(sim.world.players[0]!.resources).toEqual({ skystone: 1, aether: 0, starshards: 0 });
    runTicks(sim, MINUTE - 5);
    expect(sim.world.players[0]!.resources).toEqual({
      skystone: QUARRY.producedPerMinute,
      aether: 0,
      starshards: 3,
    });
    expect(sim.world.players[1]!.resources).toEqual({ skystone: 0, aether: 0, starshards: 3 });
  });

  it('waste what the stores have no room for', () => {
    const full = { skystone: 495, aether: 0, starshards: 50 };
    const sim = createSim(
      matchOf({ resources: full, layout: [...HOME, at('quarry', 25, 24)] }, { layout: HOME }),
    );
    runTicks(sim, MINUTE);
    expect(sim.world.players[0]!.resources).toEqual({ skystone: 500, aether: 0, starshards: 50 });
  });

  it('make nothing in the Proving ground', () => {
    const sim = createSim(duel({ layout: [...HOME, at('quarry', 25, 24)] }, { layout: HOME }));
    runTicks(sim, MINUTE);
    expect(sim.world.players[0]!.resources).toEqual(NOTHING);
  });
});

describe('building in a match', () => {
  // The Starhearts are structures 1 and 2, so the first thing built is 3.
  const setup = (resources = RICH): MatchSetup =>
    matchOf({ resources, layout: HOME }, { layout: HOME });

  it('is paid for at once, takes a Wisp for its build time, and only then works', () => {
    const sim = createSim(setup());
    const placed = sim.step([from(0, place('quarry', 25, 24))]);
    expect(ofType(placed, 'structurePlaced')).toMatchObject([{ structure: 3 }]);
    expect(sim.world.structures[2]).toMatchObject({
      type: 'quarry',
      state: 'building',
      stateEndsTick: 1 + QUARRY_BUILD,
      hp: QUARRY.hp,
    });
    const paid = RICH.skystone - (QUARRY.cost.skystone ?? 0);
    expect(sim.world.players[0]).toMatchObject({ wisps: 2, wispsBusy: 1 });
    expect(sim.world.players[0]!.resources.skystone).toBe(paid);

    const meanwhile = runTicks(sim, QUARRY_BUILD - 1);
    expect(ofType(meanwhile, 'structureCompleted')).toHaveLength(0);
    expect(sim.world.players[0]!.resources.skystone).toBe(paid);

    const done = sim.step([]);
    expect(ofType(done, 'structureCompleted')).toMatchObject([
      { structure: 3, structureType: 'quarry', island: 0, level: 1 },
    ]);
    expect(sim.world.structures[2]).toMatchObject({ state: 'active', stateEndsTick: null });
    expect(sim.world.players[0]!.wispsBusy).toBe(0);
    runTicks(sim, 5);
    expect(sim.world.players[0]!.resources.skystone).toBe(paid + 1);
  });

  it('is refused when every Wisp is busy, unless it has no build time', () => {
    const sim = createSim(setup());
    sim.step([from(0, place('quarry', 25, 24)), from(0, place('stoneVault', 14, 17))]);
    expect(sim.world.players[0]).toMatchObject({ wisps: 2, wispsBusy: 2 });
    expect(sim.check(from(0, place('boltTurret', 16, 25)))).toBe('noWispFree');

    // A wall stands at once and needs no Wisp.
    sim.step([from(0, place('wall', 18, 28))]);
    expect(sim.world.structures[4]).toMatchObject({ type: 'wall', state: 'active' });
    expect(sim.world.players[0]).toMatchObject({ wispsBusy: 2 });
    expect(sim.world.players[0]!.resources.skystone).toBe(400 - 80 - 100 - 10);
  });

  it('is refused when it cannot be paid for', () => {
    const sim = createSim(setup({ skystone: 79, aether: 300, starshards: 0 }));
    expect(sim.check(from(0, place('quarry', 25, 24)))).toBe('notEnoughResources');
    const events = sim.step([from(0, place('quarry', 25, 24))]);
    expect(ofType(events, 'commandRejected')).toMatchObject([{ reason: 'notEnoughResources' }]);
    expect(sim.world.structures).toHaveLength(2);
    expect(sim.world.players[0]!.resources.skystone).toBe(79);
  });

  it('counts a store only once it is built', () => {
    const sim = createSim(setup());
    sim.step([from(0, place('stoneVault', 14, 17))]);
    expect(sim.world.players[0]!.storage.skystone).toBe(500);
    runTicks(sim, ticksFromMs(levelOne('stoneVault').buildMs));
    expect(sim.world.players[0]!.storage.skystone).toBe(2000);
  });

  it('does not fire while it is being built or upgraded', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 20, 20)]));
    const turret = ctx.state.structures[0]!;
    raiderAt(ctx, 'kindling', 23_000, 21_000);
    gather(ctx);
    for (const state of ['building', 'upgrading'] as const) {
      turret.state = state;
      advanceDefenses(ctx);
      expect(turret.target).toBeNull();
    }
    turret.state = 'active';
    advanceDefenses(ctx);
    expect(turret.target).not.toBeNull();
  });

  it('holds no loot while it is being built, and still counts as a structure to destroy', () => {
    const ctx = ctxFor(matchOf({ layout: HOME }, { resources: RICH, layout: HOME }));
    applyCommand(ctx, from(1, place('stoneVault', 14, 17)));
    const raid = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    expect(raid).toMatchObject({ destructible: 2, storeCapacity: { skystone: 500 } });
    fell(ctx, 3);
    expect(ofType(ctx.events, 'lootTaken')).toHaveLength(0);
    expect(raid).toMatchObject({ destroyed: 1, sigils: ['breach'] });
  });

  it('frees the Wisp when the structure is removed, and pays nothing back', () => {
    const sim = createSim(setup());
    sim.step([from(0, place('quarry', 25, 24))]);
    sim.step([from(0, { type: 'removeStructure', structure: 3 })]);
    expect(sim.world.structures).toHaveLength(2);
    expect(sim.world.players[0]).toMatchObject({ wispsBusy: 0 });
    expect(sim.world.players[0]!.resources.skystone).toBe(320);
  });

  it('is free and done at once in the Proving ground', () => {
    const sim = createSim(duel({ layout: HOME }, { layout: HOME }));
    sim.step([from(0, place('quarry', 25, 24))]);
    expect(sim.world.structures[2]).toMatchObject({ type: 'quarry', state: 'active' });
    expect(sim.world.players[0]).toMatchObject({ wispsBusy: 0, resources: NOTHING });
  });
});

describe('upgrading', () => {
  // The game has one level of each building so far, so these tests add a second.
  const second: StructureLevel = {
    hp: 520,
    cost: { skystone: 60 },
    buildMs: 5000,
    producedPerMinute: 480,
  };
  const data = dataWith({ structures: { quarry: { levels: [QUARRY, second] } } });
  /** Seat 0 has a Starheart (1) and a Quarry (2). Seat 1's Starheart is 3. */
  const setup = (tier: number, resources = RICH): MatchSetup =>
    matchOf({ tier, resources, layout: [...HOME, at('quarry', 25, 24)] }, { layout: HOME });

  it('raises a structure one level, and stops it working meanwhile', () => {
    const sim = createSim(setup(2), data);
    runTicks(sim, 100);
    const started = sim.step([from(0, upgrade(2))]);
    expect(ofType(started, 'structureUpgradeStarted')).toMatchObject([
      { structure: 2, structureType: 'quarry', level: 2, endsTick: 201 },
    ]);
    expect(sim.world.structures[1]).toMatchObject({
      state: 'upgrading',
      stateEndsTick: 201,
      level: 1,
    });
    // 20 Skystone were made in the first 100 ticks, and 60 paid.
    expect(sim.world.players[0]).toMatchObject({ wispsBusy: 1 });
    expect(sim.world.players[0]!.resources.skystone).toBe(360);

    runTicks(sim, 99);
    expect(sim.world.players[0]!.resources.skystone).toBe(360);
    const done = sim.step([]);
    expect(ofType(done, 'structureCompleted')).toMatchObject([{ structure: 2, level: 2 }]);
    expect(sim.world.structures[1]).toMatchObject({
      state: 'active',
      stateEndsTick: null,
      level: 2,
      hp: 520,
      maxHp: 520,
    });
    // At level 2 it makes twice as much: 120 in the next 300 ticks.
    runTicks(sim, 299);
    expect(sim.world.players[0]!.resources.skystone).toBe(480);
  });

  it('goes no higher than the tier of its Warden, or than the levels there are', () => {
    const low = createSim(setup(1), data);
    expect(low.check(from(0, upgrade(2)))).toBe('locked');

    const sim = createSim(setup(2), data);
    sim.step([from(0, upgrade(2))]);
    expect(sim.check(from(0, upgrade(2)))).toBe('structureBusy');
    runTicks(sim, 100);
    expect(sim.check(from(0, upgrade(2)))).toBe('limitReached');
  });

  it('is refused for a structure that is not yours, is not there, or cannot be paid for', () => {
    const sim = createSim(setup(2), data);
    expect(sim.check(from(0, upgrade(3)))).toBe('notYours');
    expect(sim.check(from(0, upgrade(99)))).toBe('unknownTarget');
    expect(sim.check(from(0, { type: 'upgradeStructure', structure: 1.5 }))).toBe('malformed');
    const poor = createSim(setup(2, { skystone: 59, aether: 0, starshards: 0 }), data);
    expect(poor.check(from(0, upgrade(2)))).toBe('notEnoughResources');
  });

  it('keeps the damage a structure has taken', () => {
    const sim = createSim(setup(2), data);
    stateOf(sim).structures[1]!.hp = 100;
    sim.step([from(0, upgrade(2))]);
    runTicks(sim, 100);
    expect(sim.world.structures[1]).toMatchObject({ level: 2, hp: 100 + 520 - QUARRY.hp });
  });

  it('is free and done at once in the Proving ground', () => {
    const sim = createSim(
      duel({ tier: 2, layout: [...HOME, at('quarry', 25, 24)] }, { layout: HOME }),
      data,
    );
    const events = sim.step([from(0, upgrade(2))]);
    expect(ofType(events, 'structureCompleted')).toMatchObject([{ structure: 2, level: 2 }]);
    expect(sim.world.structures[1]).toMatchObject({ state: 'active', level: 2 });
  });
});

describe('Ascension', () => {
  const SECOND = GAME_DATA.ascension[1]!;
  /** Seat 0 has a Starheart (1), a War Hall (2) and a Muster Field (3). */
  const setup = (resources: ResourcesView, tier = 1): MatchSetup =>
    matchOf({ tier, resources, layout: [...HOME, at('warHall', 20, 13), FIELD] }, { layout: HOME });

  it('raises the tier, and with it the army, the Wisps and the Starheart', () => {
    const sim = createSim(setup({ skystone: 300, aether: 300, starshards: 0 }));
    expect(sim.check(from(0, train('cragback')))).toBe('locked');

    const started = sim.step([from(0, upgrade(1))]);
    expect(ofType(started, 'structureUpgradeStarted')).toMatchObject([{ structure: 1, level: 2 }]);
    expect(sim.world.players[0]).toMatchObject({
      tier: 1,
      wispsBusy: 1,
      resources: { skystone: 0, aether: 100, starshards: 0 },
    });

    const events = runTicks(sim, ticksFromMs(SECOND.ascendMs));
    expect(ofType(events, 'structureCompleted')).toMatchObject([{ structure: 1, level: 2 }]);
    expect(ofType(events, 'ascended')).toMatchObject([{ player: 0, tier: 2 }]);
    expect(sim.world.players[0]).toMatchObject({
      tier: 2,
      armyCapacity: SECOND.armyCapacity,
      wisps: SECOND.wisps,
      wispsBusy: 0,
      storage: { skystone: 800, aether: 800, starshards: 60 },
    });
    expect(sim.world.structures[0]).toMatchObject({
      state: 'active',
      level: 2,
      hp: 3000,
      maxHp: 3000,
    });
    // Tier II unlocks the Cragback, but a War Hall of level 1 trains only the
    // troops of tier I.
    expect(sim.check(from(0, train('cragback')))).toBe('needsUpgrade');
  });

  it('costs what the next tier costs, and stops at tier V', () => {
    const poor = createSim(setup({ skystone: 299, aether: 300, starshards: 0 }));
    expect(poor.check(from(0, upgrade(1)))).toBe('notEnoughResources');
    const top = createSim(setup({ skystone: 9000, aether: 9000, starshards: 900 }, 5));
    expect(top.check(from(0, upgrade(1)))).toBe('limitReached');
  });

  it('gives a Starheart the level of its tier from the start', () => {
    const sim = createSim(setup(NOTHING, 3));
    expect(sim.world.structures[0]).toMatchObject({ level: 3, hp: 3600 });
    expect(sim.world.players[0]!.storage).toEqual({ skystone: 1200, aether: 1200, starshards: 80 });
  });
});

describe('training', () => {
  const kindling = GAME_DATA.units.find((def) => def.id === 'kindling')!;
  const TRAIN = ticksFromMs(kindling.trainMs);
  /** Seat 0 has a Starheart (1), a War Hall (2) and a Muster Field (3). */
  const setup = (aether = 300): MatchSetup =>
    matchOf(
      {
        resources: { skystone: 0, aether, starshards: 0 },
        layout: [...HOME, at('warHall', 20, 13), FIELD],
      },
      { layout: HOME },
    );

  it('pays for a squad at once, and trains them one after another', () => {
    const sim = createSim(setup());
    sim.step([from(0, train('kindling')), from(0, train('glintshot'))]);
    expect(sim.world.players[0]).toMatchObject({
      armyUsed: 9,
      resources: { aether: 210 },
      squads: [],
      training: [
        { unitType: 'kindling', ticksLeft: TRAIN - 1 },
        { unitType: 'glintshot', ticksLeft: 120 },
      ],
    });

    const first = runTicks(sim, TRAIN - 1);
    expect(ofType(first, 'squadTrained')).toMatchObject([
      { tick: TRAIN, player: 0, unitType: 'kindling' },
    ]);
    expect(sim.world.players[0]!.squads).toMatchObject([{ unitType: 'kindling', count: 1 }]);

    const second = runTicks(sim, 120);
    expect(ofType(second, 'squadTrained')).toMatchObject([
      { tick: TRAIN + 120, unitType: 'glintshot' },
    ]);
    expect(sim.world.players[0]).toMatchObject({ armyUsed: 9, training: [] });
  });

  it('needs a War Hall that stands and works', () => {
    const sim = createSim(matchOf({ resources: RICH, layout: [...HOME, FIELD] }, { layout: HOME }));
    expect(sim.check(from(0, train('kindling')))).toBe('needsStructure');
    // One that is still being built does not train yet.
    sim.step([from(0, place('warHall', 20, 13))]);
    expect(sim.check(from(0, train('kindling')))).toBe('needsStructure');
    runTicks(sim, ticksFromMs(levelOne('warHall').buildMs));
    expect(sim.check(from(0, train('kindling')))).toBeNull();
  });

  it("trains only the troops of its level's tier and below", () => {
    const hall = GAME_DATA.structures.find((def) => def.id === 'warHall')!;
    // Seat 0 is at tier III, with a War Hall of level 1 (2).
    const sim = createSim(
      matchOf(
        {
          tier: 3,
          resources: { skystone: 2000, aether: 2000, starshards: 0 },
          layout: [...HOME, at('warHall', 20, 13), FIELD],
        },
        { layout: HOME },
      ),
    );
    expect(sim.check(from(0, train('kindling')))).toBeNull();
    expect(sim.check(from(0, train('glintshot')))).toBeNull();
    expect(sim.check(from(0, train('cragback')))).toBe('needsUpgrade');
    expect(sim.check(from(0, train('flarecaster')))).toBe('needsUpgrade');
    // What the tier has not unlocked is locked, whatever the War Hall.
    expect(sim.check(from(0, train('mendwing')))).toBe('locked');

    // While it is upgraded it trains nothing.
    sim.step([from(0, upgrade(2))]);
    expect(sim.check(from(0, train('kindling')))).toBe('needsStructure');
    runTicks(sim, ticksFromMs(hall.levels[1]!.buildMs));
    expect(sim.world.structures[1]).toMatchObject({ state: 'active', level: 2 });
    expect(sim.check(from(0, train('cragback')))).toBeNull();
    expect(sim.check(from(0, train('tuskram')))).toBeNull();
    expect(sim.check(from(0, train('flarecaster')))).toBe('needsUpgrade');
    sim.step([from(0, train('cragback'))]);
    expect(sim.world.players[0]!.training).toMatchObject([{ unitType: 'cragback' }]);
  });

  it('asks nothing of the War Hall outside a match', () => {
    const sim = createSim(duel({ tier: 3 }, { layout: HOME }));
    expect(sim.check(from(0, train('flarecaster')))).toBeNull();
  });

  it('waits while the War Hall lies in ruins', () => {
    const sim = createSim(setup());
    sim.step([from(0, train('kindling'))]);
    runTicks(sim, 49);
    const hall = stateOf(sim).structures[1]!;
    hall.state = 'destroyed';
    hall.hp = 0;
    hall.stateEndsTick = 150;

    runTicks(sim, 99);
    expect(sim.world.players[0]!.training).toEqual([{ unitType: 'kindling', ticksLeft: 50 }]);
    expect(sim.check(from(0, train('kindling')))).toBe('needsStructure');

    // The Starheart puts it back on tick 150, and the last 50 ticks of training follow.
    const events = runTicks(sim, 50);
    expect(ofType(events, 'structureRebuilt')).toMatchObject([{ tick: 150, structure: 2 }]);
    expect(ofType(events, 'squadTrained')).toMatchObject([{ tick: 199 }]);
  });

  it('has room for no more than the army capacity', () => {
    const sim = createSim(setup());
    sim.step([1, 2, 3, 4].map(() => from(0, train('kindling'))));
    expect(sim.world.players[0]).toMatchObject({ armyUsed: 20, armyCapacity: 20 });
    expect(sim.check(from(0, train('kindling')))).toBe('armyFull');
  });

  it('is refused for a unit that is locked, unknown or cannot be paid for', () => {
    const sim = createSim(setup(39));
    expect(sim.check(from(0, train('cragback')))).toBe('locked');
    expect(sim.check(from(0, train('wyrm')))).toBe('unknownType');
    expect(sim.check(from(0, train('kindling')))).toBe('notEnoughResources');
    const broken = { type: 'trainSquad', unitType: 7 } as unknown as Command;
    expect(sim.check(from(0, broken))).toBe('malformed');
  });

  it('is free and done at once in the Proving ground', () => {
    const sim = createSim(duel({}, { layout: HOME }));
    const events = sim.step([from(0, train('kindling'))]);
    expect(ofType(events, 'squadTrained')).toMatchObject([{ player: 0, unitType: 'kindling' }]);
    expect(sim.world.players[0]).toMatchObject({
      armyUsed: 5,
      squads: [{ unitType: 'kindling', count: 1 }],
      training: [],
    });
  });
});

describe('survivors', () => {
  const HEAL = ticksFromMs(GAME_DATA.rules.raid.survivorHealMs);

  it('fly home when the raid ends, heal, and stand ready again', () => {
    const sim = createSim(
      duel({ squads: [{ unitType: 'kindling', count: 2 }] }, { layout: [at('quarry', 20, 20)] }),
    );
    sim.step([from(0, land('kindling', 22_000, 41_000)), from(0, land('kindling', 22_000, 3_000))]);
    runTicks(sim, 30);
    expect(sim.world.units).toHaveLength(10);

    const events = sim.step([from(0, { type: 'retreat' })]);
    const readyTick = sim.world.tick + HEAL;
    expect(ofType(events, 'squadsReturned')).toMatchObject([
      { player: 0, raid: 1, unitType: 'kindling', count: 2, readyTick },
    ]);
    expect(sim.world.players[0]).toMatchObject({
      armyUsed: 10,
      squads: [{ unitType: 'kindling', count: 0 }],
      healing: [{ unitType: 'kindling', count: 2, readyTick }],
    });

    runTicks(sim, HEAL - 1);
    expect(sim.world.players[0]!.squads[0]!.count).toBe(0);
    sim.step([]);
    expect(sim.world.players[0]).toMatchObject({
      armyUsed: 10,
      squads: [{ unitType: 'kindling', count: 2 }],
      healing: [],
    });
  });

  it('come home in whole squads, and the rest wait for the next raid', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20)], [{ unitType: 'kindling', count: 0 }]));
    const raider = ctx.state.players[0]!;
    const stock = raider.squads[0]!;

    // Two squads went out. Seven Kindlings are left, and one more is over the rim.
    stock.away = 2;
    for (let i = 0; i < 8; i++) raiderAt(ctx, 'kindling', 20_000 + i * 400, 40_000);
    ctx.state.units[7]!.state = 'falling';
    endRaid(ctx, ctx.state.raids[0]!, 'retreat');
    expect(ofType(ctx.events, 'squadsReturned')).toMatchObject([{ count: 1 }]);
    expect(stock).toEqual({ unitType: 'kindling', count: 0, away: 0, allyAway: 0, spare: 2 });
    expect(raider.armyUsed).toBe(5);
    expect(ctx.state.units).toHaveLength(0);

    // Three survivors of the next raid make a whole squad with the two.
    const next = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    stock.away = 1;
    for (let i = 0; i < 3; i++) raiderAt(ctx, 'kindling', 20_000 + i * 400, 40_000);
    endRaid(ctx, next, 'retreat');
    expect(stock).toEqual({ unitType: 'kindling', count: 0, away: 0, allyAway: 0, spare: 0 });
    expect(raider.healing).toMatchObject([{ count: 1 }, { count: 1 }]);
    expect(raider.armyUsed).toBe(10);
  });
});

describe('after a raid', () => {
  const FIRST = ticksFromMs(GAME_DATA.rules.rebuild.minMs);
  const LAST = ticksFromMs(GAME_DATA.rules.rebuild.maxMs);

  /**
   * Seat 0 raids seat 1, who has a Starheart (1), a Quarry (2), a Stone Vault
   * (3), a wall (4) and a Bolt Turret (5).
   */
  function stronghold(): Ctx {
    const layout = [
      at('starheart', 20, 20),
      at('quarry', 25, 24),
      at('stoneVault', 14, 17),
      at('wall', 18, 28),
      at('boltTurret', 16, 25),
    ];
    // Four buildings would be barely built. These tests are about the clocks.
    return ctxFor(raidSetup(layout, [], RICH), EVERY_SIGIL_PAYS);
  }

  it('mends what still stands at once, and rebuilds what fell, the Starheart first', () => {
    const ctx = stronghold();
    const { structures } = ctx.state;
    const defender = ctx.state.players[1]!;
    fell(ctx, 3);
    fell(ctx, 1);
    fell(ctx, 4);
    damageStructure(ctx, structures[4]!, ctx.index.structure('boltTurret')!, 100, null, 0);
    ctx.state.tick = 100;
    endRaid(ctx, ctx.state.raids[0]!, 'timeUp');

    expect(structures[4]).toMatchObject({ hp: levelOne('boltTurret').hp });
    expect(structures.map((structure) => [structure.state, structure.stateEndsTick])).toEqual([
      ['destroyed', 100 + FIRST],
      ['active', null],
      // The other two follow in the order of their ids, evenly spaced.
      ['destroyed', 100 + FIRST + (LAST - FIRST) / 2],
      ['destroyed', 100 + LAST],
      ['active', null],
    ]);
    expect(defender.storage).toEqual(NOTHING);

    ctx.events = [];
    ctx.state.tick = 100 + FIRST;
    advanceEconomy(ctx);
    expect(ofType(ctx.events, 'structureRebuilt')).toMatchObject([
      { structure: 1, structureType: 'starheart', island: 1 },
    ]);
    expect(structures[0]).toMatchObject({
      state: 'active',
      stateEndsTick: null,
      hp: levelOne('starheart').hp,
    });
    expect(defender.storage).toEqual({ skystone: 500, aether: 500, starshards: 50 });

    ctx.state.tick = 100 + LAST;
    advanceEconomy(ctx);
    expect(structures.every((structure) => structure.state === 'active')).toBe(true);
    expect(structures.every((structure) => structure.hp === structure.maxHp)).toBe(true);
    expect(defender.storage.skystone).toBe(2000);
  });

  it('leaves a stronghold in ruins alone until it is whole again', () => {
    const ctx = stronghold();
    fell(ctx, 2);
    endRaid(ctx, ctx.state.raids[0]!, 'retreat');
    // With the shield down and the skyship ready, only the ruins stand in the way.
    ctx.state.players[1]!.shieldEndsTick = null;
    ctx.state.players[0]!.skyshipReadyTick = 0;
    const again = from(0, { type: 'startRaid', target: 1 });
    expect(checkCommand(ctx, again)).toBe('targetInRuins');

    ctx.state.tick += LAST;
    advanceEconomy(ctx);
    expect(checkCommand(ctx, again)).toBeNull();
  });

  it('is twice as quick during Starfall, when Renown counts double', () => {
    const ctx = stronghold();
    const [raider, defender] = ctx.state.players;
    ctx.state.match.phase = 'starfall';
    // Heartfall, and with half the four buildings down, Breach.
    fell(ctx, 1);
    fell(ctx, 2);
    expect(raider!.renown).toBe(4);
    endRaid(ctx, ctx.state.raids[0]!, 'timeUp');
    expect(ctx.state.structures[0]!.stateEndsTick).toBe(FIRST / 2);
    expect(ctx.state.structures[1]!.stateEndsTick).toBe(LAST / 2);
    expect(raider!.skyshipReadyTick).toBe(ticksFromMs(GAME_DATA.rules.raid.skyshipRechargeMs) / 2);
    expect(defender!.shieldEndsTick).toBeNull();

    // A clean defense is worth double too.
    const next = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    endRaid(ctx, next, 'timeUp');
    expect(defender!.renown).toBe(2);
  });

  it('rebuilds a structure that falls with no raid on after the shortest time', () => {
    const ctx = ctxFor({ ...raidSetup([at('quarry', 20, 20)]), openingRaids: [] });
    fell(ctx, 1);
    expect(ctx.state.structures[0]).toMatchObject({
      state: 'destroyed',
      stateEndsTick: FIRST,
    });
  });

  it('lets a Wisp carry on while its structure lies in ruins', () => {
    const ctx = ctxFor(matchOf({ layout: HOME }, { resources: RICH, layout: HOME }));
    const defender = ctx.state.players[1]!;
    // Seat 1 starts a Quarry (3), which seat 0 breaks before it is finished.
    applyCommand(ctx, from(1, place('quarry', 25, 24)));
    const quarry = ctx.state.structures[2]!;
    const raid = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    fell(ctx, 3);
    endRaid(ctx, raid, 'retreat');
    expect(quarry).toMatchObject({ state: 'destroyed', stateEndsTick: LAST, work: 'building' });
    expect(defender.wispsBusy).toBe(1);

    // The Wisp finishes on time, though there is only rubble to show for it.
    ctx.events = [];
    ctx.state.tick = QUARRY_BUILD;
    advanceEconomy(ctx);
    expect(ofType(ctx.events, 'structureCompleted')).toMatchObject([{ structure: 3 }]);
    expect(quarry).toMatchObject({ state: 'destroyed', work: null });
    expect(defender.wispsBusy).toBe(0);

    ctx.state.tick = LAST;
    advanceEconomy(ctx);
    expect(quarry).toMatchObject({ state: 'active', stateEndsTick: null, hp: QUARRY.hp });
  });

  it('puts back a structure that was still being built as one still being built', () => {
    const ctx = ctxFor(matchOf({ layout: HOME }, { resources: RICH, layout: HOME }));
    applyCommand(ctx, from(1, place('quarry', 25, 24)));
    const quarry = ctx.state.structures[2]!;
    // No raid is on, so it is back after the shortest time, before the Wisp is done.
    fell(ctx, 3);
    expect(quarry.stateEndsTick).toBe(FIRST);
    quarry.workEndsTick = FIRST + 50;
    ctx.state.tick = FIRST;
    advanceEconomy(ctx);
    expect(quarry).toMatchObject({ state: 'building', stateEndsTick: FIRST + 50 });
    ctx.state.tick = FIRST + 50;
    advanceEconomy(ctx);
    expect(quarry).toMatchObject({ state: 'active', stateEndsTick: null });
  });
});

describe('Renown', () => {
  const LAYOUT = [at('starheart', 20, 20), at('quarry', 25, 24), at('stoneVault', 14, 17)];

  /**
   * Three Wardens with the same stronghold. Seat 1 holds structures 4, 5 and
   * 6. Three buildings are a stronghold barely built: here every Sigil earns
   * Renown all the same.
   */
  function three(data: GameData = EVERY_SIGIL_PAYS): Ctx {
    return ctxFor(matchOf({ layout: LAYOUT }, { layout: LAYOUT }, { layout: LAYOUT }), data);
  }

  it('gives a bonus for two Sigils against the Warden in the lead', () => {
    const ctx = three();
    const raider = ctx.state.players[0]!;
    ctx.state.players[1]!.renown = 3;
    const raid = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    expect(raid.againstLeader).toBe(true);

    fell(ctx, 4);
    expect(raid.sigils).toEqual(['heartfall']);
    expect(raider.renown).toBe(1);
    fell(ctx, 5);
    expect(raid.sigils).toEqual(['heartfall', 'breach']);
    expect(raider.renown).toBe(3);
    // The bonus comes once.
    fell(ctx, 6);
    expect(raider.renown).toBe(4);
    expect(ofType(ctx.events, 'renownChanged').map((event) => event.reason)).toEqual([
      'sigil',
      'sigil',
      'leaderBonus',
      'sigil',
    ]);
  });

  it('earns Renown for fewer Sigils against a stronghold that is barely built', () => {
    // Three buildings of the 18 tier I allows: fewer than a quarter.
    const ctx = three(GAME_DATA);
    const raider = ctx.state.players[0]!;
    ctx.state.players[1]!.renown = 3;
    const raid = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    expect(raid.renownSigils).toBe(1);
    fell(ctx, 4);
    fell(ctx, 5);
    fell(ctx, 6);
    // Every Sigil is earned. Only the first earns Renown, and there is no
    // leader bonus for the second.
    expect(raid.sigils).toEqual(['heartfall', 'breach', 'ruin']);
    expect(raider.renown).toBe(1);
    expect(ofType(ctx.events, 'renownChanged').map((event) => event.reason)).toEqual(['sigil']);
  });

  it('counts a stronghold built up from half the buildings its tier allows', () => {
    const index = indexGameData(GAME_DATA);
    /** A Warden of `tier` with so many buildings, and walls and traps that do not count. */
    const against = (tier: number, buildings: number) =>
      renownSigilsAgainst(
        {
          players: [{ tier } as PlayerView],
          structures: [
            ...Array.from({ length: buildings }, () => ({ owner: 0, type: 'quarry' })),
            { owner: 0, type: 'wall' },
            { owner: 0, type: 'snapmine' },
            { owner: 1, type: 'quarry' },
          ] as StructureView[],
        },
        index,
        0,
      );
    // Tier I allows 18: fewer than 4.5 is barely built, fewer than 9 half built.
    expect([0, 4, 5, 8, 9, 18].map((count) => against(1, count))).toEqual([1, 1, 2, 2, 3, 3]);
    // Tier V allows 58.
    expect([14, 15, 28, 29, 58].map((count) => against(5, count))).toEqual([1, 2, 2, 3, 3]);
  });

  it('gives no bonus against a Warden who is not ahead', () => {
    const behind = three();
    behind.state.players[1]!.renown = 3;
    behind.state.players[2]!.renown = 4;
    expect(openRaid(behind.state, behind.index, 0, 1, 'assault').againstLeader).toBe(false);

    const level = three();
    level.state.players[0]!.renown = 2;
    level.state.players[1]!.renown = 2;
    expect(openRaid(level.state, level.index, 0, 1, 'assault').againstLeader).toBe(false);
  });

  it('is shared between partners', () => {
    const setup = matchOf({ layout: LAYOUT }, {}, { layout: LAYOUT }, {});
    const ctx = ctxFor({
      ...setup,
      mode: 'teams',
      players: setup.players.map((player, seat) => ({ ...player, team: seat < 2 ? 0 : 1 })),
    });
    const [first, second, third] = ctx.state.players;
    first!.renown = 1;
    second!.renown = 1;
    third!.renown = 3;
    // Seat 3 has none of its own, and still its team leads.
    expect(openRaid(ctx.state, ctx.index, 0, 3, 'assault').againstLeader).toBe(true);
    expect(matchStandings(ctx.state)).toMatchObject([
      { team: 1, players: [2, 3], renown: 3, place: 1 },
      { team: 0, players: [0, 1], renown: 2, place: 2 },
    ]);
  });

  it('breaks ties on destruction dealt, then on loot taken', () => {
    const ctx = three();
    const [first, second, third] = ctx.state.players;
    first!.renown = 2;
    second!.renown = 2;
    third!.renown = 5;
    const one = openRaid(ctx.state, ctx.index, 0, 1, 'assault');
    const two = openRaid(ctx.state, ctx.index, 1, 2, 'assault');
    const order = (): number[] => matchStandings(ctx.state).map((standing) => standing.team);

    one.destroyed = 1;
    two.destroyed = 2;
    expect(order()).toEqual([2, 1, 0]);
    expect(matchStandings(ctx.state)[1]).toMatchObject({ team: 1, destructionPermille: 666 });

    one.destroyed = 2;
    one.loot = { skystone: 10, aether: 2, starshards: 0 };
    two.loot = { skystone: 5, aether: 5, starshards: 1 };
    expect(order()).toEqual([2, 0, 1]);
    expect(matchStandings(ctx.state)[1]).toMatchObject({ team: 0, loot: 12, place: 2 });

    // Level on everything: they share second place.
    two.loot.starshards = 2;
    expect(matchStandings(ctx.state).map((standing) => standing.place)).toEqual([1, 2, 2]);
  });
});
