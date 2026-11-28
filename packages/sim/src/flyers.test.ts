/**
 * Units that fly: the height they keep, what can and cannot reach them, and
 * what happens when one is thrown. The Thunder Manta is the first of them.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type Fixed,
  type SimEvent,
  type Simulation,
  type Vec2,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { bodyOf, restHeightOf } from './bodies.ts';
import { knockBack, removeUnit, strikeArea, type Blow } from './combat.ts';
import type { Ctx } from './context.ts';
import * as fx from './fx.ts';
import { advancePhysics } from './physics.ts';
import { advanceProjectiles, fire } from './projectiles.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import {
  at,
  ctxFor,
  dataWith,
  duel,
  from,
  gather,
  land,
  ofType,
  paragonOf,
  raiderAt,
  raiderIn,
  ring,
  runRaid,
  runTicks,
  spot,
} from './testing.ts';

const MANTA = GAME_DATA.units.find((def) => def.id === 'thunderManta')!;
const KINDLING = GAME_DATA.units.find((def) => def.id === 'kindling')!;
const GLINTSHOT = GAME_DATA.units.find((def) => def.id === 'glintshot')!;
const TORTOISE = GAME_DATA.units.find((def) => def.id === 'siegeTortoise')!;
const HALL = GAME_DATA.structures.find((def) => def.id === 'garrisonHall')!;

/** The height a Thunder Manta flies at. */
const UP = fixedFromMilli(MANTA.flyHeightMilli!);

/** A raider with one Thunder Manta, and the tier that has them. */
const MANTA_RAIDER = { tier: MANTA.unlockTier, squads: [{ unitType: 'thunderManta', count: 1 }] };

/** Moves the units for one tick: thrown ones fly, and the rest make room. */
function physicsTick(ctx: Ctx): void {
  ctx.state.tick += 1;
  gather(ctx);
  advancePhysics(ctx);
}

/** Lands every shot in the air, however long it takes. */
function landShots(ctx: Ctx): void {
  for (let i = 0; i < 200 && ctx.state.projectiles.length > 0; i++) {
    ctx.state.tick += 1;
    gather(ctx);
    advanceProjectiles(ctx);
  }
}

describe('the height a unit rests at', () => {
  it('is its flying height for a unit in the air, and the ground for any other', () => {
    for (const body of [...GAME_DATA.units, ...GAME_DATA.paragons]) {
      const rest = body.layer === 'air' ? fixedFromMilli(body.flyHeightMilli!) : 0;
      expect(restHeightOf(body), body.id).toBe(rest);
    }
    expect(restHeightOf(MANTA)).toBe(UP);
    expect(UP).toBeGreaterThan(0);
    // Something that is gone from the game data is on the ground.
    expect(restHeightOf(undefined)).toBe(0);
    // A height written on a unit that walks does not lift it.
    expect(restHeightOf({ ...KINDLING, flyHeightMilli: 3000 })).toBe(0);
  });
});

describe('a unit that flies', () => {
  it('is at its height from the moment it lands, and stays there', () => {
    const sim = createSim(duel(MANTA_RAIDER, { layout: [at('quarry', 20, 20)] }));
    const heights = new Set<number>();
    const states = new Set<string>();
    sim.step([from(0, land('thunderManta', 21_500, 3_000))]);
    while (sim.world.raids[0]?.phase !== 'ended' && sim.world.tick < 2000) {
      sim.step([]);
      for (const unit of sim.world.units) {
        heights.add(unit.height);
        states.add(unit.state);
      }
    }
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
    expect([...heights]).toEqual([UP]);
    // It flew there and fought there, and was never thrown.
    expect(states.has('moving')).toBe(true);
    expect(states.has('attacking')).toBe(true);
    expect(states.has('airborne')).toBe(false);
  });

  it('leaves a unit on the ground at no height at all', () => {
    const sim = createSim(
      duel({ squads: [{ unitType: 'kindling', count: 1 }] }, { layout: [at('quarry', 20, 20)] }),
    );
    sim.step([from(0, land('kindling', 21_500, 3_000))]);
    runTicks(sim, 60);
    expect(sim.world.units).toHaveLength(KINDLING.squadSize);
    expect(sim.world.units.every((unit) => unit.height === 0)).toBe(true);
  });

  it('goes over a ring of walls that a squad on foot has to break', () => {
    // The ring is three tiles clear of the turret, so no burst reaches it.
    const layout = [at('boltTurret', 20, 20), ...ring('wall', 17, 17, 24, 24)];
    const sim = createSim(duel(MANTA_RAIDER, { layout }));
    const events = runRaid(sim, [from(0, land('thunderManta', 21_500, 3_000))]);
    expect(ofType(events, 'structureDestroyed').map((event) => event.structureType)).toEqual([
      'boltTurret',
    ]);
    expect(ofType(events, 'structureDamaged').every((hit) => hit.structure === 1)).toBe(true);
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
    // The Bolt Turret is made for the ground. It never fired, and the Manta is unhurt.
    expect(ofType(events, 'projectileFired').every((shot) => shot.visual === 'blastEgg')).toBe(
      true,
    );
    expect(ofType(events, 'unitDamaged')).toEqual([]);

    // A squad on foot that lands on the same spot has the ring in its way.
    const onFoot = createSim(duel({ squads: [{ unitType: 'kindling', count: 1 }] }, { layout }));
    const theirs = runRaid(onFoot, [from(0, land('kindling', 21_500, 3_000))]);
    expect(ofType(theirs, 'structureDamaged').some((hit) => hit.structure !== 1)).toBe(true);
  });

  it('drops its eggs from where it flies, and they burst on everything near', () => {
    // Two walls right beside the Bolt Turret it is sent at: inside the burst.
    const layout = [at('boltTurret', 20, 20), at('wall', 22, 20), at('wall', 22, 21)];
    const sim = createSim(duel(MANTA_RAIDER, { layout }));
    const events = runRaid(sim, [from(0, land('thunderManta', 21_500, 3_000, 1))]);
    const eggs = ofType(events, 'projectileFired');
    expect(eggs.length).toBeGreaterThan(0);
    for (const egg of eggs) {
      expect(egg.visual).toBe('blastEgg');
      // It leaves the Manta's body, up in the air, and comes down on the turret.
      expect(egg.from.z).toBeGreaterThan(UP);
      expect(egg.from.z).toBeLessThan(UP + fixedFromMilli(MANTA.heightMilli));
      expect(egg.to.z).toBeLessThan(UP);
      expect(egg.landTick).toBeGreaterThan(egg.tick);
    }
    const hurt = new Set(ofType(events, 'structureDamaged').map((event) => event.structure));
    expect([...hurt].sort()).toEqual([1, 2, 3]);
  });

  it('is shot at where it flies by a weapon made for the air', () => {
    const sim = createSim(duel(MANTA_RAIDER, { layout: [at('watchspire', 20, 20)] }));
    sim.step([from(0, land('thunderManta', 21_500, 3_000))]);
    const events = runTicks(sim, 400);
    const shots = ofType(events, 'projectileFired').filter((shot) => shot.visual === 'spireShot');
    expect(shots.length).toBeGreaterThan(0);
    const middle = UP + fixedFromMilli(MANTA.heightMilli) / 2;
    for (const shot of shots) expect(shot.to.z).toBe(middle);
    expect(ofType(events, 'unitDamaged').length).toBeGreaterThan(0);
  });

  it('comes out of a Garrison Hall at its height', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: Math.max(HALL.unlockTier, MANTA.unlockTier),
          // The hall covers the tiles (26, 20) to (28, 22) and faces east.
          layout: [at('starheart', 20, 20), at('garrisonHall', 26, 20)],
          garrison: [{ unitType: 'thunderManta', count: 1 }],
        },
      ),
    );
    // A raider right beside the hall brings the Manta out.
    const raider = raiderIn(sim, 'cragback', 30_500, 21_500);
    const [sallied] = ofType(sim.step([]), 'garrisonSallied');
    expect(sallied?.units).toHaveLength(1);
    const manta = sim.world.units.find((unit) => unit.id === sallied!.units[0])!;
    // Up in the air on the tick it came out.
    expect(manta).toMatchObject({ kind: 'defender', type: 'thunderManta', height: UP });

    // It drops its eggs on the raider under it, who cannot reach it.
    const events = runTicks(sim, 200);
    const hits = ofType(events, 'unitDamaged');
    expect(hits.some((hit) => hit.unit === raider.id && hit.source === manta.id)).toBe(true);
    expect(hits.every((hit) => hit.unit !== manta.id)).toBe(true);
    expect(manta.height).toBe(UP);
  });

  it('comes out of a fallen Siege Tortoise at its height', () => {
    expect(TORTOISE.layer).toBe('ground');
    const ctx = ctxFor(
      duel({ tier: GAME_DATA.ascension.at(-1)!.tier }, { layout: [at('starheart', 20, 20)] }),
    );
    const carrier = raiderAt(ctx, 'siegeTortoise', 22_000, 39_500);
    carrier.squad = 77;
    ctx.state.raids[0]!.holds.push({
      carrier: 77,
      host: 0,
      owner: 0,
      unitType: 'thunderManta',
      units: null,
    });
    removeUnit(ctx, carrier, 'slain');
    expect(ofType(ctx.events, 'squadReleased')).toHaveLength(1);
    const out = ctx.state.units.filter((unit) => unit.type === 'thunderManta');
    expect(out).toHaveLength(MANTA.squadSize);
    for (const manta of out) expect(manta).toMatchObject({ kind: 'raider', height: UP });
  });
});

describe('a blast', () => {
  /** A Thunder Manta and a Kindling of the raiders on one spot, and a Quarry beside them. */
  function crowd() {
    const ctx = ctxFor(duel(MANTA_RAIDER, { layout: [at('quarry', 20, 20)] }));
    const manta = raiderAt(ctx, 'thunderManta', 24_000, 21_000);
    const kindling = raiderAt(ctx, 'kindling', 24_000, 21_000);
    gather(ctx);
    return { ctx, manta, kindling, quarry: ctx.state.structures[0]! };
  }
  const BLOW: Blow = { damage: 5, bonus: [], knockback: 0, source: null };
  const AT = spot(24_000, 21_000);
  const WIDE = fixedFromMilli(3000);

  it('of the defenders harms the raiders on the layers it reaches, and no others', () => {
    const ground = crowd();
    strikeArea(ground.ctx, 1, AT, WIDE, 'ground', BLOW, true, 0);
    expect(ground.kindling.hp).toBe(KINDLING.levels[0]!.hp - 5);
    expect(ground.manta.hp).toBe(MANTA.levels[0]!.hp);

    const air = crowd();
    strikeArea(air.ctx, 1, AT, WIDE, 'air', BLOW, true, 0);
    expect(air.kindling.hp).toBe(KINDLING.levels[0]!.hp);
    expect(air.manta.hp).toBe(MANTA.levels[0]!.hp - 5);

    const both = crowd();
    strikeArea(both.ctx, 1, AT, WIDE, 'both', BLOW, true, 0);
    expect(both.kindling.hp).toBe(KINDLING.levels[0]!.hp - 5);
    expect(both.manta.hp).toBe(MANTA.levels[0]!.hp - 5);
    // A defender's blast does nothing to the island's own structures.
    expect(both.quarry.hp).toBe(both.quarry.maxHp);
  });

  it('of the raiders breaks structures, unless it reaches only the air', () => {
    const ground = crowd();
    strikeArea(ground.ctx, 1, AT, WIDE, 'ground', BLOW, false, 0);
    expect(ground.quarry.hp).toBe(ground.quarry.maxHp - 5);
    // The raiders' own troops are not what it is meant for.
    expect(ground.kindling.hp).toBe(KINDLING.levels[0]!.hp);
    expect(ground.manta.hp).toBe(MANTA.levels[0]!.hp);

    const both = crowd();
    strikeArea(both.ctx, 1, AT, WIDE, 'both', BLOW, false, 0);
    expect(both.quarry.hp).toBe(both.quarry.maxHp - 5);

    const air = crowd();
    strikeArea(air.ctx, 1, AT, WIDE, 'air', BLOW, false, 0);
    expect(air.quarry.hp).toBe(air.quarry.maxHp);
  });

  it('from a shot reaches what the weapon that fired it hits', () => {
    // A boulder that bursts where the two stand, from a weapon for the ground.
    const { ctx, manta, kindling } = crowd();
    const shot = {
      damage: 7,
      owner: 1,
      island: 1,
      source: 1,
      fromDefender: true,
      from: { x: fixedFromMilli(20_000), y: fixedFromMilli(21_000), z: fx.ZERO },
      aim: { kind: 'unit', unit: kindling, body: KINDLING },
    } as const;
    const boulder = {
      hits: 'ground',
      rangeMilli: 9000,
      cooldownMs: 1000,
      windupMs: 100,
      delivery: { kind: 'projectile', speedMilliPerSec: 9000, arc: true, visual: 'cometShot' },
      splashRadiusMilli: 2000,
    } as const;
    fire(ctx, { ...shot, attack: boulder });
    expect(ctx.state.projectiles[0]).toMatchObject({ hits: 'ground' });
    landShots(ctx);
    expect(kindling.hp).toBe(KINDLING.levels[0]!.hp - 7);
    expect(manta.hp).toBe(MANTA.levels[0]!.hp);

    // The same boulder from a weapon that hits both.
    fire(ctx, { ...shot, attack: { ...boulder, hits: 'both' } });
    expect(ctx.state.projectiles[0]).toMatchObject({ hits: 'both' });
    landShots(ctx);
    expect(kindling.hp).toBe(KINDLING.levels[0]!.hp - 14);
    expect(manta.hp).toBe(MANTA.levels[0]!.hp - 7);
  });
});

describe('a sweeping blow', () => {
  // No unit of the game sweeps yet, so these tests give one a blow that does.
  const SWEEP = 1500;

  it('at a foe on the ground catches the others on the ground, and no flyer over them', () => {
    const data: GameData = {
      ...GAME_DATA,
      paragons: GAME_DATA.paragons.map((paragon) => ({
        ...paragon,
        attack: { ...paragon.attack, splashRadiusMilli: SWEEP },
      })),
    };
    // Seat 1's Orrin Vale stands at (22, 19) at home. He strikes at the ground.
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
      ),
      data,
    );
    expect(data.paragons[0]!.attack).toMatchObject({ hits: 'ground', delivery: { kind: 'melee' } });
    const near = raiderIn(sim, 'cragback', 23_200, 19_000);
    const beside = raiderIn(sim, 'cragback', 23_200, 20_200);
    const above = raiderIn(sim, 'thunderManta', 23_200, 19_600);
    for (const unit of [near, beside, above]) unit.stunnedUntilTick = 100_000;
    const hits = ofType(runTicks(sim, 100), 'unitDamaged');
    const hurt = new Set(hits.map((hit) => hit.unit));
    expect(hurt.has(near.id)).toBe(true);
    expect(hurt.has(beside.id)).toBe(true);
    expect(hurt.has(above.id)).toBe(false);
    expect(above.hp).toBe(MANTA.levels[0]!.hp);
  });

  it('at a structure catches no flyer that defends it', () => {
    const cragback = GAME_DATA.units.find((def) => def.id === 'cragback')!;
    expect(cragback.attack).toMatchObject({ hits: 'ground', delivery: { kind: 'melee' } });
    const data = dataWith({
      units: { cragback: { attack: { ...cragback.attack!, splashRadiusMilli: SWEEP } } },
    });
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: Math.max(HALL.unlockTier, MANTA.unlockTier),
          layout: [at('starheart', 20, 20), at('garrisonHall', 26, 20)],
          garrison: [{ unitType: 'thunderManta', count: 1 }],
        },
      ),
      data,
    );
    // Right beside the hall, which it sets about. The Manta comes out over it.
    const raider = raiderIn(sim, 'cragback', 29_800, 21_500);
    const events = runTicks(sim, 200);
    const manta = sim.world.units.find((unit) => unit.type === 'thunderManta')!;
    expect(manta).toMatchObject({ kind: 'defender', height: UP });
    const blows = ofType(events, 'structureDamaged').filter((hit) => hit.source === raider.id);
    expect(blows.length).toBeGreaterThan(1);
    // It hovers within the sweep of those blows, and none of them touches it.
    const reach = fixedFromMilli(SWEEP);
    const apart = fx.length(fx.sub(manta.pos.x, raider.pos.x), fx.sub(manta.pos.y, raider.pos.y));
    expect(apart).toBeLessThan(reach);
    expect(ofType(events, 'unitDamaged').every((hit) => hit.unit !== manta.id)).toBe(true);
    expect(manta.hp).toBe(MANTA.levels[0]!.hp);
  });
});

describe('an arcing shot', () => {
  it('comes down on the ground under a unit on foot, and up where a flyer is', () => {
    const ctx = ctxFor(duel(MANTA_RAIDER, { layout: [at('quarry', 20, 20)] }));
    const manta = raiderAt(ctx, 'thunderManta', 24_000, 21_000);
    const kindling = raiderAt(ctx, 'kindling', 26_000, 30_000);
    gather(ctx);
    const lob = GLINTSHOT.attack!;
    expect(lob).toMatchObject({ hits: 'both', delivery: { arc: true } });
    const shot = {
      attack: lob,
      damage: 9,
      owner: 1,
      island: 1,
      source: 1,
      fromDefender: true,
      from: { x: fixedFromMilli(22_000), y: fixedFromMilli(24_000), z: fixedFromMilli(600) },
    } as const;

    fire(ctx, { ...shot, aim: { kind: 'unit', unit: kindling, body: KINDLING } });
    expect(ctx.state.projectiles[0]!.to.z).toBe(0);
    landShots(ctx);
    expect(kindling.hp).toBe(KINDLING.levels[0]!.hp - 9);

    fire(ctx, { ...shot, aim: { kind: 'unit', unit: manta, body: MANTA } });
    const lobbed = ctx.state.projectiles[0]!;
    expect(lobbed.to.z).toBe(UP + fixedFromMilli(MANTA.heightMilli) / 2);
    // It is aimed at a spot and follows nothing, as an arcing shot does.
    expect(lobbed.target).toBeNull();
    landShots(ctx);
    expect(manta.hp).toBe(MANTA.levels[0]!.hp - 9);
  });
});

describe('a flyer that is thrown', () => {
  /** The push that sends a unit of this mass off at eight tiles a second. */
  const pushFor = (mass: number): number => 8000 * mass;

  /** A raider one tile inside the eastern rim. */
  function atTheRim(type: string): { ctx: Ctx; unit: SimUnit; edge: Fixed } {
    const ctx = ctxFor(duel(MANTA_RAIDER, { layout: [at('quarry', 20, 20)] }));
    const island = ctx.state.islands[1]!;
    const x = island.centre.x + island.rimRadius - fixedFromMilli(1000);
    const unit = raiderAt(ctx, type, 0, 0);
    unit.pos.x = x as Fixed;
    unit.pos.y = island.centre.y;
    return { ctx, unit, edge: (island.centre.x + island.rimRadius) as Fixed };
  }

  it('rises from its height and catches itself there again, over land or not', () => {
    const { ctx, unit, edge } = atTheRim('thunderManta');
    knockBack(ctx, unit, bodyOf(ctx, unit)!, pushFor(MANTA.mass), 0);
    expect(unit.state).toBe('airborne');
    let top = unit.height;
    let ticks = 0;
    while (unit.state === 'airborne' && ticks < 400) {
      physicsTick(ctx);
      ticks += 1;
      top = fx.max(top, unit.height);
      // Never below the height it flies at.
      expect(unit.height).toBeGreaterThanOrEqual(UP);
    }
    expect(ticks).toBeGreaterThan(2);
    expect(top).toBeGreaterThan(UP);
    // Out over the rim, still in the fight, and at its own height again.
    expect(unit.pos.x).toBeGreaterThan(edge);
    expect(unit).toMatchObject({ state: 'idle', height: UP, climb: 0, goneTick: null });
    expect(unit.vel).toEqual({ x: 0, y: 0 });
    expect(unit.hp).toBe(MANTA.levels[0]!.hp);
    // And it stays there.
    for (let i = 0; i < 100; i++) physicsTick(ctx);
    expect(unit).toMatchObject({ state: 'idle', height: UP });
    expect(ofType(ctx.events, 'unitDied')).toEqual([]);
  });

  it('where a unit on foot thrown the same way falls past the rim', () => {
    const { ctx, unit, edge } = atTheRim('kindling');
    knockBack(ctx, unit, bodyOf(ctx, unit)!, pushFor(KINDLING.mass), 0);
    for (let i = 0; i < 400 && unit.hp > 0; i++) physicsTick(ctx);
    expect(unit.pos.x).toBeGreaterThan(edge);
    expect(ofType(ctx.events, 'unitDied')).toMatchObject([{ unit: unit.id, cause: 'fell' }]);
  });
});

describe('a flyer left beyond the rim by a throw', () => {
  it('flies back and fights on', () => {
    const sim = createSim(
      duel({ squads: [{ unitType: 'kindling', count: 1 }] }, { layout: [at('quarry', 20, 20)] }),
    );
    // Three tiles off the western edge of the island's tiles, over nothing.
    const manta = raiderIn(sim, 'thunderManta', -3_000, 21_500);
    const events = runRaid(sim, []);
    expect(ofType(events, 'structureDestroyed')).toMatchObject([{ structureType: 'quarry' }]);
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
    // Unhurt, and gone from the island only when the raid was won.
    expect(ofType(events, 'unitDied')).toMatchObject([{ unit: manta.id, cause: 'retreated' }]);
    expect(manta).toMatchObject({ hp: MANTA.levels[0]!.hp, height: UP });
  });
});

describe('the powers that blast', () => {
  /** A raider that will not move or act of its own accord for the whole test. */
  function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
    const unit = raiderIn(sim, type, x, y);
    unit.stunnedUntilTick = 100_000;
    return unit;
  }
  const power = (slot: 0 | 1, aim: Vec2 | null): Command => ({
    type: 'useParagonPower',
    slot,
    at: aim,
    target: null,
  });
  /** Seat 1 is at home with Orrin Vale, who stands at (22, 19), and seat 0 raids it. */
  const home = duel(
    { squads: [{ unitType: 'kindling', count: 1 }] },
    { tier: 2, paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
  );
  const hurtIn = (events: readonly SimEvent[]): number[] => [
    ...new Set(ofType(events, 'unitDamaged').map((hit) => hit.unit)),
  ];

  it('Boulder Hurl bursts on the ground, under a flyer that it leaves alone', () => {
    const sim = createSim(home);
    const kindling = held(sim, 'kindling', 22_000, 14_000);
    const manta = held(sim, 'thunderManta', 22_000, 14_000);
    const used = sim.step([from(1, power(0, spot(22_000, 14_000)))]);
    expect(ofType(used, 'paragonPowerUsed')).toMatchObject([{ power: 'boulderHurl' }]);
    const events = runTicks(sim, 80);
    expect(ofType(events, 'projectileLanded')).toMatchObject([{ visual: 'boulderHurl' }]);
    expect(hurtIn(events)).toEqual([kindling.id]);
    expect(manta).toMatchObject({ hp: MANTA.levels[0]!.hp, height: UP });
    expect(ofType(events, 'unitKnockedBack').every((thrown) => thrown.unit !== manta.id)).toBe(
      true,
    );
  });

  it('Ground Slam goes through the ground, and a flyer over him feels nothing', () => {
    const sim = createSim(home);
    const kindling = held(sim, 'kindling', 24_000, 19_000);
    const manta = held(sim, 'thunderManta', 22_500, 19_000);
    const used = sim.step([from(1, power(1, null))]);
    expect(ofType(used, 'paragonPowerUsed')).toMatchObject([{ power: 'groundSlam' }]);
    const events = runTicks(sim, 40);
    expect(hurtIn(events)).toEqual([kindling.id]);
    expect(manta).toMatchObject({ hp: MANTA.levels[0]!.hp, height: UP });
    expect(ofType(events, 'unitKnockedBack').every((thrown) => thrown.unit !== manta.id)).toBe(
      true,
    );
  });

  it('Starstrike falls from the sky, and hurts what flies where it lands', () => {
    // Seat 1's Orrin Vale has wings in this test, and is in the air at home.
    const winged: GameData = {
      ...GAME_DATA,
      paragons: GAME_DATA.paragons.map((paragon) => ({
        ...paragon,
        layer: 'air',
        flyHeightMilli: 2500,
      })),
    };
    const sim = createSim(
      duel(
        {
          tier: 2,
          invocations: [{ invocation: 'starstrike', count: 1 }],
          squads: [{ unitType: 'kindling', count: 1 }],
        },
        { paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
      ),
      winged,
    );
    const orrin = paragonOf(sim, 1)!;
    expect(orrin.height).toBe(fixedFromMilli(2500));
    const cast: Command = {
      type: 'castInvocation',
      invocation: 'starstrike',
      at: { x: orrin.pos.x, y: orrin.pos.y },
      direction: null,
    };
    const events = [...sim.step([from(0, cast)]), ...runTicks(sim, 40)];
    expect(ofType(events, 'projectileLanded')).toMatchObject([{ visual: 'starstrike' }]);
    expect(hurtIn(events)).toEqual([orrin.id]);
  });
});

describe('a Paragon that flies', () => {
  // The game has none yet. This one is Orrin Vale with wings, for the test.
  const WINGED: GameData = {
    ...GAME_DATA,
    paragons: GAME_DATA.paragons.map((paragon) => ({
      ...paragon,
      layer: 'air',
      flyHeightMilli: 2500,
    })),
  };
  const HIGH = fixedFromMilli(2500);

  it('is at its height at home, on a raid, and home again', () => {
    const sim = createSim(
      duel(
        { paragon: 'orrinVale', layout: [at('starheart', 20, 20)] },
        { layout: [at('starheart', 20, 20), at('quarry', 26, 20)] },
      ),
      WINGED,
    );
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, height: HIGH });
    sim.step([from(0, { type: 'landParagon', at: spot(21_500, 3_000) })]);
    runTicks(sim, 60);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 1, height: HIGH });
    sim.step([from(0, { type: 'retreat' })]);
    runTicks(sim, 5);
    expect(sim.world.raids[0]).toMatchObject({ phase: 'ended' });
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, height: HIGH });
  });

  it('stands on the ground when it is one that walks', () => {
    const sim = createSim(
      duel({ paragon: 'orrinVale', layout: [at('starheart', 20, 20)] }, { layout: [] }),
    );
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, height: 0 });
  });
});

describe('game data for a test', () => {
  it('can make any unit fly by giving it a height', () => {
    const data = dataWith({ units: { kindling: { layer: 'air', flyHeightMilli: 1500 } } });
    const sim = createSim(
      duel({ squads: [{ unitType: 'kindling', count: 1 }] }, { layout: [at('quarry', 20, 20)] }),
      data,
    );
    sim.step([from(0, land('kindling', 21_500, 3_000))]);
    runTicks(sim, 40);
    expect(sim.world.units.length).toBe(KINDLING.squadSize);
    for (const unit of sim.world.units) expect(unit.height).toBe(fixedFromMilli(1500));
  });
});
