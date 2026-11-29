/**
 * The Phantom Cage: a trap that releases spectral copies of a unit, which
 * guard the island until they fade.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Simulation,
  type StructureSetup,
  type UnitView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import { at, dataWith, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const CAGE_DEF = GAME_DATA.structures.find((def) => def.id === 'phantomCage')!;
const CAGE = CAGE_DEF.trap!;
if (CAGE.effect.kind !== 'phantoms') throw new Error('The Phantom Cage releases no phantoms.');
const PHANTOMS = CAGE.effect;
const PHANTOM = GAME_DATA.units.find((def) => def.id === PHANTOMS.unitType)!;
const FUSE = ticksFromMs(CAGE.fuseMs);
const LIFE = ticksFromMs(PHANTOMS.lifeMs);

/** The cage stands on tile (33, 20), so its middle is here: far from the Starheart's wave. */
const TRAP_X = 33_500;
const TRAP_Y = 20_500;
const MIDDLE = spot(TRAP_X, TRAP_Y);
const HOME = [at('starheart', 20, 20)];

/**
 * Seat 1's stronghold at Ascension V with a cage on tile (33, 20), under raid
 * by seat 0. Seat 0 has squads it has not sent, so the raid goes on when the
 * raiders in the tests have fallen.
 */
function caged(
  options: { more?: readonly StructureSetup[]; level?: number; data?: GameData } = {},
): Simulation {
  const research =
    options.level === undefined ? [] : [{ subject: PHANTOM.id, level: options.level }];
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      { tier: 5, layout: [...HOME, at('phantomCage', 33, 20), ...(options.more ?? [])], research },
    ),
    options.data ?? GAME_DATA,
  );
}

/** A raider that stands where it is put until something moves it. */
function waiting(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

const phantomsOf = (sim: Simulation): UnitView[] =>
  sim.world.units.filter((unit) => unit.kind === 'phantom');

/** Sets the cage off with a Kindling held on it, and runs until it goes off. */
function sprung(sim: Simulation): { trigger: SimUnit; tick: number } {
  const trigger = waiting(sim, 'kindling', TRAP_X, TRAP_Y);
  const events = runTicks(sim, 1 + FUSE);
  const [event] = ofType(events, 'trapSprung');
  if (event === undefined) throw new Error('The cage did not go off.');
  return { trigger, tick: event.tick };
}

describe('the Phantom Cage', () => {
  it('is a trap of Ascension V for troops on foot, which releases fighters of the army', () => {
    expect(CAGE_DEF).toMatchObject({
      category: 'trap',
      unlockTier: 5,
      footprint: { w: 1, h: 1 },
      hiddenFromRaiders: true,
    });
    expect(CAGE_DEF.maxCount.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(CAGE_DEF.maxCount[4]).toBeGreaterThan(0);
    expect(CAGE.hits).toBe('ground');
    expect(PHANTOM).toMatchObject({ slot: 'army' });
    expect(PHANTOM.attack).toBeDefined();
    expect(PHANTOMS.count).toBeGreaterThan(0);
    expect(LIFE).toBeGreaterThan(0);
  });

  it('goes off like any trap, and releases its phantoms round it with a zone that keeps them', () => {
    const sim = caged();
    const { tick } = sprung(sim);
    expect(sim.world.structures[1]).toMatchObject({
      type: 'phantomCage',
      state: 'destroyed',
      hidden: false,
    });
    const [zone] = sim.world.zones;
    expect(sim.world.zones).toHaveLength(1);
    expect(zone).toMatchObject({
      ability: 'phantomCage',
      owner: 1,
      island: 1,
      at: MIDDLE,
      radius: fixedFromMilli(CAGE.radiusMilli),
      startTick: tick,
      endTick: tick + LIFE,
    });
    const phantoms = phantomsOf(sim);
    expect(phantoms).toHaveLength(PHANTOMS.count);
    for (const phantom of phantoms) {
      expect(phantom).toMatchObject({
        type: PHANTOM.id,
        owner: 1,
        island: 1,
        squad: zone!.id,
        level: 1,
        hp: PHANTOM.levels[0]!.hp,
      });
      // Round the cage, each in a place of its own.
      const away = fx.length(fx.sub(phantom.pos.x, MIDDLE.x), fx.sub(phantom.pos.y, MIDDLE.y));
      expect(away).toBeGreaterThan(0);
      expect(away).toBeLessThan(fixedFromMilli(CAGE.radiusMilli));
    }
    expect(new Set(phantoms.map((unit) => `${unit.pos.x},${unit.pos.y}`)).size).toBe(
      PHANTOMS.count,
    );
  });

  it('releases them at the level its Warden has researched for the unit', () => {
    const sim = caged({ level: 3 });
    sprung(sim);
    expect(phantomsOf(sim).map((unit) => ({ level: unit.level, hp: unit.hp }))).toEqual(
      Array.from({ length: PHANTOMS.count }, () => ({ level: 3, hp: PHANTOM.levels[2]!.hp })),
    );
  });

  it('sends them after the raiders, which fight back', () => {
    const sim = caged();
    const { trigger } = sprung(sim);
    const ids = new Set(phantomsOf(sim).map((unit) => unit.id));
    const events = runTicks(sim, 40);
    const struck = ofType(events, 'unitDamaged').filter(
      (event) => event.unit === trigger.id && event.source !== null && ids.has(event.source),
    );
    expect(struck.length).toBeGreaterThan(0);
  });

  it('may lose a phantom to the raiders, as any unit is lost', () => {
    const sim = caged();
    const { trigger } = sprung(sim);
    // They go for the Cragback nearby instead, and one blow from it finishes any of them.
    const state = stateOf(sim);
    state.units = state.units.filter((unit) => unit.id !== trigger.id);
    for (const unit of state.units) if (unit.kind === 'phantom') unit.hp = 1;
    raiderIn(sim, 'cragback', TRAP_X - 2000, TRAP_Y);
    const ids = new Set(phantomsOf(sim).map((unit) => unit.id));
    const events = runTicks(sim, 80);
    const lost = ofType(events, 'unitDied').filter((event) => ids.has(event.unit));
    expect(lost.length).toBeGreaterThan(0);
    expect(lost.every((event) => event.cause === 'slain')).toBe(true);
    expect(phantomsOf(sim)).toHaveLength(PHANTOMS.count - lost.length);
  });

  it('lets them fade when their time is up, and the zone with them', () => {
    const sim = caged();
    const { tick } = sprung(sim);
    const ids = phantomsOf(sim).map((unit) => unit.id);
    runTicks(sim, tick + LIFE - 1 - sim.world.tick);
    expect(phantomsOf(sim)).toHaveLength(PHANTOMS.count);
    const events = sim.step([]);
    expect(sim.world.tick).toBe(tick + LIFE);
    expect(ofType(events, 'unitDied')).toMatchObject(
      ids.map((unit) => ({ unit, unitType: PHANTOM.id, owner: 1, island: 1, cause: 'faded' })),
    );
    expect(phantomsOf(sim)).toEqual([]);
    expect(sim.world.zones).toEqual([]);
  });

  it('lets one that is on its way over the rim fall as it is, when their time is up', () => {
    const sim = caged();
    const { tick } = sprung(sim);
    const unit = stateOf(sim).units.find((entry) => entry.kind === 'phantom')!;
    unit.state = 'falling';
    unit.goneTick = tick + LIFE + 5;
    runTicks(sim, tick + LIFE - sim.world.tick);
    const events = runTicks(sim, 5);
    expect(ofType(events, 'unitDied').filter((event) => event.unit === unit.id)).toMatchObject([
      { tick: tick + LIFE + 5, cause: 'fell' },
    ]);
  });

  it('lets them fade when the raid is over, and never sends them into a Garrison Hall', () => {
    const sim = caged({ more: [at('garrisonHall', 26, 13)] });
    sprung(sim);
    const ids = phantomsOf(sim).map((unit) => unit.id);
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'raidEnded')).toHaveLength(1);
    expect(
      ofType(events, 'unitDied')
        .filter((event) => ids.includes(event.unit))
        .map((event) => event.cause),
    ).toEqual(ids.map(() => 'faded'));
    expect(phantomsOf(sim)).toEqual([]);
    expect(sim.world.zones).toEqual([]);
    expect(sim.world.players[1]!.garrison).toEqual([]);
  });

  it('has one that was on its way over the rim fall, when the raid is over', () => {
    const sim = caged();
    sprung(sim);
    const unit = stateOf(sim).units.find((entry) => entry.kind === 'phantom')!;
    unit.state = 'falling';
    unit.goneTick = sim.world.tick + 100;
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'unitDied').filter((event) => event.unit === unit.id)).toMatchObject([
      { cause: 'fell' },
    ]);
  });

  it('keeps each cage’s phantoms to its own time', () => {
    // A second cage, set off later, keeps its phantoms after the first one's fade.
    const sim = caged({ more: [at('phantomCage', 33, 25)] });
    const { tick } = sprung(sim);
    waiting(sim, 'kindling', 33_500, 25_500);
    runTicks(sim, 10 + FUSE);
    expect(phantomsOf(sim)).toHaveLength(2 * PHANTOMS.count);
    const [, second] = sim.world.zones;
    runTicks(sim, tick + LIFE - sim.world.tick);
    expect(phantomsOf(sim).map((unit) => unit.squad)).toEqual(
      Array.from({ length: PHANTOMS.count }, () => second!.id),
    );
  });

  it('releases whatever unit the data names, as many as it says', () => {
    const data = dataWith({
      structures: {
        phantomCage: {
          trap: { ...CAGE, effect: { ...PHANTOMS, unitType: 'kindling', count: 7 } },
        },
      },
    });
    const sim = caged({ data });
    sprung(sim);
    expect(phantomsOf(sim).map((unit) => unit.type)).toEqual(Array(7).fill('kindling'));
  });
});
