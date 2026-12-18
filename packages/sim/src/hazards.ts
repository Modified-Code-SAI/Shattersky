/**
 * Shattersky 2.0: Deterministic Interactive Biome Hazards.
 *
 * When `ctx.state.enableBiomeHazards` is enabled, periodically spawns biome-specific
 * hazard zones using `state.rng`, pulses their tactical effects on a fixed cadence,
 * emits `biomeHazardPulse`, and expires them cleanly.
 *
 * Biome mapping:
 * - `highmeadow` -> `tailwindGust` (directional wind push + projectile bending)
 * - `suncrest`   -> `magmaFissure` (ground scorching magma damage)
 * - `frostspire` -> `frostSquall` (chill slow / brief stun + light frost damage)
 * - `stormpeak`  -> `lightningConduit` (chain lightning strike across nearby units)
 */
import {
  ANGLE_TURN,
  fixedFromMilli,
  type Angle,
  type BiomeHazardKind,
  type Fixed,
  type IslandId,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, radiusOf } from './bodies.ts';
import { damageUnit, knockBack } from './combat.ts';
import { inTheFight, newEntityId, type Ctx } from './context.ts';
import * as fx from './fx.ts';
import { nextInt } from './rng.ts';
import type { SimBiomeHazard, SimIsland, SimState, SimUnit } from './state.ts';
import { bendShots } from './wind.ts';

/** Ticks between biome hazard spawn waves (18 seconds at 20 Hz). */
export const HAZARD_SPAWN_INTERVAL_TICKS = 360;
/** Lifetime of each spawned biome hazard zone (8 seconds = 160 ticks at 20 Hz). */
export const HAZARD_DURATION_TICKS = 160;
/** Pulse cadence for active biome hazards (1 second = 20 ticks at 20 Hz). */
export const HAZARD_PULSE_INTERVAL_TICKS = 20;
/** Maximum simultaneous biome hazards allowed on a single island. */
export const MAX_HAZARDS_PER_ISLAND = 2;

const HAZARD_RADII: Readonly<Record<BiomeHazardKind, Fixed>> = {
  tailwindGust: fixedFromMilli(4200),
  magmaFissure: fixedFromMilli(3200),
  frostSquall: fixedFromMilli(3800),
  lightningConduit: fixedFromMilli(3600),
};

/** Push force applied by a Highmeadow `tailwindGust` pulse. */
export const TAILWIND_GUST_PUSH = 240_000;
/** Ground damage dealt per Suncrest `magmaFissure` pulse. */
export const MAGMA_FISSURE_DAMAGE = 35;
/** Brief stun duration applied by a Frostspire `frostSquall` pulse (0.5s = 10 ticks). */
export const FROST_SQUALL_STUN_TICKS = 10;
/** Attack cadence slow applied by a Frostspire `frostSquall` pulse (0.8s = 16 ticks). */
export const FROST_SQUALL_SLOW_TICKS = 16;
/** Light chill damage per Frostspire `frostSquall` pulse. */
export const FROST_SQUALL_DAMAGE = 12;
/** Chain lightning damage per Stormpeak `lightningConduit` pulse. */
export const LIGHTNING_CONDUIT_DAMAGE = 40;
/** Brief shock stun duration on Stormpeak `lightningConduit` pulse (0.3s = 6 ticks). */
export const LIGHTNING_CONDUIT_STUN_TICKS = 6;
/** Maximum units struck per Stormpeak `lightningConduit` chain pulse. */
export const LIGHTNING_CONDUIT_MAX_TARGETS = 3;
/** Extra arc reach beyond the conduit circle for Stormpeak lightning chains. */
export const LIGHTNING_CONDUIT_CHAIN_MARGIN = fixedFromMilli(2000);

function unitsOnIsland(ctx: Ctx, islandId: IslandId): readonly SimUnit[] {
  if (ctx.unitsOn.length > 0) return ctx.unitsOn[islandId] ?? [];
  return ctx.state.units.filter((unit) => unit.island === islandId);
}

/** Maps a match biome identifier to its signature environmental hazard kind. */
export function hazardKindForBiome(biomeId: SimState['biomeId']): BiomeHazardKind {
  switch (biomeId) {
    case 'highmeadow':
      return 'tailwindGust';
    case 'suncrest':
      return 'magmaFissure';
    case 'frostspire':
      return 'frostSquall';
    case 'stormpeak':
      return 'lightningConduit';
  }
}

function pickHazardPoint(state: SimState, island: SimIsland): Vec2 {
  const angle: Angle = nextInt(state.rng, ANGLE_TURN);
  const minR = fx.scale(island.buildRadius, 200, 1000);
  const maxR = fx.scale(island.buildRadius, 750, 1000);
  const span = Math.max(1, maxR - minR);
  const dist = (minR + nextInt(state.rng, span)) as Fixed;
  return {
    x: fx.add(island.centre.x, fx.mul(fx.cos(angle), dist)),
    y: fx.add(island.centre.y, fx.mul(fx.sin(angle), dist)),
  };
}

function spawnHazardOnIsland(state: SimState, island: SimIsland, kind: BiomeHazardKind): void {
  let countOnIsland = 0;
  for (const existing of state.hazards) {
    if (existing.island === island.id) countOnIsland += 1;
  }
  if (countOnIsland >= MAX_HAZARDS_PER_ISLAND) return;

  const at = pickHazardPoint(state, island);
  const direction: Angle | null =
    kind === 'tailwindGust' ? nextInt(state.rng, 8) * (ANGLE_TURN / 8) : null;

  state.hazards.push({
    id: newEntityId(state),
    island: island.id,
    kind,
    at,
    radius: HAZARD_RADII[kind],
    direction,
    activeUntilTick: state.tick + HAZARD_DURATION_TICKS,
  });
}

function stunBriefly(unit: SimUnit, untilTick: number): void {
  unit.stunnedUntilTick = Math.max(unit.stunnedUntilTick, untilTick);
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  if (unit.state !== 'airborne') unit.state = 'stunned';
}

/** Emits `biomeHazardPulse` and executes one deterministic pulse of a biome hazard. */
export function pulseBiomeHazard(ctx: Ctx, hazard: SimBiomeHazard): void {
  const { state, events } = ctx;
  events.push({
    tick: state.tick,
    type: 'biomeHazardPulse',
    hazard: hazard.id,
    kind: hazard.kind,
    island: hazard.island,
    at: { x: hazard.at.x, y: hazard.at.y },
    radius: hazard.radius,
    direction: hazard.direction,
  });

  const units = unitsOnIsland(ctx, hazard.island);

  switch (hazard.kind) {
    case 'tailwindGust': {
      const dir = hazard.direction ?? 0;
      for (const unit of units) {
        if (!inTheFight(unit)) continue;
        const body = bodyOf(ctx, unit);
        if (body === undefined) continue;
        const reach = hazard.radius + radiusOf(body);
        if (
          fx.lengthSq(fx.sub(unit.pos.x, hazard.at.x), fx.sub(unit.pos.y, hazard.at.y)) >
          reach * reach
        ) {
          continue;
        }
        knockBack(ctx, unit, body, TAILWIND_GUST_PUSH, dir);
      }
      const radiusSq = hazard.radius * hazard.radius;
      const reaches = (point: Vec2): boolean =>
        fx.lengthSq(fx.sub(point.x, hazard.at.x), fx.sub(point.y, hazard.at.y)) <= radiusSq;
      bendShots(ctx, hazard.island, reaches, TAILWIND_GUST_PUSH, () => dir, null);
      break;
    }

    case 'magmaFissure': {
      for (const unit of units) {
        if (!inTheFight(unit)) continue;
        const body = bodyOf(ctx, unit);
        if (body?.layer !== 'ground') continue;
        const reach = hazard.radius + radiusOf(body);
        if (
          fx.lengthSq(fx.sub(unit.pos.x, hazard.at.x), fx.sub(unit.pos.y, hazard.at.y)) >
          reach * reach
        ) {
          continue;
        }
        damageUnit(ctx, unit, MAGMA_FISSURE_DAMAGE, null);
      }
      break;
    }

    case 'frostSquall': {
      const stunUntil = state.tick + FROST_SQUALL_STUN_TICKS;
      const slowUntil = state.tick + FROST_SQUALL_SLOW_TICKS;
      for (const unit of units) {
        if (!inTheFight(unit)) continue;
        const body = bodyOf(ctx, unit);
        if (body === undefined) continue;
        const reach = hazard.radius + radiusOf(body);
        if (
          fx.lengthSq(fx.sub(unit.pos.x, hazard.at.x), fx.sub(unit.pos.y, hazard.at.y)) >
          reach * reach
        ) {
          continue;
        }
        damageUnit(ctx, unit, FROST_SQUALL_DAMAGE, null);
        if (!inTheFight(unit)) continue;
        unit.attackReadyTick = Math.max(unit.attackReadyTick, slowUntil);
        stunBriefly(unit, stunUntil);
      }
      break;
    }

    case 'lightningConduit': {
      const searchRadius = fx.add(hazard.radius, LIGHTNING_CONDUIT_CHAIN_MARGIN);
      const candidates: { unit: SimUnit; distSq: number }[] = [];
      for (const unit of units) {
        if (!inTheFight(unit)) continue;
        const body = bodyOf(ctx, unit);
        if (body === undefined) continue;
        const reach = searchRadius + radiusOf(body);
        const distSq = fx.lengthSq(
          fx.sub(unit.pos.x, hazard.at.x),
          fx.sub(unit.pos.y, hazard.at.y),
        );
        if (distSq > reach * reach) continue;
        candidates.push({ unit, distSq });
      }
      candidates.sort((a, b) => a.distSq - b.distSq || a.unit.id - b.unit.id);
      const shockUntil = state.tick + LIGHTNING_CONDUIT_STUN_TICKS;
      for (const entry of candidates.slice(0, LIGHTNING_CONDUIT_MAX_TARGETS)) {
        damageUnit(ctx, entry.unit, LIGHTNING_CONDUIT_DAMAGE, null);
        if (inTheFight(entry.unit)) stunBriefly(entry.unit, shockUntil);
      }
      break;
    }
  }
}

/**
 * Advances interactive biome hazards for one tick when `state.enableBiomeHazards`
 * is true: expires finished zones, periodically spawns new zones matching
 * `state.biomeId`, and pulses active zones on their fixed tick cadence.
 */
export function advanceBiomeHazards(ctx: Ctx): void {
  const { state } = ctx;
  if (!state.enableBiomeHazards || state.match.phase === 'ended') return;

  // 1. Expire completed hazards cleanly.
  if (state.hazards.length > 0) {
    state.hazards = state.hazards.filter((hazard) => state.tick < hazard.activeUntilTick);
  }

  // 2. Spawn periodic deterministic biome hazards.
  if (state.tick >= state.nextHazardTick) {
    state.nextHazardTick = state.tick + HAZARD_SPAWN_INTERVAL_TICKS;
    const kind = hazardKindForBiome(state.biomeId);

    const raidedIslands = new Set<IslandId>();
    for (const raid of state.raids) {
      if (raid.phase !== 'ended') raidedIslands.add(raid.island);
    }

    for (const island of state.islands) {
      if (raidedIslands.size > 0 && !raidedIslands.has(island.id)) continue;
      spawnHazardOnIsland(state, island, kind);
    }
  }

  // 3. Pulse every active hazard on its cadence (including its spawn tick).
  for (const hazard of state.hazards) {
    if ((hazard.activeUntilTick - state.tick) % HAZARD_PULSE_INTERVAL_TICKS === 0) {
      pulseBiomeHazard(ctx, hazard);
    }
  }
}
