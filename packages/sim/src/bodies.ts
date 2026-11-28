/**
 * What a unit is made of: the part of the game data that its movement and its
 * fighting read. Units and Paragons share it.
 */
import type { ParagonDef, UnitDef } from '@shattersky/data';
import { TICK_RATE, fixedFromMilli, type Fixed } from '@shattersky/protocol';
import { defendsIsland, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { MAX_BODY, type Mover } from './nav.ts';
import type { SimUnit } from './state.ts';

/** The data entry behind a unit: a unit type, or a Paragon. */
export type Body = UnitDef | ParagonDef;

export function bodyOf(ctx: Ctx, unit: SimUnit): Body | undefined {
  return unit.kind === 'paragon' ? ctx.index.paragon(unit.type) : ctx.index.unit(unit.type);
}

/** The damage of one attack at the unit's level. */
export function damageOf(body: Body, level: number): number {
  return body.levels[level - 1]?.damage ?? 0;
}

export function radiusOf(body: Body): Fixed {
  return fixedFromMilli(body.radiusMilli);
}

/** How far a unit walks in one tick. */
export function stepOf(body: Body): Fixed {
  return fx.scale(fixedFromMilli(body.speedMilliPerSec), 1, TICK_RATE);
}

/** How much of a knockback a unit shrugs off, in thousandths. */
export function knockbackResistOf(body: Body): number {
  for (const trait of body.traits) {
    if (trait.kind === 'knockbackResist') return Math.min(1000, trait.permille);
  }
  return 0;
}

/** The way a unit finds routes. Units of one type and level on one side share it. */
export function moverOf(ctx: Ctx, unit: SimUnit, body: Body): Mover {
  const side = defendsIsland(ctx.state, unit) ? 'defender' : 'raider';
  const key = `${unit.kind}:${unit.type}:${unit.level}:${side}`;
  let mover = ctx.cache.movers.get(key);
  if (mover === undefined) {
    const attack = body.attack;
    mover = {
      key,
      side,
      tileMs: Math.max(1, Math.round(1_000_000 / body.speedMilliPerSec)),
      attack,
      damage: damageOf(body, unit.level),
      squadSize: 'squadSize' in body ? body.squadSize : 1,
      reach: fixedFromMilli(body.radiusMilli + (attack?.rangeMilli ?? 0)),
      width: fx.min(radiusOf(body), MAX_BODY),
    };
    ctx.cache.movers.set(key, mover);
  }
  return mover;
}
