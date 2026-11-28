import { GAME_DATA } from '@shattersky/data';
import { fixedFromMilli, type Fixed, type StructureSetup } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { bodyOf, moverOf } from './bodies.ts';
import { findById, touchRoutes, type Ctx } from './context.ts';
import {
  MAX_BODY,
  clearLine,
  clearPath,
  findRoute,
  gridOf,
  pushOut,
  quarterOf,
  toughnessOf,
  travelMs,
  type Goal,
  type Mover,
  type NavGrid,
} from './nav.ts';
import type { SimUnit } from './state.ts';
import { at, ctxFor, dataWith, raidSetup, raiderAt, ring } from './testing.ts';

const tiles = (value: number): Fixed => fixedFromMilli(Math.round(value * 1000));
const WALL = GAME_DATA.structures.find((def) => def.id === 'wall')!;

function gridFor(ctx: Ctx): NavGrid {
  const grid = gridOf(ctx, 1);
  if (grid === undefined) throw new Error('no grid');
  return grid;
}

function moverFor(ctx: Ctx, unit: SimUnit): Mover {
  const body = bodyOf(ctx, unit);
  if (body === undefined) throw new Error(`no data for ${unit.type}`);
  return moverOf(ctx, unit, body);
}

/** The route goal "within reach of structure `id`". */
function goalOf(ctx: Ctx, id: number): Goal {
  const structure = findById(ctx.state.structures, id);
  const def = structure === undefined ? undefined : ctx.index.structure(structure.type);
  if (structure === undefined || def === undefined) throw new Error(`no structure ${id}`);
  const { tx, ty } = structure.tile;
  const rect = {
    x0: tiles(tx),
    y0: tiles(ty),
    x1: tiles(tx + def.footprint.w),
    y1: tiles(ty + def.footprint.h),
  };
  return { kind: 'structure', key: `s${id}`, rect, id };
}

/**
 * Walks a unit along its route, a fifth of a tile at a time, the way the game
 * does. Returns the structure it came up against, or 0 when it arrived
 * without having to break anything.
 */
function walkRoute(ctx: Ctx, unit: SimUnit, goal: Goal): number {
  const grid = gridFor(ctx);
  const mover = moverFor(ctx, unit);
  const step = tiles(0.2);
  for (let i = 0; i < 2000; i++) {
    const route = findRoute(ctx, grid, mover, goal, unit.pos);
    if (route.kind === 'arrived') return 0;
    if (route.kind === 'lost') throw new Error('lost');
    const dx = route.x - unit.pos.x;
    const dy = route.y - unit.pos.y;
    const distance = Math.max(1, Math.floor(Math.hypot(dx, dy)));
    // A wall in the way is named from a long way off, with the last open tile
    // before it as the place to walk to.
    if (route.kind === 'break' && distance < step) return route.obstacle;
    const travel = Math.min(step, distance);
    unit.pos.x = (unit.pos.x + Math.trunc((dx * travel) / distance)) as Fixed;
    unit.pos.y = (unit.pos.y + Math.trunc((dy * travel) / distance)) as Fixed;
    pushOut(grid, mover.side, unit.pos, mover.width);
  }
  throw new Error('never arrived');
}

describe('the island grid', () => {
  it('marks the tiles a standing structure covers, and frees them when it falls', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20)]));
    const grid = gridFor(ctx);
    const tile = (tx: number, ty: number): number => grid.blocker[ty * grid.size + tx]!;
    expect(tile(20, 20)).toBe(1);
    expect(tile(22, 22)).toBe(1);
    expect(tile(23, 22)).toBe(0);
    expect(tile(19, 20)).toBe(0);

    ctx.state.structures[0]!.state = 'destroyed';
    touchRoutes(ctx.state.islands[1]);
    expect(gridOf(ctx, 1)!.blocker[20 * grid.size + 20]).toBe(0);
  });

  it('counts a tile as part of the island when any of it is within the rim', () => {
    const grid = gridFor(ctxFor(raidSetup([])));
    const inside = (tx: number, ty: number): number => grid.inside[ty * grid.size + tx]!;
    expect(inside(22, 22)).toBe(1);
    expect(inside(0, 22)).toBe(1);
    expect(inside(0, 0)).toBe(0);
    expect(inside(43, 43)).toBe(0);
  });

  it('measures how tough a structure is in quarters of its hit points', () => {
    expect(quarterOf({ hp: 300, maxHp: 300 })).toBe(4);
    expect(quarterOf({ hp: 226, maxHp: 300 })).toBe(4);
    expect(quarterOf({ hp: 225, maxHp: 300 })).toBe(3);
    expect(quarterOf({ hp: 1, maxHp: 300 })).toBe(1);
    expect(toughnessOf({ hp: 300, maxHp: 300 })).toBe(300);
    expect(toughnessOf({ hp: 100, maxHp: 300 })).toBe(150);
  });
});

describe('lines of sight', () => {
  const wall: StructureSetup[] = [at('wall', 20, 20), at('wall', 20, 21), at('wall', 20, 22)];

  it('sees across open ground and not through a structure', () => {
    const grid = gridFor(ctxFor(raidSetup(wall)));
    expect(clearLine(grid, 'raider', tiles(18.5), tiles(18.5), tiles(22.5), tiles(18.5))).toBe(
      true,
    );
    expect(clearLine(grid, 'raider', tiles(18.5), tiles(21.5), tiles(22.5), tiles(21.5))).toBe(
      false,
    );
    expect(clearLine(grid, 'raider', tiles(18.5), tiles(19.2), tiles(22.5), tiles(23.7))).toBe(
      false,
    );
  });

  it('does not squeeze between two structures that touch at a corner', () => {
    const grid = gridFor(ctxFor(raidSetup([at('wall', 25, 25), at('wall', 26, 26)])));
    expect(clearLine(grid, 'raider', tiles(25.5), tiles(26.5), tiles(26.5), tiles(25.5))).toBe(
      false,
    );
  });

  it('needs room for a body, where a bare line would slip past a corner', () => {
    const grid = gridFor(ctxFor(raidSetup([at('wall', 20, 20)])));
    // 0.2 tiles clear of the wall: fine for a line, too tight for a body.
    const near = [tiles(19.5), tiles(21.2), tiles(21.5), tiles(21.2)] as const;
    expect(clearLine(grid, 'raider', ...near)).toBe(true);
    expect(clearPath(grid, 'raider', ...near, MAX_BODY)).toBe(false);
    // Half a tile clear: room enough.
    const wide = [tiles(19.5), tiles(21.5), tiles(21.5), tiles(21.5)] as const;
    expect(clearPath(grid, 'raider', ...wide, MAX_BODY)).toBe(true);
  });

  it('lets the island own side see through a gate, and not raiders', () => {
    const grid = gridFor(ctxFor(raidSetup([at('gate', 20, 20)])));
    const through = [tiles(18.5), tiles(20.5), tiles(22.5), tiles(20.5)] as const;
    expect(clearLine(grid, 'raider', ...through)).toBe(false);
    expect(clearLine(grid, 'defender', ...through)).toBe(true);
  });
});

describe('routes', () => {
  it('goes around a short wall', () => {
    const wall = [17, 18, 19, 20, 21, 22, 23, 24, 25].map((tx) => at('wall', tx, 17));
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...wall]));
    const unit = raiderAt(ctx, 'kindling', 21_500, 12_500);
    expect(walkRoute(ctx, unit, goalOf(ctx, 1))).toBe(0);
    // It ended up beside the quarry, on the far side of the wall.
    expect(unit.pos.y).toBeGreaterThan(tiles(18));
  });

  it('breaks through a ring of walls, at the nearest piece', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    const unit = raiderAt(ctx, 'kindling', 21_500, 12_500);
    const obstacle = findById(ctx.state.structures, walkRoute(ctx, unit, goalOf(ctx, 1)));
    expect(obstacle).toMatchObject({ type: 'wall', tile: { ty: 19 } });
    // It stopped just short of the wall it has to break.
    expect(unit.pos.y).toBeLessThan(tiles(19));
    expect(unit.pos.y).toBeGreaterThan(tiles(17));
  });

  it('prefers a long walk round to a wall when the walk is quicker than the breaking', () => {
    // A ring with one piece missing on the far side.
    const pieces = ring('wall', 20, 20, 22, 22).filter(
      (piece) => !(piece.tile.tx === 21 && piece.tile.ty === 23),
    );
    // Walls three times as tough as the real ones, so that whatever the numbers
    // are, a squad is far longer breaking one than walking round.
    const tough = dataWith({
      structures: {
        wall: { levels: WALL.levels.map((level) => ({ ...level, hp: level.hp * 3 })) },
      },
    });
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...pieces]), tough);
    const unit = raiderAt(ctx, 'kindling', 21_500, 12_500);
    expect(walkRoute(ctx, unit, goalOf(ctx, 1))).toBe(0);
    expect(unit.pos.y).toBeGreaterThan(tiles(23));
  });

  it('makes for a wall that is nearly through, and knows when that changes', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    const grid = gridFor(ctx);
    const unit = raiderAt(ctx, 'kindling', 21_500, 12_500);
    const mover = moverFor(ctx, unit);
    const goal = goalOf(ctx, 1);
    const before = travelMs(ctx, grid, mover, goal, unit.pos)!;

    // A piece round the side is down to its last quarter.
    const weak = ctx.state.structures.find((s) => s.tile.tx === 19 && s.tile.ty === 21)!;
    weak.hp = 60;
    touchRoutes(ctx.state.islands[1]);
    const after = travelMs(ctx, gridFor(ctx), mover, goal, unit.pos)!;
    expect(after).toBeLessThan(before);
    expect(walkRoute(ctx, unit, goal)).toBe(weak.id);
  });

  it('takes a raider through a wall where the island own side uses the gate', () => {
    const pieces = ring('wall', 20, 20, 22, 22).map((piece) =>
      piece.tile.tx === 21 && piece.tile.ty === 19 ? at('gate', 21, 19) : piece,
    );
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...pieces]));
    const grid = gridFor(ctx);
    const goal = goalOf(ctx, 1);
    const raider = raiderAt(ctx, 'kindling', 21_500, 12_500);
    const guard = raiderAt(ctx, 'kindling', 21_500, 12_500);
    guard.kind = 'defender';
    guard.owner = 1;

    const raiderMs = travelMs(ctx, grid, moverFor(ctx, raider), goal, raider.pos)!;
    const guardMs = travelMs(ctx, grid, moverFor(ctx, guard), goal, guard.pos)!;
    // The gate costs the guard nothing, and the raider the time its squad
    // takes to break the weakest piece of the ring: a wall.
    const kindling = ctx.index.unit('kindling')!;
    const wall = ctx.index.structure('wall')!;
    const breakMs = Math.ceil(
      (wall.levels[0]!.hp * kindling.attack!.cooldownMs) /
        (kindling.levels[0]!.damage * kindling.squadSize),
    );
    expect(raiderMs - guardMs).toBeGreaterThanOrEqual(breakMs);
    expect(walkRoute(ctx, guard, goal)).toBe(0);
    expect(walkRoute(ctx, raider, goal)).not.toBe(0);
  });

  it('finds no way for a unit that cannot break what shuts it out', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)]));
    const guard = raiderAt(ctx, 'kindling', 21_500, 12_500);
    guard.kind = 'defender';
    guard.owner = 1;
    // The island's own side does not break its own walls.
    const route = findRoute(ctx, gridFor(ctx), moverFor(ctx, guard), goalOf(ctx, 1), guard.pos);
    expect(route.kind).toBe('lost');
  });

  it('gets the biggest unit through a gap one tile wide', () => {
    const pieces = ring('wall', 20, 20, 22, 22).filter(
      (piece) => !(piece.tile.tx === 21 && piece.tile.ty === 19),
    );
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20), ...pieces]));
    const unit = raiderAt(ctx, 'cragback', 16_500, 12_500);
    expect(walkRoute(ctx, unit, goalOf(ctx, 1))).toBe(0);
  });

  it('gives the same answers with and without kept route maps', () => {
    const layout = [at('quarry', 20, 20), ...ring('wall', 20, 20, 22, 22)];
    const kept = ctxFor(raidSetup(layout));
    const fresh = ctxFor(raidSetup(layout));
    fresh.cache.keepRoutes = false;
    for (const ctx of [kept, fresh]) raiderAt(ctx, 'kindling', 30_500, 9_500);
    const answers = [kept, fresh].map((ctx) => {
      const unit = ctx.state.units[0]!;
      const obstacle = walkRoute(ctx, unit, goalOf(ctx, 1));
      return { obstacle, x: unit.pos.x, y: unit.pos.y };
    });
    expect(answers[1]).toEqual(answers[0]);
  });
});

describe('bumping into structures', () => {
  it('moves a body out of a wall it overlaps, and no further', () => {
    const grid = gridFor(ctxFor(raidSetup([at('wall', 20, 20)])));
    const pos = { x: tiles(19.8), y: tiles(20.5) };
    pushOut(grid, 'raider', pos, tiles(0.3));
    expect(pos.x).toBe(tiles(20) - tiles(0.3));
    expect(pos.y).toBe(tiles(20.5));

    // Clear of the wall already: left alone.
    const clear = { x: tiles(19.2), y: tiles(20.5) };
    pushOut(grid, 'raider', clear, tiles(0.3));
    expect(clear).toEqual({ x: tiles(19.2), y: tiles(20.5) });
  });

  it('puts a unit that ends up inside a structure back out by the nearest open side', () => {
    const grid = gridFor(ctxFor(raidSetup([at('quarry', 20, 20)])));
    const pos = { x: tiles(20.2), y: tiles(21.5) };
    pushOut(grid, 'raider', pos, tiles(0.3));
    expect(pos.x).toBe(tiles(20) - tiles(0.3));
    expect(pos.y).toBe(tiles(21.5));
  });

  it('never treats a body as wider than a one-tile gap allows', () => {
    const grid = gridFor(ctxFor(raidSetup([at('wall', 20, 20), at('wall', 22, 20)])));
    const pos = { x: tiles(21.5), y: tiles(20.5) };
    pushOut(grid, 'raider', pos, tiles(0.7));
    expect(pos).toEqual({ x: tiles(21.5), y: tiles(20.5) });
  });

  it('lets the island own side stand in a gate', () => {
    const grid = gridFor(ctxFor(raidSetup([at('gate', 20, 20)])));
    const pos = { x: tiles(20.5), y: tiles(20.5) };
    pushOut(grid, 'defender', pos, tiles(0.3));
    expect(pos).toEqual({ x: tiles(20.5), y: tiles(20.5) });
    pushOut(grid, 'raider', pos, tiles(0.3));
    expect(pos).not.toEqual({ x: tiles(20.5), y: tiles(20.5) });
  });
});
