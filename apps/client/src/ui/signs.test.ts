import { GAME_DATA, type UnitDef } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { ROLE_SIGNS, SIGN_MEANINGS, signOf } from './signs.ts';

function unit(id: string): UnitDef {
  const found = GAME_DATA.units.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`The game data has no ${id}.`);
  return found;
}

describe('the sign of what a troop does', () => {
  it('gives each troop in the game the sign of what sets it apart', () => {
    expect(signOf(unit('kindling'))).toBe('swarm');
    expect(signOf(unit('glintshot'))).toBe('shot');
    expect(signOf(unit('cragback'))).toBe('bulwark');
    expect(signOf(unit('tuskram'))).toBe('breaker');
    expect(signOf(unit('vaulter'))).toBe('leaper');
    expect(signOf(unit('phasewalker'))).toBe('phaser');
    expect(signOf(unit('siegeTortoise'))).toBe('carrier');
    // It shoots as well, but flying is what no other troop does.
    expect(signOf(unit('thunderManta'))).toBe('flyer');
    expect(signOf(unit('mendwing'))).toBe('mender');
    // It fights hand to hand, but the stores are what it comes for.
    expect(signOf(unit('magpie'))).toBe('looter');
    // Its flare bursts, where a Glintshot's bolt hits one target.
    expect(signOf(unit('flarecaster'))).toBe('blast');
    // A Cragback can be pushed a little. Nothing moves a Colossus.
    expect(signOf(unit('colossus'))).toBe('giant');
    // It flies as well, but its breath is what no other troop has.
    expect(signOf(unit('skywhale'))).toBe('breath');
  });

  it('tells apart the troops a Warden can have side by side', () => {
    // Two troops of one tier with one sign would be the two a player mixes up.
    const signs = GAME_DATA.units.map((entry) => signOf(entry));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('reads a troop it has never seen from its rules', () => {
    const blade = unit('kindling');
    expect(signOf({ ...blade, squadSize: 2 })).toBe('blade');
    // A troop with no weapon is there to mend.
    const { attack: _attack, ...unarmed } = blade;
    expect(signOf(unarmed)).toBe('mender');
    expect(signOf({ ...blade, seeks: 'woundedAllies' })).toBe('mender');
    expect(signOf({ ...blade, layer: 'air' })).toBe('flyer');
    const breath = { kind: 'cone', widthMilli: 2000, visual: 'testBreath' } as const;
    expect(signOf({ ...blade, attack: { ...blade.attack!, delivery: breath } })).toBe('breath');
    expect(signOf({ ...blade, seeks: 'walls' })).toBe('breaker');
    expect(signOf({ ...blade, traits: [{ kind: 'knockbackResist', permille: 700 }] })).toBe(
      'bulwark',
    );
    expect(signOf({ ...blade, traits: [{ kind: 'immuneToLaunch' }] })).toBe('giant');
    expect(signOf({ ...blade, seeks: 'resources' })).toBe('looter');
    const shot = unit('glintshot');
    expect(signOf({ ...shot, attack: { ...shot.attack!, splashRadiusMilli: 1000 } })).toBe('blast');
    expect(signOf(undefined)).toBe('blade');
  });

  it('says in words what every sign means', () => {
    for (const sign of ROLE_SIGNS) expect(SIGN_MEANINGS[sign]).not.toBe('');
  });
});
