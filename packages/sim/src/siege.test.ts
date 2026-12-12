/**
 * Siege units: the siege slot, the squad a Siege Tortoise takes aboard, how
 * that squad comes out where the Tortoise falls, and who is aboard again at
 * home when the raid is over.
 */
import { GAME_DATA, type UnitLevel } from '@shattersky/data';
import {
  ticksFromMs,
  type AscensionTier,
  type Command,
  type MatchSetup,
  type SimEvent,
  type SimEventType,
  type Simulation,
  type UnitDeathCause,
  type UnitView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { removeUnit } from './combat.ts';
import { carriedComeHome, carriersOf, squadsAboard } from './siege.ts';
import { createSim } from './sim.ts';
import type { SimHold, SimUnit } from './state.ts';
import {
  at,
  ctxFor,
  dataWith,
  duel,
  from,
  land,
  matchOf,
  ofType,
  raiderAt,
  ring,
  runTicks,
  spot,
  stateOf,
  type SeatOptions,
} from './testing.ts';

const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;

const TORTOISE = unitDef('siegeTortoise');
const KINDLING = unitDef('kindling');
const SLOTS = GAME_DATA.rules.raid.siegeSlots;
const TOP_TIER = GAME_DATA.ascension.at(-1)!;
const COMET = ticksFromMs(GAME_DATA.rules.raid.cometFallMs);

const HOME = [at('starheart', 20, 20)];
/** South of the Starheart, with the landing spot of most tests well inside its reach. */
const TURRET = at('boltTurret', 21, 36);
const LANDING = [22_000, 39_500] as const;

const train = (unitType: string): Command => ({ type: 'trainSquad', unitType });
const load = (unitType: string, host: number): Command => ({ type: 'loadSquad', unitType, host });
const squads = (unitType: string, count: number) => ({ unitType, count });

/** Runs until an event of one type comes. Returns every event up to then. */
function runUntil(sim: Simulation, type: SimEventType, limit = 600): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < limit; i++) {
    events.push(...sim.step([]));
    if (events.some((event) => event.type === type)) return events;
  }
  throw new Error(`no ${type} in ${limit} ticks`);
}

const unitsOfType = (sim: Simulation, type: string): UnitView[] =>
  sim.world.units.filter((unit) => unit.type === type);

describe('training a siege unit', () => {
  /** Seat 0 has a Starheart, a War Hall and a Muster Field, and an army that is full. */
  const setup = (tier: AscensionTier = TOP_TIER.tier): MatchSetup => {
    const capacity = GAME_DATA.ascension[tier - 1]!.armyCapacity;
    return matchOf(
      {
        tier,
        resources: { skystone: 400, aether: 400, starshards: 0 },
        layout: [...HOME, { ...at('warHall', 20, 13), level: tier }, at('musterField', 26, 20)],
        squads: [squads('kindling', Math.floor(capacity / KINDLING.capacity))],
      },
      { layout: HOME },
    );
  };

  it('takes a siege slot, and none of the room in the army', () => {
    const sim = createSim(setup());
    const player = () => sim.world.players[0]!;
    const full = player().armyUsed;
    expect(sim.check(from(0, train('kindling')))).toBe('armyFull');
    expect(sim.check(from(0, train('siegeTortoise')))).toBeNull();

    sim.step([from(0, train('siegeTortoise'))]);
    expect(player().training).toMatchObject([{ unitType: 'siegeTortoise' }]);
    expect(player().armyUsed).toBe(full);
    // The slot is taken from the moment it is ordered.
    expect(SLOTS).toBe(1);
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('siegeSlotTaken');

    const events = runTicks(sim, ticksFromMs(TORTOISE.trainMs));
    expect(ofType(events, 'squadTrained')).toMatchObject([{ unitType: 'siegeTortoise' }]);
    expect(player().squads).toContainEqual(expect.objectContaining(squads('siegeTortoise', 1)));
    expect(player().armyUsed).toBe(full);
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('siegeSlotTaken');
  });

  it('keeps its slot while it is away on a raid or healing, and frees it when it is gone', () => {
    const sim = createSim(setup());
    const player = stateOf(sim).players[0]!;
    const order = from(0, train('siegeTortoise'));
    player.squads.push({ unitType: 'siegeTortoise', count: 0, away: 1, allyAway: 0, spare: 0 });
    expect(sim.check(order)).toBe('siegeSlotTaken');
    player.squads.at(-1)!.away = 0;
    expect(sim.check(order)).toBeNull();
    player.healing.push({ unitType: 'siegeTortoise', count: 1, readyTick: 5000 });
    expect(sim.check(order)).toBe('siegeSlotTaken');
    // Other squads on their way home take no slot.
    player.healing[0]!.unitType = 'kindling';
    expect(sim.check(order)).toBeNull();
  });

  it('has as many slots as the rules give', () => {
    const data = {
      ...GAME_DATA,
      rules: { ...GAME_DATA.rules, raid: { ...GAME_DATA.rules.raid, siegeSlots: 2 } },
    };
    const sim = createSim(setup(), data);
    sim.step([from(0, train('siegeTortoise'))]);
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('notEnoughResources');
    stateOf(sim).players[0]!.resources.skystone = 400;
    stateOf(sim).players[0]!.resources.aether = 400;
    sim.step([from(0, train('siegeTortoise'))]);
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('siegeSlotTaken');
  });

  it('waits for its tier like any unit', () => {
    const sim = createSim(setup((TORTOISE.unlockTier - 1) as AscensionTier));
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('locked');
  });

  it('is refused in a setup with more siege units than slots', () => {
    const seat = {
      tier: TOP_TIER.tier,
      layout: HOME,
      squads: [squads('siegeTortoise', SLOTS + 1)],
    };
    expect(() => createSim(matchOf(seat, {}))).toThrow(/2 siege units, and 1 siege slots/);
    expect(() =>
      createSim(matchOf({ ...seat, squads: [squads('siegeTortoise', SLOTS)] }, {})),
    ).not.toThrow();
  });
});

describe('sending a squad aboard', () => {
  /** Seat 0 has a Siege Tortoise and Kindling squads at home. Seat 1 has a squad and no siege unit. */
  function atHome(kindlings = 1): MatchSetup {
    return matchOf(
      {
        tier: TOP_TIER.tier,
        layout: HOME,
        squads: [squads('siegeTortoise', 1), squads('kindling', kindlings)],
      },
      { tier: TOP_TIER.tier, layout: HOME, squads: [squads('kindling', 1)] },
    );
  }

  it('needs a ready squad, a host on your own team and a siege unit ready at home', () => {
    const sim = createSim(atHome());
    expect(sim.check(from(0, load('kindling', 0)))).toBeNull();
    expect(sim.check(from(0, { type: 'loadSquad', unitType: 7, host: 0 } as never))).toBe(
      'malformed',
    );
    expect(sim.check(from(0, load('kindling', 0.5)))).toBe('malformed');
    expect(sim.check(from(0, load('nothing', 0)))).toBe('unknownType');
    expect(sim.check(from(0, load('kindling', 9)))).toBe('unknownPlayer');
    // Seat 1 is a rival.
    expect(sim.check(from(0, load('kindling', 1)))).toBe('notYours');
    expect(sim.check(from(0, load('glintshot', 0)))).toBe('noSquadReady');
    // Seat 1 has no siege unit.
    expect(sim.check(from(1, load('kindling', 1)))).toBe('noSiegeUnit');

    // One that is in training, healing or fallen takes nobody aboard.
    const stock = stateOf(sim).players[0]!.squads[0]!;
    stock.count = 0;
    expect(sim.check(from(0, load('kindling', 0)))).toBe('noSiegeUnit');
  });

  it('takes nothing that needs more room than the siege unit has, and no siege unit', () => {
    const sim = createSim(atHome());
    expect(sim.check(from(0, load('siegeTortoise', 0)))).toBe('siegeFull');

    const room = (capacity: number) =>
      dataWith({
        units: {
          siegeTortoise: { traits: [{ kind: 'carriesSquad', capacity }] },
        },
      });
    const snug = createSim(atHome(), room(KINDLING.capacity));
    expect(snug.check(from(0, load('kindling', 0)))).toBeNull();
    const tight = createSim(atHome(), room(KINDLING.capacity - 1));
    expect(tight.check(from(0, load('kindling', 0)))).toBe('siegeFull');
    // A siege unit that carries nothing is no host at all.
    const none = createSim(atHome(), dataWith({ units: { siegeTortoise: { traits: [] } } }));
    expect(none.check(from(0, load('kindling', 0)))).toBe('noSiegeUnit');
  });

  it('takes the squad out of the army and aboard, one squad to a siege unit', () => {
    const sim = createSim(atHome(2));
    const player = () => sim.world.players[0]!;
    expect(player().armyUsed).toBe(2 * KINDLING.capacity);
    expect(player().carried).toEqual([]);

    const events = sim.step([from(0, load('kindling', 0))]);
    expect(ofType(events, 'squadLoaded')).toEqual([
      { tick: 1, type: 'squadLoaded', player: 0, host: 0, unitType: 'kindling' },
    ]);
    expect(player().squads).toMatchObject([squads('siegeTortoise', 1), squads('kindling', 1)]);
    // Its place in the army is free again.
    expect(player().armyUsed).toBe(KINDLING.capacity);
    expect(player().carried).toMatchObject([{ owner: 0, unitType: 'kindling', count: 1 }]);

    expect(sim.check(from(0, load('kindling', 0)))).toBe('siegeFull');
    const refused = sim.step([from(0, load('kindling', 0))]);
    expect(ofType(refused, 'commandRejected')).toMatchObject([{ reason: 'siegeFull' }]);
    expect(player().carried).toMatchObject([{ count: 1 }]);
    expect(player().armyUsed).toBe(KINDLING.capacity);
  });

  it('is not there for a host who is away on a raid', () => {
    const sim = createSim({ ...atHome(), openingRaids: [{ attacker: 0, defender: 1 }] });
    expect(sim.world.players[0]!.raid).not.toBeNull();
    expect(sim.check(from(0, load('kindling', 0)))).toBe('noSiegeUnit');
    // A raid on the host's own stronghold does not keep a squad from going aboard.
    const raided = createSim({ ...atHome(), openingRaids: [{ attacker: 1, defender: 0 }] });
    expect(raided.check(from(0, load('kindling', 0)))).toBeNull();
  });

  it('counts the siege units that stand ready, and the squads aboard them', () => {
    const ctx = ctxFor(atHome());
    const host = ctx.state.players[0]!;
    expect(carriersOf(ctx.index, host)).toEqual({ carriers: 1, largest: 10 });
    expect(squadsAboard(host)).toBe(0);
    host.carried.push(
      { owner: 0, unitType: 'kindling', count: 1, spare: 4 },
      { owner: 1, unitType: 'glintshot', count: 2, spare: 0 },
    );
    expect(squadsAboard(host)).toBe(3);
    expect(carriersOf(ctx.index, ctx.state.players[1]!)).toEqual({ carriers: 0, largest: 0 });
    // Two Tortoises are two siege units, though they are one kind.
    host.squads[0]!.count = 2;
    expect(carriersOf(ctx.index, host)).toEqual({ carriers: 2, largest: 10 });
  });

  it('is refused in a setup that has no siege unit for it', () => {
    const seat = (options: SeatOptions): MatchSetup =>
      matchOf({ tier: TOP_TIER.tier, layout: HOME, ...options }, {});
    const tortoise = [squads('siegeTortoise', 1)];
    expect(() =>
      createSim(seat({ squads: tortoise, carried: [squads('kindling', 1)] })),
    ).not.toThrow();
    expect(() => createSim(seat({ carried: [squads('kindling', 1)] }))).toThrow(
      /kindling aboard, and no siege unit that has room for it/,
    );
    expect(() => createSim(seat({ squads: tortoise, carried: [squads('kindling', 2)] }))).toThrow(
      /2 squads aboard, and 1 siege units to carry them/,
    );
    expect(() =>
      createSim(seat({ squads: tortoise, carried: [squads('siegeTortoise', 1)] })),
    ).toThrow(/no siege unit that has room/);
    expect(() => createSim(seat({ squads: tortoise, carried: [squads('nothing', 1)] }))).toThrow(
      /unknown unit "nothing" aboard/,
    );
    expect(() => createSim(seat({ squads: tortoise, carried: [squads('kindling', 0.5)] }))).toThrow(
      /bad number of kindling squads aboard/,
    );
    expect(() =>
      createSim(
        seat({ squads: tortoise, carried: [squads('kindling', 0), squads('kindling', 1)] }),
      ),
    ).toThrow(/lists kindling twice aboard/);

    // With two slots, two Tortoises carry two squads, and no more.
    const twoSlots = {
      ...GAME_DATA,
      rules: { ...GAME_DATA.rules, raid: { ...GAME_DATA.rules.raid, siegeSlots: 2 } },
    };
    const pair = [squads('siegeTortoise', 2)];
    expect(() =>
      createSim(seat({ squads: pair, carried: [squads('kindling', 2)] }), twoSlots),
    ).not.toThrow();
    expect(() =>
      createSim(seat({ squads: pair, carried: [squads('kindling', 3)] }), twoSlots),
    ).toThrow(/3 squads aboard, and 2 siege units to carry them/);
  });
});

/**
 * Seat 0 raids seat 1 with a Siege Tortoise that has a Kindling squad aboard,
 * and keeps a Glintshot squad on the skyship so the raid goes on.
 */
function raiding(layout = [...HOME, TURRET]): Simulation {
  return createSim(
    duel(
      {
        tier: TOP_TIER.tier,
        squads: [squads('siegeTortoise', 1), squads('glintshot', 1)],
        carried: [squads('kindling', 1)],
      },
      { layout },
    ),
  );
}

/** Lands the Tortoise, and returns it once it stands on the island. */
function landTortoise(sim: Simulation): SimUnit {
  sim.step([from(0, land('siegeTortoise', ...LANDING))]);
  runTicks(sim, COMET);
  return stateOf(sim).units.find((unit) => unit.type === 'siegeTortoise')!;
}

describe('a siege unit on a raid', () => {
  it('takes the squad aboard along, and keeps it inside while it lives', () => {
    const sim = raiding();
    const state = stateOf(sim);
    sim.step([from(0, land('siegeTortoise', ...LANDING))]);
    const landing = state.landings[0]!;
    expect(state.raids[0]!.holds).toEqual([
      { carrier: landing.id, host: 0, owner: 0, unitType: 'kindling', units: null },
    ]);
    expect(sim.world.players[0]!.carried).toMatchObject([{ unitType: 'kindling', count: 0 }]);

    runTicks(sim, COMET + 40);
    expect(sim.world.units).toMatchObject([{ type: 'siegeTortoise', squad: landing.id }]);
    expect(state.raids[0]!.holds).toMatchObject([{ units: null }]);
  });

  it('takes only a squad it has room for, and only if it carries at all', () => {
    // The Tortoise has just room for a Kindling squad, and a Cragback needs one more.
    const small = dataWith({
      units: {
        siegeTortoise: { traits: [{ kind: 'carriesSquad', capacity: KINDLING.capacity }] },
        cragback: { capacity: KINDLING.capacity + 1 },
      },
    });
    const sim = createSim(
      duel({ tier: TOP_TIER.tier, squads: [squads('siegeTortoise', 1)] }, { layout: HOME }),
      small,
    );
    // A few survivors that are no squad yet, a squad that was sent aboard when
    // the siege unit had more room, and two that fit: it takes the first of those.
    stateOf(sim).players[0]!.carried.push(
      { owner: 1, unitType: 'kindling', count: 0, spare: 3 },
      { owner: 0, unitType: 'cragback', count: 1, spare: 0 },
      { owner: 0, unitType: 'kindling', count: 1, spare: 0 },
      { owner: 0, unitType: 'glintshot', count: 1, spare: 0 },
    );
    sim.step([from(0, land('siegeTortoise', ...LANDING))]);
    expect(stateOf(sim).raids[0]!.holds).toMatchObject([{ owner: 0, unitType: 'kindling' }]);
    expect(sim.world.players[0]!.carried).toMatchObject([
      { owner: 1, unitType: 'kindling', count: 0 },
      { unitType: 'cragback', count: 1 },
      { owner: 0, unitType: 'kindling', count: 0 },
      { unitType: 'glintshot', count: 1 },
    ]);

    // Any other squad that lands takes nobody along.
    const plain = createSim(
      duel(
        {
          squads: [squads('siegeTortoise', 1), squads('glintshot', 1)],
          carried: [squads('kindling', 1)],
        },
        { layout: HOME },
      ),
    );
    plain.step([from(0, land('glintshot', ...LANDING))]);
    expect(stateOf(plain).raids[0]!.holds).toEqual([]);
    expect(plain.world.players[0]!.carried).toMatchObject([{ count: 1 }]);
  });

  it('lets the squad out where it falls, and the squad fights on', () => {
    const sim = raiding();
    const tortoise = landTortoise(sim);
    expect(unitsOfType(sim, 'kindling')).toEqual([]);
    // The turret needs one more shot.
    tortoise.hp = 1;
    const events = runUntil(sim, 'squadReleased');
    const died = ofType(events, 'unitDied');
    expect(died).toMatchObject([{ unit: tortoise.id, cause: 'slain' }]);

    const out = unitsOfType(sim, 'kindling');
    expect(out).toHaveLength(KINDLING.squadSize);
    const [released] = ofType(events, 'squadReleased');
    expect(released).toEqual({
      tick: died[0]!.tick,
      type: 'squadReleased',
      carrier: tortoise.id,
      carrierType: 'siegeTortoise',
      squad: out[0]!.squad,
      unitType: 'kindling',
      owner: 0,
      island: 1,
      at: died[0]!.at,
      units: out.map((unit) => unit.id),
    });
    // A squad of its own, not the Tortoise's.
    expect(released!.squad).not.toBe(tortoise.squad);
    // They stand in a loose ring round the spot, a tile from it at most.
    const reach = 65536;
    for (const unit of out) {
      expect(unit).toMatchObject({
        kind: 'raider',
        owner: 0,
        island: 1,
        level: 1,
        hp: KINDLING.levels[0]!.hp,
        squad: released!.squad,
      });
      expect(Math.abs(unit.pos.x - released!.at.x)).toBeLessThan(reach);
      expect(Math.abs(unit.pos.y - released!.at.y)).toBeLessThan(reach);
    }
    expect(stateOf(sim).raids[0]!.holds).toMatchObject([{ units: released!.units }]);

    // They go for the turret that brought the Tortoise down.
    const ids = new Set(released!.units);
    const blows = ofType(runUntil(sim, 'unitAttacked'), 'unitAttacked');
    expect(ids.has(blows[0]!.unit)).toBe(true);
    expect(blows[0]!.target).toBe(2);
    expect(sim.world.raids[0]!.phase).toBe('assault');
  });

  it('lets the squad out whatever it dies of on the island, and not over the rim', () => {
    const outcome = (cause: UnitDeathCause): number => {
      const ctx = ctxFor(duel({ tier: TOP_TIER.tier }, { layout: HOME }));
      const carrier = raiderAt(ctx, 'siegeTortoise', ...LANDING);
      carrier.squad = 77;
      const hold: SimHold = { carrier: 77, host: 0, owner: 0, unitType: 'kindling', units: null };
      ctx.state.raids[0]!.holds.push(hold);
      removeUnit(ctx, carrier, cause);
      expect(ofType(ctx.events, 'unitDied')).toMatchObject([{ cause }]);
      return ofType(ctx.events, 'squadReleased').length;
    };
    expect(outcome('slain')).toBe(1);
    expect(outcome('crushed')).toBe(1);
    expect(outcome('fell')).toBe(0);
  });

  it('lets the squad out at the highest level the game has, if its Warden claims more', () => {
    const ctx = ctxFor(duel({ tier: TOP_TIER.tier }, { layout: HOME }));
    ctx.state.players[0]!.research.push({ subject: 'kindling', level: 9 });
    const carrier = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    carrier.squad = 77;
    ctx.state.raids[0]!.holds.push({
      carrier: 77,
      host: 0,
      owner: 0,
      unitType: 'kindling',
      units: null,
    });
    removeUnit(ctx, carrier, 'slain');
    const out = ctx.state.units.filter((unit) => unit.type === 'kindling');
    expect(out).toHaveLength(KINDLING.squadSize);
    const top = KINDLING.levels.length;
    for (const unit of out) {
      expect(unit).toMatchObject({ level: top, hp: KINDLING.levels[top - 1]!.hp });
    }
  });

  it('lets nobody out of a unit that carried nobody, or twice out of one', () => {
    const ctx = ctxFor(duel({ tier: TOP_TIER.tier }, { layout: HOME }));
    const holds = ctx.state.raids[0]!.holds;
    holds.push({ carrier: 77, host: 0, owner: 0, unitType: 'kindling', units: null });
    // Another siege unit, a defender with the same number and a Kindling: none of them is the carrier.
    const other = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    other.squad = 78;
    const defender = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    defender.squad = 77;
    defender.kind = 'defender';
    const kindling = raiderAt(ctx, 'kindling', ...LANDING);
    for (const unit of [other, defender, kindling]) removeUnit(ctx, unit, 'slain');
    expect(ofType(ctx.events, 'squadReleased')).toEqual([]);
    expect(holds).toMatchObject([{ units: null }]);

    // The hold of a squad that is out already is not opened again.
    holds[0]!.units = [5, 6];
    const carrier = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    carrier.squad = 77;
    removeUnit(ctx, carrier, 'slain');
    expect(ofType(ctx.events, 'squadReleased')).toEqual([]);
    expect(holds).toEqual([
      { carrier: 77, host: 0, owner: 0, unitType: 'kindling', units: [5, 6] },
    ]);
  });

  it('walks through walls on its way to the Starheart', () => {
    const sim = raiding([...HOME, ...ring('wall', 20, 20, 23, 23)]);
    const tortoise = landTortoise(sim);
    const events = runUntil(sim, 'unitAttacked', 1200);
    // The first thing it strikes is the Starheart: the wall in its way just breaks.
    expect(ofType(events, 'unitAttacked')).toMatchObject([{ unit: tortoise.id, target: 1 }]);
    const broken = ofType(events, 'structureDestroyed');
    expect(broken.length).toBeGreaterThan(0);
    for (const wall of broken) expect(wall.structureType).toBe('wall');
    // The squad is still inside.
    expect(unitsOfType(sim, 'kindling')).toEqual([]);
  });
});

describe('a squad of another Warden aboard', () => {
  const FIRST = KINDLING.levels[0]!;
  const SECOND: UnitLevel = {
    hp: FIRST.hp + 25,
    damage: FIRST.damage + 4,
    cost: FIRST.cost,
    researchCost: { aether: 100 },
    researchMs: 10_000,
  };
  const DATA = dataWith({ units: { kindling: { levels: [FIRST, SECOND] } } });

  /** Seats 0 and 1 are partners. Seat 0 has the Tortoise, seat 1 a Kindling squad it has researched. */
  function partners(): Simulation {
    const top = TOP_TIER.tier;
    const setup = matchOf(
      { tier: top, layout: [...HOME, at('skyDock', 26, 20)], squads: [squads('siegeTortoise', 1)] },
      {
        tier: top,
        layout: HOME,
        squads: [squads('kindling', 1)],
        research: [{ subject: 'kindling', level: 2 }],
      },
      { tier: top, layout: [...HOME, TURRET], squads: [squads('kindling', 1)] },
      { tier: top, layout: HOME },
    );
    return createSim(
      {
        ...setup,
        mode: 'teams',
        players: setup.players.map((player, seat) => ({ ...player, team: seat < 2 ? 0 : 1 })),
      },
      DATA,
    );
  }

  it("goes aboard a partner's siege unit, and nobody else's", () => {
    const sim = partners();
    expect(sim.check(from(2, load('kindling', 0)))).toBe('notYours');
    const events = sim.step([from(1, load('kindling', 0))]);
    expect(ofType(events, 'squadLoaded')).toMatchObject([{ player: 1, host: 0 }]);
    expect(sim.world.players[0]!.carried).toMatchObject([
      { owner: 1, unitType: 'kindling', count: 1 },
    ]);
    expect(sim.world.players[1]).toMatchObject({ armyUsed: 0, carried: [] });
    expect(sim.world.players[1]!.squads).toMatchObject([squads('kindling', 0)]);
  });

  it('comes out as its own units at the level its Warden researched, and goes back aboard as theirs', () => {
    const sim = partners();
    const state = stateOf(sim);
    sim.step([from(1, load('kindling', 0))]);
    state.match.phase = 'openWar';
    sim.step([from(0, { type: 'startRaid', target: 2 })]);
    const raid = state.raids[0]!;
    raid.phase = 'assault';
    raid.phaseEndsTick = state.tick + 2000;

    const tortoise = landTortoise(sim);
    expect(raid.holds).toMatchObject([{ host: 0, owner: 1, unitType: 'kindling' }]);
    tortoise.hp = 1;
    const events = runUntil(sim, 'squadReleased');
    expect(ofType(events, 'squadReleased')).toMatchObject([{ owner: 1, island: 2 }]);
    const out = unitsOfType(sim, 'kindling');
    expect(out).toHaveLength(KINDLING.squadSize);
    for (const unit of out) {
      expect(unit).toMatchObject({ kind: 'raider', owner: 1, island: 2, level: 2, hp: SECOND.hp });
    }

    const home = sim.step([from(0, { type: 'retreat' })]);
    expect(unitsOfType(sim, 'kindling')).toEqual([]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, spare: 0 },
    ]);
    // It is still out of its own Warden's army, and nobody's squads came home.
    expect(ofType(home, 'squadsReturned')).toEqual([]);
    expect(state.players[1]).toMatchObject({ armyUsed: 0, healing: [], carried: [] });
    expect(state.players[1]!.squads).toMatchObject([{ unitType: 'kindling', count: 0, spare: 0 }]);
  });

  /** Seat 1's squad has come out of seat 0's Tortoise on seat 2's island, with both partners on the raid. */
  function outOfPartners(): Simulation {
    const sim = partners();
    const state = stateOf(sim);
    sim.step([from(1, load('kindling', 0))]);
    state.match.phase = 'openWar';
    sim.step([from(0, { type: 'startRaid', target: 2 })]);
    const raid = state.raids[0]!;
    raid.phase = 'assault';
    raid.phaseEndsTick = state.tick + 2000;
    // Seat 1 is on the raid too, as if it had joined from a dock of its own.
    raid.attackers.push(1);
    state.players[1]!.raid = raid.id;
    landTortoise(sim).hp = 1;
    runUntil(sim, 'squadReleased');
    return sim;
  }

  it('goes home with the siege unit’s Warden who leaves a shared raid, whoever’s it is', () => {
    const sim = outOfPartners();
    const state = stateOf(sim);
    expect(unitsOfType(sim, 'kindling')).toHaveLength(KINDLING.squadSize);
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'raidLeft')).toMatchObject([{ player: 0, attackers: [1] }]);
    expect(unitsOfType(sim, 'kindling')).toEqual([]);
    expect(state.raids[0]!.holds).toEqual([]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, spare: 0 },
    ]);
    // It was never seat 1's army again, so nothing came home to seat 1.
    expect(ofType(events, 'squadsReturned')).toEqual([]);
  });

  it('stays on with the raid when the Warden who sent it leaves, and the siege unit’s stays', () => {
    const sim = outOfPartners();
    const state = stateOf(sim);
    const out = unitsOfType(sim, 'kindling').map((unit) => unit.id);
    const events = sim.step([from(1, { type: 'retreat' })]);
    expect(ofType(events, 'raidLeft')).toMatchObject([{ player: 1, attackers: [0] }]);
    expect(ofType(events, 'unitDied')).toEqual([]);
    expect(unitsOfType(sim, 'kindling').map((unit) => unit.id)).toEqual(out);
    expect(state.raids[0]!.holds).toMatchObject([{ host: 0, owner: 1, unitType: 'kindling' }]);
    // When the raid is over, it is aboard the Tortoise again at home.
    sim.step([from(0, { type: 'retreat' })]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, spare: 0 },
    ]);
  });

  it('is not counted with the squads its Warden landed themselves, when that Warden leaves', () => {
    const sim = outOfPartners();
    const state = stateOf(sim);
    const out = unitsOfType(sim, 'kindling').map((unit) => unit.id);
    // Seat 1 lands a squad of Kindlings of its own as well, and all of it falls.
    const stock = state.players[1]!.squads.find((entry) => entry.unitType === 'kindling')!;
    stock.count += 1;
    sim.step([from(1, land('kindling', ...LANDING))]);
    runTicks(sim, 40);
    state.units = state.units.filter(
      (unit) => unit.type !== 'kindling' || unit.owner !== 1 || out.includes(unit.id),
    );
    expect(unitsOfType(sim, 'kindling').map((unit) => unit.id)).toEqual(out);
    const events = sim.step([from(1, { type: 'retreat' })]);
    // The squad that came out of the Tortoise is not that squad come back.
    expect(ofType(events, 'squadsReturned')).toEqual([]);
    expect(state.players[1]!.squads).toMatchObject([
      { unitType: 'kindling', count: 0, away: 0, spare: 0 },
    ]);
  });
});

describe('when the raid is over', () => {
  it('a squad that never came out is aboard again, with a siege unit that lived', () => {
    const sim = raiding([...HOME]);
    const state = stateOf(sim);
    landTortoise(sim);
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(state.raids[0]!.holds).toEqual([]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 0, unitType: 'kindling', count: 1, spare: 0 },
    ]);
    // The Tortoise heals like any survivor, and keeps its slot meanwhile.
    expect(ofType(events, 'squadsReturned')).toMatchObject([
      { unitType: 'siegeTortoise', count: 1 },
    ]);
    expect(state.players[0]!.healing).toMatchObject([{ unitType: 'siegeTortoise', count: 1 }]);
    expect(sim.check(from(0, train('siegeTortoise')))).toBe('siegeSlotTaken');
    // Until it stands ready again, nobody else goes aboard.
    state.players[0]!.squads.push({
      unitType: 'kindling',
      count: 1,
      away: 0,
      allyAway: 0,
      spare: 0,
    });
    expect(sim.check(from(0, load('kindling', 0)))).toBe('noSiegeUnit');
    runTicks(sim, ticksFromMs(GAME_DATA.rules.raid.survivorHealMs));
    expect(sim.check(from(0, load('kindling', 0)))).toBe('siegeFull');
  });

  it('or with one that was still falling as a comet', () => {
    const sim = raiding([...HOME]);
    sim.step([from(0, land('siegeTortoise', ...LANDING))]);
    sim.step([from(0, { type: 'retreat' })]);
    expect(sim.world.players[0]!.carried).toMatchObject([{ unitType: 'kindling', count: 1 }]);
    expect(sim.world.players[0]!.squads).toMatchObject([
      squads('siegeTortoise', 1),
      squads('glintshot', 1),
    ]);
  });

  it('a squad is lost with a siege unit that went over the rim', () => {
    for (const gone of [true, false]) {
      const sim = raiding([...HOME]);
      const state = stateOf(sim);
      const tortoise = landTortoise(sim);
      // Thrown over the rim: gone a tick later, or still on its way down when the horn sounds.
      tortoise.state = 'falling';
      tortoise.goneTick = state.tick + (gone ? 1 : 100);
      const events = runTicks(sim, 2);
      expect(ofType(events, 'unitDied')).toMatchObject(gone ? [{ cause: 'fell' }] : []);
      expect(ofType(events, 'squadReleased')).toEqual([]);

      const home = sim.step([from(0, { type: 'retreat' })]);
      expect(ofType(home, 'raidEnded')).toHaveLength(1);
      expect(state.players[0]!.carried).toEqual([
        { owner: 0, unitType: 'kindling', count: 0, spare: 0 },
      ]);
      expect(unitsOfType(sim, 'kindling')).toEqual([]);
      // The slot is free for the next siege unit.
      expect(ofType(home, 'squadsReturned')).toEqual([]);
      expect(sim.check(from(0, train('siegeTortoise')))).toBeNull();
    }
  });

  it('a squad that came out goes back aboard, and waits there for the next siege unit', () => {
    const sim = raiding();
    const state = stateOf(sim);
    const tortoise = landTortoise(sim);
    tortoise.hp = 1;
    runUntil(sim, 'squadReleased');
    const out = unitsOfType(sim, 'kindling').map((unit) => unit.id);

    const home = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(home, 'unitDied')).toMatchObject(
      out.map((unit) => ({ unit, cause: 'retreated' })),
    );
    expect(sim.world.units).toEqual([]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 0, unitType: 'kindling', count: 1, spare: 0 },
    ]);
    // They did not come home with the army: no Kindling squad heals or stands ready.
    expect(ofType(home, 'squadsReturned')).toEqual([]);
    expect(state.players[0]).toMatchObject({
      armyUsed: unitDef('glintshot').capacity,
      healing: [],
    });
    expect(state.players[0]!.squads).toMatchObject([
      { unitType: 'siegeTortoise', count: 0, away: 0 },
      { unitType: 'glintshot', count: 1 },
    ]);

    // The Tortoise is gone, so nobody else goes aboard. The next one finds the squad waiting.
    expect(sim.check(from(0, load('glintshot', 0)))).toBe('noSiegeUnit');
    const trained = sim.step([from(0, train('siegeTortoise'))]);
    expect(ofType(trained, 'squadTrained')).toMatchObject([{ unitType: 'siegeTortoise' }]);
    expect(sim.check(from(0, load('glintshot', 0)))).toBe('siegeFull');
  });

  it('a squad that came out is not counted among the survivors of the army', () => {
    // The Warden lands a Kindling squad of the army beside the Tortoise.
    const sim = createSim(
      duel(
        {
          tier: TOP_TIER.tier,
          squads: [squads('siegeTortoise', 1), squads('kindling', 1)],
          carried: [squads('kindling', 1)],
        },
        { layout: [...HOME, TURRET] },
      ),
    );
    const state = stateOf(sim);
    sim.step([from(0, land('kindling', 30_000, 39_000))]);
    const tortoise = landTortoise(sim);
    const army = unitsOfType(sim, 'kindling').map((unit) => unit.id);
    expect(army).toHaveLength(KINDLING.squadSize);
    // The army's squad is held still, out of the turret's reach, and loses one.
    for (const unit of state.units) {
      if (army.includes(unit.id)) unit.stunnedUntilTick = 100_000;
    }
    tortoise.hp = 1;
    runUntil(sim, 'squadReleased');
    state.units.find((unit) => unit.id === army[0])!.hp = 0;
    expect(unitsOfType(sim, 'kindling')).toHaveLength(2 * KINDLING.squadSize);

    const home = sim.step([from(0, { type: 'retreat' })]);
    // Four of the army's five are no squad, and the five from the Tortoise do not fill it up.
    expect(ofType(home, 'squadsReturned')).toEqual([]);
    expect(state.players[0]!.squads).toMatchObject([
      { unitType: 'siegeTortoise', count: 0, away: 0 },
      { unitType: 'kindling', count: 0, away: 0, spare: KINDLING.squadSize - 1 },
    ]);
    expect(state.players[0]!.carried).toEqual([
      { owner: 0, unitType: 'kindling', count: 1, spare: 0 },
    ]);
  });

  it('of a squad that came out, whoever is alive goes back: whole squads, and the rest wait', () => {
    const ctx = ctxFor(duel({ tier: TOP_TIER.tier }, { layout: HOME }));
    const raid = ctx.state.raids[0]!;
    const host = ctx.state.players[0]!;
    const comeHome = (alive: number): number[] => {
      const units: number[] = [];
      for (let i = 0; i < KINDLING.squadSize; i++) {
        const unit = raiderAt(ctx, 'kindling', 22_000 + i * 600, 39_000);
        units.push(unit.id);
        // The rest are dead, but for one that is on its way over the rim.
        if (i === alive) unit.state = 'falling';
        else if (i > alive) unit.hp = 0;
      }
      raid.holds.push({ carrier: 77, host: 0, owner: 0, unitType: 'kindling', units });
      const cameOut = carriedComeHome(ctx, raid);
      expect([...cameOut]).toEqual(units);
      expect(raid.holds).toEqual([]);
      ctx.state.units = [];
      return units;
    };

    // Three of five live: no squad yet.
    comeHome(3);
    expect(host.carried).toEqual([{ owner: 0, unitType: 'kindling', count: 0, spare: 3 }]);
    // Four more make a squad, with two to spare.
    comeHome(4);
    expect(host.carried).toEqual([{ owner: 0, unitType: 'kindling', count: 1, spare: 2 }]);
    // A squad that is all dead changes nothing.
    comeHome(0);
    expect(host.carried).toEqual([{ owner: 0, unitType: 'kindling', count: 1, spare: 2 }]);
  });

  it('keeps apart the squads of each Warden and of each siege unit', () => {
    const ctx = ctxFor(duel({ tier: TOP_TIER.tier }, { layout: HOME }));
    const raid = ctx.state.raids[0]!;
    // One Tortoise stands and one is a comet still. One went over the rim this
    // very tick with its squad inside, and one did so a while ago.
    const standing = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    standing.squad = 71;
    ctx.state.landings.push({ ...landingOf(0), id: 72 });
    const dead = raiderAt(ctx, 'siegeTortoise', ...LANDING);
    dead.squad = 73;
    dead.hp = 0;
    raid.holds.push(
      { carrier: 71, host: 0, owner: 0, unitType: 'kindling', units: null },
      { carrier: 72, host: 0, owner: 1, unitType: 'kindling', units: null },
      { carrier: 73, host: 0, owner: 0, unitType: 'glintshot', units: null },
      { carrier: 74, host: 0, owner: 1, unitType: 'glintshot', units: null },
    );
    expect([...carriedComeHome(ctx, raid)]).toEqual([]);
    expect(ctx.state.players[0]!.carried).toEqual([
      { owner: 0, unitType: 'kindling', count: 1, spare: 0 },
      { owner: 1, unitType: 'kindling', count: 1, spare: 0 },
      { owner: 0, unitType: 'glintshot', count: 0, spare: 0 },
      { owner: 1, unitType: 'glintshot', count: 0, spare: 0 },
    ]);
  });
});

/** A comet on its way to seat 1's island. */
function landingOf(owner: number) {
  return {
    id: 0,
    owner,
    island: 1,
    unitType: 'siegeTortoise',
    at: spot(0, 0),
    launchTick: 0,
    landTick: 100,
    firstTarget: null,
    passenger: null,
  };
}
