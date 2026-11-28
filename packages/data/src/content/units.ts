import type { UnitDef } from '../format.ts';

/**
 * The units in the game so far: the three of the reference corner. Roles,
 * squad sizes and capacity come from the Game design tab. Hit points and
 * damage are set by the balance runs: see docs/balance.md. Attack timings
 * are tied to the animation clips. Costs and training times wait for the
 * economy and are still first guesses.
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
];
