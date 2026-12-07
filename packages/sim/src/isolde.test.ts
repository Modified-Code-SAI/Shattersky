/**
 * Isolde Wren, the Weightless: Gravity Well, Hurl and Skyfall.
 */
import { GAME_DATA, type ParagonPowerDef } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type Fixed,
  type MatchSetup,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf } from './bodies.ts';
import * as fx from './fx.ts';
import { rectCentre, rectOf } from './geometry.ts';
import { createSim } from './sim.ts';
import type { SimProjectile, SimStructure, SimUnit } from './state.ts';
import { at, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const ISOLDE = GAME_DATA.paragons.find((def) => def.id === 'isoldeWren')!;
const [WELL, HURL, SKYFALL] = ISOLDE.powers as [ParagonPowerDef, ParagonPowerDef, ParagonPowerDef];
const FALL_TICKS = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);
/** The middle of an island, where she stands at home on one with nothing built. */
const MIDDLE = 22_000;
const SHARDS = { skystone: 0, aether: 0, starshards: 10 };
/** How far the well draws a unit that shrugs none of it off, in one tick. */
const STEP = fx.scale(fixedFromMilli(WELL.params.pullMilliPerSec!), 1, TICK_RATE);
const WELL_TICKS = ticksFromMs(WELL.durationMs!);

function power(slot: 0 | 1 | 2, x?: number, y?: number): Command {
  return {
    type: 'useParagonPower',
    slot,
    at: x === undefined || y === undefined ? null : spot(x, y),
    target: null,
  };
}

/** Seat 1's Isolde at home, while seat 0 raids its island with squads still to send. */
function atHome(layout = [] as ReturnType<typeof at>[], tier = 1, resources = SHARDS): Simulation {
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      { paragon: 'isoldeWren', tier, resources, layout },
    ),
  );
}

/** Seat 0's Isolde on a raid on seat 1, landed at (22, 3), due south of the middle. */
function onRaid(setup: MatchSetup): Simulation {
  const sim = createSim(setup);
  sim.step([from(0, { type: 'landParagon', at: spot(MIDDLE, 3_000) })]);
  runTicks(sim, FALL_TICKS);
  return sim;
}

function raidOn(layout: ReturnType<typeof at>[], tier = 1, resources = SHARDS): Simulation {
  return onRaid(
    duel(
      { paragon: 'isoldeWren', tier, resources, squads: [{ unitType: 'kindling', count: 3 }] },
      { layout },
    ),
  );
}

function isoldeOf(sim: Simulation, seat: number): SimUnit {
  return stateOf(sim).units.find((unit) => unit.kind === 'paragon' && unit.owner === seat)!;
}

/** Too tough to fall in a test, and held where it is. */
function hold(unit: SimUnit): SimUnit {
  unit.stunnedUntilTick = 100_000;
  unit.hp = 100_000;
  unit.maxHp = 100_000;
  return unit;
}

/** A raider of seat 0 on seat 1's island, held where it is put. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  return hold(raiderIn(sim, type, x, y));
}

/** One of seat 1's own troops on its island, held where it is put. */
function defenderIn(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  const def = GAME_DATA.units.find((entry) => entry.id === type)!;
  const unit = newUnit(state, {
    kind: 'defender',
    type,
    level: 1,
    owner: 1,
    island: 1,
    squad: 0,
    x: fixedFromMilli(x),
    y: fixedFromMilli(y),
    height: restHeightOf(def),
    facing: 0,
    hp: 1,
  });
  state.units.push(unit);
  return hold(unit);
}

/** A raider of seat 1 on seat 0's island, held where it is put. */
function raiderOfSeat1(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  const def = GAME_DATA.units.find((entry) => entry.id === type)!;
  const unit = newUnit(state, {
    kind: 'raider',
    type,
    level: 1,
    owner: 1,
    island: 0,
    squad: 0,
    x: fixedFromMilli(x),
    y: fixedFromMilli(y),
    height: restHeightOf(def),
    facing: 0,
    hp: 1,
  });
  state.units.push(unit);
  return hold(unit);
}

/** Lays a structure in ruins, as though it had been broken. */
function ruin(structure: SimStructure): void {
  structure.state = 'destroyed';
  structure.hp = 0;
}

function blowsOn(events: readonly SimEvent[], id: number, source: number): number[] {
  return ofType(events, 'unitDamaged')
    .filter((event) => event.unit === id && event.source === source)
    .map((event) => event.amount);
}

function centreOf(structure: SimStructure): { x: Fixed; y: Fixed } {
  const def = GAME_DATA.structures.find((entry) => entry.id === structure.type)!;
  return rectCentre(rectOf(def, structure.tile, structure.facing));
}

describe('Isolde Wren', () => {
  it('is a gravity mage with a well, a hurl and a skyfall, as the design has them', () => {
    expect(ISOLDE).toMatchObject({
      name: 'Isolde Wren',
      title: 'the Weightless',
      archetype: 'Gravity mage',
      layer: 'ground',
    });
    expect(ISOLDE.powers.map((entry) => [entry.id, entry.slot, entry.unlockTier])).toEqual([
      ['gravityWell', 0, 1],
      ['wreckageHurl', 1, 2],
      ['skyfall', 2, 3],
    ]);
    expect(ISOLDE.powers.map((entry) => entry.behaviour)).toEqual([
      'gravityWell',
      'wreckageHurl',
      'skyfall',
    ]);
    // Each is aimed at a spot.
    expect(ISOLDE.powers.map((entry) => entry.targeting)).toEqual(['point', 'point', 'point']);
    expect(HURL.name).toBe('Hurl');
    expect(SKYFALL.cost).toEqual({ starshards: 10 });
    // She fights from a distance, at what walks and what flies.
    expect(ISOLDE.attack.hits).toBe('both');
    expect(ISOLDE.attack.delivery.kind).toBe('projectile');
  });
});

describe('Gravity Well', () => {
  const W = { x: MIDDLE, y: 27_000 };

  it('draws her foes in towards its middle, on the ground and in the air', () => {
    const sim = atHome();
    const isolde = isoldeOf(sim, 1);
    // Light, heavy, flying, and one just out of its reach.
    const light = held(sim, 'kindling', W.x + 2_000, W.y);
    const heavy = held(sim, 'cragback', W.x, W.y + 2_500);
    const flyer = held(sim, 'thunderManta', W.x - 2_000, W.y);
    const outside = held(sim, 'kindling', W.x, W.y - WELL.radiusMilli! - 250 - 100);
    // One thrown through the air over it, and a foe on another island.
    const thrown = held(sim, 'kindling', W.x, W.y - 1_000);
    const elsewhere = raiderOfSeat1(sim, 'kindling', W.x + 1_000, W.y);
    const start = (unit: SimUnit) => ({ x: unit.pos.x, y: unit.pos.y });
    const before = [light, heavy, flyer, outside].map(start);
    const [thrownAt, elsewhereAt] = [thrown, elsewhere].map(start);

    const used = sim.step([from(1, power(0, W.x, W.y))]);
    expect(ofType(used, 'paragonPowerUsed')).toMatchObject([
      { paragon: 'isoldeWren', power: 'gravityWell', slot: 0, at: spot(W.x, W.y) },
    ]);
    runTicks(sim, ticksFromMs(WELL.windupMs!));
    const [zone] = stateOf(sim).zones;
    expect(zone).toMatchObject({
      ability: 'gravityWell',
      behaviour: 'gravityWell',
      owner: 1,
      island: 1,
      at: spot(W.x, W.y),
      radius: fixedFromMilli(WELL.radiusMilli!),
    });
    expect(zone!.endTick - zone!.startTick).toBe(WELL_TICKS);
    // Nothing moves on the tick it goes up.
    expect([light, heavy, flyer, outside].map(start)).toEqual(before);
    expect(isolde.cast).toBeNull();

    // Straight up, so that it comes down where it was.
    thrown.state = 'airborne';
    thrown.climb = fixedFromMilli(500);
    sim.step([]);
    expect(start(light)).toEqual({ x: before[0]!.x - STEP, y: before[0]!.y });
    expect(start(thrown)).toEqual(thrownAt);
    expect(start(elsewhere)).toEqual(elsewhereAt);
    expect(start(flyer)).toEqual({ x: before[2]!.x + STEP, y: before[2]!.y });
    // A Cragback shrugs off most of a pull, as it does a knockback.
    const shrug = GAME_DATA.units
      .find((def) => def.id === 'cragback')!
      .traits.find((trait) => trait.kind === 'knockbackResist')!;
    const heavyStep = fx.scale(STEP, 1000 - (shrug as { permille: number }).permille, 1000);
    expect(heavyStep).toBeGreaterThan(0);
    expect(start(heavy)).toEqual({ x: before[1]!.x, y: before[1]!.y - heavyStep });
    expect(start(outside)).toEqual(before[3]);
  });

  it('draws no farther than its middle, and only while it lasts', () => {
    const sim = atHome();
    const light = held(sim, 'kindling', W.x + 2_000, W.y);
    sim.step([from(1, power(0, W.x, W.y))]);
    runTicks(sim, ticksFromMs(WELL.windupMs!));
    const [zone] = stateOf(sim).zones;
    // Two tiles at a fifth of a tile a tick: in the middle in ten ticks, and there it stays.
    runTicks(sim, Math.ceil(fixedFromInt(2) / STEP));
    expect(light.pos).toEqual(spot(W.x, W.y));
    runTicks(sim, WELL_TICKS - stateOf(sim).tick + zone!.startTick);
    expect(light.pos).toEqual(spot(W.x, W.y));
    expect(stateOf(sim).tick).toBe(zone!.endTick);
    expect(stateOf(sim).zones).toEqual([]);
    // Once it is over, it draws nothing.
    light.pos.x = fixedFromMilli(W.x + 2_000);
    sim.step([]);
    expect(light.pos).toEqual(spot(W.x + 2_000, W.y));
  });

  it('never draws a foe into a wall, and her foes on a raid pass their own gates', () => {
    // At home: a raider on the far side of her own wall stays on its side.
    const home = atHome([at('wall', 22, 25)]);
    const raider = held(home, 'kindling', MIDDLE + 500, 24_000);
    home.step([from(1, power(0, MIDDLE + 500, 27_000))]);
    runTicks(home, ticksFromMs(WELL.windupMs!) + WELL_TICKS);
    expect(raider.pos.x).toBe(fixedFromMilli(MIDDLE + 500));
    expect(raider.pos.y).toBeGreaterThan(fixedFromMilli(24_000));
    expect(raider.pos.y).toBeLessThan(fixedFromInt(25));

    // On a raid: one of the island's troops comes through its own gate.
    const raid = raidOn([at('gate', 22, 6)]);
    const guard = defenderIn(raid, 'kindling', MIDDLE + 500, 8_000);
    raid.step([from(0, power(0, MIDDLE + 500, 5_000))]);
    runTicks(raid, ticksFromMs(WELL.windupMs!) + WELL_TICKS);
    expect(guard.pos.y).toBeLessThan(fixedFromInt(6));
  });

  it('brings the shots of her foes down in its middle, and leaves her own be', () => {
    // A turret, out of reach of her where she landed, shoots at her Kindling.
    const sim = raidOn([at('boltTurret', 21, 10)]);
    const isolde = hold(isoldeOf(sim, 0));
    const kindling = held(sim, 'kindling', MIDDLE, 9_000);
    const turret = stateOf(sim).structures[0]!;
    const guard = defenderIn(sim, 'kindling', MIDDLE + 1_500, 8_500);
    const before = runTicks(sim, 20);
    // Without the well they find it.
    expect(blowsOn(before, kindling.id, turret.id).length).toBeGreaterThan(0);

    const middle = spot(MIDDLE, 8_500);
    isolde.stunnedUntilTick = 0;
    sim.step([from(0, power(0, MIDDLE, 8_500))]);
    runTicks(sim, ticksFromMs(WELL.windupMs!));
    isolde.stunnedUntilTick = 100_000;
    const raised = stateOf(sim).tick;
    // A shot of her own side, on its way to a spot inside the well.
    const own: SimProjectile = {
      id: 100_000,
      visual: 'glintBolt',
      owner: 0,
      island: 1,
      from: { x: isolde.pos.x, y: isolde.pos.y, z: fx.ZERO },
      to: { x: fixedFromMilli(MIDDLE + 1_000), y: fixedFromMilli(9_000), z: fx.ZERO },
      launchTick: raised,
      landTick: raised + 10,
      apex: fx.ZERO,
      target: null,
      source: 0,
      fromDefender: false,
      damage: 1,
      bonus: [],
      splash: fx.ZERO,
      hits: 'ground',
      knockback: 0,
    };
    // Two of the island's shots that it leaves be: one that comes down out of
    // its reach, and one on another island.
    const wide: SimProjectile = {
      ...own,
      id: 100_001,
      fromDefender: true,
      owner: 1,
      from: { ...own.from },
      to: { x: fixedFromMilli(MIDDLE + 3_500), y: fixedFromMilli(10_000), z: fx.ZERO },
    };
    const away: SimProjectile = {
      ...own,
      id: 100_002,
      island: 0,
      fromDefender: true,
      owner: 1,
      from: { ...own.from },
      to: { x: fixedFromMilli(MIDDLE + 1_000), y: fixedFromMilli(9_000), z: fx.ZERO },
    };
    stateOf(sim).projectiles.push(own, wide, away);

    const during = runTicks(sim, WELL_TICKS);
    const shots = new Set(
      ofType(during, 'projectileFired')
        .filter((event) => event.source === turret.id)
        .map((event) => event.projectile),
    );
    expect(shots.size).toBeGreaterThan(3);
    const landed = ofType(during, 'projectileLanded').filter((event) =>
      shots.has(event.projectile),
    );
    expect(landed.length).toBeGreaterThan(3);
    for (const event of landed) expect(event.at).toEqual({ ...middle, z: 0 });
    // So they miss her Kindling, who stands half a tile from the middle.
    expect(blowsOn(during, kindling.id, turret.id)).toEqual([]);
    // Her own side is not drawn, and the island's troop is.
    expect(kindling.pos).toEqual(spot(MIDDLE, 9_000));
    expect(guard.pos).toEqual(middle);
    const [ownLanded] = ofType(during, 'projectileLanded').filter((e) => e.projectile === own.id);
    expect(ownLanded!.at).toEqual({ ...spot(MIDDLE + 1_000, 9_000), z: 0 });
    const aimed = [
      { id: wide.id, at: { ...spot(MIDDLE + 3_500, 10_000), z: 0 } },
      { id: away.id, at: { ...spot(MIDDLE + 1_000, 9_000), z: 0 } },
    ];
    for (const shot of aimed) {
      const [landed] = ofType(during, 'projectileLanded').filter((e) => e.projectile === shot.id);
      expect(landed!.at).toEqual(shot.at);
    }
  });
});

describe('Hurl', () => {
  // Near her at home: a quarry three tiles off, a War Hall farther, a wall
  // and a trap nearer still, and a well out of her reach.
  const layout = [
    at('quarry', 20, 16),
    at('warHall', 27, 21),
    at('wall', 22, 20),
    at('snapmine', 23, 21),
    at('aetherWell', 7, 20),
  ];

  it('needs Ascension II, and a fallen building near enough to lift', () => {
    expect(atHome(layout, 1).check(from(1, power(1, MIDDLE, 28_000)))).toBe('locked');
    const sim = atHome(layout, 2);
    const [quarry, hall, wall, mine, well] = stateOf(sim).structures;
    expect(sim.check(from(1, power(1, MIDDLE, 28_000)))).toBe('noWreckage');
    // Not one on another island, where the same spot lies.
    const two = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 3 }], layout: [at('quarry', 20, 16)] },
        { paragon: 'isoldeWren', tier: 2, resources: SHARDS, layout: [] },
      ),
    );
    ruin(stateOf(two).structures.find((structure) => structure.island === 0)!);
    expect(two.check(from(1, power(1, MIDDLE, 28_000)))).toBe('noWreckage');
    // Not a wall, not a trap that has gone off, and nothing out of reach.
    ruin(wall!);
    ruin(mine!);
    // A trap that has gone off is seen.
    mine!.hidden = false;
    ruin(well!);
    expect(sim.check(from(1, power(1, MIDDLE, 28_000)))).toBe('noWreckage');
    ruin(hall!);
    expect(sim.check(from(1, power(1, MIDDLE, 28_000)))).toBeNull();
    hall!.state = 'active';
    ruin(quarry!);
    expect(sim.check(from(1, power(1, MIDDLE, 28_000)))).toBeNull();
  });

  it('lifts the nearest wreckage and throws it in an arc at the spot', () => {
    const sim = atHome(layout, 2);
    const isolde = isoldeOf(sim, 1);
    const [quarry, hall] = stateOf(sim).structures;
    ruin(quarry!);
    ruin(hall!);
    const target = held(sim, 'cragback', MIDDLE, 28_000);
    const beside = held(sim, 'kindling', MIDDLE + HURL.radiusMilli! + 250 - 100, 28_000);
    const away = held(sim, 'kindling', MIDDLE + HURL.radiusMilli! + 250 + 100, 28_000);

    sim.step([from(1, power(1, MIDDLE, 28_000))]);
    const windup = runTicks(sim, ticksFromMs(HURL.windupMs!));
    const [thrown] = ofType(windup, 'projectileFired').filter((e) => e.visual === 'wreckageHurl');
    expect(thrown).toBeDefined();
    isolde.stunnedUntilTick = 100_000;
    // From over the quarry, the nearer of the two.
    const from_ = centreOf(quarry!);
    expect(thrown).toMatchObject({
      source: isolde.id,
      island: 1,
      from: { x: from_.x, y: from_.y, z: fixedFromMilli(HURL.params.liftMilli!) },
      to: { x: fixedFromMilli(MIDDLE), y: fixedFromMilli(28_000), z: 0 },
    });
    const distance = fx.length(
      fx.sub(fixedFromMilli(MIDDLE), from_.x),
      fx.sub(fixedFromMilli(28_000), from_.y),
    );
    const perTick = fx.scale(fixedFromMilli(HURL.params.speedMilliPerSec!), 1, TICK_RATE);
    expect(thrown!.landTick - thrown!.tick).toBe(Math.ceil(distance / perTick));
    const [shot] = stateOf(sim).projectiles.filter((one) => one.id === thrown!.projectile);
    expect(shot!.apex).toBeGreaterThan(0);

    const hurlDamage = Math.trunc(
      (HURL.params.damage! * ISOLDE.levels[1]!.damage) / ISOLDE.levels[0]!.damage,
    );
    const flight = runTicks(sim, thrown!.landTick - stateOf(sim).tick + 1);
    expect(blowsOn(flight, target.id, isolde.id)).toContain(hurlDamage);
    expect(blowsOn(flight, beside.id, isolde.id)).toContain(hurlDamage);
    expect(blowsOn(flight, away.id, isolde.id)).not.toContain(hurlDamage);
  });

  it('throws nothing when the wreckage is rebuilt during her wind-up', () => {
    const sim = atHome(layout, 2);
    const [quarry] = stateOf(sim).structures;
    ruin(quarry!);
    sim.step([from(1, power(1, MIDDLE, 28_000))]);
    quarry!.state = 'active';
    quarry!.hp = quarry!.maxHp;
    const windup = runTicks(sim, ticksFromMs(HURL.windupMs!) + 2);
    expect(ofType(windup, 'projectileFired').filter((e) => e.visual === 'wreckageHurl')).toEqual(
      [],
    );
    expect(isoldeOf(sim, 1).cast).toBeNull();
  });

  it('on a raid breaks what it lands on, walls twice as hard', () => {
    const sim = raidOn([at('quarry', 20, 6), at('wall', 22, 12), at('stoneVault', 26, 11)], 2);
    const isolde = isoldeOf(sim, 0);
    hold(isolde);
    isolde.stunnedUntilTick = 0;
    const [quarry, wall] = stateOf(sim).structures;
    ruin(quarry!);
    sim.step([from(0, power(1, MIDDLE + 500, 12_500))]);
    runTicks(sim, ticksFromMs(HURL.windupMs!));
    isolde.stunnedUntilTick = 100_000;
    const flight = runTicks(sim, 40);
    const hurlDamage = Math.trunc(
      (HURL.params.damage! * ISOLDE.levels[1]!.damage) / ISOLDE.levels[0]!.damage,
    );
    const hits = ofType(flight, 'structureDamaged').filter((e) => e.structure === wall!.id);
    expect(hits.map((e) => e.amount)).toEqual([
      Math.trunc((hurlDamage * HURL.params.wallDamagePermille!) / 1000),
    ]);
  });
});

describe('Skyfall', () => {
  it('needs Ascension III and ten Starshards', () => {
    expect(atHome([], 2).check(from(1, power(2, MIDDLE, 28_000)))).toBe('locked');
    const poor = { skystone: 0, aether: 0, starshards: 9 };
    expect(atHome([], 3, poor).check(from(1, power(2, MIDDLE, 28_000)))).toBe('notEnoughResources');
    expect(atHome([], 3).check(from(1, power(2, MIDDLE, 28_000)))).toBeNull();
  });

  it('pulls a boulder down on the spot, onto her foes on the ground and in the air', () => {
    const sim = atHome([], 3);
    const isolde = isoldeOf(sim, 1);
    const reach = SKYFALL.radiusMilli!;
    const under = held(sim, 'cragback', MIDDLE, 30_000);
    const flyer = held(sim, 'thunderManta', MIDDLE + reach, 30_000);
    const edge = held(sim, 'kindling', MIDDLE - reach - 250 + 100, 30_000);
    const away = held(sim, 'kindling', MIDDLE, 30_000 + reach + 250 + 100);

    sim.step([from(1, power(2, MIDDLE, 30_000))]);
    expect(stateOf(sim).players[1]!.resources.starshards).toBe(0);
    const windup = runTicks(sim, ticksFromMs(SKYFALL.windupMs!));
    const [boulder] = ofType(windup, 'projectileFired').filter((e) => e.visual === 'skyfall');
    isolde.stunnedUntilTick = 100_000;
    expect(boulder).toMatchObject({
      source: isolde.id,
      from: { x: fixedFromMilli(MIDDLE), y: fixedFromMilli(30_000) },
      to: { x: fixedFromMilli(MIDDLE), y: fixedFromMilli(30_000), z: 0 },
      landTick: boulder!.tick + ticksFromMs(SKYFALL.params.fallMs!),
    });
    expect(boulder!.from.z).toBeGreaterThan(fixedFromInt(20));

    const skyfallDamage = Math.trunc(
      (SKYFALL.params.damage! * ISOLDE.levels[2]!.damage) / ISOLDE.levels[0]!.damage,
    );
    // Nothing until it lands.
    const falling = runTicks(sim, ticksFromMs(SKYFALL.params.fallMs!) - 1);
    expect(falling.filter((e) => e.type === 'unitDamaged' && e.amount === skyfallDamage)).toEqual(
      [],
    );
    const landing = sim.step([]);
    for (const unit of [under, flyer, edge]) {
      expect(blowsOn(landing, unit.id, isolde.id)).toEqual([skyfallDamage]);
    }
    expect(blowsOn(landing, away.id, isolde.id)).toEqual([]);
    // It throws what it hits.
    expect(edge.state).toBe('airborne');
  });

  it('on a raid breaks what stands there, walls twice as hard', () => {
    const sim = raidOn([at('wall', 22, 10), at('stoneVault', 19, 9)], 3);
    const isolde = isoldeOf(sim, 0);
    hold(isolde);
    isolde.stunnedUntilTick = 0;
    const [wall, vault] = stateOf(sim).structures;
    sim.step([from(0, power(2, MIDDLE, 10_500))]);
    runTicks(sim, ticksFromMs(SKYFALL.windupMs!));
    isolde.stunnedUntilTick = 100_000;
    const fall = runTicks(sim, ticksFromMs(SKYFALL.params.fallMs!) + 1);
    const skyfallDamage = Math.trunc(
      (SKYFALL.params.damage! * ISOLDE.levels[2]!.damage) / ISOLDE.levels[0]!.damage,
    );
    const amounts = (id: number) =>
      ofType(fall, 'structureDamaged')
        .filter((e) => e.structure === id)
        .map((e) => e.amount);
    expect(amounts(vault!.id)).toEqual([skyfallDamage]);
    expect(amounts(wall!.id)).toEqual([
      Math.trunc((skyfallDamage * SKYFALL.params.wallDamagePermille!) / 1000),
    ]);
  });
});
