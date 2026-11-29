/**
 * The Sunlance: a beam that grows stronger on one raider in its single mode,
 * or splits across five in its other.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type SimEvent, type Simulation } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import { at, dataWith, duel, from, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const SUNLANCE = GAME_DATA.structures.find((def) => def.id === 'sunlance')!;
const [SINGLE, SPLIT] = SUNLANCE.modes!;
const BEAM = SUNLANCE.weapon!;
const FORK = SPLIT!.weapon!;
const FOCUS = BEAM.focus!;
const COOLDOWN = ticksFromMs(BEAM.cooldownMs);
const DAMAGE = SUNLANCE.levels[0]!.damage!;

/** The Sunlance stands on the tiles (20, 20) to (22, 22). Its east side is at x = 23. */
const SUNLANCE_AT = at('sunlance', 20, 20);
/** 3 tiles east of its side. */
const NEAR = 26_000;
/** 6 tiles east of its side: in its reach too, but farther than `NEAR`. */
const FARTHER = 29_000;
/** Well out of its reach. */
const AWAY = 40_000;
const ROW = 21_500;

/** The damage of the strike that comes after `before` strikes in a row on one raider. */
function grown(before: number, damage = DAMAGE, focus = FOCUS): number {
  const permille = Math.min(1000 + focus.stepPermille * before, focus.maxPermille);
  return Math.trunc((damage * permille) / 1000);
}

/**
 * Seat 1's stronghold at Ascension IV, under raid by seat 0 from the first
 * tick. Seat 0 has squads it has not sent, so the raid goes on whatever the
 * raiders in the tests do.
 */
function raided(
  mode?: string,
  data: GameData = GAME_DATA,
): { sim: Simulation; sunlance: SimStructure } {
  const layout = [
    at('starheart', 20, 10),
    { ...SUNLANCE_AT, ...(mode === undefined ? {} : { mode }) },
  ];
  const setup = duel({ squads: [{ unitType: 'kindling', count: 3 }] }, { tier: 4, layout });
  const sim = createSim(setup, data);
  const sunlance = stateOf(sim).structures.find((entry) => entry.type === 'sunlance')!;
  return { sim, sunlance };
}

/** A raider held where it is put, so that only the Sunlance does anything to it. */
function held(sim: Simulation, type: string, x: number, y = ROW): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  // Too tough to fall in a test.
  unit.hp = 100_000;
  unit.maxHp = 100_000;
  return unit;
}

/** Puts a held raider somewhere else on the island. */
function move(unit: SimUnit, x: number): void {
  unit.pos.x = fixedFromMilli(x);
}

/** How hard the Sunlance struck a unit, blow by blow. */
function blowsOn(events: readonly SimEvent[], unit: SimUnit, sunlance: SimStructure): number[] {
  return ofType(events, 'unitDamaged')
    .filter((event) => event.unit === unit.id && event.source === sunlance.id)
    .map((event) => event.amount);
}

describe('the Sunlance', () => {
  it('is a defense of Ascension IV whose beam grows on one raider, or splits across five', () => {
    expect(SUNLANCE).toMatchObject({
      category: 'defense',
      unlockTier: 4,
      footprint: { w: 3, h: 3 },
      topples: true,
      hiddenFromRaiders: false,
    });
    expect(SUNLANCE.maxCount.slice(0, 3)).toEqual([0, 0, 0]);
    expect(SUNLANCE.modes!.map((mode) => mode.id)).toEqual(['single', 'split']);
    expect(SINGLE!.weapon).toBeUndefined();
    expect(BEAM).toMatchObject({ hits: 'both', delivery: { kind: 'instant' } });
    expect(FOCUS.stepPermille).toBeGreaterThan(0);
    expect(FOCUS.maxPermille).toBeGreaterThan(1000);
    expect(FORK).toMatchObject({ hits: 'both', delivery: { kind: 'chain', jumps: 4, fork: true } });
    expect(FORK.focus).toBeUndefined();
    expect(SUNLANCE.shotCost).toBeUndefined();
  });

  it('strikes one raider harder with every strike in a row, up to its most', () => {
    const { sim, sunlance } = raided();
    const tank = held(sim, 'cragback', NEAR);
    expect(sim.world.structures[1]!.focus).toBe(0);
    const events = runTicks(sim, 10 * COOLDOWN);
    const blows = blowsOn(events, tank, sunlance);
    expect(blows.length).toBeGreaterThanOrEqual(9);
    expect(blows).toEqual(blows.map((_, i) => grown(i)));
    expect(blows[0]).toBe(DAMAGE);
    // As strong as it gets from the seventh strike on.
    expect(blows.at(-1)).toBe(Math.trunc((DAMAGE * FOCUS.maxPermille) / 1000));
    expect(blows[1]!).toBeGreaterThan(blows[0]!);
    // The readable state counts the strikes in a row.
    expect(sim.world.structures[1]!.focus).toBe(blows.length);
    expect(sim.world.structures[1]!.target).toBe(tank.id);
  });

  it('grows on a flyer too', () => {
    const { sim, sunlance } = raided();
    const flyer = held(sim, 'thunderManta', NEAR);
    const blows = blowsOn(runTicks(sim, 4 * COOLDOWN), flyer, sunlance);
    expect(blows.length).toBeGreaterThanOrEqual(3);
    expect(blows).toEqual(blows.map((_, i) => grown(i)));
  });

  it('starts again from its own damage on another raider', () => {
    const { sim, sunlance } = raided();
    const first = held(sim, 'cragback', NEAR);
    const second = held(sim, 'cragback', FARTHER);
    const before = blowsOn(runTicks(sim, 4 * COOLDOWN), first, sunlance);
    expect(before.length).toBeGreaterThanOrEqual(3);
    // The first gets away, and the beam goes to the other.
    move(first, AWAY);
    const events = runTicks(sim, 4 * COOLDOWN);
    const after = blowsOn(events, second, sunlance);
    expect(after.length).toBeGreaterThanOrEqual(3);
    expect(after).toEqual(after.map((_, i) => grown(i)));
    // The first coming back does not draw it from the one it is on.
    move(first, NEAR);
    const more = runTicks(sim, 2 * COOLDOWN);
    expect(blowsOn(more, first, sunlance)).toEqual([]);
    expect(blowsOn(more, second, sunlance)[0]).toBe(grown(after.length));
  });

  it('starts again once it has aimed at nothing', () => {
    const { sim, sunlance } = raided();
    const tank = held(sim, 'cragback', NEAR);
    expect(blowsOn(runTicks(sim, 4 * COOLDOWN), tank, sunlance).length).toBeGreaterThan(2);
    move(tank, AWAY);
    runTicks(sim, 2 * COOLDOWN);
    expect(sim.world.structures[1]!).toMatchObject({ target: null, focus: 0 });
    move(tank, NEAR);
    const blows = blowsOn(runTicks(sim, 3 * COOLDOWN), tank, sunlance);
    expect(blows[0]).toBe(DAMAGE);
    expect(blows).toEqual(blows.map((_, i) => grown(i)));
  });

  it('counts nothing once it has fallen, or once the raid is over', () => {
    const fallen = raided();
    // A raider that fights back, beside a Sunlance that the first blow fells.
    const raider = held(fallen.sim, 'kindling', 23_500);
    raider.stunnedUntilTick = 0;
    fallen.sunlance.hp = 1;
    let most = 0;
    for (let i = 0; i < 4 * COOLDOWN && fallen.sunlance.state !== 'destroyed'; i++) {
      fallen.sim.step([]);
      most = Math.max(most, fallen.sim.world.structures[1]!.focus);
    }
    expect(most).toBeGreaterThan(0);
    expect(fallen.sim.world.structures[1]!).toMatchObject({ state: 'destroyed', focus: 0 });

    const { sim, sunlance } = raided();
    const tank = held(sim, 'cragback', NEAR);
    expect(blowsOn(runTicks(sim, 3 * COOLDOWN), tank, sunlance).length).toBeGreaterThan(1);
    expect(sim.world.structures[1]!.focus).toBeGreaterThan(1);
    const ended = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(ended, 'raidEnded')).toHaveLength(1);
    expect(sim.world.structures[1]!).toMatchObject({ target: null, focus: 0 });
  });

  it('reaches five raiders at once in its split mode, and does not grow', () => {
    const { sim, sunlance } = raided('split');
    // The one it aims at, its four nearest, and one more that it leaves be.
    const raiders = [
      held(sim, 'cragback', NEAR),
      held(sim, 'cragback', NEAR + 1000),
      held(sim, 'cragback', NEAR, ROW + 1000),
      held(sim, 'thunderManta', NEAR, ROW - 1000),
      held(sim, 'cragback', NEAR + 1000, ROW + 1000),
      held(sim, 'cragback', NEAR + 2500, ROW + 2000),
    ];
    const events = runTicks(sim, 4 * ticksFromMs(FORK.cooldownMs));
    const chains = ofType(events, 'chainStruck').filter((event) => event.source === sunlance.id);
    expect(chains.length).toBeGreaterThanOrEqual(3);
    for (const chain of chains) {
      expect(chain.visual).toBe(FORK.delivery.kind === 'chain' ? FORK.delivery.visual : '');
      expect(chain.links.map((link) => link.unit)).toEqual(
        raiders.slice(0, 5).map((raider) => raider.id),
      );
    }
    for (const raider of raiders.slice(0, 5)) {
      const blows = blowsOn(events, raider, sunlance);
      expect(blows).toHaveLength(chains.length);
      expect(blows.every((blow) => blow === DAMAGE)).toBe(true);
    }
    expect(blowsOn(events, raiders[5]!, sunlance)).toEqual([]);
    expect(sim.world.structures[1]!.focus).toBe(0);
  });

  it('grows as the data says', () => {
    const focus = { stepPermille: 1000, maxPermille: 2000 };
    const data = dataWith({ structures: { sunlance: { weapon: { ...BEAM, focus } } } });
    const { sim, sunlance } = raided(undefined, data);
    const tank = held(sim, 'cragback', NEAR);
    const blows = blowsOn(runTicks(sim, 4 * COOLDOWN), tank, sunlance);
    expect(blows.length).toBeGreaterThanOrEqual(3);
    expect(blows).toEqual(blows.map((_, i) => (i === 0 ? DAMAGE : 2 * DAMAGE)));

    // A share of the damage that is not whole is rounded down. The strike is
    // set to 18 here, so that the shares come out uneven whatever the data's is.
    const thirds = { stepPermille: 333, maxPermille: 2000 };
    const other = dataWith({
      structures: {
        sunlance: {
          weapon: { ...BEAM, focus: thirds },
          levels: [{ ...SUNLANCE.levels[0]!, damage: 18 }],
        },
      },
    });
    const second = raided(undefined, other);
    const struck = held(second.sim, 'cragback', NEAR);
    const thirdBlows = blowsOn(runTicks(second.sim, 6 * COOLDOWN), struck, second.sunlance);
    expect(thirdBlows.slice(0, 5)).toEqual([18, 23, 29, 35, 36]);
  });

  it('leaves every other defense as strong on its tenth strike as on its first', () => {
    const setup = duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      { tier: 4, layout: [at('starheart', 20, 10), at('boltTurret', 20, 20)] },
    );
    const sim = createSim(setup);
    const turret = stateOf(sim).structures[1]!;
    const tank = held(sim, 'cragback', 24_000);
    const blows = blowsOn(runTicks(sim, 200), tank, turret);
    expect(blows.length).toBeGreaterThanOrEqual(10);
    expect(new Set(blows).size).toBe(1);
    expect(turret.focus).toBe(0);
  });
});
