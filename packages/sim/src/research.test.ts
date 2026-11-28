/**
 * The Research Spire: researching the next level of a unit type or an
 * Invocation, and what a level changes.
 *
 * The game data may not hold higher levels yet, so these tests add their own:
 * three levels of the Kindling, and two upgrades of each Invocation.
 */
import { GAME_DATA, type GameData, type UnitLevel } from '@shattersky/data';
import {
  ticksFromMs,
  type Command,
  type ResourcesView,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import {
  at,
  dataWith,
  duel,
  from,
  land,
  matchOf,
  ofType,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';

const KINDLING = GAME_DATA.units.find((def) => def.id === 'kindling')!;
const STARSTRIKE = GAME_DATA.invocations.find((def) => def.id === 'starstrike')!;
const MENDING_LIGHT = GAME_DATA.invocations.find((def) => def.id === 'mendingLight')!;
const GLINTSHOT = GAME_DATA.units.find((def) => def.id === 'glintshot')!;

const FIRST = KINDLING.levels[0]!;
const SECOND: UnitLevel = {
  hp: FIRST.hp + 25,
  damage: FIRST.damage + 4,
  cost: { aether: (FIRST.cost.aether ?? 0) + 15 },
  researchCost: { aether: 120, starshards: 1 },
  researchMs: 20_000,
};
const THIRD: UnitLevel = {
  hp: FIRST.hp + 50,
  damage: FIRST.damage + 8,
  cost: { aether: (FIRST.cost.aether ?? 0) + 30 },
  researchCost: { aether: 240 },
  researchMs: 30_000,
};
const STRIKE_2 = {
  params: { damage: STARSTRIKE.params.damage! + 100 },
  researchCost: { aether: 150 },
  researchMs: 15_000,
};
const LIGHT_2 = {
  params: {},
  radiusMilli: MENDING_LIGHT.radiusMilli! + 1000,
  durationMs: MENDING_LIGHT.durationMs! + 2000,
  researchCost: { aether: 150 },
  researchMs: 15_000,
};
/** The game data with levels to research: three of the Kindling, and only one of the Glintshot. */
const DATA: GameData = dataWith({
  units: {
    kindling: { levels: [FIRST, SECOND, THIRD] },
    glintshot: { levels: [GLINTSHOT.levels[0]!] },
  },
  invocations: { starstrike: { upgrades: [STRIKE_2] }, mendingLight: { upgrades: [LIGHT_2] } },
});
const SECOND_TICKS = ticksFromMs(SECOND.researchMs!);

const HOME = [at('starheart', 20, 20)];
const SPIRE: StructureSetup = at('researchSpire', 26, 20);
const RICH: ResourcesView = { skystone: 0, aether: 1000, starshards: 10 };
const research = (subject: string): Command => ({ type: 'startResearch', subject });

/** A match in which seat 0 has a Research Spire (id 2), at a tier. */
function withSpire(tier = 2, resources: ResourcesView = RICH): Simulation {
  return createSim(matchOf({ tier, resources, layout: [...HOME, SPIRE] }, { layout: HOME }), DATA);
}

describe('starting research', () => {
  it('needs a Spire that works, a subject the tier unlocks, and a level to reach', () => {
    const sim = withSpire();
    expect(sim.check(from(0, research('kindling')))).toBeNull();
    expect(sim.check(from(0, research('starstrike')))).toBeNull();
    expect(sim.check(from(0, { type: 'startResearch', subject: 7 } as never))).toBe('malformed');
    expect(sim.check(from(0, research('nothing')))).toBe('unknownType');
    // This data has only one level of the Glintshot.
    expect(sim.check(from(0, research('glintshot')))).toBe('limitReached');
    // Seat 1 has no Spire.
    expect(sim.check(from(1, research('kindling')))).toBe('needsStructure');

    // A Spire that is being built or upgraded, or lies in ruins, researches nothing.
    const spire = stateOf(sim).structures[1]!;
    for (const state of ['building', 'upgrading', 'destroyed'] as const) {
      spire.state = state;
      expect(sim.check(from(0, research('kindling')))).toBe('needsStructure');
    }
  });

  it('is refused for a subject or a level above the tier', () => {
    const early = createSim(matchOf({ resources: RICH, layout: HOME }, {}), DATA);
    // An Invocation of tier II, asked for at tier I.
    expect(early.check(from(0, research('starstrike')))).toBe('locked');

    // Levels run from 1 to the tier: at tier II a Kindling stops at level 2.
    const sim = createSim(
      matchOf(
        {
          tier: 2,
          resources: RICH,
          layout: [...HOME, SPIRE],
          research: [{ subject: 'kindling', level: 2 }],
        },
        {},
      ),
      DATA,
    );
    expect(sim.check(from(0, research('kindling')))).toBe('locked');
    stateOf(sim).players[0]!.tier = 3;
    expect(sim.check(from(0, research('kindling')))).toBeNull();
    // And never past the last level the game data has.
    stateOf(sim).players[0]!.research[0]!.level = 3;
    stateOf(sim).players[0]!.tier = 5;
    expect(sim.check(from(0, research('kindling')))).toBe('limitReached');
  });

  it('is paid for at once and takes its time, one thing at a time', () => {
    const sim = withSpire();
    const player = () => sim.world.players[0]!;
    sim.step([from(0, research('kindling'))]);
    expect(player().resources).toEqual({
      skystone: 0,
      aether: RICH.aether - SECOND.researchCost!.aether!,
      starshards: RICH.starshards - SECOND.researchCost!.starshards!,
    });
    // It has had one tick of work already.
    expect(player().researching).toEqual({
      subject: 'kindling',
      level: 2,
      ticksLeft: SECOND_TICKS - 1,
    });
    expect(player().research).toEqual([]);
    expect(sim.check(from(0, research('starstrike')))).toBe('alreadyResearching');
    expect(sim.check(from(0, research('kindling')))).toBe('alreadyResearching');

    const events = runTicks(sim, SECOND_TICKS - 1);
    expect(ofType(events, 'researchCompleted')).toEqual([
      { tick: SECOND_TICKS, type: 'researchCompleted', player: 0, subject: 'kindling', level: 2 },
    ]);
    expect(player().research).toEqual([{ subject: 'kindling', level: 2 }]);
    expect(player().researching).toBeNull();
    // The Spire is free for the next thing.
    expect(sim.check(from(0, research('starstrike')))).toBeNull();
  });

  it('is refused when it cannot be paid for', () => {
    const cost = SECOND.researchCost!.aether!;
    const sim = withSpire(2, { skystone: 0, aether: cost - 1, starshards: 10 });
    expect(sim.check(from(0, research('kindling')))).toBe('notEnoughResources');
    stateOf(sim).players[0]!.resources.aether = cost;
    expect(sim.check(from(0, research('kindling')))).toBeNull();
  });

  it('waits while the Spire lies in ruins or is being upgraded', () => {
    const sim = withSpire();
    const spire = stateOf(sim).structures[1]!;
    sim.step([from(0, research('kindling'))]);
    spire.state = 'destroyed';
    runTicks(sim, SECOND_TICKS);
    expect(sim.world.players[0]!.researching).toMatchObject({ ticksLeft: SECOND_TICKS - 1 });
    spire.state = 'upgrading';
    runTicks(sim, 10);
    expect(sim.world.players[0]!.research).toEqual([]);

    spire.state = 'active';
    const events = runTicks(sim, SECOND_TICKS - 1);
    expect(ofType(events, 'researchCompleted')).toHaveLength(1);
  });

  it('goes on to the next level, each at its own price', () => {
    const sim = withSpire(3);
    sim.step([from(0, research('kindling'))]);
    runTicks(sim, SECOND_TICKS);
    const before = sim.world.players[0]!.resources.aether;
    sim.step([from(0, research('kindling'))]);
    expect(sim.world.players[0]!.resources.aether).toBe(before - THIRD.researchCost!.aether!);
    const events = runTicks(sim, ticksFromMs(THIRD.researchMs!));
    expect(ofType(events, 'researchCompleted')).toMatchObject([{ subject: 'kindling', level: 3 }]);
    expect(sim.world.players[0]!.research).toEqual([{ subject: 'kindling', level: 3 }]);
  });
});

describe('what a level changes', () => {
  it('a new squad costs what its level costs', () => {
    const levelled = [{ subject: 'kindling', level: 2 }];
    const layout = [...HOME, at('warHall', 26, 20), at('musterField', 14, 20)];
    const sim = createSim(
      matchOf({ tier: 2, resources: RICH, layout, research: levelled }, { layout: HOME }),
      DATA,
    );
    sim.step([from(0, { type: 'trainSquad', unitType: 'kindling' })]);
    expect(sim.world.players[0]!.resources.aether).toBe(RICH.aether - SECOND.cost.aether!);
    // Too little for the second level, though enough for the first.
    stateOf(sim).players[0]!.resources.aether = SECOND.cost.aether! - 1;
    expect(sim.check(from(0, { type: 'trainSquad', unitType: 'kindling' }))).toBe(
      'notEnoughResources',
    );
  });

  it('a squad lands at the level its Warden has researched, and hits as hard', () => {
    const sim = createSim(
      duel(
        {
          tier: 3,
          squads: [{ unitType: 'kindling', count: 1 }],
          research: [{ subject: 'kindling', level: 3 }],
        },
        { layout: [at('quarry', 20, 20)] },
      ),
      DATA,
    );
    sim.step([from(0, land('kindling', 22_500, 3_000, 1))]);
    const events = runTicks(sim, 400);
    const squad = ofType(events, 'squadLanded')[0]!.units;
    expect(squad).toHaveLength(KINDLING.squadSize);
    const blows = ofType(events, 'structureDamaged').filter(
      (event) => event.source !== null && squad.includes(event.source),
    );
    expect(blows.length).toBeGreaterThan(0);
    expect(new Set(blows.map((event) => event.amount))).toEqual(new Set([THIRD.damage]));
    for (const unit of sim.world.units) {
      expect(unit).toMatchObject({ type: 'kindling', level: 3, maxHp: THIRD.hp });
    }
  });

  it('an Invocation is cast at its level', () => {
    const cast = (invocation: string, x: number, y: number): Command => ({
      type: 'castInvocation',
      invocation,
      at: spot(x, y),
      direction: null,
    });
    const stronghold = { layout: [at('starheart', 20, 20)] };
    const stock = [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ];
    for (const level of [1, 2]) {
      const levelled =
        level === 1
          ? []
          : [
              { subject: 'starstrike', level },
              { subject: 'mendingLight', level },
            ];
      const sim = createSim(
        duel(
          {
            tier: 2,
            squads: [{ unitType: 'kindling', count: 1 }],
            invocations: stock,
            research: levelled,
          },
          stronghold,
        ),
        DATA,
      );
      const events = [
        ...sim.step([
          from(0, cast('starstrike', 22_000, 22_000)),
          from(0, cast('mendingLight', 10_000, 10_000)),
        ]),
      ];
      const [zone] = sim.world.zones;
      const light = level === 1 ? MENDING_LIGHT : { ...MENDING_LIGHT, ...LIGHT_2 };
      expect(zone!.endTick - zone!.startTick).toBe(ticksFromMs(light.durationMs!));
      expect(zone!.radius).toBe(spot(light.radiusMilli!, 0).x);

      events.push(...runTicks(sim, ticksFromMs(STARSTRIKE.params.fallMs!) + 1));
      const damage = level === 1 ? STARSTRIKE.params.damage! : STRIKE_2.params.damage;
      expect(ofType(events, 'structureDamaged').map((event) => event.amount)).toEqual([damage]);
    }
  });
});

describe('outside a match', () => {
  it('research is free, done at once and needs no Spire', () => {
    const sim = createSim(duel({ tier: 2 }, { layout: HOME }), DATA);
    const events = sim.step([from(0, research('kindling'))]);
    expect(ofType(events, 'researchCompleted')).toEqual([
      { tick: 1, type: 'researchCompleted', player: 0, subject: 'kindling', level: 2 },
    ]);
    expect(sim.world.players[0]).toMatchObject({
      research: [{ subject: 'kindling', level: 2 }],
      researching: null,
      resources: { skystone: 0, aether: 0, starshards: 0 },
    });
    // Still no higher than the tier.
    expect(sim.check(from(0, research('kindling')))).toBe('locked');
  });
});

describe('research in a setup', () => {
  it('must name something that can be researched, at a level it can have', () => {
    const start = (tier: number, subject: string, level: number): Simulation =>
      createSim(matchOf({ tier, layout: HOME, research: [{ subject, level }] }, {}), DATA);
    expect(start(3, 'kindling', 3).world.players[0]!.research).toEqual([
      { subject: 'kindling', level: 3 },
    ]);
    expect(start(2, 'starstrike', 2).world.players[0]!.research).toHaveLength(1);
    expect(() => start(3, 'quarry', 2)).toThrow(/no unit or Invocation/);
    expect(() => start(3, 'kindling', 1)).toThrow(/level 1/);
    expect(() => start(5, 'kindling', 4)).toThrow(/level 4/);
    expect(() => start(5, 'starstrike', 3)).toThrow(/level 3/);
    expect(() => start(2, 'kindling', 3)).toThrow(/above its tier 2/);
    expect(() =>
      createSim(
        matchOf(
          {
            tier: 3,
            layout: HOME,
            research: [
              { subject: 'kindling', level: 2 },
              { subject: 'kindling', level: 3 },
            ],
          },
          {},
        ),
        DATA,
      ),
    ).toThrow(/twice/);
  });
});
