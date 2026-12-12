import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { portraitIds, portraitOf } from './portraits.ts';

interface ModelList {
  readonly units?: Readonly<Record<string, unknown>>;
  readonly paragons?: Readonly<Record<string, unknown>>;
  readonly structures?: Readonly<Record<string, unknown>>;
}

/** The art pipeline's list of models, read from where the game serves it. */
const LISTS = import.meta.glob<ModelList>('../../public/models/manifest.json', {
  eager: true,
  import: 'default',
});
const MODELS: ModelList = Object.values(LISTS)[0] ?? {};

describe('the pictures on the cards', () => {
  it('has a picture of every troop and Paragon in the game that has a model', () => {
    // A picture is drawn from the model. When this fails, run `pnpm portraits`
    // and add the new file. A troop with no model yet needs no picture.
    const modelled = new Set([
      ...Object.keys(MODELS.units ?? {}),
      ...Object.keys(MODELS.paragons ?? {}),
    ]);
    expect(modelled.size).toBeGreaterThan(0);
    for (const entry of [...GAME_DATA.units, ...GAME_DATA.paragons]) {
      if (!modelled.has(entry.id)) continue;
      expect(portraitOf(entry.id), `the picture of ${entry.name}`).not.toBeNull();
    }
    // The troops a new player meets first all have theirs.
    for (const id of ['kindling', 'glintshot', 'cragback', 'orrinVale']) {
      expect(portraitOf(id), id).not.toBeNull();
    }
  });

  it('has a picture of every building, defense, trap and wall in the game that has a model', () => {
    // When this fails, run `pnpm portraits` and add the new file in src/ui/buildings/.
    const modelled = new Set(Object.keys(MODELS.structures ?? {}));
    expect(modelled.size).toBeGreaterThan(0);
    for (const entry of GAME_DATA.structures) {
      if (!modelled.has(entry.id)) continue;
      expect(portraitOf(entry.id), `the picture of ${entry.name}`).not.toBeNull();
    }
    // The first buildings a new player is told to build all have theirs.
    for (const id of ['quarry', 'aetherWell', 'warHall', 'stoneVault', 'boltTurret', 'wall']) {
      expect(portraitOf(id), id).not.toBeNull();
    }
  });

  it('has a rendered studio portrait for every Paragon in the game', () => {
    expect(GAME_DATA.paragons.length).toBeGreaterThanOrEqual(4);
    for (const paragon of GAME_DATA.paragons) {
      expect(portraitOf(paragon.id), `the picture of ${paragon.name}`).toMatch(
        new RegExp(`${paragon.id}.*\\.webp|^data:image/webp`),
      );
      expect(portraitIds()).toContain(paragon.id);
    }
  });

  it('names each picture by an id, and has none for a stranger', () => {
    expect(portraitOf('kindling')).toMatch(/kindling.*\.webp|^data:image\/webp/);
    expect(portraitOf('nobody')).toBeNull();
    expect(portraitIds()).toContain('orrinVale');
  });
});
