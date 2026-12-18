/**
 * What a unit is made of: the part of the game data that its movement and its
 * fighting read. Units and Paragons share it.
 */
import { sumRelicModifiers, type ParagonDef, type UnitDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  TICK_RATE,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type EntityId,
  type Fixed,
  type IslandId,
  type PlayerId,
  type UnitKind,
} from '@shattersky/protocol';
import { defendsIsland, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { MAX_BODY, type Mover } from './nav.ts';
import { nextRange } from './rng.ts';
import type { SimIsland, SimState, SimUnit } from './state.ts';

/** The data entry behind a unit: a unit type, or a Paragon. */
export type Body = UnitDef | ParagonDef;

/** The rule name of the power that changes a Paragon's form. */
const FORM_RULE = 'titanform';

/**
 * A Paragon in its changed form, as a body of its own: bigger, harder hitting,
 * and through walls instead of round them. Worked out once for each Paragon
 * type from its power's numbers.
 */
function formOf(ctx: Ctx, def: ParagonDef): ParagonDef {
  let form = ctx.cache.forms.get(def.id);
  if (form === undefined) {
    const params = def.powers.find((power) => power.behaviour === FORM_RULE)?.params;
    const size = params?.sizePermille ?? 1000;
    const damage = params?.damagePermille ?? 1000;
    form = {
      ...def,
      radiusMilli: Math.trunc((def.radiusMilli * size) / 1000),
      heightMilli: Math.trunc((def.heightMilli * size) / 1000),
      traits: def.traits.some((trait) => trait.kind === 'walksThroughWalls')
        ? def.traits
        : [...def.traits, { kind: 'walksThroughWalls' }],
      levels: def.levels.map((level) => ({
        ...level,
        damage: Math.trunc((level.damage * damage) / 1000),
      })),
    };
    ctx.cache.forms.set(def.id, form);
  }
  return form;
}

/** True while a Paragon is in its changed form. */
export function inForm(state: SimState, unit: SimUnit): boolean {
  return unit.kind === 'paragon' && state.tick < unit.formEndsTick;
}

export function bodyOf(ctx: Ctx, unit: SimUnit): Body | undefined {
  if (unit.kind !== 'paragon') return ctx.index.unit(unit.type);
  const def = ctx.index.paragon(unit.type);
  return def !== undefined && inForm(ctx.state, unit) ? formOf(ctx, def) : def;
}

/** The damage of one attack at the unit's level. */
export function damageOf(body: Body, level: number): number {
  return body.levels[level - 1]?.damage ?? 0;
}

export function radiusOf(body: Body): Fixed {
  return fixedFromMilli(body.radiusMilli);
}

/** How a unit heals its allies, for a unit that does. */
export interface Mending {
  /** How near it has to be to the ally it tends, edge to edge. */
  readonly range: Fixed;
  /** How far from that ally the others it heals may stand. */
  readonly radius: Fixed;
  readonly cooldownTicks: number;
  readonly windupTicks: number;
}

export function mendingOf(body: Body): Mending | undefined {
  for (const trait of body.traits) {
    if (trait.kind !== 'mendsAllies') continue;
    return {
      range: fixedFromMilli(trait.rangeMilli),
      radius: fixedFromMilli(trait.radiusMilli),
      cooldownTicks: ticksFromMs(trait.cooldownMs),
      windupTicks: ticksFromMs(trait.windupMs),
    };
  }
  return undefined;
}

/** The hit points a unit that mends gives each ally it reaches, at its level. */
export function healOf(body: Body, level: number): number {
  const numbers = body.levels[level - 1];
  return numbers !== undefined && 'heal' in numbers ? (numbers.heal ?? 0) : 0;
}

/**
 * True for a unit that can harm the other side. One that cannot, such as a
 * healer, does not keep a raid going on its own.
 */
export function canFight(body: Body | undefined): boolean {
  return body?.attack !== undefined;
}

/**
 * The height a unit keeps when nothing has thrown it: the height it flies at,
 * or zero for a unit on its feet.
 */
export function restHeightOf(body: Body | undefined): Fixed {
  if (body?.layer !== 'air') return fx.ZERO;
  return fixedFromMilli(body.flyHeightMilli ?? 0);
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

/** True for a unit that breaks every wall it walks into. */
export function crushesWalls(body: Body): boolean {
  return body.traits.some((trait) => trait.kind === 'walksThroughWalls');
}

/** A way past a wall that leaves the wall standing, and how long it takes. */
export interface WallCrossing {
  readonly way: 'leap' | 'blink';
  readonly ms: number;
}

/** How a unit gets past walls without breaking them, if it can. */
export function wallCrossingOf(body: Body): WallCrossing | undefined {
  for (const trait of body.traits) {
    if (trait.kind === 'leapsWalls') return { way: 'leap', ms: trait.leapMs };
    if (trait.kind === 'blinksThroughWalls') return { way: 'blink', ms: trait.blinkMs };
  }
  return undefined;
}

/** True for a unit that walls do not stop in the air. */
export function leapsWalls(body: Body): boolean {
  return body.traits.some((trait) => trait.kind === 'leapsWalls');
}

/** How a unit's blows grow with its run-up, for a unit whose blows do. */
export interface Charge {
  readonly perTilePermille: number;
  readonly maxPermille: number;
  /** The run beyond which a blow grows no more. */
  readonly fullRun: Fixed;
}

export function chargeOf(body: Body): Charge | undefined {
  for (const trait of body.traits) {
    if (trait.kind !== 'chargesBlows' || trait.perTilePermille <= 0) continue;
    const tiles = Math.ceil(trait.maxPermille / trait.perTilePermille);
    return {
      perTilePermille: trait.perTilePermille,
      maxPermille: trait.maxPermille,
      fullRun: fixedFromMilli(tiles * 1000),
    };
  }
  return undefined;
}

/**
 * The damage of the blow a unit is landing now. For a unit that charges, it
 * grows with the run-up, and the run starts again from nothing.
 */
export function blowDamage(unit: SimUnit, body: Body): number {
  const damage = damageOf(body, unit.level);
  const charge = chargeOf(body);
  if (charge === undefined) return damage;
  const earned = Math.trunc((unit.run * charge.perTilePermille) / fixedFromMilli(1000));
  const bonus = Math.min(charge.maxPermille, earned);
  unit.run = fx.ZERO;
  return damage + Math.trunc((damage * bonus) / 1000);
}

/** Milliseconds for a defending Champion or garrison/reinforcement unit to vault a friendly wall. */
export const DEFENDER_WALL_LEAP_MS = 650;

/**
 * How a unit crosses walls without breaking them: its native trait if it has
 * one, or friendly wall-vaulting when defending an island on foot so no
 * Champion or defender can ever be trapped behind friendly walls.
 */
export function defenderWallCrossingOf(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
): WallCrossing | undefined {
  const own = wallCrossingOf(body);
  if (own !== undefined) return own;
  if (body.layer === 'ground' && defendsIsland(ctx.state, unit)) {
    return { way: 'leap', ms: DEFENDER_WALL_LEAP_MS };
  }
  return undefined;
}

/** The way a unit finds routes. Units of one type and level on one side share it. */
export function moverOf(ctx: Ctx, unit: SimUnit, body: Body): Mover {
  const side = defendsIsland(ctx.state, unit) ? 'defender' : 'raider';
  const form = inForm(ctx.state, unit) ? 'form' : 'usual';
  const key = `${unit.kind}:${unit.type}:${unit.level}:${side}:${form}`;
  let mover = ctx.cache.movers.get(key);
  if (mover === undefined) {
    const attack = body.attack;
    const ownCross = wallCrossingOf(body)?.ms ?? 0;
    // Ground defenders (Champions & garrison/ally troops) can vault friendly walls,
    // while Gates remain instant (0 ms) walk-through paths.
    const crossWallMs =
      side === 'defender' && body.layer === 'ground'
        ? ownCross > 0
          ? Math.min(ownCross, DEFENDER_WALL_LEAP_MS)
          : DEFENDER_WALL_LEAP_MS
        : ownCross;
    mover = {
      key,
      side,
      tileMs: Math.max(1, Math.round(1_000_000 / body.speedMilliPerSec)),
      attack,
      damage: damageOf(body, unit.level),
      squadSize: 'squadSize' in body ? body.squadSize : 1,
      reach: fixedFromMilli(body.radiusMilli + (attack?.rangeMilli ?? 0)),
      width: fx.min(radiusOf(body), MAX_BODY),
      crushesWalls: crushesWalls(body),
      crossWallMs,
    };
    ctx.cache.movers.set(key, mover);
  }
  return mover;
}

/**
 * Where the unit number `i` of a squad stands as the squad arrives round a
 * spot: alone on the spot, or in a loose ring round it that is a little
 * different every time. Always inside the rim. A squad has `of` units, which
 * is the unit's squad size unless something else says otherwise.
 */
export function squadSpot(
  state: SimState,
  island: SimIsland,
  def: UnitDef,
  at: { readonly x: Fixed; readonly y: Fixed },
  i: number,
  of: number = def.squadSize,
): { x: Fixed; y: Fixed } {
  const radius = fixedFromMilli(def.radiusMilli);
  let x = at.x;
  let y = at.y;
  if (of > 1) {
    const slot = Math.trunc((ANGLE_TURN * i) / of);
    const angle = slot + nextRange(state.rng, -2048, 2048);
    const distance = fx.scale(fx.scale(radius, 5, 2), nextRange(state.rng, 80, 120), 100);
    x = fx.add(x, fx.mul(fx.cos(angle), distance));
    y = fx.add(y, fx.mul(fx.sin(angle), distance));
  }
  // Units must stand inside the rim.
  const edge = fx.sub(island.rimRadius, radius);
  const fromCentreX = fx.sub(x, island.centre.x);
  const fromCentreY = fx.sub(y, island.centre.y);
  const fromCentre = fx.length(fromCentreX, fromCentreY);
  if (fromCentre > edge) {
    x = fx.add(island.centre.x, fx.scale(fromCentreX, edge, fromCentre));
    y = fx.add(island.centre.y, fx.scale(fromCentreY, edge, fromCentre));
  }
  return { x, y };
}

/** What a new unit starts with. Everything else starts empty. */
export interface UnitSpec {
  readonly kind: UnitKind;
  readonly type: string;
  readonly level: number;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly squad: EntityId | null;
  readonly x: Fixed;
  readonly y: Fixed;
  /** Its height above the ground: `restHeightOf` its body. */
  readonly height: Fixed;
  readonly facing: Angle;
  readonly hp: number;
}

/** A new unit, at rest and at full strength. The caller adds it to the list. */
export function newUnit(state: SimState, spec: UnitSpec): SimUnit {
  let hp = spec.hp;
  if (
    state.expedition !== null &&
    state.expedition.activeRelics.length > 0 &&
    state.players[spec.owner]?.team === 0
  ) {
    const bonus = sumRelicModifiers(state.expedition.activeRelics).raiderHpPermille;
    if (bonus > 0) hp = Math.max(1, Math.trunc((hp * (1000 + bonus)) / 1000));
  }
  return {
    id: newEntityId(state),
    kind: spec.kind,
    type: spec.type,
    level: spec.level,
    owner: spec.owner,
    island: spec.island,
    squad: spec.squad,
    pos: { x: spec.x, y: spec.y },
    height: spec.height,
    facing: spec.facing,
    hp,
    maxHp: hp,
    state: 'idle',
    target: null,
    order: null,
    goal: null,
    foe: null,
    attackReadyTick: state.tick,
    run: fx.ZERO,
    strikeTick: null,
    strikeTarget: null,
    vel: { x: fx.ZERO, y: fx.ZERO },
    climb: fx.ZERO,
    stunnedUntilTick: 0,
    goneTick: null,
    cast: null,
    formEndsTick: 0,
    bondUntilTick: 0,
  };
}
