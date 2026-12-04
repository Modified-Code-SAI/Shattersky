/**
 * What a Warden's account keeps: a name, a stronghold blueprint and a record.
 *
 * Each of the three carries the moment it was last changed, so two copies of
 * the same account, one in this browser and one in the cloud, can be brought
 * together part by part. The same shape is kept in the browser's storage and,
 * once the Warden signs in, in their account.
 *
 * Nothing saved is trusted when it is read back, from either place: a save is
 * old data, and a save in the cloud may have been written by anyone who can
 * sign in.
 */
import type { DataIndex } from '@shattersky/data';
import { sanitiseBlueprint, type Blueprint } from '../game/blueprint.ts';
import {
  addRecords,
  emptyRecord,
  isEmptyRecord,
  mergeRecords,
  sameRecord,
  sanitiseRecord,
  type WardenRecord,
} from './record.ts';

/** The version of the shape below. A reader that meets a newer one leaves it alone. */
export const SAVE_VERSION = 1;

export const DEFAULT_NAME = 'Warden';
export const NAME_MAX = 20;

export interface WardenSave {
  /** The name the Warden chose. */
  readonly name: string;
  /** When each part was last changed, in milliseconds since 1970. 0 for a part never changed. */
  readonly nameAt: number;
  readonly blueprint: Blueprint | null;
  readonly blueprintAt: number;
  readonly record: WardenRecord;
  readonly recordAt: number;
}

export function emptySave(): WardenSave {
  return {
    name: DEFAULT_NAME,
    nameAt: 0,
    blueprint: null,
    blueprintAt: 0,
    record: emptyRecord(),
    recordAt: 0,
  };
}

/**
 * A name as the game will show it: no line breaks or control characters, no
 * run of spaces, at most 20 characters. Null when nothing is left.
 */
export function cleanName(typed: unknown): string | null {
  if (typeof typed !== 'string') return null;
  const name = Array.from(typed.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' '))
    .slice(0, NAME_MAX)
    .join('')
    .trim();
  return name === '' ? null : name;
}

function moment(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/**
 * Turns whatever was saved into a save the game can use, around a blueprint
 * that has been checked already.
 */
export function sanitiseSaveAround(saved: unknown, blueprint: Blueprint | null): WardenSave {
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<
    string,
    unknown
  >;
  const name = cleanName(from.name);
  const record = sanitiseRecord(from.record);
  return {
    name: name ?? DEFAULT_NAME,
    nameAt: name === null ? 0 : moment(from.nameAt),
    blueprint,
    blueprintAt: blueprint === null ? 0 : moment(from.blueprintAt),
    record,
    recordAt: isEmptyRecord(record) ? 0 : moment(from.recordAt),
  };
}

/** Turns whatever was saved into a save the game can use. */
export function sanitiseSave(saved: unknown, data: DataIndex): WardenSave {
  if (typeof saved !== 'object' || saved === null) return emptySave();
  const from = saved as Record<string, unknown>;
  return sanitiseSaveAround(from, sanitiseBlueprint(from.blueprint, data));
}

/** The version a save was written with. 0 when it does not say. */
export function versionOf(saved: unknown): number {
  if (typeof saved !== 'object' || saved === null) return 0;
  return moment((saved as Record<string, unknown>).v);
}

/** The save as it is written, to the browser's storage and to the account alike. */
export function saveToPlain(save: WardenSave): Record<string, unknown> {
  return {
    v: SAVE_VERSION,
    name: save.name,
    nameAt: save.nameAt,
    blueprint:
      save.blueprint === null
        ? null
        : {
            tier: save.blueprint.tier,
            layout: save.blueprint.layout.map((piece) => ({
              type: piece.type,
              tile: { tx: piece.tile.tx, ty: piece.tile.ty },
              facing: piece.facing,
              level: piece.level,
              ...(piece.mode === undefined ? {} : { mode: piece.mode }),
            })),
          },
    blueprintAt: save.blueprintAt,
    record: { ...save.record },
    recordAt: save.recordAt,
  };
}

export function sameBlueprint(a: Blueprint | null, b: Blueprint | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.tier !== b.tier || a.layout.length !== b.layout.length) return false;
  return a.layout.every((piece, i) => {
    const other = b.layout[i];
    if (other === undefined) return false;
    return (
      piece.type === other.type &&
      piece.tile.tx === other.tile.tx &&
      piece.tile.ty === other.tile.ty &&
      piece.facing === other.facing &&
      piece.level === other.level &&
      (piece.mode ?? null) === (other.mode ?? null)
    );
  });
}

export function sameSave(a: WardenSave, b: WardenSave): boolean {
  return (
    a.name === b.name &&
    a.nameAt === b.nameAt &&
    a.blueprintAt === b.blueprintAt &&
    a.recordAt === b.recordAt &&
    sameBlueprint(a.blueprint, b.blueprint) &&
    sameRecord(a.record, b.record)
  );
}

/**
 * Two copies of one account's save as one. For the name and the blueprint the
 * copy changed last wins. A part never changed (moment 0) loses to any part
 * that was. The record takes the higher of each count.
 */
export function mergeSaves(a: WardenSave, b: WardenSave): WardenSave {
  const nameFromB = b.nameAt > a.nameAt;
  const blueprintFromB =
    a.blueprint === null
      ? b.blueprint !== null
      : b.blueprint !== null && b.blueprintAt > a.blueprintAt;
  return {
    name: nameFromB ? b.name : a.name,
    nameAt: nameFromB ? b.nameAt : a.nameAt,
    blueprint: blueprintFromB ? b.blueprint : a.blueprint,
    blueprintAt: blueprintFromB ? b.blueprintAt : a.blueprintAt,
    record: mergeRecords(a.record, b.record),
    recordAt: Math.max(a.recordAt, b.recordAt),
  };
}

/**
 * What a browser that was never signed in brings to an account it signs in
 * to. The account is what the Warden has on every machine, so it wins wherever
 * it holds something, and the browser fills in what the account lacks. The
 * two records share no match, so they are added up.
 *
 * `setAside` is the browser's own blueprint when the account's took its place,
 * so that nothing a player built is thrown away without a way back.
 */
export function adoptAccount(
  browser: WardenSave,
  account: WardenSave,
): { save: WardenSave; setAside: Blueprint | null } {
  const keepName = account.nameAt === 0 && browser.nameAt > 0;
  const keepBlueprint = account.blueprint === null && browser.blueprint !== null;
  const setAside =
    account.blueprint !== null &&
    browser.blueprint !== null &&
    !sameBlueprint(account.blueprint, browser.blueprint)
      ? browser.blueprint
      : null;
  return {
    save: {
      name: keepName ? browser.name : account.name,
      nameAt: keepName ? browser.nameAt : account.nameAt,
      blueprint: keepBlueprint ? browser.blueprint : account.blueprint,
      blueprintAt: keepBlueprint ? browser.blueprintAt : account.blueprintAt,
      record: addRecords(browser.record, account.record),
      recordAt: Math.max(browser.recordAt, account.recordAt),
    },
    setAside,
  };
}
