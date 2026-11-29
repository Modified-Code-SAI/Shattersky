/**
 * Modes and shot costs: the Aether Repeater, which its Warden switches
 * between a long reach on the ground and a shorter one that takes in the air
 * too, and which burns Aether for every shot.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  ticksFromMs,
  type Command,
  type MatchSetup,
  type ResourcesView,
  type SimEvent,
  type Simulation,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import {
  at,
  dataWith,
  duel,
  from,
  NOTHING,
  ofType,
  raiderIn,
  runTicks,
  stateOf,
} from './testing.ts';

const REPEATER = GAME_DATA.structures.find((def) => def.id === 'aetherRepeater')!;
const [LONG, SKY] = REPEATER.modes!;
const GROUND = REPEATER.weapon!;
const BOTH = SKY!.weapon!;
const SHOT = REPEATER.shotCost!.aether!;
const COOLDOWN = ticksFromMs(GROUND.cooldownMs);
const DAMAGE = REPEATER.levels[0]!.damage!;

/** The Repeater stands on the tiles (20, 20) to (22, 22). Its east side is at x = 23. */
const REPEATER_AT = at('aetherRepeater', 20, 20);
const HOME = [at('starheart', 20, 10), REPEATER_AT];
/** 10 tiles east of its side: in its long reach, and out of its shorter one. */
const FAR = 33_000;
/** 3 tiles east of its side: in either. */
const NEAR = 26_000;
const ROW = 21_500;

const AETHER = (aether: number): ResourcesView => ({ ...NOTHING, aether });

/**
 * Seat 1's stronghold at Ascension IV, under raid by seat 0 from the first
 * tick. Seat 0 has squads it has not sent, so the raid goes on whatever the
 * raiders in the tests do.
 */
function raided(options: { mode?: string; economy?: boolean; aether?: number } = {}): {
  sim: Simulation;
  repeater: SimStructure;
} {
  const layout = [
    at('starheart', 20, 10),
    { ...REPEATER_AT, ...(options.mode === undefined ? {} : { mode: options.mode }) },
  ];
  const setup = duel(
    { squads: [{ unitType: 'kindling', count: 3 }] },
    { tier: 4, layout, resources: AETHER(options.aether ?? 0) },
  );
  const sim = createSim(options.economy === true ? { ...setup, mode: 'duel' } : setup);
  const repeater = stateOf(sim).structures.find((entry) => entry.type === 'aetherRepeater')!;
  return { sim, repeater };
}

/** Seat 1's stronghold, with nobody raiding it. */
function athome(): Simulation {
  return createSim({ ...duel({}, { tier: 4, layout: HOME }), openingRaids: [] });
}

/** A raider held where it is put, so that only the Repeater does anything to it. */
function held(sim: Simulation, type: string, x: number): SimUnit {
  const unit = raiderIn(sim, type, x, ROW);
  unit.stunnedUntilTick = 100_000;
  // Too tough to fall in a test.
  unit.hp = 100_000;
  unit.maxHp = 100_000;
  return unit;
}

/** The blows the Repeater landed on a unit. */
function blowsOn(events: readonly SimEvent[], unit: SimUnit, repeater: SimStructure) {
  return ofType(events, 'unitDamaged').filter(
    (event) => event.unit === unit.id && event.source === repeater.id,
  );
}

const switchTo = (mode: string, structure = 2): Command => ({
  type: 'setStructureMode',
  structure,
  mode,
});

describe('the Aether Repeater', () => {
  it('is a defense of Ascension IV that fights far along the ground, or nearer and at flyers too', () => {
    expect(REPEATER).toMatchObject({
      category: 'defense',
      unlockTier: 4,
      footprint: { w: 3, h: 3 },
      hiddenFromRaiders: false,
    });
    expect(REPEATER.maxCount.slice(0, 3)).toEqual([0, 0, 0]);
    expect(GROUND.hits).toBe('ground');
    expect(REPEATER.modes!.map((mode) => mode.id)).toEqual(['longReach', 'skyAndGround']);
    expect(LONG!.weapon).toBeUndefined();
    expect(BOTH.hits).toBe('both');
    expect(BOTH.rangeMilli).toBeLessThan(GROUND.rangeMilli);
    expect(REPEATER.shotCost).toEqual({ aether: SHOT });
    expect(SHOT).toBeGreaterThan(0);
  });

  it('starts in its first mode, and nothing without modes has one', () => {
    const sim = athome();
    expect(sim.world.structures.map((entry) => [entry.type, entry.mode])).toEqual([
      ['starheart', null],
      ['aetherRepeater', 'longReach'],
    ]);
  });

  it('starts in the mode its blueprint names, and a mode it does not have is no blueprint at all', () => {
    const { sim } = raided({ mode: 'skyAndGround' });
    expect(sim.world.structures[1]!.mode).toBe('skyAndGround');
    expect(() => raided({ mode: 'split' })).toThrow(/aetherRepeater at \(20, 20\) in a mode/);
    const quarry = { ...at('quarry', 28, 20), mode: 'longReach' };
    expect(() => createSim(duel({}, { tier: 4, layout: [...HOME, quarry] }))).toThrow(
      /quarry at \(28, 20\) in a mode/,
    );
  });

  it('is switched by its Warden at once, and stays switched', () => {
    const sim = athome();
    const events = sim.step([from(1, switchTo('skyAndGround'))]);
    expect(ofType(events, 'structureModeSet')).toEqual([
      {
        tick: 1,
        type: 'structureModeSet',
        structure: 2,
        structureType: 'aetherRepeater',
        owner: 1,
        island: 1,
        mode: 'skyAndGround',
      },
    ]);
    expect(sim.world.structures[1]!.mode).toBe('skyAndGround');
    runTicks(sim, 100);
    expect(sim.world.structures[1]!.mode).toBe('skyAndGround');
    // Back again, and once more to the mode it is in, which does nothing.
    const back = sim.step([from(1, switchTo('longReach'))]);
    expect(ofType(back, 'structureModeSet')).toMatchObject([{ mode: 'longReach' }]);
    const again = sim.step([from(1, switchTo('longReach'))]);
    expect(ofType(again, 'structureModeSet')).toEqual([]);
    expect(ofType(again, 'commandRejected')).toEqual([]);
    expect(sim.world.structures[1]!.mode).toBe('longReach');
  });

  it('cannot be switched by anyone else, to a mode it does not have, or under raid', () => {
    const sim = athome();
    expect(sim.check(from(1, switchTo('skyAndGround')))).toBeNull();
    expect(sim.check(from(0, switchTo('skyAndGround')))).toBe('notYours');
    expect(sim.check(from(1, switchTo('split')))).toBe('unknownType');
    // The Starheart has no modes at all.
    expect(sim.check(from(1, switchTo('longReach', 1)))).toBe('unknownType');
    expect(sim.check(from(1, switchTo('longReach', 99)))).toBe('unknownTarget');
    const bad = [
      { type: 'setStructureMode', structure: 2.5, mode: 'longReach' },
      { type: 'setStructureMode', structure: '2', mode: 'longReach' },
      { type: 'setStructureMode', structure: 2, mode: 7 },
      { type: 'setStructureMode', structure: 2, mode: null },
    ];
    for (const command of bad) {
      expect(sim.check(from(1, command as unknown as Command)), JSON.stringify(command)).toBe(
        'malformed',
      );
    }
    const { sim: underRaid } = raided();
    expect(underRaid.check(from(1, switchTo('skyAndGround')))).toBe('underRaid');
  });

  it('reaches far along the ground in its first mode, and lets flyers be', () => {
    const { sim, repeater } = raided();
    const far = held(sim, 'cragback', FAR);
    const flyer = held(sim, 'thunderManta', NEAR);
    const events = runTicks(sim, 4 * COOLDOWN);
    expect(blowsOn(events, far, repeater).length).toBeGreaterThanOrEqual(3);
    expect(blowsOn(events, far, repeater).every((blow) => blow.amount === DAMAGE)).toBe(true);
    expect(blowsOn(events, flyer, repeater)).toEqual([]);
  });

  it('strikes flyers in its other mode, at a shorter reach', () => {
    const { sim, repeater } = raided({ mode: 'skyAndGround' });
    const far = held(sim, 'cragback', FAR);
    const flyer = held(sim, 'thunderManta', NEAR);
    const events = runTicks(sim, 4 * COOLDOWN);
    expect(blowsOn(events, flyer, repeater).length).toBeGreaterThanOrEqual(3);
    expect(blowsOn(events, flyer, repeater).every((blow) => blow.amount === DAMAGE)).toBe(true);
    expect(blowsOn(events, far, repeater)).toEqual([]);
  });

  it('burns Aether for every shot, holds its fire when the store runs dry, and fires again when there is enough', () => {
    const { sim, repeater } = raided({ economy: true, aether: 3 * SHOT });
    const raider = held(sim, 'cragback', NEAR);
    const store = () => sim.world.players[1]!.resources.aether;
    const started = (events: readonly SimEvent[]) =>
      ofType(events, 'structureWindup').filter((event) => event.structure === repeater.id);
    // The first shot is paid for as it starts.
    const first = sim.step([]);
    expect(started(first)).toHaveLength(1);
    expect(store()).toBe(2 * SHOT);
    const events = [...first, ...runTicks(sim, 6 * COOLDOWN)];
    // Three shots in all, then nothing: it aims at nothing while it cannot pay.
    expect(started(events)).toHaveLength(3);
    expect(ofType(events, 'projectileFired')).toHaveLength(3);
    expect(store()).toBe(0);
    expect(repeater.target).toBeNull();
    // With one less than a shot costs it still waits.
    stateOf(sim).players[1]!.resources.aether = SHOT - 1;
    expect(started(runTicks(sim, 2 * COOLDOWN))).toEqual([]);
    expect(store()).toBe(SHOT - 1);
    stateOf(sim).players[1]!.resources.aether = SHOT;
    expect(started(sim.step([]))).toMatchObject([{ target: raider.id }]);
    expect(repeater.target).toBe(raider.id);
    expect(store()).toBe(0);
  });

  it('fires for nothing where nothing is paid for', () => {
    const { sim } = raided({ aether: 0 });
    held(sim, 'cragback', NEAR);
    const events = runTicks(sim, 3 * COOLDOWN);
    expect(ofType(events, 'projectileFired').length).toBeGreaterThanOrEqual(3);
    expect(sim.world.players[1]!.resources.aether).toBe(0);
  });

  it('is alone in paying: other defenses fire for nothing', () => {
    const setup: MatchSetup = {
      ...duel(
        { squads: [{ unitType: 'kindling', count: 3 }] },
        {
          tier: 4,
          layout: [at('starheart', 20, 10), at('boltTurret', 20, 20)],
          resources: AETHER(50),
        },
      ),
      mode: 'duel',
    };
    const sim = createSim(setup);
    held(sim, 'cragback', 24_000);
    const events = runTicks(sim, 40);
    expect(ofType(events, 'projectileFired').length).toBeGreaterThan(0);
    expect(sim.world.players[1]!.resources.aether).toBe(50);
  });

  it('fights as the data says in each mode', () => {
    // A shot cost of Skystone, and a mode that reaches no farther than its first.
    const data = dataWith({
      structures: {
        aetherRepeater: {
          shotCost: { skystone: 5 },
          modes: [LONG!, { ...SKY!, weapon: { ...BOTH, hits: 'air' } }],
        },
      },
    });
    const setup = duel(
      { squads: [{ unitType: 'kindling', count: 3 }] },
      {
        tier: 4,
        layout: [at('starheart', 20, 10), { ...REPEATER_AT, mode: 'skyAndGround' }],
        resources: { skystone: 10, aether: 0, starshards: 0 },
      },
    );
    const sim = createSim({ ...setup, mode: 'duel' }, data);
    const repeater = stateOf(sim).structures[1]!;
    const walker = held(sim, 'cragback', NEAR);
    const flyer = held(sim, 'thunderManta', NEAR + 1000);
    const events = runTicks(sim, 4 * COOLDOWN);
    expect(blowsOn(events, walker, repeater)).toEqual([]);
    expect(blowsOn(events, flyer, repeater)).toHaveLength(2);
    expect(sim.world.players[1]!.resources.skystone).toBe(0);
  });
});
