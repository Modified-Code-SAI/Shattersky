/**
 * The Invocations that change where troops can go and who sees them: Veil, a
 * zone that hides the side that cast it from every defense; Lightstep, a zone
 * in which its ground troops bound over walls; and Gust, a wind that is aimed
 * and throws whatever stands in it along.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type SimEvent,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf } from './bodies.ts';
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

const VEIL = invocation('veil');
const LIGHTSTEP = invocation('lightstep');
const GUST = invocation('gust');

function cast(name: string, x: number, y: number, direction: number | null = null): Command {
  return { type: 'castInvocation', invocation: name, at: spot(x, y), direction };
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

/** The shots a structure fired. */
const shotsOf = (events: readonly SimEvent[], structure: number) =>
  ofType(events, 'projectileFired').filter((event) => event.source === structure);
const windupsOf = (events: readonly SimEvent[], structure: number) =>
  ofType(events, 'structureWindup').filter((event) => event.structure === structure);

describe('Veil', () => {
  const RADIUS = VEIL.radiusMilli!;
  const SPAN = ticksFromMs(VEIL.durationMs!);
  const TURRET = structureDef('boltTurret');
  const WINDUP = ticksFromMs(TURRET.weapon!.windupMs);
  const CRAGBACK = unitDef('cragback').radiusMilli;

  /**
   * Seat 1's island with a Bolt Turret on the tiles (20, 20) to (21, 21), and
   * what else is given. The Starheart is id 1 and the turret 2.
   */
  const setup = (
    raider: Parameters<typeof duel>[0] = {},
    more: StructureSetup[] = [],
  ): MatchSetup =>
    duel(
      {
        tier: 5,
        invocations: [{ invocation: 'veil', count: 2 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      { tier: 5, layout: [at('starheart', 30, 30), at('boltTurret', 20, 20), ...more] },
    );

  it('is a zone of Ascension V that lasts as long as its data says', () => {
    expect(VEIL).toMatchObject({ unlockTier: 5, targeting: 'point' });
    const sim = createSim(setup());
    const events = sim.step([from(0, cast('veil', 21_000, 24_500))]);
    expect(ofType(events, 'invocationCast')).toMatchObject([
      { player: 0, invocation: 'veil', island: 1, at: spot(21_000, 24_500), direction: null },
    ]);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'veil',
        owner: 0,
        island: 1,
        at: spot(21_000, 24_500),
        radius: m(RADIUS),
        direction: null,
        startTick: 1,
        endTick: 1 + SPAN,
      },
    ]);
    expect(createSim(setup({ tier: 4 })).check(from(0, cast('veil', 21_000, 24_500)))).toBe(
      'locked',
    );
  });

  it('hides a raider from a defense for as long as it lasts, and no longer', () => {
    const sim = createSim(setup());
    const turret = stateOf(sim).structures[1]!;
    const raider = held(sim, 'cragback', 21_000, 24_500);
    const events = [
      ...sim.step([from(0, cast('veil', 21_000, 24_500))]),
      ...runTicks(sim, SPAN - 1),
    ];
    // Tick 1 to tick SPAN: the turret does not take aim, wind up or shoot.
    expect(windupsOf(events, turret.id)).toEqual([]);
    expect(shotsOf(events, turret.id)).toEqual([]);
    expect(turret.target).toBeNull();
    expect(raider.hp).toBe(raider.maxHp);

    // The zone is gone on the next tick, and the turret takes aim at once.
    const after = runTicks(sim, WINDUP + 1);
    expect(sim.world.zones).toHaveLength(0);
    expect(windupsOf(after, turret.id)).toMatchObject([{ tick: 1 + SPAN, target: raider.id }]);
    expect(shotsOf(after, turret.id)).toMatchObject([{ tick: 1 + SPAN + WINDUP }]);
  });

  it('hides a raider whose body reaches into the circle, and none beyond it', () => {
    const shots = (beyond: number): number => {
      const sim = createSim(setup());
      held(sim, 'cragback', 21_000, 24_500);
      const far = 24_500 + RADIUS + CRAGBACK + beyond;
      return shotsOf([...sim.step([from(0, cast('veil', 21_000, far))]), ...runTicks(sim, 20)], 2)
        .length;
    };
    // The raider's edge just touches the circle.
    expect(shots(0)).toBe(0);
    // A twentieth of a tile farther off, it is in plain sight.
    expect(shots(50)).toBeGreaterThan(0);
  });

  it('leaves a shot in the air alone, and loses a defense the wind-up it had begun', () => {
    const sim = createSim(setup());
    const raider = held(sim, 'cragback', 21_000, 24_500);
    const turret = stateOf(sim).structures[1]!;
    // Its first bolt leaves at the end of the first wind-up.
    const before = runTicks(sim, 1 + WINDUP);
    expect(shotsOf(before, 2)).toHaveLength(1);
    expect(raider.hp).toBe(raider.maxHp);
    // The raider is veiled while that bolt is on its way. It lands all the same.
    const during = [
      ...sim.step([from(0, cast('veil', 21_000, 24_500))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(shotsOf(during, 2)).toEqual([]);
    expect(turret.target).toBeNull();
    expect(ofType(during, 'unitDamaged')).toHaveLength(1);
    expect(raider.hp).toBe(raider.maxHp - TURRET.levels[0]!.damage!);

    // In sight again, the turret begins a wind-up on the next tick.
    const seen = sim.step([]);
    expect(windupsOf(seen, 2)).toHaveLength(1);
    expect(turret.strikeTick).toBe(stateOf(sim).tick + WINDUP);
    // A second Veil in the middle of that wind-up, and the shot never leaves.
    const again = [
      ...sim.step([from(0, cast('veil', 21_000, 24_500))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(turret.strikeTick).toBeNull();
    expect(shotsOf(again, 2)).toEqual([]);
    expect(raider.hp).toBe(raider.maxHp - TURRET.levels[0]!.damage!);
  });

  it('is the only zone that hides: a Lightstep over a raider does not', () => {
    const sim = createSim(setup({ invocations: [{ invocation: 'lightstep', count: 1 }] }));
    held(sim, 'cragback', 21_000, 24_500);
    const events = [
      ...sim.step([from(0, cast('lightstep', 21_000, 24_500))]),
      ...runTicks(sim, 20),
    ];
    expect(sim.world.zones).toHaveLength(1);
    expect(shotsOf(events, 2).length).toBeGreaterThan(0);
  });

  it('hides the side that cast it, and not the other', () => {
    const sim = createSim(setup());
    held(sim, 'cragback', 21_000, 24_500);
    sim.step([from(0, cast('veil', 21_000, 24_500))]);
    // The same zone, as if the island's own Warden had laid it.
    stateOf(sim).zones[0]!.owner = 1;
    expect(shotsOf(runTicks(sim, 20), 2).length).toBeGreaterThan(0);
  });

  it('hides only on the island it is cast on', () => {
    // The raider has a turret at home on the same tiles, and a foe beside it.
    const sim = createSim(setup({ layout: [at('starheart', 30, 30), at('boltTurret', 20, 20)] }));
    const home = stateOf(sim).structures.find(
      (structure) => structure.island === 0 && structure.type === 'boltTurret',
    )!;
    const foe = unitOf(sim, 1, 0, 'cragback', 21_000, 24_500);
    foe.stunnedUntilTick = 100_000;
    const events = [...sim.step([from(0, cast('veil', 21_000, 24_500))]), ...runTicks(sim, 30)];
    expect(shotsOf(events, home.id).length).toBeGreaterThan(2);
  });

  it('lets a raider go by a defense that lies in wait without waking it', () => {
    const sim = createSim(setup({}, [at('ambushCoil', 12, 20)]));
    const coil = stateOf(sim).structures[2]!;
    expect(coil.type).toBe('ambushCoil');
    // Two tiles from the coil's side: near enough to wake it.
    held(sim, 'cragback', 13_000, 24_000);
    const events = [
      ...sim.step([from(0, cast('veil', 13_000, 24_000))]),
      ...runTicks(sim, SPAN - 1),
    ];
    expect(coil.hidden).toBe(true);
    expect(ofType(events, 'structureWoke')).toEqual([]);
    expect(ofType(sim.step([]), 'structureWoke')).toMatchObject([{ structure: coil.id }]);
    expect(coil.hidden).toBe(false);
  });

  it('keeps lightning from leaping to a raider under it', () => {
    const links = (veil: boolean) => {
      const sim = createSim(setup({}, [at('ambushCoil', 12, 20)]));
      // The first stands in the open, two tiles from the coil's side. The
      // second is within a leap of the first.
      const first = held(sim, 'cragback', 13_000, 24_000);
      const second = held(sim, 'cragback', 15_200, 24_000);
      // A Veil that reaches the second and not the first.
      const events = [
        ...sim.step(veil ? [from(0, cast('veil', 18_500, 24_000))] : []),
        ...runTicks(sim, 60),
      ];
      const strokes = ofType(events, 'chainStruck');
      expect(strokes.length).toBeGreaterThan(0);
      expect(strokes.every((stroke) => stroke.links[0]!.unit === first.id)).toBe(true);
      return { struck: new Set(strokes.flatMap((s) => s.links.map((link) => link.unit))), second };
    };
    const open = links(false);
    expect(open.struck.has(open.second.id)).toBe(true);
    const veiled = links(true);
    expect(veiled.struck.has(veiled.second.id)).toBe(false);
    expect(veiled.second.hp).toBe(veiled.second.maxHp);
  });

  it('does not shelter from a blast that was aimed at another raider', () => {
    // A Cometcaster on the tiles (20, 20) to (22, 22), which lobs boulders that burst.
    const blasted = (alone: boolean) => {
      const sim = createSim(
        duel(
          {
            tier: 5,
            invocations: [{ invocation: 'veil', count: 1 }],
            squads: [{ unitType: 'kindling', count: 1 }],
          },
          { tier: 5, layout: [at('starheart', 30, 30), at('cometcaster', 20, 20)] },
        ),
      );
      // One raider in the open, five tiles north of it, unless the other is alone.
      const open = alone ? undefined : held(sim, 'cragback', 21_500, 28_000);
      // And one beside it, under a Veil that does not reach the first: the
      // Veil's edge falls between them, however wide the Veil is.
      const hidden = held(sim, 'cragback', 22_700, 28_000);
      const veilX = 22_700 + RADIUS + CRAGBACK - 600;
      const events = [
        ...sim.step([from(0, cast('veil', veilX, 28_000))]),
        ...runTicks(sim, SPAN - 1),
      ];
      return { events, open, hidden };
    };
    const both = blasted(false);
    expect(shotsOf(both.events, 2).length).toBeGreaterThan(0);
    expect(both.open!.hp).toBeLessThan(both.open!.maxHp);
    expect(both.hidden.hp).toBeLessThan(both.hidden.maxHp);
    // Alone under its Veil, nothing is lobbed at it.
    const alone = blasted(true);
    expect(shotsOf(alone.events, 2)).toEqual([]);
    expect(alone.hidden.hp).toBe(alone.hidden.maxHp);
  });
});

describe('Lightstep', () => {
  const RADIUS = LIGHTSTEP.radiusMilli!;
  const SPAN = ticksFromMs(LIGHTSTEP.durationMs!);
  const LEAP = ticksFromMs(LIGHTSTEP.params.leapMs!);
  const KINDLING = unitDef('kindling').radiusMilli;

  /**
   * Seat 1's island with a quarry (id 1) on the tiles (20, 20) to (22, 22),
   * inside a ring of walls on the rows and columns 18 and 24. A raider that
   * comes from the south on the column 21 meets the wall on the tile (21, 18):
   * it would set off from the middle of (21, 17) and come down on (21, 19).
   */
  const YARD = [at('quarry', 20, 20), ...ring('wall', 19, 19, 23, 23)];
  const setup = (raider: Parameters<typeof duel>[0] = {}): MatchSetup =>
    duel(
      {
        tier: 3,
        invocations: [{ invocation: 'lightstep', count: 2 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      { tier: 5, layout: YARD },
    );
  const crossingsOf = (events: readonly SimEvent[], unit: SimUnit) =>
    ofType(events, 'unitCrossedWall').filter((event) => event.unit === unit.id);
  /** The harm done to the walls of an island. */
  const wallBlows = (sim: Simulation, events: readonly SimEvent[], island = 1) => {
    const walls = new Set(
      stateOf(sim)
        .structures.filter((each) => each.island === island && each.type === 'wall')
        .map((each) => each.id),
    );
    return ofType(events, 'structureDamaged').filter((event) => walls.has(event.structure));
  };
  /** A raider walks up from the south for five seconds, with a Lightstep cast at (x, y) or none. */
  const walk = (
    type: string,
    zone: readonly [number, number] | null,
    data: GameData = GAME_DATA,
    raider: Parameters<typeof duel>[0] = {},
  ) => {
    const sim = createSim(setup(raider), data);
    const unit = raiderIn(sim, type, 21_500, 14_500);
    const events = [
      ...sim.step(zone === null ? [] : [from(0, cast('lightstep', zone[0], zone[1]))]),
      ...runTicks(sim, 100),
    ];
    return { sim, unit, events };
  };

  it('is a zone of Ascension III that lasts ten seconds', () => {
    expect(LIGHTSTEP).toMatchObject({ unlockTier: 3, targeting: 'point', durationMs: 10_000 });
    expect(LEAP).toBeGreaterThan(1);
    const sim = createSim(setup());
    sim.step([from(0, cast('lightstep', 21_500, 17_500))]);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'lightstep',
        owner: 0,
        island: 1,
        at: spot(21_500, 17_500),
        radius: m(RADIUS),
        startTick: 1,
        endTick: 1 + SPAN,
      },
    ]);
    expect(createSim(setup({ tier: 2 })).check(from(0, cast('lightstep', 21_500, 17_500)))).toBe(
      'locked',
    );
  });

  it('carries a raider on the ground over the wall in its way, and leaves the wall whole', () => {
    // With no Lightstep the Kindling hacks at the wall.
    const plain = walk('kindling', null);
    expect(crossingsOf(plain.events, plain.unit)).toEqual([]);
    expect(wallBlows(plain.sim, plain.events).length).toBeGreaterThan(0);

    // In one it bounds over, from the tile before the wall to the tile beyond.
    const light = walk('kindling', [21_500, 17_500]);
    const crossings = crossingsOf(light.events, light.unit);
    expect(crossings).toMatchObject([
      { unitType: 'kindling', island: 1, way: 'leap', to: spot(21_500, 19_500) },
    ]);
    const crossed = crossings[0]!;
    expect(Math.abs(crossed.from.x - m(21_500))).toBeLessThanOrEqual(m(300));
    expect(Math.abs(crossed.from.y - m(17_500))).toBeLessThanOrEqual(m(300));
    expect(crossed.landTick).toBe(crossed.tick + LEAP - 1);
    expect(wallBlows(light.sim, light.events)).toEqual([]);
    // Inside the yard it goes for the quarry.
    expect(ofType(light.events, 'structureDamaged').length).toBeGreaterThan(0);
    expect(light.unit.pos.y).toBeGreaterThan(m(19_000));
  });

  it('bounds for as long as its Warden has researched, and no wall stops it on the way', () => {
    // A short, low bound at level 2: too low to clear a wall by its height alone.
    const upgrade = { params: { leapMs: 600 }, researchCost: { aether: 100 }, researchMs: 10_000 };
    const data = dataWith({ invocations: { lightstep: { upgrades: [upgrade] } } });
    const sim = createSim(setup({ research: [{ subject: 'lightstep', level: 2 }] }), data);
    const kindling = raiderIn(sim, 'kindling', 21_500, 14_500);
    let events = sim.step([from(0, cast('lightstep', 21_500, 17_500))]);
    while (crossingsOf(events, kindling).length === 0) {
      if (stateOf(sim).tick > 100) throw new Error('The Kindling never bounded.');
      events = sim.step([]);
    }
    const crossed = crossingsOf(events, kindling)[0]!;
    expect(crossed.landTick).toBe(crossed.tick + ticksFromMs(600) - 1);
    runTicks(sim, ticksFromMs(600) - 1);
    expect(stateOf(sim).tick).toBe(crossed.landTick);
    // It is down on the far side, to within the rounding of its flight.
    expect(kindling.state).not.toBe('airborne');
    expect(Math.abs(kindling.pos.x - crossed.to.x)).toBeLessThanOrEqual(32);
    expect(Math.abs(kindling.pos.y - crossed.to.y)).toBeLessThanOrEqual(32);

    // At level 1 the same data gives the long bound.
    const first = walk('kindling', [21_500, 17_500], data);
    const slow = crossingsOf(first.events, first.unit)[0]!;
    expect(slow.landTick).toBe(slow.tick + LEAP - 1);
  });

  it('bounds only when the zone covers the spot it comes down on', () => {
    const REACH = RADIUS + KINDLING;
    // The raider's edge just touches inside the circle where it would come down.
    const near = walk('kindling', [21_500, 19_500 - REACH + 1]);
    expect(crossingsOf(near.events, near.unit)).toHaveLength(1);
    // A twentieth of a tile short, and it stays on the ground and hacks at the wall.
    const short = walk('kindling', [21_500, 19_500 - REACH - 50]);
    expect(crossingsOf(short.events, short.unit)).toEqual([]);
    expect(wallBlows(short.sim, short.events).length).toBeGreaterThan(0);
  });

  it('bounds only when the zone covers the raider where it sets off', () => {
    const REACH = RADIUS + KINDLING;
    // A zone to the north that covers the far side, and the near side as far
    // as the last third of the tile before the wall.
    const near = walk('kindling', [21_500, 17_200 + REACH - 50]);
    expect(crossingsOf(near.events, near.unit)).toHaveLength(1);
    // One that ends north of the middle of that tile is never over the raider.
    const short = walk('kindling', [21_500, 17_500 + REACH + 350]);
    expect(crossingsOf(short.events, short.unit)).toEqual([]);
    expect(wallBlows(short.sim, short.events).length).toBeGreaterThan(0);
  });

  it('does not let a raider set off that the zone would drop on the way', () => {
    // A Kindling that stands ready on the tile before the wall when the zone is laid.
    const bounds = (durationMs: number): number[] => {
      const data = dataWith({ invocations: { lightstep: { durationMs } } });
      const sim = createSim(setup(), data);
      const kindling = raiderIn(sim, 'kindling', 21_500, 17_500);
      const events = [
        ...sim.step([from(0, cast('lightstep', 21_500, 17_500))]),
        ...runTicks(sim, 60),
      ];
      return crossingsOf(events, kindling).map((event) => event.tick);
    };
    // In a long one it sets off on some early tick.
    const [first] = bounds(8000);
    expect(first).toBeDefined();
    // A zone that lasts just until it is down again still carries it.
    const enough = (first! - 1 + LEAP) * 50;
    expect(bounds(enough)).toEqual([first]);
    // One tick less, and it does not set off at all.
    expect(bounds(enough - 50)).toEqual([]);
  });

  it('carries the side that cast it, and not the other', () => {
    const sim = createSim(setup());
    const kindling = raiderIn(sim, 'kindling', 21_500, 14_500);
    sim.step([from(0, cast('lightstep', 21_500, 17_500))]);
    stateOf(sim).zones[0]!.owner = 1;
    const events = runTicks(sim, 100);
    expect(crossingsOf(events, kindling)).toEqual([]);
    expect(wallBlows(sim, events).length).toBeGreaterThan(0);
  });

  it('carries only on the island it is cast on', () => {
    // The raider has the same yard at home, and a foe that walks up to it.
    const sim = createSim(setup({ layout: YARD }));
    const foe = unitOf(sim, 1, 0, 'kindling', 21_500, 14_500);
    const events = [
      ...sim.step([from(0, cast('lightstep', 21_500, 17_500))]),
      ...runTicks(sim, 100),
    ];
    expect(crossingsOf(events, foe)).toEqual([]);
    expect(wallBlows(sim, events, 0).length).toBeGreaterThan(0);
  });

  it('changes nothing for a Vaulter, which leaps as it always does', () => {
    // A Lightstep whose bound is short, so that the two can be told apart.
    const data = dataWith({
      invocations: { lightstep: { params: { ...LIGHTSTEP.params, leapMs: 600 } } },
    });
    const own = unitDef('vaulter').traits.find((trait) => trait.kind === 'leapsWalls')!;
    const { unit, events } = walk('vaulter', [21_500, 17_500], data);
    const crossed = crossingsOf(events, unit)[0]!;
    expect(crossed.landTick).toBe(crossed.tick + ticksFromMs(own.leapMs) - 1);
  });

  it('leaves a unit on the ground that walls fall before', () => {
    // A Kindling that walks through walls as a Siege Tortoise does.
    const data = dataWith({ units: { kindling: { traits: [{ kind: 'walksThroughWalls' }] } } });
    const { sim, unit, events } = walk('kindling', [21_500, 17_500], data);
    expect(crossingsOf(events, unit)).toEqual([]);
    // It went through the wall all the same.
    expect(unit.pos.y).toBeGreaterThan(m(19_000));
    expect(
      stateOf(sim).structures.some((each) => each.type === 'wall' && each.state === 'destroyed'),
    ).toBe(true);
  });

  it('is the only zone that carries: a Veil over the wall does not', () => {
    const sim = createSim(setup({ tier: 5, invocations: [{ invocation: 'veil', count: 1 }] }));
    const kindling = raiderIn(sim, 'kindling', 21_500, 14_500);
    const events = [...sim.step([from(0, cast('veil', 21_500, 17_500))]), ...runTicks(sim, 100)];
    expect(sim.world.zones).toHaveLength(1);
    expect(crossingsOf(events, kindling)).toEqual([]);
    expect(wallBlows(sim, events).length).toBeGreaterThan(0);
  });

  it('lets no wall stop a unit thrown in it, and stops one thrown beside it', () => {
    // A Kindling just south of the wall, thrown north too low to clear it.
    const farthest = (zone: readonly [number, number] | null): number => {
      const sim = createSim(setup());
      const kindling = held(sim, 'kindling', 21_500, 17_700);
      if (zone !== null) sim.step([from(0, cast('lightstep', zone[0], zone[1]))]);
      kindling.vel.y = m(250);
      kindling.climb = m(125);
      kindling.state = 'airborne';
      let north: number = kindling.pos.y;
      for (let tick = 0; tick < 12; tick++) {
        sim.step([]);
        north = Math.max(north, kindling.pos.y);
      }
      return north;
    };
    // With no Lightstep the wall stops it dead, as it stops any thrown unit.
    expect(farthest(null)).toBeLessThan(m(18_000));
    // In one it sails over the wall.
    expect(farthest([21_500, 17_500])).toBeGreaterThan(m(18_500));
    // A Lightstep elsewhere on the island is no help.
    expect(farthest([10_000, 10_000])).toBeLessThan(m(18_000));
  });
});

describe('Gust', () => {
  const RADIUS = GUST.radiusMilli!;
  const SPAN = ticksFromMs(GUST.durationMs!);
  const EVERY = ticksFromMs(GUST.params.everyMs!);
  const PUSH = GUST.params.push!;
  const FLARECASTER = unitDef('flarecaster');
  const NORTH = ANGLE_TURN / 4;
  /** How fast a push sends a unit that does not resist it, in thousandths of a tile a second. */
  const speedOf = (mass: number, push = PUSH): number => Math.trunc(push / mass);

  /** Seat 1's island with nothing on it but a Starheart far to the north-east. */
  const setup = (raider: Parameters<typeof duel>[0] = {}): MatchSetup =>
    duel(
      {
        tier: 5,
        invocations: [{ invocation: 'gust', count: 2 }],
        squads: [{ unitType: 'kindling', count: 1 }],
        ...raider,
      },
      { tier: 5, layout: [at('starheart', 30, 30)] },
    );
  const throwsOf = (events: readonly SimEvent[], unit: SimUnit) =>
    ofType(events, 'unitKnockedBack').filter((event) => event.unit === unit.id);

  it('is a wind of Ascension V that is aimed and blows for five seconds', () => {
    expect(GUST).toMatchObject({ unlockTier: 5, targeting: 'direction', durationMs: 5000 });
    expect(EVERY).toBeGreaterThan(1);
    // It moves a Flarecaster, and a Colossus is too heavy for it.
    const least = GAME_DATA.rules.physics.knockbackMinMilliPerSec;
    expect(speedOf(FLARECASTER.mass)).toBeGreaterThan(least);
    expect(speedOf(unitDef('colossus').mass)).toBeLessThan(least);

    const sim = createSim(setup());
    const events = sim.step([from(0, cast('gust', 20_000, 15_000, NORTH))]);
    expect(ofType(events, 'invocationCast')).toMatchObject([
      { player: 0, invocation: 'gust', island: 1, at: spot(20_000, 15_000), direction: NORTH },
    ]);
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'gust',
        owner: 0,
        island: 1,
        at: spot(20_000, 15_000),
        radius: m(RADIUS),
        direction: NORTH,
        startTick: 1,
        endTick: 1 + SPAN,
      },
    ]);
    // It has to be aimed, and it is for Ascension V.
    expect(createSim(setup()).check(from(0, cast('gust', 20_000, 15_000)))).toBe('malformed');
    expect(createSim(setup({ tier: 4 })).check(from(0, cast('gust', 20_000, 15_000, 0)))).toBe(
      'locked',
    );
  });

  it('throws a unit in it the way it blows, on the tick it is cast and every beat after', () => {
    const data = dataWith({ invocations: { gust: { radiusMilli: 12_000 } } });
    const sim = createSim(setup(), data);
    // West of the middle inside a wide wind so ten throws east keep it inside.
    const unit = held(sim, 'flarecaster', 14_000, 15_000);
    const events = [...sim.step([from(0, cast('gust', 20_000, 15_000, 0))]), ...runTicks(sim, 120)];
    const throws = throwsOf(events, unit);
    const beats = Array.from({ length: SPAN / EVERY }, (_, beat) => 1 + beat * EVERY);
    expect(throws.map((event) => event.tick)).toEqual(beats);
    expect(new Set(throws.map((event) => event.direction))).toEqual(new Set([0]));
    expect(new Set(throws.map((event) => event.speed))).toEqual(
      new Set([m(speedOf(FLARECASTER.mass))]),
    );
    // It has gone east, and neither north nor south.
    expect(unit.pos.x).toBeGreaterThan(m(20_000));
    expect(unit.pos.y).toBe(m(15_000));
    expect(unit.hp).toBe(unit.maxHp);
  });

  it('blows the way it was aimed', () => {
    const sim = createSim(setup());
    const unit = held(sim, 'flarecaster', 20_000, 13_000);
    const events = [
      ...sim.step([from(0, cast('gust', 20_000, 15_000, NORTH))]),
      ...runTicks(sim, 30),
    ];
    expect(new Set(throwsOf(events, unit).map((event) => event.direction))).toEqual(
      new Set([NORTH]),
    );
    expect(unit.pos.y).toBeGreaterThan(m(13_500));
    expect(Math.abs(unit.pos.x - m(20_000))).toBeLessThanOrEqual(64);
  });

  it('throws both sides, on the ground and in the air, and leaves the heavy where they stand', () => {
    const sim = createSim(setup());
    const raider = held(sim, 'flarecaster', 19_000, 15_000);
    const flyer = held(sim, 'mendwing', 20_000, 16_500);
    const guard = unitOf(sim, 1, 1, 'kindling', 21_000, 14_000);
    guard.stunnedUntilTick = 100_000;
    const heavy = held(sim, 'cragback', 20_000, 13_500);
    const events = sim.step([from(0, cast('gust', 20_000, 15_000, 0))]);
    expect(throwsOf(events, raider)).toHaveLength(1);
    expect(throwsOf(events, flyer)).toMatchObject([
      { speed: m(speedOf(unitDef('mendwing').mass)) },
    ]);
    expect(throwsOf(events, guard)).toMatchObject([
      { speed: m(speedOf(unitDef('kindling').mass)) },
    ]);
    expect(throwsOf(events, heavy)).toEqual([]);
  });

  it('throws a unit whose body reaches into the circle, and none beyond it', () => {
    const thrown = (beyond: number): number => {
      const sim = createSim(setup());
      // A Kindling, whose width is a round number of the simulation's parts of a tile.
      const far = 20_000 - RADIUS - unitDef('kindling').radiusMilli - beyond;
      const unit = held(sim, 'kindling', far, 15_000);
      return throwsOf(sim.step([from(0, cast('gust', 20_000, 15_000, 0))]), unit).length;
    };
    expect(thrown(0)).toBe(1);
    expect(thrown(50)).toBe(0);
  });

  it('blows only on the island it is cast on', () => {
    const sim = createSim(setup({ layout: [at('starheart', 30, 30)] }));
    const foe = unitOf(sim, 1, 0, 'flarecaster', 20_000, 15_000);
    foe.stunnedUntilTick = 100_000;
    const events = [...sim.step([from(0, cast('gust', 20_000, 15_000, 0))]), ...runTicks(sim, 30)];
    expect(throwsOf(events, foe)).toEqual([]);
  });

  it('blows as hard and as often as its Warden has researched', () => {
    const upgrade = {
      params: { push: PUSH * 2, everyMs: 250 },
      researchCost: { aether: 100 },
      researchMs: 10_000,
    };
    const data = dataWith({ invocations: { gust: { upgrades: [upgrade] } } });
    const sim = createSim(setup({ research: [{ subject: 'gust', level: 2 }] }), data);
    const unit = held(sim, 'flarecaster', 18_000, 15_000);
    const events = [...sim.step([from(0, cast('gust', 20_000, 15_000, 0))]), ...runTicks(sim, 9)];
    const throws = throwsOf(events, unit);
    expect(throws.map((event) => event.tick)).toEqual([1, 1 + ticksFromMs(250)]);
    expect(throws[0]!.speed).toBe(m(speedOf(FLARECASTER.mass, PUSH * 2)));
  });
});
