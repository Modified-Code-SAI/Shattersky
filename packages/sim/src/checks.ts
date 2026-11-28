/**
 * Checking the contents of a command. They come from a player, so nothing in
 * them is trusted: every value is checked before it is used.
 */
import type { ResourceAmounts } from '@shattersky/data';
import { RESOURCES } from '@shattersky/data';
import type { Facing, SquadTarget, TilePos, Vec2 } from '@shattersky/protocol';
import type { SimPlayer } from './state.ts';

export function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPoint(value: unknown): value is Vec2 {
  return isRecord(value) && isWhole(value.x) && isWhole(value.y);
}

export function isTile(value: unknown): value is TilePos {
  return isRecord(value) && isWhole(value.tx) && isWhole(value.ty);
}

export function isFacing(value: unknown): value is Facing {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function isSquadTarget(value: unknown): value is SquadTarget {
  if (!isRecord(value)) return false;
  if (value.kind === 'structure') return isWhole(value.structure);
  return value.kind === 'point' && isPoint(value.at);
}

/** True when a player holds enough of every resource a cost names. */
export function canPay(player: SimPlayer, cost: ResourceAmounts): boolean {
  return RESOURCES.every((resource) => player.resources[resource] >= (cost[resource] ?? 0));
}

/** Takes a cost out of a player's stores. Check `canPay` first. */
export function pay(player: SimPlayer, cost: ResourceAmounts): void {
  for (const resource of RESOURCES) player.resources[resource] -= cost[resource] ?? 0;
}
