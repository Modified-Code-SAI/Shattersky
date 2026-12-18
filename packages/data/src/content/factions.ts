/**
 * Shattersky 2.0: The Four Biome Sky-Factions.
 *
 * Grounds environmental storytelling, faction heraldry, zero-interruption
 * scouting/boss banter, and Field Codex lore across the four biomes.
 */
import type { BiomeHazardKind, BossTitanId } from '@shattersky/protocol';

export type SkyFactionId = 'hearthguard' | 'foundry' | 'observatory' | 'corsairs';

export interface SkyFactionDef {
  readonly id: SkyFactionId;
  readonly name: string;
  readonly biome: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  readonly motto: string;
  readonly heraldryHex: string;
  readonly patronParagon: 'orrinVale' | 'vessaKirin' | 'isoldeWren' | 'solMaren';
  readonly bossTitanId: BossTitanId;
  readonly hazardKind: BiomeHazardKind;
  readonly hazardName: string;
  readonly hazardSummary: string;
  readonly landmarkNote: string;
  readonly scoutBanter: readonly string[];
  readonly codexLore: string;
}

export const SKY_FACTIONS: readonly SkyFactionDef[] = [
  {
    id: 'hearthguard',
    name: 'Highmeadow Hearthguard',
    biome: 'highmeadow',
    motto: 'Rooted in Stone, Lifted by Wind.',
    heraldryHex: '#717a29',
    patronParagon: 'orrinVale',
    bossTitanId: 'verdantWarden',
    hazardKind: 'tailwindGust',
    hazardName: 'Meadow Tailwinds',
    hazardSummary: 'Seasonal ridge currents accelerate flyers and curve arcing boulders.',
    landmarkNote: 'Timber sky-windmills, mossy hearth-arches, and turquoise aqueduct sluices.',
    scoutBanter: [
      'Hearthguard watchmen ring the meadow bell—brace for a stalwart stand!',
      'Mind the ridge tailwinds; they carry flyers straight toward the Starheart.',
    ],
    codexLore:
      'Keepers of the fertile lower sky-drifts, the Hearthguard bind masonry and timber into terraced strongholds fed by endless cloud-springs. Their Wardens prize sturdy walls and patient counter-raids.',
  },
  {
    id: 'foundry',
    name: 'Suncrest Foundry',
    biome: 'suncrest',
    motto: 'What the Star Shattered, We Reforge.',
    heraldryHex: '#c86950',
    patronParagon: 'solMaren',
    bossTitanId: 'solarWyrm',
    hazardKind: 'magmaFissure',
    hazardName: 'Solar Forge Vents',
    hazardSummary:
      'Superheated cracks erupt periodically, searing ground troops and amplifying Firestorm Sweeps.',
    landmarkNote: 'Bronze kiln chimneys, suspended anvil cranes, and gilded solar mirrors.',
    scoutBanter: [
      'Suncrest kilns are stoked—watch the amber fissures before landing heavy tanks.',
      'Their brass towers gleam in golden dusk; crack the Foundry core!',
    ],
    codexLore:
      'Built atop sun-baked red mesa shards, the Suncrest Foundry refines raw Starshards into bronze astrolabe rings and radiant hardlight barriers. Every bastion is an open-air forge.',
  },
  {
    id: 'observatory',
    name: 'Frostspire Observatory',
    biome: 'frostspire',
    motto: 'Measure the Fall, Master the Sky.',
    heraldryHex: '#38bdf8',
    patronParagon: 'isoldeWren',
    bossTitanId: 'glacialSovereign',
    hazardKind: 'frostSquall',
    hazardName: 'Glacial Squalls',
    hazardSummary:
      'Rime gusts chill raiders in place, lowering stride speed while making frozen armor brittle to combos.',
    landmarkNote: 'Orbiting brass armillary domes, rune monoliths, and frozen prism waterfalls.',
    scoutBanter: [
      'The Observatory prisms are aligned—expect chilling squalls on approach.',
      'Time your Invocations between Frostspire pulses to shatter their line.',
    ],
    codexLore:
      'High above the cloud ceiling, scholar-Wardens of Frostspire chart drifting archipelagos through giant crystal lenses. Their strongholds rely on precise choke geometry and gravitational snares.',
  },
  {
    id: 'corsairs',
    name: 'Stormpeak Corsairs',
    biome: 'stormpeak',
    motto: 'First to the Shard, Last to Yield.',
    heraldryHex: '#9a52d9',
    patronParagon: 'vessaKirin',
    bossTitanId: 'tempestLeviathan',
    hazardKind: 'lightningConduit',
    hazardName: 'Tempest Conduits',
    hazardSummary:
      'Charged lightning rods periodically arc across metal-clad clusters, chaining with Static Fields.',
    landmarkNote: 'Storm-conductor spires, tethered raiding skiffs, and wind-torn sail banners.',
    scoutBanter: [
      'Corsair lightning rods are humming—spread your squads wide on drop!',
      'Stormpeak crews fight fast and loud; hit their conduits before they surge.',
    ],
    codexLore:
      'Daring sky-sailors who anchor their forts directly inside thunderheads, the Stormpeak Corsairs harness raw atmospheric charge to launch lightning-fast skyship sorties.',
  },
];

export function factionForBiome(
  biome: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak',
): SkyFactionDef {
  return SKY_FACTIONS.find((f) => f.biome === biome) ?? SKY_FACTIONS[0]!;
}
