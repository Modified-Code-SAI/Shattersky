import { describe, expect, it } from 'vitest';
import { GAME_DATA } from '@shattersky/data';
import {
  DEFAULT_PARAGON,
  PARAGON_IDS,
  PARAGON_THEMES,
  isParagonId,
  paragonsForMatch,
} from './paragons.ts';

describe('paragons', () => {
  it('matches every Paragon defined in GAME_DATA', () => {
    const dataIds = GAME_DATA.paragons.map((entry) => entry.id);
    expect([...PARAGON_IDS]).toEqual(dataIds);
    for (const id of PARAGON_IDS) {
      expect(PARAGON_THEMES[id].id).toBe(id);
    }
  });

  it('validates Paragon ids strictly', () => {
    for (const id of PARAGON_IDS) {
      expect(isParagonId(id)).toBe(true);
    }
    expect(isParagonId('unknownHero')).toBe(false);
    expect(isParagonId(null)).toBe(false);
    expect(isParagonId(42)).toBe(false);
    expect(DEFAULT_PARAGON).toBe('orrinVale');
  });

  it('assigns chosen Paragon to seat 0 and distinct Paragons to other seats', () => {
    expect(paragonsForMatch('vessaKirin', 4)).toEqual([
      'vessaKirin',
      'orrinVale',
      'isoldeWren',
      'solMaren',
    ]);
    expect(paragonsForMatch('isoldeWren', 2)).toEqual(['isoldeWren', 'orrinVale']);
    expect(paragonsForMatch('orrinVale', 2)).toEqual(['orrinVale', 'vessaKirin']);
    expect(paragonsForMatch('solMaren', 1)).toEqual(['solMaren']);
    expect(paragonsForMatch('solMaren', 0)).toEqual([]);
  });
});
