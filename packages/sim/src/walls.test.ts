/**
 * The units that have their own way with walls: the Tuskram, whose blows grow
 * with its run-up, the Vaulter, which leaps over walls, and the Phasewalker,
 * which blinks through them.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Fixed,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { blowDamage, bodyOf, moverOf, newUnit, restHeightOf } from './bodies.ts';
import { knockBack } from './combat.ts';
import type { Ctx } from './context.ts';
import {
  clearLeap,
  clearLine,
  findCrossing,
  findRoute,
  gridOf,
  tileAt,
  travelMs,
  type Goal,
} from './nav.ts';
import { advancePhysics } from './physics.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import {
  at,
  ctxFor,
  dataWith,
  from,
  gather,
  land,
  ofType,
  raidSetup,
  raiderAt,
  raiderIn,
  ring,
  runRaid,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const tiles = (value: number): Fixed => fixedFromMilli(Math.round(value * 1000));

const WALL = GAME_DATA.structures.find((def) => def.id === 'wall')!;
const VAULTER = GAME_DATA.units.find((def) => def.id === 'vaulter')!;
const PHASEWALKER = GAME_DATA.units.find((def) => def.id === 'phasewalker')!;
const TUSKRAM = GAME_DATA.units.find((def) => def.id === 'tuskram')!;

/** How long the Vaulter's leap and the Phasewalker's blink take, in ticks. */
const LEAP_TICKS = ticksFromMs(
  VAULTER.traits.find((trait) => trait.kind === 'leapsWalls')?.leapMs ?? 0,
);
const BLINK_TICKS = ticksFromMs(
  PHASEWALKER.traits.find((trait) => trait.kind === 'blinksThroughWalls')?.blinkMs ?? 0,
);

/** Walls that no blow in a test brings down, so that every blow can be counted. */
const TOUGH_WALLS = dataWith({
  structures: { wall: { levels: [{ ...WALL.levels[0]!, hp: 1_000_000 }] } },
});

/**
 * A quarry (id 1) on tiles 20 to 22, a ring of open ground one tile wide
 * round it, and a ring of walls round that: the walls are on the rows and
 * columns 18 and 24.
 */
const WALLED = [at('quarry', 20, 20), ...ring('wall', 19, 19, 23, 23)];
/** The same with a second ring of walls right outside the first, on 17 and 25. */
const TWICE_WALLED = [...WALLED, ...ring('wall', 18, 18, 24, 24)];

/**
 * Walls that shut in the tile (20, 18). With a building of two tiles by two
 * at (18, 17), the quickest way in from the tile (19, 16) is over the walls at
 * (20, 16) and (20, 17), round a corner: a straight line between the two ends
 * passes over that building's tile (19, 17).
 */
const CORNERED = [
  [20, 16],
  [20, 17],
  [21, 17],
  [22, 17],
  [21, 18],
  [22, 18],
  [19, 19],
  [20, 19],
  [21, 19],
  [20, 20],
].map(([tx, ty]) => at('wall', tx!, ty!));

/** The route goal "within reach of the quarry" of `WALLED`. */
const QUARRY: Goal = {
  kind: 'structure',
  key: 's1',
  id: 1,
  rect: { x0: tiles(20), y0: tiles(20), x1: tiles(23), y1: tiles(23) },
};

/** A Vaulter of the island's own side, put straight into a running raid. */
function guardIn(sim: Simulation, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  const guard = newUnit(state, {
    kind: 'defender',
    type: 'vaulter',
    level: 1,
    owner: 1,
    island: 1,
    squad: 0,
    x: tiles(x),
    y: tiles(y),
    height: restHeightOf(VAULTER),
    facing: 0,
    hp: VAULTER.levels[0]!.hp,
  });
  state.units.push(guard);
  return guard;
}

/** The Tuskram's plain blow, before any run-up and before its bonus against walls. */
const BLOW = TUSKRAM.levels[0]!.damage;

/** What a blow of the Tuskram does to a wall: its damage, and its bonus against walls. */
function onWall(damage: number): number {
  const bonus = TUSKRAM.attack?.bonusAgainst?.find((entry) => entry.category === 'wall');
  return Math.trunc((damage * (bonus?.permille ?? 1000)) / 1000);
}

/** The damage each blow did to a structure, in order. */
function blows(events: readonly SimEvent[], structure: number): number[] {
  return ofType(events, 'structureDamaged')
    .filter((event) => event.structure === structure)
    .map((event) => event.amount);
}

/** The walls of a raid that have taken any harm. */
function harmedWalls(sim: Simulation): number {
  return sim.world.structures.filter(
    (structure) => structure.type === 'wall' && structure.hp < WALL.levels[0]!.hp,
  ).length;
}

/** Steps a raid until an event of this type comes, and returns the first. */
function stepUntil<T extends SimEvent['type']>(
  sim: Simulation,
  type: T,
  limit = 600,
): Extract<SimEvent, { readonly type: T }> {
  for (let i = 0; i < limit; i++) {
    const found = ofType(sim.step([]), type)[0];
    if (found !== undefined) return found;
  }
  throw new Error(`no ${type} within ${limit} ticks`);
}

describe("the Tuskram's charge", () => {
  it('adds a quarter to a blow for each tile of run-up, up to three times the blow', () => {
    const ctx = ctxFor(raidSetup([]));
    const ram = raiderAt(ctx, 'tuskram', 20_000, 20_000);
    const body = bodyOf(ctx, ram)!;
    // The tiles run, and the thousandths of the blow that the run adds.
    const cases = [
      [0, 0],
      [0.5, 125],
      [1, 250],
      [2, 500],
      [4, 1000],
      [8, 2000],
      [30, 2000],
    ] as const;
    for (const [run, added] of cases) {
      ram.run = tiles(run);
      const damage = BLOW + Math.trunc((BLOW * added) / 1000);
      expect(blowDamage(ram, body), `after ${run} tiles`).toBe(damage);
      // The blow spends the run.
      expect(ram.run).toBe(0);
    }
  });

  it('leaves the blows of every other unit as they are', () => {
    const ctx = ctxFor(raidSetup([]));
    const kindling = raiderAt(ctx, 'kindling', 20_000, 20_000);
    const body = bodyOf(ctx, kindling)!;
    kindling.run = tiles(8);
    expect(blowDamage(kindling, body)).toBe(
      GAME_DATA.units.find((def) => def.id === 'kindling')!.levels[0]!.damage,
    );
  });

  it('hits a wall it starts beside with its plain blow, every time', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    // 0.6 of a tile from the wall, which is within its reach.
    const ram = raiderIn(sim, 'tuskram', 21_500, 31_600);
    const events = runTicks(sim, 70);
    expect(blows(events, 2).slice(0, 3)).toEqual([onWall(BLOW), onWall(BLOW), onWall(BLOW)]);
    expect(onWall(BLOW)).toBeGreaterThan(BLOW);
    expect(ram.pos).toEqual(spot(21_500, 31_600));
  });

  it('hits three times as hard after a long run, and then starts again from nothing', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    raiderIn(sim, 'tuskram', 21_500, 42_000);
    const events = runTicks(sim, 160);
    // The second blow has no run behind it: it stood at the wall.
    expect(blows(events, 2).slice(0, 3)).toEqual([onWall(3 * BLOW), onWall(BLOW), onWall(BLOW)]);
    expect(onWall(3 * BLOW)).toBe(3 * onWall(BLOW));
  });

  it('hits twice as hard after a run of four tiles', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    // Its reach is 0.75 of a tile, so it stops running that far from the wall.
    raiderIn(sim, 'tuskram', 21_500, 35_750);
    const first = blows(runTicks(sim, 80), 2)[0]!;
    // Four tiles, give or take the last step.
    expect(first).toBeGreaterThanOrEqual(onWall(2 * BLOW));
    expect(first).toBeLessThanOrEqual(onWall(2 * BLOW + Math.ceil(BLOW / 15)));
  });

  it('counts the ground it runs, and no more than its blow can use', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    const ram = raiderIn(sim, 'tuskram', 21_500, 42_000);
    const kindling = raiderIn(sim, 'kindling', 25_500, 42_000);
    runTicks(sim, 20);
    // A second at 3.4 tiles a second, and it went that far.
    expect(ram.run).toBeGreaterThan(tiles(3.39));
    expect(ram.run).toBeLessThanOrEqual(tiles(3.4));
    expect(tiles(42) - ram.pos.y).toBeGreaterThan(tiles(3.38));
    expect(tiles(42) - ram.pos.y).toBeLessThanOrEqual(ram.run);
    runTicks(sim, 40);
    // Eight tiles is all its blow can use.
    expect(ram.run).toBe(tiles(8));
    // A unit whose blows do not grow counts nothing.
    expect(kindling.pos.y).toBeLessThan(tiles(41));
    expect(kindling.run).toBe(0);
  });

  it('loses its run-up when it is stunned', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    const ram = raiderIn(sim, 'tuskram', 21_500, 42_000);
    runTicks(sim, 20);
    expect(ram.run).toBeGreaterThan(tiles(3));
    ram.stunnedUntilTick = sim.world.tick + 3;
    runTicks(sim, 1);
    expect(ram).toMatchObject({ state: 'stunned', run: 0 });
  });

  it('loses its run-up when it is thrown', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 10), at('wall', 21, 30)]), TOUGH_WALLS);
    const ram = raiderIn(sim, 'tuskram', 21_500, 42_000);
    runTicks(sim, 20);
    const state = stateOf(sim);
    const ctx = { ...ctxFor(raidSetup([])), state } as Ctx;
    // A push hard enough to lift even a Tuskram.
    knockBack(ctx, ram, bodyOf(ctx, ram)!, 3_000_000, 0);
    expect(ram.state).toBe('airborne');
    runTicks(sim, 1);
    expect(ram.run).toBe(0);
  });
});

describe("the Vaulter's leap", () => {
  it('takes it over a wall that is left standing', () => {
    const sim = createSim(raidSetup(WALLED));
    const vaulter = raiderIn(sim, 'vaulter', 21_500, 14_500);
    const leapt = stepUntil(sim, 'unitCrossedWall');
    const tick = sim.world.tick;
    expect(leapt).toMatchObject({
      tick,
      unit: vaulter.id,
      unitType: 'vaulter',
      island: 1,
      way: 'leap',
      to: spot(21_500, 19_500),
      landTick: tick + LEAP_TICKS - 1,
    });
    // It set off from the last open tile before the wall, facing the way it goes.
    expect(leapt.from.y).toBeGreaterThan(tiles(17));
    expect(leapt.from.y).toBeLessThan(tiles(18));
    expect(Math.abs(leapt.from.x - tiles(21.5))).toBeLessThan(tiles(0.3));

    // In the air until the tick the event names, and above the wall while over it.
    let highest = 0;
    while (sim.world.tick < leapt.landTick - 1) {
      expect(vaulter.state).toBe('airborne');
      expect(vaulter.height).toBeGreaterThan(0);
      if (vaulter.pos.y > tiles(18) && vaulter.pos.y < tiles(19)) {
        expect(vaulter.height).toBeGreaterThan(fixedFromMilli(WALL.heightMilli));
      }
      highest = Math.max(highest, vaulter.height);
      expect(ofType(sim.step([]), 'unitKnockedBack')).toEqual([]);
    }
    expect(highest).toBeGreaterThan(tiles(2.4));
    expect(vaulter.state).toBe('airborne');
    sim.step([]);
    expect(sim.world.tick).toBe(leapt.landTick);
    expect(vaulter).toMatchObject({ state: 'idle', height: 0, climb: 0, vel: { x: 0, y: 0 } });
    // Down where the event said, to within a hair.
    expect(Math.abs(vaulter.pos.x - leapt.to.x)).toBeLessThan(LEAP_TICKS);
    expect(Math.abs(vaulter.pos.y - leapt.to.y)).toBeLessThan(LEAP_TICKS);
    expect(harmedWalls(sim)).toBe(0);
  });

  it('wins a raid on a walled stronghold without a wall coming to harm', () => {
    const sim = createSim(raidSetup(WALLED, [{ unitType: 'vaulter', count: 1 }]));
    const events = runRaid(sim, [from(0, land('vaulter', 21_500, 3_000))]);
    expect(ofType(events, 'unitCrossedWall')).toHaveLength(1);
    expect(ofType(events, 'structureDestroyed').map((event) => event.structureType)).toEqual([
      'quarry',
    ]);
    expect(harmedWalls(sim)).toBe(0);
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
  });

  it('clears two walls in a row in one leap', () => {
    const sim = createSim(raidSetup(TWICE_WALLED));
    const vaulter = raiderIn(sim, 'vaulter', 21_500, 13_500);
    const leapt = stepUntil(sim, 'unitCrossedWall');
    expect(leapt.from.y).toBeGreaterThan(tiles(16));
    expect(leapt.from.y).toBeLessThan(tiles(17));
    expect(leapt).toMatchObject({
      to: spot(21_500, 19_500),
      landTick: leapt.tick + LEAP_TICKS - 1,
    });
    const events = runTicks(sim, LEAP_TICKS + 40);
    expect(ofType(events, 'unitCrossedWall')).toEqual([]);
    expect(vaulter.pos.y).toBeGreaterThan(tiles(19));
    expect(blows(events, 1).length).toBeGreaterThan(0);
    expect(harmedWalls(sim)).toBe(0);
  });

  it('leaps a gate as it leaps a wall', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('gate', 19, 19, 23, 23)]));
    raiderIn(sim, 'vaulter', 21_500, 14_500);
    expect(stepUntil(sim, 'unitCrossedWall')).toMatchObject({ way: 'leap' });
  });

  it('breaks a wall when there is no open ground to come down on', () => {
    // The walls stand right against the quarry.
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    raiderIn(sim, 'vaulter', 21_500, 14_500);
    const events = runTicks(sim, 400);
    expect(ofType(events, 'unitCrossedWall')).toEqual([]);
    const fallen = ofType(events, 'structureDestroyed');
    expect(fallen[0]).toMatchObject({ structureType: 'wall', tile: { ty: 19 } });
  });

  it('goes round to leap in where it can, sooner than break a wall that is against its target', () => {
    // Two walls thick to the north, the inner one right against the quarry.
    const inner = [19, 20, 21, 22, 23].map((tx) => at('wall', tx, 19));
    const sim = createSim(raidSetup([...WALLED, ...inner]));
    const vaulter = raiderIn(sim, 'vaulter', 21_500, 14_500);
    const leapt = stepUntil(sim, 'unitCrossedWall');
    // Over the west or the east wall, onto the open ground beside the quarry.
    expect(leapt.to.y).toBeGreaterThan(tiles(20));
    expect([tiles(19.5), tiles(23.5)]).toContain(leapt.to.x);
    const events = runTicks(sim, LEAP_TICKS + 40);
    expect(blows(events, 1).length).toBeGreaterThan(0);
    expect(vaulter.hp).toBeGreaterThan(0);
    expect(harmedWalls(sim)).toBe(0);
  });

  it('walks round when that is quicker than the leap', () => {
    const wall = [19, 20, 21, 22, 23].map((tx) => at('wall', tx, 17));
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...wall]));
    // At the end of the wall: two steps round it.
    const vaulter = raiderIn(sim, 'vaulter', 24_500, 16_500);
    const events = runTicks(sim, 120);
    expect(ofType(events, 'unitCrossedWall')).toEqual([]);
    expect(vaulter.pos.y).toBeGreaterThan(tiles(18));
  });

  it('is not stopped by a wall when it is thrown, as other units are', () => {
    const fly = (type: string, inTheWay: string): SimUnit => {
      const ctx = ctxFor(raidSetup([at(inTheWay, 25, 22)]));
      const unit = raiderAt(ctx, type, 22_500, 22_500);
      unit.state = 'airborne';
      unit.vel.x = tiles(0.6);
      unit.climb = tiles(0.1);
      for (let i = 0; i < 8; i++) {
        ctx.state.tick += 1;
        gather(ctx);
        advancePhysics(ctx);
      }
      return unit;
    };
    expect(fly('kindling', 'wall').pos.x).toBeLessThan(tiles(25));
    expect(fly('vaulter', 'wall').pos.x).toBeGreaterThan(tiles(26));
    // A building stops it like anything else.
    expect(fly('vaulter', 'wispLodge').pos.x).toBeLessThan(tiles(25));
  });

  it('does not set off on a leap that would pass over a building', () => {
    // The spot at (20, 18) is shut in. The quickest way in from the tile at
    // (19, 16) is over the two walls at (20, 16) and (20, 17), round a corner.
    // A straight line between the two ends passes over the tower at (19, 17).
    const ctx = ctxFor(raidSetup([at('boltTurret', 18, 17), ...CORNERED]));
    const grid = gridOf(ctx, 1)!;
    const goal: Goal = {
      kind: 'spot',
      key: `p${tileAt(grid, tiles(20.5), tiles(18.5))}`,
      x: tiles(20.5),
      y: tiles(18.5),
    };
    const ends = { fromX: tiles(19.5), fromY: tiles(16.5), toX: tiles(20.5), toY: tiles(18.5) };

    const vaulter = raiderAt(ctx, 'vaulter', 19_500, 16_500);
    const leaper = moverOf(ctx, vaulter, bodyOf(ctx, vaulter)!);
    expect(findRoute(ctx, grid, leaper, goal, vaulter.pos)).toMatchObject({
      kind: 'break',
      obstacle: 2,
    });
    expect(findCrossing(ctx, grid, leaper, goal, vaulter.pos, true)).toBeUndefined();

    // A blink does not pass over anything, so the same way is open to it.
    const walker = raiderAt(ctx, 'phasewalker', 19_500, 16_500);
    const blinker = moverOf(ctx, walker, bodyOf(ctx, walker)!);
    expect(findCrossing(ctx, grid, blinker, goal, walker.pos, false)).toEqual(ends);
  });

  it('plans a crossing only from open ground, and only once the wall is near', () => {
    const ctx = ctxFor(raidSetup(TWICE_WALLED));
    const grid = gridOf(ctx, 1)!;
    const crossingFrom = (x: number, y: number): unknown => {
      const vaulter = raiderAt(ctx, 'vaulter', x, y);
      const mover = moverOf(ctx, vaulter, bodyOf(ctx, vaulter)!);
      const found = findCrossing(ctx, grid, mover, QUARRY, vaulter.pos, true);
      return found === undefined ? undefined : { ...found };
    };
    const over = { fromX: tiles(21.5), fromY: tiles(16.5), toX: tiles(21.5), toY: tiles(19.5) };
    expect(crossingFrom(21_500, 16_500)).toEqual(over);
    expect(crossingFrom(21_500, 6_500)).toEqual(over);
    // Further off than a unit looks ahead: it has some walking to do first.
    expect(crossingFrom(21_500, 2_500)).toBeUndefined();
    // Not from on top of a wall, where a throw might have put it.
    expect(crossingFrom(21_500, 17_500)).toBeUndefined();
  });

  it('does not go through a building that stands behind the wall', () => {
    // A lodge (id 1) with walls right against it on three sides. On its east
    // side is a pocket of open ground, shut in by towers. The lodge is nearly
    // down, so the quickest way into the pocket is over the wall at (20, 20)
    // and then through the lodge.
    const walls = [
      [20, 19],
      [21, 19],
      [22, 19],
      [20, 20],
      [20, 21],
      [20, 22],
      [21, 22],
      [22, 22],
    ].map(([tx, ty]) => at('wall', tx!, ty!));
    const towers = [at('boltTurret', 23, 18), at('boltTurret', 24, 20), at('boltTurret', 23, 22)];
    const ctx = ctxFor(raidSetup([at('wispLodge', 21, 20), ...towers, ...walls]));
    ctx.state.structures[0]!.hp = 1;
    const grid = gridOf(ctx, 1)!;
    const goal: Goal = {
      kind: 'spot',
      key: `p${tileAt(grid, tiles(23.5), tiles(20.5))}`,
      x: tiles(23.5),
      y: tiles(20.5),
    };
    const walker = raiderAt(ctx, 'phasewalker', 19_500, 20_500);
    const mover = moverOf(ctx, walker, bodyOf(ctx, walker)!);
    const wall = ctx.state.structures.find((s) => s.tile.tx === 20 && s.tile.ty === 20)!;
    expect(findRoute(ctx, grid, mover, goal, walker.pos)).toMatchObject({
      kind: 'break',
      obstacle: wall.id,
    });
    expect(findCrossing(ctx, grid, mover, goal, walker.pos, false)).toBeUndefined();
  });

  it('may fly over walls and open ground, and over nothing else', () => {
    const ctx = ctxFor(
      raidSetup([at('boltTurret', 18, 17), at('wall', 21, 17), at('wall', 22, 17)]),
    );
    const grid = gridOf(ctx, 1)!;
    const line = (x0: number, y0: number, x1: number, y1: number): boolean =>
      clearLeap(grid, 'raider', tiles(x0), tiles(y0), tiles(x1), tiles(y1));
    // Over one wall, over two, and over open ground.
    expect(line(21.5, 16.5, 21.5, 18.5)).toBe(true);
    expect(line(20.5, 17.5, 23.5, 17.5)).toBe(true);
    expect(line(20.5, 15.5, 24.5, 15.5)).toBe(true);
    // Not over the tower, and not through the corner between it and open ground.
    expect(line(18.5, 16.5, 18.5, 19.5)).toBe(false);
    expect(line(19.5, 16.5, 20.5, 18.5)).toBe(false);
    expect(line(19.5, 16.5, 20.5, 17.5)).toBe(false);
    // A walker's line is stopped by the wall as well.
    expect(clearLine(grid, 'raider', tiles(21.5), tiles(16.5), tiles(21.5), tiles(18.5))).toBe(
      false,
    );
  });

  it('breaks the wall instead, where a leap would pass over a building', () => {
    const sim = createSim(raidSetup([at('wispLodge', 18, 17), ...CORNERED]));
    const vaulter = raiderIn(sim, 'vaulter', 19_500, 16_500);
    vaulter.order = { kind: 'point', at: spot(20_500, 18_500) };
    // Long enough to walk up and break one wall with the blows it has.
    const blowsToBreak = Math.ceil(WALL.levels[0]!.hp / VAULTER.levels[0]!.damage);
    const events = runTicks(sim, 100 + blowsToBreak * ticksFromMs(VAULTER.attack!.cooldownMs));
    // It broke the first wall, at (20, 16), which has the id 2.
    const fallen = ofType(events, 'structureDestroyed')[0]!;
    expect(fallen).toMatchObject({ structure: 2, structureType: 'wall' });
    // From where that wall stood the way over the second is straight, so it leapt that one.
    const leaps = ofType(events, 'unitCrossedWall');
    expect(leaps).toHaveLength(1);
    expect(leaps[0]!.tick).toBeGreaterThan(fallen.tick);
    expect(leaps[0]).toMatchObject({ way: 'leap', to: spot(20_500, 18_500) });
    expect(leaps[0]!.from.x).toBeGreaterThan(tiles(20));
    expect(leaps[0]!.from.x).toBeLessThan(tiles(21));
  });

  it('never has a defender turn on its own walls', () => {
    const sim = createSim(raidSetup(TWICE_WALLED));
    const state = stateOf(sim);
    // On top of the inner wall, where only a throw could have put it, with
    // the outer wall between it and the raider.
    const guard = guardIn(sim, 21.5, 18.5);
    const raider = raiderIn(sim, 'cragback', 21_500, 14_500);
    raider.stunnedUntilTick = 100_000;
    const events = runTicks(sim, 3);
    expect(guard.target).toBe(raider.id);
    expect(guard.strikeTick).toBeNull();
    const walls = state.structures.filter((s) => s.type === 'wall').map((s) => s.id);
    expect(ofType(events, 'unitAttacked').filter((e) => walls.includes(e.target))).toEqual([]);
    runTicks(sim, 60);
    expect(harmedWalls(sim)).toBe(0);
  });

  it('waits to set off until its own line is clear of a building beside it', () => {
    // Three walls in a row, and the way on is to the south-east of the last.
    // A lodge stands south of the first wall. With a leap this quick the way
    // over all three is the quickest.
    const quick = dataWith({
      units: { vaulter: { traits: [{ kind: 'leapsWalls', leapMs: 200 }] } },
    });
    const walls = [20, 21, 22].map((tx) => at('wall', tx, 20));
    const sim = createSim(raidSetup([at('wispLodge', 19, 21), ...walls]), quick);
    // Pressed against the lodge: from here the line would pass over its corner.
    const vaulter = raiderIn(sim, 'vaulter', 19_500, 20_800);
    vaulter.order = { kind: 'point', at: spot(23_500, 21_500) };
    expect(ofType(sim.step([]), 'unitCrossedWall')).toEqual([]);
    const leapt = stepUntil(sim, 'unitCrossedWall', 5);
    expect(leapt).toMatchObject({ way: 'leap', to: spot(23_500, 21_500) });
    expect(leapt.from.y).toBeLessThan(tiles(20.7));
    expect(leapt.from.x).toBeLessThan(tiles(20));
    while (sim.world.tick < leapt.landTick) {
      expect(vaulter.state).toBe('airborne');
      sim.step([]);
    }
    // It came down where it meant to, four tiles to the east and one to the south.
    expect(vaulter.state).not.toBe('airborne');
    expect(Math.abs(vaulter.pos.x - tiles(23.5))).toBeLessThan(tiles(0.01));
    expect(Math.abs(vaulter.pos.y - tiles(21.5))).toBeLessThan(tiles(0.01));
    expect(harmedWalls(sim)).toBe(0);
  });

  it('walks round a row of buildings: only walls are leapt', () => {
    // Seven towers in a row north of the quarry, a long way round.
    const towers = [14, 16, 18, 20, 22, 24, 26].map((tx) => at('boltTurret', tx, 16));
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...towers]));
    const grid = gridOf(ctx, 1)!;
    const vaulter = raiderAt(ctx, 'vaulter', 21_000, 14_500);
    const mover = moverOf(ctx, vaulter, bodyOf(ctx, vaulter)!);
    expect(findRoute(ctx, grid, mover, QUARRY, vaulter.pos)).toMatchObject({ kind: 'walk' });
    // And its way is as long as that of a unit with no leap at all.
    const kindling = raiderAt(ctx, 'kindling', 21_000, 14_500);
    const walker = moverOf(ctx, kindling, bodyOf(ctx, kindling)!);
    const tilesWalked = (ms: number, tileMs: number): number => Math.round(ms / tileMs);
    expect(tilesWalked(travelMs(ctx, grid, mover, QUARRY, vaulter.pos)!, mover.tileMs)).toBe(
      tilesWalked(travelMs(ctx, grid, walker, QUARRY, kindling.pos)!, walker.tileMs),
    );
  });

  it('carries a defender over the walls of its own stronghold', () => {
    const sim = createSim(raidSetup(WALLED));
    const guard = guardIn(sim, 21.5, 19.5);
    // A raider outside the walls, held still so that the guard has to come to it.
    const raider = raiderIn(sim, 'cragback', 21_500, 15_500);
    raider.stunnedUntilTick = 100_000;
    const leapt = stepUntil(sim, 'unitCrossedWall', 100);
    expect(leapt).toMatchObject({ unit: guard.id, way: 'leap', to: spot(21_500, 17_500) });
    const events = runTicks(sim, LEAP_TICKS + 40);
    expect(ofType(events, 'unitDamaged').some((event) => event.unit === raider.id)).toBe(true);
    expect(harmedWalls(sim)).toBe(0);
  });
});

describe("the Phasewalker's blink", () => {
  it('puts it on the far side of a wall at once', () => {
    const sim = createSim(raidSetup(WALLED));
    const walker = raiderIn(sim, 'phasewalker', 21_500, 14_500);
    let stood = { ...walker.pos };
    let blinked = ofType(sim.step([]), 'unitCrossedWall')[0];
    while (blinked === undefined && sim.world.tick < 600) {
      stood = { ...walker.pos };
      blinked = ofType(sim.step([]), 'unitCrossedWall')[0];
    }
    const tick = sim.world.tick;
    expect(blinked).toMatchObject({
      tick,
      unit: walker.id,
      unitType: 'phasewalker',
      island: 1,
      way: 'blink',
      // Where it stood, which is near the middle of the last open tile and not on it.
      from: stood,
      to: spot(21_500, 19_500),
      landTick: tick,
    });
    expect(stood.y).toBeGreaterThan(tiles(17.2));
    expect(stood.y).toBeLessThan(tiles(17.5));
    // It is there already, on the ground.
    expect(walker.pos).toEqual(spot(21_500, 19_500));
    expect(walker).toMatchObject({ height: 0, climb: 0 });
    expect(walker.state).not.toBe('airborne');
    expect(harmedWalls(sim)).toBe(0);
  });

  it('cannot attack for a moment after it', () => {
    const sim = createSim(raidSetup(WALLED));
    const walker = raiderIn(sim, 'phasewalker', 21_500, 14_500);
    const blinked = stepUntil(sim, 'unitCrossedWall');
    // The quarry is within its reach from where it came out.
    const swing = stepUntil(sim, 'unitAttacked', 100);
    expect(swing).toMatchObject({ unit: walker.id, tick: blinked.tick + BLINK_TICKS });
  });

  it('goes through two walls in a row, and wins the raid with every wall standing', () => {
    const sim = createSim(raidSetup(TWICE_WALLED, [{ unitType: 'phasewalker', count: 1 }]));
    const events = runRaid(sim, [from(0, land('phasewalker', 21_500, 3_000))]);
    const blinks = ofType(events, 'unitCrossedWall');
    expect(blinks).toHaveLength(1);
    expect(blinks[0]!.from.y).toBeLessThan(tiles(17));
    expect(blinks[0]).toMatchObject({ way: 'blink', to: spot(21_500, 19_500) });
    expect(harmedWalls(sim)).toBe(0);
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
  });

  it('goes round a corner that a leap could not take', () => {
    const sim = createSim(raidSetup([at('wispLodge', 18, 17), ...CORNERED]));
    const walker = raiderIn(sim, 'phasewalker', 19_500, 16_500);
    walker.order = { kind: 'point', at: spot(20_500, 18_500) };
    const blinked = stepUntil(sim, 'unitCrossedWall', 5);
    expect(blinked).toMatchObject({ way: 'blink', from: spot(19_500, 16_500) });
    expect(walker.pos).toEqual(spot(20_500, 18_500));
    expect(harmedWalls(sim)).toBe(0);
  });

  it('breaks a wall when a building is all there is beyond it', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    raiderIn(sim, 'phasewalker', 21_500, 14_500);
    const events = runTicks(sim, 400);
    expect(ofType(events, 'unitCrossedWall')).toEqual([]);
    expect(ofType(events, 'structureDestroyed')[0]).toMatchObject({ structureType: 'wall' });
  });
});

describe('a unit with no way over walls', () => {
  it('still has to break them', () => {
    const sim = createSim(raidSetup(WALLED));
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    expect(ofType(events, 'unitCrossedWall')).toEqual([]);
    expect(ofType(events, 'structureDestroyed')[0]).toMatchObject({ structureType: 'wall' });
  });
});

describe('bulk wall and gate upgrades and removal', () => {
  it('upgrades walls and gates lowest-level first up to available resources', () => {
    const sim = createSim({
      seed: 42,
      mode: 'duel',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 3,
          resources: { skystone: 45, aether: 0, starshards: 0 },
          layout: [
            at('starheart', 20, 20),
            { type: 'wall', tile: { tx: 16, ty: 20 }, facing: 0, level: 2 },
            { type: 'wall', tile: { tx: 17, ty: 20 }, facing: 0, level: 1 },
            { type: 'gate', tile: { tx: 18, ty: 20 }, facing: 0, level: 1 },
            { type: 'wall', tile: { tx: 19, ty: 20 }, facing: 0, level: 1 },
          ],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 1,
          resources: { skystone: 0, aether: 0, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [],
    });
    const walls = sim.world.structures.filter(
      (s) => s.owner === 0 && (s.type === 'wall' || s.type === 'gate'),
    );
    const ids = walls.map((w) => w.id);
    const cmd = from(0, { type: 'upgradeStructures', structures: ids });
    expect(sim.check(cmd)).toBeNull();
    const events = sim.step([cmd]);
    const bulk = ofType(events, 'structuresUpgraded');
    expect(bulk).toHaveLength(1);
    expect(bulk[0]!.structures.length).toBeGreaterThanOrEqual(2);
    expect(bulk[0]!.structures.length).toBeLessThanOrEqual(4);
    // All level-1 walls/gates should be prioritized ahead of the level-2 wall.
    const after = sim.world.structures.filter((s) => ids.includes(s.id));
    const lv2Wall = after.find((s) => s.tile.tx === 16)!;
    const lv1Walls = after.filter((s) => s.tile.tx >= 17);
    expect(lv1Walls.some((s) => s.level === 2)).toBe(true);
    expect(lv2Wall.level).toBe(2);
  });

  it('removes multiple walls and gates in one command', () => {
    const sim = createSim({
      seed: 43,
      mode: 'duel',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 500, aether: 0, starshards: 0 },
          layout: [
            at('starheart', 20, 20),
            at('wall', 16, 20),
            at('gate', 17, 20),
            at('wall', 18, 20),
          ],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 1,
          resources: { skystone: 0, aether: 0, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [],
    });
    const ids = sim.world.structures
      .filter((s) => s.owner === 0 && (s.type === 'wall' || s.type === 'gate'))
      .map((s) => s.id);
    expect(ids).toHaveLength(3);
    const cmd = from(0, { type: 'removeStructures', structures: ids });
    expect(sim.check(cmd)).toBeNull();
    sim.step([cmd]);
    const remaining = sim.world.structures.filter(
      (s) => s.owner === 0 && (s.type === 'wall' || s.type === 'gate'),
    );
    expect(remaining).toHaveLength(0);
  });
});
