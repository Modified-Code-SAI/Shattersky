/**
 * Powers: what a Paragon can do, the Invocations of a raid, and the Warden
 * powers of a defense.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import {
  at,
  dataWith,
  duel,
  from,
  land,
  ofType,
  paragonOf,
  raiderIn,
  ring,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const ORRIN = GAME_DATA.paragons.find((def) => def.id === 'orrinVale')!;
const [BOULDER, SLAM, TITAN] = ORRIN.powers as [
  (typeof ORRIN.powers)[0],
  (typeof ORRIN.powers)[0],
  (typeof ORRIN.powers)[0],
];
const STARSTRIKE = GAME_DATA.invocations.find((def) => def.id === 'starstrike')!;
const MENDING_LIGHT = GAME_DATA.invocations.find((def) => def.id === 'mendingLight')!;
const MEND = GAME_DATA.wardenPowers.find((def) => def.id === 'mend')!;
const WARD = GAME_DATA.wardenPowers.find((def) => def.id === 'ward')!;
const THUNDERCLAP = GAME_DATA.wardenPowers.find((def) => def.id === 'thunderclap')!;
const FALL_TICKS = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);
const RICH = { skystone: 0, aether: 300, starshards: 10 };

function power(slot: 0 | 1 | 2, x?: number, y?: number): Command {
  return {
    type: 'useParagonPower',
    slot,
    at: x === undefined || y === undefined ? null : spot(x, y),
    target: null,
  };
}

function cast(invocation: string, x: number, y: number): Command {
  return { type: 'castInvocation', invocation, at: spot(x, y), direction: null };
}

function warden(name: string, target: number | { x: number; y: number }, island = 1): Command {
  return {
    type: 'useWardenPower',
    power: name,
    island,
    at: typeof target === 'number' ? null : spot(target.x, target.y),
    structure: typeof target === 'number' ? target : null,
  };
}

/** Lands seat 0's Paragon at (22, 3), due south of the middle, and waits for it to stand up. */
function landed(setup: MatchSetup): Simulation {
  const sim = createSim(setup);
  sim.step([from(0, { type: 'landParagon', at: spot(22_000, 3_000) })]);
  runTicks(sim, FALL_TICKS);
  return sim;
}

/** A unit that will not move or act of its own accord for the whole test. */
function held(sim: Simulation, type: string, x: number, y: number, hp?: number) {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  if (hp !== undefined) {
    unit.hp = hp;
    unit.maxHp = Math.max(unit.maxHp, hp);
  }
  return unit;
}

describe('Boulder Hurl', () => {
  /** A quarry, with a line of wall across the way from the south. */
  const wall = [18, 19, 20, 21, 22, 23, 24, 25, 26].map((tx) => at('wall', tx, 10));
  const setup = duel({ paragon: 'orrinVale' }, { layout: [at('quarry', 20, 20), ...wall] });

  it('throws a rock after its wind-up that opens a stretch of wall', () => {
    const sim = landed(setup);
    const orrin = paragonOf(sim, 0)!;
    const start = sim.world.tick + 1;
    const used = sim.step([from(0, power(0, 22_500, 10_500))]);
    expect(ofType(used, 'paragonPowerUsed')).toMatchObject([
      {
        player: 0,
        paragon: 'orrinVale',
        unit: orrin.id,
        power: 'boulderHurl',
        slot: 0,
        island: 1,
        at: spot(22_500, 10_500),
      },
    ]);
    expect(sim.world.players[0]!.paragon!.powerReadyTicks).toEqual([
      start + ticksFromMs(BOULDER.cooldownMs),
      0,
      0,
    ]);
    // He holds still for the wind-up.
    const stood = { x: orrin.pos.x, y: orrin.pos.y };
    const windup = runTicks(sim, ticksFromMs(BOULDER.windupMs!) - 1);
    expect(ofType(windup, 'projectileFired')).toHaveLength(0);
    expect(orrin).toMatchObject({ pos: stood, state: 'attacking' });

    const rest = runTicks(sim, 30);
    expect(ofType(rest, 'projectileFired')).toMatchObject([
      { visual: 'boulderHurl', source: orrin.id, island: 1, tick: start + 25 },
    ]);
    const landing = ofType(rest, 'projectileLanded')[0]!;
    expect(landing).toMatchObject({ at: { ...spot(22_500, 10_500), z: 0 } });
    // The three pieces within reach of the impact are gone at a stroke, and no others.
    const fallen = ofType(rest, 'structureDestroyed');
    expect(fallen.map((event) => [event.structureType, event.tile.tx, event.tick])).toEqual([
      ['wall', 21, landing.tick],
      ['wall', 22, landing.tick],
      ['wall', 23, landing.tick],
    ]);
    const hits = ofType(rest, 'structureDamaged').filter((event) => event.tick === landing.tick);
    expect(hits.every((event) => event.amount === 1000 && event.source === orrin.id)).toBe(true);
  });

  it('brings an aim beyond its range back to the edge of it', () => {
    const sim = landed(setup);
    const used = ofType(sim.step([from(0, power(0, 22_000, 30_000))]), 'paragonPowerUsed')[0]!;
    const reach = fx.length(fx.sub(used.at!.x, used.from.x), fx.sub(used.at!.y, used.from.y));
    expect(Math.abs(reach - fixedFromMilli(BOULDER.rangeMilli!))).toBeLessThan(fixedFromMilli(10));
  });

  it('is refused while it recharges, with no aim, or with no Paragon to use it', () => {
    const sim = landed(setup);
    expect(sim.check(from(0, power(0)))).toBe('malformed');
    expect(sim.check(from(1, power(0, 22_000, 10_000)))).toBe('unknownType');
    expect(sim.check(from(0, { ...power(0, 22_000, 10_000), slot: 3 } as unknown as Command))).toBe(
      'malformed',
    );
    expect(sim.check(from(0, power(0, 22_500, 10_500)))).toBeNull();
    sim.step([from(0, power(0, 22_500, 10_500))]);
    expect(sim.check(from(0, power(0, 22_500, 10_500)))).toBe('onCooldown');
    // A check answers for the coming tick, the one the command would run on,
    // so it turns on the tick before the command itself is let through.
    runTicks(sim, ticksFromMs(BOULDER.cooldownMs) - 2);
    expect(sim.check(from(0, power(0, 22_500, 10_500)))).toBe('onCooldown');
    runTicks(sim, 1);
    expect(sim.check(from(0, power(0, 22_500, 10_500)))).toBeNull();
    const again = sim.step([from(0, power(0, 22_500, 10_500))]);
    expect(ofType(again, 'paragonPowerUsed')).toHaveLength(1);
  });

  it('is lost, with its recharge, when he is stunned in the middle of it', () => {
    const sim = landed(
      duel({ paragon: 'orrinVale' }, { layout: setup.players[1]!.layout, resources: RICH }),
    );
    sim.step([from(0, power(0, 22_500, 10_500))]);
    runTicks(sim, 5);
    const orrin = paragonOf(sim, 0)!;
    sim.step([from(1, warden('thunderclap', { x: 22_000, y: 3_000 }))]);
    expect(orrin.state).toBe('stunned');
    const events = runTicks(sim, 80);
    expect(ofType(events, 'projectileFired')).toHaveLength(0);
    expect(sim.check(from(0, power(0, 22_500, 10_500)))).toBe('onCooldown');
  });
});

describe('Ground Slam', () => {
  /** Kindlings that can take the blow, so that they are thrown and not just felled. */
  const tough = dataWith({
    units: { kindling: { levels: [{ hp: 500, damage: 12, cost: { aether: 40 } }] } },
  });
  const home = (tier: number) =>
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      { tier, paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
    );

  it('needs Ascension II', () => {
    expect(createSim(home(1)).check(from(1, power(1)))).toBe('locked');
    expect(createSim(home(2)).check(from(1, power(1)))).toBeNull();
  });

  it('hurts every raider around him and throws it straight outward', () => {
    const sim = createSim(home(2), tough);
    // He stands at (22, 19).
    const east = held(sim, 'kindling', 24_000, 19_000, 500);
    const south = held(sim, 'kindling', 22_000, 16_000, 500);
    const beyond = held(sim, 'kindling', 22_000, 14_500, 500);
    const start = sim.world.tick + 1;
    sim.step([from(1, power(1))]);
    const windup = runTicks(sim, ticksFromMs(SLAM.windupMs!) - 1);
    expect(ofType(windup, 'unitDamaged')).toHaveLength(0);
    const events = runTicks(sim, 1);
    expect(sim.world.tick).toBe(start + ticksFromMs(SLAM.windupMs!));

    const orrin = paragonOf(sim, 1)!;
    const slamDamage = Math.trunc(
      (SLAM.params.damage! * ORRIN.levels[1]!.damage) / ORRIN.levels[0]!.damage,
    );
    expect(ofType(events, 'unitDamaged')).toMatchObject([
      { unit: east.id, amount: slamDamage, hp: 500 - slamDamage, source: orrin.id },
      { unit: south.id, amount: slamDamage, hp: 500 - slamDamage, source: orrin.id },
    ]);
    // 480,000 of push on a mass of 40 is 12 tiles a second.
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: east.id, direction: 0, speed: fixedFromInt(12) },
      { unit: south.id, direction: 49152, speed: fixedFromInt(12) },
    ]);
    expect(east.state).toBe('airborne');
    expect(beyond).toMatchObject({ hp: 500, state: 'stunned' });
  });
});

describe('Titanform', () => {
  const layout = [at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)];
  const setup = (tier: number, starshards: number): MatchSetup =>
    duel(
      { tier, paragon: 'orrinVale', resources: { skystone: 0, aether: 0, starshards } },
      { layout },
    );

  it('needs Ascension III and ten Starshards', () => {
    expect(landed(setup(2, 10)).check(from(0, power(2)))).toBe('locked');
    expect(landed(setup(3, 9)).check(from(0, power(2)))).toBe('notEnoughResources');
    expect(landed(setup(3, 10)).check(from(0, power(2)))).toBeNull();
  });

  it('makes him a giant that walls fall before, and that hits twice as hard', () => {
    const sim = landed(setup(3, 10));
    const orrin = stateOf(sim).units[0]!;
    const start = sim.world.tick + 1;
    sim.step([from(0, power(2))]);
    expect(sim.world.players[0]!.resources.starshards).toBe(0);
    runTicks(sim, ticksFromMs(TITAN.windupMs!));
    const formed = start + ticksFromMs(TITAN.windupMs!);
    expect(orrin.formEndsTick).toBe(formed + ticksFromMs(TITAN.durationMs!));

    const events = runTicks(sim, 200);
    const walls = ofType(events, 'structureDestroyed').filter(
      (event) => event.structureType === 'wall',
    );
    expect(walls.length).toBeGreaterThan(0);
    // He never raised a hand to a wall: they fell as he walked into them.
    const wallIds = new Set(walls.map((event) => event.structure));
    expect(ofType(events, 'unitAttacked').some((event) => wallIds.has(event.target))).toBe(false);
    const blows = ofType(events, 'structureDamaged').filter((event) => event.structure === 1);
    expect(blows.length).toBeGreaterThan(0);
    const baseBlow = ORRIN.levels[2]!.damage;
    const blow = Math.trunc((baseBlow * TITAN.params.damagePermille!) / 1000);
    expect(blow).toBe(baseBlow * 2);
    expect(blows[0]).toMatchObject({ amount: blow, source: orrin.id });
    // Given time, the quarry behind the walls comes down too.
    const fallen = ofType([...events, ...runTicks(sim, 200)], 'structureDestroyed');
    expect(fallen.at(-1)).toMatchObject({ structureType: 'quarry' });
  });

  it('wears off, and without it he has to break the wall like anyone else', () => {
    const sim = landed(setup(3, 10));
    const orrin = stateOf(sim).units[0]!;
    // In his usual form he stops at the wall and breaks a piece of it.
    const events = runTicks(sim, 160);
    const first = ofType(events, 'structureDamaged')[0]!;
    expect(first).toMatchObject({ amount: ORRIN.levels[2]!.damage, source: orrin.id });
    expect(
      stateOf(sim).structures.find((structure) => structure.id === first.structure)!.type,
    ).toBe('wall');
    expect(orrin.formEndsTick).toBe(0);
  });
});

describe('Starstrike', () => {
  const stock = [{ invocation: 'starstrike', count: 1 }];
  const setup = (tier = 2): MatchSetup =>
    duel(
      { tier, invocations: stock, squads: [{ unitType: 'kindling', count: 1 }] },
      { paragon: 'orrinVale', layout: [at('starheart', 20, 20), at('boltTurret', 20, 16)] },
    );

  it('calls down a shard that lands a second later and hurts what defends the island', () => {
    const sim = createSim(setup());
    const orrin = paragonOf(sim, 1)!;
    const called = sim.step([from(0, cast('starstrike', 22_000, 18_500))]);
    expect(ofType(called, 'invocationCast')).toMatchObject([
      { player: 0, invocation: 'starstrike', island: 1, at: spot(22_000, 18_500), direction: null },
    ]);
    expect(ofType(called, 'projectileFired')).toMatchObject([
      { visual: 'starstrike', source: 0, landTick: 1 + ticksFromMs(STARSTRIKE.params.fallMs!) },
    ]);
    expect(sim.world.players[0]!.invocations).toEqual([{ invocation: 'starstrike', count: 0 }]);
    expect(sim.world.projectiles).toHaveLength(1);

    const fall = runTicks(sim, ticksFromMs(STARSTRIKE.params.fallMs!) - 1);
    expect(ofType(fall, 'structureDamaged')).toHaveLength(0);
    const impact = runTicks(sim, 1);
    const blast = STARSTRIKE.params.damage!;
    // The turret and the Starheart are both within two and a half tiles. So is he.
    expect(ofType(impact, 'structureDamaged')).toMatchObject([
      { structure: 1, amount: blast, source: null },
      { structure: 2, amount: blast, source: null },
    ]);
    expect(ofType(impact, 'unitDamaged')).toMatchObject([
      { unit: orrin.id, amount: blast, source: null },
    ]);
    expect(ofType(impact, 'unitKnockedBack')).toMatchObject([{ unit: orrin.id }]);
  });

  it('is refused with none prepared, below its tier, off the island or off a raid', () => {
    const sim = createSim(setup());
    expect(sim.check(from(0, cast('starstrike', 22_000, 18_500)))).toBeNull();
    expect(sim.check(from(0, cast('starstrike', 60_000, 18_500)))).toBe('unknownTarget');
    expect(sim.check(from(0, cast('mendingLight', 22_000, 18_500)))).toBe('noInvocationReady');
    expect(sim.check(from(0, cast('rainOfFrogs', 22_000, 18_500)))).toBe('unknownType');
    expect(sim.check(from(1, cast('starstrike', 22_000, 18_500)))).toBe('notRaiding');
    const aimed = { ...cast('starstrike', 22_000, 18_500), direction: 0.5 };
    expect(sim.check(from(0, aimed as Command))).toBe('malformed');
    sim.step([from(0, cast('starstrike', 22_000, 18_500))]);
    expect(sim.check(from(0, cast('starstrike', 22_000, 18_500)))).toBe('noInvocationReady');
    expect(createSim(setup(1)).check(from(0, cast('starstrike', 22_000, 18_500)))).toBe('locked');
  });

  it('cannot be given to a seat in a setup that names one the game does not have', () => {
    const bad = duel({ invocations: [{ invocation: 'rainOfFrogs', count: 1 }] }, {});
    expect(() => createSim(bad)).toThrow(/unknown Invocation/);
  });
});

describe('Mending Light', () => {
  const setup = duel(
    {
      tier: 2,
      invocations: [{ invocation: 'mendingLight', count: 2 }],
      squads: [{ unitType: 'kindling', count: 1 }],
    },
    { layout: [at('starheart', 20, 20)] },
  );

  it('heals the raiders in its circle for as long as it lasts, and nobody else', () => {
    const sim = createSim(setup);
    const inside = held(sim, 'cragback', 22_000, 6_000);
    const edge = held(sim, 'cragback', 25_600, 6_000);
    const outside = held(sim, 'cragback', 27_000, 6_000);
    const guard = held(sim, 'cragback', 22_000, 7_000);
    guard.kind = 'defender';
    guard.owner = 1;
    for (const unit of [inside, edge, outside, guard]) unit.hp = 100;

    sim.step([from(0, cast('mendingLight', 22_000, 6_000))]);
    const span = ticksFromMs(MENDING_LIGHT.durationMs!);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'mendingLight',
        owner: 0,
        island: 1,
        at: spot(22_000, 6_000),
        radius: fixedFromMilli(MENDING_LIGHT.radiusMilli!),
        direction: null,
        startTick: 1,
        endTick: 1 + span,
      },
    ]);
    // Forty hit points a second.
    runTicks(sim, 20);
    expect([inside.hp, edge.hp, outside.hp, guard.hp]).toEqual([140, 140, 100, 100]);
    runTicks(sim, span - 20);
    expect(inside.hp).toBe(100 + 40 * 8);
    expect(sim.world.zones).toHaveLength(0);
    runTicks(sim, 20);
    expect(inside.hp).toBe(100 + 40 * 8);
  });

  it('never heals past full strength, and goes when the raid ends', () => {
    const sim = createSim(setup);
    const unit = held(sim, 'cragback', 22_000, 6_000);
    unit.hp = unit.maxHp - 3;
    sim.step([from(0, cast('mendingLight', 22_000, 6_000))]);
    runTicks(sim, 10);
    expect(unit.hp).toBe(unit.maxHp);
    sim.step([from(0, { type: 'retreat' })]);
    expect(sim.world.zones).toHaveLength(0);
  });
});

describe('Warden powers', () => {
  /** Seat 1 holds a Bolt Turret (id 1) and a quarry (id 2), and the Aether to defend them. */
  const setup = (resources = RICH): MatchSetup =>
    duel(
      { squads: [{ unitType: 'kindling', count: 2 }] },
      { resources, layout: [at('boltTurret', 20, 20), at('quarry', 26, 26)] },
    );

  it('Mend repairs two fifths of a structure over five seconds', () => {
    const sim = createSim(setup());
    const turret = stateOf(sim).structures[0]!;
    turret.hp = 100;
    const used = sim.step([from(1, warden('mend', 1))]);
    expect(ofType(used, 'wardenPowerUsed')).toMatchObject([
      { player: 1, power: 'mend', island: 1, at: null, structure: 1 },
    ]);
    expect(sim.world.players[1]!.resources.aether).toBe(RICH.aether - MEND.cost.aether!);
    expect(sim.world.players[1]!.wardenPowerReadyTicks).toEqual([
      1 + ticksFromMs(MEND.cooldownMs),
      0,
      0,
    ]);
    const span = ticksFromMs(MEND.durationMs!);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'mend',
        owner: 1,
        at: spot(21_000, 21_000),
        radius: fixedFromInt(1),
        endTick: 1 + span,
      },
    ]);
    const mended = (turret.maxHp * MEND.params.repairPermille!) / 1000;
    runTicks(sim, span / 2);
    expect(turret.hp).toBe(100 + mended / 2);
    runTicks(sim, span / 2);
    expect(turret.hp).toBe(100 + mended);
    expect(sim.world.zones).toHaveLength(0);
    runTicks(sim, 10);
    expect(turret.hp).toBe(100 + mended);
    expect(sim.check(from(1, warden('mend', 1)))).toBe('onCooldown');
    // The other powers have clocks of their own.
    expect(sim.check(from(1, warden('ward', 1)))).toBeNull();
  });

  it('Ward lets nothing harm a structure for four seconds', () => {
    const sim = createSim(setup());
    const events = [...sim.step([from(0, land('kindling', 27_500, 42_000, 2))])];
    while (ofType(events, 'structureDamaged').length === 0) events.push(...sim.step([]));
    const quarry = stateOf(sim).structures[1]!;
    const hp = quarry.hp;
    const warded = [...sim.step([from(1, warden('ward', 2))])];
    const span = ticksFromMs(WARD.durationMs!);
    expect(sim.world.zones).toMatchObject([{ ability: 'ward', endTick: sim.world.tick + span }]);
    warded.push(...runTicks(sim, span - 1));
    // The raiders hammer away at it all the while, to no effect.
    expect(ofType(warded, 'unitAttacked').length).toBeGreaterThan(5);
    expect(ofType(warded, 'structureDamaged').filter((event) => event.structure === 2)).toEqual([]);
    expect(quarry.hp).toBe(hp);
    const after = runTicks(sim, 30);
    expect(ofType(after, 'structureDamaged').some((event) => event.structure === 2)).toBe(true);
    expect(sim.world.zones).toHaveLength(0);
  });

  it('Thunderclap stuns the raiders in a small circle for a second and a half', () => {
    const sim = createSim(setup());
    sim.step([from(0, land('kindling', 27_500, 42_000, 2))]);
    runTicks(sim, 40);
    const far = raiderIn(sim, 'kindling', 6_000, 22_000);
    const squad = sim.world.units.filter((unit) => unit.squad !== 0);
    expect(squad).toHaveLength(5);
    const middle = squad[0]!.pos;
    const before = squad.map((unit) => ({ x: unit.pos.x, y: unit.pos.y }));
    sim.step([
      from(1, {
        type: 'useWardenPower',
        power: 'thunderclap',
        island: 1,
        at: { x: middle.x, y: middle.y },
        structure: null,
      }),
    ]);
    const span = ticksFromMs(THUNDERCLAP.params.stunMs!);
    runTicks(sim, span - 2);
    expect(squad.map((unit) => unit.state)).toEqual(Array(5).fill('stunned'));
    // They stand where they were struck. Neighbours that overlap still nudge
    // each other apart, which is a hair's breadth and no more.
    squad.forEach((unit, index) => {
      expect(Math.abs(unit.pos.x - before[index]!.x)).toBeLessThan(fixedFromMilli(100));
      expect(Math.abs(unit.pos.y - before[index]!.y)).toBeLessThan(fixedFromMilli(100));
    });
    // The one across the island never noticed.
    expect(far.state).not.toBe('stunned');
    runTicks(sim, 3);
    expect(squad.some((unit) => unit.state === 'stunned')).toBe(false);
  });

  it('are refused on a rival stronghold, on nothing, or without the Aether', () => {
    const sim = createSim(setup());
    expect(sim.check(from(0, warden('mend', 1)))).toBe('notYours');
    expect(sim.check(from(1, warden('mend', 999)))).toBe('unknownTarget');
    expect(sim.check(from(1, warden('mend', 1, 7)))).toBe('unknownPlayer');
    expect(sim.check(from(1, warden('frostbite', 1)))).toBe('unknownType');
    expect(sim.check(from(1, warden('mend', { x: 21_000, y: 21_000 })))).toBe('malformed');
    expect(sim.check(from(1, warden('thunderclap', 1)))).toBe('malformed');
    expect(sim.check(from(1, warden('thunderclap', { x: 90_000, y: 21_000 })))).toBe(
      'unknownTarget',
    );
    const poor = createSim(setup({ skystone: 0, aether: 79, starshards: 0 }));
    expect(poor.check(from(1, warden('mend', 1)))).toBe('notEnoughResources');
  });

  it('can be used on a partner stronghold, at the cost of the one who uses them', () => {
    const base = setup();
    const sim = createSim({
      ...base,
      players: [...base.players, { ...base.players[1]!, layout: [], resources: RICH }],
    });
    stateOf(sim).structures[0]!.hp = 100;
    expect(sim.check(from(2, warden('mend', 1)))).toBeNull();
    sim.step([from(2, warden('mend', 1))]);
    expect(sim.world.players[2]!.resources.aether).toBe(RICH.aether - MEND.cost.aether!);
    expect(sim.world.players[1]!.resources.aether).toBe(RICH.aether);
    expect(sim.world.players[2]!.wardenPowerReadyTicks[0]).toBeGreaterThan(0);
    expect(sim.world.players[1]!.wardenPowerReadyTicks[0]).toBe(0);
  });
});
