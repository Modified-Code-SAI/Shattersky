/**
 * Defenses whose weapon is a cone: the Shard Scatterer, which bursts at a
 * raider, and the Gale Horn, which does not turn and blows the way it faces.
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
const EAST = 0;
const QUARTER = ANGLE_TURN / 4;

/** A raider that stands where it is put: it is held still, so only a defense moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Seat 1's island with one defense on the tiles (20, 20) and (21, 21), and what else is given. */
function defended(
  type: string,
  facing: Facing = 0,
  more: ReturnType<typeof at>[] = [],
  data: GameData = GAME_DATA,
): { sim: Simulation; defense: SimStructure } {
  const sim = createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      {
        tier: 5,
        layout: [at('starheart', 20, 10), { ...at(type, 20, 20), facing }, ...more],
      },
    ),
    data,
  );
  const defense = stateOf(sim).structures.find((structure) => structure.type === type)!;
  return { sim, defense };
}

describe('the Shard Scatterer', () => {
  const SCATTERER = structureDef('shardScatterer');
  const WEAPON = SCATTERER.weapon!;
  const WIDTH = WEAPON.delivery.kind === 'cone' ? WEAPON.delivery.widthMilli : 0;
  const DAMAGE = SCATTERER.levels[0]!.damage!;
  const WINDUP = ticksFromMs(WEAPON.windupMs);
  const COOLDOWN = ticksFromMs(WEAPON.cooldownMs);

  it('bursts at the nearest raider, a wind-up after it takes aim', () => {
    const { sim, defense } = defended('shardScatterer');
    // Three tiles east of its side. A Thunder Manta further off does not draw its aim.
    const nearest = held(sim, 'cragback', 25_000, 21_000);
    held(sim, 'thunderManta', 26_200, 20_600);
    expect(ofType(runTicks(sim, WINDUP), 'coneStruck')).toEqual([]);
    expect(defense.target).toBe(nearest.id);
    expect(ofType(sim.step([]), 'coneStruck')).toEqual([
      {
        tick: 1 + WINDUP,
        type: 'coneStruck',
        visual: 'shardBurst',
        island: 1,
        source: defense.id,
        // From its middle, near its top.
        from: { x: m(21_000), y: m(21_000), z: fx.scale(m(SCATTERER.heightMilli), 4, 5) },
        direction: EAST,
        // Its range is counted from its side: a tile from its middle here.
        length: m(1000 + WEAPON.rangeMilli + 100),
        width: m(WIDTH),
      },
    ]);
    // The next burst comes a cooldown after the first was begun.
    const later = ofType(runTicks(sim, COOLDOWN), 'coneStruck');
    expect(later.map((event) => event.tick)).toEqual([1 + WINDUP + COOLDOWN]);
  });

  it('harms every raider in the cone, on the ground and in the air, and nothing of its own', () => {
    const { sim, defense } = defended('shardScatterer', 0, [at('wall', 23, 20)]);
    const tank = held(sim, 'cragback', 25_000, 21_000);
    // Behind the tank, which shields nobody, and a flyer beside it.
    const behind = held(sim, 'kindling', 26_300, 21_400);
    const flyer = held(sim, 'thunderManta', 26_200, 20_600);
    // In its range, and out of the cone.
    const beside = held(sim, 'kindling', 24_500, 24_500);
    const whole = [tank, behind, flyer, beside].map((unit) => unit.hp);
    runTicks(sim, 1 + WINDUP);
    expect(tank.hp).toBe(whole[0]! - DAMAGE);
    expect(behind.hp).toBe(whole[1]! - DAMAGE);
    expect(flyer.hp).toBe(whole[2]! - DAMAGE);
    expect(beside.hp).toBe(whole[3]!);
    for (const structure of stateOf(sim).structures) {
      expect(structure.hp, structure.type).toBe(structure.maxHp);
    }
    expect(defense.target).toBe(tank.id);
  });

  it('counts its reach from the side of it that is nearest the raider', () => {
    const { sim, defense } = defended('shardScatterer');
    // Off its south-east corner, which is the square root of two tiles from its middle.
    const raider = held(sim, 'kindling', 25_000, 25_000);
    const whole = raider.hp;
    const [burst] = ofType(runTicks(sim, 1 + WINDUP), 'coneStruck');
    expect(burst).toMatchObject({
      source: defense.id,
      direction: ANGLE_TURN / 8,
      length: fx.add(fx.length(m(1000), m(1000)), m(WEAPON.rangeMilli + 100)),
    });
    expect(raider.hp).toBe(whole - DAMAGE);
  });

  it('bursts at a flyer right above it, and the way it faces at one above its middle', () => {
    const over = defended('shardScatterer');
    const manta = held(over.sim, 'thunderManta', 21_000, 21_400);
    const whole = manta.hp;
    const [burst] = ofType(runTicks(over.sim, 1 + WINDUP), 'coneStruck');
    // South, towards the flyer, with its range counted from where the flyer is.
    expect(burst).toMatchObject({
      direction: QUARTER,
      length: fx.add(fx.length(m(0), m(400)), m(WEAPON.rangeMilli + 100)),
    });
    expect(manta.hp).toBe(whole - DAMAGE);

    const middle = defended('shardScatterer', 3);
    const above = held(middle.sim, 'thunderManta', 21_000, 21_000);
    const [faced] = ofType(runTicks(middle.sim, 1 + WINDUP), 'coneStruck');
    expect(faced).toMatchObject({ direction: 3 * QUARTER });
    expect(above.hp).toBe(whole - DAMAGE);
  });

  it('holds its burst when the raider it aimed at is gone', () => {
    const { sim } = defended('shardScatterer');
    const raider = held(sim, 'cragback', 25_000, 21_000);
    const other = held(sim, 'kindling', 25_500, 21_500);
    runTicks(sim, 2);
    // The Cragback is thrown clear of its range. The Kindling still stands in the cone.
    raider.pos.x = m(35_000);
    expect(ofType(runTicks(sim, WINDUP), 'coneStruck')).toEqual([]);
    expect(other.hp).toBe(other.maxHp);
  });
});

describe('the Gale Horn', () => {
  const HORN = structureDef('galeHorn');
  const WEAPON = HORN.weapon!;
  const WIDTH = WEAPON.delivery.kind === 'cone' ? WEAPON.delivery.widthMilli : 0;
  const PUSH = WEAPON.knockback!;
  const WINDUP = ticksFromMs(WEAPON.windupMs);
  const COOLDOWN = ticksFromMs(WEAPON.cooldownMs);
  /** From its middle: half its base, its range, and the cone's tenth of a tile. */
  const LENGTH = 1000 + WEAPON.rangeMilli + 100;

  it('waits for a raider in the cone it faces, and never turns to one beside it', () => {
    const { sim, defense } = defended('galeHorn');
    // South of it and north of it, well within its range, and behind it.
    held(sim, 'kindling', 21_000, 24_000);
    held(sim, 'kindling', 21_000, 18_000);
    held(sim, 'kindling', 18_000, 21_000);
    expect(ofType(runTicks(sim, 3 * COOLDOWN), 'coneStruck')).toEqual([]);
    expect(defense.target).toBeNull();

    // One comes into the cone, to the east.
    const inFront = held(sim, 'cragback', 25_000, 21_000);
    const tick = sim.world.tick;
    expect(ofType(runTicks(sim, WINDUP), 'coneStruck')).toEqual([]);
    expect(defense.target).toBe(inFront.id);
    expect(ofType(sim.step([]), 'coneStruck')).toEqual([
      {
        tick: tick + 1 + WINDUP,
        type: 'coneStruck',
        visual: 'galeWind',
        island: 1,
        source: defense.id,
        from: { x: m(21_000), y: m(21_000), z: fx.scale(m(HORN.heightMilli), 4, 5) },
        direction: EAST,
        length: m(LENGTH),
        width: m(WIDTH),
      },
    ]);
    // It blows again a cooldown later, for as long as somebody is in the cone.
    const later = ofType(runTicks(sim, COOLDOWN), 'coneStruck');
    expect(later.map((event) => event.tick)).toEqual([tick + 1 + WINDUP + COOLDOWN]);
  });

  it('shoves what is light away from it, on the ground and in the air, and does no harm', () => {
    const { sim } = defended('galeHorn');
    const light = held(sim, 'kindling', 24_000, 21_900);
    const flyer = held(sim, 'thunderManta', 26_000, 21_000);
    const heavy = held(sim, 'cragback', 23_500, 20_500);
    const whale = held(sim, 'skywhale', 24_500, 19_600);
    const beside = held(sim, 'kindling', 24_000, 24_500);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toEqual([
      expect.objectContaining({
        unit: light.id,
        // Straight away from the horn's middle.
        direction: fx.atan2(m(900), m(3_000)),
        speed: m(Math.trunc(PUSH / unitDef('kindling').mass)),
      }),
      expect.objectContaining({
        unit: flyer.id,
        direction: EAST,
        speed: m(Math.trunc(PUSH / unitDef('thunderManta').mass)),
      }),
    ]);
    expect(ofType(events, 'unitDamaged')).toEqual([]);
    for (const unit of [light, flyer, heavy, whale, beside]) expect(unit.hp).toBe(unit.maxHp);
    expect(light.state).toBe('airborne');
    expect(flyer.state).toBe('airborne');
    // The heavy ones stand where they stood, and so does the one outside the cone.
    expect(heavy.pos).toEqual({ x: m(23_500), y: m(20_500) });
    expect(whale.pos).toEqual({ x: m(24_500), y: m(19_600) });
    expect(beside.state).not.toBe('airborne');
  });

  it('blows the way it was built to face', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const { sim, defense } = defended('galeHorn', facing);
      const direction = facing * QUARTER;
      // Three tiles from its middle the way it faces, and three tiles a quarter turn on.
      const ahead = (turn: number, type: string): SimUnit =>
        held(
          sim,
          type,
          21_000 + 3 * Math.round(fx.cos(turn) / 65.536),
          21_000 + 3 * Math.round(fx.sin(turn) / 65.536),
        );
      const inFront = ahead(direction, 'kindling');
      const aside = ahead((direction + QUARTER) % ANGLE_TURN, 'kindling');
      const events = runTicks(sim, 1 + WINDUP);
      expect(ofType(events, 'coneStruck'), `facing ${facing}`).toMatchObject([
        { source: defense.id, direction, length: m(LENGTH) },
      ]);
      expect(ofType(events, 'unitKnockedBack').map((event) => event.unit)).toEqual([inFront.id]);
      expect(aside.state).not.toBe('airborne');
    }
  });

  it('counts its range from the side it faces, whatever its shape', () => {
    // A horn two tiles deep the way it faces, and four across.
    const data = dataWith({ structures: { galeHorn: { footprint: { w: 2, h: 4 } } } });
    for (const facing of [0, 1] as const) {
      const { sim } = defended('galeHorn', facing, [], data);
      // Three tiles in front of its middle, which is not where a square one has it.
      const x = facing === 0 ? 24_000 : 22_000;
      const y = facing === 0 ? 22_000 : 24_000;
      held(sim, 'kindling', x, y);
      const [wind] = ofType(runTicks(sim, 1 + WINDUP), 'coneStruck');
      expect(wind, `facing ${facing}`).toMatchObject({
        direction: facing * QUARTER,
        length: m(LENGTH),
      });
    }
  });

  it('blows on whoever is in the cone when the wind-up ends, or on nobody', () => {
    const { sim } = defended('galeHorn');
    const first = held(sim, 'kindling', 24_000, 21_000);
    const second = held(sim, 'kindling', 30_000, 30_000);
    runTicks(sim, 2);
    // The one that set it off steps out of the cone, and another steps in.
    first.pos.y = m(26_000);
    second.pos.x = m(25_000);
    second.pos.y = m(21_500);
    const events = runTicks(sim, WINDUP);
    expect(ofType(events, 'coneStruck')).toHaveLength(1);
    expect(ofType(events, 'unitKnockedBack').map((event) => event.unit)).toEqual([second.id]);

    const empty = defended('galeHorn');
    const only = held(empty.sim, 'kindling', 24_000, 21_000);
    runTicks(empty.sim, 2);
    only.pos.y = m(26_000);
    const wasted = runTicks(empty.sim, WINDUP);
    expect(ofType(wasted, 'coneStruck')).toHaveLength(1);
    expect(ofType(wasted, 'unitKnockedBack')).toEqual([]);
  });

  it('blows a light troop near the rim off the island', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { tier: 5, layout: [at('starheart', 20, 10), at('galeHorn', 36, 21)] },
      ),
    );
    // Two tiles from the rim, in front of a horn that faces it.
    const raider = held(sim, 'kindling', 42_000, 22_000);
    const events = runTicks(sim, 80);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: raider.id }]);
    expect(ofType(events, 'unitDied')).toMatchObject([{ unit: raider.id, cause: 'fell' }]);
  });

  it('wakes for whoever its wind would reach, a body that only leans into the cone too', () => {
    const { sim, defense } = defended('galeHorn');
    // Five tiles along the cone it is 1.64 tiles to either side of its middle.
    // A Kindling 2.2 tiles aside is clear of it by more than its own body.
    held(sim, 'kindling', 26_000, 23_200);
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'coneStruck')).toEqual([]);
    expect(defense.target).toBeNull();

    // One 1.8 tiles aside has its middle outside the cone and its body in it.
    const leaning = held(sim, 'kindling', 26_000, 22_800);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'coneStruck')).toHaveLength(1);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: leaning.id }]);
  });

  it('wakes only for a raider on a layer its wind can reach', () => {
    const data = dataWith({ structures: { galeHorn: { weapon: { ...WEAPON, hits: 'air' } } } });
    const { sim, defense } = defended('galeHorn', 0, [], data);
    const onFoot = held(sim, 'kindling', 24_000, 21_000);
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'coneStruck')).toEqual([]);
    expect(defense.target).toBeNull();

    const flyer = held(sim, 'thunderManta', 25_000, 21_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'coneStruck')).toHaveLength(1);
    // The wind goes over the head of the one on foot.
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: flyer.id }]);
    expect(onFoot.pos).toEqual({ x: m(24_000), y: m(21_000) });
  });

  it('turns to its target like any defense when its cone is not fixed', () => {
    const delivery = WEAPON.delivery;
    if (delivery.kind !== 'cone') throw new Error('The Gale Horn has no cone.');
    const turning = { ...WEAPON, delivery: { ...delivery, fixed: false } };
    const data = dataWith({ structures: { galeHorn: { weapon: turning } } });
    // It faces east, and the raider is south of it.
    const { sim, defense } = defended('galeHorn', 0, [], data);
    const raider = held(sim, 'cragback', 21_000, 24_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(defense.target).toBe(raider.id);
    expect(ofType(events, 'coneStruck')).toMatchObject([{ direction: QUARTER }]);
  });

  it('does nothing while it lies in ruins', () => {
    const { sim, defense } = defended('galeHorn');
    held(sim, 'kindling', 24_000, 21_000);
    defense.hp = 0;
    defense.state = 'destroyed';
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'coneStruck')).toEqual([]);
  });
});
