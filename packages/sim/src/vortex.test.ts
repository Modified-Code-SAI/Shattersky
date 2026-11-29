/**
 * The Whirlwind Snare: a trap whose vortex holds every raider it reaches and
 * draws them in towards it, for as long as it lasts. And the Great Charge,
 * a trap like the Snapmine with a larger blast.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Fixed,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import { at, dataWith, duel, ofType, raiderIn, runTicks, spot } from './testing.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;

const SNARE_DEF = structureDef('whirlwindSnare');
const SNARE = SNARE_DEF.trap!;
if (SNARE.effect.kind !== 'vortex') throw new Error('The Whirlwind Snare is no vortex.');
const VORTEX = SNARE.effect;
const FUSE = ticksFromMs(SNARE.fuseMs);
const HOLD = ticksFromMs(VORTEX.holdMs);
const RADIUS = SNARE.radiusMilli;
/** How far the vortex draws a raider in each tick, as the rule works it out. */
const STEP = fx.scale(fixedFromMilli(VORTEX.pullMilliPerSec), 1, TICK_RATE);

/** The snare stands on tile (33, 20), so its middle is here: far from the Starheart's wave. */
const TRAP_X = 33_500;
const TRAP_Y = 20_500;
const MIDDLE = spot(TRAP_X, TRAP_Y);
const HOME = [at('starheart', 20, 20)];

/** Seat 1's stronghold at Ascension IV with a snare on tile (33, 20), under raid by seat 0. */
function snared(more: readonly StructureSetup[] = [], data: GameData = GAME_DATA): Simulation {
  return createSim(
    duel({}, { tier: 4, layout: [...HOME, at('whirlwindSnare', 33, 20), ...more] }),
    data,
  );
}

/** A raider that stands where it is put until something moves it: held still, but only so long. */
function waiting(sim: Simulation, type: string, x: number, y: number, until: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = until;
  return unit;
}

/** How far a unit stands from the snare's middle. */
function fromMiddle(unit: SimUnit): Fixed {
  return fx.length(fx.sub(unit.pos.x, MIDDLE.x), fx.sub(unit.pos.y, MIDDLE.y));
}

/** Sets the snare off with a Kindling held on it, and runs until it goes off. */
function sprung(sim: Simulation): { trigger: SimUnit; tick: number } {
  const trigger = waiting(sim, 'kindling', TRAP_X, TRAP_Y, 100_000);
  const events = runTicks(sim, 1 + FUSE);
  const [event] = ofType(events, 'trapSprung');
  if (event === undefined) throw new Error('The snare did not go off.');
  return { trigger, tick: event.tick };
}

describe('the Whirlwind Snare', () => {
  it('is a trap of Ascension IV for troops on foot, whose vortex does no damage', () => {
    expect(SNARE_DEF).toMatchObject({
      category: 'trap',
      unlockTier: 4,
      footprint: { w: 1, h: 1 },
      hiddenFromRaiders: true,
    });
    expect(SNARE.hits).toBe('ground');
    expect(VORTEX.holdMs).toBeGreaterThan(0);
    expect(VORTEX.pullMilliPerSec).toBeGreaterThan(0);
    expect(SNARE_DEF.levels.every((level) => level.damage === undefined)).toBe(true);
  });

  it('goes off like any trap, and leaves a vortex on the ground for as long as it holds', () => {
    const sim = snared();
    const { tick } = sprung(sim);
    expect(sim.world.structures[1]).toMatchObject({
      type: 'whirlwindSnare',
      state: 'destroyed',
      hidden: false,
    });
    expect(sim.world.zones).toMatchObject([
      {
        ability: 'whirlwindSnare',
        owner: 1,
        island: 1,
        at: MIDDLE,
        radius: fixedFromMilli(RADIUS),
        direction: null,
        startTick: tick,
        endTick: tick + HOLD,
      },
    ]);
    // It does no harm.
    expect(ofType(runTicks(sim, HOLD), 'unitDamaged')).toEqual([]);
    // And then it is gone.
    expect(sim.world.zones).toEqual([]);
  });

  it('holds every raider it reaches from the tick it goes off until it is over', () => {
    const sim = snared();
    // A Kindling that walks off towards the Starheart as soon as it can.
    const walker = waiting(sim, 'kindling', TRAP_X + 1500, TRAP_Y, 0);
    const { tick } = sprung(sim);
    // It walked until the snare went off, and is held from then on.
    expect(walker.state).toBe('stunned');
    expect(walker.stunnedUntilTick).toBe(tick + HOLD);
    for (let t = 1; t < HOLD; t++) {
      sim.step([]);
      expect(walker.state).toBe('stunned');
      expect(walker.strikeTick).toBeNull();
    }
    // The tick it is over, the Kindling is on its way again.
    sim.step([]);
    expect(walker.state).not.toBe('stunned');
  });

  it('draws the raiders it holds in towards its middle, and no farther', () => {
    const sim = snared();
    const east = waiting(sim, 'kindling', TRAP_X + 2000, TRAP_Y, 0);
    const north = waiting(sim, 'kindling', TRAP_X, TRAP_Y + 2000, 0);
    sprung(sim);
    const eastFrom = fromMiddle(east);
    const northFrom = fromMiddle(north);
    // The pull begins on the tick after it goes off, one step a tick.
    runTicks(sim, 5);
    expect(eastFrom - fromMiddle(east)).toBeGreaterThanOrEqual(5 * STEP - 5);
    expect(eastFrom - fromMiddle(east)).toBeLessThanOrEqual(5 * STEP + 5);
    expect(northFrom - fromMiddle(north)).toBeGreaterThanOrEqual(5 * STEP - 5);
    expect(northFrom - fromMiddle(north)).toBeLessThanOrEqual(5 * STEP + 5);
    // Straight in: the eastern one has kept to its line.
    expect(east.pos.y).toBe(MIDDLE.y);
    // By the end they are packed together at the middle, as close as their bodies let them.
    runTicks(sim, HOLD - 6);
    const kindling = fixedFromMilli(unitDef('kindling').radiusMilli);
    expect(fromMiddle(east)).toBeLessThan(3 * kindling);
    expect(fromMiddle(north)).toBeLessThan(3 * kindling);
  });

  it('draws a raider in only from the tick after it goes off, and never past its middle', () => {
    const sim = snared();
    // A Kindling that sets the snare off itself, half a step from its middle.
    const near = waiting(
      sim,
      'kindling',
      TRAP_X + Math.trunc(VORTEX.pullMilliPerSec / TICK_RATE / 2),
      TRAP_Y,
      100_000,
    );
    const start = { ...near.pos };
    const [event] = ofType(runTicks(sim, 1 + FUSE), 'trapSprung');
    expect(event).toBeDefined();
    // The tick it goes off, it holds and does not draw.
    expect(near.pos).toEqual(start);
    // The next, it draws the Kindling to its middle, where it stays.
    sim.step([]);
    expect(near.pos).toEqual(MIDDLE);
    runTicks(sim, 3);
    expect(near.pos).toEqual(MIDDLE);
  });

  it('catches a raider that comes into it while it lasts', () => {
    const sim = snared();
    const { tick } = sprung(sim);
    // A Kindling outside the vortex, put down a little later at its edge.
    runTicks(sim, 10);
    const late = waiting(sim, 'kindling', TRAP_X - RADIUS + 100, TRAP_Y, 0);
    sim.step([]);
    expect(late.state).toBe('stunned');
    expect(late.stunnedUntilTick).toBe(tick + HOLD);
  });

  it('reaches a raider whose body reaches into its circle, and none beyond', () => {
    const sim = snared();
    const body = unitDef('kindling').radiusMilli;
    const edge = waiting(sim, 'kindling', TRAP_X, TRAP_Y + RADIUS + body - 50, 100_000);
    const beyond = waiting(sim, 'kindling', TRAP_X, TRAP_Y - RADIUS - body - 50, 100_000);
    sprung(sim);
    const edgeFrom = fromMiddle(edge);
    const beyondAt = { ...beyond.pos };
    runTicks(sim, 5);
    expect(edgeFrom - fromMiddle(edge)).toBeGreaterThanOrEqual(5 * STEP - 5);
    expect(beyond.pos).toEqual(beyondAt);
  });

  it('draws in a unit that takes part of a knockback that much slower, and one that takes none not at all', () => {
    const sim = snared();
    const cragback = waiting(sim, 'cragback', TRAP_X + 2000, TRAP_Y, 0);
    const colossus = waiting(sim, 'colossus', TRAP_X - 2000, TRAP_Y, 0);
    const { tick } = sprung(sim);
    const cragFrom = fromMiddle(cragback);
    const colossusAt = { ...colossus.pos };
    runTicks(sim, 4);
    // The Cragback takes 300 of every 1000 of a knockback.
    const slow = fx.scale(STEP, 300, 1000);
    expect(cragFrom - fromMiddle(cragback)).toBeGreaterThanOrEqual(4 * slow - 4);
    expect(cragFrom - fromMiddle(cragback)).toBeLessThanOrEqual(4 * slow + 4);
    // The Colossus is not moved, and is held all the same.
    expect(colossus.pos).toEqual(colossusAt);
    expect(colossus.stunnedUntilTick).toBe(tick + HOLD);
  });

  it('cannot draw a raider through a wall', () => {
    // A short wall just east of the snare, across the way in.
    const sim = snared([at('wall', 34, 19), at('wall', 34, 20), at('wall', 34, 21)]);
    const behind = waiting(sim, 'kindling', TRAP_X + 2000, TRAP_Y, 100_000);
    sprung(sim);
    runTicks(sim, HOLD - 1);
    // Drawn up to the wall, and held there on its own side of it.
    const kindling = fixedFromMilli(unitDef('kindling').radiusMilli);
    expect(behind.pos.x).toBeGreaterThanOrEqual(fixedFromInt(35) + kindling - 5);
    expect(behind.pos.x).toBeLessThan(fixedFromMilli(TRAP_X + 2000));
  });

  it('cannot draw a raider over a wall in one stride either, however strong its pull', () => {
    // A vortex that would draw a raider two tiles a tick, past the wall to its middle.
    const strong = { ...SNARE, effect: { ...VORTEX, pullMilliPerSec: 40_000 } };
    const data = dataWith({ structures: { whirlwindSnare: { trap: strong } } });
    const sim = snared([at('wall', 34, 19), at('wall', 34, 20), at('wall', 34, 21)], data);
    const behind = waiting(sim, 'kindling', TRAP_X + 2000, TRAP_Y, 100_000);
    sprung(sim);
    runTicks(sim, 5);
    expect(behind.pos.x).toBeGreaterThan(fixedFromInt(35));
  });

  it('leaves alone flyers, units in the air, the fallen and the island’s own troops', () => {
    // Glintshots that fly, for a trap that is for troops on the ground.
    const data = dataWith({ units: { glintshot: { layer: 'air', flyHeightMilli: 3000 } } });
    const sim = snared([], data);
    const flyer = waiting(sim, 'glintshot', TRAP_X + 1000, TRAP_Y, 0);
    const own = waiting(sim, 'kindling', TRAP_X - 1000, TRAP_Y, 0);
    own.kind = 'defender';
    own.owner = 1;
    const thrown = waiting(sim, 'kindling', TRAP_X, TRAP_Y + 1000, 0);
    thrown.state = 'airborne';
    thrown.height = fixedFromInt(5);
    const fallen = waiting(sim, 'kindling', TRAP_X, TRAP_Y - 1000, 0);
    fallen.state = 'falling';
    sprung(sim);
    // None of them is held. The one in the air is stunned by nothing when it lands.
    for (const unit of [flyer, own, thrown, fallen]) expect(unit.stunnedUntilTick).toBe(0);
    expect(thrown.state).toBe('airborne');
    runTicks(sim, 4);
    for (const unit of [flyer, own, thrown, fallen]) expect(unit.stunnedUntilTick).toBe(0);
  });

  it('stops a blow or a power that has begun', () => {
    const sim = snared();
    const busy = waiting(sim, 'kindling', TRAP_X + 1000, TRAP_Y, 100_000);
    busy.strikeTick = 100_000;
    busy.strikeTarget = 1;
    busy.cast = { slot: 0, at: null, tick: 100_000, struck: [] };
    sprung(sim);
    expect(busy).toMatchObject({ strikeTick: null, strikeTarget: null, cast: null });
  });

  it('keeps a longer stun that a raider already had', () => {
    const sim = snared();
    const stunned = waiting(sim, 'kindling', TRAP_X + 1000, TRAP_Y, 100_000);
    const { tick } = sprung(sim);
    expect(stunned.stunnedUntilTick).toBe(100_000);
    expect(tick + HOLD).toBeLessThan(100_000);
  });
});

describe('the Great Charge', () => {
  const charge = structureDef('greatCharge');
  const mine = structureDef('snapmine');

  it('is a trap of Ascension III with a larger blast and a heavier push than a Snapmine', () => {
    expect(charge).toMatchObject({ category: 'trap', unlockTier: 3, footprint: { w: 1, h: 1 } });
    expect(charge.trap!.hits).toBe('ground');
    expect(charge.trap!.effect.kind).toBe('blast');
    expect(charge.trap!.radiusMilli).toBeGreaterThan(mine.trap!.radiusMilli);
    const push = (def: typeof charge) =>
      def.trap!.effect.kind === 'blast' ? (def.trap!.effect.knockback ?? 0) : 0;
    expect(push(charge)).toBeGreaterThan(push(mine));
    expect(charge.levels[0]!.damage!).toBeGreaterThan(mine.levels[0]!.damage!);
  });

  it('blasts every raider within its reach and throws them hard', () => {
    // A blast that a Kindling lives through, so that it is thrown.
    const data = dataWith({
      structures: { greatCharge: { levels: [{ ...charge.levels[0]!, damage: 10 }] } },
    });
    const sim = createSim(
      duel({}, { tier: 3, layout: [...HOME, at('greatCharge', 33, 20)] }),
      data,
    );
    const radius = charge.trap!.radiusMilli;
    const on = waiting(sim, 'kindling', TRAP_X, TRAP_Y, 100_000);
    const near = waiting(sim, 'kindling', TRAP_X + radius - 100, TRAP_Y, 100_000);
    const far = waiting(sim, 'kindling', TRAP_X - radius - 1000, TRAP_Y, 100_000);
    const events = runTicks(sim, 1 + ticksFromMs(charge.trap!.fuseMs));
    expect(ofType(events, 'trapSprung')).toHaveLength(1);
    expect(ofType(events, 'unitDamaged').map((event) => event.unit)).toEqual([on.id, near.id]);
    expect(far.hp).toBe(unitDef('kindling').levels[0]!.hp);
    const push = charge.trap!.effect.kind === 'blast' ? (charge.trap!.effect.knockback ?? 0) : 0;
    const speed = fixedFromMilli(Math.trunc(push / unitDef('kindling').mass));
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: on.id, speed },
      { unit: near.id, direction: 0, speed },
    ]);
  });
});
