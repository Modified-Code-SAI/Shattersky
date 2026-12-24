import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, StructureSetup } from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  citadelDefenseSummary,
  isBuildable,
  layoutOf,
  loadBlueprint,
  nextStep,
  sanitiseBlueprint,
  saveBlueprint,
  type Blueprint,
} from './blueprint.ts';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  type Scenario,
  skirmishScenario,
} from './scenarios.ts';
import { Session } from './session.ts';
import type { KeyValueStore } from './settings.ts';

const data = indexGameData(GAME_DATA);

const LAYOUT: readonly StructureSetup[] = [
  { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
  { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 1, level: 1 },
  { type: 'wall', tile: { tx: 17, ty: 17 }, facing: 0, level: 1 },
];
const BLUEPRINT: Blueprint = { tier: 1, layout: LAYOUT };

function memoryStore(): KeyValueStore {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

describe('blueprints', () => {
  it('read the layout standing on an island', () => {
    const world = createSim(builderScenario(1, 1, LAYOUT).setup).world;
    expect(layoutOf(world, 0)).toEqual(LAYOUT);
    expect(layoutOf(world, 7)).toEqual([]);
  });

  it('keep the mode a defense with modes is in', () => {
    const repeater: StructureSetup = {
      type: 'aetherRepeater',
      tile: { tx: 26, ty: 26 },
      facing: 0,
      level: 1,
      mode: 'skyAndGround',
    };
    const world = createSim(builderScenario(1, 4, [...LAYOUT, repeater]).setup).world;
    // At tier IV the Starheart stands at level 4, so only the Repeater is compared.
    expect(layoutOf(world, 0).at(-1)).toEqual(repeater);
    expect(layoutOf(world, 0)[1]).toEqual(LAYOUT[1]);
  });

  it('come back as they were saved', () => {
    const store = memoryStore();
    expect(loadBlueprint(store, data)).toBeNull();
    expect(saveBlueprint(store, BLUEPRINT)).toBe(true);
    expect(loadBlueprint(store, data)).toEqual(BLUEPRINT);
  });

  it('say so when the browser will not save', () => {
    expect(saveBlueprint(null, BLUEPRINT)).toBe(false);
    expect(loadBlueprint(null, data)).toBeNull();
    const refusing: KeyValueStore = {
      getItem: () => '{broken',
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(saveBlueprint(refusing, BLUEPRINT)).toBe(false);
    expect(loadBlueprint(refusing, data)).toBeNull();
  });

  it('can always be built when they pass the check', () => {
    expect(isBuildable(BLUEPRINT)).toBe(true);
    expect(isBuildable({ tier: 1, layout: EMPTY_LAYOUT })).toBe(true);
    // Two buildings on the same ground.
    const clash = [...LAYOUT, { ...LAYOUT[1], facing: 0 } as StructureSetup];
    expect(isBuildable({ tier: 1, layout: clash })).toBe(false);
  });
  it('computes deterministic Citadel Defense Ratings across fortification grades', () => {
    const starter = citadelDefenseSummary(
      [
        { category: 'defense', owned: 1 },
        { category: 'wall', owned: 6 },
      ],
      1,
      0,
    );
    expect(starter.grade).toBe('Outpost');
    expect(starter.defenses).toBe(1);
    expect(starter.walls).toBe(6);

    const fortress = citadelDefenseSummary(
      [
        { category: 'defense', owned: 10 },
        { category: 'trap', owned: 6 },
        { category: 'wall', owned: 28 },
      ],
      5,
      3,
    );
    expect(fortress.grade).toBe('Sovereign Keep');
    expect(fortress.rating).toBeGreaterThan(2400);
  });
});

describe('sanitiseBlueprint', () => {
  it('accepts a good blueprint as it is', () => {
    expect(sanitiseBlueprint(JSON.parse(JSON.stringify(BLUEPRINT)), data)).toEqual(BLUEPRINT);
  });

  it('refuses anything that is not a blueprint at all', () => {
    expect(sanitiseBlueprint(null, data)).toBeNull();
    expect(sanitiseBlueprint('text', data)).toBeNull();
    expect(sanitiseBlueprint({ tier: 1 }, data)).toBeNull();
  });

  it('drops pieces the game no longer knows, and junk', () => {
    const saved = {
      tier: 1,
      layout: [
        ...LAYOUT,
        { type: 'retiredTower', tile: { tx: 10, ty: 10 }, facing: 0, level: 1 },
        { type: 'wall', tile: { tx: 1.5, ty: 10 }, facing: 0, level: 1 },
        { type: 'wall', tile: null },
        'nonsense',
      ],
    };
    expect(sanitiseBlueprint(saved, data)).toEqual(BLUEPRINT);
  });

  it('keeps the mode of a defense that has it, and leaves out one it does not have', () => {
    const repeater = { type: 'aetherRepeater', tile: { tx: 26, ty: 26 }, facing: 0, level: 1 };
    const saved = (mode: unknown, type = 'aetherRepeater') => ({
      tier: 4,
      layout: [...LAYOUT, { ...repeater, type, mode }],
    });
    expect(sanitiseBlueprint(saved('skyAndGround'), data)?.layout.at(-1)).toEqual({
      ...repeater,
      mode: 'skyAndGround',
    });
    expect(sanitiseBlueprint(saved('retiredMode'), data)?.layout.at(-1)).toEqual(repeater);
    expect(sanitiseBlueprint(saved(7), data)?.layout.at(-1)).toEqual(repeater);
    // A defense with no modes keeps none.
    const turret = sanitiseBlueprint(saved('skyAndGround', 'boltTurret'), data);
    expect(turret?.layout.at(-1)).toEqual({ ...repeater, type: 'boltTurret' });
  });

  it('mends a bad tier, facing or level', () => {
    const saved = {
      tier: 99,
      layout: [
        { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 9, level: 40 },
        { type: 'wall', tile: { tx: 17, ty: 17 } },
      ],
    };
    expect(sanitiseBlueprint(saved, data)).toEqual({
      tier: 1,
      layout: [
        { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
        { type: 'wall', tile: { tx: 17, ty: 17 }, facing: 0, level: 1 },
      ],
    });
  });

  it('refuses a stronghold with no Starheart, or with two', () => {
    expect(sanitiseBlueprint({ tier: 1, layout: LAYOUT.slice(1) }, data)).toBeNull();
    const two = [...LAYOUT, { type: 'starheart', tile: { tx: 28, ty: 28 }, facing: 0, level: 1 }];
    expect(sanitiseBlueprint({ tier: 1, layout: two }, data)).toBeNull();
  });

  it('refuses a layout the simulation would not start from', () => {
    const offTheIsland = [
      ...LAYOUT,
      { type: 'wall', tile: { tx: 500, ty: 500 }, facing: 0, level: 1 },
    ];
    expect(sanitiseBlueprint({ tier: 1, layout: offTheIsland }, data)).toBeNull();
  });
});

/** A match with nobody watching, and the game's own answer to a command. */
function match(scenario: Scenario) {
  const session = new Session(
    { ...scenario, autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  return {
    session,
    check: (command: Command) => session.check(command),
    step: (blueprint: Blueprint) =>
      nextStep(blueprint, session.sim.world, session.localPlayer, (command) =>
        session.check(command),
      ),
  };
}

describe('the next step toward a blueprint', () => {
  it('walks the blueprint in order and stops when it is built', () => {
    const empty = match(builderScenario(1, 1, EMPTY_LAYOUT));
    // The Starheart already stands where the blueprint wants it.
    expect(empty.step(BLUEPRINT)).toEqual({
      piece: LAYOUT[1],
      command: {
        type: 'placeStructure',
        structureType: 'boltTurret',
        tile: { tx: 14, ty: 14 },
        facing: 1,
      },
      refusal: null,
    });

    const built = match(builderScenario(1, 1, LAYOUT));
    expect(built.step(BLUEPRINT)).toBeNull();
  });

  it('moves the Starheart when it stands somewhere else, for there is only ever one', () => {
    const moved: Blueprint = {
      tier: 1,
      layout: [{ type: 'starheart', tile: { tx: 24, ty: 24 }, facing: 0, level: 1 }],
    };
    const { session, step } = match(builderScenario(1, 1, EMPTY_LAYOUT));
    const heart = session.sim.world.structures.find((entry) => entry.type === 'starheart');
    expect(step(moved)).toEqual({
      piece: moved.layout[0],
      command: {
        type: 'moveStructure',
        structure: heart?.id,
        tile: { tx: 24, ty: 24 },
        facing: 0,
      },
      refusal: null,
    });
  });

  it('skips what the game would refuse and takes the first piece it would take', () => {
    const { session } = match(builderScenario(1, 1, EMPTY_LAYOUT));
    const noTurrets = (command: Command) =>
      command.type === 'placeStructure' && command.structureType === 'boltTurret'
        ? 'notEnoughResources'
        : null;
    expect(nextStep(BLUEPRINT, session.sim.world, 0, noTurrets)).toMatchObject({
      piece: LAYOUT[2],
      refusal: null,
    });
  });

  it('answers with the first piece and its reason when the game would take none', () => {
    const { session } = match(builderScenario(1, 1, EMPTY_LAYOUT));
    const step = nextStep(BLUEPRINT, session.sim.world, 0, (command) =>
      command.type === 'placeStructure' && command.structureType === 'wall'
        ? 'tileOccupied'
        : 'notEnoughResources',
    );
    expect(step).toMatchObject({ piece: LAYOUT[1], refusal: 'notEnoughResources' });
  });

  it('moves a building the match began with to where the blueprint has it', () => {
    const { session, step } = match(skirmishScenario(1));
    const world = session.sim.world;
    // Every Warden has one Muster Field from the start, and may have no more.
    const field = world.structures.find(
      (entry) => entry.owner === session.localPlayer && entry.type === 'musterField',
    );
    const blueprint: Blueprint = {
      tier: 1,
      layout: [
        { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
        { type: 'musterField', tile: { tx: 20, ty: 27 }, facing: 0, level: 1 },
      ],
    };
    expect(step(blueprint)).toEqual({
      piece: blueprint.layout[1],
      command: {
        type: 'moveStructure',
        structure: field?.id,
        tile: { tx: 20, ty: 27 },
        facing: 0,
      },
      refusal: null,
    });
  });

  it('in a match, waits for the truth of the match: a raid on the stronghold stops it', () => {
    const { session, step } = match(skirmishScenario(1));
    const blueprint: Blueprint = {
      tier: 1,
      layout: [
        { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
        { type: 'quarry', tile: { tx: 26, ty: 25 }, facing: 0, level: 1 },
      ],
    };
    expect(step(blueprint)).toMatchObject({ refusal: null });
    // The rival is scouting the stronghold by now, and nothing is built during a raid.
    session.skip(OPEN_WAR_TICK + 120);
    expect(step(blueprint)).toMatchObject({ piece: blueprint.layout[1], refusal: 'underRaid' });
  });
});
