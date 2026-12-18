/**
 * Shattersky 2.0: The four multi-phase Biome Boss Titans.
 *
 * Every number is a whole integer (millitiles / milliseconds / permille) so
 * `@shattersky/sim` remains 100% deterministic across browsers and servers.
 */
import type { BossTitanId, IslandTopologyId } from '@shattersky/protocol';

export type BossTelegraphKind = 'hexSlam' | 'lineSweep' | 'ringNova' | 'meteorSalvo';

export interface BossPhaseAttackDef {
  readonly kind: BossTelegraphKind;
  readonly name: string;
  readonly windupMs: number;
  readonly cooldownMs: number;
  readonly radiusMilli: number;
  readonly damage: number;
  readonly knockback: number;
  readonly weakPointMs: number;
}

export interface BossTitanDef {
  readonly id: BossTitanId;
  readonly name: string;
  readonly title: string;
  readonly biome: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  readonly factionId: string;
  readonly modelAsset: string;
  readonly recommendedTopology: IslandTopologyId;
  readonly baseHp: number;
  readonly radiusMilli: number;
  readonly weakPointBonusPermille: number;
  readonly phase2ThresholdPermille: number;
  readonly phase3ThresholdPermille: number;
  readonly phaseAttacks: readonly [BossPhaseAttackDef, BossPhaseAttackDef, BossPhaseAttackDef];
  readonly accentHex: string;
  readonly phaseLines: readonly [string, string, string];
  readonly lore: string;
}

export const BOSS_TITANS: readonly BossTitanDef[] = [
  {
    id: 'verdantWarden',
    name: 'Sylvaron',
    title: 'Verdant Colossus Warden',
    biome: 'highmeadow',
    factionId: 'hearthguard',
    modelAsset: 'creature_boss_verdant_warden',
    recommendedTopology: 'twinBridge',
    baseHp: 4200,
    radiusMilli: 1850,
    weakPointBonusPermille: 1750,
    phase2ThresholdPermille: 700,
    phase3ThresholdPermille: 350,
    phaseAttacks: [
      {
        kind: 'hexSlam',
        name: 'Rootbreaker Quake',
        windupMs: 1100,
        cooldownMs: 5500,
        radiusMilli: 4200,
        damage: 210,
        knockback: 4600,
        weakPointMs: 2800,
      },
      {
        kind: 'ringNova',
        name: 'Starheart Canopy Pulse',
        windupMs: 1200,
        cooldownMs: 4800,
        radiusMilli: 5400,
        damage: 260,
        knockback: 6200,
        weakPointMs: 3000,
      },
      {
        kind: 'meteorSalvo',
        name: 'Monolith Uplift',
        windupMs: 1000,
        cooldownMs: 4200,
        radiusMilli: 4600,
        damage: 320,
        knockback: 7200,
        weakPointMs: 3200,
      },
    ],
    accentHex: '#38bdf8',
    phaseLines: [
      'The roots of Highmeadow hold fast against the storm.',
      'Feel the ancient stone wake beneath your boots!',
      'Starheart, lend me the mountain itself!',
    ],
    lore: 'Carved from the first meadow-stone that rose after the Shattering, Sylvaron sleeps beneath the Hearthguard Starheart until a worthy sky-fleet challenges the archipelago.',
  },
  {
    id: 'solarWyrm',
    name: 'Ignis-Vael',
    title: 'Solar Wyrm of the Foundry',
    biome: 'suncrest',
    factionId: 'foundry',
    modelAsset: 'creature_boss_solar_wyrm',
    recommendedTopology: 'craterRim',
    baseHp: 4800,
    radiusMilli: 1950,
    weakPointBonusPermille: 1800,
    phase2ThresholdPermille: 700,
    phase3ThresholdPermille: 350,
    phaseAttacks: [
      {
        kind: 'lineSweep',
        name: 'Furnace Lance',
        windupMs: 1050,
        cooldownMs: 5200,
        radiusMilli: 4800,
        damage: 240,
        knockback: 4200,
        weakPointMs: 2600,
      },
      {
        kind: 'meteorSalvo',
        name: 'Cinder Crucible',
        windupMs: 1100,
        cooldownMs: 4500,
        radiusMilli: 4400,
        damage: 295,
        knockback: 5400,
        weakPointMs: 2800,
      },
      {
        kind: 'ringNova',
        name: 'Supernova Coil',
        windupMs: 950,
        cooldownMs: 3900,
        radiusMilli: 6000,
        damage: 360,
        knockback: 6800,
        weakPointMs: 3200,
      },
    ],
    accentHex: '#f59e0b',
    phaseLines: [
      'Tempered in sky-fire, none breach the Suncrest kilns.',
      'Let the foundry vents roar—scatter their ranks!',
      'Burn bright as the fallen star!',
    ],
    lore: 'Forged in bronze rings around a living amber shard, Ignis-Vael coils above the Suncrest smelters, turning molten downdrafts into sweeping solar arcs.',
  },
  {
    id: 'glacialSovereign',
    name: 'Borealis Rex',
    title: 'Glacial Sovereign',
    biome: 'frostspire',
    factionId: 'observatory',
    modelAsset: 'creature_boss_glacial_sovereign',
    recommendedTopology: 'terracedOverlook',
    baseHp: 5300,
    radiusMilli: 1900,
    weakPointBonusPermille: 1850,
    phase2ThresholdPermille: 700,
    phase3ThresholdPermille: 350,
    phaseAttacks: [
      {
        kind: 'ringNova',
        name: 'Permafrost Decree',
        windupMs: 1150,
        cooldownMs: 5200,
        radiusMilli: 5200,
        damage: 250,
        knockback: 4800,
        weakPointMs: 2800,
      },
      {
        kind: 'hexSlam',
        name: 'Astrolabe Shatter',
        windupMs: 1000,
        cooldownMs: 4400,
        radiusMilli: 4800,
        damage: 315,
        knockback: 5800,
        weakPointMs: 2900,
      },
      {
        kind: 'lineSweep',
        name: 'Aurora Cleave',
        windupMs: 900,
        cooldownMs: 3800,
        radiusMilli: 5600,
        damage: 385,
        knockback: 6600,
        weakPointMs: 3200,
      },
    ],
    accentHex: '#7dd3fc',
    phaseLines: [
      'The Observatory measured your approach leagues ago.',
      'Step onto glacial glass and watch momentum betray you.',
      'Witness the zenith of winter light!',
    ],
    lore: 'An astral construct crowned with Frostspire prism-ice, Borealis Rex charts the drift of every island and punishes reckless landings with rhythmic crystalline barrages.',
  },
  {
    id: 'tempestLeviathan',
    name: 'Valkyra-Thane',
    title: 'Tempest Leviathan',
    biome: 'stormpeak',
    factionId: 'corsairs',
    modelAsset: 'creature_boss_tempest_leviathan',
    recommendedTopology: 'twinBridge',
    baseHp: 5900,
    radiusMilli: 2100,
    weakPointBonusPermille: 1900,
    phase2ThresholdPermille: 700,
    phase3ThresholdPermille: 350,
    phaseAttacks: [
      {
        kind: 'lineSweep',
        name: 'Galewing Dive',
        windupMs: 950,
        cooldownMs: 4900,
        radiusMilli: 5000,
        damage: 270,
        knockback: 6400,
        weakPointMs: 2700,
      },
      {
        kind: 'meteorSalvo',
        name: 'Thunderhead Squall',
        windupMs: 1000,
        cooldownMs: 4200,
        radiusMilli: 5200,
        damage: 340,
        knockback: 7200,
        weakPointMs: 2900,
      },
      {
        kind: 'ringNova',
        name: 'Maelstrom Undertow',
        windupMs: 900,
        cooldownMs: 3600,
        radiusMilli: 6400,
        damage: 420,
        knockback: 8200,
        weakPointMs: 3400,
      },
    ],
    accentHex: '#a78bfa',
    phaseLines: [
      'The Stormpeak Corsairs bow to no skyship banner!',
      'Ride the thunderhead—or fall into the cloud sea!',
      'Unleash the eye of the tempest!',
    ],
    lore: 'Tamed by generations of Stormpeak sky-raiders, this colossal winged manta channels lightning conduits along its spine to sweep entire squadrons off cliff rims.',
  },
];

export function bossTitanById(id: BossTitanId): BossTitanDef {
  return BOSS_TITANS.find((entry) => entry.id === id) ?? BOSS_TITANS[0]!;
}

export function bossTitanForBiome(
  biome: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak',
): BossTitanDef {
  return BOSS_TITANS.find((entry) => entry.biome === biome) ?? BOSS_TITANS[0]!;
}
