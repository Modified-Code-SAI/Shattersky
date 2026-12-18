/**
 * Powers: what a Paragon can do besides fight, the Invocations a Warden casts
 * on a raid, and the Warden powers used in defense.
 *
 * The game data says what each power costs, how long it takes and how big it
 * is, and names the rule that carries it out in `behaviour`. The rules are
 * here. A power whose rule has not been built yet is refused with
 * `notImplemented`, so new data can be added before its rule.
 */
import { sumRelicModifiers, type AbilityDef, type ParagonPowerDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  TICK_RATE,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type CastInvocationCommand,
  type Fixed,
  type RejectReason,
  type UseParagonPowerCommand,
  type UseWardenPowerCommand,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, radiusOf, type Body } from './bodies.ts';
import { canPay, isPoint, isWhole, pay } from './checks.ts';
import { damageStructure, knockBack, standing, strikeArea } from './combat.ts';
import {
  defendsIsland,
  findById,
  hasMutator,
  inTheFight,
  isTrap,
  newEntityId,
  raidOf,
  researchLevel,
  seatDefends,
  touchRoutes,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import {
  distanceSqToCentre,
  distanceSqToRect,
  footprintOf,
  rectCentre,
  rectOf,
  type Rect,
} from './geometry.ts';
import { quarterOf } from './nav.ts';
import { isEnragedBoss, paragonUnit, scaleParagonPower } from './paragons.ts';
import { arcApex, flightTicksFor, launch } from './projectiles.ts';
import { invocationAt } from './research.ts';
import type { SimPlayer, SimUnit, SimZone } from './state.ts';
import { callSkyfall, gravitate, hurlWreckage, raiseGravityWell, wreckageNear } from './isolde.ts';
import { callDawnbreak, pulseRadiance, raiseHardlightWall } from './sol.ts';
import { recordTeamInvocation } from './team.ts';
import { checkAndTriggerCombo } from './combos.ts';
import { lightningDash, raiseStaticField, tempestLeap } from './vessa.ts';
import { bendShots } from './wind.ts';
import { zoneReaches } from './zones.ts';

/** The rules that are built, by the kind of power that may name them. */
const PARAGON_RULES: readonly string[] = [
  'boulderHurl',
  'groundSlam',
  'titanform',
  'lightningDash',
  'staticField',
  'tempestRun',
  'gravityWell',
  'wreckageHurl',
  'skyfall',
  'hardlightWall',
  'radiance',
  'dawnbreak',
];
const INVOCATION_RULES: readonly string[] = [
  'starstrike',
  'mendingLight',
  'battleHymn',
  'stasis',
  'tremor',
  'lightstep',
  'veil',
  'gust',
];
/** The Invocations that lie on the ground as a zone for as long as they last. */
const ZONE_RULES: readonly string[] = [
  'mendingLight',
  'battleHymn',
  'stasis',
  'lightstep',
  'veil',
  'gust',
];
const WARDEN_RULES: readonly string[] = ['mend', 'ward', 'thunderclap'];

/** How high above the ground a Starstrike's shard starts its fall. */
const SHARD_HEIGHT = fixedFromInt(20);
/** Safe aim bound (1000 tiles), keeping dx^2 + dy^2 well inside Number.MAX_SAFE_INTEGER. */
const MAX_AIM_COORD = fixedFromInt(1000);

export function param(def: AbilityDef, key: string): number {
  return def.params[key] ?? 0;
}

/** Stuns a unit until at least `until` and cancels any in-flight attack or cast. */
export function stunUnit(unit: SimUnit, until: number): void {
  unit.stunnedUntilTick = Math.max(unit.stunnedUntilTick, until);
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  // One that is in the air is stunned from the moment it lands.
  if (unit.state !== 'airborne') unit.state = 'stunned';
}

// ---------------------------------------------------------------------------
// Paragon powers
// ---------------------------------------------------------------------------

export function checkParagonPower(
  ctx: Ctx,
  player: SimPlayer,
  command: UseParagonPowerCommand,
): RejectReason | null {
  const { state, index } = ctx;
  const slot: unknown = command.slot;
  if (slot !== 0 && slot !== 1 && slot !== 2) return 'malformed';
  if (command.at !== null) {
    if (!isPoint(command.at)) return 'malformed';
    if (Math.abs(command.at.x) > MAX_AIM_COORD || Math.abs(command.at.y) > MAX_AIM_COORD) {
      return 'malformed';
    }
  }
  if (command.target !== null && !isWhole(command.target)) return 'malformed';
  const paragon = player.paragon;
  const power = paragon === null ? undefined : index.paragon(paragon.type)?.powers[slot];
  if (paragon === null || power === undefined) return 'unknownType';
  if (!PARAGON_RULES.includes(power.behaviour)) return 'notImplemented';
  if (power.targeting === 'point' && command.at === null) return 'malformed';
  if (power.unlockTier > player.tier) return 'locked';

  const unit = paragonUnit(state, player);
  // Fallen or on its way to a raid, thrown, stunned, or busy with another power.
  if (unit === undefined || !inTheFight(unit) || unit.state === 'airborne') return 'onCooldown';
  if (power.targeting === 'point' && command.at !== null && power.rangeMilli === undefined) {
    const island = state.islands[unit.island];
    if (
      island === undefined ||
      distanceSqToCentre(island, command.at) > island.rimRadius * island.rimRadius
    ) {
      return 'unknownTarget';
    }
  }
  if (state.tick < unit.stunnedUntilTick || unit.cast !== null) return 'onCooldown';
  if (state.tick < (paragon.powerReadyTicks[slot] ?? 0)) return 'onCooldown';
  if (!canPay(player, power.cost)) return 'notEnoughResources';
  // Hurl needs a fallen building near enough to lift.
  if (power.behaviour === 'wreckageHurl' && wreckageNear(ctx, unit, power) === undefined) {
    return 'noWreckage';
  }
  return null;
}

/**
 * Starts a power. The Paragon stops what it is doing and holds still for the
 * power's wind-up, and the effect follows in its own turn.
 */
export function applyParagonPower(
  ctx: Ctx,
  player: SimPlayer,
  command: UseParagonPowerCommand,
): void {
  const { state, index, events } = ctx;
  const paragon = player.paragon;
  const unit = paragonUnit(state, player);
  const power = paragon === null ? undefined : index.paragon(paragon.type)?.powers[command.slot];
  if (paragon === null || unit === undefined || power === undefined) return;

  pay(player, power.cost);
  let cooldownTicks = ticksFromMs(power.cooldownMs);
  if (
    hasMutator(state, 'bossEnrage') &&
    defendsIsland(state, unit) &&
    isEnragedBoss(state, player)
  ) {
    cooldownTicks = Math.max(1, Math.trunc((cooldownTicks * 700) / 1000));
  }
  if (
    state.expedition !== null &&
    state.expedition.activeRelics.length > 0 &&
    !defendsIsland(state, unit)
  ) {
    const cdDelta = sumRelicModifiers(state.expedition.activeRelics).paragonCooldownPermille;
    if (cdDelta !== 0) {
      const factor = Math.max(250, 1000 + cdDelta);
      cooldownTicks = Math.max(1, Math.trunc((cooldownTicks * factor) / 1000));
    }
  }
  paragon.powerReadyTicks[command.slot] = state.tick + cooldownTicks;

  let at: { x: Fixed; y: Fixed } | null = null;
  if (power.targeting === 'point' && command.at !== null) {
    at = { x: command.at.x, y: command.at.y };
    const dx = fx.sub(at.x, unit.pos.x);
    const dy = fx.sub(at.y, unit.pos.y);
    const distance = fx.length(dx, dy);
    // A spot out of range is brought back to the edge of the range.
    const range = power.rangeMilli === undefined ? distance : fixedFromMilli(power.rangeMilli);
    if (distance > range) {
      at.x = fx.add(unit.pos.x, fx.scale(dx, range, distance));
      at.y = fx.add(unit.pos.y, fx.scale(dy, range, distance));
    }
    if (distance > 0) unit.facing = fx.atan2(dy, dx);
  }

  unit.cast = {
    slot: command.slot,
    at,
    tick: state.tick + ticksFromMs(power.windupMs ?? 0),
    struck: [],
  };
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.state = 'attacking';
  events.push({
    tick: state.tick,
    type: 'paragonPowerUsed',
    player: player.id,
    paragon: paragon.type,
    unit: unit.id,
    power: power.id,
    slot: command.slot,
    island: unit.island,
    from: { x: unit.pos.x, y: unit.pos.y },
    at: at === null ? null : { x: at.x, y: at.y },
  });
}

/** The moment a power takes effect, at the end of its wind-up. */
export function finishCast(ctx: Ctx, unit: SimUnit): void {
  const cast = unit.cast;
  unit.cast = null;
  if (cast === null) return;
  const power = ctx.index.paragon(unit.type)?.powers[cast.slot];
  if (power === undefined) return;
  switch (power.behaviour) {
    case 'boulderHurl':
      if (cast.at !== null) hurlBoulder(ctx, unit, power, cast.at);
      break;
    case 'groundSlam':
      slamGround(ctx, unit, power);
      break;
    case 'titanform':
      unit.formEndsTick = ctx.state.tick + ticksFromMs(power.durationMs ?? 0);
      break;
    case 'lightningDash':
      if (cast.at !== null) {
        lightningDash(ctx, unit, power, cast.at);
        checkAndTriggerCombo(
          ctx,
          'lightningDash',
          unit.owner,
          unit.island,
          cast.at,
          fixedFromMilli(power.radiusMilli ?? 3000),
        );
      }
      break;
    case 'staticField':
      raiseStaticField(ctx, unit, power);
      checkAndTriggerCombo(
        ctx,
        'staticField',
        unit.owner,
        unit.island,
        unit.pos,
        fixedFromMilli(power.radiusMilli ?? 4000),
      );
      break;
    case 'tempestRun': {
      // One leap now, and the next a moment later, until the run is over.
      const struck = tempestLeap(ctx, unit, power, cast.struck);
      if (struck !== null) {
        unit.cast = {
          slot: cast.slot,
          at: null,
          tick: ctx.state.tick + Math.max(1, ticksFromMs(param(power, 'everyMs'))),
          struck,
        };
      }
      break;
    }
    case 'gravityWell':
      if (cast.at !== null) {
        raiseGravityWell(ctx, unit, power, cast.at);
        checkAndTriggerCombo(
          ctx,
          'gravityWell',
          unit.owner,
          unit.island,
          cast.at,
          fixedFromMilli(power.radiusMilli ?? 4000),
        );
      }
      break;
    case 'wreckageHurl':
      if (cast.at !== null) hurlWreckage(ctx, unit, power, cast.at);
      break;
    case 'skyfall':
      if (cast.at !== null) callSkyfall(ctx, unit, power, cast.at);
      break;
    case 'hardlightWall':
      if (cast.at !== null) raiseHardlightWall(ctx, unit, power, cast.at);
      break;
    case 'radiance':
      pulseRadiance(ctx, unit, power);
      break;
    case 'dawnbreak':
      callDawnbreak(ctx, unit, power);
      break;
    default:
      break;
  }
}

/**
 * Boulder Hurl: a rock thrown in an arc. Where it comes down it hurts and
 * throws what is near, and hits walls many times as hard, so it opens a
 * stretch of wall at a stroke.
 */
function hurlBoulder(
  ctx: Ctx,
  unit: SimUnit,
  power: ParagonPowerDef,
  at: { readonly x: Fixed; readonly y: Fixed },
): void {
  const body = bodyOf(ctx, unit);
  const dx = fx.sub(at.x, unit.pos.x);
  const dy = fx.sub(at.y, unit.pos.y);
  const flightTicks = flightTicksFor(fx.length(dx, dy), param(power, 'speedMilliPerSec'));
  launch(ctx, {
    visual: power.id,
    owner: unit.owner,
    island: unit.island,
    source: unit.id,
    fromDefender: defendsIsland(ctx.state, unit),
    // Thrown from over its head.
    from: {
      x: unit.pos.x,
      y: unit.pos.y,
      z: fx.add(unit.height, fixedFromMilli(body?.heightMilli ?? 0)),
    },
    to: { x: at.x, y: at.y, z: fx.ZERO },
    flightTicks,
    apex: arcApex(ctx, flightTicks),
    target: null,
    damage: scaleParagonPower(ctx, unit, param(power, 'damage')),
    bonus: [{ category: 'wall', permille: param(power, 'wallDamagePermille') }],
    splash: fixedFromMilli(power.radiusMilli ?? 0),
    // A rock that bursts on the ground.
    hits: 'ground',
    knockback: param(power, 'knockback'),
  });
}

/** Ground Slam: a shockwave around the Paragon that hurts its enemies and throws them outward. */
function slamGround(ctx: Ctx, unit: SimUnit, power: ParagonPowerDef): void {
  const blow = {
    damage: scaleParagonPower(ctx, unit, param(power, 'damage')),
    bonus: [],
    knockback: param(power, 'knockback'),
    source: unit.id,
  };
  strikeArea(
    ctx,
    unit.island,
    { x: unit.pos.x, y: unit.pos.y },
    fixedFromMilli(power.radiusMilli ?? 0),
    // A shockwave through the ground.
    'ground',
    blow,
    defendsIsland(ctx.state, unit),
    unit.facing,
  );
}

// ---------------------------------------------------------------------------
// Invocations
// ---------------------------------------------------------------------------

export function checkInvocation(
  ctx: Ctx,
  player: SimPlayer,
  command: CastInvocationCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.invocation !== 'string' || !isPoint(command.at)) return 'malformed';
  const direction: unknown = command.direction;
  if (direction !== null && !(isWhole(direction) && direction >= 0 && direction < ANGLE_TURN)) {
    return 'malformed';
  }
  const def = index.invocation(command.invocation);
  if (def === undefined) return 'unknownType';
  if (!INVOCATION_RULES.includes(def.behaviour)) return 'notImplemented';
  if (def.targeting === 'direction' && direction === null) return 'malformed';
  const raid = raidOf(state, player);
  if (raid?.phase !== 'assault') return 'notRaiding';
  if (def.unlockTier > player.tier) return 'locked';
  const stock = player.invocations.find((entry) => entry.invocation === def.id);
  if ((stock?.count ?? 0) < 1) return 'noInvocationReady';
  const island = state.islands[raid.island];
  if (island === undefined) return 'notRaiding';
  // Anywhere on the island, and nowhere off it.
  if (distanceSqToCentre(island, command.at) > island.rimRadius * island.rimRadius) {
    return 'unknownTarget';
  }
  return null;
}

export function applyInvocation(ctx: Ctx, player: SimPlayer, command: CastInvocationCommand): void {
  const { state, index, events } = ctx;
  const known = index.invocation(command.invocation);
  const raid = raidOf(state, player);
  const stock = player.invocations.find((entry) => entry.invocation === command.invocation);
  if (known === undefined || raid === undefined || stock === undefined) return;
  // It is cast at the level its Warden has researched.
  const def = invocationAt(known, researchLevel(player, known.id));
  stock.count -= 1;
  const at = { x: command.at.x, y: command.at.y };
  const radius = fixedFromMilli(def.radiusMilli ?? 0);
  events.push({
    tick: state.tick,
    type: 'invocationCast',
    player: player.id,
    invocation: def.id,
    island: raid.island,
    at: { x: at.x, y: at.y },
    direction: def.targeting === 'direction' ? command.direction : null,
  });

  if (def.behaviour === 'starstrike') {
    // A shard falls from the sky. Where it lands it hurts and throws whatever
    // defends the island, and breaks what stands there.
    launch(ctx, {
      visual: def.id,
      owner: player.id,
      island: raid.island,
      source: 0,
      fromDefender: false,
      from: { x: at.x, y: at.y, z: SHARD_HEIGHT },
      to: { x: at.x, y: at.y, z: fx.ZERO },
      // At least a tick, so that it lands among this tick's fighting.
      flightTicks: Math.max(1, ticksFromMs(param(def, 'fallMs'))),
      apex: fx.ZERO,
      target: null,
      damage: param(def, 'damage'),
      bonus: [],
      splash: radius,
      // It falls from the sky, through whatever flies in its way.
      hits: 'both',
      knockback: param(def, 'knockback'),
    });
    checkAndTriggerCombo(ctx, 'starstrike', player.id, raid.island, at, radius);
  } else if (def.behaviour === 'tremor') {
    quake(ctx, raid.island, at, radius, def);
  } else if (ZONE_RULES.includes(def.behaviour)) {
    state.zones.push({
      id: newEntityId(state),
      ability: def.id,
      owner: player.id,
      island: raid.island,
      at,
      radius,
      // A Gust blows the way it was aimed. The others have no heading.
      direction: def.targeting === 'direction' ? command.direction : null,
      startTick: state.tick,
      endTick: state.tick + ticksFromMs(def.durationMs ?? 0),
      behaviour: def.behaviour,
      structure: null,
      // A Mending Light keeps its strength from the moment it is cast. The
      // others read their numbers from the game data while they last.
      amount: param(def, 'healPerSecond'),
    });
    if (def.behaviour === 'gust') {
      checkAndTriggerCombo(
        ctx,
        'gust',
        player.id,
        raid.island,
        at,
        radius,
        command.direction ?? null,
      );
    }
  }
  recordTeamInvocation(ctx, raid, player.id, at);
}

/**
 * Tremor: the ground shakes. Every building the circle reaches loses a share
 * of the strength it has left, so that Tremors alone never bring one down. A
 * piece of wall loses a larger share of its full strength, so that they crack
 * walls through. What lies hidden is not harmed, and a Ward holds.
 */
function quake(
  ctx: Ctx,
  islandId: number,
  at: { readonly x: Fixed; readonly y: Fixed },
  radius: Fixed,
  def: AbilityDef,
): void {
  const { state, index } = ctx;
  for (const structure of state.structures) {
    if (structure.island !== islandId || structure.hidden) continue;
    const structureDef = index.structure(structure.type);
    if (structureDef === undefined) continue;
    const rect = rectOf(structureDef, structure.tile, structure.facing);
    if (distanceSqToRect(rect, at) > radius * radius) continue;
    const wall = structureDef.category === 'wall';
    const share = param(def, wall ? 'wallSharePermille' : 'sharePermille');
    const centre = rectCentre(rect);
    // It falls away from the middle of the quake.
    const away = fx.atan2(fx.sub(centre.y, at.y), fx.sub(centre.x, at.x));
    damageStructure(
      ctx,
      structure,
      structureDef,
      Math.trunc(((wall ? structure.maxHp : structure.hp) * share) / 1000),
      null,
      away,
    );
  }
}

// ---------------------------------------------------------------------------
// Warden powers
// ---------------------------------------------------------------------------

export function checkWardenPower(
  ctx: Ctx,
  player: SimPlayer,
  command: UseWardenPowerCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (typeof command.power !== 'string' || !isWhole(command.island)) return 'malformed';
  if (command.at !== null && !isPoint(command.at)) return 'malformed';
  if (command.structure !== null && !isWhole(command.structure)) return 'malformed';
  const slot = index.data.wardenPowers.findIndex((entry) => entry.id === command.power);
  const def = index.data.wardenPowers[slot];
  if (def === undefined) return 'unknownType';
  if (!WARDEN_RULES.includes(def.behaviour)) return 'notImplemented';
  const island = state.islands[command.island];
  if (island === undefined) return 'unknownPlayer';
  // Your own stronghold, or your partner's.
  if (!seatDefends(state, player.id, command.island)) return 'notYours';

  if (def.targeting === 'structure') {
    if (command.structure === null) return 'malformed';
    const structure = findById(state.structures, command.structure);
    if (structure?.island !== command.island || !standing(structure) || isTrap(index, structure)) {
      return 'unknownTarget';
    }
  } else {
    if (command.at === null) return 'malformed';
    if (distanceSqToCentre(island, command.at) > island.rimRadius * island.rimRadius) {
      return 'unknownTarget';
    }
  }
  if (state.tick < (player.wardenPowerReadyTicks[slot] ?? 0)) return 'onCooldown';
  if (!canPay(player, def.cost)) return 'notEnoughResources';
  return null;
}

export function applyWardenPower(
  ctx: Ctx,
  player: SimPlayer,
  command: UseWardenPowerCommand,
): void {
  const { state, index, events } = ctx;
  const slot = index.data.wardenPowers.findIndex((entry) => entry.id === command.power);
  const def = index.data.wardenPowers[slot];
  if (def === undefined) return;
  pay(player, def.cost);
  player.wardenPowerReadyTicks[slot] = state.tick + ticksFromMs(def.cooldownMs);
  const endTick = state.tick + ticksFromMs(def.durationMs ?? 0);
  const structure =
    command.structure === null ? undefined : findById(state.structures, command.structure);
  const at = command.at === null ? null : { x: command.at.x, y: command.at.y };
  events.push({
    tick: state.tick,
    type: 'wardenPowerUsed',
    player: player.id,
    power: def.id,
    island: command.island,
    at: def.targeting === 'structure' ? null : at,
    structure: def.targeting === 'structure' ? (structure?.id ?? null) : null,
  });

  if (def.behaviour === 'thunderclap') {
    if (at !== null) thunderclap(ctx, command.island, at, def);
    return;
  }
  const structureDef = structure === undefined ? undefined : index.structure(structure.type);
  if (structure === undefined || structureDef === undefined) return;
  if (def.behaviour === 'ward') {
    structure.wardedUntilTick = Math.max(structure.wardedUntilTick, endTick);
    structure.wardStartTick = state.tick;
    structure.wardParried = false;
  }

  // Mend and Ward both show as a zone that covers the structure while they last.
  const { w, h } = footprintOf(structureDef, structure.facing);
  const centre = rectCentre(rectOf(structureDef, structure.tile, structure.facing));
  state.zones.push({
    id: newEntityId(state),
    ability: def.id,
    owner: player.id,
    island: command.island,
    at: centre,
    radius: fx.scale(fixedFromInt(Math.max(w, h)), 1, 2),
    direction: null,
    startTick: state.tick,
    endTick,
    behaviour: def.behaviour,
    structure: structure.id,
    amount:
      def.behaviour === 'mend'
        ? Math.trunc((structure.maxHp * param(def, 'repairPermille')) / 1000)
        : 0,
  });
}

/** Thunderclap: every raider in a small circle can do nothing for a moment. */
function thunderclap(
  ctx: Ctx,
  islandId: number,
  at: { readonly x: Fixed; readonly y: Fixed },
  def: AbilityDef,
): void {
  const { state } = ctx;
  const until = state.tick + ticksFromMs(param(def, 'stunMs'));
  const radius = fixedFromMilli(def.radiusMilli ?? 0);
  for (const unit of state.units) {
    if (unit.island !== islandId || !inTheFight(unit) || defendsIsland(state, unit)) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const reach = radius + radiusOf(body);
    if (fx.lengthSq(fx.sub(unit.pos.x, at.x), fx.sub(unit.pos.y, at.y)) > reach * reach) continue;
    stunUnit(unit, until);
  }
}

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

/**
 * How much the Battle Hymns a unit stands in raise one of its numbers, in
 * thousandths: 1000 for a unit in none. `what` is the number: the hymn's
 * `damagePermille` or its `speedPermille`. A hymn sings for the side that cast
 * it, on the ground and in the air, for as long as its zone lies there. Two
 * hymns do not add up: the stronger one counts. Each is read at the level its
 * Warden has researched.
 */
export function hymnOf(
  ctx: Ctx,
  unit: SimUnit,
  body: Body,
  what: 'damagePermille' | 'speedPermille' | 'attackSpeedPermille' | 'damageTakenPermille',
): number {
  const { state, index } = ctx;
  const minimize = what === 'damageTakenPermille';
  let best = 1000;
  for (const zone of state.zones) {
    if (zone.behaviour !== 'battleHymn' || zone.island !== unit.island) continue;
    if (defendsIsland(state, unit) !== seatDefends(state, zone.owner, zone.island)) continue;
    if (!zoneReaches(zone, unit.pos, body)) continue;
    const known = index.invocation(zone.ability);
    if (known === undefined) continue;
    const def = invocationAt(known, researchLevel(state.players[zone.owner], known.id));
    const value = param(def, what);
    if (minimize) {
      if (value > 0) best = Math.min(best, value);
    } else {
      best = Math.max(best, value);
    }
  }
  return best;
}

/**
 * True for a structure a Stasis holds still: one whose footprint reaches into
 * the zone, for as long as the zone lies there.
 */
export function stilled(ctx: Ctx, islandId: number, rect: Rect): boolean {
  for (const zone of ctx.state.zones) {
    if (zone.behaviour !== 'stasis' || zone.island !== islandId) continue;
    if (distanceSqToRect(rect, zone.at) <= zone.radius * zone.radius) return true;
  }
  return false;
}

/** A Mending Light heals the troops of the side that cast it, a little each tick. */
function heal(ctx: Ctx, zone: SimZone, tickOfZone: number): void {
  const { state } = ctx;
  // So many hit points a second, spread evenly over the ticks of each second.
  const share =
    Math.floor((zone.amount * tickOfZone) / TICK_RATE) -
    Math.floor((zone.amount * (tickOfZone - 1)) / TICK_RATE);
  if (share <= 0) return;
  const side = seatDefends(state, zone.owner, zone.island);
  for (const unit of ctx.unitsOn[zone.island] ?? []) {
    if (!inTheFight(unit) || unit.hp >= unit.maxHp) continue;
    if (defendsIsland(state, unit) !== side) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined || !zoneReaches(zone, unit.pos, body)) continue;
    unit.hp = Math.min(unit.maxHp, unit.hp + share);
  }
}

/**
 * A Gust blows in beats: on the tick it is cast and every so often after it,
 * for as long as it lasts. Each beat throws every unit that stands in it the
 * way the wind goes, whichever side it is on, as a knockback does: the light
 * ones far and the heavy ones not at all. Enemy troops caught in the blast are
 * also briefly disrupted.
 */
function blow(ctx: Ctx, zone: SimZone, tickOfZone: number): void {
  const { state, index } = ctx;
  const known = index.invocation(zone.ability);
  if (known === undefined || zone.direction === null) return;
  // As its Warden has researched it, read at each beat.
  const def = invocationAt(known, researchLevel(state.players[zone.owner], known.id));
  if (tickOfZone % Math.max(1, ticksFromMs(param(def, 'everyMs'))) !== 0) return;
  const push = param(def, 'push');
  const stunTicks = ticksFromMs(param(def, 'stunMs'));
  const casterDefends = seatDefends(state, zone.owner, zone.island);
  for (const unit of ctx.unitsOn[zone.island] ?? []) {
    if (!inTheFight(unit)) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined || !zoneReaches(zone, unit.pos, body)) continue;
    knockBack(ctx, unit, body, push, zone.direction);
    if (stunTicks > 0 && defendsIsland(state, unit) !== casterDefends) {
      stunUnit(unit, state.tick + stunTicks);
    }
  }
  // And the shots in it, whoever fired them.
  const radiusSq = zone.radius * zone.radius;
  const reaches = (point: Vec2): boolean =>
    fx.lengthSq(fx.sub(point.x, zone.at.x), fx.sub(point.y, zone.at.y)) <= radiusSq;
  const along = zone.direction;
  bendShots(ctx, zone.island, reaches, push, () => along, null);
}

/** A Mend repairs its structure, a little each tick. False once there is nothing left to mend. */
function repair(ctx: Ctx, zone: SimZone, tickOfZone: number, span: number): boolean {
  const { state } = ctx;
  const structure =
    zone.structure === null ? undefined : findById(state.structures, zone.structure);
  if (!standing(structure)) return false;
  const share =
    Math.floor((zone.amount * tickOfZone) / span) -
    Math.floor((zone.amount * (tickOfZone - 1)) / span);
  if (share <= 0 || structure.hp >= structure.maxHp) return true;
  const quarter = quarterOf(structure);
  structure.hp = Math.min(structure.maxHp, structure.hp + share);
  // A structure that is a quarter stronger takes that much longer to break through.
  if (quarterOf(structure) !== quarter) touchRoutes(state.islands[structure.island]);
  return true;
}

/** Runs every zone for one tick, and clears away the ones that are over. */
export function advanceZones(ctx: Ctx): void {
  const { state } = ctx;
  if (state.zones.length === 0) return;
  let over = false;
  for (const zone of state.zones) {
    const tickOfZone = state.tick - zone.startTick;
    const span = zone.endTick - zone.startTick;
    if (zone.behaviour === 'gust' && tickOfZone < span) blow(ctx, zone, tickOfZone);
    if (tickOfZone >= 1 && tickOfZone <= span) {
      if (zone.behaviour === 'mendingLight') heal(ctx, zone, tickOfZone);
      else if (zone.behaviour === 'gravityWell') gravitate(ctx, zone);
      else if (zone.behaviour === 'mend' && !repair(ctx, zone, tickOfZone, span)) {
        zone.endTick = state.tick;
      }
    }
    if (state.tick >= zone.endTick) over = true;
  }
  if (over) state.zones = state.zones.filter((zone) => state.tick < zone.endTick);
}
