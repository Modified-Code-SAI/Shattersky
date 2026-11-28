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
    expect(signOf({ ...blade, seeks: 'walls' })).toBe('breaker');
    expect(signOf(undefined)).toBe('blade');
  });

  it('knows the looter, the caster whose shot bursts and the giant before they arrive', () => {
    const blade = unit('kindling');
    const archer = unit('glintshot');
    const tank = unit('cragback');
    if (archer.attack === undefined) throw new Error('The Glintshot has no attack.');
    // A looter fights hand to hand, but the stores are what it is after.
    expect(signOf({ ...blade, squadSize: 4, seeks: 'resources' })).toBe('looter');
    // A shot that hurts everything around its mark is not the Glintshot's single bolt.
    expect(signOf({ ...archer, attack: { ...archer.attack, splashRadiusMilli: 1200 } })).toBe(
      'burst',
    );
    expect(signOf(archer)).toBe('shot');
    // Hard to push is a bulwark. Impossible to throw is a giant.
    const giant = { ...tank, traits: [...tank.traits, { kind: 'immuneToLaunch' as const }] };
    expect(signOf(giant)).toBe('giant');
    expect(signOf(tank)).toBe('bulwark');
    // What a troop does to walls, and flying, still come first.
    expect(signOf({ ...giant, layer: 'air' })).toBe('flyer');
    expect(signOf({ ...giant, seeks: 'walls' })).toBe('breaker');
  });

  it('says in words what every sign means', () => {
    for (const sign of ROLE_SIGNS) expect(SIGN_MEANINGS[sign]).not.toBe('');
  });
});
