/**
 * Shattersky 2.0: Contested Mid-Match World Events & Renown Bounty Streaks.
 *
 * Keeps mid-to-late Open War and Starfall matches dynamic and interactive:
 * - Periodically drops contested Falling Starheart Meteors (`starheartMeteor`)
 *   or Bounty Surges (`bountySurge`) onto active islands when `enableWorldEvents`
 *   is enabled.
 * - Either the defending team or an attacker currently raiding that island may
 *   claim an active World Event for bonus Renown (`reason: 'worldEvent'`) and
 *   Starshards.
 * - Tracks consecutive multi-Sigil raids (`bountyStreak`), rewarding sustained
 *   offensive momentum with +1 bonus Renown (`reason: 'bountyStreak'`) starting
 *   at streak >= 2 and resetting a defender's streak whenever they concede Sigils.
 */
import {
  fixedFromMilli,
  ticksFromMs,
  type ClaimWorldEventCommand,
  type Fixed,
  type PlayerId,
  type RejectReason,
  type WorldEventKind,
} from '@shattersky/protocol';
import { grantClamped, isWhole } from './checks.ts';
import { findById, insertById, newEntityId, raidOf, seatDefends, type Ctx } from './context.ts';
import { tilesFree } from './create.ts';
import { inBuildArea } from './geometry.ts';
import { nextInt } from './rng.ts';
import type { SimPlayer, SimWorldEvent } from './state.ts';

/** Cadence between contested World Event spawns during Open War (60s). */
export const WORLD_EVENT_INTERVAL_TICKS = ticksFromMs(60_000);

/** Faster cadence during Starfall (40s). */
export const STARFALL_WORLD_EVENT_INTERVAL_TICKS = ticksFromMs(40_000);

/** How long an unclaimed World Event persists before expiring (35s). */
export const WORLD_EVENT_LIFETIME_TICKS = ticksFromMs(35_000);

/** Brief linger window after a World Event is claimed before pruning (2s). */
export const CLAIMED_WORLD_EVENT_LINGER_TICKS = ticksFromMs(2_000);

/** Maximum number of unclaimed World Events active simultaneously. */
export const MAX_ACTIVE_WORLD_EVENTS = 2;

const WORLD_EVENT_REWARDS: Readonly<
  Record<WorldEventKind, { readonly renown: number; readonly starshards: number }>
> = {
  starheartMeteor: { renown: 2, starshards: 8 },
  bountySurge: { renown: 1, starshards: 6 },
};

/** Picks a deterministic buildable spot on an island for a World Event, falling back to centre. */
function pickWorldEventSpot(ctx: Ctx, islandId: number): { x: Fixed; y: Fixed } {
  const { state, index } = ctx;
  const island = state.islands[islandId];
  if (island === undefined) {
    return { x: fixedFromMilli(22_000), y: fixedFromMilli(22_000) };
  }
  const size = island.sizeTiles;
  const pad = 6;
  const span = Math.max(1, size - pad * 2);

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const tx = pad + nextInt(state.rng, span);
    const ty = pad + nextInt(state.rng, span);
    const tile = { tx, ty };
    if (!inBuildArea(island, tile, { w: 1, h: 1 })) continue;
    if (!tilesFree(state, index, islandId, tile, { w: 1, h: 1 }, null)) continue;
    const x = fixedFromMilli(tx * 1000 + 500);
    const y = fixedFromMilli(ty * 1000 + 500);
    const tooClose = state.worldEvents.some(
      (other) =>
        other.island === islandId &&
        other.claimedBy === null &&
        Math.abs(other.at.x - x) < fixedFromMilli(3000) &&
        Math.abs(other.at.y - y) < fixedFromMilli(3000),
    );
    if (tooClose) continue;
    return { x, y };
  }
  return { x: island.centre.x, y: island.centre.y };
}

/**
 * Advances active World Events each tick: prunes expired events and, when
 * `state.enableWorldEvents` is true during `openWar` or `starfall`, spawns
 * periodic deterministic `starheartMeteor` or `bountySurge` objectives.
 */
export function advanceWorldEvents(ctx: Ctx): void {
  const { state, events } = ctx;

  // 1. Prune expired (timed-out or lingered claimed) world events.
  if (state.worldEvents.length > 0) {
    state.worldEvents = state.worldEvents.filter((entry) => state.tick < entry.expiresTick);
  }

  // 2. Spawn new contested World Events only when enabled in Open War or Starfall.
  if (!state.enableWorldEvents) return;
  if (state.match.phase !== 'openWar' && state.match.phase !== 'starfall') return;
  if (state.tick < state.nextWorldEventTick) return;

  const interval =
    state.match.phase === 'starfall'
      ? STARFALL_WORLD_EVENT_INTERVAL_TICKS
      : WORLD_EVENT_INTERVAL_TICKS;
  state.nextWorldEventTick = state.tick + interval;

  if (state.islands.length === 0) return;
  const activeUnclaimed = state.worldEvents.filter((entry) => entry.claimedBy === null).length;
  if (activeUnclaimed >= MAX_ACTIVE_WORLD_EVENTS) return;

  const island = state.islands[nextInt(state.rng, state.islands.length)];
  if (island === undefined) return;

  const kind: WorldEventKind = nextInt(state.rng, 2) === 0 ? 'starheartMeteor' : 'bountySurge';
  const reward = WORLD_EVENT_REWARDS[kind];
  const at = pickWorldEventSpot(ctx, island.id);

  const worldEvent: SimWorldEvent = {
    id: newEntityId(state),
    kind,
    island: island.id,
    at: { x: at.x, y: at.y },
    renownReward: reward.renown,
    starshardsReward: reward.starshards,
    spawnedTick: state.tick,
    expiresTick: state.tick + WORLD_EVENT_LIFETIME_TICKS,
    claimedBy: null,
  };
  insertById(state.worldEvents, worldEvent);

  events.push({
    tick: state.tick,
    type: 'worldEventTriggered',
    eventId: worldEvent.id,
    kind: worldEvent.kind,
    island: worldEvent.island,
    at: { x: worldEvent.at.x, y: worldEvent.at.y },
    claimedBy: null,
    renownReward: worldEvent.renownReward,
  });
}

/**
 * Checks whether `player` may claim the contested World Event named in `cmd`.
 * Defenders (owner or partner) and attackers currently raiding that island are
 * eligible to claim an unclaimed, unexpired event.
 */
export function checkClaimWorldEvent(
  ctx: Ctx,
  player: SimPlayer,
  cmd: ClaimWorldEventCommand,
): RejectReason | null {
  if (!isWhole(cmd.eventId)) return 'malformed';
  const worldEvent = findById(ctx.state.worldEvents, cmd.eventId);
  if (worldEvent === undefined) return 'unknownTarget';
  if (worldEvent.claimedBy !== null || ctx.state.tick >= worldEvent.expiresTick) {
    return 'unknownTarget';
  }
  const defending = seatDefends(ctx.state, player.id, worldEvent.island);
  const raiding = raidOf(ctx.state, player)?.island === worldEvent.island;
  if (!defending && !raiding) return 'notYours';
  return null;
}

/**
 * Claims an active World Event for `player`, awarding its Renown (`reason:
 * 'worldEvent'`) and Starshards rewards and emitting `worldEventTriggered`
 * with `claimedBy = player.id`.
 */
export function applyClaimWorldEvent(
  ctx: Ctx,
  player: SimPlayer,
  cmd: ClaimWorldEventCommand,
): void {
  const { state, events } = ctx;
  const worldEvent = findById(state.worldEvents, cmd.eventId);
  if (worldEvent?.claimedBy !== null) return;

  worldEvent.claimedBy = player.id;
  worldEvent.expiresTick = Math.min(
    worldEvent.expiresTick,
    state.tick + CLAIMED_WORLD_EVENT_LINGER_TICKS,
  );

  if (worldEvent.renownReward > 0) {
    player.renown += worldEvent.renownReward;
    events.push({
      tick: state.tick,
      type: 'renownChanged',
      player: player.id,
      change: worldEvent.renownReward,
      renown: player.renown,
      reason: 'worldEvent',
    });
  }

  if (worldEvent.starshardsReward > 0) {
    grantClamped(player, { starshards: worldEvent.starshardsReward });
  }

  events.push({
    tick: state.tick,
    type: 'worldEventTriggered',
    eventId: worldEvent.id,
    kind: worldEvent.kind,
    island: worldEvent.island,
    at: { x: worldEvent.at.x, y: worldEvent.at.y },
    claimedBy: player.id,
    renownReward: worldEvent.renownReward,
  });
}

/**
 * Updates attacker & defender Bounty Streaks at the end of a raid:
 * - Resets `defender.bountyStreak` to `0` whenever `sigilsEarned > 0`.
 * - Increments `attacker.bountyStreak` when `sigilsEarned >= 2`, resetting it
 *   to `0` on 0- or 1-Sigil raids.
 * - Awards +1 bonus Renown (`reason: 'bountyStreak'`) when `attacker.bountyStreak >= 2`.
 */
export function updateBountyStreak(
  ctx: Ctx,
  attacker: SimPlayer | PlayerId,
  defender: SimPlayer | PlayerId,
  sigilsEarned: number,
): void {
  const { state, events } = ctx;
  const atk = typeof attacker === 'number' ? state.players[attacker] : attacker;
  const def = typeof defender === 'number' ? state.players[defender] : defender;

  if (def !== undefined && sigilsEarned > 0) {
    def.bountyStreak = 0;
  }

  if (atk === undefined) return;
  if (sigilsEarned >= 2) {
    atk.bountyStreak += 1;
    if (atk.bountyStreak >= 2) {
      atk.renown += 1;
      events.push({
        tick: state.tick,
        type: 'renownChanged',
        player: atk.id,
        change: 1,
        renown: atk.renown,
        reason: 'bountyStreak',
      });
    }
  } else {
    atk.bountyStreak = 0;
  }
}
