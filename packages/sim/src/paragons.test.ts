/**
 * Paragons: at home, on a raid, under orders, falling and coming back.
 */
import { GAME_DATA } from '@shattersky/data';
import { TICK_RATE, fixedFromMilli, ticksFromMs, type Command } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import {
  at,
  duel,
  from,
  land,
  ofType,
  paragonOf,
  raiderIn,
  ring,
  runRaid,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const ORRIN = GAME_DATA.paragons.find((def) => def.id === 'orrinVale')!;
const ORRIN_HP = ORRIN.levels[0]!.hp;
const REVIVE_TICKS = ticksFromMs(GAME_DATA.rules.paragon.reviveMs);
const FALL_TICKS = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);

/** A stronghold of a Starheart alone, on tiles 20 to 23. */
const HEART = [at('starheart', 20, 20)];

function landParagon(x: number, y: number): Command {
  return { type: 'landParagon', at: spot(x, y) };
}

function move(x: number, y: number): Command {
  return { type: 'orderParagon', order: { kind: 'move', to: spot(x, y) } };
}

function attack(target: number): Command {
  return { type: 'orderParagon', order: { kind: 'attack', target } };
}

describe('a Paragon at home', () => {
  it('stands beside its Starheart from the first tick', () => {
    const sim = createSim(duel({ paragon: 'orrinVale' }, { paragon: 'orrinVale', layout: HEART }));
    const [raider, defender] = sim.world.players;
    const mine = paragonOf(sim, 1)!;
    expect(mine).toMatchObject({
      kind: 'paragon',
      type: 'orrinVale',
      island: 1,
      squad: null,
      hp: ORRIN_HP,
      maxHp: ORRIN_HP,
      // Half a tile clear of the Starheart's south side.
      pos: spot(22_000, 19_000),
    });
    expect(defender!.paragon).toMatchObject({ unit: mine.id, revivesTick: null });
    // An island with no Starheart: the middle of it.
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: spot(22_000, 22_000) });
    expect(raider!.paragon!.unit).toBe(paragonOf(sim, 0)!.id);
    // A seat that brought none has none.
    const without = createSim(duel({}, { layout: HEART }));
    expect(without.world.units).toHaveLength(0);
    expect(without.world.players[1]!.paragon).toBeNull();
  });

  it('stands on the nearest free ground when its place is built on', () => {
    // A Bolt Turret on the tiles (20, 18) to (21, 19) and a Watchspire on
    // (22, 18) to (23, 19): its place is on the seam between them, with the
    // Starheart behind it. South of both is the nearest ground with room.
    const keep = [...HEART, at('boltTurret', 20, 18), at('watchspire', 22, 18)];
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }], paragon: 'orrinVale', layout: keep },
        { paragon: 'orrinVale', layout: keep },
      ),
    );
    const free = spot(22_000, 17_500);
    const orrin = paragonOf(sim, 1)!;
    expect(orrin.pos).toEqual(free);
    // The physics has no cause to move it, so it stands where it was put.
    runTicks(sim, 20);
    expect(orrin).toMatchObject({ pos: free, state: 'idle' });

    // From there it can fight: a squad lands to the south and it goes for it.
    sim.step([from(0, land('kindling', 22_500, 3_000))]);
    let fought = false;
    for (let tick = 0; tick < 400 && !fought; tick++) {
      sim.step([]);
      fought = paragonOf(sim, 1)?.state === 'attacking';
    }
    expect(fought).toBe(true);

    // The raider's own Paragon comes home from the raid to free ground too.
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: free });
    sim.step([from(0, landParagon(22_500, 3_000))]);
    runTicks(sim, FALL_TICKS + 5);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 1 });
    sim.step([from(0, { type: 'retreat' })]);
    expect(paragonOf(sim, 0)).toMatchObject({ island: 0, pos: free });
  });

  it('looks for room inside the rim, and keeps its place when a gate or a trap is there', () => {
    // Its own gate and its own trap are no obstacle to it.
    const open = createSim(
      duel(
        {},
        { paragon: 'orrinVale', layout: [...HEART, at('gate', 22, 19), at('snapmine', 21, 18)] },
      ),
    );
    expect(paragonOf(open, 1)!.pos).toEqual(spot(22_000, 19_000));

    // A wall is. Walled in on its own tile row, it stands just beyond the wall.
    const walls = [20, 21, 22, 23].map((tx) => at('wall', tx, 19));
    const walled = createSim(duel({}, { paragon: 'orrinVale', layout: [...HEART, ...walls] }));
    const pos = paragonOf(walled, 1)!.pos;
    expect(pos).toEqual(spot(22_000, 18_500));
  });

  it('goes for raiders that come near, and they do not last', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: HEART },
      ),
    );
    const orrin = paragonOf(sim, 1)!;
    const events = runRaid(sim, [from(0, land('kindling', 22_000, 2_000))]);
    const swings = ofType(events, 'unitAttacked').filter((event) => event.unit === orrin.id);
    expect(swings.length).toBeGreaterThanOrEqual(5);
    // Every one of the five fell to him: nothing else on the island fights.
    const deaths = ofType(events, 'unitDied');
    expect(deaths.map((event) => event.cause)).toEqual(Array(5).fill('slain'));
    const wounds = ofType(events, 'unitDamaged').filter((event) => event.unit !== orrin.id);
    expect(wounds.every((event) => event.source === orrin.id)).toBe(true);
    expect(ofType(events, 'raidEnded')[0]).toMatchObject({ reason: 'noRaiders', sigils: [] });
    // He is still there afterwards.
    expect(paragonOf(sim, 1)).toMatchObject({ id: orrin.id, state: 'idle' });
  });

  it('leaves alone a raider that keeps its distance', () => {
    const sim = createSim(duel({}, { paragon: 'orrinVale', layout: HEART }));
    const far = raiderIn(sim, 'cragback', 22_000, 10_000);
    far.stunnedUntilTick = 10_000;
    runTicks(sim, 60);
    expect(paragonOf(sim, 1)).toMatchObject({
      state: 'idle',
      target: null,
      pos: spot(22_000, 19_000),
    });
    // Within six tiles he goes for it.
    far.pos.y = fixedFromMilli(14_000);
    runTicks(sim, 5);
    expect(paragonOf(sim, 1)).toMatchObject({ state: 'moving', target: far.id });
  });

  it('draws the attention of the raider it attacks', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'cragback', count: 1 }] },
        { paragon: 'orrinVale', layout: [...HEART, at('boltTurret', 20, 26)] },
      ),
    );
    const orrin = paragonOf(sim, 1)!;
    // The Cragback is after the turret, and walks past him on its way.
    const events = [
      ...sim.step([from(0, land('cragback', 22_000, 2_000, 2))]),
      ...runTicks(sim, 600),
    ];
    const cragback = sim.world.units.find((unit) => unit.kind === 'raider');
    const blows = ofType(events, 'unitAttacked');
    const firstByOrrin = blows.find((event) => event.unit === orrin.id)!;
    const atOrrin = blows.filter((event) => event.target === orrin.id);
    expect(firstByOrrin.target).not.toBe(orrin.id);
    // It turned on him only once he had struck it.
    expect(atOrrin.length).toBeGreaterThan(0);
    expect(atOrrin[0]!.tick).toBeGreaterThan(firstByOrrin.tick);
    expect(ofType(events, 'unitDamaged').some((event) => event.unit === orrin.id)).toBe(true);
    // And it never got to the turret while he held it.
    expect(ofType(events, 'structureDamaged')).toHaveLength(0);
    expect(cragback === undefined || cragback.target === orrin.id).toBe(true);
  });

  it('walks where it is told, and attacks what it is told to', () => {
    const sim = createSim(duel({}, { paragon: 'orrinVale', layout: HEART }));
    const far = raiderIn(sim, 'cragback', 22_000, 6_000);
    far.stunnedUntilTick = 10_000;
    sim.step([from(1, move(30_000, 14_000))]);
    expect(paragonOf(sim, 1)).toMatchObject({ state: 'moving' });
    runTicks(sim, 100);
    const arrived = paragonOf(sim, 1)!;
    expect(Math.abs(arrived.pos.x - fixedFromMilli(30_000))).toBeLessThan(fixedFromMilli(1_100));
    expect(Math.abs(arrived.pos.y - fixedFromMilli(14_000))).toBeLessThan(fixedFromMilli(1_100));
    expect(arrived.state).toBe('idle');

    // Much further off than he would go of his own accord.
    const events = [...sim.step([from(1, attack(far.id))]), ...runTicks(sim, 200)];
    expect(ofType(events, 'unitAttacked').some((event) => event.target === far.id)).toBe(true);
    expect(ofType(events, 'unitDamaged').some((event) => event.unit === far.id)).toBe(true);
  });

  it('refuses orders that make no sense', () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: HEART },
      ),
    );
    const raider = raiderIn(sim, 'cragback', 22_000, 6_000);
    expect(sim.check(from(0, move(22_000, 22_000)))).toBe('unknownType');
    expect(sim.check(from(1, move(22_000, 22_000)))).toBeNull();
    expect(sim.check(from(1, move(60_000, 22_000)))).toBe('unknownTarget');
    expect(sim.check(from(1, attack(raider.id)))).toBeNull();
    // Not his own Starheart, not himself, and not something that is not there.
    expect(sim.check(from(1, attack(1)))).toBe('unknownTarget');
    expect(sim.check(from(1, attack(paragonOf(sim, 1)!.id)))).toBe('unknownTarget');
    expect(sim.check(from(1, attack(999)))).toBe('unknownTarget');
    const broken = { type: 'orderParagon', order: { kind: 'move', to: { x: 1.5, y: 2 } } };
    expect(sim.check(from(1, broken as Command))).toBe('malformed');
    const odd = { type: 'orderParagon', order: { kind: 'dance' } };
    expect(sim.check(from(1, odd as unknown as Command))).toBe('malformed');
  });

  it('heals at home once the raid is over, as fast as survivors do', () => {
    // The raider holds a squad back, which keeps the raid open.
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { paragon: 'orrinVale', layout: HEART },
      ),
    );
    const orrin = stateOf(sim).units[0]!;
    orrin.hp = 100;
    // Not while the raid is on.
    runTicks(sim, 40);
    expect(orrin.hp).toBe(100);
    sim.step([from(0, { type: 'retreat' })]);
    const healTicks = ticksFromMs(GAME_DATA.rules.raid.survivorHealMs);
    runTicks(sim, healTicks / 2);
    expect(orrin.hp).toBeGreaterThan(100 + ORRIN_HP / 2 - 10);
    expect(orrin.hp).toBeLessThan(ORRIN_HP);
    runTicks(sim, healTicks / 2);
    expect(orrin.hp).toBe(ORRIN_HP);
  });
});

describe('a Paragon on a raid', () => {
  /** Seat 0 brings Orrin Vale and no squads, against a quarry behind a wall. */
  function soloRaid() {
    return createSim(duel({ paragon: 'orrinVale' }, { layout: [at('quarry', 20, 20)] }));
  }

  it('leaves home as a comet and lands as the same unit', () => {
    const sim = soloRaid();
    const id = paragonOf(sim, 0)!.id;
    const launched = sim.step([from(0, landParagon(22_000, 3_000))]);
    expect(ofType(launched, 'squadLaunched')).toMatchObject([
      { unitType: 'orrinVale', owner: 0, island: 1, landTick: 1 + FALL_TICKS },
    ]);
    // In the air it is on no island.
    expect(sim.world.units).toHaveLength(0);
    expect(sim.world.players[0]!.paragon).toMatchObject({ unit: null, revivesTick: null });
    expect(sim.world.landings).toMatchObject([{ unitType: 'orrinVale', owner: 0, island: 1 }]);
    expect(sim.check(from(0, landParagon(22_000, 3_000)))).toBe('onCooldown');
    expect(sim.check(from(0, move(22_000, 22_000)))).toBe('onCooldown');

    const landed = runTicks(sim, FALL_TICKS);
    expect(ofType(landed, 'squadLanded')).toMatchObject([
      { unitType: 'orrinVale', owner: 0, island: 1, units: [id], at: spot(22_000, 3_000) },
    ]);
    // It is on its feet and off toward the quarry within the same tick.
    const landedUnit = paragonOf(sim, 0)!;
    expect(landedUnit).toMatchObject({ id, island: 1, state: 'moving', target: 1 });
    expect(landedUnit.pos.y - fixedFromMilli(3_000)).toBeLessThan(fixedFromMilli(200));
    expect(sim.world.players[0]!.paragon!.unit).toBe(id);
    expect(sim.world.landings).toHaveLength(0);
    expect(sim.check(from(0, landParagon(22_000, 3_000)))).toBe('alreadyRaiding');
  });

  it('fights on its own, wins the raid alone, and is home again when it ends', () => {
    const sim = soloRaid();
    const id = paragonOf(sim, 0)!.id;
    const events = runRaid(sim, [from(0, landParagon(22_000, 3_000))]);
    expect(ofType(events, 'structureDestroyed')).toMatchObject([{ structureType: 'quarry' }]);
    expect(ofType(events, 'raidEnded')[0]).toMatchObject({ reason: 'ruin' });
    // It did not die, and it did not retreat: it is simply home.
    expect(ofType(events, 'unitDied')).toHaveLength(0);
    expect(paragonOf(sim, 0)).toMatchObject({
      id,
      island: 0,
      pos: spot(22_000, 22_000),
      state: 'idle',
      target: null,
    });
    expect(sim.world.players[0]!.paragon!.unit).toBe(id);
  });

  it('keeps a raid open while it could still be sent', () => {
    const sim = soloRaid();
    runTicks(sim, 100);
    expect(sim.world.raids[0]).toMatchObject({ phase: 'assault' });
    // With no Paragon and no squads there is nothing to wait for.
    const empty = createSim(duel({}, { layout: [at('quarry', 20, 20)] }));
    runTicks(empty, 2);
    expect(empty.world.raids[0]).toMatchObject({ phase: 'ended', endReason: 'noRaiders' });
  });

  it('does as it is told before anything else', () => {
    const sim = createSim(
      duel(
        { paragon: 'orrinVale' },
        {
          layout: [at('quarry', 20, 20), at('stoneVault', 20, 30), ...ring('wall', 30, 20, 30, 20)],
        },
      ),
    );
    sim.step([from(0, landParagon(22_000, 3_000))]);
    runTicks(sim, FALL_TICKS);
    // The quarry is nearer, but he is sent to the vault.
    expect(sim.check(from(0, attack(2)))).toBeNull();
    expect(sim.check(from(0, attack(999)))).toBe('unknownTarget');
    // Cannot target a structure standing on a different island (the attacker's own island).
    const ownStructure = sim.world.structures.find((s) => s.island === 0);
    if (ownStructure !== undefined) {
      expect(sim.check(from(0, attack(ownStructure.id)))).toBe('unknownTarget');
    }
    const events = [...sim.step([from(0, attack(2))]), ...runTicks(sim, 500)];
    expect(ofType(events, 'structureDestroyed')[0]).toMatchObject({ structureType: 'stoneVault' });
  });

  it('cannot be sent without a raid, off the landing ring, or when there is none', () => {
    const peace = createSim({
      ...duel({ paragon: 'orrinVale' }, { layout: [at('quarry', 20, 20)] }),
      openingRaids: [],
    });
    expect(peace.check(from(0, landParagon(22_000, 3_000)))).toBe('notRaiding');
    const sim = soloRaid();
    expect(sim.check(from(0, landParagon(22_000, 3_000)))).toBeNull();
    expect(sim.check(from(0, landParagon(22_000, 22_000)))).toBe('outsideLandingRing');
    expect(sim.check(from(1, landParagon(22_000, 3_000)))).toBe('unknownType');
    const broken = { type: 'landParagon', at: { x: 'north', y: 3 } };
    expect(sim.check(from(0, broken as unknown as Command))).toBe('malformed');
  });

  it('goes home from mid-air when the retreat sounds', () => {
    const sim = soloRaid();
    const id = paragonOf(sim, 0)!.id;
    sim.step([from(0, landParagon(22_000, 3_000))]);
    runTicks(sim, 5);
    sim.step([from(0, { type: 'retreat' })]);
    expect(sim.world.landings).toHaveLength(0);
    expect(paragonOf(sim, 0)).toMatchObject({ id, island: 0, pos: spot(22_000, 22_000) });
    expect(sim.world.players[0]!.paragon!.unit).toBe(id);
  });
});

describe('a fallen Paragon', () => {
  it('is gone for 45 seconds, then stands at home again at full strength', () => {
    const sim = createSim(
      duel({ paragon: 'orrinVale' }, { layout: [at('boltTurret', 20, 20)], paragon: null }),
    );
    const id = paragonOf(sim, 0)!.id;
    sim.step([from(0, landParagon(22_000, 3_000))]);
    runTicks(sim, FALL_TICKS);
    stateOf(sim).units[0]!.hp = 10;
    const events = runRaid(sim, []);
    const death = ofType(events, 'unitDied')[0]!;
    expect(death).toMatchObject({ unit: id, unitType: 'orrinVale', owner: 0, cause: 'slain' });
    expect(sim.world.units).toHaveLength(0);
    expect(sim.world.players[0]!.paragon).toMatchObject({
      unit: null,
      revivesTick: death.tick + REVIVE_TICKS,
    });
    // With nothing left to send, the raid is over.
    expect(sim.world.raids[0]).toMatchObject({ phase: 'ended', endReason: 'noRaiders' });
    expect(sim.check(from(0, move(22_000, 22_000)))).toBe('onCooldown');

    const later = runTicks(sim, death.tick + REVIVE_TICKS - sim.world.tick);
    const revived = ofType(later, 'paragonRevived');
    expect(revived).toMatchObject([
      { player: 0, paragon: 'orrinVale', island: 0, tick: death.tick + REVIVE_TICKS },
    ]);
    const back = paragonOf(sim, 0)!;
    expect(back.id).toBe(revived[0]!.unit);
    expect(back.id).not.toBe(id);
    expect(back).toMatchObject({ island: 0, hp: ORRIN_HP, pos: spot(22_000, 22_000) });
    expect(sim.world.players[0]!.paragon).toMatchObject({ unit: back.id, revivesTick: null });
    expect(REVIVE_TICKS).toBe(45 * TICK_RATE);
  });

  it('falls like anyone else when it is thrown off the island', () => {
    const sim = createSim(duel({}, { paragon: 'orrinVale', layout: HEART }));
    const orrin = stateOf(sim).units[0]!;
    // Flying east, well past the rim.
    orrin.pos.x = fixedFromMilli(43_000);
    orrin.pos.y = fixedFromMilli(22_000);
    orrin.vel.x = fixedFromMilli(400);
    orrin.height = fixedFromMilli(500);
    orrin.state = 'airborne';
    const events = runTicks(sim, 60);
    expect(ofType(events, 'unitDied')).toMatchObject([{ unit: orrin.id, cause: 'fell' }]);
    expect(sim.world.players[1]!.paragon!.revivesTick).not.toBeNull();
  });
});

describe('Champion never stuck in own base', () => {
  it('vaults over a closed ring of friendly walls to intercept raiders outside', () => {
    const ringWalls = [];
    for (let x = 18; x <= 25; x++) {
      ringWalls.push(at('wall', x, 18), at('wall', x, 25));
    }
    for (let y = 19; y <= 24; y++) {
      ringWalls.push(at('wall', 18, y), at('wall', 25, y));
    }
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }], paragon: null },
        { paragon: 'orrinVale', layout: [...HEART, ...ringWalls] },
      ),
    );
    // Place defender Orrin on open ground inside the closed wall ring (north of the 4x4 Starheart).
    const orrin = stateOf(sim).units.find((u) => u.owner === 1)!;
    orrin.pos.x = fixedFromMilli(21_500);
    orrin.pos.y = fixedFromMilli(19_500);

    // Land an attacker outside the wall ring to the north.
    sim.step([
      from(0, {
        type: 'landSquad',
        unitType: 'kindling',
        at: spot(21_500, 3_000),
        firstTarget: null,
      }),
    ]);
    const events = runTicks(sim, 220);
    expect(ofType(events, 'unitCrossedWall').some((e) => e.unit === orrin.id)).toBe(true);
    const after = paragonOf(sim, 1);
    // Orrin escaped north past y=18.
    expect(after === undefined || after.pos.y < fixedFromMilli(18_000)).toBe(true);
  });

  it('evicts the defending Champion cleanly when a structure is placed directly on top of them', () => {
    const sim = createSim({
      seed: 99,
      mode: 'provingGround',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 1000, aether: 1000, starshards: 100 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: 'orrinVale',
        },
        {
          team: 1,
          tier: 1,
          resources: { skystone: 0, aether: 0, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [],
    });
    const orrin = stateOf(sim).units.find((u) => u.owner === 0)!;
    orrin.pos.x = fixedFromMilli(14_500);
    orrin.pos.y = fixedFromMilli(14_500);
    const place = from(0, {
      type: 'placeStructure',
      structureType: 'quarry',
      tile: { tx: 14, ty: 14 },
      facing: 0,
    });
    expect(sim.check(place)).toBeNull();
    sim.step([place]);
    const moved = paragonOf(sim, 0)!;
    // Quarry occupies [14..16) x [14..16); Orrin must be evicted outside that footprint.
    const inside =
      moved.pos.x >= fixedFromMilli(14_000) &&
      moved.pos.x <= fixedFromMilli(16_000) &&
      moved.pos.y >= fixedFromMilli(14_000) &&
      moved.pos.y <= fixedFromMilli(16_000);
    expect(inside).toBe(false);
  });
});
