import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  type Scenario,
  skirmishScenario,
  teamScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { SKYSHIP_OUT } from './economy.ts';
import { buildBuildModel } from './model.ts';
import { NO_SQUAD_FOR_PARTNER } from './services.ts';
import { barelyBuiltLine, lootOnOffer, skyChartOf } from './sky-chart.ts';

const data = indexGameData(GAME_DATA);

/** A match with nobody watching, and a few ways to ask about its sky chart. */
function play(scenario: Scenario) {
  const session = new Session(
    { ...scenario, autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const check = (command: Command) => session.check(command);
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  return {
    session,
    player,
    check,
    chart: () => skyChartOf(session.sim.world, data, player(), check),
    /** Sends a command and runs the tick that takes it. */
    send(command: Command): void {
      session.send(command);
      session.skip(1);
    },
    /** Builds a War Hall, waits out the truce and trains one Kindling squad. */
    raiseAnArmy(): void {
      this.send({
        type: 'placeStructure',
        structureType: 'warHall',
        tile: { tx: 20, ty: 13 },
        facing: 0,
      });
      session.skip(OPEN_WAR_TICK);
      this.send({ type: 'trainSquad', unitType: 'kindling' });
      session.skip(100);
    },
  };
}

/**
 * The skirmish with more seats: the rival's stronghold again for each seat
 * after the second. `teams` gives every seat its team.
 */
function crowded(teams: readonly number[]): Scenario {
  const duel = skirmishScenario(1);
  const [first, second] = duel.setup.players;
  if (first === undefined || second === undefined) throw new Error('The skirmish has two seats.');
  return {
    ...duel,
    setup: {
      ...duel.setup,
      mode: 'freeForAll',
      players: teams.map((team, seat) => ({ ...(seat === 0 ? first : second), team })),
    },
    // Nobody moves but the player, so each test decides what happens.
    rivals: [],
  };
}

describe('the loot on offer', () => {
  it('is the share of the holdings that the game data gives, rounded down', () => {
    expect(lootOnOffer(data, { skystone: 1000, aether: 505, starshards: 19 })).toEqual({
      skystone: 200,
      aether: 101,
      starshards: 1,
    });
    expect(lootOnOffer(data, { skystone: 4, aether: 0, starshards: 9 })).toEqual({
      skystone: 0,
      aether: 0,
      starshards: 0,
    });
  });

  it('follows the data when a share changes', () => {
    const generous = indexGameData({
      ...GAME_DATA,
      rules: {
        ...GAME_DATA.rules,
        loot: { skystonePermille: 500, aetherPermille: 250, starshardsPermille: 1000 },
      },
    });
    expect(lootOnOffer(generous, { skystone: 1000, aether: 505, starshards: 19 })).toEqual({
      skystone: 500,
      aether: 126,
      starshards: 19,
    });
  });
});

describe('the sky chart', () => {
  it('shows the one rival of a skirmish, with what a raid there would take', () => {
    const match = play(skirmishScenario(1));
    const rival = match.session.sim.world.players[1];
    if (rival === undefined) throw new Error('The skirmish has no rival.');
    expect(match.chart()).toEqual({
      rivals: [
        {
          seat: 1,
          renown: 0,
          tier: rival.tier,
          shield: 0,
          loot: lootOnOffer(data, rival.resources),
          // Nine buildings of the 18 tier I allows: built up.
          renownSigils: 3,
          squads: 0,
          away: false,
          raidingYou: false,
          raidingPartner: false,
          launch: {
            target: 1,
            raiding: false,
            ready: false,
            blocked: 'Founding is a truce. Raids open in 3:00.',
            joins: false,
          },
        },
      ],
      partners: [],
    });
    // The rival of the skirmish has something worth taking.
    expect(match.chart()?.rivals[0]?.loot.skystone).toBeGreaterThan(0);
  });

  it('says when a rival is barely built, and how many Sigils earn Renown there', () => {
    const match = play(skirmishScenario(1));
    const world = match.session.sim.world;
    const player = world.players[0]!;
    /** The rival with only so many of its buildings. Walls and traps stay. */
    const withBuildings = (count: number) => {
      let kept = 0;
      const structures = world.structures.filter((structure) => {
        if (structure.owner !== 1) return true;
        const category = data.structure(structure.type)?.category;
        if (category === 'wall' || category === 'trap') return true;
        kept += 1;
        return kept <= count;
      });
      return skyChartOf({ ...world, structures }, data, player, match.check)?.rivals[0];
    };
    expect(withBuildings(4)?.renownSigils).toBe(1);
    expect(withBuildings(8)?.renownSigils).toBe(2);
    expect(withBuildings(9)?.renownSigils).toBe(3);
    expect(barelyBuiltLine(1)).toBe('Barely built: only 1 Sigil earns Renown there.');
    expect(barelyBuiltLine(2)).toBe('Barely built: only 2 Sigils earn Renown there.');
    expect(barelyBuiltLine(3)).toBeNull();
  });

  it('is left out where there is nobody to raid', () => {
    const builder = play(builderScenario(1, 1, EMPTY_LAYOUT));
    expect(builder.chart()).toBeNull();

    const extras = {
      piece: null,
      tab: 'defense' as const,
      power: null,
      heroPower: null,
      selected: null,
      canRemove: false,
      blueprint: null,
      bindings: defaultBindings(),
    };
    const model = buildBuildModel(builder.session.sim.world, data, builder.player(), {
      ...extras,
      sandbox: true,
      check: builder.check,
    });
    expect(model.chart).toBeNull();

    const match = play(skirmishScenario(1));
    const inMatch = buildBuildModel(match.session.sim.world, data, match.player(), {
      ...extras,
      sandbox: false,
      check: match.check,
    });
    expect(inMatch.chart?.rivals.map((rival) => rival.seat)).toEqual([1]);
  });

  it('says when a rival is out raiding, and when the raid is on you', () => {
    const match = play(skirmishScenario(1));
    // The rival of the skirmish trains a squad during the truce.
    match.session.skip(OPEN_WAR_TICK + 50);
    expect(match.chart()?.rivals[0]).toMatchObject({ squads: 1, away: false, raidingYou: false });
    // Its skyship comes five seconds into open war. The squad is aboard until it lands.
    match.session.skip(70);
    expect(match.chart()?.rivals[0]).toMatchObject({ squads: 1, away: true, raidingYou: true });
    match.session.skip(400);
    expect(match.chart()?.rivals[0]).toMatchObject({ squads: 0, away: true, raidingYou: true });
  });

  it('leads to the raid while the skyship is over a rival', () => {
    const match = play(skirmishScenario(1));
    match.raiseAnArmy();
    expect(match.chart()?.rivals[0]?.launch).toMatchObject({ ready: true, blocked: null });
    match.send({ type: 'startRaid', target: 1 });
    expect(match.chart()?.rivals[0]?.launch).toEqual({
      target: 1,
      raiding: true,
      ready: false,
      blocked: null,
      joins: false,
    });
  });

  it('shows the Aegis shield a raid leaves behind, and counts it down', () => {
    const match = play(skirmishScenario(1));
    match.raiseAnArmy();
    match.send({ type: 'startRaid', target: 1 });
    match.send({ type: 'retreat' });
    const shielded = match.chart()?.rivals[0];
    // A raid that earned nothing still leaves the shortest shield: twenty seconds.
    expect(shielded?.shield).toBe(20);
    // The skyship has to rest first, and that is what the button says.
    expect(shielded?.launch.blocked).toMatch(/^Your skyship is ready again in /);
    match.session.skip(200);
    expect(match.chart()?.rivals[0]?.shield).toBe(10);
    match.session.skip(200);
    expect(match.chart()?.rivals[0]?.shield).toBe(0);
  });

  it('names the shield when it is all that keeps the skyship home', () => {
    const match = play(skirmishScenario(1));
    const world = match.session.sim.world;
    const shielded = {
      ...world,
      players: world.players.map((seat) =>
        seat.id === 1 ? { ...seat, shieldEndsTick: world.tick + 900 } : seat,
      ),
    };
    const chart = skyChartOf(shielded, data, match.player(), () => 'targetShielded');
    expect(chart?.rivals[0]).toMatchObject({
      shield: 45,
      launch: {
        ready: false,
        blocked: 'That stronghold is behind its Aegis shield for 0:45.',
      },
    });
  });
});

describe('the sky chart of a match with more Wardens', () => {
  it('lists every rival in seat order', () => {
    const match = play(crowded([0, 1, 2, 3]));
    expect(match.chart()?.rivals.map((rival) => rival.seat)).toEqual([1, 2, 3]);
  });

  it('leaves a partner out', () => {
    const match = play(crowded([0, 1, 0, 1]));
    expect(match.chart()?.rivals.map((rival) => rival.seat)).toEqual([1, 3]);
  });

  it('lets the skyship go to any of them, and to one at a time', () => {
    const match = play(crowded([0, 1, 2, 3]));
    match.raiseAnArmy();
    expect(match.chart()?.rivals.map((rival) => rival.launch.ready)).toEqual([true, true, true]);

    match.send({ type: 'startRaid', target: 2 });
    expect(match.chart()?.rivals.map((rival) => rival.launch)).toEqual([
      { target: 1, raiding: false, ready: false, blocked: SKYSHIP_OUT, joins: false },
      { target: 2, raiding: true, ready: false, blocked: null, joins: false },
      { target: 3, raiding: false, ready: false, blocked: SKYSHIP_OUT, joins: false },
    ]);
    expect(match.session.sim.world.raids.map((raid) => raid.defender)).toEqual([2]);
  });
});

describe('the sky chart of a team match', () => {
  it('shows the partner apart from the rivals', () => {
    const match = play(teamScenario(1));
    const chart = match.chart();
    expect(chart?.rivals.map((rival) => rival.seat)).toEqual([2, 3]);
    // The partner of this match has a Garrison Hall from the start, and no siege unit.
    expect(chart?.partners).toMatchObject([
      {
        seat: 1,
        tier: 1,
        squads: 0,
        raiding: null,
        raidedBy: [],
        hall: {
          name: 'Garrison Hall',
          used: 0,
          capacity: 10,
          yours: 0,
          cards: [],
          note: NO_SQUAD_FOR_PARTNER,
        },
        siege: null,
        canLendWisp: false,
        lentWispHere: false,
        resourceAidCooldown: 0,
      },
    ]);
  });

  it('offers to join the raid a partner has under way', () => {
    const match = play(teamScenario(1));
    // The partner's skyship sets out five seconds into open war, for the first rival.
    match.raiseAnArmy();
    const chart = match.chart();
    expect(chart?.partners[0]).toMatchObject({ raiding: 2 });
    expect(chart?.rivals.map((rival) => rival.launch)).toEqual([
      { target: 2, raiding: false, ready: true, blocked: null, joins: true },
      { target: 3, raiding: false, ready: true, blocked: null, joins: false },
    ]);

    match.send({ type: 'startRaid', target: 2 });
    // One raid, flown by both: no second raid begins.
    const raids = match.session.sim.world.raids;
    expect(raids.map((raid) => raid.defender)).toEqual([2]);
    expect([...(raids[0]?.attackers ?? [])].sort()).toEqual([0, 1]);
    expect(match.chart()?.rivals[0]?.launch).toEqual({
      target: 2,
      raiding: true,
      ready: false,
      blocked: null,
      joins: false,
    });
  });

  it("offers the player's ready squads to the partner's Garrison Hall, and sends one in", () => {
    const match = play(teamScenario(1));
    match.raiseAnArmy();
    const hall = () => match.chart()?.partners[0]?.hall;
    expect(hall()).toEqual({
      name: 'Garrison Hall',
      used: 0,
      capacity: 10,
      yours: 0,
      cards: [
        {
          unitType: 'kindling',
          name: 'Kindling',
          capacity: 5,
          ready: 1,
          canSend: true,
          blocked: null,
        },
      ],
      note: null,
    });

    match.send({ type: 'garrisonSquad', unitType: 'kindling', host: 1 });
    // The squad left the player's army for the partner's hall.
    expect(match.player().squads.find((stock) => stock.unitType === 'kindling')?.count).toBe(0);
    expect(match.player().armyUsed).toBe(0);
    expect(hall()).toMatchObject({ used: 5, yours: 1, cards: [], note: NO_SQUAD_FOR_PARTNER });
    expect(match.session.sim.world.players[1]?.garrison).toEqual([
      expect.objectContaining({ owner: 0, unitType: 'kindling', count: 1 }),
    ]);
  });

  it('takes nothing into the hall while the partner is under raid, and says so once', () => {
    const match = play(teamScenario(1));
    match.raiseAnArmy();
    // The second rival's skyship is over the partner from 220 ticks into open war.
    match.session.skip(140);
    const hall = match.chart()?.partners[0]?.hall;
    const why = 'Nothing goes in while your partner is under raid.';
    expect(hall?.cards).toMatchObject([{ unitType: 'kindling', canSend: false, blocked: why }]);
    expect(hall?.note).toBe(why);
  });

  it('says when the hall has no room for a squad', () => {
    const match = play(teamScenario(1));
    match.raiseAnArmy();
    // As if the partner had filled the hall themselves.
    const world = match.session.sim.world;
    const full = {
      ...world,
      players: world.players.map((entry) =>
        entry.id === 1
          ? { ...entry, garrison: [{ owner: 1, unitType: 'kindling', count: 2 }] }
          : entry,
      ),
    };
    const chart = skyChartOf(full, data, match.player(), () => 'garrisonFull');
    expect(chart?.partners[0]?.hall).toMatchObject({
      used: 10,
      capacity: 10,
      yours: 0,
      note: "Your partner's Garrison Hall has no room for it.",
    });
  });

  it('shows no hall for a partner who has none', () => {
    const match = play(crowded([0, 1, 0, 1]));
    expect(match.chart()?.partners).toMatchObject([{ seat: 2, hall: null, siege: null }]);
  });

  it("offers a ride in the partner's siege unit, and not while it is out on a raid", () => {
    const match = play(teamScenario(1));
    match.raiseAnArmy();
    const world = match.session.sim.world;
    // As if the partner had a Siege Tortoise at home, with a squad of their own aboard.
    const withTortoise = (raid: number | null, aboard: number) => ({
      ...world,
      players: world.players.map((entry) =>
        entry.id === 1
          ? {
              ...entry,
              raid,
              squads: [{ unitType: 'siegeTortoise', count: 1 }],
              carried: [{ owner: 1, unitType: 'kindling', count: aboard }],
            }
          : entry,
      ),
    });
    const asked: Command[] = [];
    const siegeOn = (raid: number | null, aboard: number) =>
      skyChartOf(withTortoise(raid, aboard), data, match.player(), (command) => {
        asked.push(command);
        return null;
      })?.partners[0]?.siege;

    expect(siegeOn(null, 0)).toEqual({
      name: 'Siege Tortoise',
      aboard: [],
      cards: [{ unitType: 'kindling', name: 'Kindling', ready: 1, canSend: true, blocked: null }],
      note: null,
    });
    // The simulation is asked about the partner's siege unit, not the player's own.
    expect(asked).toContainEqual({ type: 'loadSquad', unitType: 'kindling', host: 1 });
    // One squad to a siege unit: with the partner's own aboard, nothing more is offered.
    expect(siegeOn(null, 1)).toMatchObject({
      aboard: [{ unitType: 'kindling', name: 'Kindling', count: 1 }],
      cards: [],
    });
    expect(siegeOn(7, 0)).toMatchObject({
      cards: [],
      note: 'It is out on a raid with your partner.',
    });
  });

  it('says who raids the partner, and which rival is over the partner', () => {
    const match = play(teamScenario(1));
    // By now the first rival is over the player and the second over the partner.
    match.session.skip(OPEN_WAR_TICK + 240);
    const chart = match.chart();
    expect(chart?.partners[0]).toMatchObject({ raiding: 2, raidedBy: [3] });
    expect(
      chart?.rivals.map((rival) => [rival.seat, rival.raidingYou, rival.raidingPartner]),
    ).toEqual([
      [2, true, false],
      [3, false, true],
    ]);
  });
});
