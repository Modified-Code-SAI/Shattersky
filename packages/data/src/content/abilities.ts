import type { InvocationDef, ParagonDef, ParagonLevel, WardenPowerDef } from '../format.ts';
import { tenthMore } from './levels.ts';

function paragonLevels(first: ParagonLevel): readonly ParagonLevel[] {
  return [1, 2, 3, 4, 5].map((level) => ({
    hp: tenthMore(first.hp, level),
    damage: tenthMore(first.damage, level),
  }));
}

/**
 * The four Paragons: Orrin Vale, the first, for the milestone 1 reference
 * corner, Vessa Kirin, Isolde Wren and Sol Maren. Powers and their unlock tiers
 * come from the Game design tab. Numbers are placeholders for the balance thread.
 */
export const PARAGONS: readonly ParagonDef[] = [
  {
    id: 'orrinVale',
    name: 'Orrin Vale',
    title: 'the Mountain',
    archetype: 'Titan bruiser',
    layer: 'ground',
    speedMilliPerSec: 2400,
    // 1.35 tiles tall, to the art's scale.
    radiusMilli: 500,
    heightMilli: 1350,
    mass: 400,
    attack: {
      hits: 'ground',
      rangeMilli: 450,
      cooldownMs: 1000,
      windupMs: 550,
      delivery: { kind: 'melee' },
      // Sends a Kindling (mass 40) back at 4 tiles a second.
      knockback: 160_000,
    },
    traits: [{ kind: 'knockbackResist', permille: 500 }],
    powers: [
      {
        // Throws a rock that smashes a line of walls.
        id: 'boulderHurl',
        name: 'Boulder Hurl',
        slot: 0,
        unlockTier: 1,
        targeting: 'point',
        cooldownMs: 12_000,
        windupMs: 1250,
        cost: {},
        rangeMilli: 9000,
        radiusMilli: 1200,
        behaviour: 'boulderHurl',
        params: {
          damage: 250,
          knockback: 240_000,
          speedMilliPerSec: 12_000,
          wallDamagePermille: 4000,
        },
      },
      {
        // A shockwave that throws enemies back.
        id: 'groundSlam',
        name: 'Ground Slam',
        slot: 1,
        unlockTier: 2,
        targeting: 'none',
        cooldownMs: 18_000,
        windupMs: 750,
        cost: {},
        radiusMilli: 3500,
        behaviour: 'groundSlam',
        params: { damage: 120, knockback: 480_000 },
      },
      {
        // Triples in size for 12 seconds and walks through walls.
        id: 'titanform',
        name: 'Titanform',
        slot: 2,
        unlockTier: 3,
        targeting: 'none',
        cooldownMs: 60_000,
        windupMs: 1000,
        cost: { starshards: 10 },
        durationMs: 12_000,
        behaviour: 'titanform',
        params: { damagePermille: 2000, sizePermille: 3000 },
      },
    ],
    levels: paragonLevels({ hp: 800, damage: 50 }),
  },
  {
    id: 'vessaKirin',
    name: 'Vessa Kirin',
    title: 'Stormstride',
    archetype: 'Lightning speedster',
    layer: 'ground',
    // The fastest thing on foot. At home she reaches a landing in moments.
    speedMilliPerSec: 5000,
    // Placeholder sizes until her model is made.
    radiusMilli: 400,
    heightMilli: 1250,
    mass: 160,
    attack: {
      hits: 'ground',
      rangeMilli: 450,
      cooldownMs: 600,
      windupMs: 250,
      delivery: { kind: 'melee' },
    },
    traits: [],
    powers: [
      {
        // Streaks through a line and stuns what it hits.
        id: 'lightningDash',
        name: 'Lightning Dash',
        slot: 0,
        unlockTier: 1,
        targeting: 'point',
        cooldownMs: 10_000,
        windupMs: 250,
        cost: {},
        rangeMilli: 10_000,
        // How far to either side of her line it reaches.
        radiusMilli: 900,
        behaviour: 'lightningDash',
        params: { damage: 80, stunMs: 1500 },
      },
      {
        // Slows the fire rate of nearby defenses.
        id: 'staticField',
        name: 'Static Field',
        slot: 1,
        unlockTier: 2,
        targeting: 'none',
        cooldownMs: 20_000,
        windupMs: 500,
        cost: {},
        radiusMilli: 4000,
        durationMs: 6000,
        behaviour: 'staticField',
        // Defenses in it take twice as long to reload.
        params: { cooldownPermille: 2000 },
      },
      {
        // Strikes up to ten targets across the base in seconds.
        id: 'tempestRun',
        name: 'Tempest Run',
        slot: 2,
        unlockTier: 3,
        targeting: 'none',
        cooldownMs: 60_000,
        windupMs: 500,
        cost: { starshards: 10 },
        behaviour: 'tempestRun',
        params: { damage: 150, everyMs: 250, reachMilli: 12_000, strikes: 10 },
      },
    ],
    // First tuned numbers: 1000 hit points and 36 damage, where she had 600 and
    // 30. A raid with her then earns about what one with Orrin Vale does: her
    // toughness counted, and stronger powers hardly did. See docs/balance.md.
    levels: paragonLevels({ hp: 1000, damage: 36 }),
  },
  {
    id: 'isoldeWren',
    name: 'Isolde Wren',
    title: 'the Weightless',
    archetype: 'Gravity mage',
    layer: 'ground',
    speedMilliPerSec: 2200,
    // Placeholder sizes until her model is made.
    radiusMilli: 400,
    heightMilli: 1300,
    mass: 120,
    attack: {
      // A mote of weight she lets fly, at troops on the ground and in the air.
      hits: 'both',
      rangeMilli: 5000,
      cooldownMs: 1200,
      windupMs: 400,
      delivery: {
        kind: 'projectile',
        speedMilliPerSec: 10_000,
        arc: false,
        visual: 'gravityMote',
      },
    },
    traits: [],
    powers: [
      {
        // Drags troops and projectiles to a point.
        id: 'gravityWell',
        name: 'Gravity Well',
        slot: 0,
        unlockTier: 1,
        targeting: 'point',
        cooldownMs: 14_000,
        windupMs: 500,
        cost: {},
        rangeMilli: 9000,
        radiusMilli: 3000,
        durationMs: 4000,
        behaviour: 'gravityWell',
        // How fast it draws her foes in, before what they shrug off.
        params: { pullMilliPerSec: 4000 },
      },
      {
        // Lifts the wreckage of a fallen building and throws it.
        id: 'wreckageHurl',
        name: 'Hurl',
        slot: 1,
        unlockTier: 2,
        targeting: 'point',
        cooldownMs: 15_000,
        windupMs: 1000,
        cost: {},
        rangeMilli: 10_000,
        radiusMilli: 1500,
        behaviour: 'wreckageHurl',
        // `reachMilli`: how near her the wreckage must lie. `liftMilli`: how high
        // she lifts it before she throws it.
        params: {
          damage: 220,
          knockback: 200_000,
          reachMilli: 6000,
          liftMilli: 3000,
          speedMilliPerSec: 12_000,
          wallDamagePermille: 2000,
        },
      },
      {
        // Pulls down a floating boulder for a huge crater.
        id: 'skyfall',
        name: 'Skyfall',
        slot: 2,
        unlockTier: 3,
        targeting: 'point',
        cooldownMs: 60_000,
        windupMs: 1000,
        cost: { starshards: 10 },
        rangeMilli: 12_000,
        radiusMilli: 3500,
        behaviour: 'skyfall',
        params: { damage: 450, fallMs: 1500, knockback: 480_000, wallDamagePermille: 2000 },
      },
    ],
    levels: paragonLevels({ hp: 650, damage: 40 }),
  },
  {
    id: 'solMaren',
    name: 'Sol Maren',
    title: 'Daybreak',
    archetype: 'Light guardian',
    layer: 'ground',
    speedMilliPerSec: 2000,
    // Placeholder sizes until her model is made.
    radiusMilli: 450,
    heightMilli: 1400,
    mass: 180,
    attack: {
      // A ray of sunlight, at troops on the ground and in the air.
      hits: 'both',
      rangeMilli: 4000,
      cooldownMs: 1000,
      windupMs: 300,
      delivery: { kind: 'instant', visual: 'dawnRay' },
    },
    traits: [],
    powers: [
      {
        // A barrier that blocks shots for 6 seconds: a ring of hardlight round
        // the spot, that stops every shot of her foes that would cross it.
        id: 'hardlightWall',
        name: 'Hardlight Wall',
        slot: 0,
        unlockTier: 1,
        targeting: 'point',
        cooldownMs: 16_000,
        windupMs: 500,
        cost: {},
        rangeMilli: 8000,
        radiusMilli: 2500,
        durationMs: 6000,
        behaviour: 'hardlightWall',
        params: {},
      },
      {
        // A healing pulse: her side's troops round her, and she, are healed at once.
        id: 'radiance',
        name: 'Radiance',
        slot: 1,
        unlockTier: 2,
        targeting: 'none',
        cooldownMs: 18_000,
        windupMs: 500,
        cost: {},
        radiusMilli: 4000,
        behaviour: 'radiance',
        params: { heal: 200 },
      },
      {
        // Nearby allies cannot be harmed for 4 seconds, and defenses are dazzled.
        id: 'dawnbreak',
        name: 'Dawnbreak',
        slot: 2,
        unlockTier: 3,
        targeting: 'none',
        cooldownMs: 60_000,
        windupMs: 750,
        cost: { starshards: 10 },
        // A little more than her reach, so that it dazzles the defense she fights.
        radiusMilli: 5000,
        durationMs: 4000,
        behaviour: 'dawnbreak',
        params: {},
      },
    ],
    levels: paragonLevels({ hp: 800, damage: 35 }),
  },
];

/**
 * The Invocations: the two of Ascension II, and the ones the later tiers
 * unlock. Numbers are placeholders for the balance thread.
 */
export const INVOCATIONS: readonly InvocationDef[] = [
  {
    // A falling shard: damage and a knockback crater.
    id: 'starstrike',
    name: 'Starstrike',
    unlockTier: 2,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 120 },
    prepareMs: 10_000,
    radiusMilli: 2500,
    behaviour: 'starstrike',
    params: { damage: 350, fallMs: 1000, knockback: 400_000 },
    upgrades: [
      { params: { damage: 385 }, researchCost: { aether: 240 }, researchMs: 30_000 },
      { params: { damage: 420 }, researchCost: { aether: 420 }, researchMs: 45_000 },
      { params: { damage: 455 }, researchCost: { aether: 640 }, researchMs: 60_000 },
      { params: { damage: 490 }, researchCost: { aether: 900 }, researchMs: 75_000 },
    ],
  },
  {
    // A zone that heals your troops.
    id: 'mendingLight',
    name: 'Mending Light',
    unlockTier: 2,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 100 },
    prepareMs: 10_000,
    radiusMilli: 3500,
    durationMs: 8000,
    behaviour: 'mendingLight',
    params: { healPerSecond: 40 },
    upgrades: [
      { params: { healPerSecond: 44 }, researchCost: { aether: 220 }, researchMs: 30_000 },
      { params: { healPerSecond: 48 }, researchCost: { aether: 380 }, researchMs: 45_000 },
      { params: { healPerSecond: 52 }, researchCost: { aether: 580 }, researchMs: 60_000 },
      { params: { healPerSecond: 56 }, researchCost: { aether: 820 }, researchMs: 75_000 },
    ],
  },
  {
    // A zone that raises the damage, move speed, attack speed and splash resilience of your troops.
    id: 'battleHymn',
    name: 'Battle Hymn',
    unlockTier: 3,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 140 },
    prepareMs: 12_000,
    radiusMilli: 4000,
    durationMs: 9000,
    behaviour: 'battleHymn',
    params: {
      damagePermille: 1450,
      speedPermille: 1350,
      attackSpeedPermille: 1250,
      damageTakenPermille: 800,
    },
    upgrades: [
      {
        params: {
          damagePermille: 1500,
          speedPermille: 1390,
          attackSpeedPermille: 1300,
          damageTakenPermille: 780,
        },
        researchCost: { aether: 280 },
        researchMs: 30_000,
      },
      {
        params: {
          damagePermille: 1550,
          speedPermille: 1430,
          attackSpeedPermille: 1350,
          damageTakenPermille: 760,
        },
        researchCost: { aether: 460 },
        researchMs: 45_000,
      },
      {
        params: {
          damagePermille: 1600,
          speedPermille: 1470,
          attackSpeedPermille: 1400,
          damageTakenPermille: 740,
        },
        researchCost: { aether: 680 },
        researchMs: 60_000,
      },
      {
        params: {
          damagePermille: 1650,
          speedPermille: 1510,
          attackSpeedPermille: 1450,
          damageTakenPermille: 720,
        },
        researchCost: { aether: 940 },
        researchMs: 75_000,
      },
    ],
  },
  {
    // Freezes the defenses in a zone for 4 seconds. Tuned numbers: it reaches 4
    // tiles from where it lands, where its first guess reached 3. Its 4 seconds
    // are the design's. Its reach moves a raid only a little: even at 4.5 tiles
    // it is worth a little less than a Mending Light. See docs/balance.md.
    id: 'stasis',
    name: 'Stasis',
    unlockTier: 4,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 180 },
    prepareMs: 15_000,
    radiusMilli: 4000,
    durationMs: 4000,
    behaviour: 'stasis',
    params: {},
    upgrades: [
      { params: {}, durationMs: 4400, researchCost: { aether: 360 }, researchMs: 30_000 },
      { params: {}, durationMs: 4800, researchCost: { aether: 540 }, researchMs: 45_000 },
      { params: {}, durationMs: 5200, researchCost: { aether: 760 }, researchMs: 60_000 },
      { params: {}, durationMs: 5600, researchCost: { aether: 1020 }, researchMs: 75_000 },
    ],
  },
  {
    // The ground shakes: structures lose a share of the strength they have left,
    // so Tremors alone never bring one down, and walls crack. Tuned numbers: 70%
    // of what is left, where the first guess was 25%. With it, a raid that brings
    // Tremors earns what one that brings Starstrikes does, a little more, as a
    // Tremor costs more. A piece of wall loses 75% of its full strength, where it
    // lost 60%, so that a wall still loses more than a building does. See
    // docs/balance.md.
    id: 'tremor',
    name: 'Tremor',
    unlockTier: 4,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 180 },
    prepareMs: 15_000,
    radiusMilli: 3500,
    behaviour: 'tremor',
    params: { sharePermille: 700, wallSharePermille: 750 },
    upgrades: [
      {
        params: { sharePermille: 730, wallSharePermille: 800 },
        researchCost: { aether: 360 },
        researchMs: 30_000,
      },
      {
        params: { sharePermille: 760, wallSharePermille: 850 },
        researchCost: { aether: 540 },
        researchMs: 45_000,
      },
      {
        params: { sharePermille: 790, wallSharePermille: 900 },
        researchCost: { aether: 760 },
        researchMs: 60_000,
      },
      {
        params: { sharePermille: 820, wallSharePermille: 950 },
        researchCost: { aether: 1020 },
        researchMs: 75_000,
      },
    ],
  },
  {
    // Low gravity: the caster's ground troops in it bound over walls and gain movement haste.
    id: 'lightstep',
    name: 'Lightstep',
    unlockTier: 3,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 140 },
    prepareMs: 12_000,
    radiusMilli: 4200,
    durationMs: 10_000,
    behaviour: 'lightstep',
    params: { leapMs: 800, speedPermille: 1250 },
    upgrades: [
      {
        params: { speedPermille: 1280 },
        durationMs: 11_000,
        researchCost: { aether: 280 },
        researchMs: 30_000,
      },
      {
        params: { speedPermille: 1310 },
        durationMs: 12_000,
        researchCost: { aether: 460 },
        researchMs: 45_000,
      },
      {
        params: { speedPermille: 1340 },
        durationMs: 13_000,
        researchCost: { aether: 680 },
        researchMs: 60_000,
      },
      {
        params: { speedPermille: 1370 },
        durationMs: 14_000,
        researchCost: { aether: 940 },
        researchMs: 75_000,
      },
    ],
  },
  {
    // Hides the caster's troops in it from every defense. Tuned numbers: it
    // reaches 5 tiles and lasts 12 seconds, where its first guess reached 3
    // for 6. At that size it is worth nearly what a Mending Light is, so the
    // bots bring it in turn with the other aids. See docs/balance.md.
    id: 'veil',
    name: 'Veil',
    unlockTier: 5,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 220 },
    prepareMs: 18_000,
    radiusMilli: 5000,
    durationMs: 12_000,
    behaviour: 'veil',
    params: {},
    upgrades: [
      { params: {}, durationMs: 13_000, researchCost: { aether: 440 }, researchMs: 30_000 },
      { params: {}, durationMs: 14_000, researchCost: { aether: 660 }, researchMs: 45_000 },
      { params: {}, durationMs: 15_000, researchCost: { aether: 880 }, researchMs: 60_000 },
      { params: {}, durationMs: 16_000, researchCost: { aether: 1120 }, researchMs: 75_000 },
    ],
  },
  {
    // A wide, forceful gale: throws units along, briefly disrupts enemy troops,
    // and reliably deflects shots flying through it.
    id: 'gust',
    name: 'Gust',
    unlockTier: 5,
    targeting: 'direction',
    cooldownMs: 0,
    cost: { aether: 200 },
    prepareMs: 18_000,
    radiusMilli: 4500,
    durationMs: 5000,
    behaviour: 'gust',
    params: { push: 360_000, everyMs: 500, stunMs: 350 },
    upgrades: [
      {
        params: { push: 400_000, stunMs: 400 },
        durationMs: 5500,
        researchCost: { aether: 400 },
        researchMs: 30_000,
      },
      {
        params: { push: 440_000, stunMs: 450 },
        durationMs: 6000,
        researchCost: { aether: 600 },
        researchMs: 45_000,
      },
      {
        params: { push: 480_000, stunMs: 500 },
        durationMs: 6500,
        researchCost: { aether: 820 },
        researchMs: 60_000,
      },
      {
        params: { push: 520_000, stunMs: 550 },
        durationMs: 7000,
        researchCost: { aether: 1060 },
        researchMs: 75_000,
      },
    ],
  },
];

/**
 * The three Warden powers. Effects and durations come from the Game design
 * tab. Costs and cooldowns are placeholders for the balance thread.
 */
export const WARDEN_POWERS: readonly WardenPowerDef[] = [
  {
    // Repairs one structure by 40% over 5 seconds.
    id: 'mend',
    name: 'Mend',
    targeting: 'structure',
    cooldownMs: 30_000,
    cost: { aether: 80 },
    durationMs: 5000,
    behaviour: 'mend',
    params: { repairPermille: 400 },
  },
  {
    // One structure cannot be harmed for 4 seconds.
    id: 'ward',
    name: 'Ward',
    targeting: 'structure',
    cooldownMs: 45_000,
    cost: { aether: 100 },
    durationMs: 4000,
    behaviour: 'ward',
    params: {},
  },
  {
    // Stuns raiders in a small circle for 1.5 seconds.
    id: 'thunderclap',
    name: 'Thunderclap',
    targeting: 'point',
    cooldownMs: 40_000,
    cost: { aether: 120 },
    radiusMilli: 2000,
    behaviour: 'thunderclap',
    params: { stunMs: 1500 },
  },
];
