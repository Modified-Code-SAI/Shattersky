/**
 * The match a live game starts from.
 *
 * Every match starts fair: each Warden gets exactly what the skirmish gives
 * its player. That is a Starheart, a Muster Field, a Sky Dock, a Paragon
 * Sanctum, Orrin Vale and the means to build. Nobody starts with a stronghold
 * the others lack.
 */
import { bossTitanForBiome, type BossTitanDef } from '@shattersky/data';
import {
  MAX_PLAYERS,
  type BossTitanId,
  type IslandTopologyId,
  type MatchLength,
  type MatchSetup,
  type OnlineMode,
  type PlayerSetup,
  type TeamId,
} from '@shattersky/protocol';
import { createExpeditionStageSetup, createSkirmishSetup } from '@shattersky/sim';

/** Valid range of Sky-Expedition ladder stages. */
export const MIN_EXPEDITION_STAGE = 1;
export const MAX_EXPEDITION_STAGE = 5;

export type ExpeditionBiomeId = 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';

export interface ExpeditionStageInfo {
  readonly stage: number;
  readonly biomeId: ExpeditionBiomeId;
  readonly islandTopology: IslandTopologyId;
  readonly bossId: BossTitanId;
  readonly boss: BossTitanDef;
  readonly bossTier: number;
}

const EXPEDITION_BIOME_BY_STAGE: readonly ExpeditionBiomeId[] = [
  'highmeadow',
  'suncrest',
  'frostspire',
  'stormpeak',
  'stormpeak',
];

/** Clamps an optional expedition stage to a whole number in 1..5 (defaulting to 1). */
export function clampExpeditionStage(stage?: number): number {
  if (stage === undefined || !Number.isFinite(stage)) return MIN_EXPEDITION_STAGE;
  return Math.min(MAX_EXPEDITION_STAGE, Math.max(MIN_EXPEDITION_STAGE, Math.trunc(stage)));
}

/** Resolves biome, island topology, and Biome Boss Titan for an Expedition stage (1..5). */
export function expeditionStageInfo(stage?: number): ExpeditionStageInfo {
  const clamped = clampExpeditionStage(stage);
  const biomeId = EXPEDITION_BIOME_BY_STAGE[clamped - 1] ?? 'highmeadow';
  const boss = bossTitanForBiome(biomeId);
  const islandTopology: IslandTopologyId =
    clamped === MAX_EXPEDITION_STAGE ? 'terracedOverlook' : boss.recommendedTopology;
  return {
    stage: clamped,
    biomeId,
    islandTopology,
    bossId: boss.id,
    boss,
    bossTier: clamped,
  };
}

/** True when a match of this mode can have this many lobby seats. */
export function seatsAllowed(mode: OnlineMode, seats: number): boolean {
  if (!Number.isSafeInteger(seats)) return false;
  if (mode === 'duel' || mode === 'expedition') return seats === 2;
  if (mode === 'teams') return seats === MAX_PLAYERS;
  return seats >= 2 && seats <= MAX_PLAYERS;
}

/**
 * The team a seat plays for. In a team match the first two seats play the
 * last two. In a Co-op Sky-Expedition both human seats share team 0 against
 * the AI-defended Boss stronghold in seat 2 on team 1. Everywhere else each
 * Warden is their own team.
 */
export function teamOf(mode: OnlineMode, seat: number): TeamId {
  if (mode === 'teams' || mode === 'expedition') return seat < 2 ? 0 : 1;
  return seat;
}

export interface OnlineSetupOptions {
  readonly mode: OnlineMode;
  /** How many Wardens sit in the lobby (2 co-op seats for expedition). */
  readonly seats: number;
  readonly length: MatchLength;
  /** Optional custom match time limit in milliseconds (3–60 min). */
  readonly durationMs?: number;
  /** Optional starting Expedition stage (1..5) when mode is `'expedition'`. */
  readonly expeditionStage?: number;
  /** A whole number from 0 to 4294967295. */
  readonly seed: number;
}

/** Builds the setup of a live match: fair starts for PvP, or 2+1 Co-op vs Boss for Expedition. */
export function createOnlineSetup(options: OnlineSetupOptions): MatchSetup {
  if (!seatsAllowed(options.mode, options.seats)) {
    throw new Error(`A ${options.mode} match cannot have ${options.seats} seats.`);
  }

  if (options.mode === 'expedition') {
    const stageInfo = expeditionStageInfo(options.expeditionStage);
    const base = createExpeditionStageSetup({
      seed: options.seed,
      stage: stageInfo.stage,
      coop: true,
      enableBiomeHazards: true,
    });
    return {
      ...base,
      length: options.length,
      ...(options.durationMs === undefined ? {} : { durationMs: options.durationMs }),
    };
  }

  const skirmish = createSkirmishSetup(options.seed);
  const start = skirmish.players[0];
  if (start === undefined) throw new Error('The skirmish has no first Warden to copy.');

  const players: PlayerSetup[] = [];
  for (let seat = 0; seat < options.seats; seat++) {
    players.push({ ...structuredClone(start), team: teamOf(options.mode, seat) });
  }
  return {
    seed: options.seed,
    mode: options.mode,
    length: options.length,
    ...(options.durationMs === undefined ? {} : { durationMs: options.durationMs }),
    players,
    openingRaids: [],
    enableWorldEvents: true,
    enableBiomeHazards: true,
  };
}
