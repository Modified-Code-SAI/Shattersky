/**
 * Warden Quests and Match History: persistent progression goals and a bounded
 * log of recent completed matches synced inside the Warden's save.
 */
import type { MatchOverModel } from '../ui/match-over.ts';

export interface QuestDefinition {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly goal: number;
  readonly xpReward: number;
}

export interface QuestProgressView {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly current: number;
  readonly goal: number;
  readonly xpReward: number;
  readonly done: boolean;
}

export interface MatchHistoryEntry {
  readonly id: string;
  readonly playedAt: number;
  readonly mode: string;
  readonly outcome: 'won' | 'lost' | 'drawn';
  readonly renown: number;
  readonly sigils: number;
  readonly raids: number;
  readonly paragon: string;
}

export const MAX_HISTORY_ENTRIES = 25;

export const WARDEN_QUESTS: readonly QuestDefinition[] = [
  {
    id: 'sigil_hunter',
    title: 'Sigil Hunter',
    detail: 'Earn 6 Sigils across raids',
    goal: 6,
    xpReward: 150,
  },
  {
    id: 'sky_raider',
    title: 'Sky Raider',
    detail: 'Launch 5 raids against rival strongholds',
    goal: 5,
    xpReward: 120,
  },
  {
    id: 'iron_citadel',
    title: 'Iron Citadel',
    detail: 'Hold 3 clean defenses (0 Sigils conceded)',
    goal: 3,
    xpReward: 180,
  },
  {
    id: 'breaker_of_stone',
    title: 'Breaker of Stone',
    detail: 'Destroy 30 enemy structures in raids',
    goal: 30,
    xpReward: 140,
  },
  {
    id: 'sky_victor',
    title: 'Sky Victor',
    detail: 'Win 3 full matches',
    goal: 3,
    xpReward: 220,
  },
];

export type QuestState = Readonly<Record<string, number>>;

export function emptyQuests(): QuestState {
  return {};
}

export function sanitiseQuests(raw: unknown): QuestState {
  if (typeof raw !== 'object' || raw === null) return emptyQuests();
  const out: Record<string, number> = {};
  for (const def of WARDEN_QUESTS) {
    const val = (raw as Record<string, unknown>)[def.id];
    if (typeof val === 'number' && Number.isSafeInteger(val) && val > 0) {
      out[def.id] = Math.min(def.goal, val);
    }
  }
  return out;
}

export function mergeQuests(a: QuestState, b: QuestState): QuestState {
  const out: Record<string, number> = {};
  for (const def of WARDEN_QUESTS) {
    const best = Math.min(def.goal, Math.max(a[def.id] ?? 0, b[def.id] ?? 0));
    if (best > 0) out[def.id] = best;
  }
  return out;
}

export function advanceQuestsFromMatch(
  current: QuestState,
  over: MatchOverModel,
): {
  readonly next: QuestState;
  readonly bonusXp: number;
  readonly newlyCompleted: readonly string[];
} {
  const own = over.standings.find((s) => s.local);
  const deltas: Readonly<Record<string, number>> = {
    sigil_hunter: own?.sigils ?? 0,
    sky_raider: own?.raids ?? 0,
    iron_citadel: own?.cleanDefenses ?? 0,
    breaker_of_stone: own?.destroyed ?? 0,
    sky_victor: over.outcome === 'won' ? 1 : 0,
  };
  const next: Record<string, number> = {};
  let bonusXp = 0;
  const newlyCompleted: string[] = [];
  for (const def of WARDEN_QUESTS) {
    const before = Math.min(def.goal, current[def.id] ?? 0);
    const after = Math.min(def.goal, before + Math.max(0, deltas[def.id] ?? 0));
    if (after > 0) next[def.id] = after;
    if (before < def.goal && after >= def.goal) {
      bonusXp += def.xpReward;
      newlyCompleted.push(def.title);
    }
  }
  return { next, bonusXp, newlyCompleted };
}

export function questViews(state: QuestState): readonly QuestProgressView[] {
  return WARDEN_QUESTS.map((def) => {
    const current = Math.min(def.goal, Math.max(0, state[def.id] ?? 0));
    return {
      id: def.id,
      title: def.title,
      detail: def.detail,
      current,
      goal: def.goal,
      xpReward: def.xpReward,
      done: current >= def.goal,
    };
  });
}

export function sanitiseHistory(raw: unknown): readonly MatchHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: MatchHistoryEntry[] = [];
  for (const item of raw) {
    if (out.length >= MAX_HISTORY_ENTRIES) break;
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const outcome = rec.outcome;
    if (outcome !== 'won' && outcome !== 'lost' && outcome !== 'drawn') continue;
    const id = typeof rec.id === 'string' && rec.id.length > 0 ? rec.id.slice(0, 48) : null;
    const playedAt =
      typeof rec.playedAt === 'number' && Number.isSafeInteger(rec.playedAt) && rec.playedAt > 0
        ? rec.playedAt
        : 0;
    if (id === null || playedAt === 0) continue;
    out.push({
      id,
      playedAt,
      mode: typeof rec.mode === 'string' ? rec.mode.slice(0, 32) : 'Skirmish',
      outcome,
      renown:
        typeof rec.renown === 'number' && Number.isSafeInteger(rec.renown) && rec.renown >= 0
          ? rec.renown
          : 0,
      sigils:
        typeof rec.sigils === 'number' && Number.isSafeInteger(rec.sigils) && rec.sigils >= 0
          ? rec.sigils
          : 0,
      raids:
        typeof rec.raids === 'number' && Number.isSafeInteger(rec.raids) && rec.raids >= 0
          ? rec.raids
          : 0,
      paragon: typeof rec.paragon === 'string' ? rec.paragon.slice(0, 24) : 'orrinVale',
    });
  }
  return out;
}

export function appendHistory(
  existing: readonly MatchHistoryEntry[],
  over: MatchOverModel,
  mode: string,
  paragon: string,
  now: number,
): readonly MatchHistoryEntry[] {
  const own = over.standings.find((s) => s.local);
  const entry: MatchHistoryEntry = {
    id: `m-${now}-${existing.length}`,
    playedAt: now,
    mode: mode.slice(0, 32),
    outcome: over.outcome,
    renown: own?.renown ?? 0,
    sigils: own?.sigils ?? 0,
    raids: own?.raids ?? 0,
    paragon,
  };
  return [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
}

export function mergeHistory(
  a: readonly MatchHistoryEntry[],
  b: readonly MatchHistoryEntry[],
): readonly MatchHistoryEntry[] {
  const byId = new Map<string, MatchHistoryEntry>();
  for (const item of [...a, ...b]) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()].sort((x, y) => y.playedAt - x.playedAt).slice(0, MAX_HISTORY_ENTRIES);
}
