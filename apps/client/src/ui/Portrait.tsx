/**
 * The picture on a troop's or a Paragon's card: the figure itself, with the
 * key that picks it and the sign of what it does over two of its corners.
 */
import { RoleSignIcon } from './Icons.tsx';
import { portraitOf } from './portraits.ts';
import { SIGN_MEANINGS, type RoleSign } from './signs.ts';

export function Portrait({
  id,
  sign,
  keyLabel,
}: {
  /** The troop's or the Paragon's id in the game data. */
  id: string;
  /** What the troop does. Left out for a Paragon, and on cards too small for it. */
  sign?: RoleSign;
  /** The key that picks the card. Left out, or empty, when it has none. */
  keyLabel?: string;
}) {
  const url = portraitOf(id);
  const key =
    keyLabel === undefined || keyLabel === '' ? null : <span class="key">{keyLabel}</span>;
  // With neither a picture nor a sign there is nothing to frame: the key stands alone.
  if (url === null && sign === undefined) return key;
  return (
    <span class={url === null ? 'portrait bare' : 'portrait'} data-testid={`portrait-${id}`}>
      {url === null ? null : (
        // The name is beside it on the card, so the picture itself says nothing aloud.
        <img src={url} alt="" width="192" height="192" draggable={false} />
      )}
      {key}
      {sign === undefined ? null : (
        // What the sign means is in the card's pop-up, so it has no tooltip of its own.
        <span
          class={`sign sign-${sign}`}
          data-testid={`sign-${id}`}
          data-meaning={SIGN_MEANINGS[sign]}
        >
          <RoleSignIcon sign={sign} />
        </span>
      )}
    </span>
  );
}
