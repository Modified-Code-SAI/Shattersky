/**
 * The pictures of the troops, the Paragons and the buildings on their cards.
 *
 * Each is a small file named by the id in the game data and drawn from its
 * own model by `pnpm portraits`: troops and Paragons in `portraits/`,
 * buildings, defenses, traps and walls in `buildings/` (their models are of
 * a different making, under a different licence). The folders are the list:
 * a piece with no file there simply has no picture yet, and its card shows
 * its sign or its key alone.
 */
const FILES = import.meta.glob<string>(['./portraits/*.webp', './buildings/*.webp'], {
  eager: true,
  query: '?url',
  import: 'default',
});

const BY_ID = new Map<string, string>(
  Object.entries(FILES).map(([path, url]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.webp'.length),
    url,
  ]),
);

/** Where the picture of a troop, a Paragon or a building is. Null when there is none. */
export function portraitOf(id: string): string | null {
  return BY_ID.get(id) ?? null;
}

/** Every id that has a picture. */
export function portraitIds(): string[] {
  return [...BY_ID.keys()].sort();
}
