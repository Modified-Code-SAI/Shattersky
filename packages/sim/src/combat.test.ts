/**
 * Raids fought out through the public interface: walls, target choice,
 * defenses and shots.
 */
import { GAME_DATA, type AttackDef, type StructureDef } from '@shattersky/data';
import { TICK_RATE, fixedFromMilli, type SimEvent } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import { at, dataWith, from, land, ofType, raidSetup, ring, runRaid, runTicks } from './testing.ts';

const BOLT_TURRET = GAME_DATA.structures.find((def) => def.id === 'boltTurret')!;
const BOLT = BOLT_TURRET.weapon!;
const KINDLING = GAME_DATA.units.find((def) => def.id === 'kindling')!;

/** The Bolt Turret with another weapon, damage or strength. */
function turret(
  weapon: Partial<AttackDef>,
  level: { damage?: number; hp?: number } = {},
): Partial<StructureDef> {
  return {
    weapon: { ...BOLT, ...weapon },
    levels: [{ ...BOLT_TURRET.levels[0]!, ...level }],
  };
}

/** The types of the structures that were destroyed, in the order they fell. */
function fallen(events: readonly SimEvent[]): string[] {
  return ofType(events, 'structureDestroyed').map((event) => event.structureType);
}

describe('walls and gates', () => {
  it('walks around a short wall without touching it', () => {
    const wall = [17, 18, 19, 20, 21, 22, 23, 24, 25].map((tx) => at('wall', tx, 17));
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...wall]));
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    expect(fallen(events)).toEqual(['quarry']);
    expect(ofType(events, 'structureDamaged').every((event) => event.structure === 1)).toBe(true);
    expect(sim.world.raids[0]).toMatchObject({ endReason: 'ruin' });
  });

  it('breaks through a ring of walls to reach what is inside', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    const order = fallen(events);
    expect(order[0]).toBe('wall');
    expect(order.at(-1)).toBe('quarry');
    // Only as much wall as it takes to get in, on the side the squad came from.
    expect(order.length).toBeLessThanOrEqual(3);
    const first = ofType(events, 'structureDestroyed')[0]!;
    expect(first.tile.ty).toBe(19);
    // A wall is no part of the destruction count.
    expect(sim.world.raids[0]).toMatchObject({ destroyed: 1, destructible: 1, endReason: 'ruin' });
  });

  it('is shut out by a gate, which opens only for the island own side', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('gate', 20, 20, 22, 22)]));
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    const order = fallen(events);
    expect(order[0]).toBe('gate');
    expect(order.at(-1)).toBe('quarry');
  });

  it('gets a Cragback through a gap one tile wide', () => {
    const pieces = ring('wall', 20, 20, 22, 22).filter(
      (piece) => !(piece.tile.tx === 21 && piece.tile.ty === 19),
    );
    const sim = createSim(
      raidSetup([at('quarry', 20, 20), ...pieces], [{ unitType: 'cragback', count: 1 }]),
    );
    const events = runRaid(sim, [from(0, land('cragback', 21_500, 3_000))]);
    expect(fallen(events)).toEqual(['quarry']);
  });

  it('shoots over a wall with a ranged unit, on a true arc', () => {
    const sim = createSim(
      raidSetup(
        [at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)],
        [{ unitType: 'glintshot', count: 1 }],
      ),
    );
    const events = [...sim.step([from(0, land('glintshot', 21_500, 3_000))])];
    let shot = sim.world.projectiles[0];
    while (shot === undefined && sim.world.tick < 2000) {
      events.push(...sim.step([]));
      shot = sim.world.projectiles[0];
    }
    // Aimed at the quarry, and rising above the straight line on the way.
    expect(shot).toMatchObject({ target: 1, visual: 'glintBolt' });
    const flightTicks = shot!.landTick - shot!.launchTick;
    const gravity = fixedFromMilli(GAME_DATA.rules.physics.gravityMilliPerSec2);
    expect(shot!.apex).toBe(
      fx.scale(gravity, flightTicks * flightTicks, 8 * TICK_RATE * TICK_RATE),
    );
    expect(shot!.apex).toBeGreaterThan(fixedFromMilli(500));

    events.push(...runRaid(sim, []));
    expect(fallen(events)).toEqual(['quarry']);
    // Every blow came from a shot, and none of it fell on the wall.
    const blows = ofType(events, 'structureDamaged');
    expect(blows.every((event) => event.structure === 1)).toBe(true);
    expect(ofType(events, 'projectileLanded').length).toBeGreaterThanOrEqual(blows.length);
    expect(ofType(events, 'unitAttacked').length).toBeGreaterThanOrEqual(blows.length);
  });
});

describe('choosing a target', () => {
  it('sends a Cragback past a nearer building to a defense', () => {
    // A turret too weak to stop it, so that it lives to choose a second time.
    const data = dataWith({ structures: { boltTurret: turret({}, { damage: 1 }) } });
    const sim = createSim(
      raidSetup(
        [at('quarry', 20, 8), at('boltTurret', 20, 30)],
        [{ unitType: 'cragback', count: 1 }],
      ),
      data,
    );
    const events = runRaid(sim, [from(0, land('cragback', 21_500, 3_000))]);
    expect(ofType(events, 'unitAttacked')[0]).toMatchObject({ target: 2 });
    // With no defense left it turns to whatever is nearest.
    expect(fallen(events)).toEqual(['boltTurret', 'quarry']);
  });

  it('goes for the structure under a spot the player pointed at', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 8), at('quarry', 20, 30)]));
    const command = {
      ...land('kindling', 21_500, 3_000),
      firstTarget: { kind: 'point', at: { x: fixedFromMilli(21_500), y: fixedFromMilli(31_500) } },
    } as const;
    const events = runRaid(sim, [from(0, command)]);
    expect(ofType(events, 'unitAttacked')[0]).toMatchObject({ target: 2 });
  });

  it('stays on its goal until it falls, then picks the next', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 8), at('quarry', 24, 8)]));
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    const targets = ofType(events, 'unitAttacked').map((event) => event.target);
    // All of the first quarry, then all of the second.
    expect(targets.lastIndexOf(1)).toBeLessThan(targets.indexOf(2));
    expect(fallen(events)).toEqual(['quarry', 'quarry']);
  });
});

describe('defenses', () => {
  it('shoot down raiders, and a raid with no raiders left is over', () => {
    const data = dataWith({ structures: { boltTurret: turret({}, { damage: 100 }) } });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);

    const deaths = ofType(events, 'unitDied');
    expect(deaths).toHaveLength(5);
    expect(deaths.every((event) => event.cause === 'slain')).toBe(true);
    const hits = ofType(events, 'unitDamaged');
    expect(hits).toHaveLength(5);
    expect(hits.every((event) => event.source === 1 && event.hp === 0)).toBe(true);
    // Every shot that was fired arrived.
    expect(ofType(events, 'projectileFired')).toHaveLength(5);
    expect(ofType(events, 'projectileLanded')).toHaveLength(5);

    expect(ofType(events, 'raidEnded')[0]).toMatchObject({ reason: 'noRaiders', sigils: [] });
    expect(sim.world.units).toHaveLength(0);
    expect(sim.world.projectiles).toHaveLength(0);
    expect(sim.world.structures[0]).toMatchObject({ target: null, state: 'active' });
    // A defense that gives up no Sigil earns Renown.
    expect(sim.world.players[1]!.renown).toBe(1);
  });

  it('stay on one raider until it falls', () => {
    const data = dataWith({ structures: { boltTurret: turret({}, { hp: 100_000 }) } });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    const order = ofType(events, 'unitDamaged').map((event) => event.unit);
    // As many bolts each as a Kindling can take, and never back to a unit it had left.
    const bolts = Math.ceil(KINDLING.levels[0]!.hp / BOLT_TURRET.levels[0]!.damage!);
    const seen: number[] = [];
    for (const unit of order) {
      if (seen.at(-1) === unit) continue;
      expect(seen).not.toContain(unit);
      seen.push(unit);
    }
    expect(seen).toHaveLength(KINDLING.squadSize);
    expect(order).toHaveLength(KINDLING.squadSize * bolts);
  });

  it('cannot hit a flying unit with a weapon made for the ground', () => {
    const data = dataWith({ units: { kindling: { layer: 'air', flyHeightMilli: 3000 } } });
    const ground = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const groundEvents = runRaid(ground, [from(0, land('kindling', 21_500, 3_000))]);
    expect(ofType(groundEvents, 'projectileFired')).toHaveLength(0);
    expect(fallen(groundEvents)).toEqual(['boltTurret']);

    // The Watchspire reaches both.
    const both = createSim(raidSetup([at('watchspire', 20, 20)]), data);
    const bothEvents = runRaid(both, [from(0, land('kindling', 21_500, 3_000))]);
    expect(ofType(bothEvents, 'unitDamaged').length).toBeGreaterThan(0);
  });

  it('flies a flying unit straight over walls', () => {
    const data = dataWith({ units: { kindling: { layer: 'air', flyHeightMilli: 3000 } } });
    const sim = createSim(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    expect(fallen(events)).toEqual(['quarry']);
  });

  it('cannot shoot what has come in under its minimum range', () => {
    const data = dataWith({
      structures: { boltTurret: turret({ minRangeMilli: 3000 }, { damage: 100 }) },
    });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    // It gets a shot or two off as they close, and then they are too near.
    const deaths = ofType(events, 'unitDied').filter((event) => event.cause === 'slain');
    expect(deaths.length).toBeGreaterThan(0);
    expect(deaths.length).toBeLessThan(5);
    expect(fallen(events)).toEqual(['boltTurret']);
    const firstBlow = ofType(events, 'unitAttacked')[0]!.tick;
    const lastShot = ofType(events, 'projectileFired').at(-1)!.tick;
    expect(lastShot).toBeLessThan(firstBlow);
  });
});

describe('shots', () => {
  it('land an instant bolt on the tick it is fired', () => {
    const data = dataWith({
      structures: {
        boltTurret: turret({ delivery: { kind: 'instant', visual: 'beam' } }, { damage: 100 }),
      },
    });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    const fired = ofType(events, 'projectileFired');
    const landed = ofType(events, 'projectileLanded');
    expect(fired).toHaveLength(5);
    expect(landed.map((event) => event.tick)).toEqual(fired.map((event) => event.tick));
    expect(fired.every((event) => event.landTick === event.tick)).toBe(true);
  });

  it('follow a unit with a straight shot, so it always arrives', () => {
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]));
    sim.step([from(0, land('kindling', 21_500, 3_000))]);
    let shot = sim.world.projectiles[0];
    while (shot === undefined && sim.world.tick < 2000) {
      sim.step([]);
      shot = sim.world.projectiles[0];
    }
    const target = sim.world.units.find((unit) => unit.id === shot!.target)!;
    expect(shot).toMatchObject({ apex: 0 });
    const aimedAt = { ...shot!.to };
    sim.step([]);
    // The unit walked on, and the shot's end point went with it.
    const moved = sim.world.projectiles.find((entry) => entry.id === shot!.id)!;
    expect({ x: moved.to.x, y: moved.to.y }).toEqual(target.pos);
    expect(moved.to).not.toEqual(aimedAt);
  });

  it('miss a unit that has moved on with an arcing shot, and hit one that stands still', () => {
    const lob: Partial<AttackDef> = {
      delivery: { kind: 'projectile', speedMilliPerSec: 6000, arc: true, visual: 'lob' },
    };
    const data = dataWith({ structures: { boltTurret: turret(lob, { damage: 100 }) } });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    sim.step([from(0, land('kindling', 21_500, 3_000))]);
    while (sim.world.projectiles.length === 0 && sim.world.tick < 2000) sim.step([]);
    // An arcing shot is aimed at the ground, not at the unit.
    const shot = sim.world.projectiles[0]!;
    expect(shot.target).toBeNull();
    expect(shot.to.z).toBe(0);
    expect(shot.apex).toBeGreaterThan(0);

    // It comes down a second later, where nobody is any more.
    const flight = runTicks(sim, shot.landTick - sim.world.tick);
    expect(ofType(flight, 'projectileLanded').some((event) => event.projectile === shot.id)).toBe(
      true,
    );
    expect(ofType(flight, 'unitDamaged')).toHaveLength(0);

    // Raiders that stand at the turret to hack at it are hit.
    const rest = runRaid(sim, []);
    expect(ofType(rest, 'unitDied').filter((event) => event.cause === 'slain')).toHaveLength(5);
  });

  it('hurt everything near the impact when the shot has a splash', () => {
    const blast: Partial<AttackDef> = { splashRadiusMilli: 1500 };
    const data = dataWith({ structures: { boltTurret: turret(blast, { damage: 100 }) } });
    const sim = createSim(raidSetup([at('boltTurret', 20, 20)]), data);
    const events = runRaid(sim, [from(0, land('kindling', 21_500, 3_000))]);
    // The squad walks in a clump, so the first blast takes more than one of it.
    const firstHit = ofType(events, 'unitDamaged')[0]!.tick;
    const together = ofType(events, 'unitDamaged').filter((event) => event.tick === firstHit);
    expect(together.length).toBeGreaterThan(1);
    // The turret's own blast does its own structures no harm.
    expect(ofType(events, 'structureDamaged')).toHaveLength(0);
  });
});
