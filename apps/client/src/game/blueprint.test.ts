import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { StructureSetup } from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  isBuildable,
  layoutOf,
  loadBlueprint,
  nextPiece,
  sanitiseBlueprint,
  saveBlueprint,
  type Blueprint,
} from './blueprint.ts';
import { EMPTY_LAYOUT, builderScenario } from './scenarios.ts';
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

describe('nextPiece', () => {
  it('walks the blueprint in order and stops when it is built', () => {
    const empty = createSim(builderScenario(1, 1, EMPTY_LAYOUT).setup).world;
    // The Starheart already stands where the blueprint wants it.
    expect(nextPiece(BLUEPRINT, empty, 0)).toEqual(LAYOUT[1]);

    const built = createSim(builderScenario(1, 1, LAYOUT).setup).world;
    expect(nextPiece(BLUEPRINT, built, 0)).toBeNull();
  });

  it('asks for the Starheart first when it stands somewhere else', () => {
    const moved: Blueprint = {
      tier: 1,
      layout: [{ type: 'starheart', tile: { tx: 24, ty: 24 }, facing: 0, level: 1 }],
    };
    const world = createSim(builderScenario(1, 1, EMPTY_LAYOUT).setup).world;
    expect(nextPiece(moved, world, 0)?.type).toBe('starheart');
  });
});
