/**
 * Client-side 5-stage Roguelite Sky-Expedition run state machine & persistence.
 *
 * Manages a player's Solo or 2-Player Co-op Expedition ladder across all 5
 * escalating sky stages, delegating deterministic MatchSetup construction to
 * `@shattersky/sim`'s `createExpeditionStageSetup`, tracking drafted relics,
 * handling stage wins/relic drafts/defeats, and recording best progress in
 * local storage.
 */
import { relicById } from '@shattersky/data';
import type { ExpeditionStateView, MatchSetup } from '@shattersky/protocol';
import {
  EXPEDITION_STAGE_SPECS,
  createExpeditionStageSetup,
  type ExpeditionStageSpec,
} from '@shattersky/sim';
import { DEFAULT_PARAGON, isParagonId, paragonsForMatch, type ParagonId } from './paragons.ts';
import { browserStore, type KeyValueStore } from './settings.ts';

export const EXPEDITION_MAX_STAGES = EXPEDITION_STAGE_SPECS.length;
export const EXPEDITION_BEST_STORAGE_KEY = 'shattersky.expedition.best.v1';

export type ExpeditionStatus = 'active' | 'drafting' | 'victory' | 'defeat';

export interface ExpeditionRun {
  /** Base run RNG seed (unsigned 32-bit integer). */
  readonly seed: number;
  /** Current 1-based stage index (1..5). */
  readonly stage: number;
  /** Total stages in the Expedition ladder (5). */
  readonly maxStages: number;
  /** True for 2-Player Co-op; false for Solo. */
  readonly coop: boolean;
  /** Primary player's Paragon hero (seat 0). */
  readonly paragon: ParagonId;
  /** Co-op partner's Paragon hero (seat 1). */
  readonly partnerParagon: ParagonId;
  /** Relic IDs drafted so far during this run. */
  readonly activeRelics: readonly string[];
  /** Pending 3-card Relic draft IDs offered after a stage clear. */
  readonly pendingChoices: readonly string[];
  /** Count of stages cleared so far during this run (0..5). */
  readonly clearedStages: number;
  /** Current run lifecycle state. */
  readonly status: ExpeditionStatus;
}

export interface CreateExpeditionRunOptions {
  readonly seed: number;
  readonly coop?: boolean;
  readonly paragon?: ParagonId;
  readonly partnerParagon?: ParagonId;
  /** Optional starting stage (1..5, defaults to 1). */
  readonly startStage?: number;
  /** Optional pre-seeded active relic IDs. */
  readonly activeRelics?: readonly string[];
}

export interface ExpeditionBest {
  /** Highest stage cleared in Solo Expedition (0..5). */
  readonly soloStage: number;
  /** Highest stage cleared in 2P Co-op Expedition (0..5). */
  readonly coopStage: number;
  /** Highest stage cleared across Solo & Co-op (0..5). */
  readonly bestStage: number;
  /** Total completed 5-stage Expedition victories. */
  readonly victories: number;
}

function clampInt(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) return low;
  return Math.min(high, Math.max(low, Math.trunc(value)));
}

function sanitiseRelicIds(
  ids: readonly string[] | undefined,
  exclude: ReadonlySet<string> = new Set(),
): string[] {
  if (ids === undefined) return [];
  const clean: string[] = [];
  const seen = new Set<string>(exclude);
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) continue;
    if (seen.has(id)) continue;
    if (relicById(id) === undefined) continue;
    seen.add(id);
    clean.push(id);
  }
  return clean;
}

/** Derives a deterministic u32 stage seed from the run's base seed and 1-based stage index (supports Endless Stages 6+). */
export function stageSeedOf(runSeed: number, stage: number): number {
  const safeStage = Number.isFinite(stage) ? Math.max(1, Math.trunc(stage)) : 1;
  const offset = safeStage - 1;
  return ((runSeed >>> 0) + Math.imul(offset, 0x9e3779b1)) >>> 0;
}

/** Starts a fresh 5-stage Roguelite Sky-Expedition run. */
export function createExpeditionRun(options: CreateExpeditionRunOptions): ExpeditionRun {
  const seed = (Number.isFinite(options.seed) ? Math.trunc(options.seed) : 1) >>> 0;
  const maxStages = EXPEDITION_MAX_STAGES;
  const stage = options.startStage === undefined ? 1 : clampInt(options.startStage, 1, maxStages);
  const paragon = isParagonId(options.paragon) ? options.paragon : DEFAULT_PARAGON;
  const partnerParagon = isParagonId(options.partnerParagon)
    ? options.partnerParagon
    : (paragonsForMatch(paragon, 2)[1] ?? 'vessaKirin');
  const activeRelics = sanitiseRelicIds(options.activeRelics);

  return {
    seed,
    stage,
    maxStages,
    coop: options.coop === true,
    paragon,
    partnerParagon,
    activeRelics,
    pendingChoices: [],
    clearedStages: stage - 1,
    status: 'active',
  };
}

/** Returns the static stage definition (biome, topology, boss, mutators) for `run.stage` (cycles cleanly for Endless 6+). */
export function currentStageSpec(run: ExpeditionRun): ExpeditionStageSpec {
  const safeStage = Number.isFinite(run.stage) ? Math.max(1, Math.trunc(run.stage)) : 1;
  const index = (safeStage - 1) % EXPEDITION_STAGE_SPECS.length;
  return EXPEDITION_STAGE_SPECS[index]!;
}

/** Builds a deterministic, `createSim`-valid `MatchSetup` for the current stage of `run` (including Endless 6+). */
export function buildStageSetup(run: ExpeditionRun): MatchSetup {
  const safeStage = Number.isFinite(run.stage) ? Math.max(1, Math.trunc(run.stage)) : 1;
  const simStage =
    safeStage <= EXPEDITION_MAX_STAGES ? safeStage : ((safeStage - 1) % EXPEDITION_MAX_STAGES) + 1;
  const base = createExpeditionStageSetup({
    seed: stageSeedOf(run.seed, safeStage),
    stage: simStage,
    coop: run.coop,
    relicIds: run.activeRelics,
    paragon: run.paragon,
    partnerParagon: run.partnerParagon,
  });
  if (safeStage <= EXPEDITION_MAX_STAGES) return base;
  // Endless Sky-Ascension (Stage 6+): escalate Apex mutators for relentless endgame replayability.
  const mutators = [...(base.mutators ?? [])];
  if (!mutators.includes('overchargedSpires')) mutators.push('overchargedSpires');
  if (!mutators.includes('bossEnrage')) mutators.push('bossEnrage');
  return { ...base, mutators };
}

/** Transitions a Stage 5+ victory run into the next Endless Sky-Ascension stage (`Stage 6, 7, 8...`). */
export function ascendEndless(run: ExpeditionRun): ExpeditionRun {
  if (run.status !== 'victory') return run;
  const nextStage = run.stage + 1;
  return {
    ...run,
    stage: nextStage,
    maxStages: Math.max(run.maxStages, nextStage),
    pendingChoices: [],
    status: 'active',
  };
}

/**
 * Transitions `run` after the current stage is won.
 *
 * - Stages 1..4 with relic choices: enters `'drafting'` with `pendingChoices`.
 * - Stage 5 with no pending choices: marks the run `'victory'` immediately.
 * - Stage 5 with explicit choices: enters `'drafting'` so `onRelicDrafted` can
 *   record the final relic and mark `'victory'`.
 * - Stages 1..4 with zero remaining unowned choices: advances directly to `stage + 1`.
 */
export function onStageWon(
  run: ExpeditionRun,
  pendingChoices: readonly string[] = [],
): ExpeditionRun {
  if (run.status !== 'active') return run;
  const clearedStages = Math.min(run.maxStages, Math.max(run.clearedStages, run.stage));
  const choices = sanitiseRelicIds(pendingChoices, new Set(run.activeRelics));

  if (run.stage >= run.maxStages) {
    if (choices.length === 0) {
      return {
        ...run,
        clearedStages,
        pendingChoices: [],
        status: 'victory',
      };
    }
    return {
      ...run,
      clearedStages,
      pendingChoices: choices,
      status: 'drafting',
    };
  }

  if (choices.length === 0) {
    return {
      ...run,
      clearedStages,
      stage: run.stage + 1,
      pendingChoices: [],
      status: 'active',
    };
  }

  return {
    ...run,
    clearedStages,
    pendingChoices: choices,
    status: 'drafting',
  };
}

/**
 * Applies a drafted relic choice from `run.pendingChoices`, appending it to
 * `activeRelics`, clearing `pendingChoices`, and either advancing to `stage + 1`
 * or marking `'victory'` after Stage 5.
 */
export function onRelicDrafted(run: ExpeditionRun, relicId: string): ExpeditionRun {
  if (run.status !== 'drafting') return run;
  if (!run.pendingChoices.includes(relicId)) return run;

  const activeRelics = run.activeRelics.includes(relicId)
    ? run.activeRelics
    : [...run.activeRelics, relicId];

  if (run.stage >= run.maxStages) {
    return {
      ...run,
      activeRelics,
      pendingChoices: [],
      clearedStages: run.maxStages,
      status: 'victory',
    };
  }

  return {
    ...run,
    activeRelics,
    pendingChoices: [],
    stage: run.stage + 1,
    status: 'active',
  };
}

/** Marks an active or drafting Expedition run as defeated. */
export function onStageLost(run: ExpeditionRun): ExpeditionRun {
  if (run.status === 'victory' || run.status === 'defeat') return run;
  return {
    ...run,
    pendingChoices: [],
    status: 'defeat',
  };
}

/** Projects client run state into the protocol `ExpeditionStateView` shape for UI/HUD. */
export function toExpeditionView(run: ExpeditionRun): ExpeditionStateView {
  return {
    stage: run.stage,
    maxStages: run.maxStages,
    activeRelics: run.activeRelics,
    pendingChoices: run.pendingChoices,
    stageCleared: run.status === 'drafting' || run.status === 'victory',
  };
}

// ---------------------------------------------------------------------------
// Best-Stage Persistence
// ---------------------------------------------------------------------------

export function emptyExpeditionBest(): ExpeditionBest {
  return { soloStage: 0, coopStage: 0, bestStage: 0, victories: 0 };
}

/** Turns any saved JSON value into a clamped, consistent `ExpeditionBest` record. */
export function sanitiseExpeditionBest(saved: unknown): ExpeditionBest {
  if (typeof saved === 'number' && Number.isFinite(saved)) {
    const stage = clampInt(saved, 0, EXPEDITION_MAX_STAGES);
    return { soloStage: stage, coopStage: 0, bestStage: stage, victories: 0 };
  }
  if (typeof saved !== 'object' || saved === null) return emptyExpeditionBest();
  const record = saved as Record<string, unknown>;
  const soloStage =
    typeof record.soloStage === 'number' ? clampInt(record.soloStage, 0, EXPEDITION_MAX_STAGES) : 0;
  const coopStage =
    typeof record.coopStage === 'number' ? clampInt(record.coopStage, 0, EXPEDITION_MAX_STAGES) : 0;
  const rawBest =
    typeof record.bestStage === 'number' ? clampInt(record.bestStage, 0, EXPEDITION_MAX_STAGES) : 0;
  const bestStage = Math.max(rawBest, soloStage, coopStage);
  const victories =
    typeof record.victories === 'number' && Number.isFinite(record.victories)
      ? Math.max(0, Math.trunc(record.victories))
      : 0;
  return { soloStage, coopStage, bestStage, victories };
}

/** Reads persisted Sky-Expedition best-stage progress, falling back to zeros if unavailable. */
export function loadExpeditionBest(store: KeyValueStore | null = browserStore()): ExpeditionBest {
  if (store === null) return emptyExpeditionBest();
  try {
    const raw = store.getItem(EXPEDITION_BEST_STORAGE_KEY);
    return sanitiseExpeditionBest(raw === null ? null : (JSON.parse(raw) as unknown));
  } catch {
    return emptyExpeditionBest();
  }
}

/**
 * Merges `run`'s cleared stage (and victory if complete) into persisted best
 * progress without ever regressing existing high-water marks, and returns the
 * updated `ExpeditionBest`.
 */
export function saveExpeditionBest(
  store: KeyValueStore | null,
  run: ExpeditionRun,
): ExpeditionBest {
  const prev = loadExpeditionBest(store);
  const cleared = clampInt(run.clearedStages, 0, EXPEDITION_MAX_STAGES);
  const soloStage = run.coop ? prev.soloStage : Math.max(prev.soloStage, cleared);
  const coopStage = run.coop ? Math.max(prev.coopStage, cleared) : prev.coopStage;
  const bestStage = Math.max(prev.bestStage, soloStage, coopStage);
  const victories = run.status === 'victory' ? prev.victories + 1 : prev.victories;
  const next: ExpeditionBest = { soloStage, coopStage, bestStage, victories };
  if (store !== null) {
    try {
      store.setItem(EXPEDITION_BEST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private browsing or full storage refuses writes; carry on cleanly.
    }
  }
  return next;
}
