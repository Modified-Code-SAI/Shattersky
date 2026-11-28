/**
 * Attacks that are a cone: the shape itself, what such a breath catches and
 * what it leaves alone, and the Skywhale, which is the first to have one.
 */
import { GAME_DATA, type AttackDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Fixed,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { strikeCone, type Blow } from './combat.ts';
import * as fx from './fx.ts';
import { coneFrom, coneReachesPoint, coneReachesRect, type Rect } from './geometry.ts';
import { fire } from './projectiles.ts';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import {
  at,
  ctxFor,
  dataWith,
  duel,
  gather,
  ofType,
  raiderAt,
  raiderIn,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const SKYWHALE = unitDef('skywhale');
const CRAGBACK = unitDef('cragback');
const MANTA = unitDef('thunderManta');
const BREATH = SKYWHALE.attack!;
const WIDTH = BREATH.delivery.kind === 'cone' ? BREATH.delivery.widthMilli : 0;
const DAMAGE = SKYWHALE.levels[0]!.damage;
const WINDUP = ticksFromMs(BREATH.windupMs);
const COOLDOWN = ticksFromMs(BREATH.cooldownMs);

const EAST = 0;
const NORTH_EAST = ANGLE_TURN / 8;
const m = fixedFromMilli;
const rect = (x0: number, y0: number, x1: number, y1: number): Rect => ({
  x0: m(x0),
  y0: m(y0),
  x1: m(x1),
  y1: m(y1),
});

describe('a cone', () => {
  // From (10, 10) eastwards: 4 tiles long, and 2 wide where it ends.
  const cone = coneFrom(spot(10_000, 10_000), EAST, m(4_000), m(2_000));
  const reaches = (x: number, y: number, radius = 0): boolean =>
    coneReachesPoint(cone, spot(x, y), m(radius));

  it('catches what stands in it, from its start to its end and no further', () => {
    expect(reaches(12_000, 10_000)).toBe(true);
    expect(reaches(10_000, 10_000)).toBe(true);
    expect(reaches(14_000, 10_000)).toBe(true);
    expect(reaches(14_500, 10_000)).toBe(false);
    expect(reaches(9_500, 10_000)).toBe(false);
  });

  it('is a point where it starts and widens evenly to its end', () => {
    // At its end it is a tile to either side.
    expect(reaches(14_000, 10_900)).toBe(true);
    expect(reaches(14_000, 11_100)).toBe(false);
    expect(reaches(14_000, 9_100)).toBe(true);
    expect(reaches(14_000, 8_900)).toBe(false);
    // Halfway along it is half that.
    expect(reaches(12_000, 10_400)).toBe(true);
    expect(reaches(12_000, 10_600)).toBe(false);
    // Near its start, a spot that its far end would cover is well clear of it.
    expect(reaches(11_000, 10_900)).toBe(false);
  });

  it('catches a body that reaches into it, by as much as the body is wide', () => {
    expect(reaches(14_500, 10_000, 600)).toBe(true);
    expect(reaches(14_500, 10_000, 400)).toBe(false);
    expect(reaches(12_000, 10_700, 250)).toBe(true);
    expect(reaches(12_000, 10_700, 150)).toBe(false);
    expect(reaches(9_700, 10_000, 400)).toBe(true);
    expect(reaches(9_700, 10_000, 200)).toBe(false);
  });

  it('points whichever way it is turned', () => {
    const slanted = coneFrom(spot(10_000, 10_000), NORTH_EAST, m(4_000), m(2_000));
    expect(coneReachesPoint(slanted, spot(12_000, 12_000), 0 as Fixed)).toBe(true);
    // Due east of its start, where the first cone was thickest.
    expect(coneReachesPoint(slanted, spot(13_000, 10_000), 0 as Fixed)).toBe(false);
    expect(coneReachesPoint(slanted, spot(10_000, 13_000), 0 as Fixed)).toBe(false);
    // Past its end.
    expect(coneReachesPoint(slanted, spot(13_200, 13_200), 0 as Fixed)).toBe(false);
  });

  it('touches a building that any part of it lies on', () => {
    // Across its middle, over its start, and round all of it.
    expect(coneReachesRect(cone, rect(12_000, 9_500, 13_000, 10_500))).toBe(true);
    expect(coneReachesRect(cone, rect(9_500, 9_500, 10_500, 10_500))).toBe(true);
    expect(coneReachesRect(cone, rect(5_000, 5_000, 20_000, 20_000))).toBe(true);
    // Its far corner alone, at (14, 11).
    expect(coneReachesRect(cone, rect(13_800, 10_900, 15_000, 12_000))).toBe(true);
    expect(coneReachesRect(cone, rect(14_100, 11_100, 15_000, 12_000))).toBe(false);
  });

  it('misses a building beyond it, behind it or beside it', () => {
    expect(coneReachesRect(cone, rect(14_200, 9_000, 15_000, 11_000))).toBe(false);
    expect(coneReachesRect(cone, rect(8_000, 9_000, 9_500, 11_000))).toBe(false);
    expect(coneReachesRect(cone, rect(11_000, 11_200, 13_000, 12_000))).toBe(false);
    // Beside its start, on ground that its far end is wide enough to cover.
    expect(coneReachesRect(cone, rect(10_200, 10_500, 10_800, 11_000))).toBe(false);
    expect(coneReachesRect(cone, rect(10_200, 9_000, 10_800, 9_500))).toBe(false);
  });

  it('is as exact about buildings when it points across the tiles', () => {
    const slanted = coneFrom(spot(10_000, 10_000), NORTH_EAST, m(4_000), m(2_000));
    expect(coneReachesRect(slanted, rect(12_500, 12_500, 13_000, 13_000))).toBe(true);
    // Inside the square that holds the cone, and outside the cone.
    expect(coneReachesRect(slanted, rect(12_900, 10_200, 13_500, 10_800))).toBe(false);
    expect(coneReachesRect(slanted, rect(10_200, 12_900, 10_800, 13_500))).toBe(false);
  });
});

describe('a cone that strikes', () => {
  const BLOW: Blow = { damage: 5, bonus: [], knockback: 0, source: null };
  const CONE = coneFrom(spot(24_000, 21_500), EAST, m(4_000), m(2_000));

  /**
   * Seat 1's island with a Quarry on the tiles (20, 20) to (22, 22), and
   * raiders east of it: a Cragback and a Thunder Manta in the cone, and a
   * Cragback beside it.
   */
  function crowd() {
    const ctx = ctxFor(
      duel({ squads: [{ unitType: 'kindling', count: 1 }] }, { layout: [at('quarry', 20, 20)] }),
    );
    const walker = raiderAt(ctx, 'cragback', 26_000, 21_500);
    const flyer = raiderAt(ctx, 'thunderManta', 27_000, 21_500);
    const beside = raiderAt(ctx, 'cragback', 25_000, 24_000);
    gather(ctx);
    return { ctx, walker, flyer, beside, quarry: ctx.state.structures[0]! };
  }
  const WHOLE = { cragback: CRAGBACK.levels[0]!.hp, manta: MANTA.levels[0]!.hp };

  it('of the defenders harms the raiders in it on the layers it reaches, and no others', () => {
    const ground = crowd();
    strikeCone(ground.ctx, 1, CONE, 'ground', BLOW, true, EAST);
    expect(ground.walker.hp).toBe(WHOLE.cragback - 5);
    expect(ground.flyer.hp).toBe(WHOLE.manta);
    expect(ground.beside.hp).toBe(WHOLE.cragback);

    const air = crowd();
    strikeCone(air.ctx, 1, CONE, 'air', BLOW, true, EAST);
    expect(air.walker.hp).toBe(WHOLE.cragback);
    expect(air.flyer.hp).toBe(WHOLE.manta - 5);

    const both = crowd();
    strikeCone(both.ctx, 1, CONE, 'both', BLOW, true, EAST);
    expect(both.walker.hp).toBe(WHOLE.cragback - 5);
    expect(both.flyer.hp).toBe(WHOLE.manta - 5);
    expect(both.beside.hp).toBe(WHOLE.cragback);
  });

  it('catches a raider whose body reaches into it, though its middle does not', () => {
    // Two tiles along, the cone reaches half a tile to either side. A Cragback is 0.4 across.
    const near = crowd();
    near.walker.pos.y = m(22_200);
    strikeCone(near.ctx, 1, CONE, 'ground', BLOW, true, EAST);
    expect(near.walker.hp).toBe(WHOLE.cragback - 5);

    const far = crowd();
    far.walker.pos.y = m(22_500);
    strikeCone(far.ctx, 1, CONE, 'ground', BLOW, true, EAST);
    expect(far.walker.hp).toBe(WHOLE.cragback);
  });

  it('leaves another island alone, though its buildings stand on the same tiles', () => {
    const ctx = ctxFor(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }], layout: [at('quarry', 20, 20)] },
        { layout: [at('quarry', 20, 20)] },
      ),
    );
    gather(ctx);
    const [away, home] = ctx.state.structures;
    expect([away!.island, home!.island]).toEqual([0, 1]);
    const west = coneFrom(spot(24_000, 21_500), ANGLE_TURN / 2, m(4_000), m(2_000));
    strikeCone(ctx, 1, west, 'ground', BLOW, false, ANGLE_TURN / 2);
    expect(home!.hp).toBe(home!.maxHp - 5);
    expect(away!.hp).toBe(away!.maxHp);
  });

  it('of the defenders does nothing to their own buildings', () => {
    // Westwards from the same spot, over the Quarry.
    const { ctx, quarry } = crowd();
    const west = coneFrom(spot(24_000, 21_500), ANGLE_TURN / 2, m(4_000), m(2_000));
    strikeCone(ctx, 1, west, 'both', BLOW, true, ANGLE_TURN / 2);
    expect(quarry.hp).toBe(quarry.maxHp);
  });

  it('of the raiders breaks the buildings in it, unless it reaches only the air', () => {
    const west = coneFrom(spot(24_000, 21_500), ANGLE_TURN / 2, m(4_000), m(2_000));
    const ground = crowd();
    strikeCone(ground.ctx, 1, west, 'ground', BLOW, false, ANGLE_TURN / 2);
    expect(ground.quarry.hp).toBe(ground.quarry.maxHp - 5);

    const air = crowd();
    strikeCone(air.ctx, 1, west, 'air', BLOW, false, ANGLE_TURN / 2);
    expect(air.quarry.hp).toBe(air.quarry.maxHp);

    // Pointed away from the Quarry it does nothing to it, and never anything to its own side.
    const away = crowd();
    strikeCone(away.ctx, 1, CONE, 'both', BLOW, false, EAST);
    expect(away.quarry.hp).toBe(away.quarry.maxHp);
    expect(away.walker.hp).toBe(WHOLE.cragback);
    expect(away.flyer.hp).toBe(WHOLE.manta);
  });

  it('throws what it catches away from where it starts', () => {
    const { ctx, walker } = crowd();
    // The Cragback stands north-east of the start of this one.
    walker.pos.y = m(22_000);
    // A Cragback is heavy and shrugs off most of a push, so this is a hard one.
    const push: Blow = { ...BLOW, knockback: 6_000_000 };
    strikeCone(ctx, 1, CONE, 'ground', push, true, EAST);
    expect(walker.state).toBe('airborne');
    expect(walker.vel.x).toBeGreaterThan(0);
    expect(walker.vel.y).toBeGreaterThan(0);
    expect(walker.vel.x).toBeGreaterThan(walker.vel.y);
  });

  it('is what an attack with a cone lets go, with an event that says where it went', () => {
    const { ctx, walker, flyer, beside } = crowd();
    const attack: AttackDef = {
      hits: 'ground',
      rangeMilli: 3000,
      cooldownMs: 1000,
      windupMs: 500,
      delivery: { kind: 'cone', widthMilli: 2000, visual: 'testBreath' },
    };
    fire(ctx, {
      attack,
      damage: 7,
      owner: 1,
      island: 1,
      source: 99,
      fromDefender: true,
      from: { x: m(24_000), y: m(21_500), z: m(1_000) },
      aim: { kind: 'unit', unit: walker, body: CRAGBACK },
      edge: m(500),
    });
    expect(ctx.events.filter((event) => event.type === 'coneStruck')).toEqual([
      {
        tick: ctx.state.tick,
        type: 'coneStruck',
        visual: 'testBreath',
        island: 1,
        source: 99,
        from: { x: m(24_000), y: m(21_500), z: m(1_000) },
        direction: EAST,
        // Its range, counted from its own edge, and a tenth of a tile to spare.
        length: m(500 + 3000 + 100),
        width: m(2000),
      },
    ]);
    expect(walker.hp).toBe(WHOLE.cragback - 7);
    expect(flyer.hp).toBe(WHOLE.manta);
    expect(beside.hp).toBe(WHOLE.cragback);
    // It is no shot: nothing is on its way anywhere.
    expect(ctx.state.projectiles).toEqual([]);
    expect(ctx.events.some((event) => event.type === 'projectileFired')).toBe(false);
  });

  it('carries what the attack has against a kind of building, and its push', () => {
    const quarryDef = GAME_DATA.structures.find((def) => def.id === 'quarry')!;
    const attack: AttackDef = {
      hits: 'ground',
      rangeMilli: 3000,
      cooldownMs: 1000,
      windupMs: 500,
      delivery: { kind: 'cone', widthMilli: 2000, visual: 'testBreath' },
      bonusAgainst: [{ category: quarryDef.category, permille: 3000 }],
      knockback: 6_000_000,
    };
    const shot = {
      attack,
      damage: 7,
      island: 1,
      source: 99,
      from: { x: m(24_000), y: m(21_500), z: m(1_000) },
    };
    // From the raiders, westwards over the Quarry: three times the damage.
    const raid = crowd();
    fire(raid.ctx, {
      ...shot,
      owner: 0,
      fromDefender: false,
      aim: { kind: 'structure', structure: raid.quarry, def: quarryDef },
    });
    expect(raid.quarry.hp).toBe(raid.quarry.maxHp - 21);
    expect(ofType(raid.ctx.events, 'structureDamaged')).toMatchObject([{ source: 99 }]);

    // From the defenders, eastwards at the Cragback: plain damage, and a throw to the east.
    const home = crowd();
    fire(home.ctx, {
      ...shot,
      owner: 1,
      fromDefender: true,
      aim: { kind: 'unit', unit: home.walker, body: CRAGBACK },
    });
    expect(home.walker.hp).toBe(WHOLE.cragback - 7);
    expect(ofType(home.ctx.events, 'unitKnockedBack')).toMatchObject([
      { unit: home.walker.id, direction: EAST },
    ]);
    expect(ofType(home.ctx.events, 'unitDamaged')).toMatchObject([{ source: 99 }]);
  });

  it('goes the way its attacker faces from exactly the middle of a building', () => {
    const quarryDef = GAME_DATA.structures.find((def) => def.id === 'quarry')!;
    const attack: AttackDef = {
      hits: 'ground',
      rangeMilli: 3000,
      cooldownMs: 1000,
      windupMs: 500,
      delivery: { kind: 'cone', widthMilli: 2000, visual: 'testBreath' },
    };
    const directions = (facing: number | undefined, x: number, y: number): number[] => {
      const { ctx, quarry } = crowd();
      fire(ctx, {
        attack,
        damage: 7,
        owner: 2,
        island: 1,
        source: 99,
        fromDefender: false,
        from: { x: m(x), y: m(y), z: m(3_000) },
        aim: { kind: 'structure', structure: quarry, def: quarryDef },
        ...(facing === undefined ? {} : { facing }),
      });
      expect(quarry.hp).toBe(quarry.maxHp - 7);
      return ofType(ctx.events, 'coneStruck').map((event) => event.direction);
    };
    // The Quarry covers the tiles (20, 20) to (22, 22). Its middle is (21.5, 21.5).
    expect(directions(NORTH_EAST, 21_500, 21_500)).toEqual([NORTH_EAST]);
    expect(directions(undefined, 21_500, 21_500)).toEqual([EAST]);
    // From anywhere else above it, towards its middle, whichever way the attacker faces.
    expect(directions(NORTH_EAST, 20_500, 21_500)).toEqual([EAST]);
    // And from outside it, towards the nearest part of it: straight west from here.
    expect(directions(NORTH_EAST, 25_000, 22_500)).toEqual([ANGLE_TURN / 2]);
  });
});

/** Runs until an event of one type comes, for 400 ticks at most. Returns every event up to then. */
function runUntil(sim: Simulation, type: SimEvent['type']): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < 400; i++) {
    events.push(...sim.step([]));
    if (events.some((event) => event.type === type)) break;
  }
  return events;
}

describe('the Skywhale', () => {
  /**
   * Seat 1's island with a Starheart far to the north, a Quarry on the tiles
   * (20, 28) to (22, 30), and walls south of it: two that a breath from the
   * south catches, one just past either side of it, and one behind where the
   * Skywhale will be.
   */
  function island(): Simulation {
    return createSim(
      duel(
        { tier: SKYWHALE.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        {
          layout: [
            at('starheart', 20, 10),
            at('quarry', 20, 28),
            at('wall', 21, 32),
            at('wall', 22, 31),
            at('wall', 23, 31),
            at('wall', 19, 31),
            at('wall', 21, 35),
          ],
        },
      ),
    );
  }
  const structureAt = (sim: Simulation, tx: number, ty: number): SimStructure =>
    stateOf(sim).structures.find(
      (structure) => structure.tile.tx === tx && structure.tile.ty === ty,
    )!;
  /** The Skywhale 1.8 tiles south of the Quarry, edge to edge: within its range. */
  const inPlace = (sim: Simulation): SimUnit => raiderIn(sim, 'skywhale', 21_500, 34_000);

  it('flies, and goes for the nearest building that is no wall', () => {
    const sim = island();
    const whale = raiderIn(sim, 'skywhale', 21_500, 40_000);
    expect(whale.height).toBe(m(SKYWHALE.flyHeightMilli!));
    const started = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(started).toMatchObject([{ unit: whale.id, target: structureAt(sim, 20, 28).id }]);
    // It flew over the wall in its way, and stopped at the end of its range
    // from the Quarry's south side.
    const gap = whale.pos.y - m(SKYWHALE.radiusMilli) - m(31_000);
    expect(gap).toBeLessThanOrEqual(m(BREATH.rangeMilli) + 64);
    expect(gap).toBeGreaterThan(m(BREATH.rangeMilli - 200));
    expect(structureAt(sim, 21, 35).hp).toBe(structureAt(sim, 21, 35).maxHp);
  });

  it('breathes a wind-up after it starts, towards the nearest part of its target', () => {
    const sim = island();
    const whale = inPlace(sim);
    const started = ofType(sim.step([]), 'unitAttacked');
    expect(started).toHaveLength(1);
    expect(ofType(runTicks(sim, WINDUP - 1), 'coneStruck')).toEqual([]);
    const breath = ofType(sim.step([]), 'coneStruck');
    expect(breath).toEqual([
      {
        tick: started[0]!.tick + WINDUP,
        type: 'coneStruck',
        visual: 'whaleBreath',
        island: 1,
        source: whale.id,
        from: {
          x: whale.pos.x,
          y: whale.pos.y,
          z: fx.add(whale.height, fx.scale(m(SKYWHALE.heightMilli), 3, 4)),
        },
        // Straight north, which is towards a smaller y.
        direction: fx.atan2(m(-3_000), 0 as Fixed),
        length: m(SKYWHALE.radiusMilli + BREATH.rangeMilli + 100),
        width: m(WIDTH),
      },
    ]);
    // The next one starts a cooldown after the first started.
    const next = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(next[0]!.tick).toBe(started[0]!.tick + COOLDOWN);
  });

  it('harms every building in the cone and none outside it', () => {
    const sim = island();
    inPlace(sim);
    runUntil(sim, 'coneStruck');
    const lost = (tx: number, ty: number): number =>
      structureAt(sim, tx, ty).maxHp - structureAt(sim, tx, ty).hp;
    // The Quarry it aimed at, the wall in the middle of the cone and the one at its edge.
    expect(lost(20, 28)).toBe(DAMAGE);
    expect(lost(21, 32)).toBe(DAMAGE);
    expect(lost(22, 31)).toBe(DAMAGE);
    // The walls just past either side of it, which a cone a quarter wider
    // would catch, the wall behind it, and the Starheart.
    expect(lost(23, 31)).toBe(0);
    expect(lost(19, 31)).toBe(0);
    expect(lost(21, 35)).toBe(0);
    expect(lost(20, 10)).toBe(0);
  });

  it('harms the defenders on the ground in the cone, and no flyer', () => {
    const hall = GAME_DATA.structures.find((def) => def.id === 'garrisonHall')!;
    const sim = createSim(
      duel(
        { tier: SKYWHALE.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: Math.max(hall.unlockTier, MANTA.unlockTier),
          paragon: 'orrinVale',
          // The hall covers the tiles (20, 28) to (22, 30).
          layout: [at('starheart', 20, 10), at('garrisonHall', 20, 28)],
          garrison: [{ unitType: 'thunderManta', count: 1 }],
        },
      ),
    );
    const whale = inPlace(sim);
    const [sallied] = ofType(sim.step([]), 'garrisonSallied');
    const manta = stateOf(sim).units.find((unit) => unit.id === sallied!.units[0])!;
    const orrin = stateOf(sim).units.find((unit) => unit.kind === 'paragon')!;
    // Both are put in the middle of the cone and held there. The Skywhale is
    // held as well until then, so that its first breath finds them in place.
    for (const unit of [manta, orrin]) {
      unit.pos.x = m(21_500);
      unit.pos.y = m(32_500);
      unit.stunnedUntilTick = 100_000;
    }
    const before = { manta: manta.hp, orrin: orrin.hp };
    const events = runUntil(sim, 'coneStruck');
    expect(ofType(events, 'coneStruck')).toMatchObject([{ source: whale.id }]);
    expect(orrin.hp).toBe(before.orrin - DAMAGE);
    expect(manta.hp).toBe(before.manta);
  });

  it('turns its breath on a defender it fights, and spares the building it came for', () => {
    const sim = createSim(
      duel(
        { tier: SKYWHALE.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: [at('starheart', 20, 10), at('quarry', 20, 28)] },
      ),
    );
    const whale = inPlace(sim);
    // Orrin Vale stands 3 tiles east of it, held there, and it has turned on him.
    const orrin = stateOf(sim).units.find((unit) => unit.kind === 'paragon')!;
    orrin.pos.x = m(24_500);
    orrin.pos.y = m(34_000);
    orrin.stunnedUntilTick = 100_000;
    whale.foe = orrin.id;
    const before = orrin.hp;
    const events = runUntil(sim, 'coneStruck');
    expect(ofType(events, 'unitAttacked')).toMatchObject([{ unit: whale.id, target: orrin.id }]);
    expect(ofType(events, 'coneStruck')).toMatchObject([
      {
        source: whale.id,
        direction: EAST,
        length: m(SKYWHALE.radiusMilli + BREATH.rangeMilli + 100),
      },
    ]);
    expect(orrin.hp).toBe(before - DAMAGE);
    expect(structureAt(sim, 20, 28).hp).toBe(structureAt(sim, 20, 28).maxHp);
  });

  it('loses a breath to a stun, and holds it when its target is gone', () => {
    const sim = island();
    const whale = inPlace(sim);
    sim.step([]);
    whale.stunnedUntilTick = sim.world.tick + WINDUP + 4;
    expect(ofType(runTicks(sim, WINDUP + 4), 'coneStruck')).toEqual([]);
    expect(structureAt(sim, 20, 28).hp).toBe(structureAt(sim, 20, 28).maxHp);

    const other = island();
    inPlace(other);
    other.step([]);
    // The Quarry falls to something else in the middle of the wind-up.
    structureAt(other, 20, 28).hp = 0;
    structureAt(other, 20, 28).state = 'destroyed';
    expect(ofType(runTicks(other, WINDUP), 'coneStruck')).toEqual([]);
    expect(structureAt(other, 21, 32).hp).toBe(structureAt(other, 21, 32).maxHp);
  });

  it('breathes towards the middle of a building it is right above', () => {
    const sim = createSim(
      duel(
        { tier: SKYWHALE.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        { layout: [at('starheart', 20, 20)] },
      ),
    );
    // The Starheart covers the tiles (20, 20) to (23, 23). Its middle is (22, 22).
    const whale = raiderIn(sim, 'skywhale', 21_000, 23_000);
    const breath = ofType(runUntil(sim, 'coneStruck'), 'coneStruck');
    expect(breath).toMatchObject([{ source: whale.id, direction: fx.atan2(m(-1_000), m(1_000)) }]);
    const starheart = structureAt(sim, 20, 20);
    expect(starheart.maxHp - starheart.hp).toBe(DAMAGE);
  });

  it('breathes the way it faces from exactly above the middle of a building', () => {
    const sim = createSim(
      duel(
        { tier: SKYWHALE.unlockTier, squads: [{ unitType: 'kindling', count: 1 }] },
        { layout: [at('starheart', 20, 20)] },
      ),
    );
    const whale = raiderIn(sim, 'skywhale', 22_000, 22_000);
    whale.facing = NORTH_EAST;
    const breath = ofType(runUntil(sim, 'coneStruck'), 'coneStruck');
    expect(breath).toMatchObject([{ source: whale.id, direction: NORTH_EAST }]);
    // There was nowhere to turn to, so it still faces as it did.
    expect(whale.facing).toBe(NORTH_EAST);
    const starheart = structureAt(sim, 20, 20);
    expect(starheart.maxHp - starheart.hp).toBe(DAMAGE);
  });

  it('breathes harder at a level its Warden has researched', () => {
    const first = SKYWHALE.levels[0]!;
    const data = dataWith({
      units: {
        skywhale: {
          levels: [
            first,
            // Twice as hard: more than that would fell the Quarry outright.
            { ...first, damage: DAMAGE * 2, researchCost: { aether: 10 }, researchMs: 1000 },
          ],
        },
      },
    });
    const sim = createSim(
      duel(
        {
          tier: SKYWHALE.unlockTier,
          squads: [{ unitType: 'kindling', count: 1 }],
          research: [{ subject: 'skywhale', level: 2 }],
        },
        { layout: [at('starheart', 20, 10), at('quarry', 20, 28)] },
      ),
      data,
    );
    const whale = inPlace(sim);
    whale.level = 2;
    runUntil(sim, 'coneStruck');
    expect(structureAt(sim, 20, 28).maxHp - structureAt(sim, 20, 28).hp).toBe(DAMAGE * 2);
  });
});
