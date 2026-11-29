import type { AscensionTierDef, MatchRules } from '../format.ts';

/**
 * Match rules. Every value is the starting value from the Game design tab and
 * will be tuned in playtests.
 */
export const RULES: MatchRules = {
  // The Founding truce is three minutes in every match, by Austin's decision
  // after playing online: with the design's one or two minutes, a raid won the
  // match before anyone had walls or defenses up. Open war and Starfall are as
  // long as the design has them, so a match is as many rounds of raids long.
  match: {
    // 21 minutes: Founding to 3:00, Open war to 17:00, Starfall to 21:00.
    standard: { foundingMs: 180_000, openWarMs: 840_000, starfallMs: 240_000 },
    // 14 minutes: Founding to 3:00, Open war to 11:30, Starfall to 14:00.
    quick: { foundingMs: 180_000, openWarMs: 510_000, starfallMs: 150_000 },
  },
  island: {
    sizeTiles: 44,
    rimRadiusMilli: 22_000,
    // The outer five tiles are the landing ring, where nothing can be built.
    buildRadiusMilli: 17_000,
  },
  raid: {
    scoutMs: 15_000,
    assaultMs: 120_000,
    cometFallMs: 1_000,
    skyshipRechargeMs: 60_000,
    survivorHealMs: 30_000,
    // Placeholders for the balance thread.
    engageMilli: 6000,
    sallyMilli: 6000,
    // The design gives every Warden one siege slot.
    siegeSlots: 1,
  },
  // The Starshards for a Sigil are a placeholder for the balance thread.
  sigils: { breachPermille: 500, starshards: 2 },
  loot: { skystonePermille: 200, aetherPermille: 200, starshardsPermille: 100 },
  shield: { perSigilMs: 30_000, minimumMs: 20_000 },
  rebuild: { minMs: 20_000, maxMs: 40_000 },
  renown: {
    perSigil: 1,
    cleanDefense: 1,
    leaderBonus: 1,
    leaderBonusMinSigils: 2,
    starfallPermille: 2000,
    // By Austin's decision: a raid on a stronghold with fewer than half the
    // buildings its tier allows earns Renown for two of its Sigils at most,
    // and one with fewer than a quarter for one.
    builtUpPermille: 500,
  },
  // Rebuild time and skyship recharge are halved during Starfall.
  starfall: { timersPermille: 500 },
  paragon: { reviveMs: 45_000 },
  // Placeholders for the balance thread. With this gravity a unit thrown at
  // 8 tiles a second lands 3.2 tiles away, and one thrown at 12 lands 7.2 away.
  physics: {
    gravityMilliPerSec2: 20_000,
    knockUpPermille: 500,
    knockbackMinMilliPerSec: 500,
    // A Gale Horn's blow bends a shot 4.2 tiles a second, a Gust's beat 2.
    shotMass: 100,
    rimFallMs: 1_000,
    toppleMs: 800,
    toppleDamagePermille: 1000,
  },
  disconnect: { botTakeoverMs: 20_000 },
};

/**
 * The five Ascension tiers. Structure limit and Wisps come from the Game design
 * tab, and so did the army capacity. Tiers IV and V have more army capacity
 * than the design's 70 and 90, as Austin chose: with every defense of the design in a
 * stronghold, a good army earned about 1.0 and 0.7 Sigils a raid there, and
 * at 90 and 130 it earns about 1.5, as at the tiers below. See docs/balance.md.
 * Costs and times are placeholders for the balance thread.
 */
export const ASCENSION: readonly AscensionTierDef[] = [
  { tier: 1, armyCapacity: 20, structureLimit: 18, wisps: 2, ascendCost: {}, ascendMs: 0 },
  {
    tier: 2,
    armyCapacity: 35,
    structureLimit: 28,
    wisps: 3,
    ascendCost: { skystone: 300, aether: 200 },
    ascendMs: 30_000,
  },
  {
    tier: 3,
    armyCapacity: 50,
    structureLimit: 38,
    wisps: 3,
    ascendCost: { skystone: 600, aether: 400 },
    ascendMs: 40_000,
  },
  {
    tier: 4,
    armyCapacity: 90,
    structureLimit: 48,
    wisps: 4,
    ascendCost: { skystone: 1000, aether: 700, starshards: 20 },
    ascendMs: 50_000,
  },
  {
    tier: 5,
    armyCapacity: 130,
    structureLimit: 58,
    wisps: 4,
    ascendCost: { skystone: 1500, aether: 1000, starshards: 40 },
    ascendMs: 60_000,
  },
];
