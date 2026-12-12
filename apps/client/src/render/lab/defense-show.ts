/**
 * A show for the look lab: the later defenses stood on the meadow outside the
 * walls, each doing what it does. `?defenses` turns it on.
 *
 * The Ambush Coil lies hidden, wakes and rises, and then its lightning leaps
 * from one raider to the next, over and over. The Prism Tower's beam strikes
 * twice a second and splits where it lands. The Repulsor Pylon winds up and
 * pulses every few seconds, as it does in a match: its ring drops over the
 * wind-up and its wave goes out as the ring lands. The Star Orrery's rings
 * turn, each about its own slant, and twice a round light gathers among them
 * for a second before a star arcs out onto the meadow. The island's own Starheart sends out the
 * wave it has from Ascension IV, after its crystal gathers light. The Aether
 * Repeater is switched to its long reach and fires bolt after bolt at a
 * raider far in on the ground, then is switched to take in the air too and
 * fires at a flyer nearer by. The Sunlance's single beam stays on a
 * Tuskram and grows with every strike, then, switched to split, it breaks at
 * the Tuskram into four more beams. Those three raiders are the only ones
 * there: the lightning and the split beams strike where raiders would be.
 *
 * None of it is in the simulation. For any of these defenses that the game
 * data does not hold yet, the show brings a stand-in entry: enough for the
 * stage to draw it, and nothing a match could use.
 */
import type { GameData, StructureDef } from '@shattersky/data';
import {
  angleFromRadians,
  fixedFromFloat,
  type Facing,
  type ProjectileView,
  type SimEvent,
  type StructureView,
  type UnitView,
  type Vec3,
  type WorldView,
} from '@shattersky/protocol';
import { toFloat } from '../coords.ts';

export interface DefenseShow {
  /** The world with the defenses added, as they stand on this step. */
  view(world: WorldView, tick: number): WorldView;
  /** What the show makes happen on one step. */
  events(tick: number): SimEvent[];
}

interface Shown {
  readonly type: string;
  /** Tiles along each side of its footprint. */
  readonly size: number;
  /** How tall it stands, in tiles: the art thread's own measurement. */
  readonly height: number;
}

const DEFENSES: readonly Shown[] = [
  { type: 'ambushCoil', size: 2, height: 2.34 },
  { type: 'galeHorn', size: 2, height: 2.51 },
  { type: 'aetherRepeater', size: 3, height: 3.06 },
  { type: 'repulsorPylon', size: 2, height: 3.46 },
  { type: 'sunlance', size: 3, height: 6.11 },
  { type: 'shardScatterer', size: 2, height: 2.4 },
  { type: 'starOrrery', size: 3, height: 4.87 },
  { type: 'prismTower', size: 2, height: 5.2 },
];

/** One round of the show, in steps, and the moments within it. */
const ROUND = 200;
const COIL_WAKES = 80;
/** The coil has risen half a second after it wakes, and then strikes every 1.8 seconds. */
const COIL_RISES = 10;
const COIL_STRIKES = [96, 132, 168] as const;
/** The tower strikes twice a second for as long as raiders are near: here, in two spells. */
const TOWER_SPELLS = [
  [20, 70],
  [110, 190],
] as const;
const TOWER_EVERY = 10;
/**
 * Where the raiders that are struck would stand, from the defense: tiles in
 * toward the middle of the island, tiles along the row, and how high the
 * middle of each is. One of each is a flyer.
 */
const COIL_STRUCK = [
  [2.6, -0.7, 0.6],
  [3.5, 0.9, 0.6],
  [2.3, 2.3, 2.6],
  [3.4, 3.7, 0.6],
] as const;
const TOWER_STRUCK = [
  [3.0, 0, 0.6],
  [2.0, -1.5, 0.6],
  [4.2, -0.9, 0.6],
  [2.3, 1.5, 2.4],
  [4.0, 1.2, 0.6],
] as const;
/** A weapon's shots leave from this share of its structure's height. */
const SHOT_HEIGHT = 0.8;
const PYLON_FIRES = [40, 140] as const;
/** The pylon's wind-up in steps, and how far its wave reaches from its middle: the game data's own. */
const PYLON_WINDUP = 8;
const PYLON_REACH = 3.5;
/**
 * When the Star Orrery starts to wind up, and its shot: the game data's
 * wind-up of a second and speed of ten tiles a second, and where the star
 * comes down, inward from the Orrery and a little to one side, in tiles.
 */
const ORRERY_FIRES = [60, 160] as const;
const ORRERY_WINDUP = 20;
const ORRERY_SPEED = 10;
const ORRERY_AIM = [7, 1] as const;
/** The Orrery's star leaves from among its rings, at this share of its height. */
const ORRERY_MUZZLE = 0.73;
/** The game's pull downward, in tiles a second each second: arcs rise as high as it lets them. */
const GRAVITY = 20;
/** When the Starheart winds up its wave, its wind-up in steps, and how far the wave reaches. */
const HEART_FIRES = [70, 170] as const;
const HEART_WINDUP = 12;
const HEART_REACH = 5;
/**
 * The Aether Repeater's two spells: when each begins and ends, the mode it is
 * switched to for it, and the raider it fires at, as tiles in toward the
 * middle of the island, tiles along the row and how high: a Cragback far in
 * on the ground, then a Thunder Manta nearer by in the air. It fires every
 * 0.4 seconds at 28 tiles a second, the game data's own.
 */
const REPEATER_SPELLS = [
  { from: 24, to: 88, mode: 'longReach', raider: 'cragback', aim: [7.5, -1.5, 0] },
  { from: 120, to: 184, mode: 'skyAndGround', raider: 'thunderManta', aim: [4.5, 1.5, 2.6] },
] as const;
const REPEATER_EVERY = 8;
const REPEATER_SPEED = 28;
/** It is switched this many steps before a spell begins, so the switch is seen on its own. */
const REPEATER_SWITCH = 12;
/** It takes aim this many steps before a spell begins, so its head has turned before it fires. */
const REPEATER_AIMS = 8;
/**
 * The Sunlance's two spells: its single beam twice a second on a Tuskram,
 * growing with every strike, then its split beam once a second, breaking at
 * the Tuskram into four more where raiders would be. The Tuskram stands
 * this far in toward the middle of the island and along the row, in tiles.
 */
const SUNLANCE_SINGLE = { from: 20, to: 92, every: 10 } as const;
const SUNLANCE_SPLIT = { from: 116, to: 176, every: 20 } as const;
const SUNLANCE_AIM = [5.5, 0.5] as const;
const SUNLANCE_STRUCK = [
  [6.9, 1.8, 0.6],
  [6.4, -1.3, 0.6],
  [4.2, 2.3, 0.6],
  [7.6, -0.1, 2.4],
] as const;
/** A bolt is aimed at the middle of its raider, this high above where it stands. */
const RAIDER_MIDDLE = 0.6;
/** The gap left between one defense and the next, in tiles. */
const GAP = 1.6;
/** How far out from the island's middle they stand, as a step past where building stops. */
const PAST_BUILDINGS = 2.2;
/** Ids far above any the simulation hands out, and clear of the other shows'. */
const FIRST_ID = 9_800_000;

/** The game data with a stand-in entry for every later defense it does not hold yet. */
export function defenseData(data: GameData): GameData {
  const like = data.structures.find((structure) => structure.category === 'defense');
  if (like === undefined) return data;
  const extra: StructureDef[] = [];
  for (const shown of DEFENSES) {
    if (data.structures.some((structure) => structure.id === shown.type)) continue;
    extra.push({
      ...like,
      id: shown.type,
      name: shown.type,
      footprint: { w: shown.size, h: shown.size },
      heightMilli: Math.round(shown.height * 1000),
      topples: false,
    });
  }
  return { ...data, structures: [...data.structures, ...extra] };
}

/** Null when the island cannot be found. `bearing` is where the row's middle is, from east. */
export function createDefenseShow(
  world: WorldView,
  islandId: number,
  bearing: number,
): DefenseShow | null {
  const island = world.islands.find((one) => one.id === islandId);
  if (island === undefined) return null;
  // The island's own Starheart, four tiles wide: its middle, as the wave sets out from it.
  const heart = world.structures.find(
    (structure) => structure.island === islandId && structure.type === 'starheart',
  );
  const heartAt =
    heart === undefined
      ? null
      : {
          x: fixedFromFloat(heart.tile.tx + 2),
          y: fixedFromFloat(heart.tile.ty + 2),
        };
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const out = toFloat(island.buildRadius) + PAST_BUILDINGS;

  let along = 0;
  const places = DEFENSES.map((shown, i) => {
    const before = DEFENSES[i - 1];
    if (before !== undefined) along += before.size / 2 + GAP + shown.size / 2;
    return along;
  });
  const whole = along;

  const stands = DEFENSES.map((shown, i) => {
    const angle = bearing + ((places[i] ?? 0) - whole / 2) / out;
    const middleX = centreX + Math.cos(angle) * out;
    const middleZ = centreZ + Math.sin(angle) * out;
    const quarter = Math.round(angle / (Math.PI / 2));
    return {
      shown,
      id: FIRST_ID + i,
      angle,
      tx: Math.round(middleX - shown.size / 2),
      tz: Math.round(middleZ - shown.size / 2),
      // Its front looks out over the rim, as near as a quarter turn allows.
      facing: (((quarter % 4) + 4) % 4) as Facing,
    };
  });

  type Stand = (typeof stands)[number];
  /** The links of a chain from a defense to the raiders it would strike. `fork` splits it at the first. */
  const chain = (
    stand: Stand,
    struck: readonly (readonly [number, number, number])[],
    fork: boolean,
  ): { unit: number; from: Vec3; at: Vec3 }[] => {
    const middleX = stand.tx + stand.shown.size / 2;
    const middleZ = stand.tz + stand.shown.size / 2;
    const inX = -Math.cos(stand.angle);
    const inZ = -Math.sin(stand.angle);
    const points = struck.map(([inward, along, height]): Vec3 => ({
      x: fixedFromFloat(middleX + inX * inward - inZ * along),
      y: fixedFromFloat(middleZ + inZ * inward + inX * along),
      z: fixedFromFloat(height),
    }));
    const muzzle: Vec3 = {
      x: fixedFromFloat(middleX),
      y: fixedFromFloat(middleZ),
      z: fixedFromFloat(stand.shown.height * SHOT_HEIGHT),
    };
    return points.map((at, i) => ({
      unit: stand.id + 100 + i,
      from: i === 0 ? muzzle : ((fork ? points[0] : points[i - 1]) ?? muzzle),
      at,
    }));
  };

  // The Orrery's star: from among its rings to a spot on the meadow inside it.
  const orrery = stands.find((stand) => stand.shown.type === 'starOrrery');
  const star = (() => {
    if (orrery === undefined) return null;
    const middleX = orrery.tx + orrery.shown.size / 2;
    const middleZ = orrery.tz + orrery.shown.size / 2;
    const inX = -Math.cos(orrery.angle);
    const inZ = -Math.sin(orrery.angle);
    const [inward, along] = ORRERY_AIM;
    const toX = middleX + inX * inward - inZ * along;
    const toZ = middleZ + inZ * inward + inX * along;
    const flight = Math.max(
      1,
      Math.round((Math.hypot(toX - middleX, toZ - middleZ) / ORRERY_SPEED) * 20),
    );
    const seconds = flight / 20;
    return {
      from: {
        x: fixedFromFloat(middleX),
        y: fixedFromFloat(middleZ),
        z: fixedFromFloat(orrery.shown.height * ORRERY_MUZZLE),
      },
      to: { x: fixedFromFloat(toX), y: fixedFromFloat(toZ), z: fixedFromFloat(0) },
      flight,
      // As the simulation reckons it: the height a thrown thing rises in half its flight.
      apex: fixedFromFloat((GRAVITY * seconds * seconds) / 8),
    };
  })();
  /** The moment of the round the star left, if one is in the air now. */
  const starAloft = (moment: number): number | null => {
    if (star === null) return null;
    for (const fires of ORRERY_FIRES) {
      const leaves = fires + ORRERY_WINDUP;
      if (moment >= leaves && moment < leaves + star.flight) return leaves;
    }
    return null;
  };

  // The Repeater, the two raiders it fires at, and the flight of its bolts.
  const repeater = stands.find((stand) => stand.shown.type === 'aetherRepeater');
  const volleys = (() => {
    if (repeater === undefined) return [];
    const middleX = repeater.tx + repeater.shown.size / 2;
    const middleZ = repeater.tz + repeater.shown.size / 2;
    const inX = -Math.cos(repeater.angle);
    const inZ = -Math.sin(repeater.angle);
    const muzzle: Vec3 = {
      x: fixedFromFloat(middleX),
      y: fixedFromFloat(middleZ),
      z: fixedFromFloat(repeater.shown.height * SHOT_HEIGHT),
    };
    return REPEATER_SPELLS.map((spell, i) => {
      const [inward, along, height] = spell.aim;
      const x = middleX + inX * inward - inZ * along;
      const z = middleZ + inZ * inward + inX * along;
      const flight = Math.max(
        1,
        Math.round((Math.hypot(x - middleX, z - middleZ) / REPEATER_SPEED) * 20),
      );
      const fires: number[] = [];
      for (let at = spell.from; at <= spell.to; at += REPEATER_EVERY) fires.push(at);
      const raider: UnitView = {
        id: repeater.id + 200 + i,
        kind: 'raider',
        type: spell.raider,
        level: 1,
        owner: (island.owner + 1) % 4,
        island: islandId,
        squad: null,
        pos: { x: fixedFromFloat(x), y: fixedFromFloat(z) },
        height: fixedFromFloat(height),
        // Facing the Repeater.
        facing: angleFromRadians(Math.atan2(middleZ - z, middleX - x)),
        hp: 100,
        maxHp: 100,
        state: 'idle',
        target: null,
        formEndsTick: 0,
        bondUntilTick: 0,
      };
      const to: Vec3 = {
        x: raider.pos.x,
        y: raider.pos.y,
        z: fixedFromFloat(height + RAIDER_MIDDLE),
      };
      return { spell, raider, from: muzzle, to, flight, fires };
    });
  })();
  // The Sunlance, the Tuskram its beam stays on, and where its split beams strike.
  const sunlance = stands.find((stand) => stand.shown.type === 'sunlance');
  const lance = (() => {
    if (sunlance === undefined) return null;
    const middleX = sunlance.tx + sunlance.shown.size / 2;
    const middleZ = sunlance.tz + sunlance.shown.size / 2;
    const inX = -Math.cos(sunlance.angle);
    const inZ = -Math.sin(sunlance.angle);
    const place = (inward: number, along: number, height: number): Vec3 => ({
      x: fixedFromFloat(middleX + inX * inward - inZ * along),
      y: fixedFromFloat(middleZ + inZ * inward + inX * along),
      z: fixedFromFloat(height),
    });
    const [inward, along] = SUNLANCE_AIM;
    const foot = place(inward, along, 0);
    const raider: UnitView = {
      id: sunlance.id + 200,
      kind: 'raider',
      type: 'tuskram',
      level: 1,
      owner: (island.owner + 1) % 4,
      island: islandId,
      squad: null,
      pos: { x: foot.x, y: foot.y },
      height: fixedFromFloat(0),
      // Facing the Sunlance.
      facing: angleFromRadians(Math.atan2(-inZ, -inX)),
      hp: 100,
      maxHp: 100,
      state: 'idle',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
    const fires = (spell: { from: number; to: number; every: number }): number[] => {
      const at: number[] = [];
      for (let moment = spell.from; moment <= spell.to; moment += spell.every) at.push(moment);
      return at;
    };
    return {
      raider,
      from: place(0, 0, sunlance.shown.height * SHOT_HEIGHT),
      struck: place(inward, along, RAIDER_MIDDLE),
      others: SUNLANCE_STRUCK.map(([i, a, h]) => place(i, a, h)),
      single: fires(SUNLANCE_SINGLE),
      split: fires(SUNLANCE_SPLIT),
    };
  })();
  /** The Sunlance's mode, what it aims at, and its strikes in a row, at a moment of the round. */
  const lanceAt = (moment: number) => {
    const split = moment >= SUNLANCE_SPLIT.from - REPEATER_SWITCH;
    const single = moment >= SUNLANCE_SINGLE.from - REPEATER_SWITCH && !split;
    const aiming =
      (moment >= SUNLANCE_SINGLE.from - REPEATER_AIMS && moment <= SUNLANCE_SINGLE.to) ||
      (moment >= SUNLANCE_SPLIT.from - REPEATER_AIMS && moment <= SUNLANCE_SPLIT.to);
    const focus = aiming && !split ? (lance?.single.filter((at) => at <= moment).length ?? 0) : 0;
    return {
      mode: single ? 'single' : 'split',
      target: aiming ? (lance?.raider.id ?? null) : null,
      focus,
    };
  };
  /** The mode the Repeater is in at a moment of the round: the last it was switched to. */
  const repeaterMode = (moment: number): string => {
    let mode: string = REPEATER_SPELLS[REPEATER_SPELLS.length - 1]?.mode ?? 'longReach';
    for (const spell of REPEATER_SPELLS) {
      if (moment >= spell.from - REPEATER_SWITCH) mode = spell.mode;
    }
    return mode;
  };

  return {
    view(world: WorldView, tick: number): WorldView {
      const moment = tick % ROUND;
      const added: StructureView[] = stands.map((stand) => ({
        id: stand.id,
        type: stand.shown.type,
        owner: island.owner,
        island: islandId,
        tile: { tx: stand.tx, ty: stand.tz },
        facing: stand.facing,
        level: 1,
        hp: 100,
        maxHp: 100,
        state: 'active',
        stateEndsTick: null,
        hidden: stand.shown.type === 'ambushCoil' && moment < COIL_WAKES,
        target:
          stand === repeater
            ? (volleys.find(
                ({ spell, flight }) =>
                  moment >= spell.from - REPEATER_AIMS && moment <= spell.to + flight,
              )?.raider.id ?? null)
            : null,
        mode: stand === repeater ? repeaterMode(moment) : null,
        focus: 0,
        ...(stand === sunlance ? lanceAt(moment) : {}),
      }));
      // Each bolt of the Repeater's that is in the air now.
      const bolts: ProjectileView[] = [];
      for (const volley of volleys) {
        for (const fired of volley.fires) {
          if (moment < fired || moment >= fired + volley.flight) continue;
          bolts.push({
            id: (repeater?.id ?? 0) + 1000 + fired,
            visual: 'repeaterBolt',
            owner: island.owner,
            island: islandId,
            from: volley.from,
            to: volley.to,
            launchTick: tick - (moment - fired),
            landTick: tick - (moment - fired) + volley.flight,
            apex: fixedFromFloat(0),
            target: volley.raider.id,
          });
        }
      }
      const leftAt = starAloft(moment);
      const shots: ProjectileView[] =
        star === null || leftAt === null || orrery === undefined
          ? []
          : [
              {
                id: orrery.id + 50,
                visual: 'starRain',
                owner: island.owner,
                island: islandId,
                from: star.from,
                to: star.to,
                launchTick: tick - (moment - leftAt),
                landTick: tick - (moment - leftAt) + star.flight,
                apex: star.apex,
                target: null,
              },
            ];
      return {
        ...world,
        structures: [...world.structures, ...added],
        units: [
          ...world.units,
          ...volleys.map((volley) => volley.raider),
          ...(lance === null ? [] : [lance.raider]),
        ],
        projectiles: [...world.projectiles, ...shots, ...bolts],
      };
    },

    events(tick: number): SimEvent[] {
      const moment = tick % ROUND;
      const events: SimEvent[] = [];
      const coil = stands.find((stand) => stand.shown.type === 'ambushCoil');
      if (coil !== undefined && moment === COIL_WAKES) {
        events.push({
          tick,
          type: 'structureWoke',
          structure: coil.id,
          structureType: coil.shown.type,
          island: islandId,
          readyTick: tick + COIL_RISES,
        });
      }
      if (coil !== undefined && COIL_STRIKES.some((strikes) => strikes === moment)) {
        events.push({
          tick,
          type: 'chainStruck',
          visual: 'coilLightning',
          island: islandId,
          source: coil.id,
          links: chain(coil, COIL_STRUCK, false),
        });
      }
      const tower = stands.find((stand) => stand.shown.type === 'prismTower');
      if (
        tower !== undefined &&
        TOWER_SPELLS.some(
          ([from, to]) => moment >= from && moment <= to && (moment - from) % TOWER_EVERY === 0,
        )
      ) {
        events.push({
          tick,
          type: 'chainStruck',
          visual: 'prismBeam',
          island: islandId,
          source: tower.id,
          links: chain(tower, TOWER_STRUCK, true),
        });
      }
      if (orrery !== undefined && star !== null) {
        if (ORRERY_FIRES.some((fires) => fires === moment)) {
          events.push({
            tick,
            type: 'structureWindup',
            structure: orrery.id,
            structureType: orrery.shown.type,
            island: islandId,
            target: 0,
            strikeTick: tick + ORRERY_WINDUP,
          });
        }
        if (ORRERY_FIRES.some((fires) => fires + ORRERY_WINDUP === moment)) {
          events.push({
            tick,
            type: 'projectileFired',
            projectile: orrery.id + 50,
            visual: 'starRain',
            island: islandId,
            source: orrery.id,
            from: star.from,
            to: star.to,
            landTick: tick + star.flight,
          });
        }
        if (ORRERY_FIRES.some((fires) => fires + ORRERY_WINDUP + star.flight === moment)) {
          events.push({
            tick,
            type: 'projectileLanded',
            projectile: orrery.id + 50,
            visual: 'starRain',
            island: islandId,
            at: star.to,
          });
        }
      }
      if (repeater !== undefined) {
        for (const volley of volleys) {
          if (moment === volley.spell.from - REPEATER_SWITCH) {
            events.push({
              tick,
              type: 'structureModeSet',
              structure: repeater.id,
              structureType: repeater.shown.type,
              owner: island.owner,
              island: islandId,
              mode: volley.spell.mode,
            });
          }
          const projectile = (fired: number): number => repeater.id + 1000 + fired;
          if (volley.fires.includes(moment)) {
            events.push({
              tick,
              type: 'projectileFired',
              projectile: projectile(moment),
              visual: 'repeaterBolt',
              island: islandId,
              source: repeater.id,
              from: volley.from,
              to: volley.to,
              landTick: tick + volley.flight,
            });
          }
          if (volley.fires.includes(moment - volley.flight)) {
            events.push({
              tick,
              type: 'projectileLanded',
              projectile: projectile(moment - volley.flight),
              visual: 'repeaterBolt',
              island: islandId,
              at: volley.to,
            });
          }
        }
      }
      if (sunlance !== undefined && lance !== null) {
        for (const [mode, spell] of [
          ['single', SUNLANCE_SINGLE],
          ['split', SUNLANCE_SPLIT],
        ] as const) {
          if (moment !== spell.from - REPEATER_SWITCH) continue;
          events.push({
            tick,
            type: 'structureModeSet',
            structure: sunlance.id,
            structureType: sunlance.shown.type,
            owner: island.owner,
            island: islandId,
            mode,
          });
        }
        if (lance.single.includes(moment)) {
          // A beam strikes the moment it is fired.
          const projectile = sunlance.id + 1000 + moment;
          events.push(
            {
              tick,
              type: 'projectileFired',
              projectile,
              visual: 'sunlanceBeam',
              island: islandId,
              source: sunlance.id,
              from: lance.from,
              to: lance.struck,
              landTick: tick,
            },
            {
              tick,
              type: 'projectileLanded',
              projectile,
              visual: 'sunlanceBeam',
              island: islandId,
              at: lance.struck,
            },
          );
        }
        if (lance.split.includes(moment)) {
          events.push({
            tick,
            type: 'chainStruck',
            visual: 'sunlanceSplit',
            island: islandId,
            source: sunlance.id,
            links: [
              { unit: lance.raider.id, from: lance.from, at: lance.struck },
              ...lance.others.map((at, i) => ({
                unit: sunlance.id + 210 + i,
                from: lance.struck,
                at,
              })),
            ],
          });
        }
      }
      if (heart !== undefined && heartAt !== null) {
        if (HEART_FIRES.some((fires) => fires === moment)) {
          events.push({
            tick,
            type: 'structureWindup',
            structure: heart.id,
            structureType: heart.type,
            island: islandId,
            target: 0,
            strikeTick: tick + HEART_WINDUP,
          });
        }
        if (HEART_FIRES.some((fires) => fires + HEART_WINDUP === moment)) {
          events.push({
            tick,
            type: 'pulseStruck',
            visual: 'starheartPulse',
            island: islandId,
            source: heart.id,
            at: heartAt,
            radius: fixedFromFloat(HEART_REACH),
          });
        }
      }
      const pylon = stands.find((stand) => stand.shown.type === 'repulsorPylon');
      if (pylon === undefined) return events;
      if (PYLON_FIRES.some((fires) => fires === moment)) {
        return [
          ...events,
          {
            tick,
            type: 'structureWindup',
            structure: pylon.id,
            structureType: pylon.shown.type,
            island: islandId,
            // Nobody is there to set it off: only the wind-up is wanted.
            target: 0,
            strikeTick: tick + PYLON_WINDUP,
          },
        ];
      }
      if (PYLON_FIRES.some((fires) => fires + PYLON_WINDUP === moment)) {
        return [
          ...events,
          {
            tick,
            type: 'pulseStruck',
            visual: 'repulsorWave',
            island: islandId,
            source: pylon.id,
            at: {
              x: fixedFromFloat(pylon.tx + pylon.shown.size / 2),
              y: fixedFromFloat(pylon.tz + pylon.shown.size / 2),
            },
            radius: fixedFromFloat(PYLON_REACH),
          },
        ];
      }
      return events;
    },
  };
}
