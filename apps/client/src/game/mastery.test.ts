import { describe, expect, it } from 'vitest';
import { PARAGON_IDS } from './paragons.ts';
import {
  EMPTY_MASTERY,
  MAX_MASTERY_RANK,
  PARAGON_MASTERY_PERKS,
  PARAGON_SKINS,
  awardMasteryXp,
  equipParagonSkin,
  equippedSkinFor,
  masterySummaryFor,
  normalizeMasteryProgress,
  paragonMasteryBonuses,
  rankForXp,
  totalMasteryRank,
} from './mastery.ts';

describe('Paragon mastery and 3D crest skins', () => {
  it('defines 5 skins per Paragon with ascending rank unlocks up to Rank 10', () => {
    for (const id of PARAGON_IDS) {
      const skins = PARAGON_SKINS[id];
      expect(skins).toHaveLength(5);
      expect(skins.map((skin) => skin.unlockRank)).toEqual([1, 3, 6, 8, 10]);
      expect(skins[1]?.rigHex).not.toBeNull();
      expect(skins[2]?.rigHex).not.toBeNull();
      expect(skins[3]?.rigHex).not.toBeNull();
      expect(skins[4]?.rigHex).not.toBeNull();
    }
  });

  it('computes ranks 1..10 cleanly and unlocks skins at Rank 3 and Rank 6', () => {
    expect(rankForXp(0)).toBe(1);
    expect(rankForXp(120)).toBe(2);
    expect(rankForXp(280)).toBe(3);
    expect(rankForXp(1120)).toBe(6);
    expect(rankForXp(5000)).toBe(MAX_MASTERY_RANK);

    // Locked skin cannot be equipped at Rank 1.
    const blocked = equipParagonSkin(EMPTY_MASTERY, 'orrinVale', 'sunforged');
    expect(equippedSkinFor(blocked, 'orrinVale').id).toBe('default');

    // Earning 300 XP promotes Orrin to Rank 3 and unlocks Sunforged Granite.
    const awarded = awardMasteryXp(EMPTY_MASTERY, 'orrinVale', 300);
    expect(awarded.rankedUp).toBe(true);
    expect(awarded.newRank).toBe(3);
    expect(totalMasteryRank(awarded.next)).toBe(6); // 3 + 1 + 1 + 1

    const equipped = equipParagonSkin(awarded.next, 'orrinVale', 'sunforged');
    expect(equippedSkinFor(equipped, 'orrinVale').id).toBe('sunforged');
    expect(equippedSkinFor(equipped, 'orrinVale').rigHex).toBe(0xe8b44c);
  });

  it('normalizes untrusted mastery payloads and rejects locked or bogus skins', () => {
    const clean = normalizeMasteryProgress({
      xp: { orrinVale: 1200, vessaKirin: -50, isoldeWren: 300 },
      skins: { orrinVale: 'obsidian', vessaKirin: 'tempestCrown', isoldeWren: 'astralSilver' },
    });
    expect(masterySummaryFor(clean, 'orrinVale').rank).toBe(6);
    expect(clean.skins.orrinVale).toBe('obsidian');
    expect(clean.skins.vessaKirin).toBe('default'); // locked at rank 1
    expect(clean.skins.isoldeWren).toBe('astralSilver');
  });

  it('unlocks Campaign & Solo Paragon Mastery Passive Perks progressively from Rank 2 to Rank 10', () => {
    expect(PARAGON_MASTERY_PERKS.map((p) => p.rank)).toEqual([2, 4, 5, 7, 9, 10]);

    const r1 = paragonMasteryBonuses(1);
    expect(r1.unlockedPerks).toHaveLength(0);
    expect(r1.bonusStarshards).toBe(0);
    expect(r1.extraMending).toBe(0);
    expect(r1.bonusSquads).toBe(0);
    expect(r1.xpMultiplierDelta).toBe(0);
    expect(r1.lootMultiplierDelta).toBe(0);

    const r5 = paragonMasteryBonuses(5);
    expect(r5.unlockedPerks).toHaveLength(3);
    expect(r5.bonusStarshards).toBe(2);
    expect(r5.extraMending).toBe(1);
    expect(r5.xpMultiplierDelta).toBeCloseTo(0.15);
    expect(r5.bonusSquads).toBe(0);

    const r10 = paragonMasteryBonuses(10);
    expect(r10.unlockedPerks).toHaveLength(6);
    expect(r10.bonusStarshards).toBe(2);
    expect(r10.extraMending).toBe(1);
    expect(r10.extraStarstrike).toBe(1);
    expect(r10.bonusSquads).toBe(1);
    expect(r10.xpMultiplierDelta).toBeCloseTo(0.15);
    expect(r10.lootMultiplierDelta).toBeCloseTo(0.2);
  });
});
