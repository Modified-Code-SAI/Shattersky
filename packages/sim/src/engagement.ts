/**
 * Falling Sky-Drops & Live Tactical War Orders.
 *
 * Keeps every moment of a match—including the Founding truce and skyship
 * recharges—active and rewarding. Both systems live in the deterministic
 * simulation so they stay synced and fair in Online multiplayer:
 *
 * - Sky-Drops: glowing relics crash onto open buildable tiles on each Warden's
 *   island roughly every 30s (every 20s during Starfall) and remain for 25s.
 *   Clicking one shatters it for Skystone, Aether, Starshards, or a Chrono
 *   Spark that shaves seconds off Skyship recharge and active build/train
 *   timers.
 * - War Orders: each Warden holds one live tactical bounty at a time, tracked
 *   directly from the tick's events. Finishing an order auto-grants its
 *   Skystone / Aether / Starshards reward and immediately issues the next one.
 */
import { RESOURCES } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type ClaimSkyDropCommand,
  type Fixed,
  type RejectReason,
  type ResourcesView,
  type SkyDropKind,
  type WarOrderKind,
} from '@shattersky/protocol';
import { isWhole } from './checks.ts';
import { findById, hasEconomy, newEntityId, type Ctx } from './context.ts';
import { tilesFree } from './create.ts';
import { inBuildArea } from './geometry.ts';
import { nextInt } from './rng.ts';
import type { SimPlayer, SimSkyDrop, SimState, SimWarOrder } from './state.ts';

/** First Sky-Drop lands 15s into a match, right as the early economy gets rolling. */
export const FIRST_SKY_DROP_TICK = ticksFromMs(15_000);
/** Cadence during Founding & Open War: every 30s. */
export const SKY_DROP_INTERVAL_TICKS = ticksFromMs(30_000);
/** Faster cadence during Starfall: every 20s. */
export const STARFALL_SKY_DROP_INTERVAL_TICKS = ticksFromMs(20_000);
/** Each relic waits 25s before fading away if unclaimed. */
export const SKY_DROP_LIFETIME_TICKS = ticksFromMs(25_000);
/** At most this many unclaimed Sky-Drops may sit on one island at once. */
const MAX_DROPS_PER_ISLAND = 2;

const DROP_REWARDS: Readonly<Record<SkyDropKind, number>> = {
  skystone: 120,
  aether: 100,
  starshards: 4,
  /** Seconds shaved off skyship recharge (and 8s off active builds/training). */
  chrono: 10,
};

/** Weighted pool: Skystone & Aether slightly more common, Starshards & Chrono feel special. */
const DROP_POOL: readonly SkyDropKind[] = [
  'skystone',
  'skystone',
  'skystone',
  'aether',
  'aether',
  'aether',
  'starshards',
  'starshards',
  'chrono',
  'chrono',
];

interface OrderTemplate {
  readonly kind: WarOrderKind;
  readonly target: number;
  readonly reward: ResourcesView;
}

const ORDER_SPECS: Readonly<Record<WarOrderKind, OrderTemplate>> = {
  trainSquads: {
    kind: 'trainSquads',
    target: 2,
    reward: { skystone: 120, aether: 60, starshards: 2 },
  },
  claimSkyDrop: {
    kind: 'claimSkyDrop',
    target: 1,
    reward: { skystone: 100, aether: 80, starshards: 2 },
  },
  fortifyWalls: {
    kind: 'fortifyWalls',
    target: 6,
    reward: { skystone: 140, aether: 60, starshards: 3 },
  },
  ascendTier: {
    kind: 'ascendTier',
    target: 1,
    reward: { skystone: 160, aether: 140, starshards: 4 },
  },
  firstBlood: {
    kind: 'firstBlood',
    target: 2,
    reward: { skystone: 150, aether: 100, starshards: 3 },
  },
  siegeBreaker: {
    kind: 'siegeBreaker',
    target: 5,
    reward: { skystone: 180, aether: 120, starshards: 4 },
  },
  sigilHunter: {
    kind: 'sigilHunter',
    target: 2,
    reward: { skystone: 180, aether: 160, starshards: 5 },
  },
  ironBastion: {
    kind: 'ironBastion',
    target: 2,
    reward: { skystone: 150, aether: 120, starshards: 4 },
  },
  spellMaster: {
    kind: 'spellMaster',
    target: 1,
    reward: { skystone: 140, aether: 140, starshards: 4 },
  },
  starfallSurge: {
    kind: 'starfallSurge',
    target: 4,
    reward: { skystone: 220, aether: 200, starshards: 6 },
  },
};

function makeOrder(serial: number, kind: WarOrderKind): SimWarOrder {
  const spec = ORDER_SPECS[kind];
  return {
    serial,
    kind,
    progress: 0,
    target: spec.target,
    reward: { ...spec.reward },
  };
}

/** First War Order issued to every Warden in a match with an economy. */
export function initialWarOrder(state: SimState): SimWarOrder | null {
  if (!hasEconomy(state)) return null;
  return makeOrder(1, 'trainSquads');
}

/** Picks the next War Order for a Warden based on match phase and progression. */
function nextWarOrder(state: SimState, player: SimPlayer, prev: SimWarOrder): SimWarOrder {
  const serial = prev.serial + 1;
  const phase = state.match.phase;
  let candidates: WarOrderKind[];

  if (phase === 'founding') {
    candidates = ['claimSkyDrop', 'fortifyWalls', 'trainSquads'];
    if (player.tier < 2) candidates.push('ascendTier');
  } else if (phase === 'starfall') {
    candidates = ['starfallSurge', 'sigilHunter', 'claimSkyDrop', 'siegeBreaker'];
  } else {
    candidates = ['firstBlood', 'claimSkyDrop', 'siegeBreaker', 'sigilHunter', 'ironBastion'];
    if (player.tier >= 2) candidates.push('spellMaster');
    if (player.tier < 5) candidates.push('ascendTier');
    candidates.push('trainSquads');
  }

  // Never issue the exact same order twice in a row.
  const filtered = candidates.filter((kind) => kind !== prev.kind);
  const pool = filtered.length > 0 ? filtered : candidates;
  // Deterministic progression through the pool by serial & seat (no RNG needed here).
  const pick = pool[(serial + player.id) % pool.length]!;
  return makeOrder(serial, pick);
}

function grantResources(player: SimPlayer, reward: ResourcesView): void {
  for (const resource of RESOURCES) {
    player.resources[resource] += reward[resource];
  }
}

/** Checks whether a Warden can claim a Sky-Drop relic right now. */
export function checkClaimSkyDrop(
  ctx: Ctx,
  player: SimPlayer,
  command: ClaimSkyDropCommand,
): RejectReason | null {
  if (!isWhole(command.drop)) return 'malformed';
  const drop = findById(ctx.state.skyDrops, command.drop);
  if (drop === undefined) return 'unknownTarget';
  if (drop.island !== player.id) return 'notYours';
  return null;
}

/** Claims a Sky-Drop relic, granting its bonus and emitting `skyDropClaimed`. */
export function applyClaimSkyDrop(ctx: Ctx, player: SimPlayer, command: ClaimSkyDropCommand): void {
  const { state, events } = ctx;
  const idx = state.skyDrops.findIndex((entry) => entry.id === command.drop);
  if (idx < 0) return;
  const drop = state.skyDrops[idx]!;
  state.skyDrops.splice(idx, 1);

  if (drop.kind === 'skystone' || drop.kind === 'aether' || drop.kind === 'starshards') {
    player.resources[drop.kind] += drop.amount;
  } else {
    // Chrono Spark: shaves 10s off Skyship recharge and 8s off active builds/upgrades/training.
    const shipShave = ticksFromMs(drop.amount * 1000);
    if (player.skyshipReadyTick > state.tick) {
      player.skyshipReadyTick = Math.max(state.tick, player.skyshipReadyTick - shipShave);
    }
    const workShave = ticksFromMs(8_000);
    for (const structure of state.structures) {
      if (structure.owner !== player.id) continue;
      if (structure.workEndsTick !== null && structure.workEndsTick > state.tick) {
        structure.workEndsTick = Math.max(state.tick, structure.workEndsTick - workShave);
      }
      if (
        (structure.state === 'building' || structure.state === 'upgrading') &&
        structure.stateEndsTick !== null &&
        structure.stateEndsTick > state.tick
      ) {
        structure.stateEndsTick = Math.max(state.tick, structure.stateEndsTick - workShave);
      }
    }
    const firstTrain = player.training[0];
    if (firstTrain !== undefined && firstTrain.ticksLeft > 1) {
      firstTrain.ticksLeft = Math.max(1, firstTrain.ticksLeft - workShave);
    }
    const firstPrep = player.preparing[0];
    if (firstPrep !== undefined && firstPrep.ticksLeft > 1) {
      firstPrep.ticksLeft = Math.max(1, firstPrep.ticksLeft - workShave);
    }
    if (player.researching !== null && player.researching.ticksLeft > 1) {
      player.researching.ticksLeft = Math.max(1, player.researching.ticksLeft - workShave);
    }
  }

  events.push({
    tick: state.tick,
    type: 'skyDropClaimed',
    drop: drop.id,
    player: player.id,
    island: drop.island,
    kind: drop.kind,
    at: { x: drop.x, y: drop.y },
    amount: drop.amount,
  });
}

/** Finds an open buildable tile on an island for a Sky-Drop, deterministically. */
function pickDropSpot(ctx: Ctx, islandId: number): { x: Fixed; y: Fixed } | null {
  const { state, index } = ctx;
  const island = state.islands[islandId];
  if (island === undefined) return null;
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
    const tooClose = state.skyDrops.some(
      (other) =>
        other.island === islandId &&
        Math.abs(other.x - x) < fixedFromMilli(2000) &&
        Math.abs(other.y - y) < fixedFromMilli(2000),
    );
    if (tooClose) continue;
    return { x, y };
  }
  return null;
}

/** Advances Sky-Drop expiration/spawning and War Order progress at the end of a tick. */
export function advanceEngagement(ctx: Ctx): void {
  const { state, events, index } = ctx;
  if (!hasEconomy(state)) return;

  // 1. Track War Order progress from every event emitted this tick.
  const credit = (playerId: number, kind: WarOrderKind, amount = 1): void => {
    const player = state.players[playerId];
    const order = player?.warOrder;
    if (player === undefined || order === null || order === undefined) return;
    if (order.kind !== kind) return;
    order.progress += amount;
    if (order.progress < order.target) return;
    grantResources(player, order.reward);
    events.push({
      tick: state.tick,
      type: 'warOrderCompleted',
      player: player.id,
      serial: order.serial,
      kind: order.kind,
      reward: { ...order.reward },
    });
    player.warOrder = nextWarOrder(state, player, order);
  };

  // Snapshot current length so `warOrderCompleted` events pushed here aren't re-scanned.
  const count = events.length;
  for (let i = 0; i < count; i += 1) {
    const event = events[i]!;
    switch (event.type) {
      case 'structurePlaced':
        if (index.structure(event.structureType)?.category === 'wall') {
          credit(event.owner, 'fortifyWalls', 1);
        }
        break;
      case 'squadTrained':
        credit(event.player, 'trainSquads', 1);
        break;
      case 'skyDropClaimed':
        credit(event.player, 'claimSkyDrop', 1);
        break;
      case 'ascended':
        credit(event.player, 'ascendTier', 1);
        break;
      case 'invocationPrepared':
      case 'invocationCast':
        credit(event.player, 'spellMaster', 1);
        break;
      case 'wardenPowerUsed':
        credit(event.player, 'ironBastion', 1);
        break;
      case 'structureDestroyed': {
        const active = state.raids.find(
          (entry) => entry.island === event.island && entry.phase !== 'ended',
        );
        let attackers: readonly number[] | undefined = active?.attackers;
        if (attackers === undefined) {
          for (const other of events) {
            if (other.type === 'raidEnded' && other.island === event.island) {
              attackers = other.attackers;
              break;
            }
          }
        }
        if (attackers === undefined) break;
        const def = index.structure(event.structureType);
        for (const attacker of attackers) {
          if (def?.category === 'defense') credit(attacker, 'firstBlood', 1);
          if (def?.countsForDestruction === true) {
            credit(attacker, 'siegeBreaker', 1);
            if (state.match.phase === 'starfall') credit(attacker, 'starfallSurge', 1);
          }
        }
        break;
      }
      case 'sigilEarned': {
        const raid = state.raids.find((entry) => entry.id === event.raid);
        if (raid === undefined) break;
        for (const attacker of raid.attackers) credit(attacker, 'sigilHunter', 1);
        break;
      }
      case 'raidEnded':
        if (event.sigils.length === 0) credit(event.defender, 'ironBastion', 2);
        break;
      default:
        break;
    }
  }

  // 2. Expire unclaimed Sky-Drops whose timer ran out.
  if (state.skyDrops.length > 0) {
    state.skyDrops = state.skyDrops.filter((drop) => state.tick < drop.expiresTick);
  }

  // 3. Spawn new Sky-Drops on schedule (one per island that has room).
  if (state.tick < state.nextSkyDropTick) return;
  const interval =
    state.match.phase === 'starfall' ? STARFALL_SKY_DROP_INTERVAL_TICKS : SKY_DROP_INTERVAL_TICKS;
  state.nextSkyDropTick = state.tick + interval;

  for (const player of state.players) {
    const active = state.skyDrops.filter((drop) => drop.island === player.id).length;
    if (active >= MAX_DROPS_PER_ISLAND) continue;
    const spot = pickDropSpot(ctx, player.id);
    if (spot === null) continue;
    const kind = DROP_POOL[nextInt(state.rng, DROP_POOL.length)]!;
    const amount = DROP_REWARDS[kind];
    const drop: SimSkyDrop = {
      id: newEntityId(state),
      island: player.id,
      kind,
      x: spot.x,
      y: spot.y,
      amount,
      spawnedTick: state.tick,
      expiresTick: state.tick + SKY_DROP_LIFETIME_TICKS,
    };
    state.skyDrops.push(drop);
    events.push({
      tick: state.tick,
      type: 'skyDropLanded',
      drop: drop.id,
      island: drop.island,
      kind: drop.kind,
      at: { x: drop.x, y: drop.y },
      amount: drop.amount,
    });
  }
}
