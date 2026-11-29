import type { UnitDef } from '../format.ts';
import { researched } from './levels.ts';

/**
 * The units in the game so far: the three of the reference corner, the three
 * that deal with walls in a way of their own, the three that fly (the Thunder
 * Manta, the Mendwing, which heals, and the Skywhale), the Magpie, the
 * Flarecaster and the Colossus, and the Siege Tortoise. Roles, squad sizes and
 * capacity come from the Game design tab. Hit points and damage are set by the
 * balance runs, at level 1: see docs/balance.md. Levels 2 to 5 follow the one
 * rule in levels.ts. Attack timings are tied to the animation clips. Costs and
 * training times wait for the economy and are still first guesses. So is every
 * number of the Siege Tortoise, which the balance runs have not tuned yet.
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
    levels: researched({ hp: 80, damage: 15, cost: { aether: 40 } }, 5),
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
    levels: researched({ hp: 36, damage: 11, cost: { aether: 50 } }, 4),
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
    levels: researched({ hp: 750, damage: 45, cost: { aether: 90 } }, 5),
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
      // Six times its damage to a wall: 240, against 40 to a building. It is
      // brought to open the way, not to pull the stronghold down.
      bonusAgainst: [{ category: 'wall', permille: 6000 }],
    },
    // A run of four tiles doubles its blow, and one of eight or more trebles it.
    traits: [{ kind: 'chargesBlows', perTilePermille: 250, maxPermille: 2000 }],
    trainMs: 6000,
    levels: researched({ hp: 400, damage: 40, cost: { aether: 60 } }, 3),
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
    levels: researched({ hp: 420, damage: 110, cost: { aether: 200 } }, 5),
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
    // Slight for its capacity, on purpose. Ten of them leap every wall and
    // fell the defenses one after another, and nothing in the game stops
    // that yet: the Great Charge that is meant to is still to come.
    traits: [{ kind: 'leapsWalls', leapMs: 1000 }],
    trainMs: 8000,
    levels: researched({ hp: 320, damage: 38, cost: { aether: 110 } }, 5),
  },
  {
    // A healer that flies. It keeps by whoever on the ground is wounded and
    // mends them, a few at a time, and it cannot fight at all. What shoots at
    // the air brings it down quickly, so it mends from four and a half tiles
    // back: far enough to be out of a Stormpiercer's reach while its troops
    // work on the outer buildings.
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
        rangeMilli: 4500,
        radiusMilli: 1500,
        // Tied to its clip, which is 1167 ms long with the mend at 607 ms.
        cooldownMs: 1500,
        windupMs: 600,
      },
    ],
    trainMs: 15_000,
    levels: researched({ hp: 480, damage: 0, heal: 60, cost: { aether: 250 } }, 10),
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
    // One body that no wall slows and no burst catches five at a time is
    // worth far more than its numbers look: at 420 and 70 it won seven
    // comparisons in ten.
    traits: [{ kind: 'blinksThroughWalls', blinkMs: 400 }],
    trainMs: 9000,
    levels: researched({ hp: 340, damage: 50, cost: { aether: 140 } }, 6),
  },
  {
    // The looter. It runs past everything to the collectors and the stores,
    // tears them down twice as fast as anything else, and is gone from where
    // a Cometcaster's boulder comes down. Any defense that can reach it makes
    // short work of it.
    id: 'magpie',
    name: 'Magpie',
    role: 'Looter',
    unlockTier: 2,
    squadSize: 4,
    capacity: 4,
    slot: 'army',
    layer: 'ground',
    seeks: 'resources',
    speedMilliPerSec: 4500,
    radiusMilli: 250,
    heightMilli: 600,
    mass: 35,
    attack: {
      hits: 'ground',
      rangeMilli: 250,
      cooldownMs: 650,
      windupMs: 300,
      delivery: { kind: 'melee' },
      bonusAgainst: [{ category: 'resource', permille: 2000 }],
    },
    traits: [],
    trainMs: 5500,
    levels: researched({ hp: 60, damage: 12, cost: { aether: 45 } }, 4),
  },
  {
    // One caster whose shot bursts: it hurts every building and wall around
    // the one it aimed at, and shoves light defenders back. It is slow to
    // shoot and easy to bring down. Not tuned yet: tier III is not.
    id: 'flarecaster',
    name: 'Flarecaster',
    role: 'Splash caster',
    unlockTier: 3,
    squadSize: 1,
    capacity: 4,
    slot: 'army',
    layer: 'ground',
    seeks: 'nearest',
    speedMilliPerSec: 2000,
    radiusMilli: 300,
    heightMilli: 950,
    mass: 80,
    attack: {
      hits: 'ground',
      rangeMilli: 4000,
      cooldownMs: 1250,
      windupMs: 700,
      // Lobbed over walls, as a Glintshot's bolt is.
      delivery: { kind: 'projectile', speedMilliPerSec: 7000, arc: true, visual: 'flareShot' },
      splashRadiusMilli: 1200,
      knockback: 50_000,
    },
    traits: [],
    trainMs: 9000,
    levels: researched({ hp: 160, damage: 34, cost: { aether: 80 } }, 4),
  },
  {
    // A walking fortress that takes a quarter of a tier V army's room. Nothing
    // pushes it and no Launch Plate throws it. One body takes a burst once
    // where five Cragbacks take it five times, so it has fewer hit points
    // than the Cragbacks that would fill its room: at 4200 and 280 it won 73%
    // of its comparisons. A first tuning only, since tier V is not finished.
    id: 'colossus',
    name: 'Colossus',
    role: 'Heavy armour',
    unlockTier: 5,
    squadSize: 1,
    capacity: 25,
    slot: 'army',
    layer: 'ground',
    seeks: 'nearest',
    speedMilliPerSec: 1100,
    radiusMilli: 800,
    heightMilli: 2400,
    mass: 4000,
    attack: {
      hits: 'ground',
      rangeMilli: 500,
      cooldownMs: 1850,
      windupMs: 1050,
      delivery: { kind: 'melee' },
    },
    traits: [{ kind: 'knockbackResist', permille: 1000 }, { kind: 'immuneToLaunch' }],
    trainMs: 20_000,
    levels: researched({ hp: 2700, damage: 180, cost: { aether: 450 } }, 25),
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
    // One body for the room of four Thunder Mantas. A Skyburst Mine hurts it
    // once where it hurts them four times, and a Stormpiercer needs fifteen
    // bolts for it, so it is the flyer to send in first.
    levels: researched({ hp: 2000, damage: 150, cost: { aether: 700 } }, 20),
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
    // Tuned numbers: 1500 hit points and 80 damage, where its first guess had
    // 2600 and 150. With those a tier V raid that brought one, with a squad
    // aboard, earned 2.21 Sigils where it earned 1.54 without; with these, 1.92.
    // See docs/balance.md.
    levels: researched({ hp: 1500, damage: 80, cost: { skystone: 300, aether: 300 } }, 0),
  },
];
