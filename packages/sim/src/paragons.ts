/**
 * Paragons: where they stand, how they travel to a raid and back, how they
 * fall and come back, and the orders their Wardens give them.
 *
 * A Paragon is a unit like any other while it stands on an island, so the
 * fighting itself is in `units.ts`. What is here is everything that makes it
 * one of a kind: there is one for each Warden, it is steered, and it is never
 * gone for good.
 */
import type { DataIndex, ParagonDef } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type Fixed,
  type LandParagonCommand,
  type OrderParagonCommand,
  type RejectReason,
} from '@shattersky/protocol';
import { bodyOf, newUnit, restHeightOf } from './bodies.ts';
import { isPoint, isRecord, isWhole } from './checks.ts';
import {
  activeRaidOn,
  defendsIsland,
  findById,
  hasEconomy,
  hasMutator,
  hasWorking,
  inTheFight,
  insertById,
  isTrap,
  newEntityId,
  raidOf,
  structureWithRole,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import {
  distanceSqToCentre,
  distanceSqToRect,
  frontOf,
  inLandingRing,
  rectCentre,
  rectOf,
} from './geometry.ts';
import { MAX_BODY, gridOf, isReachableFromRim, pushOut, tileAt } from './nav.ts';
import type { SimLanding, SimPlayer, SimState, SimUnit } from './state.ts';

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

/** The way a Paragon faces beside its Starheart: south, away from it. */
const SOUTH: Angle = 49152;

/** How far apart the spots are that a Paragon looks at when its place at home is taken. */
const HOME_STEP = fixedFromMilli(500);

/**
 * True when a body of this radius has room to stand at a spot on a Warden's
 * own island: inside the rim, and clear of everything that takes up room on
 * the ground. The Warden's own gates are open to it, and rubble and traps are
 * no obstacle.
 */
function roomAt(
  state: SimState,
  index: DataIndex,
  seat: number,
  spot: { x: Fixed; y: Fixed },
  radius: Fixed,
): boolean {
  const island = state.islands[seat];
  if (island === undefined) return true;
  const edge = fx.sub(island.rimRadius, radius);
  if (distanceSqToCentre(island, spot) > edge * edge) return false;
  for (const structure of state.structures) {
    if (structure.island !== seat || structure.state === 'destroyed') continue;
    const def = index.structure(structure.type);
    if (def === undefined || def.category === 'trap' || def.passableByOwner === true) continue;
    const rect = rectOf(def, structure.tile, structure.facing);
    if (distanceSqToRect(rect, spot) < radius * radius) return false;
  }
  return true;
}

/**
 * A Paragon's post at home, and the way it faces there: at the door of its
 * Warden's Paragon Sanctum, whether the Sanctum stands, is still being built
 * or lies in ruins. A Warden with no Sanctum has it just south of the
 * Starheart, and on an island with neither it is in the middle.
 */
function homePost(
  state: SimState,
  index: DataIndex,
  seat: number,
  radius: Fixed,
): { x: Fixed; y: Fixed; facing: Angle } {
  const island = state.islands[seat];
  // Its body, and half a tile of room between it and the wall behind it.
  const out = fx.add(radius, fixedFromMilli(500));
  const sanctum = structureWithRole(state, index, seat, 'homesParagon');
  const sanctumDef = sanctum === undefined ? undefined : index.structure(sanctum.type);
  if (sanctum !== undefined && sanctumDef !== undefined) {
    const door = frontOf(rectOf(sanctumDef, sanctum.tile, sanctum.facing), sanctum.facing);
    if (sanctum.facing === 0) return { x: fx.add(door.x, out), y: door.y, facing: door.angle };
    if (sanctum.facing === 1) return { x: door.x, y: fx.add(door.y, out), facing: door.angle };
    if (sanctum.facing === 2) return { x: fx.sub(door.x, out), y: door.y, facing: door.angle };
    return { x: door.x, y: fx.sub(door.y, out), facing: door.angle };
  }
  for (const structure of state.structures) {
    if (structure.island !== seat || structure.type !== index.core.id) continue;
    const rect = rectOf(index.core, structure.tile, structure.facing);
    return { x: rectCentre(rect).x, y: fx.sub(rect.y0, out), facing: SOUTH };
  }
  return { x: island?.centre.x ?? fx.ZERO, y: island?.centre.y ?? fx.ZERO, facing: SOUTH };
}

/**
 * Where a Paragon stands at home and comes back to life, and the way it
 * faces: its post, or the nearest free ground (preferring ground reachable
 * from the outer rim so it never spawns inside a sealed pocket).
 */
export function homeSpot(
  state: SimState,
  index: DataIndex,
  seat: number,
  ctx?: Ctx,
): { x: Fixed; y: Fixed; facing: Angle } {
  const island = state.islands[seat];
  const paragon = state.players[seat]?.paragon;
  const radius = paragon == null ? 0 : (index.paragon(paragon.type)?.radiusMilli ?? 0);
  const post = homePost(state, index, seat, fixedFromMilli(radius));
  if (island === undefined) return post;

  // The same body the physics gives it against structures.
  const body = fx.min(fixedFromMilli(radius), MAX_BODY);
  const grid = ctx === undefined ? undefined : gridOf(ctx, seat);
  const reachable = (spot: { x: Fixed; y: Fixed }): boolean =>
    grid === undefined || isReachableFromRim(grid, 'defender', tileAt(grid, spot.x, spot.y));

  if (roomAt(state, index, seat, post, body) && reachable(post)) return post;
  // Look further and further out, a ring of spots at a time, and take the
  // nearest spot with room (preferring spots reachable from the rim).
  let bestReachable: { x: Fixed; y: Fixed; facing: Angle } | null = null;
  let bestReachableSq = 0;
  let bestAny: { x: Fixed; y: Fixed; facing: Angle } | null = null;
  let bestAnySq = 0;
  const rings = Math.ceil((island.sizeTiles * fixedFromMilli(1000)) / HOME_STEP);
  for (let ring = 1; ring <= rings; ring++) {
    const reach = ring * HOME_STEP;
    if (bestReachable !== null && reach * reach > bestReachableSq) break;
    if (grid === undefined && bestAny !== null && reach * reach > bestAnySq) break;
    for (let j = -ring; j <= ring; j++) {
      for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const spot = {
          x: fx.add(post.x, (i * HOME_STEP) as Fixed),
          y: fx.add(post.y, (j * HOME_STEP) as Fixed),
          facing: post.facing,
        };
        const distanceSq = fx.lengthSq(fx.sub(spot.x, post.x), fx.sub(spot.y, post.y));
        if (!roomAt(state, index, seat, spot, body)) continue;
        if (bestAny === null || distanceSq < bestAnySq) {
          bestAny = spot;
          bestAnySq = distanceSq;
        }
        if (reachable(spot) && (bestReachable === null || distanceSq < bestReachableSq)) {
          bestReachable = spot;
          bestReachableSq = distanceSq;
        }
      }
    }
  }
  return bestReachable ?? bestAny ?? post;
}

/**
 * Ensures no ground defending unit (Champion or defender) on `islandId` is
 * left overlapping or trapped inside a newly placed or moved structure.
 */
export function evictOverlappedDefenders(ctx: Ctx, islandId: number): void {
  const { state, index } = ctx;
  const island = state.islands[islandId];
  const grid = gridOf(ctx, islandId);
  if (island === undefined || grid === undefined) return;
  for (const unit of state.units) {
    if (unit.island !== islandId || !inTheFight(unit) || !defendsIsland(state, unit)) continue;
    const body = bodyOf(ctx, unit);
    if (body?.layer !== 'ground') continue;
    const radius = fx.min(fixedFromMilli(body.radiusMilli), MAX_BODY);
    const tile = tileAt(grid, unit.pos.x, unit.pos.y);
    const blocked =
      !roomAt(state, index, islandId, unit.pos, radius) ||
      (grid.blocker[tile] !== 0 && grid.gate[tile] !== 1);
    if (!blocked) continue;
    // First push cleanly out of structures; if still sealed/blocked, step to a reachable open spot.
    pushOut(grid, 'defender', unit.pos, radius);
    const afterTile = tileAt(grid, unit.pos.x, unit.pos.y);
    if (
      !roomAt(state, index, islandId, unit.pos, radius) ||
      !isReachableFromRim(grid, 'defender', afterTile)
    ) {
      const spot = homeSpot(state, index, islandId, ctx);
      unit.pos.x = spot.x;
      unit.pos.y = spot.y;
    }
  }
}

/** A Warden's Paragon as a unit, alive and on an island. Undefined when it is neither. */
export function paragonUnit(state: SimState, player: SimPlayer): SimUnit | undefined {
  const id = player.paragon?.unit ?? null;
  return id === null ? undefined : findById(state.units, id);
}

/** True when `bossEnrage` applies to this seat's defending Paragon. */
export function isEnragedBoss(state: SimState, player: SimPlayer): boolean {
  if (!hasMutator(state, 'bossEnrage')) return false;
  if (state.players.length === 1) return true;
  return player.team !== state.players[0]?.team;
}

/** Max HP of a Paragon at `level`, including `bossEnrage` (+35% HP) for enraged bosses. */
export function paragonMaxHp(
  state: SimState,
  def: ParagonDef,
  level: number,
  player: SimPlayer,
): number {
  const idx = Math.min(Math.max(1, level), def.levels.length) - 1;
  const base = def.levels[idx]?.hp ?? def.levels[0]?.hp ?? 1;
  return isEnragedBoss(state, player) ? Math.trunc((base * 1350) / 1000) : base;
}

/**
 * Scales a Paragon's power damage or heal cleanly from `def.levels[level - 1]`
 * relative to `def.levels[0]`. Level 1 returns `base` unchanged.
 */
export function scaleParagonPower(ctx: Ctx, unit: SimUnit, base: number): number {
  if (base <= 0 || unit.level <= 1) return base;
  const def = ctx.index.paragon(unit.type);
  const first = def?.levels[0]?.damage;
  const current = def?.levels[Math.min(unit.level, def.levels.length) - 1]?.damage;
  if (first === undefined || current === undefined || first <= 0) return base;
  return Math.trunc((base * current) / first);
}

/**
 * Upgrades a Warden's Paragon to match their new Starheart tier, preserving
 * existing damage while granting the gained max HP delta.
 */
export function upgradeParagon(state: SimState, index: DataIndex, player: SimPlayer): void {
  const paragon = player.paragon;
  if (paragon === null) return;
  const def = index.paragon(paragon.type);
  if (def === undefined) return;
  const targetLevel = Math.min(Math.max(1, player.tier), def.levels.length);
  const unit =
    paragonUnit(state, player) ??
    state.landings.find((landing) => landing.passenger !== null && landing.owner === player.id)
      ?.passenger ??
    undefined;
  if (unit === undefined || unit.level >= targetLevel) return;
  const nextMaxHp = paragonMaxHp(state, def, targetLevel, player);
  const gained = Math.max(0, nextMaxHp - unit.maxHp);
  unit.level = targetLevel;
  unit.maxHp = nextMaxHp;
  unit.hp = Math.min(nextMaxHp, Math.max(1, unit.hp + gained));
}

/** A new Paragon unit at home, at full strength. Returns undefined for a seat with none. */
function spawnAtHome(state: SimState, index: DataIndex, player: SimPlayer): SimUnit | undefined {
  const paragon = player.paragon;
  const def = paragon === null ? undefined : index.paragon(paragon.type);
  if (paragon === null || def === undefined || def.levels.length === 0) return undefined;
  const level = Math.min(Math.max(1, player.tier), def.levels.length);
  const hp = paragonMaxHp(state, def, level, player);
  const spot = homeSpot(state, index, player.id);
  const unit = newUnit(state, {
    kind: 'paragon',
    type: def.id,
    level,
    owner: player.id,
    island: player.id,
    squad: null,
    x: spot.x,
    y: spot.y,
    height: restHeightOf(def),
    // Facing away from its door, or from the Starheart.
    facing: spot.facing,
    hp,
  });
  state.units.push(unit);
  paragon.unit = unit.id;
  paragon.revivesTick = null;
  return unit;
}

/** Stands every Warden's Paragon at home as the match begins. */
export function placeParagons(state: SimState, index: DataIndex): void {
  for (const player of state.players) spawnAtHome(state, index, player);
}

/**
 * Takes a Paragon home in an instant: at the end of the raid it was on. It
 * keeps its hit points, and drops whatever it was doing.
 */
export function bringParagonHome(state: SimState, index: DataIndex, unit: SimUnit): void {
  const spot = homeSpot(state, index, unit.owner);
  unit.island = unit.owner;
  unit.pos.x = spot.x;
  unit.pos.y = spot.y;
  unit.height = restHeightOf(index.paragon(unit.type));
  unit.vel.x = fx.ZERO;
  unit.vel.y = fx.ZERO;
  unit.climb = fx.ZERO;
  unit.facing = spot.facing;
  unit.state = 'idle';
  unit.target = null;
  unit.order = null;
  unit.goal = null;
  unit.foe = null;
  unit.strikeTick = null;
  unit.strikeTarget = null;
  unit.cast = null;
  unit.goneTick = null;
  if (findById(state.units, unit.id) === undefined) insertById(state.units, unit);
  const paragon = state.players[unit.owner]?.paragon;
  if (paragon != null) paragon.unit = unit.id;
}

// ---------------------------------------------------------------------------
// Falling and coming back
// ---------------------------------------------------------------------------

/** A Paragon has fallen. Its Warden is without it until it revives. */
export function paragonLost(state: SimState, index: DataIndex, unit: SimUnit): void {
  const paragon = state.players[unit.owner]?.paragon;
  if (paragon?.unit !== unit.id) return;
  paragon.unit = null;
  paragon.revivesTick = state.tick + ticksFromMs(index.data.rules.paragon.reviveMs);
}

/**
 * Revives fallen Paragons whose time has come, and mends the wounds of one
 * that is at home with no raid on: it heals as fast as survivors do.
 *
 * In a match that is played for Renown, a Paragon comes back to life only
 * through its Warden's Paragon Sanctum: the wait stands still while they have
 * none that stands and works.
 */
export function advanceParagons(ctx: Ctx): void {
  const { state, index, events } = ctx;
  const healTicks = Math.max(1, ticksFromMs(index.data.rules.raid.survivorHealMs));
  for (const player of state.players) {
    const paragon = player.paragon;
    if (paragon === null) continue;

    // In a match a fallen Paragon comes back to life at its Sanctum, and the
    // wait counts only while the Sanctum stands and works.
    if (
      paragon.revivesTick !== null &&
      hasEconomy(state) &&
      !hasWorking(state, index, player.id, 'homesParagon')
    ) {
      paragon.revivesTick += 1;
      continue;
    }

    if (paragon.revivesTick !== null && state.tick >= paragon.revivesTick) {
      const unit = spawnAtHome(state, index, player);
      if (unit === undefined) continue;
      events.push({
        tick: state.tick,
        type: 'paragonRevived',
        player: player.id,
        paragon: paragon.type,
        unit: unit.id,
        island: unit.island,
        at: { x: unit.pos.x, y: unit.pos.y },
      });
      continue;
    }

    const unit = paragonUnit(state, player);
    if (unit?.island !== player.id) continue;
    if (unit.hp >= unit.maxHp || !inTheFight(unit)) continue;
    if (activeRaidOn(state, player.id) !== undefined) continue;
    // Its full hit points, spread evenly over the ticks of the healing time.
    const step = state.tick % healTicks;
    const share =
      Math.floor((unit.maxHp * (step + 1)) / healTicks) -
      Math.floor((unit.maxHp * step) / healTicks);
    unit.hp = Math.min(unit.maxHp, unit.hp + share);
  }
}

// ---------------------------------------------------------------------------
// Going on a raid
// ---------------------------------------------------------------------------

/** True when a Paragon can be given something new to do this tick. */
function ready(state: SimState, unit: SimUnit): boolean {
  if (!inTheFight(unit) || unit.state === 'airborne') return false;
  return state.tick >= unit.stunnedUntilTick && unit.cast === null;
}

export function checkLandParagon(
  ctx: Ctx,
  player: SimPlayer,
  command: LandParagonCommand,
): RejectReason | null {
  const { state } = ctx;
  if (!isPoint(command.at)) return 'malformed';
  if (player.paragon === null) return 'unknownType';
  const raid = raidOf(state, player);
  if (raid?.phase !== 'assault') return 'notRaiding';
  const unit = paragonUnit(state, player);
  // Fallen, or already on its way down.
  if (unit === undefined) return 'onCooldown';
  if (unit.island !== player.id) return 'alreadyRaiding';
  if (!ready(state, unit)) return 'onCooldown';
  const island = state.islands[raid.island];
  if (island === undefined) return 'notRaiding';
  if (!inLandingRing(island, command.at)) return 'outsideLandingRing';
  return null;
}

export function applyLandParagon(ctx: Ctx, player: SimPlayer, command: LandParagonCommand): void {
  const { state, index, events } = ctx;
  const raid = raidOf(state, player);
  const unit = paragonUnit(state, player);
  const paragon = player.paragon;
  if (raid === undefined || unit === undefined || paragon === null) return;

  // It leaves home at once, and is on no island until it lands.
  state.units = state.units.filter((other) => other !== unit);
  paragon.unit = null;
  unit.state = 'idle';
  unit.target = null;
  unit.order = null;
  unit.goal = null;
  unit.foe = null;
  unit.strikeTick = null;
  unit.strikeTarget = null;

  const landTick = state.tick + ticksFromMs(index.data.rules.raid.cometFallMs);
  const id = newEntityId(state);
  state.landings.push({
    id,
    owner: player.id,
    island: raid.island,
    unitType: unit.type,
    at: { x: command.at.x, y: command.at.y },
    launchTick: state.tick,
    landTick,
    firstTarget: null,
    passenger: unit,
  });
  events.push({
    tick: state.tick,
    type: 'squadLaunched',
    squad: id,
    unitType: unit.type,
    owner: player.id,
    island: raid.island,
    at: { x: command.at.x, y: command.at.y },
    landTick,
  });
}

/** A Paragon's comet reaches the ground, and it stands up as the unit that left home. */
export function landParagon(ctx: Ctx, landing: SimLanding): void {
  const { state, index, events } = ctx;
  const unit = landing.passenger;
  const island = state.islands[landing.island];
  if (unit === null || island === undefined) return;

  let x = landing.at.x;
  let y = landing.at.y;
  // It must stand inside the rim.
  const radius = fixedFromMilli(index.paragon(unit.type)?.radiusMilli ?? 0);
  const edge = fx.sub(island.rimRadius, radius);
  const fromCentreX = fx.sub(x, island.centre.x);
  const fromCentreY = fx.sub(y, island.centre.y);
  const fromCentre = fx.length(fromCentreX, fromCentreY);
  if (fromCentre > edge) {
    x = fx.add(island.centre.x, fx.scale(fromCentreX, edge, fromCentre));
    y = fx.add(island.centre.y, fx.scale(fromCentreY, edge, fromCentre));
  }
  unit.island = landing.island;
  unit.pos.x = x;
  unit.pos.y = y;
  unit.height = restHeightOf(index.paragon(unit.type));
  unit.facing = fx.atan2(fx.sub(island.centre.y, y), fx.sub(island.centre.x, x));
  unit.state = 'idle';
  insertById(state.units, unit);
  const paragon = state.players[unit.owner]?.paragon;
  if (paragon != null) paragon.unit = unit.id;

  events.push({
    tick: state.tick,
    type: 'squadLanded',
    squad: landing.id,
    unitType: unit.type,
    owner: landing.owner,
    island: landing.island,
    at: { x: landing.at.x, y: landing.at.y },
    units: [unit.id],
  });
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export function checkOrderParagon(
  ctx: Ctx,
  player: SimPlayer,
  command: OrderParagonCommand,
): RejectReason | null {
  const { state } = ctx;
  const order: unknown = command.order;
  if (!isRecord(order)) return 'malformed';
  if (order.kind === 'move') {
    if (!isPoint(order.to)) return 'malformed';
  } else if (order.kind === 'attack') {
    if (!isWhole(order.target)) return 'malformed';
  } else {
    return 'malformed';
  }
  if (player.paragon === null) return 'unknownType';
  const unit = paragonUnit(state, player);
  if (unit === undefined || !inTheFight(unit)) return 'onCooldown';
  const island = state.islands[unit.island];
  if (island === undefined) return 'unknownTarget';

  if (order.kind === 'move') {
    const to = order.to as { x: Fixed; y: Fixed };
    return distanceSqToCentre(island, to) > island.rimRadius * island.rimRadius
      ? 'unknownTarget'
      : null;
  }

  const target = order.target as number;
  const defending = defendsIsland(state, unit);
  const foe = findById(state.units, target);
  if (foe !== undefined) {
    if (foe.island !== unit.island || !inTheFight(foe)) return 'unknownTarget';
    if (defendsIsland(state, foe) === defending) return 'unknownTarget';
    const weapon = bodyOf(ctx, unit)?.attack;
    const foeBody = bodyOf(ctx, foe);
    if (
      weapon === undefined ||
      foeBody === undefined ||
      (weapon.hits !== 'both' && weapon.hits !== foeBody.layer)
    ) {
      return 'unknownTarget';
    }
    return null;
  }
  // Only a raiding Paragon attacks structures, and only ones it can see.
  const structure = findById(state.structures, target);
  if (structure === undefined || defending) return 'unknownTarget';
  if (structure.island !== unit.island) return 'unknownTarget';
  if (structure.state === 'destroyed' || structure.hidden) return 'unknownTarget';
  // Nothing can be aimed at a trap, even one that has just been set off.
  if (isTrap(ctx.index, structure)) return 'unknownTarget';
  return null;
}

export function applyOrderParagon(ctx: Ctx, player: SimPlayer, command: OrderParagonCommand): void {
  const { state } = ctx;
  const unit = paragonUnit(state, player);
  if (unit === undefined) return;
  const order = command.order;
  unit.goal = null;
  if (order.kind === 'move') {
    unit.order = { kind: 'point', at: { x: order.to.x, y: order.to.y } };
    return;
  }
  unit.order =
    findById(state.units, order.target) !== undefined
      ? { kind: 'unit', unit: order.target }
      : { kind: 'structure', structure: order.target };
}
