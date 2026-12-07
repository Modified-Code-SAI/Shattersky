/**
 * The Invocations of the later tiers: Battle Hymn, a zone that raises the
 * damage and the speed of the side that cast it; Stasis, a zone that holds
 * defenses still; and Tremor, which shakes a share of their strength out of
 * the structures it reaches.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type SimEvent,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf, stepOf } from './bodies.ts';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import {
  at,
  dataWith,
  duel,
  from,
  ofType,
  raiderIn,
  ring,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const invocation = (id: string) => GAME_DATA.invocations.find((def) => def.id === id)!;
const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const m = fixedFromMilli;

const HYMN = invocation('battleHymn');
const STASIS = invocation('stasis');
const TREMOR = invocation('tremor');

function cast(name: string, x: number, y: number): Command {
  return { type: 'castInvocation', invocation: name, at: spot(x, y), direction: null };
}

/** A raider that stands where it is put: it is held still for the whole test. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** A unit of the side of seat `owner` on the island `island`, free to act. */
function unitOf(
  sim: Simulation,
  owner: number,
  island: number,
  type: string,
  x: number,
  y: number,
): SimUnit {
  const state = stateOf(sim);
  const def = unitDef(type);
  const unit = newUnit(state, {
    kind: owner === island ? 'defender' : 'raider',
    type,
    level: 1,
    owner,
    island,
    squad: 0,
    x: m(x),
    y: m(y),
    height: restHeightOf(def),
    facing: 0,
    hp: def.levels[0]!.hp,
  });
  unit.attackReadyTick = 0;
  state.units.push(unit);
  return unit;
}

/** The harm one unit's blows did to structures, blow by blow. */
const blowsOf = (events: readonly SimEvent[], unit: SimUnit): number[] =>
  ofType(events, 'structureDamaged')
    .filter((event) => event.source === unit.id)
    .map((event) => event.amount);

describe('Battle Hymn', () => {
  const RADIUS = HYMN.radiusMilli!;
  const SPAN = ticksFromMs(HYMN.durationMs!);
  const DAMAGE = HYMN.params.damagePermille!;
  const SPEED = HYMN.params.speedPermille!;
  const KINDLING = unitDef('kindling');
  const BLOW = KINDLING.levels[0]!.damage;
  const raised = (damage: number): number => Math.trunc((damage * DAMAGE) / 1000);

  /**
   * Seat 1's island with a quarry on the tiles (24, 9) to (26, 11) and one on
   * (13, 9) to (15, 11), and its Starheart far to the north.
   */
  const setup = (raider: Parameters<typeof duel>[0] = {}): MatchSetup =>
    duel(
      {
        tier: 3,
        invocations: [{ invocation: 'battleHymn', count: 2 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      { tier: 5, layout: [at('starheart', 20, 32), at('quarry', 24, 9), at('quarry', 13, 9)] },
    );

  it('is a zone of Ascension III that lasts nine seconds', () => {
    expect(HYMN).toMatchObject({ unlockTier: 3, targeting: 'point', durationMs: 9000 });
    expect(DAMAGE).toBeGreaterThan(1000);
    expect(SPEED).toBeGreaterThan(1000);
    // A blow that is raised must not come out as a round number by luck.
    expect((BLOW * DAMAGE) % 1000).not.toBe(0);

    const sim = createSim(setup());
    const events = sim.step([from(0, cast('battleHymn', 20_000, 10_000))]);
    expect(ofType(events, 'invocationCast')).toMatchObject([
      { player: 0, invocation: 'battleHymn', island: 1, at: spot(20_000, 10_000), direction: null },
    ]);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'battleHymn',
        owner: 0,
        island: 1,
        at: spot(20_000, 10_000),
        radius: m(RADIUS),
        direction: null,
        startTick: 1,
        endTick: 1 + SPAN,
      },
    ]);
    expect(sim.world.players[0]!.invocations).toEqual([{ invocation: 'battleHymn', count: 1 }]);
    runTicks(sim, SPAN - 1);
    expect(sim.world.zones).toHaveLength(1);
    runTicks(sim, 1);
    expect(sim.world.zones).toHaveLength(0);
  });

  it('raises the damage of every blow a raider strikes in it, and of no blow outside it', () => {
    // A Kindling beside the quarry, its middle at x = 23.7, and a hymn sung
    // so many thousandths of a tile west of it. A Kindling is 0.25 tiles
    // wide, so it leans into a zone whose edge is that near.
    const blows = (away: number): number[] => {
      const sim = createSim(setup());
      const kindling = raiderIn(sim, 'kindling', 23_700, 10_000);
      sim.step([from(0, cast('battleHymn', 23_700 - away, 10_000))]);
      const struck = blowsOf(runTicks(sim, 80), kindling);
      expect(struck.length).toBeGreaterThan(2);
      // It did not have to take a step.
      expect(kindling.pos.x).toBe(m(23_700));
      return struck;
    };
    expect(new Set(blows(0))).toEqual(new Set([raised(BLOW)]));
    expect(new Set(blows(RADIUS + 250))).toEqual(new Set([raised(BLOW)]));
    expect(new Set(blows(RADIUS + 300))).toEqual(new Set([BLOW]));
  });

  it('raises the damage of a shot fired in it', () => {
    const glintshot = unitDef('glintshot');
    const shot = glintshot.levels[0]!.damage;
    const sim = createSim(setup());
    // Three tiles west of the quarry at (24, 9), well within its reach.
    const archer = raiderIn(sim, 'glintshot', 21_000, 10_000);
    sim.step([from(0, cast('battleHymn', 20_000, 10_000))]);
    const events = runTicks(sim, 60);
    expect(blowsOf(events, archer).length).toBeGreaterThan(1);
    expect(new Set(blowsOf(events, archer))).toEqual(new Set([raised(shot)]));
  });

  it('lengthens the step of a raider in it, on the ground and in the air', () => {
    for (const type of ['kindling', 'thunderManta']) {
      const step = stepOf(unitDef(type));
      const long = fx.scale(step, SPEED, 1000);
      const walked = (hymn: boolean): number => {
        const sim = createSim(setup());
        // A long way south-west of everything, on the middle of a tile.
        const unit = raiderIn(sim, type, 8_500, 20_500);
        const before = { x: unit.pos.x, y: unit.pos.y };
        sim.step(hymn ? [from(0, cast('battleHymn', 8_500, 20_500))] : []);
        return fx.length(fx.sub(unit.pos.x, before.x), fx.sub(unit.pos.y, before.y));
      };
      // To within a hair: each step is rounded to whole parts of a tile.
      expect(Math.abs(walked(false) - step), type).toBeLessThanOrEqual(2);
      expect(Math.abs(walked(true) - long), type).toBeLessThanOrEqual(2);
      expect(long - step, type).toBeGreaterThan(100);
    }
  });

  it('sings from the tick it is cast for exactly as long as it lasts', () => {
    // A hymn that covers the whole island, so that a flyer never leaves it.
    const data = dataWith({ invocations: { battleHymn: { radiusMilli: 60_000 } } });
    // Nothing but a Starheart, too far off to be reached in that time.
    const far = duel(
      { tier: 3, invocations: [{ invocation: 'battleHymn', count: 1 }] },
      { layout: [at('starheart', 30, 30)] },
    );
    const sim = createSim(far, data);
    const step = stepOf(unitDef('thunderManta'));
    const manta = raiderIn(sim, 'thunderManta', 8_500, 20_500);
    const strides: number[] = [];
    const stride = (commands: Parameters<Simulation['step']>[0]): void => {
      const before = { x: manta.pos.x, y: manta.pos.y };
      sim.step(commands);
      strides.push(fx.length(fx.sub(manta.pos.x, before.x), fx.sub(manta.pos.y, before.y)));
    };
    stride([]);
    stride([from(0, cast('battleHymn', 8_500, 20_500))]);
    for (let i = 0; i < SPAN + 2; i++) stride([]);
    const long = strides.filter((length) => length > step + 100);
    expect(long).toHaveLength(SPAN);
    // One plain step before it, the long ones in a row, and plain ones after.
    expect(strides[0]).toBeLessThanOrEqual(step + 2);
    expect(strides.slice(1, 1 + SPAN).every((length) => length > step + 100)).toBe(true);
    expect(strides.slice(1 + SPAN).every((length) => length <= step + 2)).toBe(true);
  });

  it("does nothing for the island's own side", () => {
    const sim = createSim(setup());
    const vaulter = unitDef('vaulter');
    // A raider held still, and a guard of the island beside it. Both stand in the hymn.
    const raider = held(sim, 'cragback', 20_000, 10_000);
    const guard = unitOf(sim, 1, 1, 'vaulter', 20_000, 10_900);
    sim.step([from(0, cast('battleHymn', 20_000, 10_000))]);
    const events = runTicks(sim, 60);
    const blows = ofType(events, 'unitDamaged').filter((event) => event.unit === raider.id);
    expect(blows.length).toBeGreaterThan(1);
    expect(new Set(blows.map((event) => event.amount))).toEqual(
      new Set([
        Math.trunc((vaulter.levels[0]!.damage * (HYMN.params.damageTakenPermille ?? 1000)) / 1000),
      ]),
    );
    expect(blows.every((event) => event.source === guard.id)).toBe(true);
  });

  it('raises a blow struck at a guard of the island as well', () => {
    // A hymn whose two numbers differ, so that a blow raised by the wrong one shows.
    const data = dataWith({
      invocations: {
        battleHymn: { params: { ...HYMN.params, damagePermille: 2100, speedPermille: SPEED } },
      },
    });
    const sim = createSim(setup(), data);
    // A guard held still, and a raider beside it that has turned on it, as a
    // raider does on a unit that attacked it.
    const guard = unitOf(sim, 1, 1, 'cragback', 8_500, 20_500);
    guard.stunnedUntilTick = 100_000;
    const raider = raiderIn(sim, 'vaulter', 8_500, 19_600);
    raider.foe = guard.id;
    sim.step([from(0, cast('battleHymn', 8_500, 20_500))]);
    const events = runTicks(sim, 60);
    const blows = ofType(events, 'unitDamaged').filter((event) => event.source === raider.id);
    expect(blows.length).toBeGreaterThan(1);
    expect(new Set(blows.map((event) => event.amount))).toEqual(
      new Set([Math.trunc((unitDef('vaulter').levels[0]!.damage * 2100) / 1000)]),
    );
  });

  it('lengthens the steps of a Vaulter on its way to the spot it leaps from', () => {
    // A quarry inside a ring of walls, and a hymn that covers the whole island.
    const walled = duel(
      { tier: 3, invocations: [{ invocation: 'battleHymn', count: 1 }] },
      { tier: 5, layout: [at('quarry', 20, 20), ...ring('wall', 19, 19, 23, 23)] },
    );
    const data = dataWith({ invocations: { battleHymn: { radiusMilli: 60_000 } } });
    const step = stepOf(unitDef('vaulter'));
    const strides = (hymn: boolean): number[] => {
      const sim = createSim(walled, data);
      const vaulter = raiderIn(sim, 'vaulter', 21_500, 14_500);
      const lengths: number[] = [];
      for (let tick = 0; tick < 200; tick++) {
        const before = { x: vaulter.pos.x, y: vaulter.pos.y };
        const events = sim.step(
          hymn && tick === 0 ? [from(0, cast('battleHymn', 21_500, 14_500))] : [],
        );
        if (ofType(events, 'unitCrossedWall').length > 0) return lengths;
        lengths.push(fx.length(fx.sub(vaulter.pos.x, before.x), fx.sub(vaulter.pos.y, before.y)));
      }
      throw new Error('The Vaulter never leapt.');
    };
    const plain = strides(false);
    const sung = strides(true);
    expect(plain.length).toBeGreaterThan(10);
    // Every step but the last short one to the spot is a long one.
    expect(sung.slice(0, -1).every((length) => length > step + 100)).toBe(true);
    expect(plain.every((length) => length <= step + 2)).toBe(true);
    expect(sung.length).toBeLessThan(plain.length);
  });

  it('sings on the island it is cast on, and on no other', () => {
    // The raider has a quarry at home on the same tiles, and a foe beside it.
    const sim = createSim(setup({ layout: [at('starheart', 20, 32), at('quarry', 24, 9)] }));
    const foe = unitOf(sim, 1, 0, 'kindling', 23_700, 10_000);
    sim.step([from(0, cast('battleHymn', 23_700, 10_000))]);
    const events = runTicks(sim, 80);
    expect(blowsOf(events, foe).length).toBeGreaterThan(2);
    expect(new Set(blowsOf(events, foe))).toEqual(new Set([BLOW]));
  });

  it('does not add up: of two hymns over a raider the stronger one counts', () => {
    const sim = createSim(setup());
    const kindling = raiderIn(sim, 'kindling', 23_700, 10_000);
    sim.step([
      from(0, cast('battleHymn', 22_000, 10_000)),
      from(0, cast('battleHymn', 23_000, 10_000)),
    ]);
    expect(sim.world.zones).toHaveLength(2);
    const events = runTicks(sim, 60);
    expect(new Set(blowsOf(events, kindling))).toEqual(new Set([raised(BLOW)]));
  });

  it('never weakens: a number below a thousand leaves blows and steps as they are', () => {
    const data = dataWith({
      invocations: {
        battleHymn: { params: { ...HYMN.params, damagePermille: 800, speedPermille: 500 } },
      },
    });
    const sim = createSim(setup(), data);
    const kindling = raiderIn(sim, 'kindling', 23_700, 10_000);
    // A second raider, a long way south-west of everything, in a hymn of its own.
    const walker = raiderIn(sim, 'kindling', 8_500, 20_500);
    const before = { x: walker.pos.x, y: walker.pos.y };
    sim.step([
      from(0, cast('battleHymn', 23_700, 10_000)),
      from(0, cast('battleHymn', 8_500, 20_500)),
    ]);
    const walked = fx.length(fx.sub(walker.pos.x, before.x), fx.sub(walker.pos.y, before.y));
    expect(Math.abs(walked - stepOf(KINDLING))).toBeLessThanOrEqual(2);
    const events = runTicks(sim, 60);
    expect(blowsOf(events, kindling).length).toBeGreaterThan(1);
    expect(new Set(blowsOf(events, kindling))).toEqual(new Set([BLOW]));
  });

  it('is sung at the level its Warden has researched', () => {
    const upgrade = {
      params: { damagePermille: 2100 },
      researchCost: { aether: 100 },
      researchMs: 10_000,
    };
    const data: GameData = dataWith({ invocations: { battleHymn: { upgrades: [upgrade] } } });
    const sim = createSim(setup({ research: [{ subject: 'battleHymn', level: 2 }] }), data);
    const kindling = raiderIn(sim, 'kindling', 23_700, 10_000);
    sim.step([from(0, cast('battleHymn', 22_000, 10_000))]);
    const events = runTicks(sim, 60);
    expect(new Set(blowsOf(events, kindling))).toEqual(new Set([Math.trunc((BLOW * 2100) / 1000)]));
    // Its speed is not named at that level, and stays as it is at level 1.
    const step = stepOf(KINDLING);
    const walker = raiderIn(sim, 'kindling', 21_500, 6_500);
    const before = { x: walker.pos.x, y: walker.pos.y };
    sim.step([]);
    const walked = fx.length(fx.sub(walker.pos.x, before.x), fx.sub(walker.pos.y, before.y));
    expect(Math.abs(walked - fx.scale(step, SPEED, 1000))).toBeLessThanOrEqual(2);
  });

  it('is refused below Ascension III and with none prepared', () => {
    expect(createSim(setup()).check(from(0, cast('battleHymn', 20_000, 10_000)))).toBeNull();
    expect(createSim(setup({ tier: 2 })).check(from(0, cast('battleHymn', 20_000, 10_000)))).toBe(
      'locked',
    );
    expect(
      createSim(setup({ invocations: [] })).check(from(0, cast('battleHymn', 20_000, 10_000))),
    ).toBe('noInvocationReady');
  });
});

describe('Stasis', () => {
  const RADIUS = STASIS.radiusMilli!;
  const SPAN = ticksFromMs(STASIS.durationMs!);
  const TURRET = structureDef('boltTurret');
  const WINDUP = ticksFromMs(TURRET.weapon!.windupMs);

  /**
   * Seat 1's island with a Bolt Turret on the tiles (20, 20) to (21, 21) and
   * one on (20, 8) to (21, 9), out of each other's reach, and what else is
   * given. The Starheart is id 1, the turrets 2 and 3.
   */
  const setup = (
    raider: Parameters<typeof duel>[0] = {},
    more: StructureSetup[] = [],
  ): MatchSetup =>
    duel(
      {
        tier: 4,
        invocations: [{ invocation: 'stasis', count: 2 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      {
        tier: 5,
        layout: [
          at('starheart', 30, 30),
          at('boltTurret', 20, 20),
          at('boltTurret', 20, 8),
          ...more,
        ],
      },
    );
  /** The shots a structure fired. */
  const shotsOf = (events: readonly SimEvent[], structure: number) =>
    ofType(events, 'projectileFired').filter((event) => event.source === structure);
  const windupsOf = (events: readonly SimEvent[], structure: number) =>
    ofType(events, 'structureWindup').filter((event) => event.structure === structure);

  it('is a zone of Ascension IV that lasts four seconds', () => {
    expect(STASIS).toMatchObject({ unlockTier: 4, targeting: 'point', durationMs: 4000 });
    const sim = createSim(setup());
    sim.step([from(0, cast('stasis', 21_000, 21_000))]);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'stasis',
        owner: 0,
        island: 1,
        at: spot(21_000, 21_000),
        radius: m(RADIUS),
        startTick: 1,
        endTick: 1 + SPAN,
      },
    ]);
  });

  it('holds the defenses in its circle still, and lets them go the moment it ends', () => {
    const sim = createSim(setup());
    const [, near, far] = stateOf(sim).structures;
    // A raider in reach of each turret, and of that one only.
    const first = held(sim, 'cragback', 21_000, 24_500);
    const second = held(sim, 'cragback', 21_000, 12_500);
    const events = [
      ...sim.step([from(0, cast('stasis', 21_000, 21_000))]),
      ...runTicks(sim, SPAN - 1),
    ];
    // Tick 1 to tick SPAN: the near turret does not look, wind up or shoot.
    expect(windupsOf(events, near!.id)).toEqual([]);
    expect(shotsOf(events, near!.id)).toEqual([]);
    expect(near!.target).toBeNull();
    expect(first.hp).toBe(first.maxHp);
    // The far one is outside the circle and fights on.
    expect(shotsOf(events, far!.id).length).toBeGreaterThan(3);
    expect(second.hp).toBeLessThan(second.maxHp);

    // The zone is gone on the next tick, and the turret takes aim at once.
    const after = runTicks(sim, WINDUP + 1);
    expect(sim.world.zones).toHaveLength(0);
    expect(windupsOf(after, near!.id)).toMatchObject([{ tick: 1 + SPAN, target: first.id }]);
    expect(shotsOf(after, near!.id)).toMatchObject([{ tick: 1 + SPAN + WINDUP }]);
  });

  it('holds a defense whose footprint reaches into the circle, and no other', () => {
    // The near turret's north side is the line y = 22. A circle that just
    // touches it holds the turret.
    const touching = createSim(setup());
    held(touching, 'cragback', 21_000, 24_500);
    const held1 = [
      ...touching.step([from(0, cast('stasis', 21_000, 22_000 + RADIUS))]),
      ...runTicks(touching, 20),
    ];
    expect(shotsOf(held1, 2)).toEqual([]);

    // One that ends a twentieth of a tile short of it does not.
    const short = createSim(setup());
    held(short, 'cragback', 21_000, 24_500);
    const free = [
      ...short.step([from(0, cast('stasis', 21_000, 22_050 + RADIUS))]),
      ...runTicks(short, 20),
    ];
    expect(shotsOf(free, 2).length).toBeGreaterThan(0);
  });

  it('leaves a shot in the air alone, and loses a defense the wind-up it had begun', () => {
    const sim = createSim(setup());
    const raider = held(sim, 'cragback', 21_000, 24_500);
    const near = stateOf(sim).structures[1]!;
    // Its first bolt leaves at the end of the first wind-up.
    const before = runTicks(sim, 1 + WINDUP);
    expect(shotsOf(before, 2)).toHaveLength(1);
    expect(raider.hp).toBe(raider.maxHp);
    // The turret is frozen while that bolt is on its way. It lands all the same.
    const during = [
      ...sim.step([from(0, cast('stasis', 21_000, 21_000))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(shotsOf(during, 2)).toEqual([]);
    // It had a target, and has none while it is held.
    expect(near.target).toBeNull();
    expect(ofType(during, 'unitDamaged')).toHaveLength(1);
    expect(raider.hp).toBe(raider.maxHp - TURRET.levels[0]!.damage!);

    // Free again, it begins a wind-up on the next tick.
    const freed = sim.step([]);
    expect(windupsOf(freed, 2)).toHaveLength(1);
    expect(near.strikeTick).toBe(stateOf(sim).tick + WINDUP);
    // A second Stasis in the middle of that wind-up, and the shot never leaves.
    const again = [
      ...sim.step([from(0, cast('stasis', 21_000, 21_000))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(near.strikeTick).toBeNull();
    expect(shotsOf(again, 2)).toEqual([]);
    expect(raider.hp).toBe(raider.maxHp - TURRET.levels[0]!.damage!);
  });

  it('is the only zone that holds a defense: a Mending Light over a turret does not', () => {
    const sim = createSim(setup({ invocations: [{ invocation: 'mendingLight', count: 1 }] }));
    held(sim, 'cragback', 21_000, 24_500);
    const events = [
      ...sim.step([from(0, cast('mendingLight', 21_000, 21_000))]),
      ...runTicks(sim, 20),
    ];
    expect(sim.world.zones).toHaveLength(1);
    expect(shotsOf(events, 2).length).toBeGreaterThan(0);
  });

  it('keeps a defense that lies in wait asleep', () => {
    const sim = createSim(setup({}, [at('ambushCoil', 12, 20)]));
    const coil = stateOf(sim).structures[3]!;
    expect(coil.type).toBe('ambushCoil');
    // Two tiles from the coil's side: near enough to wake it.
    held(sim, 'cragback', 13_000, 24_000);
    const events = [
      ...sim.step([from(0, cast('stasis', 13_000, 21_000))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(coil.hidden).toBe(true);
    expect(ofType(events, 'structureWoke')).toEqual([]);
    expect(ofType(sim.step([]), 'structureWoke')).toMatchObject([{ structure: coil.id }]);
    expect(coil.hidden).toBe(false);
  });

  it('holds only the defenses of the island it is cast on', () => {
    // The raider has a turret at home on the same tiles, and a foe beside it.
    const sim = createSim(setup({ layout: [at('starheart', 30, 30), at('boltTurret', 20, 20)] }));
    const home = stateOf(sim).structures.find(
      (structure) => structure.island === 0 && structure.type === 'boltTurret',
    )!;
    const foe = unitOf(sim, 1, 0, 'cragback', 21_000, 24_500);
    foe.stunnedUntilTick = 100_000;
    const events = [...sim.step([from(0, cast('stasis', 21_000, 21_000))]), ...runTicks(sim, 30)];
    expect(shotsOf(events, home.id).length).toBeGreaterThan(2);
  });

  it('is refused below Ascension IV', () => {
    expect(createSim(setup()).check(from(0, cast('stasis', 21_000, 21_000)))).toBeNull();
    expect(createSim(setup({ tier: 3 })).check(from(0, cast('stasis', 21_000, 21_000)))).toBe(
      'locked',
    );
  });
});

describe('Tremor', () => {
  const RADIUS = TREMOR.radiusMilli!;
  const SHARE = TREMOR.params.sharePermille!;
  const WALL_SHARE = TREMOR.params.wallSharePermille!;
  const QUARRY = structureDef('quarry').levels[0]!.hp;
  const WALL = structureDef('wall').levels[0]!.hp;
  const SPIRE = structureDef('watchspire').levels[0]!.hp;
  const share = (hp: number, permille = SHARE): number => Math.trunc((hp * permille) / 1000);

  /**
   * Seat 1's island: the Starheart (id 1) far to the north-east, a quarry (2)
   * on the tiles (20, 20) to (22, 22), a piece of wall (3) on (24, 20), a
   * Watchspire (4) on (18, 24) to (19, 25), a quarry (5) far to the south-west,
   * and what else is given.
   */
  const setup = (
    raider: Parameters<typeof duel>[0] = {},
    more: StructureSetup[] = [],
  ): MatchSetup =>
    duel(
      {
        tier: 4,
        invocations: [{ invocation: 'tremor', count: 3 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      {
        tier: 5,
        layout: [
          at('starheart', 30, 30),
          at('quarry', 20, 20),
          at('wall', 24, 20),
          at('watchspire', 18, 24),
          at('quarry', 10, 10),
          ...more,
        ],
      },
    );

  it('is an Invocation of Ascension IV that is over at once', () => {
    expect(TREMOR).toMatchObject({ unlockTier: 4, targeting: 'point' });
    expect(TREMOR.durationMs).toBeUndefined();
    expect(WALL_SHARE).toBeGreaterThan(SHARE);
    // Two of them crack a wall through, and one does not.
    expect(WALL_SHARE).toBeLessThan(1000);
    expect(WALL_SHARE * 2).toBeGreaterThanOrEqual(1000);
  });

  it('takes a share of the strength of every structure it reaches, more from a wall', () => {
    const sim = createSim(setup());
    const [heart, quarry, wall, spire, far] = stateOf(sim).structures;
    const nextId = stateOf(sim).nextEntityId;
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    // It lays nothing on the ground, and so it takes no id either.
    expect(sim.world.zones).toEqual([]);
    expect(stateOf(sim).nextEntityId).toBe(nextId);
    expect(ofType(events, 'invocationCast')).toMatchObject([
      { player: 0, invocation: 'tremor', island: 1, at: spot(22_000, 22_000), direction: null },
    ]);
    expect(ofType(events, 'structureDamaged')).toEqual([
      expect.objectContaining({ tick: 1, structure: 2, amount: share(QUARRY), source: null }),
      expect.objectContaining({
        tick: 1,
        structure: 3,
        amount: share(WALL, WALL_SHARE),
        source: null,
      }),
      expect.objectContaining({ tick: 1, structure: 4, amount: share(SPIRE), source: null }),
    ]);
    expect(quarry!.hp).toBe(QUARRY - share(QUARRY));
    expect(wall!.hp).toBe(WALL - share(WALL, WALL_SHARE));
    expect(spire!.hp).toBe(SPIRE - share(SPIRE));
    expect(heart!.hp).toBe(heart!.maxHp);
    expect(far!.hp).toBe(far!.maxHp);
    // It leaves nothing behind it, and one fewer in stock.
    expect(sim.world.zones).toEqual([]);
    expect(sim.world.projectiles).toEqual([]);
    expect(sim.world.players[0]!.invocations).toEqual([{ invocation: 'tremor', count: 2 }]);
    // And nothing more happens after the tick it is cast on.
    expect(ofType(runTicks(sim, 40), 'structureDamaged')).toEqual([]);
  });

  it("takes a share of what a building has left, and of a wall's full strength", () => {
    const sim = createSim(setup());
    const [, quarry, wall, spire] = stateOf(sim).structures;
    quarry!.hp = 100;
    spire!.hp = 1;
    wall!.hp = share(WALL, WALL_SHARE);
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(quarry!).toMatchObject({ hp: 100 - share(100), state: 'active' });
    // So little is left of the spire that its share is not a whole hit point.
    expect(spire!).toMatchObject({ hp: 1, state: 'active' });
    expect(ofType(events, 'structureDamaged').map((event) => event.structure)).toEqual([2, 3]);
    // A wall has only its share of its full strength left, and cracks.
    expect(wall!.state).toBe('destroyed');
    expect(ofType(events, 'structureDestroyed')).toMatchObject([{ structure: 3 }]);
  });

  it('cracks a wall through with a second one', () => {
    const sim = createSim(setup());
    const wall = stateOf(sim).structures[2]!;
    sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(wall.state).toBe('active');
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(wall.state).toBe('destroyed');
    expect(ofType(events, 'structureDestroyed')).toMatchObject([{ structure: 3 }]);
  });

  it('reaches a structure whose footprint its circle touches, and no farther', () => {
    // The wall's west side is the line x = 24.
    const touching = createSim(setup());
    touching.step([from(0, cast('tremor', 24_000 - RADIUS, 20_500))]);
    expect(stateOf(touching).structures[2]!.hp).toBe(WALL - share(WALL, WALL_SHARE));

    const short = createSim(setup());
    short.step([from(0, cast('tremor', 23_950 - RADIUS, 20_500))]);
    expect(stateOf(short).structures[2]!.hp).toBe(WALL);
  });

  it('does not harm what lies hidden, what a Ward holds, or what is a ruin', () => {
    const sim = createSim(
      setup({}, [at('ambushCoil', 20, 17), at('launchPlate', 25, 23), at('boltTurret', 23, 24)]),
    );
    const structures = stateOf(sim).structures;
    const coil = structures.find((structure) => structure.type === 'ambushCoil')!;
    const plate = structures.find((structure) => structure.type === 'launchPlate')!;
    const turret = structures.find((structure) => structure.type === 'boltTurret')!;
    const wall = structures[2]!;
    turret.wardedUntilTick = 1000;
    wall.state = 'destroyed';
    wall.hp = 0;
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(ofType(events, 'structureDamaged').map((event) => event.structure)).toEqual([2, 4]);
    expect(coil.hp).toBe(coil.maxHp);
    expect(coil.hidden).toBe(true);
    expect(plate.state).toBe('active');
    expect(turret.hp).toBe(turret.maxHp);

    // A coil that has woken is a structure like any other.
    coil.hidden = false;
    turret.wardedUntilTick = 0;
    const again = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(ofType(again, 'structureDamaged').map((event) => event.structure)).toEqual([
      2,
      4,
      coil.id,
      turret.id,
    ]);
    expect(coil.hp).toBe(coil.maxHp - share(coil.maxHp));
  });

  it('harms no troops of either side', () => {
    const sim = createSim(setup());
    const raider = held(sim, 'cragback', 23_500, 23_500);
    const guard = unitOf(sim, 1, 1, 'vaulter', 23_500, 22_500);
    guard.stunnedUntilTick = 100_000;
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(ofType(events, 'unitDamaged')).toEqual([]);
    expect(ofType(events, 'unitKnockedBack')).toEqual([]);
    expect([raider.hp, guard.hp]).toEqual([raider.maxHp, guard.maxHp]);
  });

  it('shakes only the island it is cast on', () => {
    // The raider has a quarry at home on the same tiles.
    const sim = createSim(setup({ layout: [at('starheart', 30, 30), at('quarry', 20, 20)] }));
    const home = stateOf(sim).structures.filter((structure) => structure.island === 0);
    const events = sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    expect(ofType(events, 'structureDamaged').every((event) => event.island === 1)).toBe(true);
    expect(ofType(events, 'structureDamaged')).toHaveLength(3);
    expect(home.map((structure) => structure.hp)).toEqual(home.map((structure) => structure.maxHp));
  });

  it('takes a larger share at a researched level', () => {
    const upgrade = {
      params: { sharePermille: 333 },
      researchCost: { aether: 100 },
      researchMs: 10_000,
    };
    // A third, near enough, of 360 hit points: 119 and a bit, and the bit is dropped.
    expect((QUARRY * 333) % 1000).toBeGreaterThan(500);
    const data = dataWith({ invocations: { tremor: { upgrades: [upgrade] } } });
    const sim = createSim(setup({ research: [{ subject: 'tremor', level: 2 }] }), data);
    sim.step([from(0, cast('tremor', 22_000, 22_000))]);
    const [, quarry, wall] = stateOf(sim).structures;
    expect(quarry!.hp).toBe(QUARRY - share(QUARRY, 333));
    // The wall's share is not named at that level.
    expect(wall!.hp).toBe(WALL - share(WALL, WALL_SHARE));
  });

  it('never brings a building down by itself, not even the Starheart', () => {
    const sim = createSim(setup());
    const heart = stateOf(sim).structures[0]!;
    let left = heart.maxHp;
    for (let i = 0; i < 3; i++) {
      const events = sim.step([from(0, cast('tremor', 32_000, 32_000))]);
      const amount = share(left);
      left -= amount;
      expect(ofType(events, 'structureDamaged')).toMatchObject([
        { structure: 1, amount, hp: left },
      ]);
    }
    // Three of them take most of it, and leave it standing for the troops.
    expect(left).toBeLessThan(heart.maxHp / 4);
    expect(heart).toMatchObject({ hp: left, state: 'active' });
    expect(sim.world.players[0]!.invocations).toEqual([{ invocation: 'tremor', count: 0 }]);
  });

  it('is refused below Ascension IV', () => {
    expect(createSim(setup()).check(from(0, cast('tremor', 22_000, 22_000)))).toBeNull();
    expect(createSim(setup({ tier: 3 })).check(from(0, cast('tremor', 22_000, 22_000)))).toBe(
      'locked',
    );
  });
});
