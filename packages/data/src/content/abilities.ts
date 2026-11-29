import type { InvocationDef, ParagonDef, WardenPowerDef } from '../format.ts';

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
    levels: [{ hp: 800, damage: 50 }],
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
    levels: [{ hp: 1000, damage: 36 }],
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
    levels: [{ hp: 650, damage: 40 }],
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
    levels: [{ hp: 800, damage: 35 }],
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
  },
  {
    // A zone that raises the damage and the speed of your troops.
    id: 'battleHymn',
    name: 'Battle Hymn',
    unlockTier: 3,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 140 },
    prepareMs: 12_000,
    radiusMilli: 3500,
    durationMs: 8000,
    behaviour: 'battleHymn',
    params: { damagePermille: 1300, speedPermille: 1300 },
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
  },
  {
    // Low gravity: the caster's ground troops in it bound over walls in their way.
    id: 'lightstep',
    name: 'Lightstep',
    unlockTier: 3,
    targeting: 'point',
    cooldownMs: 0,
    cost: { aether: 140 },
    prepareMs: 12_000,
    radiusMilli: 3500,
    durationMs: 8000,
    behaviour: 'lightstep',
    params: { leapMs: 1000 },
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
  },
  {
    // A wind that is aimed: it throws every unit in it along, a beat at a time.
    id: 'gust',
    name: 'Gust',
    unlockTier: 5,
    targeting: 'direction',
    cooldownMs: 0,
    cost: { aether: 200 },
    prepareMs: 18_000,
    radiusMilli: 3500,
    durationMs: 4000,
    behaviour: 'gust',
    params: { push: 200_000, everyMs: 500 },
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
