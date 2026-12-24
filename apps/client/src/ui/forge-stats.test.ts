import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import {
  invocationDeltaChips,
  invocationRankStats,
  unitDeltaChips,
  unitRankStats,
} from './forge-stats.ts';

describe('War-Forge stat & delta helpers', () => {
  it('computes real HP, DPS, Heal and positive upgrade delta chips for every troop', () => {
    for (const unit of GAME_DATA.units) {
      expect(unitRankStats(unit, 1)).toContain('HP');
      if (unit.levels.length >= 2) {
        const deltas = unitDeltaChips(unit, 1, 2);
        expect(deltas.some((c) => c.includes('HP'))).toBe(true);
        expect(deltas).toContain('+35 PWR');
      }
    }
  });

  it('computes authentic spell stats and upgrade delta chips for every Invocation', () => {
    for (const inv of GAME_DATA.invocations) {
      const base = invocationRankStats(inv, 1);
      expect(base.length).toBeGreaterThan(3);
      if ((inv.upgrades?.length ?? 0) >= 1) {
        const deltas = invocationDeltaChips(inv, 1, 2);
        expect(deltas).toContain('+35 PWR');
        expect(
          deltas.length,
          `${inv.id} should show at least one real spell delta`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
