/**
 * Thrown units, the fall past the rim, and units making room for each other.
 */
import { GAME_DATA, type AttackDef, type StructureDef } from '@shattersky/data';
import { TICK_RATE, fixedFromMilli, ticksFromMs, type Fixed } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { bodyOf } from './bodies.ts';
import { knockBack } from './combat.ts';
import type { Ctx } from './context.ts';
import * as fx from './fx.ts';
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
  runRaid,
  runTicks,
} from './testing.ts';

const tiles = (value: number): Fixed => fixedFromMilli(Math.round(value * 1000));
const PHYSICS = GAME_DATA.rules.physics;

/** One tick of physics and nothing else. */
function tick(ctx: Ctx): void {
  ctx.state.tick += 1;
  gather(ctx);
  advancePhysics(ctx);
}

/** Throws a unit by hand: so far a tick sideways, and rising so fast. */
function launch(unit: SimUnit, velX: number, climb: number): void {
  unit.state = 'airborne';
  unit.vel.x = tiles(velX);
  unit.climb = tiles(climb);
}

/** The Bolt Turret as a harmless thumper: an instant blow that pushes. */
function thumper(knockback: number): Partial<StructureDef> {
  const turret = GAME_DATA.structures.find((def) => def.id === 'boltTurret')!;
  const weapon: AttackDef = {
    ...turret.weapon!,
    delivery: { kind: 'instant', visual: 'thump' },
    knockback,
  };
  return { weapon, levels: [{ ...turret.levels[0]!, damage: 1, hp: 100_000 }] };
}

describe('knockback', () => {
  it('throws a unit at the push divided by its mass', () => {
    const ctx = ctxFor(raidSetup([]));
    const unit = raiderAt(ctx, 'kindling', 22_500, 22_500);
    knockBack(ctx, unit, bodyOf(ctx, unit)!, 200_000, 0);
    // 200 000 over a mass of 40 is 5000 thousandths of a tile a second.
    expect(ofType(ctx.events, 'unitKnockedBack')).toEqual([
      expect.objectContaining({ unit: unit.id, direction: 0, speed: fixedFromMilli(5000) }),
    ]);
    expect(unit.state).toBe('airborne');
    expect(unit.vel).toEqual({ x: fx.scale(fixedFromMilli(5000), 1, TICK_RATE), y: 0 });
    // It leaves the ground at half its speed along it.
    expect(unit.climb).toBe(
      fx.scale(fx.scale(fixedFromMilli(5000), 1, TICK_RATE), PHYSICS.knockUpPermille, 1000),
    );
  });

  it('takes off what a unit resists, and leaves alone one it would barely move', () => {
    const ctx = ctxFor(raidSetup([]));
    const cragback = raiderAt(ctx, 'cragback', 22_500, 22_500);
    const body = bodyOf(ctx, cragback)!;
    // Mass 600 and seven tenths resisted: 200 000 would move it at 0.1 tiles a second.
    knockBack(ctx, cragback, body, 200_000, 0);
    expect(cragback.state).toBe('idle');
    expect(ctx.events).toHaveLength(0);
    // Ten times the push does throw it, at 1 tile a second.
    knockBack(ctx, cragback, body, 2_000_000, 0);
    expect(ofType(ctx.events, 'unitKnockedBack')[0]).toMatchObject({
      speed: fixedFromMilli(1000),
    });
  });

  it('breaks off the attack a unit was in the middle of', () => {
    const ctx = ctxFor(raidSetup([]));
    const unit = raiderAt(ctx, 'kindling', 22_500, 22_500);
    unit.strikeTick = 99;
    unit.strikeTarget = 1;
    knockBack(ctx, unit, bodyOf(ctx, unit)!, 200_000, 0);
    expect(unit).toMatchObject({ strikeTick: null, strikeTarget: null });
  });

  it('sends raiders flying from a defense that pushes, away from it', () => {
    const data = dataWith({ structures: { boltTurret: thumper(200_000) } });
    const sim = createSim(raidSetup([at('boltTurret', 21, 21)]), data);
    sim.step([from(0, land('kindling', 22_000, 3_000))]);
    let thrown = ofType(runTicks(sim, 1), 'unitKnockedBack')[0];
    while (thrown === undefined && sim.world.tick < 2000) {
      thrown = ofType(runTicks(sim, 1), 'unitKnockedBack')[0];
    }
    const unit = (): SimUnit => sim.world.units.find((u) => u.id === thrown!.unit) as SimUnit;
    // The squad came from the north (low y), so "away" is back north: three quarters of a turn.
    expect(Math.abs(thrown!.direction - 49152)).toBeLessThan(2500);
    expect(unit().state).toBe('airborne');
    const startY = thrown!.at.y;

    // A quarter of a second in the air, during which it can do nothing.
    const flight = runTicks(sim, 4);
    expect(unit().state).toBe('airborne');
    expect(unit().height).toBeGreaterThan(0);
    expect(ofType(flight, 'unitAttacked').some((event) => event.unit === thrown!.unit)).toBe(false);
    runTicks(sim, 2);
    expect(unit().state).not.toBe('airborne');
    expect(unit().height).toBe(0);
    // It came down about a tile and a quarter back.
    expect(startY - unit().pos.y).toBeGreaterThan(tiles(0.9));
  });

  it('cannot throw a Cragback with a push that scatters Kindlings', () => {
    const data = dataWith({ structures: { boltTurret: thumper(200_000) } });
    const sim = createSim(
      raidSetup([at('boltTurret', 21, 21)], [{ unitType: 'cragback', count: 1 }]),
      data,
    );
    sim.step([from(0, land('cragback', 22_000, 3_000))]);
    const events = runTicks(sim, 600);
    expect(ofType(events, 'unitDamaged').length).toBeGreaterThan(0);
    expect(ofType(events, 'unitKnockedBack')).toHaveLength(0);
  });
});

describe('a thrown unit', () => {
  it('is stopped dead by a structure taller than it is flying', () => {
    const ctx = ctxFor(raidSetup([at('wall', 25, 22)]));
    const unit = raiderAt(ctx, 'kindling', 22_500, 22_500);
    launch(unit, 0.6, 0.1);
    for (let i = 0; i < 8; i++) tick(ctx);
    // It never got past the near face of the wall.
    expect(unit.pos.x).toBeLessThan(tiles(25));
    expect(unit.pos.x).toBeGreaterThan(tiles(24));
    expect(unit).toMatchObject({ state: 'idle', height: 0, vel: { x: 0, y: 0 }, climb: 0 });
  });

  it('sails over a structure it is flying higher than', () => {
    const ctx = ctxFor(raidSetup([at('wall', 25, 22)]));
    const unit = raiderAt(ctx, 'kindling', 22_500, 22_500);
    launch(unit, 0.6, 0.5);
    let highest = 0;
    for (let i = 0; i < 30; i++) {
      tick(ctx);
      highest = Math.max(highest, unit.height);
    }
    expect(highest).toBeGreaterThan(tiles(1.5));
    expect(unit.pos.x).toBeGreaterThan(tiles(26));
    expect(unit).toMatchObject({ state: 'idle', height: 0 });
  });

  it('flies through a gate of its own side, and not through an enemy one', () => {
    const ctx = ctxFor(raidSetup([at('gate', 25, 22)]));
    const raider = raiderAt(ctx, 'kindling', 22_500, 22_500);
    const guard = raiderAt(ctx, 'kindling', 22_500, 22_500);
    guard.kind = 'defender';
    guard.owner = 1;
    launch(raider, 0.6, 0.15);
    launch(guard, 0.6, 0.15);
    for (let i = 0; i < 10; i++) tick(ctx);
    expect(raider.pos.x).toBeLessThan(tiles(25));
    expect(guard.pos.x).toBeGreaterThan(tiles(25));
  });

  it('falls out of the raid when it comes down past the rim', () => {
    const ctx = ctxFor(raidSetup([]));
    const unit = raiderAt(ctx, 'kindling', 40_500, 22_500);
    launch(unit, 0.6, 0.2);
    let ticks = 0;
    while (unit.state === 'airborne' && ticks < 50) {
      tick(ctx);
      ticks += 1;
    }
    // Nothing under it: it keeps going down, and nothing can aim at it now.
    expect(unit.state).toBe('falling');
    expect(unit.pos.x).toBeGreaterThan(tiles(44));
    const wentOver = ctx.state.tick;
    expect(unit.goneTick).toBe(wentOver + ticksFromMs(PHYSICS.rimFallMs));
    expect(ctx.events).toHaveLength(0);

    tick(ctx);
    expect(unit.height).toBeLessThan(0);
    while (unit.hp > 0 && ctx.state.tick < wentOver + 100) tick(ctx);
    expect(ctx.state.tick).toBe(wentOver + ticksFromMs(PHYSICS.rimFallMs));
    expect(ofType(ctx.events, 'unitDied')).toEqual([
      expect.objectContaining({ unit: unit.id, cause: 'fell' }),
    ]);
  });

  it('lands safely when it comes down inside the rim', () => {
    const ctx = ctxFor(raidSetup([]));
    const unit = raiderAt(ctx, 'kindling', 30_500, 22_500);
    launch(unit, 0.6, 0.2);
    for (let i = 0; i < 20; i++) tick(ctx);
    expect(unit).toMatchObject({ state: 'idle', height: 0, hp: unit.maxHp, goneTick: null });
  });

  it('lands still stunned when its stun has not run out, and free when it has', () => {
    const ctx = ctxFor(raidSetup([]));
    const stunned = raiderAt(ctx, 'kindling', 30_500, 22_500);
    const free = raiderAt(ctx, 'kindling', 30_500, 25_500);
    for (const unit of [stunned, free]) launch(unit, 0.6, 0.2);
    stunned.stunnedUntilTick = 100_000;
    // Its stun ran out while it was in the air.
    free.stunnedUntilTick = ctx.state.tick + 5;
    let ticks = 0;
    while (stunned.state === 'airborne' && ticks < 50) {
      tick(ctx);
      ticks += 1;
    }
    expect(ticks).toBeGreaterThan(5);
    expect(stunned).toMatchObject({ state: 'stunned', height: 0 });
    expect(free).toMatchObject({ state: 'idle', height: 0 });
  });

  it('is lost to the raid when a defense knocks it off the island', () => {
    // A turret at the edge of the build area, and a push hard enough to clear the rim.
    const data = dataWith({ structures: { boltTurret: thumper(600_000) } });
    const sim = createSim(raidSetup([at('boltTurret', 36, 21)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 41_000, 22_000))]);
    const deaths = ofType(events, 'unitDied');
    expect(deaths).toHaveLength(5);
    expect(deaths.every((event) => event.cause === 'fell')).toBe(true);
    expect(ofType(events, 'raidEnded')[0]).toMatchObject({ reason: 'noRaiders' });
    // Each went over at least a second after it was thrown.
    const thrownAt = ofType(events, 'unitKnockedBack')[0]!.tick;
    expect(deaths[0]!.tick - thrownAt).toBeGreaterThanOrEqual(ticksFromMs(PHYSICS.rimFallMs));
  });
});

describe('making room', () => {
  const apart = (a: SimUnit, b: SimUnit): number =>
    fx.length(fx.sub(a.pos.x, b.pos.x), fx.sub(a.pos.y, b.pos.y));

  it('parts two units that stand on the same spot', () => {
    const ctx = ctxFor(raidSetup([]));
    const a = raiderAt(ctx, 'kindling', 25_500, 25_500);
    const b = raiderAt(ctx, 'kindling', 25_500, 25_500);
    for (let i = 0; i < 20; i++) tick(ctx);
    // Two bodies of a quarter of a tile each.
    expect(apart(a, b)).toBeGreaterThan(tiles(0.49));
    expect(apart(a, b)).toBeLessThan(tiles(0.52));
  });

  it('moves the light unit and hardly the heavy one', () => {
    const ctx = ctxFor(raidSetup([]));
    const heavy = raiderAt(ctx, 'cragback', 25_500, 25_500);
    const light = raiderAt(ctx, 'kindling', 25_800, 25_500);
    for (let i = 0; i < 20; i++) tick(ctx);
    const heavyMoved = Math.abs(heavy.pos.x - tiles(25.5));
    const lightMoved = Math.abs(light.pos.x - tiles(25.8));
    expect(lightMoved).toBeGreaterThan(heavyMoved * 10);
    expect(apart(heavy, light)).toBeGreaterThan(tiles(0.64));
  });

  it('gives a unit that is busy attacking a firmer footing', () => {
    const ctx = ctxFor(raidSetup([]));
    const busy = raiderAt(ctx, 'kindling', 25_500, 25_500);
    const passing = raiderAt(ctx, 'kindling', 25_700, 25_500);
    busy.state = 'attacking';
    for (let i = 0; i < 20; i++) tick(ctx);
    const busyMoved = Math.abs(busy.pos.x - tiles(25.5));
    const passingMoved = Math.abs(passing.pos.x - tiles(25.7));
    expect(passingMoved).toBeGreaterThan(busyMoved * 5);
  });

  it('leaves a unit in the air out of it', () => {
    const ctx = ctxFor(raidSetup([]));
    const standing = raiderAt(ctx, 'kindling', 25_500, 25_500);
    const flying = raiderAt(ctx, 'kindling', 25_500, 25_500);
    launch(flying, 0, 0.5);
    for (let i = 0; i < 5; i++) tick(ctx);
    expect(standing.pos).toEqual({ x: tiles(25.5), y: tiles(25.5) });
  });

  it('keeps a unit on its feet inside the rim and out of structures', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20)]));
    const atRim = raiderAt(ctx, 'kindling', 43_950, 22_000);
    const inside = raiderAt(ctx, 'kindling', 20_100, 21_500);
    tick(ctx);
    // A whole body inside the rim, which is 22 tiles out from (22, 22).
    expect(atRim.pos.x).toBe(tiles(44) - tiles(0.25));
    expect(inside.pos.x).toBe(tiles(20) - tiles(0.25));
    expect(ctx.events).toHaveLength(0);
  });
});
