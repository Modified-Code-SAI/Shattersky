/**
 * A show for the look lab: the seven later defenses stood on the meadow
 * outside the walls, each doing what it does. `?defenses` turns it on.
 *
 * The Ambush Coil lies hidden, wakes and rises, over and over. The Repulsor
 * Pylon fires every few seconds, so that its ring drops and climbs back. The
 * Star Orrery's rings turn, each about its own slant.
 *
 * None of it is in the simulation. These defenses are not in the game data
 * yet, so the show brings stand-in entries for them: enough for the stage to
 * draw them, and nothing a match could use.
 */
import type { GameData, StructureDef } from '@shattersky/data';
import {
  fixedFromFloat,
  type Facing,
  type SimEvent,
  type StructureView,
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
];

/** One round of the show, in steps, and the moments within it. */
const ROUND = 200;
const COIL_WAKES = 80;
const PYLON_FIRES = [40, 140] as const;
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
      tx: Math.round(middleX - shown.size / 2),
      tz: Math.round(middleZ - shown.size / 2),
      // Its front looks out over the rim, as near as a quarter turn allows.
      facing: (((quarter % 4) + 4) % 4) as Facing,
    };
  });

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
        target: null,
      }));
      return { ...world, structures: [...world.structures, ...added] };
    },

    events(tick: number): SimEvent[] {
      const moment = tick % ROUND;
      if (!PYLON_FIRES.some((fires) => fires === moment)) return [];
      const pylon = stands.find((stand) => stand.shown.type === 'repulsorPylon');
      if (pylon === undefined) return [];
      // A shot that goes nowhere: only the firing is wanted.
      const top = {
        x: fixedFromFloat(pylon.tx + pylon.shown.size / 2),
        y: fixedFromFloat(pylon.tz + pylon.shown.size / 2),
        z: fixedFromFloat(pylon.shown.height),
      };
      return [
        {
          tick,
          type: 'projectileFired',
          projectile: FIRST_ID + 500 + Math.floor(tick / 10),
          visual: 'none',
          island: islandId,
          source: pylon.id,
          from: top,
          to: top,
          landTick: tick + 1,
        },
      ];
    },
  };
}
