/**
 * Wind bending shots: a Gale Horn's blow and a Gust's beat carry the shots in
 * flight through them along the wind.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type EntityId,
  type MatchSetup,
  type Simulation,
  type Vec3,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimProjectile, SimUnit } from './state.ts';
import { at, dataWith, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const m = fixedFromMilli;
const HORN = GAME_DATA.structures.find((def) => def.id === 'galeHorn')!;
const WEAPON = HORN.weapon!;
const WINDUP = ticksFromMs(WEAPON.windupMs);
const GUST = GAME_DATA.invocations.find((def) => def.id === 'gust')!;
const EVERY = ticksFromMs(GUST.params.everyMs!);
const SHOT_MASS = GAME_DATA.rules.physics.shotMass;
const NORTH = ANGLE_TURN / 4;

/** A raider that stands where it is put: it is held still, so only a wind moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Seat 1's island with a Gale Horn on the tiles (20, 20) to (21, 21), facing east. */
function horned(data: GameData = GAME_DATA): Simulation {
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      { tier: 5, layout: [at('starheart', 20, 10), at('galeHorn', 20, 20)] },
    ),
    data,
  );
}

/** Seat 0 has two Gusts for seat 1's island, which has nothing on it but a Starheart. */
function gusty(data: GameData = GAME_DATA): Simulation {
  const setup: MatchSetup = duel(
    {
      tier: 5,
      invocations: [{ invocation: 'gust', count: 2 }],
      squads: [{ unitType: 'kindling', count: 1 }],
    },
    { tier: 5, layout: [at('starheart', 30, 30)] },
  );
  return createSim(setup, data);
}

function gust(x: number, y: number, direction: number): Command {
  return { type: 'castInvocation', invocation: 'gust', at: spot(x, y), direction };
}

/**
 * A shot put in flight by hand, that on the next tick has come `came` ticks of
 * its `span` and is at the spot (x, y) on the ground, flying `step`
 * thousandths of a tile a tick each way.
 */
function shotThrough(
  sim: Simulation,
  id: EntityId,
  fromDefender: boolean,
  x: number,
  y: number,
  step: readonly [number, number],
  came = 10,
  span = 20,
  island = 1,
  target: EntityId | null = null,
): SimProjectile {
  const launchTick = stateOf(sim).tick + 1 - came;
  const shot: SimProjectile = {
    id,
    visual: 'glintBolt',
    owner: fromDefender ? 1 : 0,
    island,
    from: { x: m(x - step[0] * came), y: m(y - step[1] * came), z: fx.ZERO },
    to: { x: m(x + step[0] * (span - came)), y: m(y + step[1] * (span - came)), z: fx.ZERO },
    launchTick,
    landTick: launchTick + span,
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
  stateOf(sim).projectiles.push(shot);
  return shot;
}

/** Where a shot is on the ground on a tick, by the line from its `from` to its `to`. */
function whereOn(shot: SimProjectile, tick: number): { x: number; y: number } {
  const share = fx.scale(fx.ONE, tick - shot.launchTick, shot.landTick - shot.launchTick);
  return {
    x: fx.add(shot.from.x, fx.mul(fx.sub(shot.to.x, shot.from.x), share)),
    y: fx.add(shot.from.y, fx.mul(fx.sub(shot.to.y, shot.from.y), share)),
  };
}

function copyOf(shot: SimProjectile): { from: Vec3; to: Vec3; target: EntityId | null } {
  return { from: { ...shot.from }, to: { ...shot.to }, target: shot.target };
}

describe('wind bending shots', () => {
  it('is in the game data: the Gale Horn is a wind, and a shot has a mass for it to push', () => {
    expect(WEAPON.delivery).toMatchObject({ kind: 'cone', fixed: true, wind: true });
    expect(SHOT_MASS).toBeGreaterThan(0);
    // Both bend a shot fast enough to matter.
    const least = GAME_DATA.rules.physics.knockbackMinMilliPerSec;
    expect(Math.trunc(WEAPON.knockback! / SHOT_MASS)).toBeGreaterThan(least);
    expect(Math.trunc(GUST.params.push! / SHOT_MASS)).toBeGreaterThan(least);
  });

  it('a Gale Horn bends the shots of its foes in its cone, away from it, for the rest of their flight', () => {
    const sim = horned();
    // A raider in the cone sets it off.
    const raider = held(sim, 'kindling', 25_000, 21_000);
    runTicks(sim, WINDUP);
    const tick = stateOf(sim).tick + 1;
    // A raider's shot crossing the cone half way along its flight, five tiles
    // east of the horn's middle, at the raider.
    const bent = shotThrough(sim, 100_000, false, 26_000, 21_500, [0, 400], 10, 20, 1, raider.id);
    // On an arc, two tiles high at its middle.
    bent.apex = m(2_000);
    // The island's own there, a raider's beside the cone and one on another island.
    const own = shotThrough(sim, 100_001, true, 26_000, 21_500, [0, 400]);
    const aside = shotThrough(sim, 100_002, false, 26_000, 25_000, [0, 400]);
    const away = shotThrough(sim, 100_003, false, 26_000, 21_500, [0, 400], 10, 20, 0);
    const before = [own, aside, away].map(copyOf);
    const was = copyOf(bent);

    const events = sim.step([]);
    expect(ofType(events, 'coneStruck')).toHaveLength(1);
    // Straight away from the horn's middle, as it throws units.
    const direction = fx.atan2(m(500), m(5_000));
    const [event] = ofType(events, 'shotBent');
    expect(ofType(events, 'shotBent')).toHaveLength(1);
    expect(event).toMatchObject({
      tick,
      projectile: bent.id,
      visual: 'glintBolt',
      island: 1,
      at: { x: m(26_000), y: m(21_500), z: m(2_000) },
      to: bent.to,
      direction,
    });
    // It drifts at the push over the shot's mass for the ten ticks it has left.
    const drift = Math.trunc(WEAPON.knockback! / SHOT_MASS) / 2;
    const moved = { x: fx.sub(bent.to.x, was.to.x), y: fx.sub(bent.to.y, was.to.y) };
    expect(Math.abs(fx.length(moved.x, moved.y) - m(drift))).toBeLessThan(m(5));
    expect(Math.abs(fx.atan2(moved.y, moved.x) - direction)).toBeLessThan(ANGLE_TURN / 1000);
    expect(bent.to.z).toBe(was.to.z);
    // Where it is now stays where it is, and it no longer follows the raider.
    const here = whereOn(bent, tick);
    expect(Math.abs(here.x - m(26_000))).toBeLessThan(m(1));
    expect(Math.abs(here.y - m(21_500))).toBeLessThan(m(1));
    expect(bent.target).toBeNull();
    expect([own, aside, away].map(copyOf)).toEqual(before);

    // It comes down where it now flies to.
    const after = runTicks(sim, 10);
    const [landed] = ofType(after, 'projectileLanded').filter((e) => e.projectile === bent.id);
    expect(landed!.at).toEqual(bent.to);
  });

  it('bends no shot with a horn whose wind does not reach the air', () => {
    const data = dataWith({ structures: { galeHorn: { weapon: { ...WEAPON, hits: 'ground' } } } });
    const sim = horned(data);
    held(sim, 'kindling', 25_000, 21_000);
    runTicks(sim, WINDUP);
    const shot = shotThrough(sim, 100_000, false, 26_000, 21_500, [0, 400]);
    const before = copyOf(shot);
    const events = sim.step([]);
    expect(ofType(events, 'coneStruck')).toHaveLength(1);
    expect(ofType(events, 'shotBent')).toEqual([]);
    expect(copyOf(shot)).toEqual(before);
  });

  it('a Gust bends every shot in it, of both sides, the way it blows, at every beat', () => {
    const sim = gusty();
    // East through the south half of the wind, slowly, a raider's and the island's.
    const theirs = shotThrough(sim, 100_000, false, 19_000, 12_500, [100, 0], 10, 40);
    const ours = shotThrough(sim, 100_001, true, 20_000, 11_500, [100, 0], 10, 40);
    // Out of its reach.
    const far = shotThrough(sim, 100_002, false, 26_000, 15_000, [100, 0], 10, 40);
    const before = copyOf(far);
    const was = copyOf(theirs);
    const tick = stateOf(sim).tick + 1;

    const events = [...sim.step([from(0, gust(20_000, 15_000, NORTH))]), ...runTicks(sim, 29)];
    const bends = ofType(events, 'shotBent');
    for (const shot of [theirs, ours]) {
      const mine = bends.filter((event) => event.projectile === shot.id);
      // On the tick it is cast and at the beats after, while the shot is in it.
      expect(mine.map((event) => event.tick)).toEqual([tick, tick + EVERY, tick + 2 * EVERY]);
      expect(new Set(mine.map((event) => event.direction))).toEqual(new Set([NORTH]));
    }
    expect(bends.filter((event) => event.projectile === far.id)).toEqual([]);
    expect(copyOf(far)).toEqual(before);
    // It comes down north of where it was going, and no farther east or west.
    const drift = Math.trunc(GUST.params.push! / SHOT_MASS);
    // 1.5 seconds of drift from the first beat, 1 from the second and 0.5 from the third.
    expect(Math.abs(theirs.to.y - was.to.y - m(3 * drift))).toBeLessThan(m(5));
    expect(Math.abs(theirs.to.x - was.to.x)).toBeLessThan(m(1));
  });

  it('takes a shot off the unit it was fired at', () => {
    const sim = gusty();
    // Too heavy for the wind to move.
    const raider = held(sim, 'cragback', 20_000, 17_000);
    // The island's shot north at it, half way there.
    shotThrough(sim, 100_000, true, 20_000, 14_000, [0, 300], 10, 20, 1, raider.id);
    const events = [...sim.step([from(0, gust(20_000, 15_000, NORTH))]), ...runTicks(sim, 12)];
    expect(ofType(events, 'shotBent')).toHaveLength(1);
    // Half a second of flight remains, so it drifts north by half a second's wind speed.
    const drift = Math.trunc(GUST.params.push! / SHOT_MASS);
    const [landed] = ofType(events, 'projectileLanded');
    expect(Math.abs(landed!.at.y - m(17_000 + Math.trunc(drift / 2)))).toBeLessThan(m(5));
    expect(ofType(events, 'unitDamaged').filter((event) => event.unit === raider.id)).toEqual([]);
    expect(raider.hp).toBe(raider.maxHp);
  });

  it('bends nothing when the wind is too weak for a shot', () => {
    const least = GAME_DATA.rules.physics.knockbackMinMilliPerSec;
    const shotMass = Math.trunc(GUST.params.push! / least) + 1;
    const data = {
      ...GAME_DATA,
      rules: { ...GAME_DATA.rules, physics: { ...GAME_DATA.rules.physics, shotMass } },
    };
    const sim = gusty(data);
    const shot = shotThrough(sim, 100_000, false, 19_000, 15_000, [100, 0], 10, 40);
    const before = copyOf(shot);
    const events = [...sim.step([from(0, gust(20_000, 15_000, NORTH))]), ...runTicks(sim, 20)];
    expect(ofType(events, 'invocationCast')).toHaveLength(1);
    expect(ofType(events, 'shotBent')).toEqual([]);
    expect(copyOf(shot)).toEqual(before);
  });
});
