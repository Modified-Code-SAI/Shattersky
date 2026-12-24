import { describe, expect, it } from 'vitest';
import { EXPEDITION_RELICS } from '@shattersky/data';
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
  claimAllVaultRewards,
  claimBiomeMilestone,
  claimDailyContract,
  claimDailyTribute,
  craftRelic,
  cumulativeXpForLevel,
  dailyContractsForDay,
  emptyChronicle,
  equipFactionLoadout,
  factionResonances,
  forgeRankOf,
  forgeUpgradeCost,
  hasDailyFirstWin,
  investTalent,
  openVaultChest,
  recommendedMissionPower,
  recordMatchOutcome,
  recordRaidOutcome,
  wardenPowerScore,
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
    expect(receipt.firstWinBonus).toBe(true);
    expect(hasDailyFirstWin(receipt.next, DAY)).toBe(false);
    expect(hasDailyFirstWin(receipt.next, '2026-12-25')).toBe(true);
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

  it('activates 2-piece and 3-piece Faction Relic Resonance set bonuses', () => {
    const hearthguardIds = EXPEDITION_RELICS.filter((r) => r.faction === 'hearthguard').map(
      (r) => r.id,
    );
    const foundryIds = EXPEDITION_RELICS.filter((r) => r.faction === 'foundry').map((r) => r.id);
    expect(hearthguardIds.length).toBeGreaterThanOrEqual(2);
    expect(foundryIds.length).toBeGreaterThanOrEqual(3);

    // 2 Hearthguard relics -> Hearthguard Bulwark (2pc: +1 bonus squad)
    const twoPc = factionResonances(hearthguardIds.slice(0, 2));
    expect(twoPc).toHaveLength(1);
    expect(twoPc[0]?.faction).toBe('hearthguard');
    expect(twoPc[0]?.tier).toBe(2);
    expect(twoPc[0]?.bonusSquads).toBe(1);

    // 3 Foundry relics -> Suncrest Forgefire (3pc: +10 starshards, +1 starstrike)
    const threeFoundry = foundryIds.slice(0, 3);
    const threePc = factionResonances(threeFoundry);
    expect(threePc).toHaveLength(1);
    expect(threePc[0]?.faction).toBe('foundry');
    expect(threePc[0]?.tier).toBe(3);
    expect(threePc[0]?.bonusStarshards).toBe(10);
    expect(threePc[0]?.extraStarstrike).toBe(1);

    // Verify resonances flow into campaignProgressionBonuses
    const ownedRelics: Record<string, number> = {};
    for (const id of threeFoundry) ownedRelics[id] = 1;
    const state = {
      ...emptyChronicle(DAY),
      ownedRelics,
      equippedRelics: threeFoundry,
    };
    const bonuses = campaignProgressionBonuses(state);
    expect(bonuses.resonances).toHaveLength(1);
    expect(bonuses.bonusStarshards).toBeGreaterThanOrEqual(10);
    expect(bonuses.extraStarstrike).toBeGreaterThanOrEqual(1);
  });

  it('equipFactionLoadout one-click equips up to 3 owned faction relics to activate Resonance', () => {
    const foundryIds = EXPEDITION_RELICS.filter((r) => r.faction === 'foundry').map((r) => r.id);
    const hearthIds = EXPEDITION_RELICS.filter((r) => r.faction === 'hearthguard').map((r) => r.id);
    const ownedRelics: Record<string, number> = {
      [hearthIds[0]!]: 1,
      [foundryIds[0]!]: 1,
      [foundryIds[1]!]: 2,
    };
    const state = { ...emptyChronicle(DAY), ownedRelics, equippedRelics: [hearthIds[0]!] };
    const next = equipFactionLoadout(state, 'foundry');
    expect(next.equippedRelics).toHaveLength(3);
    expect(next.equippedRelics.slice(0, 2)).toEqual(
      expect.arrayContaining([foundryIds[0]!, foundryIds[1]!]),
    );
    expect(factionResonances(next.equippedRelics)[0]?.faction).toBe('foundry');
  });

  it('claimAllVaultRewards atomically claims tribute, ready contracts, and completed trophies', () => {
    const base = emptyChronicle(DAY);
    const res = claimAllVaultRewards(base, 30, 2, 10, DAY);
    expect(res.claimedCount).toBeGreaterThanOrEqual(4); // Tribute + First Island + Act 1/2 Bosses + 30 Stars
    expect(res.crownsGained).toBeGreaterThan(500);
    expect(res.keysGained).toBeGreaterThanOrEqual(2);
    // Calling a second time on the same day is idempotent (0 new claims).
    const repeat = claimAllVaultRewards(res.next, 30, 2, 10, DAY);
    expect(repeat.claimedCount).toBe(0);
    expect(repeat.crownsGained).toBe(0);
  });

  it('computes monotonically increasing Warden Fleet Power Score and scaled mission recommendations', () => {
    const base = emptyChronicle(DAY);
    const p0 = wardenPowerScore(base, 1);
    const forged = upgradeForgeSubject(base, 'kindling');
    const p1 = wardenPowerScore(forged, 1);
    const talented = investTalent(forged, 'van_comet');
    const p2 = wardenPowerScore(talented, 3);
    expect(p1).toBeGreaterThan(p0);
    expect(p2).toBeGreaterThan(p1);
    expect(recommendedMissionPower(1, false, 'standard')).toBeLessThan(
      recommendedMissionPower(5, true, 'standard'),
    );
    expect(recommendedMissionPower(5, true, 'standard')).toBeLessThan(
      recommendedMissionPower(5, true, 'mythic'),
    );
  });

  it('recordMatchOutcome awards Warden XP, Starfire Crowns, Dust, Daily 2x First-Win & Gilded Keys for competitive matches', () => {
    const base = emptyChronicle(DAY);
    const win = recordMatchOutcome(base, {
      outcome: 'won',
      renown: 16,
      sigils: 8,
      destroyed: 42,
      teams: false,
      online: false,
      dayKey: DAY,
    });
    expect(win.firstWinBonus).toBe(true);
    expect(win.xpGained).toBeGreaterThan(800);
    expect(win.crownsGained).toBeGreaterThan(1000);
    expect(win.dustGained).toBeGreaterThan(150);
    expect(win.keysGained.gilded).toBeGreaterThanOrEqual(1);
    expect(win.next.firstWinDay).toBe(DAY);

    // Second match same day does not double-dip Daily 2x First-Win; losses still earn fair participation XP/Crowns.
    const loss = recordMatchOutcome(win.next, {
      outcome: 'lost',
      renown: 4,
      sigils: 2,
      destroyed: 12,
      teams: true,
      online: false,
      dayKey: DAY,
    });
    expect(loss.firstWinBonus).toBe(false);
    expect(loss.xpGained).toBeGreaterThan(150);
    expect(loss.crownsGained).toBeGreaterThan(150);
  });
});
