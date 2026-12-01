import {
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  type Command,
  type LandSquadCommand,
  type MatchSetup,
  type PlayerCommand,
  type SimEvent,
  type SimEventOf,
  type SimEventType,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { createDemoSetup, createSkirmishSetup } from './demo.ts';
import { createSim } from './sim.ts';
import { EVERY_SIGIL_PAYS } from './testing.ts';

function at(type: string, tx: number, ty: number): StructureSetup {
  return { type, tile: { tx, ty }, facing: 0, level: 1 };
}

const NOTHING = { skystone: 0, aether: 0, starshards: 0 };

/** The numbers the balance runs tune, read from the data so that a test follows them. */
const KINDLING_HP = GAME_DATA.units.find((def) => def.id === 'kindling')!.levels[0]!.hp;
const QUARRY_HP = GAME_DATA.structures.find((def) => def.id === 'quarry')!.levels[0]!.hp;
const TURRET_HP = GAME_DATA.structures.find((def) => def.id === 'boltTurret')!.levels[0]!.hp;

/** Seat 0 raids seat 1, whose stronghold is whatever `layout` says. */
function raidSetup(layout: readonly StructureSetup[], kindlingSquads = 1): MatchSetup {
  return {
    seed: 1,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: 1,
        resources: NOTHING,
        layout: [],
        squads: [{ unitType: 'kindling', count: kindlingSquads }],
        paragon: null,
      },
      { team: 1, tier: 1, resources: NOTHING, layout, squads: [], paragon: null },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

let seq = 0;
function from(player: number, command: Command): PlayerCommand {
  seq += 1;
  return { player, seq, command };
}

function landKindling(x: number, y: number, structure: number | null = null): LandSquadCommand {
  return {
    type: 'landSquad',
    unitType: 'kindling',
    at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
    firstTarget: structure === null ? null : { kind: 'structure', structure },
  };
}

/** Runs until the first raid ends, or for `limit` ticks. Returns every event. */
function runRaid(sim: Simulation, first: readonly PlayerCommand[], limit = 4000): SimEvent[] {
  const events = [...sim.step(first)];
  while (sim.world.raids[0]?.phase !== 'ended' && sim.world.tick < limit) {
    events.push(...sim.step([]));
  }
  return events;
}

function ofType<T extends SimEventType>(events: readonly SimEvent[], type: T): SimEventOf<T>[] {
  return events.filter((event): event is SimEventOf<T> => event.type === type);
}

describe('the trivial raid', () => {
  it('lands one squad, walks it to a structure, and destroys it', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]), EVERY_SIGIL_PAYS);
    const quarry = sim.world.structures[0]!;
    expect(sim.world.raids[0]).toMatchObject({ phase: 'assault', destructible: 1, destroyed: 0 });

    // The comet is launched and takes one second to fall.
    const launch = sim.step([from(0, landKindling(22_000, 41_000))]);
    expect(ofType(launch, 'squadLaunched')).toHaveLength(1);
    expect(sim.world.landings).toHaveLength(1);
    expect(sim.world.landings[0]!.landTick - sim.world.landings[0]!.launchTick).toBe(TICK_RATE);
    expect(sim.world.units).toHaveLength(0);
    expect(sim.world.players[0]!.squads[0]!.count).toBe(0);

    // It lands as five Kindlings near the landing spot.
    let events: SimEvent[] = [];
    while (sim.world.units.length === 0) events = [...sim.step([])];
    const landed = ofType(events, 'squadLanded')[0]!;
    expect(sim.world.tick).toBe(1 + TICK_RATE);
    expect(landed.units).toHaveLength(5);
    expect(sim.world.landings).toHaveLength(0);
    for (const unit of sim.world.units) {
      expect(unit).toMatchObject({
        kind: 'raider',
        type: 'kindling',
        owner: 0,
        island: 1,
        hp: KINDLING_HP,
      });
      expect(Math.abs(unit.pos.x - fixedFromInt(22))).toBeLessThan(fixedFromInt(2));
      expect(Math.abs(unit.pos.y - fixedFromInt(41))).toBeLessThan(fixedFromInt(2));
    }

    // They walk toward the Quarry, the only structure there is.
    const startY = sim.world.units[0]!.pos.y;
    for (let i = 0; i < 20; i++) sim.step([]);
    expect(sim.world.units[0]).toMatchObject({ state: 'moving', target: quarry.id });
    expect(sim.world.units[0]!.pos.y).toBeLessThan(startY);

    // They reach it, attack it, and bring it down. That is Ruin, and the raid ends.
    const rest = runRaid(sim, []);
    expect(ofType(rest, 'unitAttacked').length).toBeGreaterThan(0);
    const damage = ofType(rest, 'structureDamaged');
    expect(damage.reduce((sum, event) => sum + event.amount, 0)).toBeGreaterThanOrEqual(QUARRY_HP);
    expect(damage.at(-1)!.hp).toBe(0);
    expect(ofType(rest, 'structureDestroyed')).toMatchObject([
      { structure: quarry.id, structureType: 'quarry', owner: 1, island: 1 },
    ]);
    expect(quarry).toMatchObject({ state: 'destroyed', hp: 0 });
    expect(ofType(rest, 'sigilEarned').map((event) => event.sigil)).toEqual(['breach', 'ruin']);
    expect(ofType(rest, 'raidEnded')).toMatchObject([
      { reason: 'ruin', sigils: ['breach', 'ruin'] },
    ]);

    // Afterwards: the raiders are gone, the attacker has Renown, the defender a shield.
    expect(sim.world.units).toHaveLength(0);
    expect(ofType(rest, 'unitDied').filter((event) => event.cause === 'retreated')).toHaveLength(5);
    expect(sim.world.raids[0]).toMatchObject({ phase: 'ended', endReason: 'ruin', destroyed: 1 });
    expect(sim.world.players[0]).toMatchObject({ renown: 2, raid: null });
    expect(sim.world.players[0]!.skyshipReadyTick).toBe(sim.world.tick + 60 * TICK_RATE);
    expect(sim.world.players[1]).toMatchObject({ renown: 0, raidedBy: null });
    expect(sim.world.players[1]!.shieldEndsTick).toBe(sim.world.tick + 60 * TICK_RATE);
  });

  it('attacks the structure the player pointed at first', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 30), at('warHall', 20, 10)]));
    const [near, far] = sim.world.structures;
    const events = runRaid(sim, [from(0, landKindling(22_000, 41_000, far!.id))]);
    const destroyed = ofType(events, 'structureDestroyed').map((event) => event.structure);
    expect(destroyed).toEqual([far!.id, near!.id]);
  });

  it('goes for the nearest structure when left to itself', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 30), at('warHall', 20, 10)]));
    const [near, far] = sim.world.structures;
    const events = runRaid(sim, [from(0, landKindling(22_000, 41_000))]);
    const destroyed = ofType(events, 'structureDestroyed').map((event) => event.structure);
    expect(destroyed).toEqual([near!.id, far!.id]);
  });

  it('walks to a spot first when told to', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 30), at('warHall', 20, 10)]));
    const [near, far] = sim.world.structures;
    const spot = { x: fixedFromInt(22), y: fixedFromInt(5) };
    const land: Command = {
      ...landKindling(22_000, 41_000),
      firstTarget: { kind: 'point', at: spot },
    };
    const events = runRaid(sim, [from(0, land)]);
    const destroyed = ofType(events, 'structureDestroyed').map((event) => event.structure);
    expect(destroyed).toEqual([far!.id, near!.id]);
  });

  it('earns Heartfall for the Starheart, and does not count walls', () => {
    const sim = createSim(
      raidSetup([at('starheart', 20, 20), at('quarry', 25, 24), at('wall', 20, 28)], 4),
      EVERY_SIGIL_PAYS,
    );
    expect(sim.world.raids[0]!.destructible).toBe(2);
    const landings = [0, 1, 2, 3].map((i) => from(0, landKindling(22_000 + i * 500, 41_000, 1)));
    const events = runRaid(sim, landings);
    const sigils = ofType(events, 'sigilEarned').map((event) => event.sigil);
    expect(sigils).toEqual(['breach', 'heartfall', 'ruin']);
    expect(sim.world.players[0]!.renown).toBe(3);
    // The wall still stands: Ruin does not need it.
    expect(sim.world.structures[2]).toMatchObject({ type: 'wall', state: 'active' });
  });

  it('earns Renown for one Sigil against a stronghold that is barely built', () => {
    // Two buildings of the 18 tier I allows: fewer than a quarter.
    const setup = raidSetup([at('starheart', 20, 20), at('quarry', 25, 24), at('wall', 20, 28)], 4);
    const sim = createSim(setup);
    expect(sim.world.raids[0]!.renownSigils).toBe(1);
    const landings = [0, 1, 2, 3].map((i) => from(0, landKindling(22_000 + i * 500, 41_000, 1)));
    const events = runRaid(sim, landings);
    // All three Sigils are earned, but only the first earns Renown.
    expect(ofType(events, 'sigilEarned').map((event) => event.sigil)).toEqual([
      'breach',
      'heartfall',
      'ruin',
    ]);
    expect(ofType(events, 'renownChanged')).toMatchObject([{ player: 0, change: 1 }]);
    expect(sim.world.players[0]!.renown).toBe(1);
  });

  it('ends when the time is up, and a clean defense earns Renown', () => {
    // Walls cannot be destroyed for credit, and nothing else is there.
    const sim = createSim(raidSetup([at('starheart', 20, 20)], 0));
    const events = runRaid(sim, []);
    expect(ofType(events, 'raidEnded')).toMatchObject([{ reason: 'noRaiders', sigils: [] }]);
    expect(sim.world.players[1]!.renown).toBe(1);

    const slow = createSim(raidSetup([at('starheart', 20, 20)], 1));
    const slowEvents = runRaid(slow, []);
    expect(ofType(slowEvents, 'raidEnded')).toMatchObject([{ reason: 'timeUp' }]);
    expect(slow.world.tick).toBe(120 * TICK_RATE);
  });

  it('ends at once on a retreat, and squads still falling go back on the skyship', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)], 2));
    sim.step([from(0, landKindling(22_000, 41_000))]);
    for (let i = 0; i < 40; i++) sim.step([]);
    sim.step([from(0, landKindling(22_000, 3_000))]);
    // Squads that are away keep their place in the army.
    expect(sim.world.players[0]).toMatchObject({ armyUsed: 10 });
    expect(sim.world.players[0]!.squads[0]!.count).toBe(0);
    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'raidEnded')).toMatchObject([{ reason: 'retreat' }]);
    expect(sim.world.units).toHaveLength(0);
    expect(sim.world.landings).toHaveLength(0);
    // The squad in the air is ready at once. The one that landed heals first.
    expect(sim.world.players[0]).toMatchObject({ armyUsed: 10, raid: null });
    expect(sim.world.players[0]!.squads[0]!.count).toBe(1);
    expect(sim.world.players[0]!.healing).toMatchObject([{ unitType: 'kindling', count: 1 }]);
  });
});

describe('commands', () => {
  function rejection(sim: Simulation, command: PlayerCommand): string | null {
    const events = ofType(sim.step([command]), 'commandRejected');
    return events[0]?.reason ?? null;
  }

  it('refuses a landing outside the landing ring', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]));
    expect(sim.check(from(0, landKindling(22_000, 30_000)))).toBe('outsideLandingRing');
    expect(rejection(sim, from(0, landKindling(22_000, 30_000)))).toBe('outsideLandingRing');
    expect(rejection(sim, from(0, landKindling(22_000, 45_000)))).toBe('outsideLandingRing');
    expect(sim.world.landings).toHaveLength(0);
    expect(sim.world.players[0]!.squads[0]!.count).toBe(1);
  });

  it('refuses a landing with no squad ready, an unknown unit, or a bad target', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]));
    const other: Command = { ...landKindling(22_000, 41_000), unitType: 'glintshot' };
    expect(rejection(sim, from(0, other))).toBe('noSquadReady');
    const unknown: Command = { ...landKindling(22_000, 41_000), unitType: 'dragon' };
    expect(rejection(sim, from(0, unknown))).toBe('unknownType');
    expect(rejection(sim, from(0, landKindling(22_000, 41_000, 999)))).toBe('unknownTarget');
    expect(rejection(sim, from(1, landKindling(22_000, 41_000)))).toBe('notRaiding');
    expect(rejection(sim, from(0, landKindling(22_000, 41_000)))).toBeNull();
    expect(rejection(sim, from(0, landKindling(22_000, 41_000)))).toBe('noSquadReady');
  });

  it('refuses values that are not whole numbers, and keeps them out of the state', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]));
    const before = sim.checksum();
    const fraction = { x: 1441792.5 as never, y: fixedFromInt(41) };
    const bad: Command[] = [
      { ...landKindling(0, 0), at: fraction },
      { ...landKindling(0, 0), at: { x: Number.NaN as never, y: fixedFromInt(41) } },
      { ...landKindling(22_000, 41_000), firstTarget: { kind: 'point', at: fraction } },
      { type: 'landSquad' } as unknown as Command,
      { type: 'placeStructure', structureType: 'wall', tile: { tx: 20.5, ty: 20 }, facing: 0 },
      {
        type: 'placeStructure',
        structureType: 'wall',
        tile: { tx: 20, ty: 20 },
        facing: 7 as never,
      },
      { type: 'moveStructure', structure: 1, tile: null as never, facing: 0 },
      { type: 'startRaid', target: '1' as never },
    ];
    for (const command of bad) expect(sim.check(from(0, command))).toBe('malformed');
    const events = sim.step(bad.map((command) => from(0, command)));
    expect(ofType(events, 'commandRejected')).toHaveLength(bad.length);
    // Only the tick moved on.
    expect(sim.world.tick).toBe(1);
    expect(sim.checksum()).not.toBe(before);
    expect(sim.world.landings).toHaveLength(0);
  });

  it('throws on a command with no proper envelope, which only a bug can cause', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]));
    const noSeat = { player: 0.5, seq: 1, command: { type: 'retreat' } } as PlayerCommand;
    expect(() => sim.step([noSeat])).toThrow(TypeError);
    const noType = { player: 0, seq: 1, command: { type: 'dance' } } as unknown as PlayerCommand;
    expect(() => sim.step([noType])).toThrow(TypeError);
    expect(sim.check(noType)).toBe('malformed');
    const empty = { player: 0, seq: 1, command: null } as unknown as PlayerCommand;
    expect(sim.check(empty)).toBe('malformed');
    expect(() => sim.step([empty])).toThrow(TypeError);
    expect(sim.world.tick).toBe(0);
  });

  it('answers a power whose rule is not built yet with notImplemented', () => {
    // Game data can name a rule before the simulation has it.
    const data = {
      ...GAME_DATA,
      wardenPowers: GAME_DATA.wardenPowers.map((def) =>
        def.id === 'mend' ? { ...def, behaviour: 'notBuiltYet' } : def,
      ),
    };
    const sim = createSim(raidSetup([at('quarry', 20, 20)]), data);
    const mend: Command = {
      type: 'useWardenPower',
      power: 'mend',
      island: 1,
      at: null,
      structure: 2,
    };
    expect(rejection(sim, from(1, mend))).toBe('notImplemented');
    expect(rejection(sim, from(9, { type: 'retreat' }))).toBe('unknownPlayer');
  });

  it('runs commands by seat and then by seq, whatever order they arrive in', () => {
    const sim = createSim(raidSetup([at('quarry', 20, 20)]));
    const events = sim.step([
      { player: 1, seq: 4, command: { type: 'rearmTraps' } },
      { player: 0, seq: 9, command: { type: 'rearmTraps' } },
      { player: 0, seq: 2, command: { type: 'rearmTraps' } },
    ]);
    const order = ofType(events, 'commandRejected').map((event) => [event.player, event.seq]);
    expect(order).toEqual([
      [0, 2],
      [0, 9],
      [1, 4],
    ]);
  });
});

describe('building', () => {
  function peace(): Simulation {
    return createSim({ ...raidSetup([at('starheart', 20, 20)]), openingRaids: [] });
  }

  it('places a structure on free ground inside the build area', () => {
    const sim = peace();
    const place: Command = {
      type: 'placeStructure',
      structureType: 'boltTurret',
      tile: { tx: 26, ty: 20 },
      facing: 1,
    };
    const events = sim.step([from(1, place)]);
    expect(ofType(events, 'structurePlaced')).toMatchObject([
      { structureType: 'boltTurret', owner: 1, island: 1, tile: { tx: 26, ty: 20 }, facing: 1 },
    ]);
    expect(sim.world.structures.at(-1)).toMatchObject({
      type: 'boltTurret',
      owner: 1,
      state: 'active',
      hp: TURRET_HP,
      maxHp: TURRET_HP,
    });
  });

  it('refuses ground that is taken, outside the build area, or over a limit', () => {
    const sim = peace();
    const place = (structureType: string, tx: number, ty: number): PlayerCommand =>
      from(1, { type: 'placeStructure', structureType, tile: { tx, ty }, facing: 0 });
    expect(sim.check(place('boltTurret', 22, 22))).toBe('tileOccupied');
    expect(sim.check(place('boltTurret', 23, 23))).toBe('tileOccupied');
    expect(sim.check(place('boltTurret', 24, 24))).toBeNull();
    expect(sim.check(place('boltTurret', 2, 20))).toBe('outsideBuildArea');
    expect(sim.check(place('boltTurret', -1, 20))).toBe('outsideBuildArea');
    expect(sim.check(place('boltTurret', 43, 20))).toBe('outsideBuildArea');
    expect(sim.check(place('starheart', 10, 10))).toBe('limitReached');
    expect(sim.check(place('castle', 10, 10))).toBe('unknownType');
    // Seat 0 has no structure on that tile: every seat builds on its own island.
    expect(sim.check({ ...place('boltTurret', 22, 22), player: 0 })).toBeNull();
  });

  it('moves a structure, and only for its owner', () => {
    const sim = peace();
    const heart = sim.world.structures[0]!;
    const move: Command = {
      type: 'moveStructure',
      structure: heart.id,
      tile: { tx: 15, ty: 15 },
      facing: 2,
    };
    expect(sim.check(from(0, move))).toBe('notYours');
    expect(sim.check(from(1, { ...move, structure: 999 }))).toBe('unknownTarget');
    // It may overlap the ground it stands on now.
    expect(sim.check(from(1, { ...move, tile: { tx: 21, ty: 21 } }))).toBeNull();
    const events = sim.step([from(1, move)]);
    expect(ofType(events, 'structureMoved')).toMatchObject([
      { structure: heart.id, from: { tx: 20, ty: 20 }, tile: { tx: 15, ty: 15 }, facing: 2 },
    ]);
    expect(heart).toMatchObject({ tile: { tx: 15, ty: 15 }, facing: 2 });
  });

  it('removes a structure, which frees its ground and takes its storage with it', () => {
    const sim = createSim({
      ...raidSetup([at('starheart', 20, 20), at('stoneVault', 26, 20), at('wall', 30, 20)]),
      openingRaids: [],
    });
    const vault = sim.world.structures[1]!;
    const defender = sim.world.players[1]!;
    expect(defender.storage.skystone).toBe(2000);
    const place = from(1, {
      type: 'placeStructure',
      structureType: 'boltTurret',
      tile: { tx: 26, ty: 20 },
      facing: 0,
    });
    expect(sim.check(place)).toBe('tileOccupied');
    const events = sim.step([from(1, { type: 'removeStructure', structure: vault.id })]);
    expect(ofType(events, 'commandRejected')).toHaveLength(0);
    expect(ofType(events, 'structureRemoved')).toEqual([
      {
        tick: 1,
        type: 'structureRemoved',
        structure: vault.id,
        structureType: 'stoneVault',
        owner: 1,
        island: 1,
        tile: { tx: 26, ty: 20 },
      },
    ]);
    expect(sim.world.structures.map((structure) => structure.type)).toEqual(['starheart', 'wall']);
    expect(defender.storage.skystone).toBe(500);
    expect(sim.check(place)).toBeNull();
  });

  it('refuses to remove the Starheart, a rival structure, or one that is not there', () => {
    const sim = peace();
    const heart = sim.world.structures[0]!;
    const remove = (structure: number): Command => ({ type: 'removeStructure', structure });
    expect(sim.check(from(1, remove(heart.id)))).toBe('locked');
    expect(sim.check(from(0, remove(heart.id)))).toBe('notYours');
    expect(sim.check(from(1, remove(999)))).toBe('unknownTarget');
    expect(sim.check(from(1, remove(1.5)))).toBe('malformed');
    expect(sim.check(from(1, { type: 'removeStructure' } as unknown as Command))).toBe('malformed');
    // A refused command changes nothing.
    sim.step([from(1, remove(heart.id))]);
    expect(sim.world.structures).toHaveLength(1);
  });

  it('locks the layout while the stronghold is raided', () => {
    const sim = createSim(raidSetup([at('starheart', 20, 20), at('wall', 10, 20)]));
    const place: Command = {
      type: 'placeStructure',
      structureType: 'wall',
      tile: { tx: 10, ty: 22 },
      facing: 0,
    };
    expect(sim.check(from(1, place))).toBe('underRaid');
    expect(sim.check(from(0, place))).toBeNull();
    const wall = sim.world.structures[1]!;
    expect(sim.check(from(1, { type: 'removeStructure', structure: wall.id }))).toBe('underRaid');
  });
});

describe('the match clock and raids', () => {
  /** The Proving ground's two Wardens in a quick duel, each with a Sky Dock to raid from. */
  function match(): Simulation {
    const setup = createDemoSetup(1);
    return createSim({
      ...setup,
      mode: 'duel',
      length: 'quick',
      players: setup.players.map((player) => ({
        ...player,
        layout: [...player.layout, at('skyDock', 28, 20)],
      })),
      openingRaids: [],
    });
  }

  it('keeps the truce during Founding, then opens the war', () => {
    const sim = match();
    // Three minutes, by Austin's decision, in a quick match as in a standard one.
    const truce = 3 * 60 * TICK_RATE;
    expect(sim.world.match).toMatchObject({ phase: 'founding', phaseEndsTick: truce });
    expect(sim.check(from(0, { type: 'startRaid', target: 1 }))).toBe('truce');
    let events: readonly SimEvent[] = [];
    while (sim.world.match.phase === 'founding') events = sim.step([]);
    expect(sim.world.tick).toBe(truce);
    expect(ofType(events, 'matchPhaseChanged')).toMatchObject([{ phase: 'openWar' }]);
    expect(sim.check(from(0, { type: 'startRaid', target: 1 }))).toBeNull();
    expect(sim.check(from(0, { type: 'startRaid', target: 0 }))).toBe('unknownTarget');
    expect(sim.check(from(0, { type: 'startRaid', target: 3 }))).toBe('unknownPlayer');
  });

  it('scouts for 15 seconds before the assault, then shields the target afterwards', () => {
    const sim = match();
    while (sim.world.match.phase === 'founding') sim.step([]);
    const start = sim.step([from(0, { type: 'startRaid', target: 1 })]);
    expect(ofType(start, 'raidStarted')).toMatchObject([{ attackers: [0], defender: 1 }]);
    const raid = sim.world.raids[0]!;
    expect(raid).toMatchObject({ phase: 'scout', phaseEndsTick: sim.world.tick + 15 * TICK_RATE });
    expect(sim.check(from(0, landKindling(22_000, 41_000)))).toBe('notRaiding');
    expect(sim.check(from(0, { type: 'startRaid', target: 1 }))).toBe('alreadyRaiding');

    let events: readonly SimEvent[] = [];
    while (raid.phase === 'scout') events = sim.step([]);
    expect(ofType(events, 'raidAssaultStarted')).toHaveLength(1);
    expect(raid.phaseEndsTick).toBe(sim.world.tick + 120 * TICK_RATE);
    expect(sim.check(from(0, landKindling(22_000, 41_000)))).toBeNull();

    const end = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(end, 'shieldRaised')).toMatchObject([{ player: 1 }]);
    // No Sigils: the shortest shield, 20 seconds. The skyship needs 60.
    expect(sim.world.players[1]!.shieldEndsTick).toBe(sim.world.tick + 20 * TICK_RATE);
    expect(sim.check(from(0, { type: 'startRaid', target: 1 }))).toBe('onCooldown');
    for (let i = 0; i < 20 * TICK_RATE; i++) sim.step([]);
    expect(sim.world.players[1]!.shieldEndsTick).toBeNull();
  });

  it('checks a command as of the tick it would run on', () => {
    // A command that is sent now runs on the coming tick. A wait that ends on
    // that tick is over for it, so `check` must not still call it too early.
    const sim = match();
    while (sim.world.match.phase === 'founding') sim.step([]);
    sim.step([from(0, { type: 'startRaid', target: 1 })]);
    while (sim.world.raids[0]!.phase === 'scout') sim.step([]);
    sim.step([from(0, { type: 'retreat' })]);
    const ready = sim.world.players[0]!.skyshipReadyTick;
    while (sim.world.tick < ready - 2) sim.step([]);

    // Sent two ticks early, it runs one tick early and is refused.
    const early = from(0, { type: 'startRaid', target: 1 });
    expect(sim.check(early)).toBe('onCooldown');
    expect(ofType(sim.step([early]), 'commandRejected')).toMatchObject([{ reason: 'onCooldown' }]);

    // Sent one tick early, it runs on the tick the skyship is ready.
    expect(sim.world.tick).toBe(ready - 1);
    const onTime = from(0, { type: 'startRaid', target: 1 });
    expect(sim.check(onTime)).toBeNull();
    const checksum = sim.checksum();
    expect(sim.check(onTime)).toBeNull();
    expect(sim.checksum()).toBe(checksum);
    expect(sim.world.tick).toBe(ready - 1);
    expect(ofType(sim.step([onTime]), 'raidStarted')).toHaveLength(1);
  });

  it('runs through Starfall to the end, after which every command is refused', () => {
    const sim = match();
    const phases: string[] = [];
    while (sim.world.match.phase !== 'ended') {
      for (const event of ofType(sim.step([]), 'matchPhaseChanged')) phases.push(event.phase);
    }
    expect(phases).toEqual(['openWar', 'starfall', 'ended']);
    // A quick match: three minutes of truce, then the design's 11 minutes.
    expect(sim.world.tick).toBe(14 * 60 * TICK_RATE);
    expect(sim.world.match.phaseEndsTick).toBeNull();
    expect(sim.world.match.endReason).toBe('timeUp');
    expect(sim.check(from(0, { type: 'startRaid', target: 1 }))).toBe('matchEnded');
    const tick = sim.world.tick;
    sim.step([]);
    expect(sim.world.tick).toBe(tick + 1);
  });

  it('honours a custom 5-minute time limit and scales phases proportionally', () => {
    const setup = { ...createSkirmishSetup(7), durationMs: 5 * 60_000 };
    const sim = createSim(setup);
    expect(sim.world.match.durationMs).toBe(5 * 60_000);
    expect(sim.world.match.matchEndsTick).toBe(5 * 60 * TICK_RATE);
    expect(sim.world.match.renownTarget).toBe(5);
    const phases: string[] = [];
    while (sim.world.match.phase !== 'ended') {
      for (const event of ofType(sim.step([]), 'matchPhaseChanged')) phases.push(event.phase);
    }
    expect(phases).toEqual(['openWar', 'starfall', 'ended']);
    expect(sim.world.tick).toBe(5 * 60 * TICK_RATE);
    expect(sim.world.match.endReason).toBe('timeUp');
  });

  it('ends immediately when a player reaches the Renown victory target before time runs out', () => {
    const base = createSkirmishSetup(9);
    const sim = createSim({
      ...base,
      durationMs: 5 * 60_000,
      renownTarget: 1,
      players: [
        { ...base.players[0]!, squads: [{ unitType: 'kindling', count: 3 }] },
        { ...base.players[1]!, layout: [at('starheart', 20, 20)], paragon: null },
      ],
    });
    // Advance past the scaled Founding truce into Open war.
    while (sim.world.match.phase === 'founding') sim.step([]);
    // Start a raid and land troops right beside the lone Starheart.
    sim.step([from(0, { type: 'startRaid', target: 1 })]);
    while (sim.world.raids[0]?.phase === 'scout') sim.step([]);
    sim.step([
      from(0, {
        type: 'landSquad',
        unitType: 'kindling',
        at: { x: fixedFromMilli(22_000), y: fixedFromMilli(40_500) },
        firstTarget: null,
      }),
    ]);
    let steps = 0;
    while (sim.world.match.phase !== 'ended' && steps < 3000) {
      sim.step([]);
      steps += 1;
    }
    expect(sim.world.match.phase).toBe('ended');
    expect(sim.world.match.endReason).toBe('renownTarget');
    expect(sim.world.tick).toBeLessThan(sim.world.match.matchEndsTick ?? 0);
    expect(sim.world.players[0]!.renown).toBeGreaterThanOrEqual(1);
  });
});

describe('a match setup that makes no sense', () => {
  const good = createDemoSetup(1);

  it('is refused with a plain reason', () => {
    expect(() => createSim({ ...good, seed: 1.5 })).toThrow(/seed/);
    expect(() => createSim({ ...good, players: [] })).toThrow(/1 to 4 players/);
    expect(() => createSim({ ...good, durationMs: 1000 })).toThrow(/durationMs/);
    expect(() => createSim({ ...good, renownTarget: 0 })).toThrow(/renownTarget/);
    const overlap = raidSetup([at('quarry', 20, 20), at('warHall', 22, 22)]);
    expect(() => createSim(overlap)).toThrow(/on top of another structure/);
    const outside = raidSetup([at('quarry', 1, 1)]);
    expect(() => createSim(outside)).toThrow(/outside the build area/);
    const unknown = raidSetup([at('castle', 20, 20)]);
    expect(() => createSim(unknown)).toThrow(/unknown structure "castle"/);
    expect(() => createSim(raidSetup([at('quarry', 20, 20)], 9))).toThrow(/over its capacity/);
    const selfRaid = { ...good, openingRaids: [{ attacker: 0, defender: 0 }] };
    expect(() => createSim(selfRaid)).toThrow(/opening raid/);
  });
});
