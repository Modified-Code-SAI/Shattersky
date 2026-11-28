/**
 * The Star Orrery: a defense that sleeps until a mass of raiders stands on its
 * island, and then lobs falling stars at the thick of them, wherever they are.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf } from './bodies.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import { at, dataWith, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const m = fixedFromMilli;

const ORRERY = structureDef('starOrrery');
const WEAPON = ORRERY.weapon!;
const WINDUP = ticksFromMs(WEAPON.windupMs);
const BLAST = WEAPON.splashRadiusMilli!;
const WAKE = ORRERY.massWatch!.wakeCapacity;
const CRAGBACK = unitDef('cragback');

/**
 * Seat 1's island with a Star Orrery (id 2) on the tiles (20, 20) to (22, 22)
 * and its Starheart (id 1) to the north-east. The island's middle is (22, 22),
 * and its rim is 22 tiles from there.
 */
const setup = (raider: Parameters<typeof duel>[0] = {}): MatchSetup =>
  duel(
    { tier: 5, squads: [{ unitType: 'kindling', count: 1 }], ...raider },
    { tier: 5, layout: [at('starheart', 30, 30), at('starOrrery', 20, 20)] },
  );

/** A raider that stands where it is put: it is held still for the whole test. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Raiders of one type, held still on the given spots. */
const heldAt = (sim: Simulation, type: string, spots: readonly (readonly [number, number])[]) =>
  spots.map(([x, y]) => held(sim, type, x, y));

/** A Cragback of the island's own, held still where it is put. */
function guard(sim: Simulation, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  const unit = newUnit(state, {
    kind: 'defender',
    type: 'cragback',
    level: 1,
    owner: 1,
    island: 1,
    squad: 0,
    x: m(x),
    y: m(y),
    height: restHeightOf(CRAGBACK),
    facing: 0,
    hp: CRAGBACK.levels[0]!.hp,
  });
  unit.stunnedUntilTick = 100_000;
  state.units.push(unit);
  return unit;
}

/** Spots far from one another, and far from the huddles the tests make. */
const APART: readonly (readonly [number, number])[] = [
  [34_000, 20_000],
  [30_000, 10_000],
  [10_000, 30_000],
  [22_000, 38_000],
  [36_000, 28_000],
  [14_000, 14_000],
  [22_000, 6_000],
  [6_000, 22_000],
];

const windupsOf = (events: readonly SimEvent[]) =>
  ofType(events, 'structureWindup').filter((event) => event.structure === 2);
const shotsOf = (events: readonly SimEvent[]) =>
  ofType(events, 'projectileFired').filter((event) => event.source === 2);

describe('the Star Orrery', () => {
  it('is a defense of Ascension V that wakes at forty army capacity', () => {
    expect(ORRERY).toMatchObject({
      category: 'defense',
      unlockTier: 5,
      footprint: { w: 3, h: 3 },
      topples: false,
      countsForDestruction: true,
      hiddenFromRaiders: false,
      maxCount: [0, 0, 0, 0, 1],
    });
    expect(WAKE).toBe(40);
    expect(WEAPON).toMatchObject({ hits: 'ground', delivery: { kind: 'projectile', arc: true } });
    // Its stars fall anywhere on the island.
    const island = stateOf(createSim(setup())).islands[1]!;
    expect(m(WEAPON.rangeMilli)).toBeGreaterThan(island.rimRadius * 2);
    expect(WEAPON.minRangeMilli).toBeUndefined();
    // Eight Cragbacks are a mass, and seven are not.
    expect(CRAGBACK.capacity * 8).toBe(WAKE);
  });

  it('sleeps while the raiders are worth less than that, and wakes when they are', () => {
    const sim = createSim(setup());
    const orrery = stateOf(sim).structures[1]!;
    heldAt(sim, 'cragback', APART.slice(0, 7));
    const asleep = runTicks(sim, 60);
    expect(windupsOf(asleep)).toEqual([]);
    expect(shotsOf(asleep)).toEqual([]);
    expect(orrery.target).toBeNull();

    // The eighth makes forty. It takes aim on the next tick, and a star flies
    // at the end of its wind-up.
    const eighth = held(sim, 'cragback', ...APART[7]!);
    const awake = runTicks(sim, WINDUP + 1);
    const tick = stateOf(sim).tick - WINDUP;
    expect(windupsOf(awake)).toMatchObject([{ tick, strikeTick: tick + WINDUP }]);
    expect(shotsOf(awake)).toMatchObject([{ tick: tick + WINDUP, visual: 'starRain' }]);
    expect(eighth.hp).toBe(eighth.maxHp);
  });

  it('counts every raider as its share of its squad, and nothing else', () => {
    const woken = (place: (sim: Simulation) => void): boolean => {
      const sim = createSim(setup());
      place(sim);
      return windupsOf(runTicks(sim, 5)).length > 0;
    };
    const kindlings = (count: number) => (sim: Simulation) => {
      // A Kindling is a fifth of a squad of five: one each. In rows, two tiles apart.
      for (let i = 0; i < count; i++)
        held(sim, 'kindling', 12_000 + (i % 8) * 2000, 8000 + i * 250);
    };
    expect(woken(kindlings(WAKE - 1))).toBe(false);
    expect(woken(kindlings(WAKE))).toBe(true);
    // Flyers count toward the mass, though its stars cannot reach them.
    expect(
      woken((sim) => {
        heldAt(sim, 'mendwing', APART.slice(0, 3));
        heldAt(sim, 'cragback', APART.slice(3, 5));
      }),
    ).toBe(true);
    // A siege unit takes no army capacity, and the island's own troops are no raiders.
    expect(
      woken((sim) => {
        heldAt(sim, 'cragback', APART.slice(0, 7));
        held(sim, 'siegeTortoise', ...APART[7]!);
        guard(sim, 18_000, 26_000);
        guard(sim, 26_000, 18_000);
      }),
    ).toBe(false);
    // A raider that has fallen no longer counts.
    expect(
      woken((sim) => {
        const raiders = heldAt(sim, 'cragback', APART);
        raiders[3]!.hp = 0;
      }),
    ).toBe(false);
  });

  it('aims at the thick of the raiders, wherever they are, and not at the nearest', () => {
    const sim = createSim(setup());
    // One right beside it, with the lowest id.
    const near = held(sim, 'cragback', 21_500, 25_000);
    const apart = heldAt(sim, 'cragback', APART.slice(0, 3));
    // And four in a huddle on the far side of the island.
    const huddle = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
      [9_000, 9_000],
    ]);
    const events = runTicks(sim, 120);
    // Every one of the huddle has the other three round it. The lowest id is aimed at.
    expect(windupsOf(events)[0]).toMatchObject({ tick: 1, target: huddle[0]!.id });
    expect(shotsOf(events)[0]).toMatchObject({ tick: 1 + WINDUP });
    // Its star comes down on the huddle, and on nobody else.
    for (const unit of huddle) expect(unit.hp).toBeLessThan(unit.maxHp);
    for (const unit of [near, ...apart]) expect(unit.hp).toBe(unit.maxHp);
  });

  it('looks among the raiders on the ground only: not at flyers, nor at the troops of the island', () => {
    const sim = createSim(setup());
    // A pair on the ground, three flyers in a huddle, and four of the island's own in another.
    const pair = heldAt(sim, 'cragback', [
      [26_000, 34_000],
      [27_000, 34_000],
    ]);
    heldAt(sim, 'mendwing', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
    ]);
    for (const [x, y] of [
      [34_000, 14_000],
      [35_000, 14_000],
      [34_000, 15_000],
      [35_000, 15_000],
    ] as const) {
      guard(sim, x, y);
    }
    expect(windupsOf(runTicks(sim, 3))).toMatchObject([{ tick: 1, target: pair[0]!.id }]);
  });

  it('does not count a raider that has fallen among the thick of them', () => {
    const sim = createSim(setup());
    heldAt(sim, 'cragback', APART);
    const fallen = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
    ]);
    for (const unit of fallen) unit.hp = 0;
    const pair = heldAt(sim, 'cragback', [
      [26_000, 34_000],
      [27_000, 34_000],
    ]);
    expect(windupsOf(runTicks(sim, 3))).toMatchObject([{ tick: 1, target: pair[0]!.id }]);
  });

  it('keeps the aim it took through the wind-up', () => {
    const sim = createSim(setup());
    const orrery = stateOf(sim).structures[1]!;
    const apart = heldAt(sim, 'cragback', APART.slice(0, 5));
    const huddle = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
    ]);
    expect(windupsOf(runTicks(sim, 2))).toMatchObject([{ target: huddle[0]!.id }]);
    // The five that stood apart draw together in the middle of the wind-up.
    apart.forEach((unit, i) => {
      unit.pos.x = m(34_000 + (i % 3) * 800);
      unit.pos.y = m(20_000 + Math.trunc(i / 3) * 800);
    });
    runTicks(sim, WINDUP - 2);
    expect(orrery.target).toBe(huddle[0]!.id);
    // Its star comes down on the three, well before the next one is due.
    runTicks(sim, 60);
    for (const unit of huddle) expect(unit.hp).toBeLessThan(unit.maxHp);
    for (const unit of apart) expect(unit.hp).toBe(unit.maxHp);
  });

  it('counts a raider among those round another when the blast would reach its edge', () => {
    const target = (apartMilli: number): number | null => {
      const sim = createSim(setup());
      // One alone, with the lowest id, and seven more of which two stand together.
      const alone = held(sim, 'cragback', ...APART[0]!);
      const pair = heldAt(sim, 'cragback', [
        [8_000, 8_000],
        [8_000 + apartMilli, 8_000],
      ]);
      heldAt(sim, 'cragback', APART.slice(1, 6));
      const [windup] = windupsOf(runTicks(sim, 3));
      expect([alone.id, pair[0]!.id]).toContain(windup!.target);
      return windup!.target === alone.id ? null : windup!.target;
    };
    // A star on the first of the pair reaches the edge of the second.
    expect(target(BLAST + CRAGBACK.radiusMilli)).not.toBeNull();
    // A twentieth of a tile farther apart, each stands alone, and the lowest id is aimed at.
    expect(target(BLAST + CRAGBACK.radiusMilli + 50)).toBeNull();
  });

  it('looks for the thick of them anew before every shot', () => {
    const sim = createSim(setup());
    const apart = heldAt(sim, 'cragback', APART.slice(0, 5));
    const huddle = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
    ]);
    const first = runTicks(sim, WINDUP + 1);
    expect(windupsOf(first)).toMatchObject([{ target: huddle[0]!.id }]);
    // The five that stood apart draw together while it cools down.
    apart.forEach((unit, i) => {
      unit.pos.x = m(34_000 + (i % 3) * 800);
      unit.pos.y = m(20_000 + Math.trunc(i / 3) * 800);
    });
    // It keeps the one it struck as its target until it is ready again.
    runTicks(sim, 1);
    expect(stateOf(sim).structures[1]!.target).toBe(huddle[0]!.id);
    const second = runTicks(sim, ticksFromMs(WEAPON.cooldownMs) - 1);
    expect(windupsOf(second)).toMatchObject([{ target: apart[0]!.id }]);
  });

  it('loses the wind-up it had begun when the raiders thin out below forty', () => {
    const sim = createSim(setup());
    const orrery = stateOf(sim).structures[1]!;
    const raiders = heldAt(sim, 'cragback', APART);
    const begun = runTicks(sim, 2);
    expect(windupsOf(begun)).toHaveLength(1);
    expect(orrery.strikeTick).not.toBeNull();
    // One falls in the middle of the wind-up.
    raiders[7]!.hp = 0;
    const after = runTicks(sim, WINDUP + 5);
    expect(orrery.strikeTick).toBeNull();
    expect(orrery.target).toBeNull();
    expect(shotsOf(after)).toEqual([]);
  });

  it('lets a star that is in the air come down, though it has gone back to sleep', () => {
    const sim = createSim(setup());
    const orrery = stateOf(sim).structures[1]!;
    const apart = heldAt(sim, 'cragback', APART.slice(0, 4));
    const huddle = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
      [9_000, 9_000],
    ]);
    expect(shotsOf(runTicks(sim, WINDUP + 1))).toHaveLength(1);
    for (const unit of huddle) expect(unit.hp).toBe(unit.maxHp);
    // One falls while the star is on its way.
    apart[0]!.hp = 0;
    const after = runTicks(sim, 120);
    expect(windupsOf(after)).toEqual([]);
    expect(orrery.target).toBeNull();
    for (const unit of huddle) expect(unit.hp).toBeLessThan(unit.maxHp);
  });

  it('does not see a huddle under a Veil, though it counts toward the mass', () => {
    const cast: Command = {
      type: 'castInvocation',
      invocation: 'veil',
      at: spot(8_500, 8_500),
      direction: null,
    };
    const sim = createSim(setup({ invocations: [{ invocation: 'veil', count: 1 }] }));
    const apart = heldAt(sim, 'cragback', APART.slice(0, 2));
    const huddle = heldAt(sim, 'cragback', [
      [8_000, 8_000],
      [9_000, 8_000],
      [8_000, 9_000],
      [9_000, 9_000],
    ]);
    // A pair, the thickest group left in sight.
    const pair = heldAt(sim, 'cragback', [
      [26_000, 34_000],
      [27_000, 34_000],
    ]);
    const events = [...sim.step([from(0, cast)]), ...runTicks(sim, 80)];
    expect(windupsOf(events)[0]).toMatchObject({ tick: 1, target: pair[0]!.id });
    for (const unit of huddle) expect(unit.hp).toBe(unit.maxHp);
    for (const unit of apart) expect(unit.hp).toBe(unit.maxHp);
    expect(pair[0]!.hp).toBeLessThan(pair[0]!.maxHp);
  });

  it('wakes at the number the data gives', () => {
    const data = dataWith({ structures: { starOrrery: { massWatch: { wakeCapacity: 10 } } } });
    const sim = createSim(setup(), data);
    held(sim, 'cragback', ...APART[0]!);
    expect(windupsOf(runTicks(sim, 5))).toEqual([]);
    held(sim, 'cragback', ...APART[1]!);
    expect(windupsOf(runTicks(sim, 5))).toHaveLength(1);
  });
});
