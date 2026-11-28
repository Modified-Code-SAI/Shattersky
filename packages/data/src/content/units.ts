import type { UnitDef } from '../format.ts';

/**
 * The units in the game so far: the three of the reference corner, the three
 * that deal with walls in a way of their own, the three that fly (the Thunder
 * Manta, the Mendwing, which heals, and the Skywhale) and the Siege Tortoise. Roles, squad
 * sizes and capacity come from the Game design tab. Hit points and damage are
 * set by the balance runs: see docs/balance.md. Attack timings are tied to
 * the animation clips. Costs and training times wait for the economy and are
 * still first guesses. So is every number of the Tuskram, the Vaulter, the
 * Phasewalker, the Thunder Manta, the Mendwing, the Skywhale and the Siege
 * Tortoise, which no balance run has played yet.
 *
 * Sizes follow the art: a tile is about one doorway tall, and a Kindling
 * stands 0.52 of a tile high, a Glintshot 0.85 and a Cragback 1.18. Nobody
 * sees over a wall, so a Glintshot lobs its shot over in an arc.
 */
export const UNITS: readonly UnitDef[] = [
  {
    id: 'kindling',
    name: 'Kindling',
    role: 'Melee swarm',
    unlockTier: 1,
    squadSize: 5,
    capacity: 5,
    slot: 'army',
    layer: 'ground',
    seeks: 'nearest',
    speedMilliPerSec: 3000,
    radiusMilli: 250,
    heightMilli: 520,
    mass: 40,
    attack: {
      hits: 'ground',
      rangeMilli: 250,
      cooldownMs: 800,
      windupMs: 450,
      delivery: { kind: 'melee' },
    },
    traits: [],
    trainMs: 5000,
    levels: [{ hp: 80, damage: 15, cost: { aether: 40 } }],
  },
  {
    id: 'glintshot',
    name: 'Glintshot',
    role: 'Ranged',
    unlockTier: 1,
    squadSize: 4,
    capacity: 4,
    slot: 'army',
    layer: 'ground',
    seeks: 'nearest',
    speedMilliPerSec: 2200,
    radiusMilli: 250,
    heightMilli: 850,
    mass: 50,
    attack: {
      hits: 'both',
      rangeMilli: 4500,
      cooldownMs: 1000,
      windupMs: 500,
      // Slow enough that the arc tops a wall on the way to a target at full range.
      delivery: { kind: 'projectile', speedMilliPerSec: 8000, arc: true, visual: 'glintBolt' },
    },
    traits: [],
    trainMs: 6000,
    levels: [{ hp: 36, damage: 11, cost: { aether: 50 } }],
  },
  {
    id: 'cragback',
    name: 'Cragback',
    role: 'Tank',
    unlockTier: 2,
    squadSize: 1,
    capacity: 5,
    slot: 'army',
    layer: 'ground',
    seeks: 'defenses',
    speedMilliPerSec: 1400,
    radiusMilli: 400,
    heightMilli: 1180,
    mass: 600,
    attack: {
      hits: 'ground',
      rangeMilli: 350,
      cooldownMs: 1500,
      windupMs: 750,
      delivery: { kind: 'melee' },
    },
    traits: [{ kind: 'knockbackResist', permille: 700 }],
    trainMs: 8000,
    levels: [{ hp: 750, damage: 45, cost: { aether: 90 } }],
  },
  {
    id: 'tuskram',
    name: 'Tuskram',
    role: 'Wall breaker',
    unlockTier: 2,
    squadSize: 1,
    capacity: 3,
    slot: 'army',
    layer: 'ground',
    seeks: 'walls',
    speedMilliPerSec: 3400,
    radiusMilli: 450,
    heightMilli: 900,
    mass: 300,
    attack: {
      hits: 'ground',
      rangeMilli: 300,
      cooldownMs: 1000,
      windupMs: 500,
      delivery: { kind: 'melee' },
      bonusAgainst: [{ category: 'wall', permille: 4000 }],
    },
    // A run of four tiles doubles its blow, and one of eight or more trebles it.
    traits: [{ kind: 'chargesBlows', perTilePermille: 250, maxPermille: 2000 }],
    trainMs: 6000,
    levels: [{ hp: 320, damage: 60, cost: { aether: 60 } }],
  },
  {
    // The first unit that flies. Walls, traps on the ground and everything
    // that hits only the ground are nothing to it, and it drops its eggs on
    // the defenses from straight above. It is slow, and what does shoot at
    // the air has all the time it needs.
    id: 'thunderManta',
    name: 'Thunder Manta',
    role: 'Air bomber',
    unlockTier: 3,
    squadSize: 1,
    capacity: 5,
    slot: 'army',
    layer: 'air',
    seeks: 'defenses',
    speedMilliPerSec: 1600,
    radiusMilli: 600,
    // Measured from its model, which is 1.6 tiles across.
    heightMilli: 840,
    flyHeightMilli: 3000,
    mass: 200,
    attack: {
      hits: 'ground',
      // It has to be all but over its target.
      rangeMilli: 500,
      cooldownMs: 2500,
      windupMs: 600,
      delivery: { kind: 'projectile', speedMilliPerSec: 5000, arc: false, visual: 'blastEgg' },
      splashRadiusMilli: 1200,
    },
    traits: [],
    trainMs: 12_000,
    levels: [{ hp: 420, damage: 110, cost: { aether: 200 } }],
  },
  {
    id: 'vaulter',
    name: 'Vaulter',
    role: 'Wall jumper',
    unlockTier: 3,
    squadSize: 1,
    capacity: 5,
    slot: 'army',
    layer: 'ground',
    seeks: 'defenses',
    speedMilliPerSec: 2600,
    radiusMilli: 300,
    heightMilli: 1000,
    mass: 90,
    attack: {
      hits: 'ground',
      rangeMilli: 400,
      cooldownMs: 950,
      windupMs: 450,
      delivery: { kind: 'melee' },
    },
    traits: [{ kind: 'leapsWalls', leapMs: 1000 }],
    trainMs: 8000,
    levels: [{ hp: 380, damage: 55, cost: { aether: 110 } }],
  },
  {
    // A healer that flies. It keeps by whoever on the ground is wounded and
    // mends them, a few at a time, and it cannot fight at all. What shoots at
    // the air brings it down quickly.
    id: 'mendwing',
    name: 'Mendwing',
    role: 'Flying healer',
    unlockTier: 4,
    squadSize: 1,
    capacity: 10,
    slot: 'army',
    layer: 'air',
    seeks: 'woundedAllies',
    speedMilliPerSec: 2600,
    radiusMilli: 400,
    // Measured from its model.
    heightMilli: 890,
    // A little under the Thunder Manta, nearer the troops it tends.
    flyHeightMilli: 2600,
    mass: 100,
    traits: [
      {
        kind: 'mendsAllies',
        rangeMilli: 3000,
        radiusMilli: 1500,
        // Tied to its clip, which is 1167 ms long with the mend at 607 ms.
        cooldownMs: 1500,
        windupMs: 600,
      },
    ],
    trainMs: 15_000,
    levels: [{ hp: 300, damage: 0, heal: 45, cost: { aether: 250 } }],
  },
  {
    id: 'phasewalker',
    name: 'Phasewalker',
    role: 'Infiltrator',
    unlockTier: 4,
    squadSize: 1,
    capacity: 6,
    slot: 'army',
    layer: 'ground',
    seeks: 'nearest',
    speedMilliPerSec: 2800,
    radiusMilli: 300,
    heightMilli: 950,
    mass: 80,
    attack: {
      hits: 'ground',
      rangeMilli: 300,
      cooldownMs: 850,
      windupMs: 400,
      delivery: { kind: 'melee' },
    },
    traits: [{ kind: 'blinksThroughWalls', blinkMs: 400 }],
    trainMs: 9000,
    levels: [{ hp: 420, damage: 70, cost: { aether: 140 } }],
  },
  {
    id: 'skywhale',
    name: 'Skywhale',
    role: 'Heavy flyer',
    unlockTier: 4,
    squadSize: 1,
    capacity: 20,
    slot: 'army',
    layer: 'air',
    seeks: 'nearest',
    // Heavy, and still a little quicker than the Thunder Manta.
    speedMilliPerSec: 1800,
    // It is 3 tiles long. Measured from its model, like its height.
    radiusMilli: 1200,
    heightMilli: 2060,
    // Above the Thunder Manta, so that the two do not fly through each other.
    flyHeightMilli: 3400,
    mass: 900,
    attack: {
      // Its breath rolls over the ground. It cannot fight another flyer.
      hits: 'ground',
      rangeMilli: 2000,
      // Tied to its clip, which is 1667 ms long with the breath at 867 ms.
      cooldownMs: 2500,
      windupMs: 850,
      // From its middle the cone is 3.3 tiles long: its own radius, its
      // range and a tenth of a tile to spare. It is 3 wide at the end.
      delivery: { kind: 'cone', widthMilli: 3000, visual: 'whaleBreath' },
    },
    traits: [],
    trainMs: 30_000,
    levels: [{ hp: 1600, damage: 90, cost: { aether: 700 } }],
  },
  {
    id: 'siegeTortoise',
    name: 'Siege Tortoise',
    role: 'Siege',
    unlockTier: 5,
    squadSize: 1,
    // It takes the siege slot, and none of the army's capacity.
    capacity: 0,
    slot: 'siege',
    layer: 'ground',
    seeks: 'core',
    speedMilliPerSec: 1400,
    radiusMilli: 1000,
    heightMilli: 1600,
    mass: 1200,
    attack: {
      hits: 'ground',
      rangeMilli: 400,
      cooldownMs: 1500,
      windupMs: 750,
      delivery: { kind: 'melee' },
    },
    // The squad in its howdah may be any of the design's but a Skywhale or a Colossus.
    traits: [{ kind: 'walksThroughWalls' }, { kind: 'carriesSquad', capacity: 10 }],
    trainMs: 20000,
    levels: [{ hp: 2600, damage: 150, cost: { skystone: 300, aether: 300 } }],
  },
];
