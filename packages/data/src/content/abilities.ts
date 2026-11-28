import type { InvocationDef, ParagonDef, WardenPowerDef } from '../format.ts';

/**
 * The first Paragon, for the milestone 1 reference corner. Powers and their
 * unlock tiers come from the Game design tab. Numbers are placeholders for the
 * balance thread.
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
    levels: [{ hp: 1400, damage: 70 }],
  },
];

/**
 * The two Invocations of Ascension II, as the first examples of the format.
 * Numbers are placeholders for the balance thread.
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
    params: { damage: 300, fallMs: 1000, knockback: 400_000 },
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
