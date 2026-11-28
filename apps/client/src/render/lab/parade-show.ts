/**
 * A show for the look lab: one of every troop the art thread has modelled,
 * and the Paragon, stood side by side on the meadow to be judged together.
 * `?parade` turns it on.
 *
 * Each one stands, walks a few steps out, strikes a few times and walks
 * back, over and over, so that its standing, walking and striking can all be
 * looked at. Flyers do the same in the air.
 *
 * None of it is in the simulation. Most of these troops are not in the game
 * data yet, so the show brings stand-in entries for them: enough for the
 * stage to draw them, and nothing a match could use.
 */
import type { GameData, UnitDef } from '@shattersky/data';
import {
  angleFromRadians,
  fixedFromFloat,
  type SimEvent,
  type UnitView,
  type WorldView,
} from '@shattersky/protocol';
import { toFloat } from '../coords.ts';

export interface ParadeShow {
  /** The world with the parade added, as it stands on this step. */
  view(world: WorldView, tick: number): WorldView;
  /** What the show makes happen on one step. */
  events(tick: number): SimEvent[];
}

/** How long each attack clip is and when its blow lands, by type, from the model list. */
export type AttackTimes = Readonly<Record<string, { hitMs: number; durationMs: number }>>;

interface Marcher {
  readonly type: string;
  readonly paragon?: true;
  /** Half its width where it stands, in tiles. */
  readonly half: number;
  /** How tall it is, in tiles. */
  readonly height: number;
  readonly flies?: true;
}

/** Everyone in the parade, smallest first. The sizes are the art thread's own measurements. */
const MARCHERS: readonly Marcher[] = [
  { type: 'kindling', half: 0.25, height: 0.52 },
  { type: 'magpie', half: 0.25, height: 0.6 },
  { type: 'glintshot', half: 0.3, height: 0.85 },
  { type: 'mendwing', half: 0.4, height: 0.89, flies: true },
  { type: 'flarecaster', half: 0.3, height: 0.95 },
  { type: 'phasewalker', half: 0.3, height: 0.95 },
  { type: 'vaulter', half: 0.3, height: 1 },
  { type: 'tuskram', half: 0.45, height: 0.9 },
  { type: 'cragback', half: 0.45, height: 1.18 },
  { type: 'thunderManta', half: 0.8, height: 0.84, flies: true },
  { type: 'orrinVale', paragon: true, half: 0.6, height: 1.6 },
  { type: 'siegeTortoise', half: 1, height: 1.72 },
  { type: 'colossus', half: 0.9, height: 2.4 },
  { type: 'skywhale', half: 0.9, height: 2.06, flies: true },
];

/** One round of the show, in steps, and the moments within it. */
const ROUND = 320;
const WALKS_OUT = 60;
const WALKS_BACK = 230;
/** The gap left between one marcher and the next, in tiles. */
const GAP = 0.9;
/** How far out from the island's middle the row stands, as a step past where building stops. */
const PAST_BUILDINGS = 1.2;
/** How high a flyer flies, in tiles: the height the game will give it. */
const FLYING = 3;
const STEPS_A_SECOND = 20;
/** Ids far above any the simulation hands out, and clear of the garrison show's. */
const FIRST_ID = 9_500_000;

/**
 * The game data with a stand-in entry for every marcher it does not hold
 * yet. Only the look lab uses it.
 */
export function paradeData(data: GameData, times: AttackTimes): GameData {
  const like = data.units[0];
  if (like === undefined) return data;
  const extra: UnitDef[] = [];
  for (const marcher of MARCHERS) {
    if (marcher.paragon === true) continue;
    if (data.units.some((unit) => unit.id === marcher.type)) continue;
    const time = times[marcher.type] ?? { hitMs: 600, durationMs: 1200 };
    extra.push({
      ...like,
      id: marcher.type,
      name: marcher.type,
      role: 'Stand-in for the parade',
      layer: marcher.flies === true ? 'air' : 'ground',
      radiusMilli: Math.round(Math.min(marcher.half, 1.2) * 1000),
      heightMilli: Math.round(marcher.height * 1000),
      // The blow in the clip lands when the clip means it to.
      attack: {
        hits: 'ground',
        rangeMilli: 500,
        windupMs: time.hitMs,
        cooldownMs: time.durationMs + 600,
        delivery: { kind: 'melee' },
      },
    });
  }
  return { ...data, units: [...data.units, ...extra] };
}

/** Null when the island cannot be found. `bearing` is where the row's middle is, from east. */
export function createParadeShow(
  world: WorldView,
  islandId: number,
  bearing: number,
  times: AttackTimes,
): ParadeShow | null {
  const island = world.islands.find((one) => one.id === islandId);
  if (island === undefined) return null;
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const out = toFloat(island.buildRadius) + PAST_BUILDINGS;
  const room = toFloat(island.rimRadius) - out - 0.8;
  const target = world.structures.find((structure) => structure.island === islandId)?.id ?? 0;

  // Where each stands along the row, measured along the ground from its middle.
  const places: number[] = [];
  let along = 0;
  MARCHERS.forEach((marcher, i) => {
    const before = MARCHERS[i - 1];
    if (before !== undefined) along += before.half + GAP + marcher.half;
    places.push(along);
  });
  const whole = along;

  const posts = MARCHERS.map((marcher, i) => {
    const angle = bearing + ((places[i] ?? 0) - whole / 2) / out;
    // It walks at the pace its legs are made for, and no further than the meadow goes.
    const pace = Math.min(3, marcher.height * 1.67);
    const far = Math.min(room, 1 + marcher.height);
    const strike = times[marcher.type] ?? { hitMs: 600, durationMs: 1200 };
    return {
      marcher,
      angle,
      far,
      walkSteps: Math.max(4, Math.round((far / pace) * STEPS_A_SECOND)),
      strikeSteps: Math.max(10, Math.round(((strike.durationMs + 600) / 1000) * STEPS_A_SECOND)),
    };
  });

  const unitAt = (tick: number, index: number): UnitView | null => {
    const post = posts[index];
    if (post === undefined) return null;
    const moment = tick % ROUND;
    let share = 0;
    let state: UnitView['state'] = 'idle';
    let inward = false;
    if (moment >= WALKS_OUT && moment < WALKS_BACK) {
      share = Math.min(1, (moment - WALKS_OUT) / post.walkSteps);
      state = share < 1 ? 'moving' : 'attacking';
    } else if (moment >= WALKS_BACK) {
      share = Math.max(0, 1 - (moment - WALKS_BACK) / post.walkSteps);
      state = share > 0 ? 'moving' : 'idle';
      inward = share > 0;
    }
    const from = out + share * post.far;
    const facing = inward ? post.angle + Math.PI : post.angle;
    return {
      id: FIRST_ID + index,
      kind: post.marcher.paragon === true ? 'paragon' : 'raider',
      type: post.marcher.type,
      level: 1,
      owner: island.owner,
      island: islandId,
      squad: null,
      pos: {
        x: fixedFromFloat(centreX + Math.cos(post.angle) * from),
        y: fixedFromFloat(centreZ + Math.sin(post.angle) * from),
      },
      height: fixedFromFloat(post.marcher.flies === true ? FLYING : 0),
      facing: angleFromRadians(Math.atan2(Math.sin(facing), Math.cos(facing))),
      hp: 100,
      maxHp: 100,
      state,
      target: null,
      formEndsTick: 0,
    };
  };

  return {
    view(world: WorldView, tick: number): WorldView {
      const units = posts.flatMap((_, index) => unitAt(tick, index) ?? []);
      return { ...world, units: [...world.units, ...units] };
    },

    events(tick: number): SimEvent[] {
      const moment = tick % ROUND;
      const events: SimEvent[] = [];
      posts.forEach((post, index) => {
        const began = WALKS_OUT + post.walkSteps;
        // The last blow is finished before it turns for home.
        if (moment < began || moment + post.strikeSteps > WALKS_BACK) return;
        if ((moment - began) % post.strikeSteps !== 0) return;
        const unit = unitAt(tick, index);
        if (unit === null) return;
        events.push({
          tick,
          type: 'unitAttacked',
          unit: unit.id,
          unitType: unit.type,
          island: islandId,
          at: unit.pos,
          target,
        });
      });
      return events;
    },
  };
}
