import { GAME_DATA, type AttackDef, type StructureDef } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { neverTurns, reachNote, weaponLine } from './weapons.ts';

function structure(id: string): StructureDef {
  const found = GAME_DATA.structures.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`The game data has no ${id}.`);
  return found;
}

/**
 * A defense of the game with numbers of the test's own, so that a change to
 * the game's balance does not break what is checked here: the words.
 */
function armed(id: string, weapon: Partial<AttackDef>, damage: readonly number[]): StructureDef {
  const def = structure(id);
  if (def.weapon === undefined) throw new Error(`The ${id} has no weapon.`);
  const first = def.levels[0];
  if (first === undefined) throw new Error(`The ${id} has no levels.`);
  return {
    ...def,
    weapon: { ...def.weapon, ...weapon },
    levels: damage.map((amount) => ({ ...first, damage: amount })),
  };
}

describe('what a defense’s weapon does, in words', () => {
  it('says how far it reaches, whom it hits and how hard', () => {
    const turret = armed(
      'boltTurret',
      { hits: 'ground', rangeMilli: 6000, cooldownMs: 600 },
      [18, 24],
    );
    expect(weaponLine(turret, 1)).toBe('Reach 6 tiles · ground only · 18 damage every 0.6s');
    // The damage is that of the level it stands at.
    expect(weaponLine(turret, 2)).toBe('Reach 6 tiles · ground only · 24 damage every 0.6s');
    const spire = armed('watchspire', { hits: 'both', rangeMilli: 9000, cooldownMs: 1400 }, [54]);
    expect(weaponLine(spire, 1)).toBe('Reach 9 tiles · ground and air · 54 damage every 1.4s');
    expect(weaponLine({ ...spire, weapon: { ...spire.weapon!, hits: 'air' } }, 1)).toContain(
      ' · air only · ',
    );
  });

  it('names a blind spot and a burst', () => {
    const caster = armed(
      'cometcaster',
      { rangeMilli: 8000, minRangeMilli: 3000, cooldownMs: 3500, splashRadiusMilli: 1500 },
      [35],
    );
    expect(weaponLine(caster, 1)).toBe(
      'Reach 3 to 8 tiles · ground only · 35 damage every 3.5s, to all within 1.5 tiles',
    );
  });

  it('says that a cone hits all in it, and that a fixed one goes the way it faces', () => {
    const scatterer = armed('shardScatterer', { rangeMilli: 4500, cooldownMs: 2200 }, [55]);
    expect(weaponLine(scatterer, 1)).toBe(
      'Reach 4.5 tiles · ground and air · 55 damage every 2.2s, to all in its cone',
    );
    // The Gale Horn does no damage: what it does is throw raiders back.
    const horn = armed('galeHorn', { rangeMilli: 5000, cooldownMs: 4000 }, [0]);
    expect(weaponLine(horn, 1)).toBe(
      'Reach 5 tiles, the way it faces · ground and air · throws raiders back every 4s',
    );
  });

  it('says how many more raiders a chain reaches, leaping on or splitting', () => {
    const coil = armed(
      'ambushCoil',
      {
        rangeMilli: 5000,
        cooldownMs: 1500,
        delivery: { kind: 'chain', jumps: 3, jumpRangeMilli: 2500, visual: 'coilLightning' },
      },
      [40],
    );
    expect(weaponLine(coil, 1)).toBe(
      'Reach 5 tiles · ground and air · 40 damage every 1.5s, and leaps to 3 more',
    );
    const prism = armed(
      'prismTower',
      {
        rangeMilli: 3500,
        cooldownMs: 1000,
        delivery: { kind: 'chain', jumps: 4, jumpRangeMilli: 2000, fork: true, visual: 'prism' },
      },
      [25],
    );
    expect(weaponLine(prism, 1)).toMatch(/25 damage every 1s, and splits to 4 more$/);
  });

  it('has a line for every defense in the game, and none for the rest', () => {
    for (const def of GAME_DATA.structures) {
      // The Starheart's wave comes with Ascension IV, and has no line before.
      const from = def.weaponFromLevel ?? 1;
      for (let level = 1; level < from; level++) expect(weaponLine(def, level), def.id).toBeNull();
      const line = weaponLine(def, from);
      if (def.weapon === undefined) {
        expect(line, def.id).toBeNull();
        continue;
      }
      // Whatever the weapon, the line is whole: three parts and no number gone wrong.
      expect(line?.split(' · '), def.id).toHaveLength(3);
      expect(line, def.id).not.toMatch(/NaN|undefined|null/);
      expect(weaponLine(def, def.levels.length), def.id).not.toMatch(/NaN|undefined|null/);
    }
  });
});

describe('what the line on the ground means', () => {
  it('is a sentence for a weapon that turns to its target', () => {
    expect(reachNote(structure('boltTurret'))).toBe('The line around it is how far it reaches.');
    expect(reachNote(structure('cometcaster'))).toBe(
      'The outer line is how far it reaches, and it cannot hit inside the inner line.',
    );
  });

  it('is nothing for a weapon that never turns, and for a piece with no weapon', () => {
    const horn = structure('galeHorn');
    expect(horn.weapon === undefined ? false : neverTurns(horn.weapon)).toBe(true);
    expect(reachNote(horn)).toBeNull();
    expect(reachNote(structure('starheart'))).toBeNull();
  });
});
