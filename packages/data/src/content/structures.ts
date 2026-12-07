import type { StructureDef } from '../format.ts';
import { grown } from './levels.ts';

/**
 * The structures in the game so far: the Starheart, walls, the gate, the
 * defenses, the collectors and stores of all three resources, the War Hall,
 * the Muster Field, the Sky Dock, the Paragon Sanctum, the Wisp Lodge, the
 * Invocation Forge, the Garrison Hall, the Research Spire and the traps.
 * Footprints follow the Game design tab (walls one tile, most buildings 2 by 2
 * or 3 by 3, the Starheart 4 by 4).
 *
 * Heights are measured from the art, in thousandths of a tile, for the
 * structures that have a model. Hit points and damage are set by the balance
 * runs, at level 1: see docs/balance.md. Levels 2 to 5 follow the one rule in
 * levels.ts, and what else a level changes is written out beside it. Costs,
 * build times, production and storage wait for the economy and are still
 * first guesses.
 */
export const STRUCTURES: readonly StructureDef[] = [
  {
    id: 'starheart',
    name: 'Starheart',
    category: 'core',
    unlockTier: 1,
    footprint: { w: 4, h: 4 },
    heightMilli: 4820,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    stores: ['skystone', 'aether', 'starshards'],
    // The slow trickle of Starshards.
    produces: 'starshards',
    // From Ascension IV it lets a pulse go when raiders on foot come close,
    // as the Repulsor Pylon does: it harms them a little and throws them
    // back. The numbers are placeholders for the balance thread.
    weapon: {
      hits: 'ground',
      // Counted from its side: the wave reaches 5 tiles from its middle.
      rangeMilli: 3000,
      cooldownMs: 6000,
      windupMs: 600,
      delivery: { kind: 'pulse', visual: 'starheartPulse' },
      // Sends a Kindling (mass 40) off at 7.5 tiles a second.
      knockback: 300_000,
    },
    weaponFromLevel: 4,
    // One level for each Ascension tier. What Ascension costs and how long it
    // takes is in the ascension list, not here.
    levels: [
      {
        hp: 2700,
        cost: {},
        buildMs: 0,
        producedPerMinute: 3,
        storage: { skystone: 500, aether: 500, starshards: 50 },
      },
      {
        hp: 3000,
        cost: {},
        buildMs: 0,
        producedPerMinute: 3,
        storage: { skystone: 800, aether: 800, starshards: 60 },
      },
      {
        hp: 3600,
        cost: {},
        buildMs: 0,
        producedPerMinute: 4,
        storage: { skystone: 1200, aether: 1200, starshards: 80 },
      },
      {
        hp: 4300,
        cost: {},
        buildMs: 0,
        producedPerMinute: 4,
        storage: { skystone: 1600, aether: 1600, starshards: 100 },
        damage: 20,
      },
      {
        hp: 5000,
        cost: {},
        buildMs: 0,
        producedPerMinute: 5,
        storage: { skystone: 2000, aether: 2000, starshards: 120 },
        damage: 26,
      },
    ],
  },
  {
    id: 'wall',
    name: 'Wall',
    category: 'wall',
    unlockTier: 1,
    footprint: { w: 1, h: 1 },
    // To the top of the battlements.
    heightMilli: 1550,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: false,
    maxCount: [40, 70, 100, 130, 160],
    // A squad of Kindlings needs six seconds to break one. A Tuskram at the
    // end of a long run needs one blow.
    levels: grown({ hp: 600, cost: { skystone: 10 }, buildMs: 0 }),
  },
  {
    // A wall piece your own units walk through. To raiders it is a wall.
    id: 'gate',
    name: 'Gate',
    category: 'wall',
    unlockTier: 1,
    footprint: { w: 1, h: 1 },
    // To the top of the gate pillars.
    heightMilli: 2050,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: false,
    passableByOwner: true,
    maxCount: [4, 6, 8, 10, 12],
    levels: grown({ hp: 720, cost: { skystone: 20 }, buildMs: 0 }),
  },
  {
    id: 'boltTurret',
    name: 'Bolt Turret',
    category: 'defense',
    unlockTier: 1,
    footprint: { w: 2, h: 2 },
    heightMilli: 2900,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [2, 3, 4, 5, 6],
    weapon: {
      hits: 'ground',
      rangeMilli: 6000,
      cooldownMs: 600,
      windupMs: 100,
      delivery: { kind: 'projectile', speedMilliPerSec: 18_000, arc: false, visual: 'bolt' },
    },
    levels: grown({ hp: 580, cost: { skystone: 120 }, buildMs: 10_000, damage: 18 }),
  },
  {
    id: 'watchspire',
    name: 'Watchspire',
    category: 'defense',
    unlockTier: 1,
    footprint: { w: 2, h: 2 },
    heightMilli: 6890,
    topples: true,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 2, 3, 4, 4],
    weapon: {
      hits: 'both',
      rangeMilli: 9000,
      cooldownMs: 1400,
      windupMs: 200,
      delivery: { kind: 'projectile', speedMilliPerSec: 22_000, arc: false, visual: 'spireShot' },
    },
    levels: grown({ hp: 660, cost: { skystone: 180 }, buildMs: 15_000, damage: 54 }),
  },
  {
    // A heavy armored corner tower that anchors adjacent walls and gates with
    // Bastion Rampart plating while firing brisk defensive bolts at ground foes.
    id: 'bastionTower',
    name: 'Bastion Tower',
    category: 'defense',
    unlockTier: 3,
    footprint: { w: 2, h: 2 },
    heightMilli: 4200,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 2, 3, 4],
    weapon: {
      hits: 'ground',
      rangeMilli: 5500,
      cooldownMs: 1050,
      windupMs: 150,
      delivery: { kind: 'projectile', speedMilliPerSec: 19_000, arc: false, visual: 'bolt' },
    },
    levels: grown({ hp: 920, cost: { skystone: 190 }, buildMs: 14_000, damage: 24 }),
  },
  {
    // Lobs slow boulders that burst on the ground and throw troops about. It
    // cannot aim at anything close by, and a squad on the move is gone from
    // where the boulder comes down.
    id: 'cometcaster',
    name: 'Cometcaster',
    category: 'defense',
    unlockTier: 2,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 2210,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 1, 2, 2, 3],
    weapon: {
      hits: 'ground',
      rangeMilli: 8000,
      minRangeMilli: 3000,
      cooldownMs: 3500,
      windupMs: 500,
      delivery: { kind: 'projectile', speedMilliPerSec: 9000, arc: true, visual: 'cometShot' },
      splashRadiusMilli: 1500,
      // Sends a Kindling (mass 40) back at 4 tiles a second.
      knockback: 160_000,
    },
    levels: grown({ hp: 740, cost: { skystone: 240 }, buildMs: 20_000, damage: 35 }),
  },
  {
    // The answer to whatever flies: one heavy bolt at a time, and nothing at
    // all for an army on foot. A Warden can build it a tier before the first
    // flyer comes, and has to choose it over a defense that would help against
    // the raid in front of them. Its reach is two tiles short of a
    // Watchspire's on purpose: a healer that keeps well behind its troops is
    // out of it until they push in, and at nine tiles it was shot down in a
    // few seconds wherever it flew. The count grows with the tier because the
    // number of Thunder Mantas an army can hold does.
    id: 'stormpiercer',
    name: 'Stormpiercer',
    category: 'defense',
    unlockTier: 2,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 3530,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 1, 2, 3, 4],
    weapon: {
      hits: 'air',
      rangeMilli: 7000,
      cooldownMs: 2000,
      windupMs: 300,
      delivery: { kind: 'projectile', speedMilliPerSec: 24_000, arc: false, visual: 'stormBolt' },
    },
    levels: grown({ hp: 620, cost: { skystone: 200 }, buildMs: 18_000, damage: 140 }),
  },
  {
    // A horn that does not turn: it blows the way it faces, so it is aimed
    // when it is built. Its wind does no harm and shoves whatever is light
    // enough: a Kindling flies 10 tiles a second and lands 5 tiles away, a
    // Thunder Manta is nudged off its line, and a Cragback, a Skywhale or a
    // Colossus hardly feels it. Near the rim it blows troops off the island.
    // It costs light swarms a raid now and then and tips no other: see
    // docs/balance.md.
    id: 'galeHorn',
    name: 'Gale Horn',
    category: 'defense',
    unlockTier: 3,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 2510,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 1, 2, 2],
    weapon: {
      hits: 'both',
      // Counted from the side it faces: with the half of its own base, the
      // wind reaches 6 tiles from its middle, and is 4 wide there.
      rangeMilli: 5000,
      cooldownMs: 3000,
      windupMs: 500,
      delivery: { kind: 'cone', widthMilli: 4000, fixed: true, wind: true, visual: 'galeWind' },
      // Under 450,000, where a Skywhale (mass 900) would begin to move.
      knockback: 420_000,
    },
    levels: grown({ hp: 520, cost: { skystone: 260 }, buildMs: 20_000, damage: 0 }),
  },
  {
    // A burst of shrapnel in a cone, at the nearest raider on the ground or
    // in the air. It goes through whoever stands in front, so a tank does not
    // shield the squad behind it. With two of these and two Gale Horns a
    // tier V stronghold gives up 1.5 Sigils to the average army.
    id: 'shardScatterer',
    name: 'Shard Scatterer',
    category: 'defense',
    unlockTier: 5,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 2400,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 0, 0, 2],
    weapon: {
      hits: 'both',
      rangeMilli: 4500,
      cooldownMs: 2200,
      windupMs: 300,
      delivery: { kind: 'cone', widthMilli: 3500, visual: 'shardBurst' },
    },
    levels: grown({ hp: 700, cost: { skystone: 420, aether: 120 }, buildMs: 30_000, damage: 55 }),
  },
  {
    // Watches the whole raid. It sleeps until raiders worth 40 army capacity
    // stand on the island at once, and then lobs falling stars at the thick
    // of them, wherever they are. A mass landing wakes it; a raid that comes
    // in small waves never does. First tuned numbers: with the first guesses
    // (900 hit points, 70 a star) raids at tier V earned 0.80 Sigils, and
    // 1.17 with it silenced. What cost them was its damage, not its push or
    // the size of its blast: see docs/balance.md.
    id: 'starOrrery',
    name: 'Star Orrery',
    category: 'defense',
    unlockTier: 5,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 4870,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 0, 0, 1],
    weapon: {
      hits: 'ground',
      // Anywhere on the island.
      rangeMilli: 64_000,
      cooldownMs: 5000,
      windupMs: 1000,
      delivery: { kind: 'projectile', speedMilliPerSec: 10_000, arc: true, visual: 'starRain' },
      splashRadiusMilli: 2500,
      // Sends a Kindling (mass 40) flying at 3 tiles a second.
      knockback: 120_000,
    },
    massWatch: { wakeCapacity: 40 },
    levels: grown({ hp: 700, cost: { skystone: 460, aether: 160 }, buildMs: 34_000, damage: 20 }),
  },
  {
    // A long gun that fires bolt after bolt, and burns Aether for every one.
    // Its Warden picks how it fights: far along the ground, or nearer but at
    // flyers too. Against a long push it keeps on hitting for as long as the
    // stores last. An empty Aether store or a Stasis silences it. First tuned
    // numbers: 8 a bolt, where it was 16, and one at tier V, where it was two.
    // At the first guesses two of them took raids at tier V from 1.06 Sigils
    // to 0.67. Its reach and its rate of fire are as they came: what cost was
    // its damage. See docs/balance.md.
    id: 'aetherRepeater',
    name: 'Aether Repeater',
    category: 'defense',
    unlockTier: 4,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3060,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 0, 1, 1],
    weapon: {
      hits: 'ground',
      rangeMilli: 11_000,
      cooldownMs: 400,
      windupMs: 100,
      delivery: {
        kind: 'projectile',
        speedMilliPerSec: 28_000,
        arc: false,
        visual: 'repeaterBolt',
      },
    },
    modes: [
      { id: 'longReach', name: 'Long reach' },
      {
        id: 'skyAndGround',
        name: 'Sky and ground',
        weapon: {
          hits: 'both',
          rangeMilli: 7000,
          cooldownMs: 400,
          windupMs: 100,
          delivery: {
            kind: 'projectile',
            speedMilliPerSec: 28_000,
            arc: false,
            visual: 'repeaterBolt',
          },
        },
      },
    ],
    // 5 Aether a second while it fires.
    shotCost: { aether: 2 },
    levels: grown({ hp: 900, cost: { skystone: 420, aether: 140 }, buildMs: 28_000, damage: 8 }, [
      { damage: 9 },
      { damage: 10 },
      { damage: 11 },
      { damage: 12 },
    ]),
  },
  {
    // A tall lens that turns sunlight into a beam, on the ground and in the
    // air. Its Warden picks how it fights. In its single mode the beam stays
    // on one raider and grows stronger with every strike, which melts a tank
    // or a Paragon and wastes itself on a swarm. In its split mode it reaches
    // five raiders at once, which thins a swarm and barely scratches a tank.
    // First tuned numbers: 3 a strike, where it was 18, and one at tier V,
    // where it was two. At the first guesses one of them took raids at tier IV
    // from 1.24 Sigils to 0.75. Its growth on one raider, up to four times, is
    // as it came: what cost was its damage. See docs/balance.md.
    id: 'sunlance',
    name: 'Sunlance',
    category: 'defense',
    unlockTier: 4,
    footprint: { w: 3, h: 3 },
    // Measured from its model, to the end of its fall.
    heightMilli: 6110,
    topples: true,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 0, 1, 1],
    weapon: {
      hits: 'both',
      rangeMilli: 8000,
      cooldownMs: 500,
      windupMs: 100,
      delivery: { kind: 'instant', visual: 'sunlanceBeam' },
      // Half as strong again with every strike in a row, up to four times as
      // strong from the seventh, three seconds after the first.
      focus: { stepPermille: 500, maxPermille: 4000 },
    },
    modes: [
      { id: 'single', name: 'Single beam' },
      {
        id: 'split',
        name: 'Split beam',
        weapon: {
          hits: 'both',
          rangeMilli: 8000,
          cooldownMs: 1000,
          windupMs: 100,
          // The raider it is aimed at and the four nearest to it.
          delivery: {
            kind: 'chain',
            jumps: 4,
            jumpRangeMilli: 3000,
            fork: true,
            visual: 'sunlanceSplit',
          },
        },
      },
    ],
    levels: grown({ hp: 1000, cost: { skystone: 480, aether: 180 }, buildMs: 30_000, damage: 3 }, [
      { damage: 4 },
      { damage: 5 },
      { damage: 6 },
      { damage: 7 },
    ]),
  },
  {
    // A ring drops down the pylon and a shockwave goes out all round it:
    // everyone on the ground within its reach is thrown straight away from
    // it, and off the island where the rim is near. It harms little. A flyer
    // passes over it, and what is heavy enough stands. It costs a swarm that
    // fights hand to hand a raid now and then and tips no other: see
    // docs/balance.md.
    id: 'repulsorPylon',
    name: 'Repulsor Pylon',
    category: 'defense',
    unlockTier: 4,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 3460,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 0, 1, 2],
    weapon: {
      hits: 'ground',
      // Counted from its side: the wave reaches 3.5 tiles from its middle.
      rangeMilli: 2500,
      // Its ring starts to drop the moment a raider is in reach, and the wave
      // goes when it lands. The next comes 5 seconds after the last began.
      cooldownMs: 5000,
      windupMs: 400,
      delivery: { kind: 'pulse', visual: 'repulsorWave' },
      // Sends a Kindling (mass 40) off at 10 tiles a second.
      knockback: 400_000,
    },
    levels: grown({ hp: 800, cost: { skystone: 380 }, buildMs: 25_000, damage: 12 }),
  },
  {
    // It lies sunk in the ground, where raiders cannot see it and walk right
    // over it. When one comes close it rises in half a second, and then its
    // lightning strikes the nearest raider and leaps on to three more. A
    // squad that walks in bunched up pays for it. A cheap scout sent ahead
    // wakes it early. First tuned numbers: with the first guesses (600 hit
    // points, 40 a stroke) it cost a raid at tier III a quarter of a Sigil by
    // itself. Now it surprises a squad and is quick to bring down once seen.
    id: 'ambushCoil',
    name: 'Ambush Coil',
    category: 'defense',
    unlockTier: 3,
    footprint: { w: 2, h: 2 },
    // Measured from its model, risen.
    heightMilli: 2340,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: true,
    maxCount: [0, 0, 1, 2, 2],
    weapon: {
      hits: 'both',
      rangeMilli: 5000,
      cooldownMs: 1800,
      windupMs: 200,
      delivery: { kind: 'chain', jumps: 3, jumpRangeMilli: 2500, visual: 'coilLightning' },
    },
    // It wakes well inside its reach, so whoever woke it is already in it.
    ambush: { wakeRangeMilli: 3000, riseMs: 500 },
    levels: grown({ hp: 380, cost: { skystone: 280, aether: 60 }, buildMs: 20_000, damage: 20 }),
  },
  {
    // A beam at the nearest raider that splits there, to the four raiders
    // nearest that one within two tiles of it, on the ground and in the air.
    // It strikes lightly and twice a second, so a swarm in a huddle melts.
    // Its reach is short: a Glintshot or a Flarecaster shoots it from outside.
    // First tuned numbers: a little lighter than the first guesses (620 hit
    // points, 9 a stroke), which cost a raid less than the Ambush Coil did.
    id: 'prismTower',
    name: 'Prism Tower',
    category: 'defense',
    unlockTier: 3,
    footprint: { w: 2, h: 2 },
    // Measured from its model. It falls as the Watchspire does.
    heightMilli: 5200,
    topples: true,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 1, 1, 2],
    weapon: {
      hits: 'both',
      rangeMilli: 3500,
      cooldownMs: 500,
      windupMs: 100,
      delivery: {
        kind: 'chain',
        jumps: 4,
        jumpRangeMilli: 2000,
        fork: true,
        visual: 'prismBeam',
      },
    },
    levels: grown({ hp: 480, cost: { skystone: 300, aether: 80 }, buildMs: 22_000, damage: 7 }, [
      { damage: 8 },
      { damage: 9 },
      { damage: 10 },
      { damage: 11 },
    ]),
  },
  {
    id: 'quarry',
    name: 'Quarry',
    category: 'resource',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    heightMilli: 3530,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [2, 3, 4, 5, 6],
    produces: 'skystone',
    levels: grown({ hp: 360, cost: { skystone: 80 }, buildMs: 8000, producedPerMinute: 240 }, [
      { producedPerMinute: 290 },
      { producedPerMinute: 340 },
      { producedPerMinute: 390 },
      { producedPerMinute: 440 },
    ]),
  },
  {
    id: 'aetherWell',
    name: 'Aether Well',
    category: 'resource',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3480,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [2, 3, 4, 5, 6],
    produces: 'aether',
    levels: grown({ hp: 360, cost: { skystone: 80 }, buildMs: 8000, producedPerMinute: 200 }, [
      { producedPerMinute: 240 },
      { producedPerMinute: 280 },
      { producedPerMinute: 320 },
      { producedPerMinute: 360 },
    ]),
  },
  {
    id: 'stoneVault',
    name: 'Stone Vault',
    category: 'resource',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    heightMilli: 3240,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 2, 2, 3, 4],
    stores: ['skystone'],
    levels: grown(
      { hp: 480, cost: { skystone: 100 }, buildMs: 10_000, storage: { skystone: 1500 } },
      [
        { storage: { skystone: 2000 } },
        { storage: { skystone: 2500 } },
        { storage: { skystone: 3000 } },
        { storage: { skystone: 3500 } },
      ],
    ),
  },
  {
    id: 'aetherCistern',
    name: 'Aether Cistern',
    category: 'resource',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3450,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 2, 2, 3, 4],
    stores: ['aether'],
    levels: grown(
      { hp: 480, cost: { skystone: 100 }, buildMs: 10_000, storage: { aether: 1500 } },
      [
        { storage: { aether: 2000 } },
        { storage: { aether: 2500 } },
        { storage: { aether: 3000 } },
        { storage: { aether: 3500 } },
      ],
    ),
  },
  {
    // The prize target: one to a stronghold, and it holds what rivals most want.
    id: 'shardReliquary',
    name: 'Shard Reliquary',
    category: 'resource',
    unlockTier: 2,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 4200,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 1, 1, 1, 1],
    stores: ['starshards'],
    levels: grown(
      { hp: 400, cost: { skystone: 200 }, buildMs: 15_000, storage: { starshards: 100 } },
      [
        { storage: { starshards: 125 } },
        { storage: { starshards: 150 } },
        { storage: { starshards: 175 } },
        { storage: { starshards: 200 } },
      ],
    ),
  },
  {
    id: 'warHall',
    name: 'War Hall',
    category: 'army',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    heightMilli: 3320,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    role: 'trainsSquads',
    levels: grown({ hp: 560, cost: { skystone: 150 }, buildMs: 12_000 }),
  },
  {
    // Where the army stands. While one stands, its Warden's army has the
    // capacity of their tier. Flat and empty in the middle, and solid to
    // walkers all the same. Every number but the size is a placeholder for the
    // balance thread.
    id: 'musterField',
    name: 'Muster Field',
    category: 'army',
    unlockTier: 1,
    footprint: { w: 4, h: 4 },
    // Measured from its model.
    heightMilli: 2380,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    role: 'mustersArmy',
    levels: grown({ hp: 480, cost: { skystone: 100 }, buildMs: 8000 }),
  },
  {
    // Where the skyship moors. A raid is launched from one that stands and
    // works, and its level says how long the skyship recharges afterwards.
    // Every number but the size is a placeholder for the balance thread.
    id: 'skyDock',
    name: 'Sky Dock',
    category: 'army',
    unlockTier: 1,
    footprint: { w: 4, h: 4 },
    // Measured from its model.
    heightMilli: 3580,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    role: 'launchesRaids',
    levels: grown(
      { hp: 560, cost: { skystone: 120 }, buildMs: 10_000, skyshipRechargeMs: 60_000 },
      [
        { skyshipRechargeMs: 55_000 },
        { skyshipRechargeMs: 50_000 },
        { skyshipRechargeMs: 45_000 },
        { skyshipRechargeMs: 40_000 },
      ],
    ),
  },
  {
    // The Paragon's home. It stands at the door, and comes back to life there
    // while the Sanctum stands and works. Every number but the size is a
    // placeholder for the balance thread.
    id: 'paragonSanctum',
    name: 'Paragon Sanctum',
    category: 'army',
    unlockTier: 1,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3220,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    role: 'homesParagon',
    levels: grown({ hp: 560, cost: { skystone: 100 }, buildMs: 10_000 }),
  },
  {
    // Home of the builder Wisps. While standing and operational, speeds up all
    // building construction and upgrades on your island by +15% per lodge level
    // (capped at +75% at level 5).
    id: 'wispLodge',
    name: 'Wisp Lodge',
    category: 'army',
    unlockTier: 1,
    footprint: { w: 2, h: 2 },
    // Measured from its model.
    heightMilli: 2250,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [1, 1, 1, 1, 1],
    levels: grown({ hp: 320, cost: { skystone: 60 }, buildMs: 6000 }),
  },
  {
    // Prepares Invocations. Its level says how many its Warden may carry, from
    // 2 when it is first built at tier II up to 5 at tier V. Every number but
    // the slots is a placeholder for the balance thread.
    id: 'invocationForge',
    name: 'Invocation Forge',
    category: 'army',
    unlockTier: 2,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3370,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 1, 1, 1, 1],
    role: 'preparesInvocations',
    levels: [
      { hp: 640, cost: { skystone: 200, aether: 100 }, buildMs: 15_000, invocationSlots: 2 },
      { hp: 720, cost: { skystone: 260, aether: 140 }, buildMs: 17_500, invocationSlots: 2 },
      { hp: 800, cost: { skystone: 350, aether: 200 }, buildMs: 20_000, invocationSlots: 3 },
      { hp: 960, cost: { skystone: 500, aether: 350 }, buildMs: 25_000, invocationSlots: 4 },
      { hp: 1120, cost: { skystone: 700, aether: 500 }, buildMs: 30_000, invocationSlots: 5 },
    ],
  },
  {
    // Holds defending squads, the Warden's own or a partner's, which come out
    // of its door when raiders come close. Its level says how much army
    // capacity it holds. Every number but the size is a placeholder for the
    // balance thread.
    id: 'garrisonHall',
    name: 'Garrison Hall',
    category: 'army',
    unlockTier: 3,
    footprint: { w: 3, h: 3 },
    // Measured from its model.
    heightMilli: 3050,
    topples: false,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 0, 1, 1, 1],
    role: 'holdsGarrison',
    levels: grown(
      { hp: 720, cost: { skystone: 300, aether: 150 }, buildMs: 20_000, garrisonCapacity: 10 },
      [
        { garrisonCapacity: 12 },
        { garrisonCapacity: 14 },
        { garrisonCapacity: 16 },
        { garrisonCapacity: 18 },
      ],
    ),
  },
  {
    // Researches the next level of one unit type or Invocation at a time. The
    // design does not say which tier unlocks it. Nothing can be researched at
    // tier I, since levels run only as far as the tier, so it comes with tier
    // II. The tallest building, and the only one of its kind that topples.
    // Every number but the size is a placeholder for the balance thread.
    id: 'researchSpire',
    name: 'Research Spire',
    category: 'army',
    unlockTier: 2,
    footprint: { w: 3, h: 3 },
    // Measured from its model. This is how far it reaches when it falls.
    heightMilli: 6960,
    topples: true,
    countsForDestruction: true,
    hiddenFromRaiders: false,
    maxCount: [0, 1, 1, 1, 1],
    role: 'researches',
    levels: grown({ hp: 560, cost: { skystone: 250, aether: 150 }, buildMs: 15_000 }),
  },
  {
    // A small blast against ground troops. Raiders cannot see it until one of
    // them steps close. The numbers are placeholders for the balance thread.
    id: 'snapmine',
    name: 'Snapmine',
    category: 'trap',
    unlockTier: 1,
    footprint: { w: 1, h: 1 },
    // Flat to the ground.
    heightMilli: 100,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [2, 3, 4, 5, 6],
    trap: {
      hits: 'ground',
      triggerRadiusMilli: 1000,
      fuseMs: 300,
      radiusMilli: 1500,
      effect: { kind: 'blast', knockback: 100_000 },
      rearmCost: { skystone: 15 },
    },
    levels: grown({ hp: 1, cost: { skystone: 40 }, buildMs: 0, damage: 60 }),
  },
  {
    // Flings light troops the way it faces. Near the rim it throws them off
    // the island. The numbers are placeholders for the balance thread.
    id: 'launchPlate',
    name: 'Launch Plate',
    category: 'trap',
    unlockTier: 2,
    footprint: { w: 1, h: 1 },
    // Flat to the ground. Measured from its model.
    heightMilli: 120,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [0, 2, 2, 3, 4],
    trap: {
      hits: 'ground',
      triggerRadiusMilli: 700,
      fuseMs: 150,
      radiusMilli: 1000,
      effect: { kind: 'launch', push: 500_000 },
      rearmCost: { skystone: 20 },
    },
    levels: [{ hp: 1, cost: { skystone: 80 }, buildMs: 0 }],
  },
  {
    // A blast in the air, and nothing at all for troops on foot. It is the
    // answer to a flock: a Stormpiercer brings flyers down one bolt at a time,
    // and this hurts every one that is over it when it goes off.
    id: 'skyburstMine',
    name: 'Skyburst Mine',
    category: 'trap',
    unlockTier: 3,
    footprint: { w: 1, h: 1 },
    // Measured from its model. It lies flat to the ground.
    heightMilli: 110,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [0, 0, 2, 2, 3],
    trap: {
      hits: 'air',
      triggerRadiusMilli: 1500,
      fuseMs: 400,
      radiusMilli: 3000,
      effect: { kind: 'blast' },
      rearmCost: { skystone: 30 },
    },
    levels: grown({ hp: 1, cost: { skystone: 80 }, buildMs: 0, damage: 150 }),
  },
  {
    // A large blast with heavy knockback, against troops on foot. Its fuse is
    // a little longer than a Snapmine's, so that more of a squad has come
    // close by the time it goes off. First tuned numbers: with the first
    // guess of 140 damage, raids at tier III earned 1.34 Sigils, and 1.43
    // with it silenced. Its throw cost nothing that can be read: its damage
    // did. It still hits a little harder than a Snapmine. See docs/balance.md.
    id: 'greatCharge',
    name: 'Great Charge',
    category: 'trap',
    unlockTier: 3,
    footprint: { w: 1, h: 1 },
    // Measured from its model. It lies flat to the ground.
    heightMilli: 150,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [0, 0, 1, 1, 2],
    trap: {
      hits: 'ground',
      triggerRadiusMilli: 1000,
      fuseMs: 500,
      radiusMilli: 2500,
      effect: { kind: 'blast', knockback: 350_000 },
      rearmCost: { skystone: 40 },
    },
    levels: grown({ hp: 1, cost: { skystone: 120 }, buildMs: 0, damage: 65 }),
  },
  {
    // Pulls the troops on foot near it into a vortex and holds them there for
    // a few seconds, packed together for whatever blasts them next. Its first
    // numbers were read at tier IV and kept: with it or silenced, raids earned
    // 1.37 Sigils. See docs/balance.md.
    id: 'whirlwindSnare',
    name: 'Whirlwind Snare',
    category: 'trap',
    unlockTier: 4,
    footprint: { w: 1, h: 1 },
    // Measured from its model. It lies flat to the ground.
    heightMilli: 140,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [0, 0, 0, 1, 2],
    trap: {
      hits: 'ground',
      triggerRadiusMilli: 1000,
      fuseMs: 250,
      radiusMilli: 2500,
      effect: { kind: 'vortex', holdMs: 3000, pullMilliPerSec: 2000 },
      rearmCost: { skystone: 40 },
    },
    levels: [{ hp: 1, cost: { skystone: 150 }, buildMs: 0 }],
  },
  {
    // Ghostly Phasewalkers come out of it and fight for the island until they
    // fade. First tuned numbers: two for 8 seconds, where it was three for 12.
    // At the first guesses two cages took raids at tier V from 0.83 Sigils to
    // 0.67. See docs/balance.md.
    id: 'phantomCage',
    name: 'Phantom Cage',
    category: 'trap',
    unlockTier: 5,
    footprint: { w: 1, h: 1 },
    // Measured from its model. It lies flat to the ground.
    heightMilli: 140,
    topples: false,
    countsForDestruction: false,
    hiddenFromRaiders: true,
    maxCount: [0, 0, 0, 0, 2],
    trap: {
      hits: 'ground',
      triggerRadiusMilli: 1000,
      fuseMs: 500,
      radiusMilli: 1500,
      effect: { kind: 'phantoms', unitType: 'phasewalker', count: 2, lifeMs: 8000 },
      rearmCost: { skystone: 60 },
    },
    levels: [{ hp: 1, cost: { skystone: 200 }, buildMs: 0 }],
  },
];
