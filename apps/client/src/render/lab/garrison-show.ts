/**
 * A show for the look lab: a garrison comes out of its hall, takes up posts
 * round it, and walks home again, over and over. `?garrison` turns it on.
 *
 * None of it is in the simulation, and the raid itself is not changed. The
 * hall is one of the island's buildings dressed as a Garrison Hall, and the
 * troops and the events that send them out and home are made up here. It is
 * for judging by eye how the walk home looks.
 */
import type { DataIndex } from '@shattersky/data';
import {
  angleFromRadians,
  fixedFromFloat,
  type SimEvent,
  type StructureView,
  type UnitView,
  type WorldView,
} from '@shattersky/protocol';
import { toFloat } from '../coords.ts';

export interface GarrisonShow {
  /** The world with the hall and its troops added. */
  view(world: WorldView): WorldView;
  /** What the show makes happen on one step of the simulation. */
  events(tick: number): SimEvent[];
}

/** One round of the show, in steps of the simulation, and the moments within it. */
const ROUND = 240;
const COMES_OUT = 20;
const POSTED = 90;
const GOES_HOME = 140;
/** The troops of the show, by turns. */
const TYPES = ['kindling', 'glintshot', 'cragback'] as const;
const TROOPS = 9;
/** Ids far above any the simulation hands out. */
const FIRST_ID = 9_000_000;

interface Post {
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
}

/** Null when the island has no building of a hall's size to dress as one. */
export function createGarrisonShow(
  data: DataIndex,
  world: WorldView,
  islandId: number,
): GarrisonShow | null {
  const island = world.islands.find((one) => one.id === islandId);
  if (island === undefined) return null;

  // The stand-in: a working building three tiles by three.
  const stand = world.structures.find((structure) => {
    const def = data.structure(structure.type);
    if (structure.island !== islandId || structure.state !== 'active' || def === undefined) {
      return false;
    }
    if (def.id === 'starheart' || def.category === 'wall' || def.category === 'trap') return false;
    return def.footprint.w === 3 && def.footprint.h === 3;
  });
  if (stand === undefined) return null;

  // Which tiles are built on, so that no troop is posted inside a building.
  const built = new Set<string>();
  for (const structure of world.structures) {
    const def = data.structure(structure.type);
    if (structure.island !== islandId || def === undefined || def.category === 'trap') continue;
    const turned = structure.facing === 1 || structure.facing === 3;
    const width = turned ? def.footprint.h : def.footprint.w;
    const depth = turned ? def.footprint.w : def.footprint.h;
    for (let tz = 0; tz < depth; tz++) {
      for (let tx = 0; tx < width; tx++) {
        built.add(`${structure.tile.tx + tx},${structure.tile.ty + tz}`);
      }
    }
  }
  const open = (x: number, z: number): boolean => !built.has(`${Math.floor(x)},${Math.floor(z)}`);

  const hallX = stand.tile.tx + 1.5;
  const hallZ = stand.tile.ty + 1.5;
  const front = (stand.facing * Math.PI) / 2;
  const gatherX = hallX + Math.cos(front) * 3.2;
  const gatherZ = hallZ + Math.sin(front) * 3.2;
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const reach = toFloat(island.rimRadius) - 1;

  // Posts all round the hall: in front of it, beside it and behind it.
  const posts: Post[] = [];
  for (let turn = 0; turn < 36 && posts.length < TROOPS; turn++) {
    const angle = turn * 2.4;
    const out = 3.4 + (turn % 4) * 1.5;
    const toX = hallX + Math.cos(angle) * out;
    const toZ = hallZ + Math.sin(angle) * out;
    if (!open(toX, toZ) || Math.hypot(toX - centreX, toZ - centreZ) > reach) continue;
    const ring = posts.length === 0 ? 0 : 0.8;
    const round = (posts.length / 6) * Math.PI * 2;
    posts.push({
      fromX: gatherX + Math.cos(round) * ring,
      fromZ: gatherZ + Math.sin(round) * ring,
      toX,
      toZ,
    });
  }

  const idOf = (tick: number, troop: number): number => {
    return FIRST_ID + Math.floor(tick / ROUND) * TROOPS + troop;
  };
  const typeOf = (troop: number): string => TYPES[troop % TYPES.length] ?? TYPES[0];
  const troopAt = (tick: number, troop: number, post: Post): UnitView => {
    const moment = tick % ROUND;
    const share = Math.min(1, Math.max(0, (moment - COMES_OUT) / (POSTED - COMES_OUT)));
    const x = post.fromX + (post.toX - post.fromX) * share;
    const z = post.fromZ + (post.toZ - post.fromZ) * share;
    return {
      id: idOf(tick, troop),
      kind: 'defender',
      type: typeOf(troop),
      level: 1,
      owner: island.owner,
      island: islandId,
      squad: null,
      pos: { x: fixedFromFloat(x), y: fixedFromFloat(z) },
      height: fixedFromFloat(0),
      facing: angleFromRadians(Math.atan2(post.toZ - post.fromZ, post.toX - post.fromX)),
      hp: 100,
      maxHp: 100,
      state: share < 1 ? 'moving' : 'idle',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
  };

  return {
    view(world: WorldView): WorldView {
      const structures: StructureView[] = world.structures.map((structure) => {
        return structure.id === stand.id ? { ...structure, type: 'garrisonHall' } : structure;
      });
      const moment = world.tick % ROUND;
      if (moment < COMES_OUT || moment >= GOES_HOME) return { ...world, structures };
      const troops = posts.map((post, troop) => troopAt(world.tick, troop, post));
      return { ...world, structures, units: [...world.units, ...troops] };
    },

    events(tick: number): SimEvent[] {
      const moment = tick % ROUND;
      if (moment === COMES_OUT) {
        return [
          {
            tick,
            type: 'garrisonSallied',
            structure: stand.id,
            owner: island.owner,
            island: islandId,
            at: { x: fixedFromFloat(gatherX), y: fixedFromFloat(gatherZ) },
            units: posts.map((_, troop) => idOf(tick, troop)),
          },
        ];
      }
      if (moment !== GOES_HOME) return [];
      return posts.map((post, troop) => {
        // Where it stood on the step before, which was its last on the island.
        const last = troopAt(tick - 1, troop, post);
        return {
          tick,
          type: 'unitDied' as const,
          unit: last.id,
          unitType: last.type,
          owner: last.owner,
          island: islandId,
          at: last.pos,
          cause: 'retreated' as const,
        };
      });
    },
  };
}
