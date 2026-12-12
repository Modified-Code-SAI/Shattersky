/**
 * A show for the look lab: one of every troop the art thread has modelled,
 * and the Paragon, stood side by side on the meadow to be judged together.
 * `?parade` turns it on.
 *
 * Each one stands, walks a few steps out, strikes a few times and walks
 * back, over and over, so that its standing, walking and striking can all be
 * looked at. Flyers do the same in the air. The Vaulter goes out in a leap,
 * the Phasewalker in a blink and the Tuskram at a gallop, each as the
 * simulation would tell it.
 *
 * The reference corner (`?corner`) uses the same show for a smaller company:
 * the three first troops in their squads and the Paragon, drawn up before
 * the gate.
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
  type Vec2,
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
  /** How it goes out, if not at a walk: over a wall's height in a leap, at once in a blink, or at a gallop. */
  readonly goes?: 'leap' | 'blink' | 'gallop';
}

/** Everyone in the parade, smallest first. The sizes are the art thread's own measurements. */
const MARCHERS: readonly Marcher[] = [
  { type: 'kindling', half: 0.25, height: 0.52 },
  { type: 'magpie', half: 0.25, height: 0.6 },
  { type: 'glintshot', half: 0.3, height: 0.85 },
  { type: 'mendwing', half: 0.4, height: 0.89, flies: true },
  { type: 'flarecaster', half: 0.3, height: 0.95 },
  { type: 'phasewalker', half: 0.3, height: 0.95, goes: 'blink' },
  { type: 'vaulter', half: 0.3, height: 1, goes: 'leap' },
  { type: 'tuskram', half: 0.45, height: 0.9, goes: 'gallop' },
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
/** The gap between two of a squad, in tiles, and the gap between one squad and the next. */
const SQUAD_GAP = 0.4;
const BETWEEN_SQUADS = 0.9;
/** The most of a squad that stand in one rank. The rest stand behind them. */
const RANK = 3;
/** How far out from the island's middle the row stands, as a step past where building stops. */
const PAST_BUILDINGS = 1.2;
/** How high a flyer flies, in tiles: the height the game will give it. */
const FLYING = 3;
const STEPS_A_SECOND = 20;
/** A leap as the simulation makes it: this many steps in the air, this high at the top. */
const LEAP_STEPS = 19;
const LEAP_HEIGHT = 2.5;
/** How far a leap or a blink carries, in tiles, and how long a blink leaves its troop unable to strike. */
const CROSSING = 3;
const BLINK_STEPS = 8;
/** The Tuskram's full tilt, in tiles a second. */
const GALLOP = 3.4;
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

/** A company drawn up in squads on a straight line, all facing the same way. */
export interface Company {
  /** Who stands there, in order. A type named more than once in a row is one squad. */
  readonly cast: readonly string[];
  /** How far from the island's middle the front rank stands, in tiles. */
  readonly radius: number;
}

/**
 * The reference corner's company: the three first troops in their squads and
 * the Paragon, drawn up before the gate.
 */
export const CORNER_COMPANY: Company = {
  cast: [
    'kindling',
    'kindling',
    'kindling',
    'kindling',
    'kindling',
    'cragback',
    'orrinVale',
    'glintshot',
    'glintshot',
    'glintshot',
  ],
  radius: 10,
};

/** Where one marcher stands, and which way it faces and walks. */
interface Place {
  readonly marcher: Marcher;
  readonly x: number;
  readonly z: number;
  readonly angle: number;
}

/** One of everyone, side by side on an arc round the island's middle. */
function paradePlaces(centreX: number, centreZ: number, out: number, bearing: number): Place[] {
  const places: number[] = [];
  let along = 0;
  MARCHERS.forEach((marcher, i) => {
    const before = MARCHERS[i - 1];
    if (before !== undefined) along += before.half + marcher.half + GAP;
    places.push(along);
  });
  return MARCHERS.map((marcher, i) => {
    const angle = bearing + ((places[i] ?? 0) - along / 2) / out;
    return {
      marcher,
      x: centreX + Math.cos(angle) * out,
      z: centreZ + Math.sin(angle) * out,
      angle,
    };
  });
}

/**
 * A company's places. Its squads stand side by side on a line square to
 * `bearing`. A squad of more than three stands in ranks, the rear rank behind
 * the gaps of the one before it.
 */
function companyPlaces(
  centreX: number,
  centreZ: number,
  company: Company,
  bearing: number,
): Place[] {
  const squads: Marcher[][] = [];
  for (const type of company.cast) {
    const marcher = MARCHERS.find((one) => one.type === type);
    if (marcher === undefined) continue;
    const last = squads[squads.length - 1];
    if (last !== undefined && last[0]?.type === type) last.push(marcher);
    else squads.push([marcher]);
  }
  const step = (marcher: Marcher): number => marcher.half * 2 + SQUAD_GAP;
  const width = (squad: readonly Marcher[]): number => {
    const first = squad[0];
    return first === undefined ? 0 : Math.min(squad.length, RANK) * step(first) - SQUAD_GAP;
  };
  const whole =
    squads.reduce((sum, squad) => sum + width(squad), 0) + (squads.length - 1) * BETWEEN_SQUADS;

  const outX = Math.cos(bearing);
  const outZ = Math.sin(bearing);
  const places: Place[] = [];
  let left = -whole / 2;
  for (const squad of squads) {
    const middle = left + width(squad) / 2;
    for (let rank = 0; rank * RANK < squad.length; rank += 1) {
      const row = squad.slice(rank * RANK, rank * RANK + RANK);
      row.forEach((marcher, i) => {
        // Along the line, and back from it for the rear ranks.
        const along = middle + (i - (row.length - 1) / 2) * step(marcher);
        const back = company.radius - rank * (step(marcher) + 0.15);
        places.push({
          marcher,
          x: centreX + outX * back - outZ * along,
          z: centreZ + outZ * back + outX * along,
          angle: bearing,
        });
      });
    }
    left += width(squad) + BETWEEN_SQUADS;
  }
  return places;
}

/**
 * Null when the island cannot be found. `bearing` is where the row's middle
 * is, from east. With a `company` it is that company that marches. Left out,
 * it is one of everyone.
 */
export function createParadeShow(
  world: WorldView,
  islandId: number,
  bearing: number,
  times: AttackTimes,
  company?: Company,
): ParadeShow | null {
  const island = world.islands.find((one) => one.id === islandId);
  if (island === undefined) return null;
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const out = company?.radius ?? toFloat(island.buildRadius) + PAST_BUILDINGS;
  const room = toFloat(island.rimRadius) - out - 0.8;
  const target = world.structures.find((structure) => structure.island === islandId)?.id ?? 0;

  const places =
    company === undefined
      ? paradePlaces(centreX, centreZ, out, bearing)
      : companyPlaces(centreX, centreZ, company, bearing);

  const posts = places.map((place) => {
    const { marcher } = place;
    const goes = marcher.goes ?? 'walk';
    // It walks at the pace its legs are made for, and no further than the meadow goes.
    const pace = goes === 'gallop' ? GALLOP : Math.min(3, marcher.height * 1.67);
    const far = Math.min(room, goes === 'walk' ? 1 + marcher.height : CROSSING);
    const strike = times[marcher.type] ?? { hitMs: 600, durationMs: 1200 };
    const walkSteps = Math.max(4, Math.round((far / pace) * STEPS_A_SECOND));
    // A leap is in the air as long as the simulation keeps it there. A blink is there at once.
    const outSteps = goes === 'leap' ? LEAP_STEPS : goes === 'blink' ? 0 : walkSteps;
    return {
      ...place,
      goes,
      far,
      walkSteps,
      outSteps,
      /** The step of the round on which its first blow begins. */
      strikesFrom: WALKS_OUT + outSteps + (goes === 'blink' ? BLINK_STEPS : 0),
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
    let lift = 0;
    if (moment >= WALKS_OUT && moment < WALKS_BACK) {
      share = post.outSteps === 0 ? 1 : Math.min(1, (moment - WALKS_OUT) / post.outSteps);
      if (share >= 1) state = moment < post.strikesFrom ? 'idle' : 'attacking';
      else if (post.goes === 'leap') {
        state = 'airborne';
        // Up and down again as anything thrown goes.
        lift = LEAP_HEIGHT * 4 * share * (1 - share);
      } else state = 'moving';
    } else if (moment >= WALKS_BACK) {
      share = Math.max(0, 1 - (moment - WALKS_BACK) / post.walkSteps);
      state = share > 0 ? 'moving' : 'idle';
      inward = share > 0;
    }
    const walked = share * post.far;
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
        x: fixedFromFloat(post.x + Math.cos(post.angle) * walked),
        y: fixedFromFloat(post.z + Math.sin(post.angle) * walked),
      },
      height: fixedFromFloat(post.marcher.flies === true ? FLYING : lift),
      facing: angleFromRadians(Math.atan2(Math.sin(facing), Math.cos(facing))),
      hp: 100,
      maxHp: 100,
      state,
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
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
        const unit = unitAt(tick, index);
        if (unit === null) return;
        if (moment === WALKS_OUT && (post.goes === 'leap' || post.goes === 'blink')) {
          // As the simulation tells it when a troop goes over or through a wall.
          const reach = (far: number): Vec2 => ({
            x: fixedFromFloat(post.x + Math.cos(post.angle) * far),
            y: fixedFromFloat(post.z + Math.sin(post.angle) * far),
          });
          events.push({
            tick,
            type: 'unitCrossedWall',
            unit: unit.id,
            unitType: unit.type,
            island: islandId,
            way: post.goes,
            from: reach(0),
            to: reach(post.far),
            landTick: tick + post.outSteps,
          });
        }
        const began = post.strikesFrom;
        // The last blow is finished before it turns for home.
        if (moment < began || moment + post.strikeSteps > WALKS_BACK) return;
        if ((moment - began) % post.strikeSteps !== 0) return;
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
