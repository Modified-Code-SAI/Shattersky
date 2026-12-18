/**
 * Shattersky 2.0: 18 Deterministic Roguelite Sky-Expedition Relics.
 *
 * All modifiers use integer permille values (1000 = 100%, +150 = +15%)
 * so Solo and 2-Player Co-op Sky-Expedition runs stay bit-identical in lockstep.
 */
import type { RelicRarity } from '@shattersky/protocol';

export interface ExpeditionRelicModifiers {
  readonly raiderDamagePermille?: number;
  readonly raiderHpPermille?: number;
  readonly raiderSpeedPermille?: number;
  readonly knockbackPermille?: number;
  readonly paragonCooldownPermille?: number;
  readonly comboDamagePermille?: number;
  readonly perfectWardRefundPermille?: number;
  readonly weakPointBonusPermille?: number;
  readonly bossDamagePermille?: number;
  readonly bonusSquadCount?: number;
  readonly bonusInvocationCharges?: number;
  readonly rallyDurationBonusMs?: number;
}

export interface ExpeditionRelicDef {
  readonly id: string;
  readonly name: string;
  readonly rarity: RelicRarity;
  readonly tagline: string;
  readonly faction: 'hearthguard' | 'foundry' | 'observatory' | 'corsairs';
  readonly modifiers: ExpeditionRelicModifiers;
}

export const EXPEDITION_RELICS: readonly ExpeditionRelicDef[] = [
  // --- Common Relics (8) ---
  {
    id: 'meadowSigil',
    name: 'Hearthguard Banner',
    rarity: 'common',
    tagline: '+15% squad HP and +10% movement speed on raids.',
    faction: 'hearthguard',
    modifiers: { raiderHpPermille: 150, raiderSpeedPermille: 100 },
  },
  {
    id: 'foundryRivets',
    name: 'Suncrest Rivets',
    rarity: 'common',
    tagline: '+18% raider attack damage against structures and bosses.',
    faction: 'foundry',
    modifiers: { raiderDamagePermille: 180 },
  },
  {
    id: 'galeCompass',
    name: 'Corsair Gale Compass',
    rarity: 'common',
    tagline: '+20% knockback force for all units and Invocations.',
    faction: 'corsairs',
    modifiers: { knockbackPermille: 200 },
  },
  {
    id: 'prismLens',
    name: 'Frostspire Focusing Lens',
    rarity: 'common',
    tagline: '-15% Paragon ability cooldowns.',
    faction: 'observatory',
    modifiers: { paragonCooldownPermille: -150 },
  },
  {
    id: 'aetherSatchel',
    name: 'Alchemist Satchel',
    rarity: 'common',
    tagline: '+1 extra charge of every prepared Invocation each stage.',
    faction: 'observatory',
    modifiers: { bonusInvocationCharges: 1 },
  },
  {
    id: 'rallyHornBrass',
    name: 'Gilded Rally Horn',
    rarity: 'common',
    tagline: 'Rally Flare lasts +4 seconds and grants +12% raid speed.',
    faction: 'hearthguard',
    modifiers: { rallyDurationBonusMs: 4000, raiderSpeedPermille: 120 },
  },
  {
    id: 'cinderOil',
    name: 'Foundry Cinder Flask',
    rarity: 'common',
    tagline: '+25% Elemental Ability Combo explosion damage.',
    faction: 'foundry',
    modifiers: { comboDamagePermille: 250 },
  },
  {
    id: 'skyshipReinforce',
    name: 'Reserve Skiff',
    rarity: 'common',
    tagline: '+1 bonus squad added to your Expedition landing deck.',
    faction: 'corsairs',
    modifiers: { bonusSquadCount: 1 },
  },

  // --- Rare Relics (6) ---
  {
    id: 'singularityCore',
    name: 'Astrolabe Singularity Core',
    rarity: 'rare',
    tagline: '+45% Combo damage and +25% knockback impulse.',
    faction: 'observatory',
    modifiers: { comboDamagePermille: 450, knockbackPermille: 250 },
  },
  {
    id: 'titanbaneSpear',
    name: 'Titanbane Harpoon',
    rarity: 'rare',
    tagline: '+30% damage to Boss Titans and +35% weak-point multiplier.',
    faction: 'corsairs',
    modifiers: { bossDamagePermille: 300, weakPointBonusPermille: 350 },
  },
  {
    id: 'aegisMirror',
    name: 'Mirror of Daybreak',
    rarity: 'rare',
    tagline: 'Perfect-Ward parries refund +40% bonus Aether and +15% squad HP.',
    faction: 'hearthguard',
    modifiers: { perfectWardRefundPermille: 400, raiderHpPermille: 150 },
  },
  {
    id: 'tempestTurbine',
    name: 'Stormpeak Arc Turbine',
    rarity: 'rare',
    tagline: '-22% Paragon cooldowns and +15% raid movement speed.',
    faction: 'corsairs',
    modifiers: { paragonCooldownPermille: -220, raiderSpeedPermille: 150 },
  },
  {
    id: 'kilnArmor',
    name: 'Smelted Bastion Plate',
    rarity: 'rare',
    tagline: '+30% squad HP and +15% damage.',
    faction: 'foundry',
    modifiers: { raiderHpPermille: 300, raiderDamagePermille: 150 },
  },
  {
    id: 'starfallCharter',
    name: 'Starfall Expedition Charter',
    rarity: 'rare',
    tagline: '+1 bonus squad and +1 bonus Invocation charge each stage.',
    faction: 'hearthguard',
    modifiers: { bonusSquadCount: 1, bonusInvocationCharges: 1 },
  },

  // --- Legendary Relics (4) ---
  {
    id: 'crownOfStarheart',
    name: 'Crown of the First Starheart',
    rarity: 'legendary',
    tagline: '+30% squad HP, +30% damage, and -20% Paragon cooldowns.',
    faction: 'hearthguard',
    modifiers: { raiderHpPermille: 300, raiderDamagePermille: 300, paragonCooldownPermille: -200 },
  },
  {
    id: 'celestialOrrery',
    name: 'Celestial Combo Orrery',
    rarity: 'legendary',
    tagline: '+75% Elemental Combo power and +2 Invocation charges.',
    faction: 'observatory',
    modifiers: { comboDamagePermille: 750, bonusInvocationCharges: 2 },
  },
  {
    id: 'solarAnvil',
    name: 'Anvil of Ignis-Vael',
    rarity: 'legendary',
    tagline: '+45% Boss Titan damage, +50% weak-point bonus, +25% knockback.',
    faction: 'foundry',
    modifiers: { bossDamagePermille: 450, weakPointBonusPermille: 500, knockbackPermille: 250 },
  },
  {
    id: 'leviathanSails',
    name: 'Tempest Sovereign Sails',
    rarity: 'legendary',
    tagline: '+2 bonus squads, +25% raid speed, and -25% Paragon cooldowns.',
    faction: 'corsairs',
    modifiers: { bonusSquadCount: 2, raiderSpeedPermille: 250, paragonCooldownPermille: -250 },
  },
];

export function relicById(id: string): ExpeditionRelicDef | undefined {
  return EXPEDITION_RELICS.find((relic) => relic.id === id);
}

/** Sums permille and integer modifiers across a list of active relic IDs. */
export function sumRelicModifiers(relicIds: readonly string[]): Required<ExpeditionRelicModifiers> {
  let raiderDamagePermille = 0;
  let raiderHpPermille = 0;
  let raiderSpeedPermille = 0;
  let knockbackPermille = 0;
  let paragonCooldownPermille = 0;
  let comboDamagePermille = 0;
  let perfectWardRefundPermille = 0;
  let weakPointBonusPermille = 0;
  let bossDamagePermille = 0;
  let bonusSquadCount = 0;
  let bonusInvocationCharges = 0;
  let rallyDurationBonusMs = 0;

  for (const id of relicIds) {
    const relic = relicById(id);
    if (relic === undefined) continue;
    const m = relic.modifiers;
    raiderDamagePermille += m.raiderDamagePermille ?? 0;
    raiderHpPermille += m.raiderHpPermille ?? 0;
    raiderSpeedPermille += m.raiderSpeedPermille ?? 0;
    knockbackPermille += m.knockbackPermille ?? 0;
    paragonCooldownPermille += m.paragonCooldownPermille ?? 0;
    comboDamagePermille += m.comboDamagePermille ?? 0;
    perfectWardRefundPermille += m.perfectWardRefundPermille ?? 0;
    weakPointBonusPermille += m.weakPointBonusPermille ?? 0;
    bossDamagePermille += m.bossDamagePermille ?? 0;
    bonusSquadCount += m.bonusSquadCount ?? 0;
    bonusInvocationCharges += m.bonusInvocationCharges ?? 0;
    rallyDurationBonusMs += m.rallyDurationBonusMs ?? 0;
  }

  return {
    raiderDamagePermille,
    raiderHpPermille,
    raiderSpeedPermille,
    knockbackPermille,
    paragonCooldownPermille,
    comboDamagePermille,
    perfectWardRefundPermille,
    weakPointBonusPermille,
    bossDamagePermille,
    bonusSquadCount,
    bonusInvocationCharges,
    rallyDurationBonusMs,
  };
}
