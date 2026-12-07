/**
 * Sol Maren, Daybreak: Hardlight Wall, Radiance and Dawnbreak.
 */
import { GAME_DATA, type ParagonPowerDef } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type EntityId,
  type MatchSetup,
  type SimEvent,
  type Simulation,
  type Vec3,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf } from './bodies.ts';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimProjectile, SimStructure, SimUnit, SimZone } from './state.ts';
import { at, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const SOL = GAME_DATA.paragons.find((def) => def.id === 'solMaren')!;
const [WALL, RADIANCE, DAWN] = SOL.powers as [ParagonPowerDef, ParagonPowerDef, ParagonPowerDef];
const FALL_TICKS = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);
/** The middle of an island, where she stands at home. */
const MIDDLE = 22_000;
const SHARDS = { skystone: 0, aether: 0, starshards: 10 };
const WALL_TICKS = ticksFromMs(WALL.durationMs!);
const DAWN_TICKS = ticksFromMs(DAWN.durationMs!);

function power(slot: 0 | 1 | 2, x?: number, y?: number): Command {
  return {
    type: 'useParagonPower',
    slot,
    at: x === undefined || y === undefined ? null : spot(x, y),
    target: null,
  };
}

/** Seat 1's Sol at home, while seat 0 raids its island with squads still to send. */
function atHome(layout = [] as ReturnType<typeof at>[], tier = 1, resources = SHARDS): Simulation {
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      { paragon: 'solMaren', tier, resources, layout },
    ),
  );
}

/** Seat 0's Sol on a raid on seat 1, landed at (22, 3), due south of the middle. */
function onRaid(setup: MatchSetup): Simulation {
  const sim = createSim(setup);
  sim.step([from(0, { type: 'landParagon', at: spot(MIDDLE, 3_000) })]);
  runTicks(sim, FALL_TICKS);
  return sim;
}

function raidOn(
  layout: ReturnType<typeof at>[],
  tier = 1,
  resources = SHARDS,
  defenderTier = 1,
): Simulation {
  return onRaid(
    duel(
      { paragon: 'solMaren', tier, resources, squads: [{ unitType: 'kindling', count: 3 }] },
      { layout, tier: defenderTier },
    ),
  );
}

function solOf(sim: Simulation, seat: number): SimUnit {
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

/** Lets a held Paragon use a power, and holds it again once the power has taken effect. */
function use(sim: Simulation, unit: SimUnit, seat: number, command: Command): SimEvent[] {
  const slot = command.type === 'useParagonPower' ? command.slot : 0;
  unit.stunnedUntilTick = 0;
  const events = [
    ...sim.step([from(seat, command)]),
    ...runTicks(sim, ticksFromMs(SOL.powers[slot]!.windupMs!)),
  ];
  unit.stunnedUntilTick = 100_000;
  return events;
}

function zoneOf(sim: Simulation, ability: string): SimZone {
  return stateOf(sim).zones.find((zone) => zone.ability === ability)!;
}

function blowsOn(events: readonly SimEvent[], id: number, source: number | null): number[] {
  return ofType(events, 'unitDamaged')
    .filter((event) => event.unit === id && event.source === source)
    .map((event) => event.amount);
}

function point(x: number, y: number, z = 0): Vec3 {
  return { x: fixedFromMilli(x), y: fixedFromMilli(y), z: fixedFromMilli(z) };
}

/** A shot put in flight by hand, from one spot to another, on its way for `ticks` ticks. */
function shot(
  sim: Simulation,
  id: EntityId,
  fromDefender: boolean,
  start: Vec3,
  end: Vec3,
  ticks: number,
  target: EntityId | null = null,
  island = 1,
): SimProjectile {
  const tick = stateOf(sim).tick;
  return {
    id,
    visual: 'glintBolt',
    owner: fromDefender ? 1 : 0,
    island,
    from: start,
    to: end,
    launchTick: tick,
    landTick: tick + ticks,
    apex: fx.ZERO,
    target,
    source: 0,
    fromDefender,
    damage: 50,
    bonus: [],
    splash: fx.ZERO,
    hits: 'both',
    knockback: 0,
  };
}

/** Where each shot ended: where it landed, and whether a wall stopped it. */
function endOf(events: readonly SimEvent[], id: EntityId): { at: Vec3; blocked: boolean } {
  const landed = ofType(events, 'projectileLanded').filter((event) => event.projectile === id);
  expect(landed).toHaveLength(1);
  const blocked = ofType(events, 'shotBlocked').filter((event) => event.projectile === id);
  return { at: landed[0]!.at, blocked: blocked.length > 0 };
}

/** How far a point on the ground is from a zone's ring. */
function offTheRing(zone: SimZone, where: Vec3): number {
  const far = fx.length(fx.sub(where.x, zone.at.x), fx.sub(where.y, zone.at.y));
  return Math.abs(far - zone.radius);
}

describe('Sol Maren', () => {
  it('is a light guardian with a wall, a healing pulse and a dawn, as the design has them', () => {
    expect(SOL).toMatchObject({
      name: 'Sol Maren',
      title: 'Daybreak',
      archetype: 'Light guardian',
      layer: 'ground',
    });
    expect(SOL.attack.delivery).toEqual({ kind: 'instant', visual: 'dawnRay' });
    expect(WALL).toMatchObject({
      name: 'Hardlight Wall',
      slot: 0,
      unlockTier: 1,
      targeting: 'point',
      durationMs: 6000,
    });
    expect(RADIANCE).toMatchObject({ name: 'Radiance', slot: 1, unlockTier: 2, targeting: 'none' });
    expect(RADIANCE.params.heal).toBeGreaterThan(0);
    expect(DAWN).toMatchObject({
      name: 'Dawnbreak',
      slot: 2,
      unlockTier: 3,
      targeting: 'none',
      durationMs: 4000,
      cost: { starshards: 10 },
    });
  });
});

describe('Hardlight Wall', () => {
  it('raises a ring of hardlight that stops the shots of her foes, for as long as it lasts', () => {
    // A turret, out of reach of her where she landed, shoots at her Kindling.
    const sim = raidOn([at('boltTurret', 21, 10)]);
    const sol = hold(solOf(sim, 0));
    const kindling = held(sim, 'kindling', MIDDLE, 7_000);
    const turret = stateOf(sim).structures[0]!;
    // Without the wall the shots find it.
    expect(blowsOn(runTicks(sim, 20), kindling.id, turret.id).length).toBeGreaterThan(0);

    use(sim, sol, 0, power(0, MIDDLE, 7_000));
    const wall = zoneOf(sim, 'hardlightWall');
    expect(wall).toMatchObject({
      owner: 0,
      island: 1,
      at: spot(MIDDLE, 7_000),
      radius: fixedFromMilli(WALL.radiusMilli!),
      endTick: wall.startTick + WALL_TICKS,
    });
    // What was past the ring when it went up still lands.
    runTicks(sim, 6);
    const during = runTicks(sim, wall.endTick - stateOf(sim).tick - 1);
    const fired = ofType(during, 'projectileFired').filter((event) => event.source === turret.id);
    // The last of them may meet it after it is gone.
    expect(fired.length).toBeGreaterThan(3);
    const blocked = ofType(during, 'shotBlocked');
    expect(blocked.length).toBeGreaterThanOrEqual(fired.length - 2);
    for (const event of blocked) {
      expect(event.zone).toBe(wall.id);
      // Where it met the ring, on the turret's side of it, and no lower than it flew.
      expect(offTheRing(wall, event.at)).toBeLessThan(fixedFromMilli(5));
      expect(event.at.y).toBeGreaterThan(wall.at.y);
      expect(endOf(during, event.projectile)).toEqual({ at: event.at, blocked: true });
    }
    expect(blowsOn(during, kindling.id, turret.id)).toEqual([]);

    // Once it is gone, they find their mark again.
    const after = runTicks(sim, 40);
    expect(stateOf(sim).zones).toEqual([]);
    expect(ofType(after, 'shotBlocked')).toEqual([]);
    expect(blowsOn(after, kindling.id, turret.id).length).toBeGreaterThan(0);
  });

  it('stops an instant shot that would cross it, on the tick it is fired', () => {
    // A Sunlance strikes at once, from 6.5 tiles off.
    const sim = raidOn([at('sunlance', 21, 12)], 1, SHARDS, 4);
    const sol = hold(solOf(sim, 0));
    const kindling = held(sim, 'kindling', MIDDLE + 500, 7_000);
    const sunlance = stateOf(sim).structures[0]!;
    expect(blowsOn(runTicks(sim, 20), kindling.id, sunlance.id).length).toBeGreaterThan(0);

    use(sim, sol, 0, power(0, MIDDLE + 500, 7_000));
    const wall = zoneOf(sim, 'hardlightWall');
    const during = runTicks(sim, WALL_TICKS - 2);
    const fired = ofType(during, 'projectileFired').filter((event) => event.source === sunlance.id);
    expect(fired.length).toBeGreaterThan(3);
    for (const event of fired) {
      expect(event.landTick).toBe(event.tick);
      const [stop] = ofType(during, 'shotBlocked').filter((e) => e.projectile === event.projectile);
      expect(stop).toMatchObject({ tick: event.tick, zone: wall.id });
      expect(offTheRing(wall, stop!.at)).toBeLessThan(fixedFromMilli(5));
    }
    expect(blowsOn(during, kindling.id, sunlance.id)).toEqual([]);
  });

  it('lets her own side shoot through it, and the island shoot from inside it to inside it', () => {
    const sim = raidOn([]);
    const sol = hold(solOf(sim, 0));
    use(sim, sol, 0, power(0, MIDDLE, 7_000));
    const wall = zoneOf(sim, 'hardlightWall');
    const ticks = 5;
    // Her side's, into it and out of it again.
    const own = shot(sim, 100_000, false, point(MIDDLE, 3_000), point(MIDDLE, 12_000), ticks);
    // The island's, from inside to inside.
    const within = shot(sim, 100_001, true, point(21_000, 7_000), point(23_000, 7_500), ticks);
    // The island's, from outside to outside, through the middle: it meets
    // the ring where it comes in.
    const through = shot(sim, 100_002, true, point(17_000, 7_000), point(27_000, 7_000), ticks);
    // The island's, from inside out.
    const out = shot(sim, 100_003, true, point(MIDDLE, 7_000), point(MIDDLE, 12_000), ticks);
    // The island's, out of its reach and on another island.
    const wide = shot(sim, 100_004, true, point(17_000, 11_000), point(27_000, 11_000), ticks);
    const away = shot(
      sim,
      100_005,
      true,
      point(17_000, 7_000),
      point(27_000, 7_000),
      ticks,
      null,
      0,
    );
    stateOf(sim).projectiles.push(own, within, through, out, wide, away);

    const events = runTicks(sim, ticks);
    for (const passed of [own, within, wide, away]) {
      expect(endOf(events, passed.id)).toEqual({ at: passed.to, blocked: false });
    }
    const crossed = endOf(events, through.id);
    expect(crossed.blocked).toBe(true);
    expect(crossed.at.y).toBe(fixedFromMilli(7_000));
    expect(Math.abs(crossed.at.x - fixedFromMilli(MIDDLE - WALL.radiusMilli!))).toBeLessThan(
      fixedFromMilli(5),
    );
    const left = endOf(events, out.id);
    expect(left.blocked).toBe(true);
    expect(offTheRing(wall, left.at)).toBeLessThan(fixedFromMilli(5));
    expect(left.at.y).toBeGreaterThan(wall.at.y);
  });

  it('stops a shot at the first ring it comes to, at the height and on the tick it gets there', () => {
    const sim = raidOn([]);
    const sol = hold(solOf(sim, 0));
    use(sim, sol, 0, power(0, MIDDLE, 7_000));
    const first = zoneOf(sim, 'hardlightWall');
    // A second ring of her side, overlapping the first to the east.
    const second = { ...first, id: 100_100, at: spot(MIDDLE + 2_000, 7_000) };
    stateOf(sim).zones.push(second);
    const r = WALL.radiusMilli!;
    // Through both in one tick, east, so it meets the first's ring before the second's.
    const both = shot(sim, 100_000, true, point(14_000, 7_000), point(30_000, 7_000), 2);
    // So fast it is outside the rings at every tick, though it passes through them.
    const fast = shot(sim, 100_001, true, point(7_000, 7_000), point(37_000, 7_000), 3);
    // On an arc two tiles high, north into the first ring, a tile a tick.
    const arc = {
      ...shot(sim, 100_002, true, point(MIDDLE, 1_000), point(MIDDLE, 13_000), 12),
      apex: fixedFromMilli(2_000),
    };
    // Fired before the rings went up, and already past them, flying on away.
    const tick = stateOf(sim).tick;
    const past = {
      ...shot(sim, 100_003, true, point(MIDDLE, 1_000), point(MIDDLE, 21_000), 20),
      launchTick: tick - 15,
      landTick: tick + 5,
    };
    stateOf(sim).projectiles.push(both, fast, arc, past);

    const events = runTicks(sim, 12);
    const stopOf = (id: EntityId) => ofType(events, 'shotBlocked').find((e) => e.projectile === id);
    for (const one of [both, fast]) {
      const stop = stopOf(one.id);
      expect(stop?.zone).toBe(first.id);
      expect(Math.abs(stop!.at.x - fixedFromMilli(MIDDLE - r))).toBeLessThan(fixedFromMilli(5));
    }
    // It meets the ring 3.5 tiles along its 12, in its fourth tick, as high as it has risen.
    const stop = stopOf(arc.id)!;
    expect(stop.zone).toBe(first.id);
    expect(stop.tick).toBe(arc.launchTick + 4);
    expect(Math.abs(stop.at.y - fixedFromMilli(7_000 - r))).toBeLessThan(fixedFromMilli(5));
    const share = (7_000 - r - 1_000) / 12_000;
    const risen = fixedFromMilli(Math.round(4 * 2_000 * share * (1 - share)));
    expect(Math.abs(stop.at.z - risen)).toBeLessThan(fixedFromMilli(5));
    expect(endOf(events, past.id)).toEqual({ at: past.to, blocked: false });
  });

  it('at home stops the raiders’ shots at the building it is raised over', () => {
    const sim = atHome([at('quarry', 21, 27)]);
    const sol = hold(solOf(sim, 1));
    const quarry = stateOf(sim).structures[0]!;
    use(sim, sol, 1, power(0, 22_500, 28_500));
    const centre = point(22_500, 28_500);
    // A raider's shot at it from outside the ring, and one from inside it.
    const outside = shot(sim, 100_000, false, point(22_500, 24_000), centre, 4, quarry.id);
    const inside = shot(sim, 100_001, false, point(22_500, 27_500), centre, 4, quarry.id);
    stateOf(sim).projectiles.push(outside, inside);
    const hp = quarry.hp;
    const events = runTicks(sim, 4);
    expect(endOf(events, outside.id).blocked).toBe(true);
    expect(endOf(events, inside.id).blocked).toBe(false);
    expect(quarry.hp).toBe(hp - inside.damage);
  });
});

describe('Radiance', () => {
  it('needs Ascension II', () => {
    expect(atHome([], 1).check(from(1, power(1)))).toBe('locked');
    expect(atHome([], 2).check(from(1, power(1)))).toBeNull();
  });

  it('heals her side round her at once, on the ground and in the air, and she as well', () => {
    const sim = raidOn([], 2);
    const sol = hold(solOf(sim, 0));
    const reach = RADIANCE.radiusMilli!;
    const heal = Math.trunc(
      (RADIANCE.params.heal! * SOL.levels[1]!.damage) / SOL.levels[0]!.damage,
    );
    const deep = held(sim, 'cragback', MIDDLE + 2_000, 3_000);
    const scratched = held(sim, 'kindling', MIDDLE, 3_000 + reach);
    const flyer = held(sim, 'thunderManta', MIDDLE - 2_000, 3_000);
    const whole = held(sim, 'kindling', MIDDLE - 1_000, 4_000);
    const far = held(sim, 'kindling', MIDDLE + reach + 1_000, 3_000);
    const guard = defenderIn(sim, 'kindling', MIDDLE + 1_000, 4_000);
    // One of hers falling off the island, near her.
    const falling = held(sim, 'kindling', MIDDLE + 1_000, 2_500);
    for (const unit of [sol, deep, flyer, far, guard, falling]) unit.hp = unit.maxHp - 3 * heal;
    scratched.hp = scratched.maxHp - 10;

    const events = [...sim.step([])];
    falling.state = 'falling';
    events.push(...use(sim, sol, 0, power(1)));
    for (const unit of [sol, deep, flyer]) expect(unit.hp).toBe(unit.maxHp - 2 * heal);
    expect(scratched.hp).toBe(scratched.maxHp);
    expect(whole.hp).toBe(whole.maxHp);
    // Not one out of its reach, nor one of her foes, nor one out of the fight.
    for (const unit of [far, guard, falling]) expect(unit.hp).toBe(unit.maxHp - 3 * heal);
    const [mended] = ofType(events, 'unitMended');
    expect(mended).toMatchObject({
      unit: sol.id,
      unitType: 'solMaren',
      island: 1,
      target: sol.id,
      at: { x: sol.pos.x, y: sol.pos.y },
    });
    expect(mended!.units).toEqual([sol.id, deep.id, scratched.id, flyer.id].sort((a, b) => a - b));
    expect(ofType(events, 'unitMended')).toHaveLength(1);
  });

  it('says nothing when nobody near her is hurt', () => {
    const sim = raidOn([], 2);
    const sol = hold(solOf(sim, 0));
    held(sim, 'kindling', MIDDLE + 1_000, 3_000);
    const events = use(sim, sol, 0, power(1));
    expect(ofType(events, 'paragonPowerUsed')).toHaveLength(1);
    expect(ofType(events, 'unitMended')).toEqual([]);
  });
});

describe('Dawnbreak', () => {
  it('needs Ascension III and ten Starshards', () => {
    expect(atHome([], 2).check(from(1, power(2)))).toBe('locked');
    const poor = { skystone: 0, aether: 0, starshards: 9 };
    expect(atHome([], 3, poor).check(from(1, power(2)))).toBe('notEnoughResources');
    expect(atHome([], 3).check(from(1, power(2)))).toBeNull();
  });

  it('keeps her side near her from harm, and dazzles the defenses it reaches, for 4 seconds', () => {
    // One turret near where she landed, and one out of the dawn's reach.
    const sim = raidOn([at('boltTurret', 22, 6), at('boltTurret', 27, 8)], 3);
    const sol = hold(solOf(sim, 0));
    const [near, far] = stateOf(sim).structures as [SimStructure, SimStructure];
    const lit = held(sim, 'kindling', MIDDLE + 2_500, 4_500);
    const dark = held(sim, 'kindling', MIDDLE + 6_000, 4_500);
    const guard = defenderIn(sim, 'kindling', MIDDLE - 1_500, 3_000);
    // A troop of seat 1's raiding seat 0's island, where the lit one stands on hers.
    const elsewhere = hold(
      newUnit(stateOf(sim), {
        kind: 'raider',
        type: 'kindling',
        level: 1,
        owner: 1,
        island: 0,
        squad: 0,
        x: lit.pos.x,
        y: lit.pos.y,
        height: fx.ZERO,
        facing: 0,
        hp: 1,
      }),
    );
    stateOf(sim).units.push(elsewhere);
    const firedBy = (events: readonly SimEvent[], id: number): number =>
      ofType(events, 'projectileFired').filter((event) => event.source === id).length;
    expect(firedBy(runTicks(sim, 20), near.id)).toBeGreaterThan(0);

    const cast = use(sim, sol, 0, power(2));
    expect(stateOf(sim).players[0]!.resources.starshards).toBe(0);
    expect(ofType(cast, 'paragonPowerUsed')[0]).toMatchObject({ power: 'dawnbreak', at: null });
    // The island's buildings are not hers to keep from harm.
    expect(near.wardedUntilTick).toBe(0);
    const dawn = zoneOf(sim, 'dawnbreak');
    expect(dawn).toMatchObject({
      owner: 0,
      island: 1,
      at: { x: sol.pos.x, y: sol.pos.y },
      radius: fixedFromMilli(DAWN.radiusMilli!),
      endTick: dawn.startTick + DAWN_TICKS,
    });
    // A shot of the island at each, and one of hers at the island's guard in it.
    const hit = (id: EntityId, target: SimUnit, fromDefender = true): SimProjectile => {
      const where = { x: target.pos.x, y: target.pos.y, z: fx.ZERO };
      return shot(sim, id, fromDefender, where, where, 2, target.id);
    };
    stateOf(sim).projectiles.push(
      hit(100_000, sol),
      hit(100_001, lit),
      hit(100_002, dark),
      hit(100_003, guard, false),
      { ...hit(100_005, elsewhere), island: 0 },
    );
    const hp = [sol.hp, lit.hp];
    const during = runTicks(sim, dawn.endTick - stateOf(sim).tick - 1);
    expect([sol.hp, lit.hp]).toEqual(hp);
    for (const unit of [sol, lit]) expect(blowsOn(during, unit.id, null)).toEqual([]);
    expect(blowsOn(during, dark.id, null)).toEqual([50]);
    expect(blowsOn(during, guard.id, null)).toEqual([50]);
    expect(blowsOn(during, elsewhere.id, null)).toEqual([50]);
    // The near turret does nothing in it. The far one shoots on.
    expect(firedBy(during, near.id)).toBe(0);
    expect(near.target).toBeNull();
    expect(firedBy(during, far.id)).toBeGreaterThan(0);

    // Once it is over, she can be harmed again and the turret sees again.
    runTicks(sim, 1);
    expect(stateOf(sim).zones).toEqual([]);
    stateOf(sim).projectiles.push(hit(100_004, lit));
    const after = runTicks(sim, 20);
    expect(blowsOn(after, lit.id, null)).toEqual([50]);
    expect(firedBy(after, near.id)).toBeGreaterThan(0);
  });

  it('at home keeps her buildings near her from harm, and leaves her own defenses be', () => {
    const sim = atHome(
      [at('quarry', 24, 21), at('boltTurret', 18, 22), at('stoneVault', 12, 30)],
      3,
    );
    const sol = hold(solOf(sim, 1));
    expect(sol.pos).toEqual(spot(MIDDLE, MIDDLE));
    const [quarry, turret, vault] = stateOf(sim).structures;
    const raider = held(sim, 'kindling', 21_000, 25_000);
    use(sim, sol, 1, power(2));
    const dawn = zoneOf(sim, 'dawnbreak');
    expect(quarry!.wardedUntilTick).toBe(dawn.endTick);
    expect(turret!.wardedUntilTick).toBe(dawn.endTick);
    expect(vault!.wardedUntilTick).toBe(0);

    const aimAt = (target: { id: EntityId }, x: number, y: number): SimProjectile =>
      shot(sim, 100_000 + target.id, false, point(x, y), point(x, y), 2, target.id);
    stateOf(sim).projectiles.push(aimAt(quarry!, 25_000, 22_000), aimAt(vault!, 13_000, 31_000));
    const hp = { quarry: quarry!.hp, vault: vault!.hp };
    const during = runTicks(sim, 20);
    expect(quarry!.hp).toBe(hp.quarry);
    expect(vault!.hp).toBe(hp.vault - 50);
    // Her own turret is not dazzled, and the raider in the dawn is not kept from harm.
    expect(
      ofType(during, 'projectileFired').filter((event) => event.source === turret!.id).length,
    ).toBeGreaterThan(0);
    expect(blowsOn(during, raider.id, turret!.id).length).toBeGreaterThan(0);
  });
});
