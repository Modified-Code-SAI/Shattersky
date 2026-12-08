/**
 * A Warden's record: what they have done in the matches they finished.
 *
 * It counts matches played alone in this browser, so nothing in it is proof of
 * anything. Results of live matches, ratings and leagues are written by the
 * match server only, and are kept apart from it.
 */
import type { MatchOverModel } from '../ui/match-over.ts';

export interface WardenRecord {
  /** Matches played to the end. */
  readonly matches: number;
  /** Matches won. A draw is not a win. */
  readonly won: number;
  /** Raids their skyship flew. */
  readonly raids: number;
  /** Sigils those raids earned. */
  readonly sigils: number;
  /** Buildings those raids brought down. */
  readonly destroyed: number;
  /** Raids on their own stronghold that earned no Sigil. */
  readonly cleanDefenses: number;
}

export const RECORD_KEYS = [
  'matches',
  'won',
  'raids',
  'sigils',
  'destroyed',
  'cleanDefenses',
] as const satisfies readonly (keyof WardenRecord)[];

/** No number in a record goes past this, so a damaged save cannot overflow one. */
const MOST = 1_000_000_000;

export function emptyRecord(): WardenRecord {
  return { matches: 0, won: 0, raids: 0, sigils: 0, destroyed: 0, cleanDefenses: 0 };
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return 0;
  return Math.min(value, MOST);
}

/** Turns whatever was saved into a record. Anything that is not a count becomes 0. */
export function sanitiseRecord(saved: unknown): WardenRecord {
  if (typeof saved !== 'object' || saved === null) return emptyRecord();
  const from = saved as Record<string, unknown>;
  const matches = count(from.matches);
  const won = Math.min(matches, count(from.won));
  return {
    matches,
    won,
    raids: count(from.raids),
    sigils: count(from.sigils),
    destroyed: count(from.destroyed),
    cleanDefenses: count(from.cleanDefenses),
  };
}

export function isEmptyRecord(record: WardenRecord): boolean {
  return RECORD_KEYS.every((key) => record[key] === 0);
}

export function sameRecord(a: WardenRecord, b: WardenRecord): boolean {
  return RECORD_KEYS.every((key) => a[key] === b[key]);
}

/** The record after one more finished match. */
export function withMatch(record: WardenRecord, over: MatchOverModel): WardenRecord {
  const own = over.standings.find((standing) => standing.local);
  return sanitiseRecord({
    matches: record.matches + 1,
    won: record.won + (over.outcome === 'won' ? 1 : 0),
    raids: record.raids + (own?.raids ?? 0),
    sigils: record.sigils + (own?.sigils ?? 0),
    destroyed: record.destroyed + (own?.destroyed ?? 0),
    cleanDefenses: record.cleanDefenses + (own?.cleanDefenses ?? 0),
  });
}

/**
 * Two records that share no match, added up: what a browser counted before
 * its Warden ever signed in, and what their account already held.
 */
export function addRecords(a: WardenRecord, b: WardenRecord): WardenRecord {
  return sanitiseRecord({
    matches: a.matches + b.matches,
    won: a.won + b.won,
    raids: a.raids + b.raids,
    sigils: a.sigils + b.sigils,
    destroyed: a.destroyed + b.destroyed,
    cleanDefenses: a.cleanDefenses + b.cleanDefenses,
  });
}

/**
 * Two copies of one Warden's record, from two machines, as one. Every number
 * only ever rises, so the higher of the two is the one that has seen more. A
 * match played on each machine while the other was out of reach is counted
 * once, never lost twice. `won` is kept within `matches` so cloud saves always
 * satisfy the database rules.
 */
export function mergeRecords(a: WardenRecord, b: WardenRecord): WardenRecord {
  const matches = Math.max(a.matches, b.matches);
  const won = Math.min(matches, Math.max(a.won, b.won));
  return {
    matches,
    won,
    raids: Math.max(a.raids, b.raids),
    sigils: Math.max(a.sigils, b.sigils),
    destroyed: Math.max(a.destroyed, b.destroyed),
    cleanDefenses: Math.max(a.cleanDefenses, b.cleanDefenses),
  };
}
