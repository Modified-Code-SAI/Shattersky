/**
 * The Invocation Forge: preparing Invocations, and how many a Warden may carry.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  ticksFromMs,
  type Command,
  type ResourcesView,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import { at, duel, from, matchOf, ofType, runTicks, spot, stateOf } from './testing.ts';

const FORGE = GAME_DATA.structures.find((def) => def.id === 'invocationForge')!;
const STARSTRIKE = GAME_DATA.invocations.find((def) => def.id === 'starstrike')!;
const MENDING_LIGHT = GAME_DATA.invocations.find((def) => def.id === 'mendingLight')!;
const STRIKE_TICKS = ticksFromMs(STARSTRIKE.prepareMs);
const LIGHT_TICKS = ticksFromMs(MENDING_LIGHT.prepareMs);
const slotsAt = (level: number): number => FORGE.levels[level - 1]!.invocationSlots!;

const HOME = [at('starheart', 20, 20)];
const RICH: ResourcesView = { skystone: 0, aether: 2000, starshards: 0 };
const prepare = (invocation: string): Command => ({ type: 'prepareInvocation', invocation });

/** A Forge at a level, on tile (26, 20). */
function forge(level = 1): StructureSetup {
  return { type: 'invocationForge', tile: { tx: 26, ty: 20 }, facing: 0, level };
}

/** A match in which seat 0 has a Forge (id 2) at a level, at the tier that level needs. */
function forged(level = 1, resources: ResourcesView = RICH): Simulation {
  const tier = Math.max(FORGE.unlockTier, level);
  return createSim(matchOf({ tier, resources, layout: [...HOME, forge(level)] }, { layout: HOME }));
}

describe('preparing an Invocation', () => {
  it('needs the tier that unlocks it, and a Forge that stands and works', () => {
    const early = createSim(matchOf({ resources: RICH, layout: HOME }, {}));
    expect(early.check(from(0, prepare('starstrike')))).toBe('locked');
    const bare = createSim(matchOf({ tier: 2, resources: RICH, layout: HOME }, {}));
    expect(bare.check(from(0, prepare('starstrike')))).toBe('needsStructure');

    const sim = forged();
    expect(sim.check(from(0, prepare('starstrike')))).toBeNull();
    expect(sim.check(from(0, prepare('nothing')))).toBe('unknownType');
    expect(sim.check(from(0, { type: 'prepareInvocation', invocation: 7 } as never))).toBe(
      'malformed',
    );
    // A Forge that a Wisp is still building prepares nothing.
    stateOf(sim).structures[1]!.state = 'building';
    expect(sim.check(from(0, prepare('starstrike')))).toBe('needsStructure');
  });

  it('is paid for at once and takes its time, one after another', () => {
    const sim = forged();
    const player = () => sim.world.players[0]!;
    sim.step([from(0, prepare('starstrike')), from(0, prepare('mendingLight'))]);
    expect(player().resources.aether).toBe(
      RICH.aether - (STARSTRIKE.cost.aether ?? 0) - (MENDING_LIGHT.cost.aether ?? 0),
    );
    // The first has had one tick of work already.
    expect(player().preparing).toEqual([
      { invocation: 'starstrike', ticksLeft: STRIKE_TICKS - 1 },
      { invocation: 'mendingLight', ticksLeft: LIGHT_TICKS },
    ]);
    expect(player().invocations).toEqual([]);

    const first = runTicks(sim, STRIKE_TICKS - 1);
    expect(ofType(first, 'invocationPrepared')).toEqual([
      { tick: STRIKE_TICKS, type: 'invocationPrepared', player: 0, invocation: 'starstrike' },
    ]);
    expect(player().invocations).toEqual([{ invocation: 'starstrike', count: 1 }]);
    expect(player().preparing).toEqual([{ invocation: 'mendingLight', ticksLeft: LIGHT_TICKS }]);

    const second = runTicks(sim, LIGHT_TICKS);
    expect(ofType(second, 'invocationPrepared')).toMatchObject([
      { tick: STRIKE_TICKS + LIGHT_TICKS, invocation: 'mendingLight' },
    ]);
    expect(player().invocations).toEqual([
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ]);
    expect(player().preparing).toEqual([]);
  });

  it('is refused when it cannot be paid for', () => {
    const cost = STARSTRIKE.cost.aether ?? 0;
    const sim = forged(1, { skystone: 0, aether: cost - 1, starshards: 0 });
    expect(sim.check(from(0, prepare('starstrike')))).toBe('notEnoughResources');
    stateOf(sim).players[0]!.resources.aether = cost;
    expect(sim.check(from(0, prepare('starstrike')))).toBeNull();
  });

  it('waits while the Forge lies in ruins or is being upgraded', () => {
    const sim = forged();
    const structure = stateOf(sim).structures[1]!;
    sim.step([from(0, prepare('starstrike'))]);
    structure.state = 'destroyed';
    runTicks(sim, STRIKE_TICKS);
    expect(sim.world.players[0]!.preparing).toEqual([
      { invocation: 'starstrike', ticksLeft: STRIKE_TICKS - 1 },
    ]);
    structure.state = 'upgrading';
    runTicks(sim, 10);
    expect(sim.world.players[0]!.invocations).toEqual([]);

    structure.state = 'active';
    const events = runTicks(sim, STRIKE_TICKS - 1);
    expect(ofType(events, 'invocationPrepared')).toHaveLength(1);
  });
});

describe('how many a Warden carries', () => {
  it('is set by the level of the Forge, and the queue counts', () => {
    expect([1, 2, 3, 4, 5].map(slotsAt)).toEqual([2, 2, 3, 4, 5]);
    for (const level of [1, 3, 5]) {
      const sim = forged(level);
      const slots = slotsAt(level);
      for (let i = 0; i < slots; i++) sim.step([from(0, prepare('mendingLight'))]);
      expect(sim.world.players[0]!.preparing).toHaveLength(slots);
      expect(sim.check(from(0, prepare('starstrike')))).toBe('invocationsFull');

      // Prepared ones count just the same.
      runTicks(sim, slots * LIGHT_TICKS);
      expect(sim.world.players[0]!.invocations).toEqual([
        { invocation: 'mendingLight', count: slots },
      ]);
      expect(sim.check(from(0, prepare('starstrike')))).toBe('invocationsFull');
    }
  });

  it('frees a place when one is cast', () => {
    const layout = [...HOME, forge()];
    const invocations = [{ invocation: 'starstrike', count: slotsAt(1) }];
    const setup = matchOf({ tier: 2, resources: RICH, layout, invocations }, { layout: HOME });
    const sim = createSim({ ...setup, openingRaids: [{ attacker: 0, defender: 1 }] });
    expect(sim.check(from(0, prepare('mendingLight')))).toBe('invocationsFull');
    sim.step([
      from(0, {
        type: 'castInvocation',
        invocation: 'starstrike',
        at: spot(30_000, 30_000),
        direction: null,
      }),
    ]);
    expect(sim.check(from(0, prepare('mendingLight')))).toBeNull();
  });
});

describe('outside a match', () => {
  it('preparing is free, done at once and needs no Forge', () => {
    const sim = createSim(duel({ tier: 2 }, { layout: HOME }));
    const events = sim.step([from(0, prepare('starstrike'))]);
    expect(ofType(events, 'invocationPrepared')).toEqual([
      { tick: 1, type: 'invocationPrepared', player: 0, invocation: 'starstrike' },
    ]);
    expect(sim.world.players[0]).toMatchObject({
      invocations: [{ invocation: 'starstrike', count: 1 }],
      preparing: [],
      resources: { skystone: 0, aether: 0, starshards: 0 },
    });
  });

  it('a Warden carries what a Forge of their tier would allow', () => {
    for (const tier of [2, 4]) {
      const sim = createSim(duel({ tier }, { layout: HOME }));
      for (let i = 0; i < slotsAt(tier); i++) sim.step([from(0, prepare('starstrike'))]);
      expect(sim.world.players[0]!.invocations).toEqual([
        { invocation: 'starstrike', count: slotsAt(tier) },
      ]);
      expect(sim.check(from(0, prepare('starstrike')))).toBe('invocationsFull');
    }
    // Below the tier of the Forge there is nothing to carry them in.
    const early = createSim(duel({ tier: 1 }, { layout: HOME }));
    expect(early.check(from(0, prepare('starstrike')))).toBe('locked');
  });
});
