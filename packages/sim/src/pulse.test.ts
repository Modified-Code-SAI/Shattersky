/**
 * A defense whose weapon is a pulse: the Repulsor Pylon, whose shockwave goes
 * out all round it and throws troops on the ground outward.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Facing,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import { at, dataWith, duel, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const m = fixedFromMilli;
const QUARTER = ANGLE_TURN / 4;

const PYLON = structureDef('repulsorPylon');
const WEAPON = PYLON.weapon!;
const DAMAGE = PYLON.levels[0]!.damage!;
const PUSH = WEAPON.knockback!;
const WINDUP = ticksFromMs(WEAPON.windupMs);
const COOLDOWN = ticksFromMs(WEAPON.cooldownMs);
/** From its middle: half its base, and its range. */
const RADIUS = 1000 + WEAPON.rangeMilli;

/** A raider that stands where it is put: it is held still, so only a defense moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Seat 1's island with a Repulsor Pylon on the tiles (20, 20) to (21, 21), and what else is given. */
function defended(
  facing: Facing = 0,
  more: ReturnType<typeof at>[] = [],
  data: GameData = GAME_DATA,
): { sim: Simulation; pylon: SimStructure } {
  const sim = createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      {
        tier: 5,
        layout: [at('starheart', 20, 10), { ...at('repulsorPylon', 20, 20), facing }, ...more],
      },
    ),
    data,
  );
  const pylon = stateOf(sim).structures.find((structure) => structure.type === 'repulsorPylon')!;
  return { sim, pylon };
}

/** The pylon with something about its weapon changed. */
const withWeapon = (change: Partial<typeof WEAPON>): GameData =>
  dataWith({ structures: { repulsorPylon: { weapon: { ...WEAPON, ...change } } } });

describe('the Repulsor Pylon', () => {
  it('sends a wave out a wind-up after a raider on the ground comes in reach, and again every cooldown', () => {
    const { sim, pylon } = defended();
    // Three tiles east of its middle. It is too heavy to be thrown, so it stays.
    const raider = held(sim, 'cragback', 24_000, 21_000);
    // Its ring starts to drop at once.
    const started = sim.step([]);
    expect(ofType(started, 'structureWindup')).toEqual([
      {
        tick: 1,
        type: 'structureWindup',
        structure: pylon.id,
        structureType: 'repulsorPylon',
        island: 1,
        target: raider.id,
        strikeTick: 1 + WINDUP,
      },
    ]);
    expect(pylon.strikeTick).toBe(1 + WINDUP);
    expect(ofType([...started, ...runTicks(sim, WINDUP - 1)], 'pulseStruck')).toEqual([]);
    expect(ofType(sim.step([]), 'pulseStruck')).toEqual([
      {
        tick: 1 + WINDUP,
        type: 'pulseStruck',
        visual: 'repulsorWave',
        island: 1,
        source: pylon.id,
        at: { x: m(21_000), y: m(21_000) },
        radius: m(RADIUS),
      },
    ]);
    expect(pylon.target).toBe(raider.id);
    expect(pylon.strikeTick).toBeNull();
    // The next wave comes a cooldown after the last was begun.
    const later = runTicks(sim, 2 * COOLDOWN);
    expect(ofType(later, 'structureWindup').map((event) => event.tick)).toEqual([
      1 + COOLDOWN,
      1 + 2 * COOLDOWN,
    ]);
    expect(ofType(later, 'pulseStruck').map((event) => event.tick)).toEqual([
      1 + WINDUP + COOLDOWN,
      1 + WINDUP + 2 * COOLDOWN,
    ]);
  });

  it('sends the wave at once, with no warning, when its weapon has no wind-up', () => {
    const { sim, pylon } = defended(0, [], withWeapon({ windupMs: 0 }));
    held(sim, 'cragback', 24_000, 21_000);
    const events = sim.step([]);
    expect(ofType(events, 'structureWindup')).toEqual([]);
    expect(ofType(events, 'pulseStruck')).toMatchObject([{ tick: 1, source: pylon.id }]);
    expect(pylon.strikeTick).toBeNull();
  });

  it('throws everyone on the ground straight away from its middle, and harms each a little', () => {
    const { sim } = defended();
    const east = held(sim, 'kindling', 23_000, 22_500);
    const west = held(sim, 'glintshot', 18_500, 21_000);
    const north = held(sim, 'tuskram', 21_000, 18_200);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toEqual([
      expect.objectContaining({
        unit: east.id,
        direction: fx.atan2(m(1_500), m(2_000)),
        speed: m(Math.trunc(PUSH / unitDef('kindling').mass)),
      }),
      expect.objectContaining({
        unit: west.id,
        direction: ANGLE_TURN / 2,
        speed: m(Math.trunc(PUSH / unitDef('glintshot').mass)),
      }),
      expect.objectContaining({
        unit: north.id,
        direction: 3 * QUARTER,
        speed: m(Math.trunc(PUSH / unitDef('tuskram').mass)),
      }),
    ]);
    for (const unit of [east, west, north]) {
      expect(unit.hp).toBe(unit.maxHp - DAMAGE);
      expect(unit.state).toBe('airborne');
    }
  });

  it('reaches its range from its side, all round, a body that only leans in too', () => {
    // A Kindling is a quarter of a tile across the middle: the wave reaches one
    // whose middle is within 3.75 tiles of the pylon's.
    const near = defended();
    const leaning = held(near.sim, 'kindling', 24_700, 21_000);
    expect(ofType(runTicks(near.sim, 1 + WINDUP), 'pulseStruck')).toHaveLength(1);
    expect(leaning.state).toBe('airborne');

    const far = defended();
    const clear = held(far.sim, 'kindling', 24_800, 21_000);
    // The wave is a circle, not the shape of the pylon's base: this one is 2.7
    // tiles from its side and 3.81 from its middle.
    const corner = held(far.sim, 'kindling', 24_700, 21_900);
    expect(ofType(runTicks(far.sim, 2 * COOLDOWN), 'pulseStruck')).toEqual([]);
    expect(far.pylon.target).toBeNull();
    expect(clear.hp).toBe(clear.maxHp);
    expect(corner.hp).toBe(corner.maxHp);

    // Off its corner the reach is the same as off its side.
    const diagonal = defended();
    const inside = held(diagonal.sim, 'kindling', 23_600, 23_600);
    expect(ofType(runTicks(diagonal.sim, 1 + WINDUP), 'pulseStruck')).toHaveLength(1);
    expect(inside.hp).toBe(inside.maxHp - DAMAGE);
  });

  it('leaves a flyer alone, and does not wake for one', () => {
    const { sim, pylon } = defended();
    const flyer = held(sim, 'thunderManta', 23_000, 21_000);
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'pulseStruck')).toEqual([]);
    expect(pylon.target).toBeNull();

    // One on foot wakes it. The wave passes under the flyer.
    const onFoot = held(sim, 'kindling', 23_000, 22_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'pulseStruck')).toHaveLength(1);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: onFoot.id }]);
    expect(flyer.hp).toBe(flyer.maxHp);
    expect(flyer.pos).toEqual({ x: m(23_000), y: m(21_000) });
  });

  it('harms what is heavy, and does not move it', () => {
    const { sim } = defended();
    const heavy = [
      held(sim, 'cragback', 23_500, 21_000),
      held(sim, 'colossus', 21_000, 24_000),
      held(sim, 'siegeTortoise', 18_500, 20_000),
    ];
    const stood = heavy.map((unit) => ({ ...unit.pos }));
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toEqual([]);
    expect(ofType(events, 'unitDamaged').map((event) => event.unit)).toEqual(
      heavy.map((unit) => unit.id),
    );
    heavy.forEach((unit, i) => {
      expect(unit.hp, unit.type).toBe(unit.maxHp - DAMAGE);
      expect(unit.pos, unit.type).toEqual(stood[i]);
    });
  });

  it('harms nothing of its own side', () => {
    // A wall and a Bolt Turret stand in the wave.
    const { sim } = defended(0, [at('wall', 23, 20), at('boltTurret', 18, 22)]);
    held(sim, 'cragback', 23_500, 22_500);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'pulseStruck')).toHaveLength(1);
    expect(ofType(events, 'structureDamaged')).toEqual([]);
    for (const structure of stateOf(sim).structures) {
      expect(structure.hp, structure.type).toBe(structure.maxHp);
    }
  });

  it('counts its range from the nearer pair of its sides, whatever its shape and facing', () => {
    // A pylon two tiles across and four deep.
    const data = dataWith({ structures: { repulsorPylon: { footprint: { w: 2, h: 4 } } } });
    const upright = defended(0, [], data);
    held(upright.sim, 'cragback', 23_000, 22_000);
    expect(ofType(runTicks(upright.sim, 1 + WINDUP), 'pulseStruck')).toMatchObject([
      { at: { x: m(21_000), y: m(22_000) }, radius: m(RADIUS) },
    ]);
    // Turned a quarter, it is four across and two deep.
    const turned = defended(1, [], data);
    held(turned.sim, 'cragback', 22_000, 23_000);
    expect(ofType(runTicks(turned.sim, 1 + WINDUP), 'pulseStruck')).toMatchObject([
      { at: { x: m(22_000), y: m(21_000) }, radius: m(RADIUS) },
    ]);
  });

  it('throws a light troop near the rim off the island', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { tier: 5, layout: [at('starheart', 20, 10), at('repulsorPylon', 36, 21)] },
      ),
    );
    // Three tiles from the pylon's middle, and four from the rim.
    const raider = held(sim, 'kindling', 40_000, 22_000);
    const events = runTicks(sim, 80);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: raider.id }]);
    expect(ofType(events, 'unitDied')).toMatchObject([{ unit: raider.id, cause: 'fell' }]);
  });

  it('strikes whoever is in reach when its wind-up ends, or nobody', () => {
    const { sim, pylon } = defended();
    const first = held(sim, 'kindling', 23_000, 21_000);
    const second = held(sim, 'kindling', 30_000, 30_000);
    expect(ofType(runTicks(sim, 2), 'pulseStruck')).toEqual([]);
    expect(pylon.strikeTick).toBe(1 + WINDUP);
    // The one that set it off steps out of reach, and another steps in.
    first.pos.x = m(28_000);
    second.pos.x = m(21_000);
    second.pos.y = m(23_500);
    const events = runTicks(sim, WINDUP - 1);
    expect(ofType(events, 'pulseStruck').map((event) => event.tick)).toEqual([1 + WINDUP]);
    expect(ofType(events, 'unitKnockedBack').map((event) => event.unit)).toEqual([second.id]);
    expect(first.hp).toBe(first.maxHp);

    const empty = defended();
    const only = held(empty.sim, 'kindling', 23_000, 21_000);
    runTicks(empty.sim, 2);
    only.pos.x = m(28_000);
    const wasted = runTicks(empty.sim, WINDUP - 1);
    expect(ofType(wasted, 'pulseStruck')).toHaveLength(1);
    expect(ofType(wasted, 'unitKnockedBack')).toEqual([]);
    expect(only.hp).toBe(only.maxHp);
  });

  it('reaches the air when its weapon does, and throws a flyer on its middle the way it faces', () => {
    const data = withWeapon({ hits: 'both' });
    const { sim } = defended(3, [], data);
    const above = held(sim, 'thunderManta', 21_000, 21_000);
    const beside = held(sim, 'thunderManta', 21_000, 23_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: above.id, direction: 3 * QUARTER },
      { unit: beside.id, direction: QUARTER },
    ]);
    expect(above.hp).toBe(above.maxHp - DAMAGE);
  });

  it('does nothing while it lies in ruins', () => {
    const { sim, pylon } = defended();
    const raider = held(sim, 'kindling', 23_000, 21_000);
    pylon.hp = 0;
    pylon.state = 'destroyed';
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'pulseStruck')).toEqual([]);
    expect(raider.hp).toBe(raider.maxHp);
  });
});
