/**
 * The Garrison Hall: sending squads in, how they come out to fight when
 * raiders come close, and how the survivors go back in.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type Facing,
  type MatchSetup,
  type Simulation,
  type StructureSetup,
  type UnitView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import {
  at,
  dataWith,
  duel,
  from,
  matchOf,
  ofType,
  paragonOf,
  raiderIn,
  runTicks,
  stateOf,
} from './testing.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;

const HALL = structureDef('garrisonHall');
const ROOM = HALL.levels[0]!.garrisonCapacity!;
const KINDLING = unitDef('kindling');
const SALLY = GAME_DATA.rules.raid.sallyMilli;
/** How many Kindling squads fill the hall at level 1. */
const FILLS = Math.floor(ROOM / KINDLING.capacity);

const HOME = [at('starheart', 20, 20)];
/** The hall of most tests covers the tiles (26, 20) to (28, 22) and faces east. */
const HALL_X1 = 29_000;
const HALL_Y = 21_500;

function hall(facing: Facing = 0, tx = 26, ty = 20): StructureSetup {
  return { type: 'garrisonHall', tile: { tx, ty }, facing, level: 1 };
}

const garrison = (unitType: string, host: number): Command => ({
  type: 'garrisonSquad',
  unitType,
  host,
});

/** A raider that stands where it is put: it is held still, so it neither walks nor fights. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

const defenders = (sim: Simulation): UnitView[] =>
  sim.world.units.filter((unit) => unit.kind === 'defender');

/**
 * Seat 1's stronghold with a hall (id 2) that holds Kindling squads, under
 * raid by seat 0, who keeps a squad on the skyship so the raid goes on.
 */
function garrisoned(squads = FILLS, facing: Facing = 0, extra: StructureSetup[] = []): Simulation {
  return createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      {
        tier: 3,
        layout: [...HOME, hall(facing), ...extra],
        garrison: [{ unitType: 'kindling', count: squads }],
      },
    ),
  );
}

describe('sending a squad to a Garrison Hall', () => {
  /** A match in which seat 0 has a hall (id 2) and Kindling squads, and seat 1 has neither. */
  function atHome(squads = 1): MatchSetup {
    return matchOf(
      {
        tier: 3,
        layout: [...HOME, hall()],
        squads: [{ unitType: 'kindling', count: squads }],
      },
      { tier: 3, layout: HOME, squads: [{ unitType: 'kindling', count: 1 }] },
    );
  }

  it('needs a ready squad, a host on your own team and a hall that stands', () => {
    const sim = createSim(atHome());
    expect(sim.check(from(0, garrison('kindling', 0)))).toBeNull();
    expect(sim.check(from(0, { type: 'garrisonSquad', unitType: 7, host: 0 } as never))).toBe(
      'malformed',
    );
    expect(sim.check(from(0, garrison('kindling', 0.5)))).toBe('malformed');
    expect(sim.check(from(0, garrison('nothing', 0)))).toBe('unknownType');
    expect(sim.check(from(0, garrison('kindling', 9)))).toBe('unknownPlayer');
    // Seat 1 is a rival.
    expect(sim.check(from(0, garrison('kindling', 1)))).toBe('notYours');
    expect(sim.check(from(0, garrison('glintshot', 0)))).toBe('noSquadReady');
    // Seat 1 has no hall.
    expect(sim.check(from(1, garrison('kindling', 1)))).toBe('needsStructure');

    // A hall takes squads in while it is upgraded, and not while it is being
    // built or lies in ruins.
    const structure = stateOf(sim).structures[1]!;
    structure.state = 'upgrading';
    expect(sim.check(from(0, garrison('kindling', 0)))).toBeNull();
    structure.state = 'building';
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('needsStructure');
    structure.state = 'destroyed';
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('needsStructure');
  });

  it('takes no siege unit, however empty the hall is', () => {
    const data = dataWith({ units: { kindling: { slot: 'siege', capacity: 0 } } });
    const sim = createSim(atHome(), data);
    expect(sim.world.players[0]!.garrison).toEqual([]);
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('garrisonFull');
  });

  it('takes the squad out of the army and into the hall', () => {
    const sim = createSim(atHome(2));
    const player = () => sim.world.players[0]!;
    expect(player().armyUsed).toBe(2 * KINDLING.capacity);
    const events = sim.step([from(0, garrison('kindling', 0))]);
    expect(ofType(events, 'squadGarrisoned')).toEqual([
      { tick: 1, type: 'squadGarrisoned', player: 0, host: 0, unitType: 'kindling' },
    ]);
    expect(player().squads).toMatchObject([{ unitType: 'kindling', count: 1 }]);
    // Its place in the army is free again.
    expect(player().armyUsed).toBe(KINDLING.capacity);
    expect(player().garrison).toMatchObject([{ owner: 0, unitType: 'kindling', count: 1 }]);

    sim.step([from(0, garrison('kindling', 0))]);
    expect(player().armyUsed).toBe(0);
    expect(player().garrison).toMatchObject([{ owner: 0, unitType: 'kindling', count: 2 }]);
  });

  it('holds only as much as its level has room for', () => {
    const sim = createSim(atHome(FILLS + 1));
    for (let i = 0; i < FILLS; i++) {
      expect(ofType(sim.step([from(0, garrison('kindling', 0))]), 'commandRejected')).toEqual([]);
    }
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('garrisonFull');
    expect(sim.world.players[0]!.garrison).toMatchObject([{ count: FILLS }]);
  });

  it('takes nothing in once a raid on the stronghold has begun', () => {
    const sim = createSim({ ...atHome(), openingRaids: [{ attacker: 1, defender: 0 }] });
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('underRaid');
  });

  it("takes in a partner's squad, and nobody else's", () => {
    const seats = [
      { tier: 3, layout: [...HOME, hall()] },
      { tier: 3, layout: HOME, squads: [{ unitType: 'kindling', count: 1 }] },
      { tier: 3, layout: HOME, squads: [{ unitType: 'kindling', count: 1 }] },
      { tier: 3, layout: HOME },
    ];
    const setup = matchOf(...seats);
    const sim = createSim({
      ...setup,
      mode: 'teams',
      players: setup.players.map((player, seat) => ({ ...player, team: seat < 2 ? 0 : 1 })),
    });
    expect(sim.check(from(2, garrison('kindling', 0)))).toBe('notYours');
    const events = sim.step([from(1, garrison('kindling', 0))]);
    expect(ofType(events, 'squadGarrisoned')).toMatchObject([{ player: 1, host: 0 }]);
    expect(sim.world.players[0]!.garrison).toMatchObject([
      { owner: 1, unitType: 'kindling', count: 1 },
    ]);
    expect(sim.world.players[1]!.armyUsed).toBe(0);
  });

  it('is refused in a setup that has no room for it', () => {
    const stock = [{ unitType: 'kindling', count: 1 }];
    expect(() => createSim(matchOf({ tier: 3, layout: HOME, garrison: stock }, {}))).toThrow(
      /garrison of \d+, and room for 0/,
    );
    const tooMany = [{ unitType: 'kindling', count: FILLS + 1 }];
    expect(() =>
      createSim(matchOf({ tier: 3, layout: [...HOME, hall()], garrison: tooMany }, {})),
    ).toThrow(/garrison/);
    const unknown = [{ unitType: 'nothing', count: 1 }];
    expect(() =>
      createSim(matchOf({ tier: 3, layout: [...HOME, hall()], garrison: unknown }, {})),
    ).toThrow(/unknown unit/);
  });
});

describe('when raiders come', () => {
  it('the squads stay inside until one comes close, then all come out at the door', () => {
    const sim = garrisoned();
    // Just too far from the hall's eastern side.
    const raider = held(sim, 'cragback', HALL_X1 + SALLY + 200, HALL_Y);
    expect(ofType(runTicks(sim, 5), 'garrisonSallied')).toEqual([]);
    expect(defenders(sim)).toEqual([]);
    expect(sim.world.players[1]!.garrison).toMatchObject([{ count: FILLS }]);

    raider.pos.x = fixedFromMilli(HALL_X1 + SALLY - 200);
    const events = sim.step([]);
    const out = defenders(sim);
    expect(out).toHaveLength(FILLS * KINDLING.squadSize);
    expect(ofType(events, 'garrisonSallied')).toMatchObject([
      { tick: 6, structure: 2, owner: 1, island: 1, units: out.map((unit) => unit.id) },
    ]);
    for (const unit of out) {
      expect(unit).toMatchObject({ type: 'kindling', owner: 1, island: 1, squad: null, level: 1 });
      expect(unit.maxHp).toBe(KINDLING.levels[0]!.hp);
      // In front of the door, clear of the hall.
      expect(unit.pos.x).toBeGreaterThanOrEqual(fixedFromMilli(HALL_X1 + KINDLING.radiusMilli));
    }
    // Nobody stands on anybody else.
    const places = new Set(out.map((unit) => `${unit.pos.x}:${unit.pos.y}`));
    expect(places.size).toBe(out.length);
    // The hall is empty, and nothing goes in while the raid is on.
    expect(sim.world.players[1]!.garrison).toMatchObject([{ count: 0 }]);
    expect(sim.check(from(1, garrison('kindling', 1)))).not.toBeNull();
  });

  it('come out of the side the hall faces', () => {
    const middle = { x: fixedFromMilli(27_500), y: fixedFromMilli(21_500) };
    const sides: readonly (readonly [Facing, 'x' | 'y', 1 | -1])[] = [
      [0, 'x', 1],
      [1, 'y', 1],
      [2, 'x', -1],
      [3, 'y', -1],
    ];
    for (const [facing, axis, sign] of sides) {
      const sim = garrisoned(1, facing);
      // Right beside the hall, on its northern side.
      held(sim, 'cragback', 27_500, 24_000);
      const [sallied] = ofType(sim.step([]), 'garrisonSallied');
      // The gathering spot is out in front, past the edge of the hall.
      expect(sign * (sallied!.at[axis] - middle[axis])).toBeGreaterThan(fixedFromMilli(1500));
      const other = axis === 'x' ? 'y' : 'x';
      expect(sallied!.at[other]).toBe(middle[other]);
    }
  });

  it('they fight the raiders, who turn on them', () => {
    const sim = garrisoned();
    const raider = raiderIn(sim, 'cragback', HALL_X1 + 4_000, HALL_Y);
    const events = runTicks(sim, 200);
    const ids = new Set(ofType(events, 'garrisonSallied').flatMap((event) => event.units));
    expect(ids.size).toBe(FILLS * KINDLING.squadSize);
    // The squads went for the raider and hurt it.
    const hurt = ofType(events, 'unitDamaged').filter((event) => event.unit === raider.id);
    expect(hurt.length).toBeGreaterThan(0);
    expect(hurt.every((event) => event.source !== null && ids.has(event.source))).toBe(true);
    // And the raider left the buildings alone to fight them.
    const struck = ofType(events, 'unitAttacked').filter((event) => event.unit === raider.id);
    expect(struck.length).toBeGreaterThan(0);
    expect(struck.every((event) => ids.has(event.target))).toBe(true);
  });

  it('they come out when the hall falls with them inside', () => {
    const sim = garrisoned();
    // Far from the hall, on the other side of the island.
    held(sim, 'cragback', 8_000, 21_500);
    expect(ofType(runTicks(sim, 5), 'garrisonSallied')).toEqual([]);
    stateOf(sim).structures[1]!.state = 'destroyed';
    expect(ofType(sim.step([]), 'garrisonSallied')).toMatchObject([{ structure: 2 }]);
    expect(defenders(sim)).toHaveLength(FILLS * KINDLING.squadSize);
  });

  it('they stand inside the rim, however many come out', () => {
    // A big hall at the eastern edge of the building ground, facing the rim.
    // Its squads fly, so nothing but the hall's own care keeps them over land.
    const data = dataWith({
      structures: { garrisonHall: { levels: [{ ...HALL.levels[0]!, garrisonCapacity: 75 }] } },
      units: { kindling: { layer: 'air', flyHeightMilli: 3000 } },
    });
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: 3,
          layout: [...HOME, hall(0, 35, 20)],
          garrison: [{ unitType: 'kindling', count: 15 }],
        },
      ),
      data,
    );
    held(sim, 'cragback', 36_500, 25_000);
    sim.step([]);
    const out = defenders(sim);
    expect(out).toHaveLength(15 * KINDLING.squadSize);
    const island = sim.world.islands[1]!;
    const rim = island.rimRadius / 65536;
    let atTheEdge = 0;
    for (const unit of out) {
      const dx = (unit.pos.x - island.centre.x) / 65536;
      const dy = (unit.pos.y - island.centre.y) / 65536;
      const fromCentre = Math.hypot(dx, dy);
      // They jostle one another for room, which moves them a hair.
      expect(fromCentre).toBeLessThan(rim);
      if (fromCentre > rim - 0.5) atTheEdge += 1;
    }
    // Some of them would have stood past it.
    expect(atTheEdge).toBeGreaterThan(0);
  });

  it('they stand clear of whatever is built in front of the door', () => {
    // A Quarry on the tiles (30, 20) to (32, 22), right where the squad gathers.
    const sim = garrisoned(1, 0, [at('quarry', 30, 20)]);
    held(sim, 'cragback', 27_500, 24_500);
    const [sallied] = ofType(sim.step([]), 'garrisonSallied');
    expect(sallied!.at.x).toBeGreaterThan(fixedFromMilli(30_000));
    expect(sallied!.at.x).toBeLessThan(fixedFromMilli(33_000));
    const out = defenders(sim);
    expect(out).toHaveLength(KINDLING.squadSize);
    const radius = fixedFromMilli(KINDLING.radiusMilli);
    for (const unit of out) {
      const inside =
        unit.pos.x > fixedFromMilli(30_000) - radius &&
        unit.pos.x < fixedFromMilli(33_000) + radius &&
        unit.pos.y > fixedFromMilli(20_000) - radius &&
        unit.pos.y < fixedFromMilli(23_000) + radius;
      expect(inside).toBe(false);
    }
  });

  it("the stronghold's own Paragon standing by does not call them out", () => {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: 3,
          layout: [...HOME, hall()],
          garrison: [{ unitType: 'kindling', count: 1 }],
          paragon: 'orrinVale',
        },
      ),
    );
    // It stands at home, well within reach of the hall.
    const paragon = paragonOf(sim, 1)!;
    const reach = fixedFromMilli(SALLY - 1000);
    expect(fixedFromMilli(26_000) - paragon.pos.x).toBeLessThan(reach);
    expect(fixedFromMilli(20_000) - paragon.pos.y).toBeLessThan(reach);
    expect(ofType(runTicks(sim, 20), 'garrisonSallied')).toEqual([]);
    expect(sim.world.players[1]!.garrison).toMatchObject([{ count: 1 }]);
  });

  it("the island's own trap and turret leave them alone", () => {
    // A Snapmine where the squads gather, and a Bolt Turret that reaches them.
    const sim = garrisoned(FILLS, 0, [at('snapmine', 30, 21), at('boltTurret', 30, 24)]);
    const raider = held(sim, 'cragback', HALL_X1 + SALLY - 200, HALL_Y);
    const mine = () => sim.world.structures[2]!;
    const turret = () => sim.world.structures[3]!;
    const ids = new Set<number>();
    for (let tick = 0; tick < 40; tick++) {
      sim.step([]);
      for (const unit of defenders(sim)) ids.add(unit.id);
      expect(turret().target === null || turret().target === raider.id).toBe(true);
    }
    expect(ids.size).toBe(FILLS * KINDLING.squadSize);
    expect(mine()).toMatchObject({ type: 'snapmine', state: 'active', hidden: true });
  });

  it('a squad fights at the level its own Warden has researched', () => {
    const first = KINDLING.levels[0]!;
    const second = {
      hp: first.hp + 25,
      damage: first.damage + 4,
      cost: first.cost,
      researchCost: { aether: 100 },
      researchMs: 10_000,
    };
    const data = dataWith({ units: { kindling: { levels: [first, second] } } });
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        {
          tier: 3,
          layout: [...HOME, hall()],
          garrison: [{ unitType: 'kindling', count: 1 }],
          research: [{ subject: 'kindling', level: 2 }],
        },
      ),
      data,
    );
    held(sim, 'cragback', HALL_X1 + 2_000, HALL_Y);
    sim.step([]);
    const out = defenders(sim);
    expect(out).toHaveLength(KINDLING.squadSize);
    for (const unit of out) expect(unit).toMatchObject({ level: 2, hp: second.hp });
  });
});

describe('when the raid is over', () => {
  it('whoever is left goes back in, as whole squads', () => {
    const sim = garrisoned(2);
    held(sim, 'cragback', HALL_X1 + 2_000, HALL_Y);
    sim.step([]);
    const state = stateOf(sim);
    const out = defenders(sim).map((unit) => unit.id);
    expect(out).toHaveLength(2 * KINDLING.squadSize);
    // Three of them fall. Seven are left: one whole squad, and two over.
    const fallen = new Set(out.slice(0, 3));
    state.units = state.units.filter((unit) => !fallen.has(unit.id));

    const events = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(events, 'raidEnded')).toHaveLength(1);
    const home = ofType(events, 'unitDied').filter((event) => out.includes(event.unit));
    expect(home.map((event) => event.unit)).toEqual(out.slice(3));
    expect(home.every((event) => event.cause === 'retreated')).toBe(true);
    expect(defenders(sim)).toEqual([]);
    expect(state.players[1]!.garrison).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, out: 0, spare: 2 },
    ]);
  });

  it('the ones left over join the survivors of the next raid', () => {
    const sim = garrisoned(1);
    const state = stateOf(sim);
    // Three wait inside from an earlier raid.
    state.players[1]!.garrison[0]!.spare = 3;
    held(sim, 'cragback', HALL_X1 + 2_000, HALL_Y);
    sim.step([]);
    const out = defenders(sim).map((unit) => unit.id);
    // Two of the five that came out are left, which with the three makes a squad.
    const fallen = new Set(out.slice(0, 3));
    state.units = state.units.filter((unit) => !fallen.has(unit.id));
    sim.step([from(0, { type: 'retreat' })]);
    expect(state.players[1]!.garrison).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, out: 0, spare: 0 },
    ]);
  });

  it('one that was thrown over the rim does not come back', () => {
    const sim = garrisoned(1);
    held(sim, 'cragback', HALL_X1 + 2_000, HALL_Y);
    sim.step([]);
    const state = stateOf(sim);
    const lost = state.units.find((unit) => unit.kind === 'defender')!;
    lost.state = 'falling';
    lost.goneTick = 100_000;
    const events = sim.step([from(0, { type: 'retreat' })]);
    const died = ofType(events, 'unitDied').filter((event) => event.owner === 1);
    expect(died.filter((event) => event.cause === 'fell').map((event) => event.unit)).toEqual([
      lost.id,
    ]);
    expect(died.filter((event) => event.cause === 'retreated')).toHaveLength(
      KINDLING.squadSize - 1,
    );
    expect(state.players[1]!.garrison).toEqual([
      { owner: 1, unitType: 'kindling', count: 0, out: 0, spare: KINDLING.squadSize - 1 },
    ]);
  });

  it('a hall that is taken away leaves its squads waiting for the next one', () => {
    const sim = createSim(
      matchOf(
        {
          tier: 3,
          layout: [...HOME, hall()],
          squads: [{ unitType: 'kindling', count: 1 }],
          garrison: [{ unitType: 'kindling', count: 1 }],
        },
        {},
      ),
    );
    sim.step([from(0, { type: 'removeStructure', structure: 2 })]);
    expect(sim.world.structures).toHaveLength(1);
    expect(sim.world.players[0]!.garrison).toMatchObject([{ unitType: 'kindling', count: 1 }]);
    expect(sim.check(from(0, garrison('kindling', 0)))).toBe('needsStructure');

    // With no hall to come out of, nobody comes out.
    const raided = garrisoned(1);
    const state = stateOf(raided);
    state.structures = state.structures.filter((structure) => structure.type !== 'garrisonHall');
    held(raided, 'cragback', HALL_X1 + 2_000, HALL_Y);
    expect(ofType(runTicks(raided, 10), 'garrisonSallied')).toEqual([]);
    expect(state.players[1]!.garrison).toMatchObject([{ count: 1 }]);

    // Nor out of a new hall that is still being built.
    const unfinished = garrisoned(1);
    stateOf(unfinished).structures[1]!.state = 'building';
    held(unfinished, 'cragback', HALL_X1 + 2_000, HALL_Y);
    expect(ofType(runTicks(unfinished, 10), 'garrisonSallied')).toEqual([]);
    expect(unfinished.world.players[1]!.garrison).toMatchObject([{ count: 1 }]);
  });

  it('the squads that went back into a hall in ruins stay in once the raid is over', () => {
    const sim = garrisoned(1);
    const state = stateOf(sim);
    held(sim, 'cragback', 8_000, 21_500);
    state.structures[1]!.state = 'destroyed';
    expect(ofType(sim.step([]), 'garrisonSallied')).toHaveLength(1);
    sim.step([from(0, { type: 'retreat' })]);
    expect(state.players[1]!.garrison).toMatchObject([{ count: 1, out: 0 }]);

    // The raid is over and the hall still lies in ruins. They wait.
    state.structures[1]!.state = 'destroyed';
    expect(ofType(runTicks(sim, 20), 'garrisonSallied')).toEqual([]);
    expect(defenders(sim)).toEqual([]);
    expect(state.players[1]!.garrison).toMatchObject([{ count: 1, out: 0 }]);
  });
});

describe('a partner in the hall', () => {
  it("comes out as the partner's own units and goes back in as theirs", () => {
    const seats = [
      { tier: 3, layout: [...HOME, hall()] },
      { tier: 3, layout: HOME, squads: [{ unitType: 'kindling', count: 1 }] },
      // The raider flies from a Sky Dock.
      {
        tier: 3,
        layout: [...HOME, at('skyDock', 26, 20)],
        squads: [{ unitType: 'kindling', count: 1 }],
      },
      { tier: 3, layout: HOME },
    ];
    const setup = matchOf(...seats);
    const sim = createSim({
      ...setup,
      mode: 'teams',
      players: setup.players.map((player, seat) => ({ ...player, team: seat < 2 ? 0 : 1 })),
    });
    sim.step([from(1, garrison('kindling', 0))]);
    // Seat 2 raids seat 0, and one of its units comes close to the hall.
    const state = stateOf(sim);
    state.match.phase = 'openWar';
    sim.step([from(2, { type: 'startRaid', target: 0 })]);
    const raid = state.raids[0]!;
    raid.phase = 'assault';
    raid.phaseEndsTick = state.tick + 1000;
    const raider = raiderIn(sim, 'cragback', HALL_X1 + 2_000, HALL_Y);
    raider.owner = 2;
    raider.island = 0;
    raider.stunnedUntilTick = 100_000;

    sim.step([]);
    const out = defenders(sim);
    expect(out).toHaveLength(KINDLING.squadSize);
    for (const unit of out) expect(unit).toMatchObject({ owner: 1, island: 0 });

    sim.step([from(2, { type: 'retreat' })]);
    expect(defenders(sim)).toEqual([]);
    expect(state.players[0]!.garrison).toEqual([
      { owner: 1, unitType: 'kindling', count: 1, out: 0, spare: 0 },
    ]);
    // It is still out of its own Warden's army.
    expect(state.players[1]!.armyUsed).toBe(0);
  });
});
