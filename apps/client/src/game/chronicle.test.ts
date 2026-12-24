import { describe, expect, it } from 'vitest';
import {
  CHEST_CATALOG,
  MAX_EQUIPPED_RELICS,
  MAX_FORGE_RANK,
  MAX_WARDEN_LEVEL,
  VAULT_HARD_PITY_CAP,
  WARDEN_ACHIEVEMENTS,
  WARDEN_TALENTS,
  achievementProgress,
  availableTalentPoints,
  campaignProgressionBonuses,
  canClaimTribute,
  canInvestTalent,
  claimAchievement,
  claimBiomeMilestone,
  claimDailyContract,
  claimDailyTribute,
  craftRelic,
  cumulativeXpForLevel,
  dailyContractsForDay,
  emptyChronicle,
  forgeRankOf,
  forgeUpgradeCost,
  investTalent,
  openVaultChest,
  recordRaidOutcome,
  resetTalents,
  sanitiseChronicle,
  toggleEquipRelic,
  unclaimedRewardCount,
  upgradeForgeSubject,
  wardenLevelSummary,
} from './chronicle.ts';

const DAY = '2026-12-24';

describe('Warden Chronicle RPG progression & economy', () => {
  it('computes strictly rising polynomial Warden levels 1..50', () => {
    expect(wardenLevelSummary(0).level).toBe(1);
    let prevXp = 0;
    for (let lvl = 2; lvl <= MAX_WARDEN_LEVEL; lvl++) {
      const xp = cumulativeXpForLevel(lvl);
      expect(xp).toBeGreaterThan(prevXp);
      expect(wardenLevelSummary(xp).level).toBe(lvl);
      prevXp = xp;
    }
    expect(wardenLevelSummary(999_999_999).level).toBe(MAX_WARDEN_LEVEL);
  });

  it('enforces Talent Tree prerequisites, point budget, and clean respec', () => {
    let state = emptyChronicle(DAY);
    expect(WARDEN_TALENTS).toHaveLength(18);
    expect(availableTalentPoints(state)).toBe(1);
    // Tier 2 talent blocked until Tier 1 prerequisite invested
    expect(canInvestTalent(state, 'van_combo')).toBe(false);
    expect(canInvestTalent(state, 'van_comet')).toBe(true);

    state = investTalent(state, 'van_comet');
    expect(availableTalentPoints(state)).toBe(0);
    // Grant Level 2 XP -> unlocks 1 more point and Tier 2 prerequisite is now met
    state = { ...state, xp: cumulativeXpForLevel(2) };
    expect(availableTalentPoints(state)).toBe(1);
    expect(canInvestTalent(state, 'van_combo')).toBe(true);
    state = investTalent(state, 'van_combo');
    expect(state.talents.van_combo).toBe(1);

    state = resetTalents(state);
    expect(availableTalentPoints(state)).toBe(2);
  });

  it('upgrades War-Forge ranks 1..5 with Crowns & Dust and applies Forge discount talent', () => {
    let state = { ...emptyChronicle(DAY), crowns: 5000, dust: 1000 };
    const baseCost = forgeUpgradeCost(state, 'kindling')!.crowns;
    state = investTalent(state, 'art_forge');
    const discountedCost = forgeUpgradeCost(state, 'kindling')!.crowns;
    expect(discountedCost).toBeLessThan(baseCost);

    for (let rank = 2; rank <= MAX_FORGE_RANK; rank++) {
      state = upgradeForgeSubject(state, 'kindling');
      expect(forgeRankOf(state, 'kindling')).toBe(rank);
    }
    expect(forgeUpgradeCost(state, 'kindling')).toBeNull();
    expect(state.totalForgeUpgrades).toBe(4);
  });

  it('crafts and equips up to 3 Sky-Relics and reflects them in campaignProgressionBonuses', () => {
    let state = { ...emptyChronicle(DAY), dust: 2000 };
    state = craftRelic(state, 'foundryRivets');
    state = craftRelic(state, 'galeCompass');
    state = craftRelic(state, 'prismLens');
    expect(state.equippedRelics).toHaveLength(MAX_EQUIPPED_RELICS);
    state = toggleEquipRelic(state, 'prismLens');
    expect(state.equippedRelics).toContain('prismLens');
    expect(state.equippedRelics).toHaveLength(MAX_EQUIPPED_RELICS);
    const bonuses = campaignProgressionBonuses(state);
    expect(bonuses.relicIds).toHaveLength(MAX_EQUIPPED_RELICS);
  });

  it('guarantees a Legendary Sky-Relic within Hard Pity cap in the Astrolabe Vault', () => {
    let state = {
      ...emptyChronicle(DAY),
      crowns: 20_000,
      keys: { ironwood: 10, gilded: 0, mythic: 0 },
    };
    let hitLegendaryAt = -1;
    for (let i = 1; i <= VAULT_HARD_PITY_CAP; i++) {
      const opened = openVaultChest(state, 'ironwood', false);
      expect(opened).not.toBeNull();
      expect(opened!.cards.length).toBe(CHEST_CATALOG.ironwood.cards);
      state = opened!.next;
      if (opened!.hitLegendary) {
        hitLegendaryAt = i;
        break;
      }
    }
    expect(hitLegendaryAt).toBeGreaterThanOrEqual(1);
    expect(hitLegendaryAt).toBeLessThanOrEqual(VAULT_HARD_PITY_CAP);
    expect(state.vaultPity).toBe(0);
  });

  it('awards campaign first-clear loot, bonus objectives, combo bonus, daily contracts & level-up keys', () => {
    let state = emptyChronicle(DAY);
    const contracts = dailyContractsForDay(DAY);
    expect(contracts).toHaveLength(3);

    const receipt = recordRaidOutcome(state, {
      mode: 'campaign',
      missionId: 'hm-1',
      difficulty: 'standard',
      sigils: 3,
      destroyed: 12,
      elapsedSeconds: 58,
      usedParagon: true,
      maxComboChain: 4,
      defeatedBoss: false,
      dayKey: DAY,
    });

    expect(receipt.firstClearBonus).toBe(true);
    expect(receipt.newlyCompletedObjectives).toHaveLength(3);
    expect(receipt.comboBonusCrowns).toBeGreaterThan(0);
    expect(receipt.xpGained).toBeGreaterThan(150);
    expect(receipt.leveledUp).toBe(true);
    expect(receipt.newLevel).toBeGreaterThanOrEqual(2);
    expect(receipt.keysGained.ironwood).toBe(1);
    expect(receipt.keysGained.gilded).toBeGreaterThanOrEqual(1);

    // Claim daily tribute, biome milestone, and completed achievement
    state = receipt.next;
    expect(canClaimTribute(state, DAY)).toBe(true);
    const tribute = claimDailyTribute(state, DAY);
    expect(tribute).not.toBeNull();
    state = tribute!.next;
    expect(canClaimTribute(state, DAY)).toBe(false);

    const beforeMs = state.crowns;
    state = claimBiomeMilestone(state, 'ms-hm-5', 6);
    expect(state.crowns).toBeGreaterThan(beforeMs);

    const achs = achievementProgress(state, 3, 0, 1);
    expect(WARDEN_ACHIEVEMENTS).toHaveLength(24);
    expect(achs.find((a) => a.id === 'ach_first_island')?.completed).toBe(true);
    state = claimAchievement(state, 'ach_first_island', 3, 0, 1);
    expect(state.claimedAchievements).toContain('ach_first_island');

    // Completed contracts can be claimed cleanly
    for (const c of contracts) {
      if ((state.contractProgress[c.id] ?? 0) >= c.goal) {
        const before = state.crowns;
        state = claimDailyContract(state, c.id);
        expect(state.crowns).toBeGreaterThan(before);
      }
    }

    expect(unclaimedRewardCount(state, DAY, 3, 0, 1)).toBeGreaterThan(0);
  });

  it('sanitises damaged or adversarial storage payloads cleanly', () => {
    const clean = sanitiseChronicle(
      {
        xp: -50,
        crowns: Number.NaN,
        keys: { ironwood: 99999, gilded: -4, mythic: 2.9 },
        ownedRelics: { bogusRelic: 3, crownOfStarheart: 9 },
        equippedRelics: ['crownOfStarheart', 'bogus', 'a', 'b', 'c'],
        vaultPity: 99,
      },
      DAY,
    );
    expect(clean.xp).toBe(0);
    expect(clean.crowns).toBe(0);
    expect(clean.keys).toEqual({ ironwood: 999, gilded: 0, mythic: 2 });
    expect(clean.ownedRelics).toEqual({ crownOfStarheart: 3 });
    expect(clean.equippedRelics).toEqual(['crownOfStarheart']);
    expect(clean.vaultPity).toBe(VAULT_HARD_PITY_CAP);
  });
});
