import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import {
  INVOCATION_NOTES,
  WARDEN_NOTES,
  matchesCodexQuery,
  matchesCodexTier,
} from './codex-filter.ts';

describe('Field Codex helpers', () => {
  it('documents every Invocation and Warden power in GAME_DATA', () => {
    for (const inv of GAME_DATA.invocations) {
      expect(Object.hasOwn(INVOCATION_NOTES, inv.id), inv.id).toBe(true);
      expect(INVOCATION_NOTES[inv.id]!.length).toBeGreaterThan(20);
    }
    for (const power of GAME_DATA.wardenPowers) {
      expect(Object.hasOwn(WARDEN_NOTES, power.id), power.id).toBe(true);
    }
  });

  it('matches multi-word queries case-insensitively across fields', () => {
    const fields = ['Vessa Kirin', 'Stormstride', 'Lightning Dash', 'Stuns enemies'];
    expect(matchesCodexQuery(fields, '')).toBe(true);
    expect(matchesCodexQuery(fields, '  vessa  dash ')).toBe(true);
    expect(matchesCodexQuery(fields, 'storm stuns')).toBe(true);
    expect(matchesCodexQuery(fields, 'vessa meteor')).toBe(false);
  });

  it('filters by Ascension tier cleanly', () => {
    expect(matchesCodexTier(3, null)).toBe(true);
    expect(matchesCodexTier(3, 3)).toBe(true);
    expect(matchesCodexTier(2, 3)).toBe(false);
    expect(matchesCodexTier(null, 2)).toBe(false);
  });
});
