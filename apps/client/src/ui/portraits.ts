/**
 * The pictures of the troops and the Paragons on their cards.
 *
 * Each is a small file in `portraits/`, named by the id in the game data and
 * drawn from that troop's own model by `pnpm portraits`. The folder is the
 * list: a troop with no file there simply has no picture yet, and its card
 * shows its sign alone.
 */
const FILES = import.meta.glob<string>('./portraits/*.webp', {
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

/** Where the picture of a troop or a Paragon is. Null when there is none. */
export function portraitOf(id: string): string | null {
  return BY_ID.get(id) ?? null;
}

/** Every id that has a picture. */
export function portraitIds(): string[] {
  return [...BY_ID.keys()].sort();
}
