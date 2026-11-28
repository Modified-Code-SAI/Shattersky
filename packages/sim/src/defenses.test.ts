/**
 * What every defense with a wind-up does alike: it says when the wind-up
 * begins, and when the attack will land.
 */
import { GAME_DATA } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type Facing, type Simulation } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import { at, duel, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const weaponOf = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!.weapon!;

/** A raider that stands where it is put: it is held still, so only a defense moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Seat 1's island with one defense on the tiles (20, 20) to (21, 21). */
function defended(type: string, facing: Facing = 0): { sim: Simulation; defense: SimStructure } {
  const sim = createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      { tier: 5, layout: [at('starheart', 20, 10), { ...at(type, 20, 20), facing }] },
    ),
  );
  const defense = stateOf(sim).structures.find((structure) => structure.type === type)!;
  return { sim, defense };
}

describe("a defense's wind-up", () => {
  it('is told as it begins, with the raider aimed at and the tick the shot leaves', () => {
    const weapon = weaponOf('boltTurret');
    const windup = ticksFromMs(weapon.windupMs);
    const cooldown = ticksFromMs(weapon.cooldownMs);
    expect(windup).toBeGreaterThan(0);
    const { sim, defense } = defended('boltTurret');
    // A Kindling further off does not draw its aim.
    const nearest = held(sim, 'cragback', 24_000, 21_000);
    held(sim, 'kindling', 25_000, 22_000);
    const events = [...sim.step([])];
    expect(ofType(events, 'structureWindup')).toEqual([
      {
        tick: 1,
        type: 'structureWindup',
        structure: defense.id,
        structureType: 'boltTurret',
        island: 1,
        target: nearest.id,
        strikeTick: 1 + windup,
      },
    ]);
    events.push(...runTicks(sim, windup));
    // The shot leaves on the tick it named, and not before.
    expect(ofType(events, 'projectileFired')).toMatchObject([
      { tick: 1 + windup, source: defense.id },
    ]);
    // Every attack begins with one: the next a cooldown after the first.
    const later = runTicks(sim, cooldown);
    expect(ofType(later, 'structureWindup')).toMatchObject([
      { tick: 1 + cooldown, target: nearest.id, strikeTick: 1 + cooldown + windup },
    ]);
  });

  it('names the nearest raider in the cone of a horn, which aims at nobody', () => {
    const windup = ticksFromMs(weaponOf('galeHorn').windupMs);
    const { sim, defense } = defended('galeHorn');
    // Nearer the horn, and beside its cone.
    held(sim, 'cragback', 21_000, 23_500);
    held(sim, 'colossus', 26_000, 21_000);
    const nearest = held(sim, 'cragback', 24_000, 21_500);
    expect(ofType(sim.step([]), 'structureWindup')).toEqual([
      {
        tick: 1,
        type: 'structureWindup',
        structure: defense.id,
        structureType: 'galeHorn',
        island: 1,
        target: nearest.id,
        strikeTick: 1 + windup,
      },
    ]);
    expect(ofType(runTicks(sim, windup), 'coneStruck')).toMatchObject([{ tick: 1 + windup }]);
  });

  it('is followed by nothing when the defense falls before it ends', () => {
    for (const type of ['boltTurret', 'galeHorn', 'repulsorPylon']) {
      const windup = ticksFromMs(weaponOf(type).windupMs);
      const { sim, defense } = defended(type);
      held(sim, 'cragback', 24_000, 21_000);
      expect(ofType(sim.step([]), 'structureWindup'), type).toHaveLength(1);
      defense.hp = 0;
      defense.state = 'destroyed';
      const events = runTicks(sim, 2 * windup);
      for (const kind of [
        'projectileFired',
        'coneStruck',
        'pulseStruck',
        'structureWindup',
      ] as const) {
        expect(ofType(events, kind), `${type}, ${kind}`).toEqual([]);
      }
    }
  });

  it('is followed by nothing when a defense that aims has lost its target', () => {
    const windup = ticksFromMs(weaponOf('boltTurret').windupMs);
    const { sim } = defended('boltTurret');
    const raider = held(sim, 'cragback', 24_000, 21_000);
    expect(ofType(sim.step([]), 'structureWindup')).toHaveLength(1);
    // Thrown clear of its range.
    raider.pos.x = fixedFromMilli(40_000);
    expect(ofType(runTicks(sim, windup), 'projectileFired')).toEqual([]);
  });
});
