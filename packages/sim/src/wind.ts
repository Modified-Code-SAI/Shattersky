/**
 * Wind bending shots. The design: "Gale Horns and Gust push units and bend
 * projectiles. Air raids must respect wind direction."
 *
 * A wind that throws the units in it also takes the shots in flight there,
 * whose units it would throw: a Gale Horn's blow those of its foes, a Gust's
 * beat everyone's. It pushes a shot as it would push a unit of the rules'
 * `shotMass` that resists nothing, and the shot drifts that way at that
 * speed for the rest of its flight. It goes on from where it is, so a shot
 * early on its way is carried far and one about to come down hardly at all.
 */
import { TICK_RATE, fixedFromMilli, type Angle, type Vec2 } from '@shattersky/protocol';
import { bodyOf, knockbackResistOf, radiusOf } from './bodies.ts';
import { defendsIsland, hasMutator, inTheFight, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { clampInsideRim } from './geometry.ts';
import { MAX_BODY, clearLine, gridOf } from './nav.ts';

/** Ambient crosswind direction (East, angle 0) and speeds for the `highWinds` mutator. */
const HIGH_WIND_DIRECTION: Angle = 0;
const HIGH_WIND_AIR_STEP = fx.scale(fixedFromMilli(750), 1, TICK_RATE);
const HIGH_WIND_LIGHT_STEP = fx.scale(fixedFromMilli(400), 1, TICK_RATE);
const HIGH_WIND_SHOT_PUSH = 120_000;
const HIGH_WIND_SHOT_PERIOD = 10;

/**
 * Bends every shot on an island that a wind reaches where it is now. `side`
 * is the side whose shots it bends: true for the island's, false for its
 * raiders', null for both. `push` is as a knockback's, and `towards` gives
 * the way the wind blows where a shot is.
 */
export function bendShots(
  ctx: Ctx,
  island: number,
  reaches: (point: Vec2) => boolean,
  push: number,
  towards: (point: Vec2) => Angle,
  side: boolean | null,
): void {
  const { state, events, index } = ctx;
  if (state.projectiles.length === 0 || push <= 0) return;
  const physics = index.data.rules.physics;
  const speedMilli = Math.trunc(push / physics.shotMass);
  if (speedMilli <= 0 || speedMilli < physics.knockbackMinMilliPerSec) return;
  const perTick = fx.scale(fixedFromMilli(speedMilli), 1, TICK_RATE);

  for (const shot of state.projectiles) {
    if (shot.island !== island || (side !== null && shot.fromDefender !== side)) continue;
    const span = shot.landTick - shot.launchTick;
    const came = state.tick - shot.launchTick;
    // Still to fly: what lands on this tick is down already.
    const left = span - came;
    if (span <= 0 || came < 0 || left <= 0) continue;
    const share = fx.scale(fx.ONE, came, span);
    const here = {
      x: fx.add(shot.from.x, fx.mul(fx.sub(shot.to.x, shot.from.x), share)),
      y: fx.add(shot.from.y, fx.mul(fx.sub(shot.to.y, shot.from.y), share)),
    };
    if (!reaches(here)) continue;
    const direction = towards(here);
    const ax = fx.mul(fx.cos(direction), perTick);
    const ay = fx.mul(fx.sin(direction), perTick);
    // It comes down as far along the wind as it drifts in the ticks it has
    // left. What it has flown is moved back the other way, so that the line
    // from `from` to `to` still runs through where it is now.
    const dx = fx.scale(ax, left, 1);
    const dy = fx.scale(ay, left, 1);
    shot.to = { x: fx.add(shot.to.x, dx), y: fx.add(shot.to.y, dy), z: shot.to.z };
    shot.from = {
      x: fx.sub(shot.from.x, fx.scale(ax, came, 1)),
      y: fx.sub(shot.from.y, fx.scale(ay, came, 1)),
      z: shot.from.z,
    };
    shot.target = null;
    const height = fx.add(
      fx.add(shot.from.z, fx.mul(fx.sub(shot.to.z, shot.from.z), share)),
      fx.mul(fx.scale(shot.apex, 4, 1), fx.mul(share, fx.sub(fx.ONE, share))),
    );
    events.push({
      tick: state.tick,
      type: 'shotBent',
      projectile: shot.id,
      visual: shot.visual,
      island: shot.island,
      at: { x: here.x, y: here.y, z: height },
      to: { ...shot.to },
      direction,
    });
  }
}

/**
 * Constant ambient island crosswind for the `highWinds` campaign mutator:
 * steadily nudges flying and light ground troops eastward (respecting walls
 * and rim bounds) and gently bends projectiles in flight.
 */
export function advanceHighWinds(ctx: Ctx): void {
  const { state } = ctx;
  if (!hasMutator(state, 'highWinds')) return;
  for (const unit of state.units) {
    if (!inTheFight(unit) || unit.state === 'airborne') continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const isAir = body.layer === 'air';
    if (!isAir && body.mass > 100) continue;
    const baseStep = isAir ? HIGH_WIND_AIR_STEP : HIGH_WIND_LIGHT_STEP;
    const drift = fx.scale(baseStep, 1000 - knockbackResistOf(body), 1000);
    if (drift <= 0) continue;
    const island = state.islands[unit.island];
    if (island === undefined) continue;
    const nextX = fx.add(unit.pos.x, drift);
    if (isAir) {
      const kept = clampInsideRim(island, { x: nextX, y: unit.pos.y }, island.rimRadius);
      unit.pos.x = kept.x;
      unit.pos.y = kept.y;
    } else {
      const grid = gridOf(ctx, unit.island);
      if (grid === undefined) continue;
      const side = defendsIsland(state, unit) ? 'defender' : 'raider';
      const edge = fx.sub(island.rimRadius, fx.min(radiusOf(body), MAX_BODY));
      const kept = clampInsideRim(island, { x: nextX, y: unit.pos.y }, edge);
      if (clearLine(grid, side, unit.pos.x, unit.pos.y, kept.x, kept.y)) {
        unit.pos.x = kept.x;
        unit.pos.y = kept.y;
      }
    }
  }
  if (state.projectiles.length > 0 && state.tick % HIGH_WIND_SHOT_PERIOD === 0) {
    for (const island of state.islands) {
      bendShots(
        ctx,
        island.id,
        () => true,
        HIGH_WIND_SHOT_PUSH,
        () => HIGH_WIND_DIRECTION,
        null,
      );
    }
  }
}
