/**
 * Shattersky 2.0 tactical agency mechanics:
 * - Timed Defender Perfect-Ward Parry (250ms = 5-tick reflect window)
 * - 1-charge Mid-Raid Rally Flare (retasks all living raiding squads)
 * - 1-click Instant Founding Quick-Blueprint Deploy
 *
 * Strictly deterministic whole-number / Fixed-point math only.
 */
import { sumRelicModifiers } from '@shattersky/data';
import {
  MAX_BULK_STRUCTURES,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type EntityId,
  type QuickBlueprintCommand,
  type RallyFlareCommand,
  type RejectReason,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, canFight, radiusOf } from './bodies.ts';
import { canPay, isFacing, isPoint, isTile, isWhole, pay } from './checks.ts';
import { knockBack } from './combat.ts';
import {
  defendsIsland,
  findById,
  hasEconomy,
  inTheFight,
  invalidateSynergies,
  isTrap,
  levelOf,
  raidOf,
  touchRoutes,
  type Ctx,
} from './context.ts';
import { countHoldings, newStructure, tilesFree } from './create.ts';
import * as fx from './fx.ts';
import {
  distanceSqToCentre,
  distanceSqToRect,
  footprintOf,
  inBuildArea,
  rectCentre,
  rectOf,
} from './geometry.ts';
import { evictOverlappedDefenders } from './paragons.ts';
import type { SimPlayer, SimStructure, SimUnit } from './state.ts';

/** 250 ms Perfect-Ward parry window at 20 Hz. */
export const PERFECT_WARD_WINDOW_TICKS = 5;
/** Minimum incoming hit damage required to trigger a Perfect-Ward parry. */
export const PERFECT_WARD_MIN_DAMAGE = 60;
/** Base Aether refund share on a Perfect-Ward parry (50% = 500 permille). */
export const PERFECT_WARD_BASE_REFUND_PERMILLE = 500;
/** Shockwave radius around the warded structure's footprint on a Perfect-Ward parry. */
export const PERFECT_WARD_KNOCKBACK_RADIUS = fixedFromMilli(4500);
/** Push impulse applied to nearby raiders on a Perfect-Ward parry. */
export const PERFECT_WARD_KNOCKBACK_PUSH = 450_000;

/** Base duration of a Rally Flare order override (8 seconds = 160 ticks at 20 Hz). */
export const RALLY_FLARE_DURATION_TICKS = 160;
/** Maximum blueprint structures placed in a single instant Founding quick-deploy. */
export const MAX_QUICK_BLUEPRINT_PIECES = 32;

/** Living units on an island, supporting both live `step()` indices and bare unit tests. */
function unitsOnIsland(ctx: Ctx, islandId: number): readonly SimUnit[] {
  if (ctx.unitsOn.length > 0) return ctx.unitsOn[islandId] ?? [];
  return ctx.state.units.filter((unit) => unit.island === islandId);
}

// ---------------------------------------------------------------------------
// Perfect-Ward Parry
// ---------------------------------------------------------------------------

/**
 * Checks whether a heavy hit on a warded structure lands inside the 5-tick
 * (250 ms) Perfect-Ward parry window. On success, marks `structure.wardParried`,
 * refunds 50% of Ward's Aether cost (scaled by any `perfectWardRefundPermille`
 * relic modifier), knocks nearby raiders outward, and emits `perfectWard`.
 */
export function tryPerfectWardParry(
  ctx: Ctx,
  structure: SimStructure,
  incomingDamage: number,
  attackerPos: Vec2 | null = null,
): boolean {
  const { state, index, events } = ctx;
  if (state.tick >= structure.wardedUntilTick) return false;
  if (structure.wardParried) return false;
  if (incomingDamage < PERFECT_WARD_MIN_DAMAGE) return false;

  const elapsed = state.tick - structure.wardStartTick;
  if (elapsed < 0 || elapsed > PERFECT_WARD_WINDOW_TICKS) return false;

  structure.wardParried = true;

  // Determine the defender who cast the Ward (preferring the active Ward zone's owner for 2v2 aid).
  const wardZone = state.zones.find(
    (zone) => zone.behaviour === 'ward' && zone.structure === structure.id,
  );
  const defenderId = wardZone?.owner ?? structure.owner;
  const defender = state.players[defenderId];

  const wardDef = index.data.wardenPowers.find(
    (power) => power.id === 'ward' || power.behaviour === 'ward',
  );
  const baseAetherCost = wardDef?.cost.aether ?? 100;
  const relicMods = sumRelicModifiers(state.expedition?.activeRelics ?? []);
  const refundMultiplier = 1000 + relicMods.perfectWardRefundPermille;
  const computedRefund = Math.trunc(
    (baseAetherCost * PERFECT_WARD_BASE_REFUND_PERMILLE * refundMultiplier) / 1_000_000,
  );

  let refundedAether = computedRefund;
  if (defender !== undefined && computedRefund > 0) {
    if (hasEconomy(state) && defender.storage.aether > 0) {
      const cap = Math.max(defender.resources.aether, defender.storage.aether);
      const before = defender.resources.aether;
      defender.resources.aether = Math.min(cap, before + computedRefund);
      refundedAether = defender.resources.aether - before;
    } else {
      defender.resources.aether += computedRefund;
    }
  }

  const def = index.structure(structure.type);
  const rect = def === undefined ? undefined : rectOf(def, structure.tile, structure.facing);
  const at: Vec2 =
    rect === undefined
      ? { x: fixedFromInt(structure.tile.tx), y: fixedFromInt(structure.tile.ty) }
      : rectCentre(rect);

  const fallbackDir =
    attackerPos !== null && (attackerPos.x !== at.x || attackerPos.y !== at.y)
      ? fx.atan2(fx.sub(attackerPos.y, at.y), fx.sub(attackerPos.x, at.x))
      : 0;

  const knockedBack: EntityId[] = [];
  for (const unit of unitsOnIsland(ctx, structure.island)) {
    if (!inTheFight(unit) || defendsIsland(state, unit)) continue;
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const reach = PERFECT_WARD_KNOCKBACK_RADIUS + radiusOf(body);
    const distSq =
      rect === undefined
        ? fx.lengthSq(fx.sub(unit.pos.x, at.x), fx.sub(unit.pos.y, at.y))
        : distanceSqToRect(rect, unit.pos);
    if (distSq > reach * reach) continue;
    const dx = fx.sub(unit.pos.x, at.x);
    const dy = fx.sub(unit.pos.y, at.y);
    const dir = dx === 0 && dy === 0 ? fallbackDir : fx.atan2(dy, dx);
    const beforeEvents = events.length;
    knockBack(ctx, unit, body, PERFECT_WARD_KNOCKBACK_PUSH, dir);
    if (events.length > beforeEvents) knockedBack.push(unit.id);
  }

  events.push({
    tick: state.tick,
    type: 'perfectWard',
    defender: defenderId,
    island: structure.island,
    structure: structure.id,
    at: { x: at.x, y: at.y },
    refundedAether,
    knockedBack,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Mid-Raid Rally Flare
// ---------------------------------------------------------------------------

/** Validates a 1-charge mid-raid Rally Flare command. */
export function checkRallyFlare(
  ctx: Ctx,
  player: SimPlayer,
  cmd: RallyFlareCommand,
): RejectReason | null {
  const { state, index } = ctx;
  if (!isPoint(cmd.at)) return 'malformed';
  if (cmd.target !== null && !isWhole(cmd.target)) return 'malformed';

  const raid = raidOf(state, player);
  if (raid?.phase !== 'assault') return 'notRaiding';
  if (raid.rallyFlareUsed) return 'rallyUsed';

  const island = state.islands[raid.island];
  if (island === undefined) return 'notRaiding';
  if (distanceSqToCentre(island, cmd.at) > island.rimRadius * island.rimRadius) {
    return 'unknownTarget';
  }

  if (cmd.target !== null) {
    const structure = findById(state.structures, cmd.target);
    if (
      structure?.island !== raid.island ||
      structure.state === 'destroyed' ||
      structure.hidden ||
      isTrap(index, structure)
    ) {
      return 'unknownTarget';
    }
  }
  return null;
}

/**
 * Fires the 1-charge Rally Flare for the current raid, setting `rallyFlareUsed`,
 * `rallyTarget`, and `rallyExpiresTick` (160 ticks + relic bonus), retasking all
 * living raiding squads on that island toward `cmd.target` or `cmd.at`, and
 * emitting `rallyFlareUsed`.
 */
export function applyRallyFlare(ctx: Ctx, player: SimPlayer, cmd: RallyFlareCommand): void {
  const { state, index, events } = ctx;
  const raid = raidOf(state, player);
  if (raid?.phase !== 'assault' || raid.rallyFlareUsed) return;

  const relicMods = sumRelicModifiers(state.expedition?.activeRelics ?? []);
  const durationTicks = RALLY_FLARE_DURATION_TICKS + ticksFromMs(relicMods.rallyDurationBonusMs);

  raid.rallyFlareUsed = true;
  raid.rallyTarget = { x: cmd.at.x, y: cmd.at.y };
  raid.rallyExpiresTick = state.tick + durationTicks;

  const targetStructure = cmd.target === null ? undefined : findById(state.structures, cmd.target);
  const targetDef =
    targetStructure === undefined ? undefined : index.structure(targetStructure.type);
  const targetCentre: Vec2 =
    targetStructure !== undefined && targetDef !== undefined
      ? rectCentre(rectOf(targetDef, targetStructure.tile, targetStructure.facing))
      : { x: cmd.at.x, y: cmd.at.y };

  for (const unit of unitsOnIsland(ctx, raid.island)) {
    if (unit.kind !== 'raider' || !inTheFight(unit)) continue;
    const body = bodyOf(ctx, unit);
    if (cmd.target !== null && body !== undefined && canFight(body)) {
      unit.order = { kind: 'structure', structure: cmd.target };
      unit.goal = cmd.target;
    } else {
      unit.order = { kind: 'point', at: { x: targetCentre.x, y: targetCentre.y } };
      unit.goal = null;
    }
    unit.foe = null;
    if (unit.strikeTick === null) unit.target = null;
  }

  events.push({
    tick: state.tick,
    type: 'rallyFlareUsed',
    player: player.id,
    raid: raid.id,
    island: raid.island,
    at: { x: cmd.at.x, y: cmd.at.y },
    target: cmd.target,
  });
}

// ---------------------------------------------------------------------------
// Instant Founding Quick-Blueprint Deploy
// ---------------------------------------------------------------------------

/** Validates a 1-click Founding quick-blueprint deploy command. */
export function checkQuickBlueprint(
  ctx: Ctx,
  player: SimPlayer,
  cmd: QuickBlueprintCommand,
): RejectReason | null {
  const { state, index } = ctx;
  const rawList: unknown = cmd.structures;
  if (!Array.isArray(rawList) || rawList.length === 0) return 'malformed';
  if (rawList.length > MAX_BULK_STRUCTURES) return 'malformed';
  for (const entry of cmd.structures) {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      typeof entry.structureType !== 'string' ||
      !isTile(entry.tile) ||
      !isFacing(entry.facing)
    ) {
      return 'malformed';
    }
  }

  if (state.match.phase !== 'founding') return 'notFounding';
  if (player.blueprintQuickDeployed) return 'limitReached';
  if (player.raidedBy !== null) return 'underRaid';

  const island = state.islands[player.id];
  const tier = index.tier(player.tier);
  if (island === undefined || tier === undefined) return 'unknownPlayer';

  const ownedByType = new Map<string, number>();
  let counted = 0;
  for (const structure of state.structures) {
    if (structure.owner !== player.id) continue;
    ownedByType.set(structure.type, (ownedByType.get(structure.type) ?? 0) + 1);
    const category = index.structure(structure.type)?.category;
    if (category !== 'wall' && category !== 'trap') counted += 1;
  }

  let firstError: RejectReason | null = null;
  for (const entry of cmd.structures) {
    const def = index.structure(entry.structureType);
    if (def === undefined) {
      firstError ??= 'unknownType';
      continue;
    }
    if (def.unlockTier > player.tier) {
      firstError ??= 'locked';
      continue;
    }
    const sameType = ownedByType.get(def.id) ?? 0;
    if (sameType >= (def.maxCount[player.tier - 1] ?? 0)) {
      firstError ??= 'limitReached';
      continue;
    }
    const limited = def.category !== 'wall' && def.category !== 'trap';
    if (limited && counted >= tier.structureLimit) {
      firstError ??= 'limitReached';
      continue;
    }
    const size = footprintOf(def, entry.facing);
    if (!inBuildArea(island, entry.tile, size)) {
      firstError ??= 'outsideBuildArea';
      continue;
    }
    if (!tilesFree(state, index, island.id, entry.tile, size, null)) {
      firstError ??= 'tileOccupied';
      continue;
    }
    if (hasEconomy(state)) {
      const level = levelOf(def, 1);
      if (level === undefined) {
        firstError ??= 'unknownType';
        continue;
      }
      if (!canPay(player, level.cost)) {
        firstError ??= 'notEnoughResources';
        continue;
      }
    }
    return null;
  }

  return firstError ?? 'unknownTarget';
}

/**
 * Places up to `MAX_QUICK_BLUEPRINT_PIECES` (32) affordable valid blueprint
 * structures cleanly during the Founding phase and marks `blueprintQuickDeployed = true`.
 */
export function applyQuickBlueprint(ctx: Ctx, player: SimPlayer, cmd: QuickBlueprintCommand): void {
  const { state, index, events } = ctx;
  if (state.match.phase !== 'founding' || player.blueprintQuickDeployed) return;
  const island = state.islands[player.id];
  const tier = index.tier(player.tier);
  if (island === undefined || tier === undefined) return;

  const ownedByType = new Map<string, number>();
  let counted = 0;
  for (const structure of state.structures) {
    if (structure.owner !== player.id) continue;
    ownedByType.set(structure.type, (ownedByType.get(structure.type) ?? 0) + 1);
    const category = index.structure(structure.type)?.category;
    if (category !== 'wall' && category !== 'trap') counted += 1;
  }

  const economy = hasEconomy(state);
  let placed = 0;
  for (const entry of cmd.structures) {
    if (placed >= MAX_QUICK_BLUEPRINT_PIECES) break;
    const def = index.structure(entry.structureType);
    if (def === undefined || def.unlockTier > player.tier) continue;
    const sameType = ownedByType.get(def.id) ?? 0;
    if (sameType >= (def.maxCount[player.tier - 1] ?? 0)) continue;
    const limited = def.category !== 'wall' && def.category !== 'trap';
    if (limited && counted >= tier.structureLimit) continue;

    const size = footprintOf(def, entry.facing);
    if (!inBuildArea(island, entry.tile, size)) continue;
    if (!tilesFree(state, index, island.id, entry.tile, size, null)) continue;

    if (economy) {
      const level = levelOf(def, 1);
      if (level === undefined || !canPay(player, level.cost)) continue;
      pay(player, level.cost);
    }

    const structure = newStructure(state, def, player.id, entry.tile, entry.facing, 1);
    state.structures.push(structure);
    ownedByType.set(def.id, sameType + 1);
    if (limited) counted += 1;
    placed += 1;

    events.push({
      tick: state.tick,
      type: 'structurePlaced',
      structure: structure.id,
      structureType: def.id,
      owner: player.id,
      island: player.id,
      tile: { tx: structure.tile.tx, ty: structure.tile.ty },
      facing: structure.facing,
    });
  }

  player.blueprintQuickDeployed = true;
  if (placed > 0) {
    touchRoutes(island);
    invalidateSynergies(ctx, player.id);
    evictOverlappedDefenders(ctx, player.id);
    countHoldings(state, index, player);
  }
}
