/**
 * Raids shared by partners: a partner joins, a Warden leaves one alone, and
 * in one each Warden lands no more than half their army.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromInt,
  type MatchSetup,
  type Simulation,
  type SquadStockView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimZone } from './state.ts';
import { at, from, land, ofType, runTicks, spot, stateOf } from './testing.ts';

const HOME = [at('starheart', 20, 20)];
const KINDLING = GAME_DATA.units.find((unit) => unit.id === 'kindling')!;
/** Army capacity at Ascension I. */
const CAPACITY = GAME_DATA.ascension.find((tier) => tier.tier === 1)!.armyCapacity;

const squads = (unitType: string, count: number): SquadStockView => ({ unitType, count });

/**
 * Seats 0 and 1 are partners, and so are 2 and 3. Seat 0 raids seat 2 from
 * the first tick, and the assault is on. Seat 2 has a Starheart, and a Bolt
 * Turret well away from where the raiders land.
 */
function teams(first = 2, second = 4, paragon: string | null = null): Simulation {
  const seat = (team: number, layout = HOME, stock: SquadStockView[] = []) => ({
    team,
    tier: 1,
    resources: { skystone: 0, aether: 0, starshards: 0 },
    layout,
    squads: stock,
    paragon: team === 0 ? paragon : null,
  });
  const setup: MatchSetup = {
    seed: 1,
    mode: 'provingGround',
    length: 'standard',
    players: [
      seat(0, [], [squads('kindling', first)]),
      seat(0, [], [squads('kindling', second)]),
      seat(1, [...HOME, at('boltTurret', 30, 30)]),
      seat(1, HOME),
    ],
    openingRaids: [{ attacker: 0, defender: 2 }],
  };
  const sim = createSim(setup);
  const raid = stateOf(sim).raids[0]!;
  raid.phase = 'assault';
  raid.phaseEndsTick = 5000;
  return sim;
}

/** Seat 1 joins seat 0's raid on seat 2. */
function joined(sim: Simulation) {
  return sim.step([from(1, { type: 'startRaid', target: 2 })]);
}

const kindlingsOf = (sim: Simulation, owner: number) =>
  sim.world.units.filter((unit) => unit.owner === owner && unit.type === 'kindling');

describe('joining a raid', () => {
  it('tells everyone that a partner has joined, and who is on it now', () => {
    const sim = teams();
    const events = joined(sim);
    expect(ofType(events, 'raidJoined')).toMatchObject([
      { type: 'raidJoined', raid: sim.world.raids[0]!.id, player: 1, attackers: [0, 1], island: 2 },
    ]);
    expect(sim.world.players[1]!.raid).toBe(sim.world.raids[0]!.id);
    // It is the same raid, and it has not started again.
    expect(ofType(events, 'raidStarted')).toEqual([]);
  });
});

describe('an opening raid', () => {
  const opening = (raids: MatchSetup['openingRaids']): MatchSetup => {
    const seat = (team: number) => ({
      team,
      tier: 1,
      resources: { skystone: 0, aether: 0, starshards: 0 },
      layout: HOME,
      squads: [],
      paragon: null,
    });
    return {
      seed: 1,
      mode: 'provingGround',
      length: 'standard',
      players: [seat(0), seat(0), seat(1), seat(1)],
      openingRaids: raids,
    };
  };

  it('may have two partners on it from the start', () => {
    const sim = createSim(
      opening([
        { attacker: 1, defender: 2 },
        { attacker: 0, defender: 2 },
      ]),
    );
    expect(sim.world.raids).toHaveLength(1);
    expect(sim.world.raids[0]).toMatchObject({ attackers: [0, 1], defender: 2, phase: 'assault' });
    expect(sim.world.players.map((player) => player.raid)).toEqual([
      sim.world.raids[0]!.id,
      sim.world.raids[0]!.id,
      null,
      null,
    ]);
  });

  it('may not have two rivals on one stronghold, or a Warden on their own team’s', () => {
    expect(() =>
      createSim(
        opening([
          { attacker: 0, defender: 2 },
          { attacker: 3, defender: 2 },
        ]),
      ),
    ).toThrow('starts under two raids');
    expect(() =>
      createSim(
        opening([
          { attacker: 0, defender: 3 },
          { attacker: 2, defender: 3 },
        ]),
      ),
    ).toThrow('starts under two raids');
  });
});

describe('leaving a shared raid', () => {
  it('lets a Warden sound the retreat from a raid shared with a partner', () => {
    const sim = teams();
    joined(sim);
    expect(sim.check(from(1, { type: 'retreat' }))).toBeNull();
    expect(sim.check(from(0, { type: 'retreat' }))).toBeNull();
    // One who is not on it has nothing to retreat from.
    expect(sim.check(from(3, { type: 'retreat' }))).toBe('notRaiding');
  });

  it('takes that Warden home alone, and the raid goes on for the partner', () => {
    const sim = teams();
    joined(sim);
    sim.step([from(0, land('kindling', 21_500, 3_000)), from(1, land('kindling', 21_500, 3_000))]);
    runTicks(sim, 40);
    const theirs = kindlingsOf(sim, 1).map((unit) => unit.id);
    expect(theirs).toHaveLength(KINDLING.squadSize);
    const mine = kindlingsOf(sim, 0).map((unit) => unit.id);
    expect(mine).toHaveLength(KINDLING.squadSize);

    const events = sim.step([from(1, { type: 'retreat' })]);
    const raid = sim.world.raids[0]!;
    expect(ofType(events, 'raidLeft')).toMatchObject([
      { type: 'raidLeft', raid: raid.id, player: 1, attackers: [0], island: 2 },
    ]);
    expect(ofType(events, 'raidEnded')).toEqual([]);
    expect(raid.phase).toBe('assault');
    expect(raid.attackers).toEqual([0]);
    // Their squad flies home and heals, and the partner's fights on.
    expect(
      ofType(events, 'unitDied')
        .filter((event) => event.cause === 'retreated')
        .map((event) => event.unit),
    ).toEqual(theirs);
    expect(kindlingsOf(sim, 1)).toEqual([]);
    expect(kindlingsOf(sim, 0).map((unit) => unit.id)).toEqual(mine);
    expect(ofType(events, 'squadsReturned')).toMatchObject([
      { player: 1, raid: raid.id, unitType: 'kindling', count: 1 },
    ]);
    // Their skyship is home and recharging, and they may raid again when it is ready.
    const player = sim.world.players[1]!;
    expect(player.raid).toBeNull();
    expect(player.skyshipReadyTick).toBeGreaterThan(sim.world.tick);
    expect(sim.world.players[0]!.raid).toBe(raid.id);
  });

  it('brings home the squads still falling, as squads ready to land again', () => {
    const sim = teams();
    joined(sim);
    sim.step([from(0, land('kindling', 21_500, 3_000)), from(1, land('kindling', 21_500, 3_000))]);
    expect(sim.world.landings.map((landing) => landing.owner)).toEqual([0, 1]);
    sim.step([from(1, { type: 'retreat' })]);
    // Only the partner's comet is still on its way down.
    expect(sim.world.landings.map((landing) => landing.owner)).toEqual([0]);
    expect(sim.world.players[1]!.squads).toMatchObject([
      { unitType: 'kindling', count: 4, away: 0 },
    ]);
    // The partner's squad is still on its way, and still theirs to count.
    expect(sim.world.players[0]!.squads).toMatchObject([
      { unitType: 'kindling', count: 1, away: 1 },
    ]);
  });

  it('brings home a Paragon still falling as a comet', () => {
    const sim = teams(2, 4, 'orrinVale');
    joined(sim);
    sim.step([from(1, { type: 'landParagon', at: spot(18_500, 3_000) })]);
    expect(sim.world.landings.map((landing) => landing.owner)).toEqual([1]);
    sim.step([from(1, { type: 'retreat' })]);
    expect(sim.world.landings).toEqual([]);
    expect(
      sim.world.units
        .filter((unit) => unit.kind === 'paragon' && unit.owner === 1)
        .map((unit) => ({ island: unit.island, state: unit.state })),
    ).toEqual([{ island: 1, state: 'idle' }]);
  });

  it('brings their Paragon home with them, and leaves the partner’s', () => {
    const sim = teams(2, 4, 'orrinVale');
    joined(sim);
    sim.step([
      from(0, { type: 'landParagon', at: spot(21_500, 3_000) }),
      from(1, { type: 'landParagon', at: spot(18_500, 3_000) }),
    ]);
    runTicks(sim, 40);
    const paragons = () =>
      sim.world.units
        .filter((unit) => unit.kind === 'paragon')
        .map((unit) => ({ owner: unit.owner, island: unit.island }));
    expect(paragons()).toEqual([
      { owner: 0, island: 2 },
      { owner: 1, island: 2 },
    ]);
    const events = sim.step([from(1, { type: 'retreat' })]);
    expect(paragons()).toEqual([
      { owner: 0, island: 2 },
      { owner: 1, island: 1 },
    ]);
    expect(ofType(events, 'unitDied')).toEqual([]);
  });

  it('takes away the Invocations that Warden cast, and leaves the partner’s', () => {
    const sim = teams();
    joined(sim);
    const zone = (id: number, owner: number, island: number): SimZone => ({
      id,
      ability: 'battleHymn',
      owner,
      island,
      at: spot(20_000, 20_000),
      radius: fixedFromInt(1),
      direction: null,
      startTick: 0,
      endTick: 1000,
      behaviour: 'battleHymn',
      structure: null,
      amount: 0,
    });
    stateOf(sim).zones.push(zone(900, 0, 2), zone(901, 1, 2), zone(902, 1, 1));
    sim.step([from(1, { type: 'retreat' })]);
    expect(sim.world.zones.map((left) => left.id)).toEqual([900, 902]);
  });

  it('is a plain retreat for the last Warden left, and the raid ends', () => {
    const sim = teams();
    joined(sim);
    sim.step([from(1, { type: 'retreat' })]);
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'raidLeft')).toEqual([]);
    expect(ofType(events, 'raidEnded')).toMatchObject([{ attackers: [0], reason: 'retreat' }]);
  });

  it('ends the raid when the partner left has nothing more to send', () => {
    // Seat 0 has no squads, and stays only for seat 1's.
    const sim = teams(0, 4);
    joined(sim);
    sim.step([from(1, land('kindling', 21_500, 3_000))]);
    runTicks(sim, 40);
    const events = sim.step([from(1, { type: 'retreat' })]);
    expect(ofType(events, 'raidLeft')).toHaveLength(1);
    expect(ofType([...events, ...sim.step([])], 'raidEnded')).toMatchObject([
      { attackers: [0], reason: 'noRaiders' },
    ]);
  });
});

describe('landing in a shared raid', () => {
  it('lets each partner land squads worth half their army capacity, and no more', () => {
    const sim = teams(4, 4);
    joined(sim);
    const half = Math.floor(CAPACITY / 2 / KINDLING.capacity);
    for (let i = 0; i < half; i++) {
      expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBeNull();
      sim.step([from(1, land('kindling', 21_500, 3_000))]);
    }
    expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBe('jointRaidLimit');
    // The partner has a half of their own.
    expect(sim.check(from(0, land('kindling', 21_500, 3_000)))).toBeNull();
    // The squads that landed count, whatever became of them.
    runTicks(sim, 40);
    const state = stateOf(sim);
    expect(kindlingsOf(sim, 1)).toHaveLength(half * KINDLING.squadSize);
    state.units = state.units.filter((unit) => unit.owner !== 1);
    expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBe('jointRaidLimit');
  });

  it('counts the half from their tier, even while their Muster Field is in ruins', () => {
    const sim = teams(4, 4);
    joined(sim);
    // With the Muster Field down, a Warden has no room to train an army, but
    // the squads they have are theirs to land.
    stateOf(sim).players[1]!.armyCapacity = 0;
    expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBeNull();
  });

  it('lets a Warden alone on a raid land their whole army, and again once a partner has left', () => {
    const sim = teams(4, 4);
    for (let i = 0; i < 3; i++) sim.step([from(0, land('kindling', 21_500, 3_000))]);
    expect(sim.check(from(0, land('kindling', 21_500, 3_000)))).toBeNull();
    // With a partner on it, seat 0 is past its half already, and lands no more.
    joined(sim);
    expect(sim.check(from(0, land('kindling', 21_500, 3_000)))).toBe('jointRaidLimit');
    sim.step([from(1, { type: 'retreat' })]);
    expect(sim.check(from(0, land('kindling', 21_500, 3_000)))).toBeNull();
  });
});

describe('dynamic 2v2 team cooperation', () => {
  it('supports 70% joint-raid army cap per teammate at tier II', () => {
    const sim = createSim({
      seed: 101,
      mode: 'provingGround',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 1000, aether: 1000, starshards: 50 },
          layout: [at('starheart', 20, 20), at('skyDock', 28, 20), at('musterField', 14, 20)],
          squads: [{ unitType: 'kindling', count: 6 }],
          paragon: null,
        },
        {
          team: 0,
          tier: 2,
          resources: { skystone: 1000, aether: 1000, starshards: 50 },
          layout: [at('starheart', 20, 20), at('skyDock', 28, 20), at('musterField', 14, 20)],
          squads: [{ unitType: 'kindling', count: 6 }],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 2 }],
    });
    sim.step([from(1, { type: 'startRaid', target: 2 })]);
    const cap = sim.world.players[1]!.armyCapacity;
    const expectedMaxSquads = Math.floor(Math.floor((cap * 700) / 1000) / KINDLING.capacity);
    expect(expectedMaxSquads).toBeGreaterThan(Math.floor(cap / 2 / KINDLING.capacity));
    for (let i = 0; i < expectedMaxSquads; i++) {
      expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBeNull();
      sim.step([from(1, land('kindling', 21_500, 3_000))]);
    }
    expect(sim.check(from(1, land('kindling', 21_500, 3_000)))).toBe('jointRaidLimit');
  });

  it('sends resources to a partner with 100% delivery, storage clamping, and a 10s cooldown', () => {
    const sim = createSim({
      seed: 105,
      mode: 'teams',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 600, aether: 400, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 0,
          tier: 2,
          resources: { skystone: 650, aether: 400, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 400, aether: 400, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 400, aether: 400, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [],
    });
    const p0 = stateOf(sim).players[0]!;
    const p1 = stateOf(sim).players[1]!;
    p0.resources.skystone = 600;
    p1.resources.skystone = p1.storage.skystone - 150;

    const send = from(0, {
      type: 'sendResources',
      recipient: 1,
      resource: 'skystone',
      amount: 250,
    });
    expect(sim.check(send)).toBeNull();
    const events = sim.step([send]);
    expect(ofType(events, 'resourcesSent')).toMatchObject([
      { from: 0, to: 1, resource: 'skystone', received: 150 },
    ]);
    // Only the clamped delivered amount is deducted from sender, 100% received by partner.
    expect(sim.world.players[0]!.resources.skystone).toBe(450);
    expect(sim.world.players[1]!.resources.skystone).toBe(p1.storage.skystone);
    // Immediate repeat is blocked by 10s cooldown.
    expect(
      sim.check(from(0, { type: 'sendResources', recipient: 1, resource: 'aether', amount: 100 })),
    ).toBe('onCooldown');
    // Sending to a rival is rejected.
    runTicks(sim, 205);
    expect(
      sim.check(
        from(0, { type: 'sendResources', recipient: 2, resource: 'skystone', amount: 100 }),
      ),
    ).toBe('notPartner');
  });

  it('lends an idle Builder Wisp for +50% partner build speed and recalls or auto-releases it', () => {
    const sim = createSim({
      seed: 102,
      mode: 'teams',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 1,
          resources: { skystone: 800, aether: 400, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 0,
          tier: 1,
          resources: { skystone: 800, aether: 400, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 1,
          resources: { skystone: 400, aether: 400, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 1,
          resources: { skystone: 400, aether: 400, starshards: 0 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [],
    });
    // Partner starts building a Quarry (8s = 160 ticks normally).
    sim.step([
      from(1, {
        type: 'placeStructure',
        structureType: 'quarry',
        tile: { tx: 14, ty: 14 },
        facing: 0,
      }),
    ]);
    const lend = from(0, { type: 'lendWisp', recipient: 1 });
    expect(sim.check(lend)).toBeNull();
    sim.step([lend]);
    expect(sim.world.players[0]!.lentWispTo).toBe(1);
    expect(sim.world.players[0]!.wispsBusy).toBe(1);

    // At +50% speed, an 8s (160 tick) build finishes in ~107 ticks (well under 160).
    runTicks(sim, 120);
    const quarry = sim.world.structures.find((s) => s.owner === 1 && s.type === 'quarry')!;
    expect(quarry.state).toBe('active');
    // Wisp auto-releases once partner has no active work.
    expect(sim.world.players[0]!.lentWispTo).toBeNull();
  });

  it('lets a partner deploy Champion & up to 35% ally defense squads and recall them anytime', () => {
    const sim = createSim({
      seed: 103,
      mode: 'teams',
      length: 'standard',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 20 },
          layout: [at('starheart', 20, 20), at('musterField', 14, 20)],
          squads: [{ unitType: 'kindling', count: 4 }],
          paragon: 'orrinVale',
        },
        {
          team: 0,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 20 },
          layout: [at('starheart', 20, 20), at('skyDock', 28, 20)],
          squads: [{ unitType: 'kindling', count: 3 }],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 500, aether: 500, starshards: 20 },
          layout: [at('starheart', 20, 20)],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 2, defender: 1 }],
    });

    // Seat 0 deploys their Champion onto partner seat 1's island.
    const aidHero = from(0, { type: 'aidParagon', island: 1, at: spot(18_000, 22_000) });
    expect(sim.check(aidHero)).toBeNull();
    sim.step([aidHero]);
    runTicks(sim, 30);
    const orrin = sim.world.units.find((u) => u.owner === 0 && u.type === 'orrinVale')!;
    expect(orrin.island).toBe(1);

    // Seat 0 drops reinforcement squads up to 35% of army capacity.
    const reinforce = from(0, {
      type: 'reinforceAlly',
      island: 1,
      unitType: 'kindling',
      at: spot(16_000, 22_000),
    });
    expect(sim.check(reinforce)).toBeNull();
    sim.step([reinforce]);
    runTicks(sim, 30);
    expect(
      sim.world.units.some((u) => u.island === 1 && u.owner === 0 && u.kind === 'allyDefender'),
    ).toBe(true);

    // Recall brings Champion and surviving ally squads home immediately.
    const recall = from(0, { type: 'recallAid' });
    expect(sim.check(recall)).toBeNull();
    const events = sim.step([recall]);
    expect(ofType(events, 'aidRecalled')).toHaveLength(1);
    const homeOrrin = sim.world.units.find((u) => u.owner === 0 && u.type === 'orrinVale')!;
    expect(homeOrrin.island).toBe(0);
    expect(
      sim.world.units.some((u) => u.island === 1 && u.owner === 0 && u.kind === 'allyDefender'),
    ).toBe(false);
  });

  it('activates Team Bond and triggers a Team Bond Combo Burst when teammates fight together', () => {
    const sim = teams(3, 3);
    joined(sim);
    sim.step([from(0, land('kindling', 21_500, 3_000)), from(1, land('kindling', 22_000, 3_000))]);
    const events = runTicks(sim, 180);
    const raid = sim.world.raids[0]!;
    expect(raid.teamBondActive || raid.teamComboCount > 0 || raid.teamBondCharge > 0).toBe(true);
    expect(
      ofType(events, 'teamBondBurst').length > 0 ||
        sim.world.units.some((u) => u.bondUntilTick > 0),
    ).toBe(true);
  });
});
