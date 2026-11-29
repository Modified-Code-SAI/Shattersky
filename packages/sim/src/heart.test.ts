/**
 * The Starheart's pulse: from Ascension IV the Starheart sends a wave out all
 * round it when raiders on foot come close, as a Repulsor Pylon does.
 */
import { GAME_DATA } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type Simulation } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import { at, dataWith, duel, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const HEART = GAME_DATA.structures.find((def) => def.id === 'starheart')!;
const WEAPON = HEART.weapon!;
const FROM = HEART.weaponFromLevel!;
const WINDUP = ticksFromMs(WEAPON.windupMs);
const COOLDOWN = ticksFromMs(WEAPON.cooldownMs);
const m = fixedFromMilli;
/** From its middle: half its base, and its range. */
const RADIUS = 2000 + WEAPON.rangeMilli;

/** A raider that stands where it is put: it is held still, so only the pulse moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/**
 * Seat 1's island at a tier, with its Starheart on the tiles (20, 20) to
 * (23, 23): its middle is the island's, at (22, 22).
 */
function defended(tier: number): { sim: Simulation; heart: SimStructure } {
  const sim = createSim(
    duel(
      { tier: 5, squads: [{ unitType: 'kindling', count: 1 }] },
      { tier, layout: [at('starheart', 20, 20)] },
    ),
  );
  return { sim, heart: stateOf(sim).structures[0]! };
}

const pulsesOf = (sim: Simulation, ticks: number) =>
  ofType(runTicks(sim, ticks), 'pulseStruck').filter((event) => event.visual === 'starheartPulse');

describe("the Starheart's pulse", () => {
  it('comes with Ascension IV', () => {
    expect(FROM).toBe(4);
    expect(WEAPON).toMatchObject({ hits: 'ground', delivery: { kind: 'pulse' } });
  });

  it('is not there below Ascension IV', () => {
    for (const tier of [1, 2, 3]) {
      const { sim, heart } = defended(tier);
      const raider = held(sim, 'cragback', 25_000, 22_000);
      const events = runTicks(sim, 2 * COOLDOWN);
      expect(ofType(events, 'structureWindup')).toEqual([]);
      expect(ofType(events, 'pulseStruck')).toEqual([]);
      expect(heart.target).toBeNull();
      expect(raider.hp).toBe(raider.maxHp);
    }
  });

  it('sends a wave out a wind-up after a raider on foot comes close, and again every cooldown', () => {
    const { sim, heart } = defended(4);
    // A tile east of its side. It is too heavy to be thrown, so it stays.
    const raider = held(sim, 'cragback', 25_000, 22_000);
    expect(ofType(sim.step([]), 'structureWindup')).toEqual([
      {
        tick: 1,
        type: 'structureWindup',
        structure: heart.id,
        structureType: 'starheart',
        island: 1,
        target: raider.id,
        strikeTick: 1 + WINDUP,
      },
    ]);
    expect(pulsesOf(sim, WINDUP)).toEqual([
      {
        tick: 1 + WINDUP,
        type: 'pulseStruck',
        visual: 'starheartPulse',
        island: 1,
        source: heart.id,
        at: { x: m(22_000), y: m(22_000) },
        radius: m(RADIUS),
      },
    ]);
    expect(raider.hp).toBe(raider.maxHp - HEART.levels[3]!.damage!);
    // The next wave begins a cooldown after the first wind-up began.
    expect(pulsesOf(sim, COOLDOWN - 1)).toEqual([]);
    expect(pulsesOf(sim, 1)).toMatchObject([{ tick: 1 + COOLDOWN + WINDUP }]);
  });

  it('throws a light raider back, and harms as its level does', () => {
    const { sim } = defended(5);
    const raider = held(sim, 'kindling', 25_000, 22_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([{ unit: raider.id, direction: 0 }]);
    expect(raider.state).toBe('airborne');
    expect(raider.hp).toBe(raider.maxHp - HEART.levels[4]!.damage!);
  });

  it('begins on the tick the Starheart grows to Ascension IV', () => {
    const { sim, heart } = defended(3);
    held(sim, 'cragback', 25_000, 22_000);
    expect(ofType(runTicks(sim, 10), 'structureWindup')).toEqual([]);
    heart.level = 4;
    expect(ofType(sim.step([]), 'structureWindup')).toMatchObject([{ tick: 11 }]);
  });

  it('reaches as far from its side as its range, and no farther', () => {
    // A Kindling is a quarter of a tile across the middle.
    const near = defended(4);
    held(near.sim, 'kindling', 22_000 + RADIUS + 250, 22_000);
    expect(pulsesOf(near.sim, 1 + WINDUP)).toHaveLength(1);
    const far = defended(4);
    const clear = held(far.sim, 'kindling', 22_000 + RADIUS + 375, 22_000);
    expect(pulsesOf(far.sim, 2 * COOLDOWN)).toEqual([]);
    expect(far.heart.target).toBeNull();
    expect(clear.hp).toBe(clear.maxHp);
  });

  it('leaves a flyer alone, and does not go off for one', () => {
    const { sim, heart } = defended(5);
    const flyer = held(sim, 'thunderManta', 25_000, 22_000);
    expect(pulsesOf(sim, 2 * COOLDOWN)).toEqual([]);
    expect(heart.target).toBeNull();
    expect(flyer.hp).toBe(flyer.maxHp);
  });

  it('works from the level the data gives', () => {
    const data = dataWith({
      structures: {
        starheart: {
          weaponFromLevel: 2,
          levels: HEART.levels.map((level, l) => (l === 0 ? level : { ...level, damage: 20 })),
        },
      },
    });
    const sim = createSim(
      duel(
        { tier: 5, squads: [{ unitType: 'kindling', count: 1 }] },
        { tier: 2, layout: [at('starheart', 20, 20)] },
      ),
      data,
    );
    held(sim, 'cragback', 25_000, 22_000);
    expect(pulsesOf(sim, 1 + WINDUP)).toHaveLength(1);
  });
});
