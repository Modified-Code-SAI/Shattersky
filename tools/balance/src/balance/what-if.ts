/**
 * "What if" changes: the game data with a few numbers changed, for trying a
 * balance idea out without editing the data files.
 *
 * A change is written as a path and a value: `units.glintshot.levels.0.hp=40`.
 * Entries of a list are named by their id, or by their position.
 */
import { assertValidGameData, type GameData } from '@shattersky/data';

function step(holder: unknown, key: string, path: string): unknown {
  if (Array.isArray(holder)) {
    const byId = holder.find(
      (item: unknown) =>
        typeof item === 'object' && item !== null && (item as { id?: unknown }).id === key,
    ) as unknown;
    if (byId !== undefined) return byId;
    if (/^\d+$/.test(key)) return holder[Number(key)] as unknown;
    throw new Error(`"${path}": nothing in the list is called "${key}"`);
  }
  if (typeof holder === 'object' && holder !== null && Object.hasOwn(holder, key)) {
    return (holder as Record<string, unknown>)[key];
  }
  throw new Error(`"${path}": there is no "${key}"`);
}

/**
 * Returns a copy of the data with the changes made. Throws when a path leads
 * nowhere, when a value is not a whole number, or when the result is not
 * valid game data.
 */
export function withChanges(data: GameData, changes: readonly string[]): GameData {
  if (changes.length === 0) return data;
  const copy = JSON.parse(JSON.stringify(data)) as GameData;
  for (const change of changes) {
    const [path, text, ...rest] = change.split('=');
    const trimmed = text?.trim();
    const value = Number(trimmed);
    if (
      path === undefined ||
      trimmed === undefined ||
      trimmed === '' ||
      rest.length > 0 ||
      !Number.isSafeInteger(value)
    ) {
      throw new Error(`"${change}" is not a change. Write it as path=whole number.`);
    }
    const keys = path.split('.');
    const last = keys.pop()!;
    let holder: unknown = copy;
    for (const key of keys) holder = step(holder, key, path);
    if (typeof step(holder, last, path) !== 'number') {
      throw new Error(`"${path}" is not a number`);
    }
    (holder as Record<string, unknown>)[last] = value;
  }
  assertValidGameData(copy);
  return copy;
}
