/**
 * Units that heal instead of attacking: whom they tend, what a mend gives
 * back and to whom, and what a raid makes of a unit that cannot fight. The
 * Mendwing is the first of them.
 */
import { GAME_DATA, type UnitTrait } from '@shattersky/data';
import { fixedFromMilli, ticksFromMs, type SimEvent, type Simulation } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { canFight, healOf, mendingOf } from './bodies.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import { at, dataWith, duel, from, land, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const MENDWING = unitDef('mendwing');
const CRAGBACK = unitDef('cragback');
const KINDLING = unitDef('kindling');
const MANTA = unitDef('thunderManta');
const MENDS = MENDWING.traits.find(
  (trait): trait is UnitTrait & { kind: 'mendsAllies' } => trait.kind === 'mendsAllies',
)!;
const HEAL = MENDWING.levels[0]!.heal!;
const WINDUP = ticksFromMs(MENDS.windupMs);
const COOLDOWN = ticksFromMs(MENDS.cooldownMs);
const FALL = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);

/**
 * Seat 0 raids seat 1, whose stronghold is a Starheart and no more. Seat 0
 * keeps a Kindling squad on the skyship, so the raid goes on whatever happens
 * on the island.
 */
function raid(): Simulation {
  return createSim(
    duel(
      { tier: MENDWING.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
      { layout: [at('starheart', 20, 20)] },
    ),
  );
}

/** A raider that neither moves nor acts for the whole test, with so many hit points left. */
function held(sim: Simulation, type: string, x: number, y: number, hp?: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  if (hp !== undefined) unit.hp = hp;
  return unit;
}

/** Runs until an event of one type comes, for 400 ticks at most. Returns every event up to then. */
function runUntil(sim: Simulation, type: SimEvent['type']): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < 400; i++) {
    events.push(...sim.step([]));
    if (events.some((event) => event.type === type)) break;
  }
  return events;
}

describe('the numbers of a unit that mends', () => {
  it('come from its trait and its level', () => {
    expect(mendingOf(MENDWING)).toEqual({
      range: fixedFromMilli(MENDS.rangeMilli),
      radius: fixedFromMilli(MENDS.radiusMilli),
      cooldownTicks: COOLDOWN,
      windupTicks: WINDUP,
    });
    expect(healOf(MENDWING, 1)).toBe(HEAL);
    // A level the unit does not have heals nothing, and nor does a unit that fights.
    expect(healOf(MENDWING, 9)).toBe(0);
    expect(healOf(KINDLING, 1)).toBe(0);
    expect(mendingOf(KINDLING)).toBeUndefined();
    expect(canFight(MENDWING)).toBe(false);
    expect(canFight(KINDLING)).toBe(true);
    expect(canFight(undefined)).toBe(false);
  });
});

describe('a unit that mends', () => {
  it('flies to a wounded ally on the ground and gives it hit points back', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 30_000);

    const approach = runUntil(sim, 'unitAttacked');
    const started = ofType(approach, 'unitAttacked');
    expect(started).toMatchObject([
      { unit: mendwing.id, unitType: 'mendwing', island: 1, target: cragback.id },
    ]);
    // It came within its range of the Cragback, edge to edge, and no nearer than it had to.
    const gap =
      cragback.pos.y -
      mendwing.pos.y -
      fixedFromMilli(MENDWING.radiusMilli) -
      fixedFromMilli(CRAGBACK.radiusMilli);
    expect(gap).toBeLessThanOrEqual(fixedFromMilli(MENDS.rangeMilli) + 64);
    expect(gap).toBeGreaterThan(fixedFromMilli(MENDS.rangeMilli - 200));
    expect(mendwing).toMatchObject({ state: 'attacking', target: cragback.id });
    expect(ofType(approach, 'unitMended')).toEqual([]);
    expect(cragback.hp).toBe(100);

    // The mend takes effect a wind-up later, and not before.
    const windup = runTicks(sim, WINDUP - 1);
    expect(ofType(windup, 'unitMended')).toEqual([]);
    const mended = ofType(sim.step([]), 'unitMended');
    expect(mended).toEqual([
      {
        tick: started[0]!.tick + WINDUP,
        type: 'unitMended',
        unit: mendwing.id,
        unitType: 'mendwing',
        island: 1,
        target: cragback.id,
        at: { x: cragback.pos.x, y: cragback.pos.y },
        units: [cragback.id],
      },
    ]);
    expect(cragback.hp).toBe(100 + HEAL);

    // The next one starts a cooldown after the first started.
    const next = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(next[0]!.tick).toBe(started[0]!.tick + COOLDOWN);
  });

  it('mends up to full strength and no further, and then waits', () => {
    const sim = raid();
    const full = CRAGBACK.levels[0]!.hp;
    const cragback = held(sim, 'cragback', 22_000, 38_000, full - HEAL - 10);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);
    const events = runTicks(sim, COOLDOWN * 4);
    // Two mends: one of the full amount, and one of the 10 that were missing.
    expect(ofType(events, 'unitMended')).toHaveLength(2);
    expect(ofType(events, 'unitAttacked')).toHaveLength(2);
    expect(cragback.hp).toBe(full);
    expect(mendwing).toMatchObject({ state: 'idle', target: null });
    // Unhurt itself, and it never moved off.
    expect(mendwing.hp).toBe(MENDWING.levels[0]!.hp);
  });

  it('heals every wounded ally on the ground near the one it tends, and none further off', () => {
    const sim = raid();
    const tended = held(sim, 'cragback', 22_000, 38_000, 100);
    const near = held(sim, 'kindling', 23_000, 38_500, 10);
    const whole = held(sim, 'kindling', 21_500, 38_500);
    // Just out of the mend's reach from the one it tends, body and all.
    const reach = MENDS.radiusMilli + KINDLING.radiusMilli;
    const far = held(sim, 'kindling', 22_000 + reach + 100, 38_000, 10);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);

    const mended = ofType(runUntil(sim, 'unitMended'), 'unitMended');
    expect(mended).toMatchObject([
      { unit: mendwing.id, target: tended.id, units: [tended.id, near.id] },
    ]);
    expect(tended.hp).toBe(100 + HEAL);
    expect(near.hp).toBe(10 + HEAL);
    expect(whole.hp).toBe(KINDLING.levels[0]!.hp);
    expect(far.hp).toBe(10);

    // One that stands just inside is reached.
    far.pos.x = fixedFromMilli(22_000 + reach - 100);
    const again = ofType(runUntil(sim, 'unitMended'), 'unitMended');
    expect(again[0]!.units).toContain(far.id);
  });

  it('goes for the nearest of the wounded, and the first of two as near', () => {
    const sim = raid();
    const further = held(sim, 'cragback', 22_000, 24_000, 100);
    const nearer = held(sim, 'cragback', 22_000, 37_000, 100);
    const whole = held(sim, 'cragback', 22_000, 32_000);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 31_000);
    sim.step([]);
    // Past the one that needs nothing, to the nearer of the two that do.
    expect(mendwing.target).toBe(nearer.id);
    expect(further.id).toBeLessThan(nearer.id);
    expect(whole.hp).toBe(CRAGBACK.levels[0]!.hp);

    const level = raid();
    const west = held(level, 'cragback', 18_000, 34_000, 100);
    const east = held(level, 'cragback', 26_000, 34_000, 100);
    const between = raiderIn(level, 'mendwing', 22_000, 34_000);
    level.step([]);
    expect(between.target).toBe(west.id);
    expect(west.id).toBeLessThan(east.id);
  });

  it('keeps by the nearest ally on the ground while nobody is wounded', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 28_000);
    const events = runTicks(sim, 100);
    expect(ofType(events, 'unitAttacked')).toEqual([]);
    expect(ofType(events, 'unitMended')).toEqual([]);
    const reach = MENDS.rangeMilli + MENDWING.radiusMilli + CRAGBACK.radiusMilli;
    expect(cragback.pos.y - mendwing.pos.y).toBeLessThanOrEqual(fixedFromMilli(reach) + 64);
    expect(mendwing).toMatchObject({ state: 'idle', target: null });

    // The moment the Cragback is hurt, it sets to work.
    cragback.hp -= 1;
    expect(ofType(sim.step([]), 'unitAttacked')).toMatchObject([{ target: cragback.id }]);
  });

  it('stands where it is with no ally on the ground at all', () => {
    const sim = raid();
    const manta = held(sim, 'thunderManta', 22_000, 36_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 30_000);
    const start = { x: mendwing.pos.x, y: mendwing.pos.y };
    const events = runTicks(sim, 60);
    // A wounded flyer is no business of its.
    expect(ofType(events, 'unitAttacked')).toEqual([]);
    expect(manta.hp).toBe(100);
    expect(mendwing).toMatchObject({ state: 'idle', target: null, pos: start });
  });

  it('heals no unit that flies, and none of the other side', () => {
    const sim = createSim(
      duel(
        { tier: MENDWING.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
      ),
    );
    // Seat 1's Orrin Vale stands at (22, 19), wounded and held.
    const orrin = sim.world.units.find((unit) => unit.kind === 'paragon') as SimUnit;
    orrin.stunnedUntilTick = 100_000;
    orrin.hp = 50;
    const cragback = held(sim, 'cragback', 22_500, 19_500, 100);
    const manta = held(sim, 'thunderManta', 21_500, 19_500, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 17_000);
    const events = runTicks(sim, COOLDOWN * 3);
    const mended = ofType(events, 'unitMended');
    expect(mended.length).toBeGreaterThan(1);
    for (const mend of mended)
      expect(mend).toMatchObject({ unit: mendwing.id, units: [cragback.id] });
    expect(cragback.hp).toBeGreaterThan(100);
    expect(manta.hp).toBe(100);
    expect(orrin.hp).toBe(50);
  });

  it('misses an ally that got clear of it during the wind-up', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);
    const started = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(started).toHaveLength(1);
    // Thrown to the far side of the island before the mend takes effect.
    cragback.pos.y = fixedFromMilli(8_000);
    const events = runTicks(sim, WINDUP);
    expect(ofType(events, 'unitMended')).toEqual([]);
    expect(cragback.hp).toBe(100);
    // The mend is spent all the same: the next starts a cooldown after it.
    const next = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(next[0]!.tick).toBeGreaterThanOrEqual(started[0]!.tick + COOLDOWN);
    expect(mendwing.target).toBe(cragback.id);
  });

  it('gives up a mend when the ally it tends is thrown off the island', () => {
    const sim = raid();
    const tended = held(sim, 'cragback', 22_000, 38_000, 100);
    // Near enough to the Cragback to share its mend, and a little further from the healer.
    const beside = held(sim, 'kindling', 22_800, 38_000, 10);
    raiderIn(sim, 'mendwing', 22_000, 36_000);
    const started = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(started).toMatchObject([{ target: tended.id }]);
    tended.state = 'falling';
    tended.goneTick = 100_000;
    const events = runTicks(sim, WINDUP);
    expect(ofType(events, 'unitMended')).toEqual([]);
    expect(beside.hp).toBe(10);
  });

  it('loses a mend to a stun in the middle of it', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);
    runUntil(sim, 'unitAttacked');
    mendwing.stunnedUntilTick = sim.world.tick + WINDUP + 4;
    const events = runTicks(sim, WINDUP + 4);
    expect(ofType(events, 'unitMended')).toEqual([]);
    expect(cragback.hp).toBe(100);
  });

  it('goes where its Warden sends it before anything else', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);
    mendwing.order = {
      kind: 'point',
      at: { x: fixedFromMilli(22_000), y: fixedFromMilli(26_000) },
    };
    const events = runTicks(sim, 40);
    expect(ofType(events, 'unitMended')).toEqual([]);
    expect(mendwing.pos.y).toBeLessThan(fixedFromMilli(33_000));
    // Once it is there it turns back to the wounded.
    const later = runUntil(sim, 'unitMended');
    expect(ofType(later, 'unitMended')).toMatchObject([{ units: [cragback.id] }]);
    expect(mendwing.order).toBeNull();
  });

  it('lands with the spot it was sent to, even one that a building stands on', () => {
    const sim = createSim(
      duel(
        {
          tier: MENDWING.unlockTier,
          squads: [
            { unitType: 'mendwing', count: 1 },
            { unitType: 'kindling', count: 2 },
          ],
        },
        { layout: [at('starheart', 20, 20)] },
      ),
    );
    // The middle of the Starheart. A squad that fights takes that to mean the
    // Starheart itself. A healer cannot attack it, and flies to the spot.
    const spot = { x: fixedFromMilli(22_000), y: fixedFromMilli(22_000) };
    const starheart = sim.world.structures.find((structure) => structure.type === 'starheart')!;
    const to = { kind: 'point', at: spot } as const;
    sim.step([
      from(0, { ...land('mendwing', 22_000, 39_500), firstTarget: to }),
      from(0, { ...land('kindling', 20_000, 39_500), firstTarget: to }),
    ]);
    runTicks(sim, FALL);
    const mendwing = stateOf(sim).units.find((unit) => unit.type === 'mendwing')!;
    const kindling = stateOf(sim).units.find((unit) => unit.type === 'kindling')!;
    expect(mendwing.order).toEqual(to);
    expect(kindling.order).toEqual({ kind: 'structure', structure: starheart.id });
    // It flies there, and gives the order up when it arrives.
    runTicks(sim, 240);
    expect(mendwing.order).toBeNull();
    expect(Math.abs(mendwing.pos.x - spot.x)).toBeLessThan(fixedFromMilli(1500));
    expect(Math.abs(mendwing.pos.y - spot.y)).toBeLessThan(fixedFromMilli(1500));
  });

  it('drops an order to attack something, which it could never follow', () => {
    const sim = raid();
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);
    const starheart = sim.world.structures.find((structure) => structure.type === 'starheart')!;
    mendwing.order = { kind: 'structure', structure: starheart.id };
    const started = ofType(sim.step([]), 'unitAttacked');
    expect(started).toMatchObject([{ unit: mendwing.id, target: cragback.id }]);
    expect(mendwing).toMatchObject({ order: null, goal: null, foe: null });
  });

  it('leaves an ally alone that is falling off the island', () => {
    const sim = raid();
    const standing = held(sim, 'cragback', 22_000, 41_000, 100);
    // Nearer, as badly hurt, and past saving: it is on its way down past the rim.
    const falling = held(sim, 'cragback', 22_000, 37_000, 100);
    falling.state = 'falling';
    falling.goneTick = 100_000;
    const beside = held(sim, 'kindling', 22_600, 41_000, 10);
    beside.state = 'falling';
    beside.goneTick = 100_000;
    const mendwing = raiderIn(sim, 'mendwing', 22_000, 36_000);

    sim.step([]);
    expect(mendwing.target).toBe(standing.id);
    const mended = ofType(runUntil(sim, 'unitMended'), 'unitMended');
    // The one beside the ally it tends is within the mend's reach, and gets nothing.
    expect(mended).toMatchObject([{ target: standing.id, units: [standing.id] }]);
    expect(falling.hp).toBe(100);
    expect(beside.hp).toBe(10);
  });

  it('says nothing of a mend that found nobody left to heal', () => {
    const sim = raid();
    const full = CRAGBACK.levels[0]!.hp;
    // One mend is enough for it, and two healers start theirs on the same tick.
    const cragback = held(sim, 'cragback', 22_000, 38_000, full - 5);
    const first = raiderIn(sim, 'mendwing', 21_000, 36_000);
    const second = raiderIn(sim, 'mendwing', 23_000, 36_000);
    const events = runTicks(sim, COOLDOWN * 2);
    expect(ofType(events, 'unitAttacked').map((event) => event.unit)).toEqual([
      first.id,
      second.id,
    ]);
    expect(ofType(events, 'unitMended')).toMatchObject([{ unit: first.id, units: [cragback.id] }]);
    expect(cragback.hp).toBe(full);
  });

  it('heals more at a level its Warden has researched', () => {
    const first = MENDWING.levels[0]!;
    const data = dataWith({
      units: {
        mendwing: {
          levels: [
            first,
            { ...first, heal: HEAL * 3, researchCost: { aether: 10 }, researchMs: 1000 },
          ],
        },
      },
    });
    const sim = createSim(
      duel(
        {
          tier: MENDWING.unlockTier,
          squads: [
            { unitType: 'mendwing', count: 1 },
            { unitType: 'kindling', count: 1 },
          ],
          research: [{ subject: 'mendwing', level: 2 }],
        },
        { layout: [at('starheart', 20, 20)] },
      ),
      data,
    );
    const cragback = held(sim, 'cragback', 22_000, 38_000, 100);
    sim.step([from(0, land('mendwing', 22_000, 39_500))]);
    runTicks(sim, FALL);
    const mended = ofType(runUntil(sim, 'unitMended'), 'unitMended');
    expect(mended).toHaveLength(1);
    expect(cragback.hp).toBe(100 + HEAL * 3);
  });
});

describe('a Mendwing in a Garrison Hall', () => {
  it('comes out with the squads and tends the defenders, never the raiders', () => {
    const hall = GAME_DATA.structures.find((def) => def.id === 'garrisonHall')!;
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: Math.max(hall.unlockTier, MENDWING.unlockTier),
          // The hall covers the tiles (26, 20) to (28, 22) and faces east.
          layout: [at('starheart', 20, 20), at('garrisonHall', 26, 20)],
          garrison: [{ unitType: 'mendwing', count: 1 }],
        },
      ),
    );
    // A raider beside the hall brings it out.
    const raider = held(sim, 'cragback', 30_500, 21_500, 100);
    const [sallied] = ofType(sim.step([]), 'garrisonSallied');
    expect(sallied?.units).toHaveLength(1);
    const mendwing = sim.world.units.find((unit) => unit.id === sallied!.units[0]) as SimUnit;
    expect(mendwing).toMatchObject({ kind: 'defender', type: 'mendwing' });
    expect(mendwing.height).toBe(fixedFromMilli(MENDWING.flyHeightMilli!));

    // With nobody of its own side on the ground it does nothing, wounded raider or not.
    const alone = runTicks(sim, COOLDOWN * 2);
    expect(ofType(alone, 'unitAttacked')).toEqual([]);
    expect(raider.hp).toBe(100);
    expect(mendwing.state).toBe('idle');
  });

  it('heals the Paragon of its Warden', () => {
    const hall = GAME_DATA.structures.find((def) => def.id === 'garrisonHall')!;
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: Math.max(hall.unlockTier, MENDWING.unlockTier),
          paragon: 'orrinVale',
          layout: [at('starheart', 20, 20), at('garrisonHall', 26, 20)],
          garrison: [{ unitType: 'mendwing', count: 1 }],
        },
      ),
    );
    const raider = held(sim, 'cragback', 30_500, 21_500, 100);
    const [sallied] = ofType(sim.step([]), 'garrisonSallied');
    const mendwing = sim.world.units.find((unit) => unit.id === sallied!.units[0]) as SimUnit;
    // Orrin Vale stands at home, hurt and held.
    const orrin = sim.world.units.find((unit) => unit.kind === 'paragon') as SimUnit;
    orrin.stunnedUntilTick = 100_000;
    orrin.hp = 50;

    const mended = ofType(runUntil(sim, 'unitMended'), 'unitMended');
    expect(mended).toMatchObject([{ unit: mendwing.id, target: orrin.id, units: [orrin.id] }]);
    expect(orrin.hp).toBe(50 + HEAL);
    expect(raider.hp).toBe(100);
  });
});

describe('a raid', () => {
  const stronghold = { layout: [at('starheart', 20, 20)] };
  const assault = ticksFromMs(GAME_DATA.rules.raid.scoutMs) + 1;

  it('is over when the raiders have only healers left', () => {
    const sim = createSim(
      duel(
        {
          tier: MENDWING.unlockTier,
          squads: [
            { unitType: 'mendwing', count: 1 },
            { unitType: 'kindling', count: 1 },
          ],
        },
        stronghold,
      ),
    );
    sim.step([
      from(0, land('mendwing', 22_000, 39_500)),
      from(0, land('kindling', 21_000, 39_500)),
    ]);
    runTicks(sim, assault + FALL);
    expect(sim.world.raids[0]).toMatchObject({ phase: 'assault' });
    // The Kindlings fall, every one. The Mendwing is alive and well.
    for (const unit of [...sim.world.units]) {
      if (unit.type === 'kindling') (unit as SimUnit).hp = 0;
    }
    const events = runTicks(sim, 3);
    expect(ofType(events, 'raidEnded')).toMatchObject([{ reason: 'noRaiders' }]);
    // It flies home with the survivors.
    expect(ofType(events, 'squadsReturned')).toMatchObject([
      { player: 0, unitType: 'mendwing', count: 1 },
    ]);
  });

  it('goes on while a squad that can fight is still on the skyship', () => {
    const sim = createSim(
      duel(
        {
          tier: MENDWING.unlockTier,
          squads: [
            { unitType: 'mendwing', count: 1 },
            { unitType: 'kindling', count: 1 },
          ],
        },
        stronghold,
      ),
    );
    sim.step([from(0, land('mendwing', 22_000, 39_500))]);
    const events = runTicks(sim, assault + 100);
    expect(ofType(events, 'raidEnded')).toEqual([]);
    expect(sim.world.raids[0]).toMatchObject({ phase: 'assault' });
  });

  it('is over at once for raiders who brought nothing that can fight', () => {
    const sim = createSim(
      duel({ tier: MENDWING.unlockTier, squads: [{ unitType: 'mendwing', count: 2 }] }, stronghold),
    );
    const events = runTicks(sim, assault + 2);
    expect(ofType(events, 'raidEnded')).toMatchObject([{ reason: 'noRaiders' }]);
    // Nothing landed, so nothing was lost.
    expect(sim.world.players[0]!.squads).toMatchObject([{ unitType: 'mendwing', count: 2 }]);
  });

  it('counts a flyer that fights like any other raider', () => {
    const sim = createSim(
      duel(
        { tier: MANTA.unlockTier, squads: [{ unitType: 'thunderManta', count: 1 }] },
        stronghold,
      ),
    );
    sim.step([from(0, land('thunderManta', 22_000, 39_500))]);
    const events = runTicks(sim, assault + 50);
    expect(ofType(events, 'raidEnded')).toEqual([]);
  });
});
