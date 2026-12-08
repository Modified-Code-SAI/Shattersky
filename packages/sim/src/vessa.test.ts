/**
 * Vessa Kirin, Stormstride: Lightning Dash, Static Field and Tempest Run.
 */
import { GAME_DATA, type ParagonPowerDef } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import { at, duel, from, ofType, raiderIn, runTicks, spot, stateOf } from './testing.ts';

const VESSA = GAME_DATA.paragons.find((def) => def.id === 'vessaKirin')!;
const [DASH, FIELD, TEMPEST] = VESSA.powers as [ParagonPowerDef, ParagonPowerDef, ParagonPowerDef];
const FALL_TICKS = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);
const TURRET = GAME_DATA.structures.find((def) => def.id === 'boltTurret')!;
const RELOAD = ticksFromMs(TURRET.weapon!.cooldownMs);
/** The middle of an island, where she stands at home on one with nothing built. */
const MIDDLE = 22_000;
/** Her body and a Cragback's, side by side. */
const BESIDE = fixedFromMilli(VESSA.radiusMilli + 400);
const SHARDS = { skystone: 0, aether: 0, starshards: 10 };

function power(slot: 0 | 1 | 2, x?: number, y?: number): Command {
  return {
    type: 'useParagonPower',
    slot,
    at: x === undefined || y === undefined ? null : spot(x, y),
    target: null,
  };
}

/** Seat 1's Vessa at home, while seat 0 raids its island with squads still to send. */
function atHome(layout = [] as ReturnType<typeof at>[], tier = 1, resources = SHARDS): Simulation {
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      { paragon: 'vessaKirin', tier, resources, layout },
    ),
  );
}

/** Seat 0's Vessa on a raid on seat 1, landed at (22, 3), due south of the middle. */
function onRaid(setup: MatchSetup): Simulation {
  const sim = createSim(setup);
  sim.step([from(0, { type: 'landParagon', at: spot(MIDDLE, 3_000) })]);
  runTicks(sim, FALL_TICKS);
  return sim;
}

function vessaOf(sim: Simulation, seat: number): SimUnit {
  return stateOf(sim).units.find((unit) => unit.kind === 'paragon' && unit.owner === seat)!;
}

/** A raider held where it is put, too tough to fall in a test. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  unit.hp = 100_000;
  unit.maxHp = 100_000;
  return unit;
}

function blowsOn(events: readonly SimEvent[], id: number, source: number): number[] {
  return ofType(events, 'unitDamaged')
    .filter((event) => event.unit === id && event.source === source)
    .map((event) => event.amount);
}

/** The ticks on which a structure fired. */
function shotsOf(events: readonly SimEvent[], structure: number): number[] {
  return ofType(events, 'projectileFired')
    .filter((event) => event.source === structure)
    .map((event) => event.tick);
}

function gaps(ticks: readonly number[]): number[] {
  return ticks.slice(1).map((tick, i) => tick - ticks[i]!);
}

describe('Vessa Kirin', () => {
  it('is a speedster with a dash, a field and a run, as the design has them', () => {
    expect(VESSA).toMatchObject({
      name: 'Vessa Kirin',
      title: 'Stormstride',
      archetype: 'Lightning speedster',
      layer: 'ground',
    });
    expect(VESSA.powers.map((entry) => [entry.id, entry.slot, entry.unlockTier])).toEqual([
      ['lightningDash', 0, 1],
      ['staticField', 1, 2],
      ['tempestRun', 2, 3],
    ]);
    expect(VESSA.powers.map((entry) => entry.behaviour)).toEqual([
      'lightningDash',
      'staticField',
      'tempestRun',
    ]);
    // Faster on her feet than the other Paragons and every unit.
    for (const body of [...GAME_DATA.units, ...GAME_DATA.paragons]) {
      if (body.id === VESSA.id) continue;
      expect(body.speedMilliPerSec).toBeLessThan(VESSA.speedMilliPerSec);
    }
    expect(DASH.targeting).toBe('point');
    expect(TEMPEST.params.strikes).toBe(10);
    expect(TEMPEST.cost).toEqual({ starshards: 10 });
  });
});

describe('Lightning Dash', () => {
  it('streaks her to the spot, and strikes and stuns the enemies on foot along her line', () => {
    const sim = atHome();
    const vessa = vessaOf(sim, 1);
    expect(vessa.pos).toEqual(spot(MIDDLE, MIDDLE));
    const reach = (DASH.radiusMilli ?? 0) + 400;
    const onLine = held(sim, 'cragback', MIDDLE, 26_000);
    const toOneSide = held(sim, 'cragback', MIDDLE + reach - 100, 28_000);
    const tooFar = held(sim, 'cragback', MIDDLE + reach + 100, 27_000);
    const flyer = held(sim, 'thunderManta', MIDDLE, 27_000);
    const pastTheEnd = held(sim, 'cragback', MIDDLE, 30_000 + reach + 100);

    const used = sim.step([from(1, power(0, MIDDLE, 30_000))]);
    expect(ofType(used, 'paragonPowerUsed')).toMatchObject([
      { paragon: 'vessaKirin', power: 'lightningDash', slot: 0, at: spot(MIDDLE, 30_000) },
    ]);
    // She holds still for the wind-up.
    const early = runTicks(sim, ticksFromMs(DASH.windupMs!) - 1);
    expect(ofType(early, 'paragonDashed')).toEqual([]);
    expect(vessa.pos).toEqual(spot(MIDDLE, MIDDLE));
    // One that could act is stunned by it.
    onLine.stunnedUntilTick = 0;

    const events = sim.step([]);
    const [dash] = ofType(events, 'paragonDashed');
    expect(dash).toMatchObject({
      player: 1,
      paragon: 'vessaKirin',
      unit: vessa.id,
      power: 'lightningDash',
      island: 1,
      from: spot(MIDDLE, MIDDLE),
      to: spot(MIDDLE, 30_000),
      struck: [onLine.id, toOneSide.id],
    });
    // From there she goes on with her turn: here, after the nearest raider.
    expect(
      fx.length(fx.sub(vessa.pos.x, dash!.to.x), fx.sub(vessa.pos.y, dash!.to.y)),
    ).toBeLessThan(fixedFromMilli(500));
    for (const unit of [onLine, toOneSide]) {
      expect(blowsOn(events, unit.id, vessa.id)).toEqual([DASH.params.damage]);
    }
    for (const unit of [tooFar, flyer, pastTheEnd]) {
      expect(blowsOn(events, unit.id, vessa.id)).toEqual([]);
    }
    expect(onLine).toMatchObject({
      state: 'stunned',
      stunnedUntilTick: dash!.tick + ticksFromMs(DASH.params.stunMs!),
    });
    expect(sim.world.players[1]!.paragon!.powerReadyTicks[0]).toBe(
      used[0]!.tick + ticksFromMs(DASH.cooldownMs),
    );
  });

  it('stops her short of a wall in her way, and the wall stands', () => {
    const walls = [18, 19, 20, 21, 22, 23, 24, 25, 26].map((tx) => at('wall', tx, 26));
    const sim = atHome(walls);
    const vessa = vessaOf(sim, 1);
    const beyond = held(sim, 'cragback', MIDDLE, 28_000);
    sim.step([from(1, power(0, MIDDLE, 30_000))]);
    const events = runTicks(sim, ticksFromMs(DASH.windupMs!));
    // Her body touches the wall at 25.6, so the last step with room is at 25.5.
    expect(ofType(events, 'paragonDashed')[0]!.to).toEqual(spot(MIDDLE, 25_500));
    expect(vessa.pos.y).toBeLessThanOrEqual(fixedFromMilli(25_600));
    expect(ofType(events, 'structureDamaged')).toEqual([]);
    expect(blowsOn(events, beyond.id, vessa.id)).toEqual([]);
  });

  it('takes her through her own gates, but not through the gates of the island she raids', () => {
    const gated = (ty: number) =>
      [18, 19, 20, 21, 22, 23, 24, 25, 26].map((tx) =>
        at(tx === 21 || tx === 22 ? 'gate' : 'wall', tx, ty),
      );
    const sim = atHome(gated(26));
    sim.step([from(1, power(0, MIDDLE, 30_000))]);
    const events = runTicks(sim, ticksFromMs(DASH.windupMs!));
    expect(ofType(events, 'paragonDashed')[0]!.to).toEqual(spot(MIDDLE, 30_000));

    const raid = onRaid(
      duel(
        { paragon: 'vessaKirin', squads: [{ unitType: 'kindling', count: 3 }] },
        { layout: gated(6) },
      ),
    );
    raid.step([from(0, power(0, MIDDLE, 10_000))]);
    const raidEvents = runTicks(raid, ticksFromMs(DASH.windupMs!));
    // Her body touches the gate at 5.6.
    expect(ofType(raidEvents, 'paragonDashed')[0]!.to.y).toBeLessThanOrEqual(
      fixedFromMilli(6_000 - VESSA.radiusMilli),
    );
    expect(ofType(raidEvents, 'structureDamaged')).toEqual([]);
  });

  it('goes no farther than its range, and stops inside the rim', () => {
    const setup = duel(
      { paragon: 'vessaKirin', squads: [{ unitType: 'kindling', count: 3 }] },
      { layout: [at('quarry', 30, 30)] },
    );
    const far = onRaid(setup);
    const runner = vessaOf(far, 0);
    const start = { x: runner.pos.x, y: runner.pos.y };
    // Straight north, far out of her range.
    const north: Command = {
      type: 'useParagonPower',
      slot: 0,
      at: { x: start.x, y: fixedFromMilli(40_000) },
      target: null,
    };
    far.step([from(0, north)]);
    const farEvents = runTicks(far, ticksFromMs(DASH.windupMs!));
    expect(ofType(farEvents, 'paragonDashed')[0]!.to).toEqual({
      x: start.x,
      y: fx.add(start.y, fixedFromMilli(DASH.rangeMilli!)),
    });

    const edge = onRaid(setup);
    const island = stateOf(edge).islands[1]!;
    const other = vessaOf(edge, 0);
    const before = other.pos.x;
    // West by south-west, where the rim curves in before the edge of the map.
    edge.step([from(0, power(0, 13_000, -1_400))]);
    const edgeEvents = runTicks(edge, ticksFromMs(DASH.windupMs!));
    const end = ofType(edgeEvents, 'paragonDashed')[0]!.to;
    expect(end.x).toBeLessThan(before);
    expect(end.x).toBeGreaterThan(fx.sub(before, fixedFromMilli(DASH.rangeMilli!)));
    const fromMiddle = fx.length(fx.sub(end.x, island.centre.x), fx.sub(end.y, island.centre.y));
    const most = fx.sub(island.rimRadius, fixedFromMilli(VESSA.radiusMilli));
    expect(fromMiddle).toBeLessThanOrEqual(most);
    expect(fromMiddle).toBeGreaterThan(fx.sub(most, fixedFromMilli(250)));
    expect(other.state).not.toBe('falling');
  });
});

describe('Static Field', () => {
  // One turret the field reaches, and one it does not that still reaches her.
  const near = at('boltTurret', 21, 6);
  const away = at('boltTurret', 26, 7);
  const setup = (tier: number): MatchSetup =>
    duel(
      { paragon: 'vessaKirin', tier, squads: [{ unitType: 'kindling', count: 3 }] },
      { layout: [near, away] },
    );

  it('needs Ascension II', () => {
    expect(onRaid(setup(1)).check(from(0, power(1)))).toBe('locked');
    expect(onRaid(setup(2)).check(from(0, power(1)))).toBeNull();
  });

  it('makes the defenses it reaches take twice as long to reload, while it lasts', () => {
    const sim = onRaid(setup(2));
    const vessa = vessaOf(sim, 0);
    // Too tough to fall, and held still where she landed except to raise the field.
    vessa.hp = 100_000;
    vessa.maxHp = 100_000;
    vessa.stunnedUntilTick = sim.world.tick + 6 * RELOAD;
    const [nearTurret, awayTurret] = stateOf(sim).structures.filter(
      (structure) => structure.type === 'boltTurret',
    );
    const before = runTicks(sim, 6 * RELOAD);
    expect(gaps(shotsOf(before, nearTurret!.id))).toEqual([RELOAD, RELOAD, RELOAD, RELOAD, RELOAD]);

    const stood = { x: vessa.pos.x, y: vessa.pos.y };
    sim.step([from(0, power(1))]);
    runTicks(sim, ticksFromMs(FIELD.windupMs!));
    vessa.stunnedUntilTick = 100_000;
    // It lies where she stood as it went up.
    const [zone] = stateOf(sim).zones;
    expect(zone).toMatchObject({
      ability: 'staticField',
      owner: 0,
      island: 1,
      at: stood,
      radius: fixedFromMilli(FIELD.radiusMilli!),
    });
    const raisedTick = zone!.startTick;
    expect(zone!.endTick).toBe(raisedTick + ticksFromMs(FIELD.durationMs!));
    // A second field on the same spot slows it no more, and a stronger one on
    // another island not at all.
    stateOf(sim).zones.push(
      { ...zone!, id: zone!.id + 1000, at: { ...zone!.at } },
      { ...zone!, id: zone!.id + 1001, at: { ...zone!.at }, island: 0, amount: 4000 },
    );

    const during = runTicks(sim, ticksFromMs(FIELD.durationMs!));
    const slowed = shotsOf(during, nearTurret!.id).filter((tick) => tick > raisedTick + RELOAD);
    expect(slowed.length).toBeGreaterThanOrEqual(4);
    const twice = Math.trunc((RELOAD * FIELD.params.cooldownPermille!) / 1000);
    expect(twice).toBe(2 * RELOAD);
    expect(gaps(slowed)).toEqual(slowed.slice(1).map(() => twice));
    // The one it does not reach fires as fast as ever.
    const steady = shotsOf(during, awayTurret!.id);
    expect(steady.length).toBeGreaterThanOrEqual(8);
    expect(gaps(steady)).toEqual(steady.slice(1).map(() => RELOAD));

    // Once they are over, it reloads as fast as before.
    expect(stateOf(sim).zones).toEqual([]);
    const after = shotsOf(runTicks(sim, 8 * RELOAD), nearTurret!.id).slice(1);
    expect(after.length).toBeGreaterThanOrEqual(5);
    expect(gaps(after)).toEqual(after.slice(1).map(() => RELOAD));
  });

  it('leaves her own defenses be when she raises it at home', () => {
    const sim = atHome([at('boltTurret', 21, 24)], 2);
    const turret = stateOf(sim).structures[0]!;
    held(sim, 'cragback', MIDDLE, 27_500);
    sim.step([from(1, power(1))]);
    runTicks(sim, ticksFromMs(FIELD.windupMs!));
    expect(stateOf(sim).zones).toMatchObject([{ ability: 'staticField', owner: 1 }]);
    const shots = shotsOf(runTicks(sim, 8 * RELOAD), turret.id);
    expect(shots.length).toBeGreaterThanOrEqual(6);
    expect(gaps(shots)).toEqual(shots.slice(1).map(() => RELOAD));
  });
});

describe('Tempest Run', () => {
  const EVERY = ticksFromMs(TEMPEST.params.everyMs!);

  it('needs Ascension III and ten Starshards', () => {
    expect(atHome([], 2).check(from(1, power(2)))).toBe('locked');
    expect(atHome([], 3, { ...SHARDS, starshards: 9 }).check(from(1, power(2)))).toBe(
      'notEnoughResources',
    );
    expect(atHome([], 3).check(from(1, power(2)))).toBeNull();
  });

  it('strikes ten enemies in a row, the nearest she has not struck each time, each once', () => {
    // Her own Quarry, nearer than most of them, is no target.
    const sim = atHome([at('quarry', 21, 15)], 3);
    const vessa = vessaOf(sim, 1);
    // Two rows of eight on either side of her.
    const raiders = [20_000, 24_000].flatMap((y) =>
      [15_000, 17_000, 19_000, 21_000, 23_000, 25_000, 27_000, 29_000].map((x) =>
        held(sim, 'cragback', x, y),
      ),
    );
    const used = sim.step([from(1, power(2))]);
    expect(sim.world.players[1]!.resources.starshards).toBe(0);
    const events = runTicks(sim, ticksFromMs(TEMPEST.windupMs!) + 12 * EVERY);
    const leaps = ofType(events, 'paragonDashed');
    expect(leaps).toHaveLength(TEMPEST.params.strikes!);
    // The first as the wind-up ends, and one every quarter of a second after it.
    expect(leaps.map((leap) => leap.tick)).toEqual(
      leaps.map((_, i) => used[0]!.tick + ticksFromMs(TEMPEST.windupMs!) + i * EVERY),
    );
    // Not one more after the tenth.
    expect(ofType(runTicks(sim, 4 * EVERY), 'paragonDashed')).toEqual([]);
    const struck: number[] = [];
    for (const leap of leaps) {
      expect(leap).toMatchObject({ unit: vessa.id, power: 'tempestRun', island: 1 });
      expect(leap.struck).toHaveLength(1);
      const target = raiders.find((raider) => raider.id === leap.struck[0])!;
      // The nearest of those she has not struck yet, from where she stood.
      const left = raiders.filter((raider) => !struck.includes(raider.id));
      const distanceSq = (raider: SimUnit): number =>
        fx.lengthSq(fx.sub(raider.pos.x, leap.from.x), fx.sub(raider.pos.y, leap.from.y));
      const nearest = Math.min(...left.map(distanceSq));
      expect(distanceSq(target)).toBe(nearest);
      expect(left.find((raider) => distanceSq(raider) === nearest)!.id).toBe(target.id);
      // She stands beside it to strike.
      const apart = fx.length(fx.sub(leap.to.x, target.pos.x), fx.sub(leap.to.y, target.pos.y));
      expect(Math.abs(apart - BESIDE)).toBeLessThanOrEqual(2);
      struck.push(target.id);
    }
    expect(new Set(struck).size).toBe(TEMPEST.params.strikes!);
    const tempestDamage = Math.trunc(
      (TEMPEST.params.damage! * VESSA.levels[2]!.damage) / VESSA.levels[0]!.damage,
    );
    for (const raider of raiders) {
      // Her own blows after the run are smaller.
      const blows = blowsOn(events, raider.id, vessa.id).filter(
        (amount) => amount === tempestDamage,
      );
      expect(blows).toEqual(struck.includes(raider.id) ? [tempestDamage] : []);
    }
    // It is over, and she can do as she is told again.
    expect(stateOf(sim).units.find((unit) => unit.id === vessa.id)!.cast).toBeNull();
  });

  it('keeps her busy while it lasts, and a stun ends it', () => {
    const sim = atHome([], 3);
    const vessa = vessaOf(sim, 1);
    const tempestDamage = Math.trunc(
      (TEMPEST.params.damage! * VESSA.levels[2]!.damage) / VESSA.levels[0]!.damage,
    );
    for (const x of [15_000, 17_000, 19_000, 25_000, 27_000, 29_000])
      held(sim, 'cragback', x, 22_000);
    sim.step([from(1, power(2))]);
    const first = runTicks(sim, ticksFromMs(TEMPEST.windupMs!) + 2 * EVERY + 2);
    expect(ofType(first, 'paragonDashed')).toHaveLength(3);
    // Between leaps she strikes nothing of her own accord.
    expect(vessa.state).toBe('attacking');
    const ownBlows = ofType(first, 'unitDamaged').filter(
      (event) => event.source === vessa.id && event.amount !== tempestDamage,
    );
    expect(ownBlows).toEqual([]);
    expect(sim.check(from(1, power(0, MIDDLE, 30_000)))).toBe('onCooldown');
    vessa.stunnedUntilTick = sim.world.tick + 2;
    const rest = runTicks(sim, 6 * EVERY);
    expect(ofType(rest, 'paragonDashed')).toEqual([]);
    expect(vessa.cast).toBeNull();
  });

  it('strikes a flyer too, and stays inside the rim to do it', () => {
    const sim = atHome([], 3);
    const island = stateOf(sim).islands[1]!;
    const rim = Math.round((island.rimRadius * 1000) / 65_536);
    // She stands 3 tiles in from the south rim, and a Thunder Manta hovers 2
    // tiles past it, where she has no room to stand beside it.
    const vessa = vessaOf(sim, 1);
    vessa.pos.y = fixedFromMilli(MIDDLE - rim + 3_000);
    const manta = held(sim, 'thunderManta', MIDDLE, MIDDLE - rim - 2_000);
    sim.step([from(1, power(2))]);
    const leaps = ofType(
      runTicks(sim, ticksFromMs(TEMPEST.windupMs!) + 2 * EVERY),
      'paragonDashed',
    );
    expect(leaps.map((leap) => leap.struck)).toEqual([[manta.id]]);
    const to = leaps[0]!.to;
    const fromMiddle = fx.length(fx.sub(to.x, island.centre.x), fx.sub(to.y, island.centre.y));
    expect(fromMiddle).toBeLessThanOrEqual(
      fx.sub(island.rimRadius, fixedFromMilli(VESSA.radiusMilli)),
    );
  });

  it('ends early when nothing is left in her reach', () => {
    const sim = atHome([], 3);
    const reach = TEMPEST.params.reachMilli!;
    const near = [held(sim, 'cragback', 24_000, 22_000), held(sim, 'cragback', 26_000, 22_000)];
    // Out of her reach from the last of those.
    held(sim, 'cragback', 26_000 - 800 - reach - 1_000, 22_000);
    sim.step([from(1, power(2))]);
    const events = runTicks(sim, ticksFromMs(TEMPEST.windupMs!) + 10 * EVERY);
    expect(ofType(events, 'paragonDashed').map((leap) => leap.struck[0])).toEqual(
      near.map((raider) => raider.id),
    );
  });

  it('on a raid strikes the buildings she can see too, but not walls or traps', () => {
    const layout = [
      at('wall', 21, 6),
      at('wall', 22, 6),
      at('wall', 23, 6),
      at('snapmine', 25, 7),
      at('quarry', 18, 6),
      at('boltTurret', 25, 9),
      at('starheart', 20, 14),
      // Hidden until a raider comes within 3 tiles of it, which she never does.
      at('ambushCoil', 12, 12),
    ];
    const sim = onRaid(
      duel(
        {
          paragon: 'vessaKirin',
          tier: 3,
          resources: SHARDS,
          squads: [{ unitType: 'kindling', count: 3 }],
        },
        { layout },
      ),
    );
    const vessa = vessaOf(sim, 0);
    vessa.hp = 100_000;
    vessa.maxHp = 100_000;
    const structures = stateOf(sim).structures;
    const idOf = (type: string): number[] =>
      structures.filter((structure) => structure.type === type).map((structure) => structure.id);
    // A trap a raider has seen, as one is while its fuse burns, is still no target.
    for (const mine of structures.filter((structure) => structure.type === 'snapmine')) {
      mine.hidden = false;
    }
    sim.step([from(0, power(2))]);
    const events = runTicks(sim, ticksFromMs(TEMPEST.windupMs!) + 10 * EVERY);
    const struck = ofType(events, 'paragonDashed').flatMap((leap) => leap.struck);
    expect([...struck].sort((a, b) => a - b)).toEqual(
      [...idOf('quarry'), ...idOf('boltTurret'), ...idOf('starheart')].sort((a, b) => a - b),
    );
    const blows = ofType(events, 'structureDamaged').filter((event) => event.source === vessa.id);
    expect(blows.filter((blow) => struck.includes(blow.structure)).length).toBeGreaterThanOrEqual(
      3,
    );
    expect(blows.filter((blow) => idOf('wall').includes(blow.structure))).toEqual([]);
  });
});
