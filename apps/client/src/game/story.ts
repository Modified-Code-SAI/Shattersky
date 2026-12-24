/**
 * The Shattered Crown Saga: 4-Act narrative campaign across all 20 Sky-Conquest
 * islands, featuring faction acts, portrait-backed dialogue scenes, 60 tactical
 * secondary bonus objectives, and 12 biome Star Milestone Treasure Chests.
 *
 * Pure data & deterministic lookup helpers — zero DOM/renderer dependencies.
 */
import type { ParagonId } from './paragons.ts';
import type { BiomeId } from '../render/biomes.ts';

export type StorySpeakerId = ParagonId | 'narrator' | 'aurelia' | 'khalid' | 'kael' | 'vorn';

export interface StorySpeakerMeta {
  readonly id: StorySpeakerId;
  readonly name: string;
  readonly title: string;
  readonly accentHex: string;
  readonly portraitId: string | null;
}

export const STORY_SPEAKERS: Readonly<Record<StorySpeakerId, StorySpeakerMeta>> = {
  orrinVale: {
    id: 'orrinVale',
    name: 'Orrin Vale',
    title: 'The Mountain · Hearthguard Paragon',
    accentHex: '#e8b44c',
    portraitId: 'orrinVale',
  },
  vessaKirin: {
    id: 'vessaKirin',
    name: 'Vessa Kirin',
    title: 'The Stormstride · Corsair Paragon',
    accentHex: '#59d7ff',
    portraitId: 'vessaKirin',
  },
  isoldeWren: {
    id: 'isoldeWren',
    name: 'Isolde Wren',
    title: 'The Weightless · Observatory Paragon',
    accentHex: '#c48bff',
    portraitId: 'isoldeWren',
  },
  solMaren: {
    id: 'solMaren',
    name: 'Sol Maren',
    title: 'The Daybreak · Foundry Paragon',
    accentHex: '#ffcf66',
    portraitId: 'solMaren',
  },
  narrator: {
    id: 'narrator',
    name: 'Astrolabe Chronicle',
    title: 'Archipelago Log',
    accentHex: '#e8c070',
    portraitId: 'chronicle',
  },
  aurelia: {
    id: 'aurelia',
    name: 'Warden Aurelia',
    title: 'Matriarch of Highmeadow',
    accentHex: '#7fb84e',
    portraitId: 'hearthguard',
  },
  khalid: {
    id: 'khalid',
    name: 'Khalid Sunblade',
    title: 'Grand Artificer of Suncrest',
    accentHex: '#e39d42',
    portraitId: 'foundry',
  },
  kael: {
    id: 'kael',
    name: 'Jarl Kael',
    title: 'Keeper of the Frostspire Lenses',
    accentHex: '#7ac7f0',
    portraitId: 'observatory',
  },
  vorn: {
    id: 'vorn',
    name: 'Obsidian Sovereign Vorn',
    title: 'Usurper of the Shattered Crown',
    accentHex: '#e86842',
    portraitId: 'corsairs',
  },
};

export interface DialogueLine {
  readonly speaker: StorySpeakerId;
  readonly mood: 'calm' | 'determined' | 'warning' | 'triumph' | 'defiant';
  readonly text: string;
}

export interface StoryScene {
  readonly id: string;
  readonly act: 1 | 2 | 3 | 4;
  readonly missionId: string;
  readonly trigger: 'intro' | 'victory';
  readonly title: string;
  readonly kicker: string;
  readonly biome: BiomeId;
  readonly lines: readonly DialogueLine[];
}

export type BonusObjectiveKind =
  | 'fastClear'
  | 'threeSigils'
  | 'useParagon'
  | 'minimalLosses'
  | 'useInvocation'
  | 'highDestruction';

export interface BonusObjectiveDef {
  readonly id: string;
  readonly kind: BonusObjectiveKind;
  readonly label: string;
  /** Numeric threshold (e.g. max seconds for fastClear, min pct for highDestruction). */
  readonly threshold: number;
  readonly crownReward: number;
  readonly dustReward: number;
}

export interface CampaignActDef {
  readonly act: 1 | 2 | 3 | 4;
  readonly biome: BiomeId;
  readonly roman: string;
  readonly title: string;
  readonly subtitle: string;
  readonly synopsis: string;
  readonly bossTitanId: 'verdantWarden' | 'solarWyrm' | 'glacialSovereign' | 'tempestLeviathan';
  readonly milestoneChests: readonly BiomeMilestoneChest[];
}

export interface BiomeMilestoneChest {
  readonly id: string;
  readonly biome: BiomeId;
  readonly starsRequired: number;
  readonly label: string;
  readonly chestTier: 'ironwood' | 'gilded' | 'mythic';
  readonly crowns: number;
  readonly dust: number;
}

export interface MissionStoryMeta {
  readonly missionId: string;
  readonly act: 1 | 2 | 3 | 4;
  readonly chapter: number;
  readonly storyLog: string;
  readonly firstClearCrowns: number;
  readonly firstClearDust: number;
  readonly firstClearChest: 'ironwood' | 'gilded' | 'mythic' | null;
  readonly objectives: readonly BonusObjectiveDef[];
  /** Optional tactical topology override for richer archipelago silhouette variety. */
  readonly topology: 'plateau' | 'twinBridge' | 'craterRim' | 'terracedOverlook';
}

export const CAMPAIGN_ACTS: readonly CampaignActDef[] = [
  {
    act: 1,
    biome: 'highmeadow',
    roman: 'Act I',
    title: 'The Broken Horizon',
    subtitle: 'Reclaim the Emerald Reach and rally the Hearthguard Wardens',
    synopsis:
      'A rogue resonance from Stormpeak has fractured the Starheart Conclave. Before the sky-islands drift into the Abyss, you must break the blockade across Highmeadow and earn Warden Aurelia’s oath.',
    bossTitanId: 'verdantWarden',
    milestoneChests: [
      {
        id: 'ms-hm-5',
        biome: 'highmeadow',
        starsRequired: 5,
        label: 'Hearthguard Cache',
        chestTier: 'ironwood',
        crowns: 220,
        dust: 80,
      },
      {
        id: 'ms-hm-10',
        biome: 'highmeadow',
        starsRequired: 10,
        label: 'Emerald Reliquary',
        chestTier: 'gilded',
        crowns: 420,
        dust: 160,
      },
      {
        id: 'ms-hm-15',
        biome: 'highmeadow',
        starsRequired: 15,
        label: 'Crown of Highmeadow Vault',
        chestTier: 'mythic',
        crowns: 750,
        dust: 320,
      },
    ],
  },
  {
    act: 2,
    biome: 'suncrest',
    roman: 'Act II',
    title: 'Kilns of the Fallen Star',
    subtitle: 'Shatter the bronze siege-forges of Suncrest Mesa',
    synopsis:
      'Suncrest Foundry has begun smelting Starshards into weaponized sky-lances for the Sovereign. Push through volatile trap canyons, tame the desert crosswinds, and best Khalid Sunblade.',
    bossTitanId: 'solarWyrm',
    milestoneChests: [
      {
        id: 'ms-sc-5',
        biome: 'suncrest',
        starsRequired: 5,
        label: 'Foundry Ingot Crate',
        chestTier: 'ironwood',
        crowns: 280,
        dust: 110,
      },
      {
        id: 'ms-sc-10',
        biome: 'suncrest',
        starsRequired: 10,
        label: 'Gilded Kiln Chest',
        chestTier: 'gilded',
        crowns: 520,
        dust: 210,
      },
      {
        id: 'ms-sc-15',
        biome: 'suncrest',
        starsRequired: 15,
        label: 'Solar Wyrm Hoard',
        chestTier: 'mythic',
        crowns: 900,
        dust: 400,
      },
    ],
  },
  {
    act: 3,
    biome: 'frostspire',
    roman: 'Act III',
    title: 'The Astrolabe Schism',
    subtitle: 'Ascend the glacier lenses of Frostspire Observatory',
    synopsis:
      'High above the clouds, Frostspire’s scholar-wardens predict the archipelago’s collapse—and have sealed their orbital prisms in frost. Breach their high-ground citadels to chart the path to Stormpeak.',
    bossTitanId: 'glacialSovereign',
    milestoneChests: [
      {
        id: 'ms-fs-5',
        biome: 'frostspire',
        starsRequired: 5,
        label: 'Observatory Satchel',
        chestTier: 'ironwood',
        crowns: 340,
        dust: 140,
      },
      {
        id: 'ms-fs-10',
        biome: 'frostspire',
        starsRequired: 10,
        label: 'Astrolabe Prism Vault',
        chestTier: 'gilded',
        crowns: 640,
        dust: 270,
      },
      {
        id: 'ms-fs-15',
        biome: 'frostspire',
        starsRequired: 15,
        label: 'Glacial Sovereign Treasury',
        chestTier: 'mythic',
        crowns: 1100,
        dust: 480,
      },
    ],
  },
  {
    act: 4,
    biome: 'stormpeak',
    roman: 'Act IV',
    title: 'Crown of the Caldera',
    subtitle: 'Storm the thunderhead forts and dethrone Obsidian Sovereign Vorn',
    synopsis:
      'Inside the volcanic tempest at the roof of the sky, Sovereign Vorn binds stolen Starhearts into a single Dominion Core. Unite all four Paragons and end the sky-war forever.',
    bossTitanId: 'tempestLeviathan',
    milestoneChests: [
      {
        id: 'ms-sp-5',
        biome: 'stormpeak',
        starsRequired: 5,
        label: 'Corsair Plunder Crate',
        chestTier: 'gilded',
        crowns: 450,
        dust: 190,
      },
      {
        id: 'ms-sp-10',
        biome: 'stormpeak',
        starsRequired: 10,
        label: 'Caldera War-Chest',
        chestTier: 'gilded',
        crowns: 800,
        dust: 340,
      },
      {
        id: 'ms-sp-15',
        biome: 'stormpeak',
        starsRequired: 15,
        label: 'Sovereign’s Eternal Reliquary',
        chestTier: 'mythic',
        crowns: 1500,
        dust: 650,
      },
    ],
  },
];

function makeObjectives(
  missionId: string,
  fastSec: number,
  act: 1 | 2 | 3 | 4,
  isBoss: boolean,
): readonly BonusObjectiveDef[] {
  const crownBase = 55 + act * 25 + (isBoss ? 50 : 0);
  const dustBase = 18 + act * 10 + (isBoss ? 25 : 0);
  return [
    {
      id: `${missionId}:fast`,
      kind: 'fastClear',
      label: `Win within ${fastSec}s`,
      threshold: fastSec,
      crownReward: crownBase,
      dustReward: dustBase,
    },
    {
      id: `${missionId}:paragon`,
      kind: 'useParagon',
      label: 'Command your Paragon on the island',
      threshold: 1,
      crownReward: Math.round(crownBase * 0.8),
      dustReward: Math.round(dustBase * 0.85),
    },
    {
      id: `${missionId}:ruin`,
      kind: 'threeSigils',
      label: isBoss ? 'Claim all 3 Sigils against the Boss Fortress' : 'Achieve Total Ruin (3 ★)',
      threshold: 3,
      crownReward: Math.round(crownBase * 1.35),
      dustReward: Math.round(dustBase * 1.4),
    },
  ];
}

export const MISSION_STORY_META: Readonly<Record<string, MissionStoryMeta>> = {
  'hm-1': {
    missionId: 'hm-1',
    act: 1,
    chapter: 1,
    storyLog:
      'The signal beacons along Windmill Watch have gone dark. Land your vanguard on the outer ring and reopen the sky-lane.',
    firstClearCrowns: 160,
    firstClearDust: 45,
    firstClearChest: 'ironwood',
    objectives: makeObjectives('hm-1', 95, 1, false),
    topology: 'plateau',
  },
  'hm-2': {
    missionId: 'hm-2',
    act: 1,
    chapter: 2,
    storyLog:
      'Warden Lyra has mortared Clover Bastion with reinforced limestone. Tuskrams will smash a breach straight to her core.',
    firstClearCrowns: 190,
    firstClearDust: 55,
    firstClearChest: null,
    objectives: makeObjectives('hm-2', 100, 1, false),
    topology: 'plateau',
  },
  'hm-2a': {
    missionId: 'hm-2a',
    act: 1,
    chapter: 3,
    storyLog:
      'Quartermaster Fenn is stockpiling Starshards meant for the Conclave. Strike fast while Aether surges across the meadow.',
    firstClearCrowns: 220,
    firstClearDust: 65,
    firstClearChest: 'ironwood',
    objectives: makeObjectives('hm-2a', 95, 1, false),
    topology: 'twinBridge',
  },
  'hm-2b': {
    missionId: 'hm-2b',
    act: 1,
    chapter: 4,
    storyLog:
      'An updraft anomaly lowers gravity around the Meadow Vault-Ring. Vault right over Herald Brenna’s inner walls.',
    firstClearCrowns: 250,
    firstClearDust: 75,
    firstClearChest: null,
    objectives: makeObjectives('hm-2b', 100, 1, false),
    topology: 'terracedOverlook',
  },
  'hm-3': {
    missionId: 'hm-3',
    act: 1,
    chapter: 5,
    storyLog:
      'Warden Aurelia awaits beneath the Emerald Crown—backed by an enraged Orrin Vale and overcharged spires. Prove your sky-fleet worthy.',
    firstClearCrowns: 420,
    firstClearDust: 140,
    firstClearChest: 'gilded',
    objectives: makeObjectives('hm-3', 110, 1, true),
    topology: 'twinBridge',
  },
  'sc-1': {
    missionId: 'sc-1',
    act: 2,
    chapter: 1,
    storyLog:
      'Red dust rises from Ochre Gatehouse. Outrider Tariq mined the canyon floor—send aerial Thunder Mantas over his blast lines.',
    firstClearCrowns: 260,
    firstClearDust: 80,
    firstClearChest: 'ironwood',
    objectives: makeObjectives('sc-1', 100, 2, false),
    topology: 'craterRim',
  },
  'sc-2': {
    missionId: 'sc-2',
    act: 2,
    chapter: 2,
    storyLog:
      'Artificer Nadira’s twin solar batteries feed one another. Drop Stasis onto the nexus before your raiders commit.',
    firstClearCrowns: 290,
    firstClearDust: 90,
    firstClearChest: null,
    objectives: makeObjectives('sc-2', 100, 2, false),
    topology: 'plateau',
  },
  'sc-2a': {
    missionId: 'sc-2a',
    act: 2,
    chapter: 3,
    storyLog:
      'Blistering crosswinds howl across Dune Spire. Ride the gales and hurl defenders clean off the mesa rim.',
    firstClearCrowns: 320,
    firstClearDust: 100,
    firstClearChest: 'ironwood',
    objectives: makeObjectives('sc-2a', 95, 2, false),
    topology: 'craterRim',
  },
  'sc-2b': {
    missionId: 'sc-2b',
    act: 2,
    chapter: 4,
    storyLog:
      'Marshal Samira guards the inner Foundry sluices behind layered stone and volatile mines. Combine Tremor and Veil to crack her keep.',
    firstClearCrowns: 350,
    firstClearDust: 115,
    firstClearChest: null,
    objectives: makeObjectives('sc-2b', 105, 2, false),
    topology: 'terracedOverlook',
  },
  'sc-3': {
    missionId: 'sc-3',
    act: 2,
    chapter: 5,
    storyLog:
      'Khalid Sunblade commands the Sunblade Sanctum alongside Vessa Kirin’s lightning retinue. Shatter the forge before the next Starlance fires.',
    firstClearCrowns: 540,
    firstClearDust: 185,
    firstClearChest: 'gilded',
    objectives: makeObjectives('sc-3', 110, 2, true),
    topology: 'craterRim',
  },
  'fs-1': {
    missionId: 'fs-1',
    act: 3,
    chapter: 1,
    storyLog:
      'Frostbite winds sweep Rimewatch Keep. Break Sentinel Freya’s outer prism line to open the high-altitude ascent.',
    firstClearCrowns: 360,
    firstClearDust: 120,
    firstClearChest: 'ironwood',
    objectives: makeObjectives('fs-1', 100, 3, false),
    topology: 'terracedOverlook',
  },
  'fs-2': {
    missionId: 'fs-2',
    act: 3,
    chapter: 2,
    storyLog:
      'Runesmith Soren split Aurora Hold across two frost-lit bastions. Unleash your Colossus to anchor the push.',
    firstClearCrowns: 390,
    firstClearDust: 130,
    firstClearChest: null,
    objectives: makeObjectives('fs-2', 105, 3, false),
    topology: 'twinBridge',
  },
  'fs-2a': {
    missionId: 'fs-2a',
    act: 3,
    chapter: 3,
    storyLog:
      'Icefang Corner hangs sheer above the cloud abyss. Heavy armor and well-timed Stasis will survive the low-gravity gales.',
    firstClearCrowns: 420,
    firstClearDust: 145,
    firstClearChest: 'gilded',
    objectives: makeObjectives('fs-2a', 105, 3, false),
    topology: 'craterRim',
  },
  'fs-2b': {
    missionId: 'fs-2b',
    act: 3,
    chapter: 4,
    storyLog:
      'Cryo-Seer Astrid buried Ambush Coils throughout Permafrost Vault. Roll a Siege Tortoise straight through her snow-choked core.',
    firstClearCrowns: 460,
    firstClearDust: 160,
    firstClearChest: null,
    objectives: makeObjectives('fs-2b', 105, 3, false),
    topology: 'plateau',
  },
  'fs-3': {
    missionId: 'fs-3',
    act: 3,
    chapter: 5,
    storyLog:
      'Jarl Kael and Isolde Wren defend the Glacier Throne beneath the aurora. Seize the Observatory charts to reveal Stormpeak’s eye.',
    firstClearCrowns: 680,
    firstClearDust: 240,
    firstClearChest: 'mythic',
    objectives: makeObjectives('fs-3', 115, 3, true),
    topology: 'terracedOverlook',
  },
  'sp-1': {
    missionId: 'sp-1',
    act: 4,
    chapter: 1,
    storyLog:
      'Cinder Gate burns at the mouth of the volcanic updraft. Ashwarden Drax lined the approach with volatile traps—strike from above and below.',
    firstClearCrowns: 480,
    firstClearDust: 170,
    firstClearChest: 'gilded',
    objectives: makeObjectives('sp-1', 105, 4, false),
    topology: 'twinBridge',
  },
  'sp-2': {
    missionId: 'sp-2',
    act: 4,
    chapter: 2,
    storyLog:
      'Pyre-General Cassia holds the twin obsidian keeps of Basalt Crucible. Chain Elemental Combos to overload her batteries.',
    firstClearCrowns: 520,
    firstClearDust: 185,
    firstClearChest: null,
    objectives: makeObjectives('sp-2', 110, 4, false),
    topology: 'craterRim',
  },
  'sp-2a': {
    missionId: 'sp-2a',
    act: 4,
    chapter: 3,
    storyLog:
      'Forge-Lord Malakor’s interlocking magma bastions shield the Sovereign’s ammunition fleet. Dismantle every wing methodically.',
    firstClearCrowns: 560,
    firstClearDust: 200,
    firstClearChest: 'gilded',
    objectives: makeObjectives('sp-2a', 110, 4, false),
    topology: 'terracedOverlook',
  },
  'sp-2b': {
    missionId: 'sp-2b',
    act: 4,
    chapter: 4,
    storyLog:
      'Storm-Marshal Vex waits on the razor edge of Caldera Rim. One last gate separates your armada from the Sovereign’s throne.',
    firstClearCrowns: 620,
    firstClearDust: 220,
    firstClearChest: null,
    objectives: makeObjectives('sp-2b', 110, 4, false),
    topology: 'craterRim',
  },
  'sp-3': {
    missionId: 'sp-3',
    act: 4,
    chapter: 5,
    storyLog:
      'Obsidian Sovereign Vorn stands atop the Citadel of the Sovereign with Sol Maren’s stolen radiance. Shatter the Dominion Core and free the sky.',
    firstClearCrowns: 1100,
    firstClearDust: 420,
    firstClearChest: 'mythic',
    objectives: makeObjectives('sp-3', 120, 4, true),
    topology: 'terracedOverlook',
  },
};

export const STORY_SCENES: readonly StoryScene[] = [
  {
    id: 'act1-open',
    act: 1,
    missionId: 'hm-1',
    trigger: 'intro',
    title: 'Fracture in the Sky',
    kicker: 'Act I · Prologue',
    biome: 'highmeadow',
    lines: [
      {
        speaker: 'narrator',
        mood: 'warning',
        text: 'Three nights ago, a crimson pulse tore from Stormpeak Caldera—severing the Starheart ley-lines that keep the archipelago aloft.',
      },
      {
        speaker: 'orrinVale',
        mood: 'determined',
        text: 'The Hearthguard outposts stopped answering our lanterns at dawn. Somebody is seizing the Starhearts island by island.',
      },
      {
        speaker: 'vessaKirin',
        mood: 'calm',
        text: 'Skyship sails are trimmed and comets are primed, Warden. Take Windmill Watch first—let’s see who pulled the shutters down.',
      },
    ],
  },
  {
    id: 'act1-boss-intro',
    act: 1,
    missionId: 'hm-3',
    trigger: 'intro',
    title: 'Trial of the Emerald Crown',
    kicker: 'Act I · Climax',
    biome: 'highmeadow',
    lines: [
      {
        speaker: 'aurelia',
        mood: 'defiant',
        text: 'You march on the Crown of Highmeadow with smoke on your sails? If the sky is falling, only iron walls will keep my people breathing.',
      },
      {
        speaker: 'orrinVale',
        mood: 'determined',
        text: 'Hiding behind shuttered gates won’t stop Vorn’s storm, Aurelia. Stand aside—or test our resolve against the mountain itself!',
      },
      {
        speaker: 'aurelia',
        mood: 'warning',
        text: 'Then show me a Warden worthy of the Conclave. Overcharge the spires—let us see if your fleet survives Highmeadow’s wrath!',
      },
    ],
  },
  {
    id: 'act1-boss-win',
    act: 1,
    missionId: 'hm-3',
    trigger: 'victory',
    title: 'Oath of Highmeadow',
    kicker: 'Act I · Complete',
    biome: 'highmeadow',
    lines: [
      {
        speaker: 'aurelia',
        mood: 'calm',
        text: 'Well struck, Warden. Your banners hold true—take the Hearthguard seal. The bronze raids came out of Suncrest Mesa.',
      },
      {
        speaker: 'solMaren',
        mood: 'warning',
        text: 'Suncrest’s kilns haven’t burned that hot since the Starfall War. Khalid Sunblade is forging something massive atop the red cliffs.',
      },
      {
        speaker: 'narrator',
        mood: 'triumph',
        text: 'Act II unlocked: Suncrest Mesa. New War-Forge blueprints and Gilded Astrolabe Vault rewards await your fleet.',
      },
    ],
  },
  {
    id: 'act2-open',
    act: 2,
    missionId: 'sc-1',
    trigger: 'intro',
    title: 'The Bronze Smoke',
    kicker: 'Act II · Opening',
    biome: 'suncrest',
    lines: [
      {
        speaker: 'solMaren',
        mood: 'determined',
        text: 'I helped build Suncrest Foundry to shelter travellers—not to arm a tyrant. Watch the red canyons; every ridge hides volatile charges.',
      },
      {
        speaker: 'vessaKirin',
        mood: 'triumph',
        text: 'Good thing my Thunder Mantas don’t care about floor mines. Point the skyship at Ochre Gatehouse and watch them fly!',
      },
    ],
  },
  {
    id: 'act2-boss-intro',
    act: 2,
    missionId: 'sc-3',
    trigger: 'intro',
    title: 'Hammer of the Sunblade',
    kicker: 'Act II · Climax',
    biome: 'suncrest',
    lines: [
      {
        speaker: 'khalid',
        mood: 'defiant',
        text: 'Sovereign Vorn promised us an unbroken continent—no more drifting islands, no more falling into the Abyss! You would cling to rubble!',
      },
      {
        speaker: 'solMaren',
        mood: 'warning',
        text: 'He isn’t mending the world, Khalid—he’s draining every Starheart dry to crown himself! Stand down before the kiln blows!',
      },
      {
        speaker: 'khalid',
        mood: 'defiant',
        text: 'Words don’t temper bronze! Sound the desert gale and unleash the Sunblade Sanctum!',
      },
    ],
  },
  {
    id: 'act2-boss-win',
    act: 2,
    missionId: 'sc-3',
    trigger: 'victory',
    title: 'Ashes of the Kiln',
    kicker: 'Act II · Complete',
    biome: 'suncrest',
    lines: [
      {
        speaker: 'khalid',
        mood: 'calm',
        text: 'The foundry fires cool... perhaps you see clearer through the smoke than I did. Vorn’s navigators took the star-charts north to Frostspire.',
      },
      {
        speaker: 'isoldeWren',
        mood: 'determined',
        text: 'My Observatory lies above the freezing line. If Jarl Kael sealed the great lenses, only a full assault will reopen the sky-road.',
      },
      {
        speaker: 'narrator',
        mood: 'triumph',
        text: 'Act III unlocked: Frostspire Observatory. The northern aurora awaits.',
      },
    ],
  },
  {
    id: 'act3-open',
    act: 3,
    missionId: 'fs-1',
    trigger: 'intro',
    title: 'Above the Cloud Ceiling',
    kicker: 'Act III · Opening',
    biome: 'frostspire',
    lines: [
      {
        speaker: 'isoldeWren',
        mood: 'calm',
        text: 'Breathe slow up here, Warden. The air is thin, gravity drifts light, and Frostspire’s lenses bend every ray of Starlight.',
      },
      {
        speaker: 'orrinVale',
        mood: 'determined',
        text: 'Cold stone never cracked a Hearthguard shield. Keep the Colossus steady and push through Rimewatch Keep.',
      },
    ],
  },
  {
    id: 'act3-boss-intro',
    act: 3,
    missionId: 'fs-3',
    trigger: 'intro',
    title: 'Judgment of the Prism',
    kicker: 'Act III · Climax',
    biome: 'frostspire',
    lines: [
      {
        speaker: 'kael',
        mood: 'warning',
        text: 'Every orbit calculation ends in ruin unless the Starhearts are locked in stasis. Step onto the Glacier Throne and witness certainty.',
      },
      {
        speaker: 'isoldeWren',
        mood: 'determined',
        text: 'You measured the fall, Jarl—but you forgot the Wardens who lift the sky! Break his prism walls, Commander!',
      },
    ],
  },
  {
    id: 'act3-boss-win',
    act: 3,
    missionId: 'fs-3',
    trigger: 'victory',
    title: 'The Eye of Stormpeak Revealed',
    kicker: 'Act III · Complete',
    biome: 'frostspire',
    lines: [
      {
        speaker: 'kael',
        mood: 'calm',
        text: 'Impossible... your vectors defied every projection. The lenses align toward Stormpeak Caldera. Go—before Vorn ignites the Dominion Core.',
      },
      {
        speaker: 'vessaKirin',
        mood: 'triumph',
        text: 'That’s my kind of weather! Thunderheads, volcanic lightning, and a throne to topple. All hands to the upper deck!',
      },
      {
        speaker: 'narrator',
        mood: 'triumph',
        text: 'Act IV unlocked: Stormpeak Caldera. The final confrontation begins.',
      },
    ],
  },
  {
    id: 'act4-open',
    act: 4,
    missionId: 'sp-1',
    trigger: 'intro',
    title: 'Into the Thunderhead',
    kicker: 'Act IV · Opening',
    biome: 'stormpeak',
    lines: [
      {
        speaker: 'vessaKirin',
        mood: 'warning',
        text: 'Ash and static everywhere—the Corsair lightning conduits are surging at peak load. Stay nimble and crack Cinder Gate wide open!',
      },
      {
        speaker: 'solMaren',
        mood: 'determined',
        text: 'All four factions sail behind your banner now, Warden. Every upgrade, every relic, every lesson leads to this summit.',
      },
    ],
  },
  {
    id: 'act4-boss-intro',
    act: 4,
    missionId: 'sp-3',
    trigger: 'intro',
    title: 'The Shattered Crown',
    kicker: 'Act IV · Finale',
    biome: 'stormpeak',
    lines: [
      {
        speaker: 'vorn',
        mood: 'defiant',
        text: 'At last—the little Warden who rallied four broken factions. Gaze upon the Citadel of the Sovereign! When the Dominion Core wakes, the sky kneels to one will!',
      },
      {
        speaker: 'orrinVale',
        mood: 'determined',
        text: 'The sky belongs to no tyrant! Hearthguard, Foundry, Observatory, Corsairs—strike as one!',
      },
      {
        speaker: 'vorn',
        mood: 'warning',
        text: 'Then burn in Starfall! Unleash every spire, every charge, every storm!',
      },
    ],
  },
  {
    id: 'act4-boss-win',
    act: 4,
    missionId: 'sp-3',
    trigger: 'victory',
    title: 'Dawn Across the Archipelago',
    kicker: 'Saga Complete · True Victory',
    biome: 'stormpeak',
    lines: [
      {
        speaker: 'vorn',
        mood: 'calm',
        text: 'The Dominion Core... shattered. The Starhearts... singing free again across the cloud sea...',
      },
      {
        speaker: 'solMaren',
        mood: 'triumph',
        text: 'Look to the horizon, Warden! Golden light is breaking through the caldera ash. The Conclave lives!',
      },
      {
        speaker: 'isoldeWren',
        mood: 'triumph',
        text: 'The Heroic & Mythic Trials now open across every island for Wardens who seek eternal legend. The sky is yours!',
      },
    ],
  },
];

export function actForBiome(biome: BiomeId): CampaignActDef {
  return CAMPAIGN_ACTS.find((entry) => entry.biome === biome) ?? CAMPAIGN_ACTS[0]!;
}

export function storyMetaForMission(missionId: string): MissionStoryMeta {
  return (
    MISSION_STORY_META[missionId] ?? {
      missionId,
      act: 1,
      chapter: 1,
      storyLog: 'Launch your sky-fleet and secure the Starheart.',
      firstClearCrowns: 150,
      firstClearDust: 40,
      firstClearChest: null,
      objectives: makeObjectives(missionId, 100, 1, false),
      topology: 'plateau',
    }
  );
}

export function storySceneFor(missionId: string, trigger: 'intro' | 'victory'): StoryScene | null {
  return (
    STORY_SCENES.find((scene) => scene.missionId === missionId && scene.trigger === trigger) ?? null
  );
}

export function allMilestoneChests(): readonly BiomeMilestoneChest[] {
  return CAMPAIGN_ACTS.flatMap((act) => act.milestoneChests);
}

export interface LoreCodexEntry {
  readonly id: string;
  readonly act: 1 | 2 | 3 | 4;
  readonly biome: BiomeId;
  readonly title: string;
  readonly subtitle: string;
  readonly unlockHint: string;
  /** Mission ID required to unlock, or null for Day-1 Starter Archive entries. */
  readonly requiresMissionId: string | null;
  readonly body: string;
}

/** 8 collectible Sky-Archipelago Lore Codices unlocked progressively across all 4 Acts. */
export const LORE_CODICES: readonly LoreCodexEntry[] = [
  {
    id: 'lore_starhearts',
    act: 1,
    biome: 'highmeadow',
    title: 'The Singing Starhearts',
    subtitle: 'Founding Charter · Archive I',
    unlockHint: 'Unlocked by default',
    requiresMissionId: null,
    body: 'Before the archipelago rose above the clouds, four primeval Starhearts anchored the mountain peaks of an older world. When the Sky-Shattering tore the lowlands apart, the Starhearts lifted whole valleys into the upper air—each pulsing with Aether currents that bind stone, brook, and meadow against the abyss.',
  },
  {
    id: 'lore_conclave',
    act: 1,
    biome: 'highmeadow',
    title: 'Oath of the Four Wardens',
    subtitle: 'Conclave Accord · Archive II',
    unlockHint: 'Unlocked by default',
    requiresMissionId: null,
    body: 'Hearthguard mason-knights, Suncrest furnace smiths, Frostspire star-geometers, and Stormpeak sky-corsairs swore a single treaty beneath the Great Astrolabe: no Warden would harvest another island’s Starheart to extinction. Raids were meant to test courage—not sever the sky.',
  },
  {
    id: 'lore_sylvaron',
    act: 1,
    biome: 'highmeadow',
    title: 'Sylvaron, the Verdant Colossus',
    subtitle: 'Act I Boss Dossier · Highmeadow',
    unlockHint: 'Defeat Crown of Highmeadow (Act I Finale)',
    requiresMissionId: 'hm-3',
    body: 'Carved from heartwood and enchanted meadow-granite by Warden Aurelia’s ancestors, Sylvaron sleeps beneath the oldest oak grove until an island’s Starheart cries out. Only Sovereign Vorn’s corrupted Dominion Beacon could twist so gentle a guardian into an engine of isolation.',
  },
  {
    id: 'lore_foundry_kilns',
    act: 2,
    biome: 'suncrest',
    title: 'Kilns of the Suncrest Mesa',
    subtitle: 'Foundry Ledger · Act II',
    unlockHint: 'Clear Suncrest Gate (Act II Chapter 1)',
    requiresMissionId: 'sc-1',
    body: 'Suncrest’s terracotta spires trap high-altitude solar glare inside nested brass mirrors, superheating skystone into indestructible amber-bronze. When Grand Artificer Khalid locked the Foundry gates, half the archipelago’s skyship hulls went dark within a week.',
  },
  {
    id: 'lore_pyrothrax',
    act: 2,
    biome: 'suncrest',
    title: 'Pyrothrax, the Solar Wyrm',
    subtitle: 'Act II Boss Dossier · Suncrest',
    unlockHint: 'Defeat Sunblade Sanctum (Act II Finale)',
    requiresMissionId: 'sc-3',
    body: 'Born inside the deepest Sunblade crucible, Pyrothrax drank molten starshards until its scales shone brighter than midday. Freed from Khalid’s Dominion chains, the Wyrm’s radiant heart now powers the War-Forge’s highest Tier V armaments.',
  },
  {
    id: 'lore_astrolabe_vault',
    act: 3,
    biome: 'frostspire',
    title: 'The Great Astrolabe Lenses',
    subtitle: 'Observatory Treatise · Act III',
    unlockHint: 'Clear Frostspire Relay (Act III Chapter 1)',
    requiresMissionId: 'fs-1',
    body: 'Frostspire’s glacial prisms do more than bend northern aurorae—they record every heroic deed across the floating reaches. The Astrolabe Vault condenses that starlight memory into Sky-Relics, returning lost weapons of ancient Wardens to worthy hands.',
  },
  {
    id: 'lore_glacivex',
    act: 3,
    biome: 'frostspire',
    title: 'Glacivex, the Glacial Sovereign',
    subtitle: 'Act III Boss Dossier · Frostspire',
    unlockHint: 'Defeat Glacier Throne (Act III Finale)',
    requiresMissionId: 'fs-3',
    body: 'A crystalline sentinel forged when the first blizzard froze the Observatory spires solid. Its resonant ice core fractures incoming sky-flares into prismatic shards—yet shatters cleanly when struck during its crystalline focus phase.',
  },
  {
    id: 'lore_shattered_crown',
    act: 4,
    biome: 'stormpeak',
    title: 'Crown of the Obsidian Caldera',
    subtitle: 'Act IV Epilogue · The Shattered Crown',
    unlockHint: 'Defeat Citadel of the Sovereign (Act IV Finale)',
    requiresMissionId: 'sp-3',
    body: 'Obsidian Sovereign Vorn believed a single tyrant holding all four Starheart ley-lines could halt the slow drift of the clouds forever. With Vorn’s Dominion Core shattered and Sol Maren’s dawn-light restored, the Conclave stands united—and Endless Sky-Ascension awaits Wardens daring the outer storm.',
  },
];

/** Returns true when `entry` is unlocked based on cleared Campaign stars. */
export function isLoreUnlocked(
  entry: LoreCodexEntry,
  campaignStars: Readonly<Record<string, number>>,
): boolean {
  if (entry.requiresMissionId === null) return true;
  return (campaignStars[entry.requiresMissionId] ?? 0) > 0;
}
