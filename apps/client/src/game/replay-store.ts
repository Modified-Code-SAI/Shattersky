/**
 * Persistent cross-session Replay Library.
 *
 * Deterministic lockstep replays only store the initial MatchSetup plus the
 * list of player commands, so a full match fits in a few kilobytes of JSON
 * inside browser storage and can be exported/imported cleanly.
 */
import type { Command, MatchSetup } from '@shattersky/protocol';
import type { KeyValueStore } from './settings.ts';

export interface SavedReplayCommand {
  readonly tick: number;
  readonly seat: number;
  readonly command: Command;
}

export interface SavedReplay {
  readonly id: string;
  readonly savedAt: number;
  readonly title: string;
  readonly mode: string;
  readonly outcome: 'won' | 'lost' | 'drawn';
  readonly durationTicks: number;
  readonly setup: MatchSetup;
  readonly commands: readonly SavedReplayCommand[];
}

const STORAGE_KEY = 'shattersky.replays.v1';
const MAX_SAVED_REPLAYS = 10;

export function loadSavedReplays(store: KeyValueStore | null): readonly SavedReplay[] {
  if (store === null) return [];
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isSavedReplay)
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_SAVED_REPLAYS);
  } catch {
    return [];
  }
}

export function saveReplay(
  store: KeyValueStore | null,
  replay: SavedReplay,
): readonly SavedReplay[] {
  const existing = loadSavedReplays(store).filter((item) => item.id !== replay.id);
  const next = [replay, ...existing].slice(0, MAX_SAVED_REPLAYS);
  writeReplays(store, next);
  return next;
}

export function deleteSavedReplay(store: KeyValueStore | null, id: string): readonly SavedReplay[] {
  const next = loadSavedReplays(store).filter((item) => item.id !== id);
  writeReplays(store, next);
  return next;
}

export function exportReplayJson(replay: SavedReplay): string {
  return JSON.stringify({ format: 'shattersky-replay-v1', replay }, null, 2);
}

export function importReplayJson(raw: string): SavedReplay | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const candidate = 'replay' in parsed ? (parsed as { replay?: unknown }).replay : parsed;
    return isSavedReplay(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function writeReplays(store: KeyValueStore | null, list: readonly SavedReplay[]): void {
  if (store === null) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Storage full or unavailable; trim older replays and retry once.
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 3)));
    } catch {
      // Ignore quota failures.
    }
  }
}

function isSavedReplay(value: unknown): value is SavedReplay {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.savedAt === 'number' &&
    Number.isSafeInteger(r.savedAt) &&
    typeof r.title === 'string' &&
    typeof r.mode === 'string' &&
    (r.outcome === 'won' || r.outcome === 'lost' || r.outcome === 'drawn') &&
    typeof r.durationTicks === 'number' &&
    Number.isSafeInteger(r.durationTicks) &&
    r.durationTicks >= 0 &&
    typeof r.setup === 'object' &&
    r.setup !== null &&
    Array.isArray(r.commands)
  );
}
