/**
 * The picture on a troop's or a Paragon's card: the figure itself (or bespoke
 * hero crest for Paragons without a rendered raster portrait), with the key
 * that picks it and the sign of what it does over two of its corners.
 */
import { RoleSignIcon } from './Icons.tsx';
import { portraitOf } from './portraits.ts';
import { SIGN_MEANINGS, type RoleSign } from './signs.ts';

/** Bespoke gilded vector portraits for the three additional Paragons. */
function HeroCrest({ id }: { id: string }) {
  if (id === 'vessaKirin') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id="hc-vessa-bg" cx="50%" cy="42%" r="60%">
            <stop offset="0%" stop-color="#22556b" />
            <stop offset="100%" stop-color="#0b1721" />
          </radialGradient>
          <linearGradient id="hc-vessa-bolt" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#d7f9ff" />
            <stop offset="55%" stop-color="#58d5f5" />
            <stop offset="100%" stop-color="#2088b8" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill="url(#hc-vessa-bg)" />
        <circle
          cx="32"
          cy="32"
          r="24"
          fill="none"
          stroke="#58d5f5"
          stroke-opacity="0.35"
          stroke-width="1.4"
        />
        <path
          d="M11 26L25 22L19 31L11 26ZM53 26L39 22L45 31L53 26Z"
          fill="#58d5f5"
          fill-opacity="0.42"
        />
        <path
          d="M36 9L19 34H31L26 55L46 28H34L36 9Z"
          fill="url(#hc-vessa-bolt)"
          stroke="#e8fcff"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (id === 'isoldeWren') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id="hc-isolde-bg" cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#48296b" />
            <stop offset="100%" stop-color="#120c1e" />
          </radialGradient>
          <radialGradient id="hc-isolde-orb" cx="40%" cy="35%" r="60%">
            <stop offset="0%" stop-color="#f5e6ff" />
            <stop offset="55%" stop-color="#b47bf0" />
            <stop offset="100%" stop-color="#5d2c96" />
          </radialGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill="url(#hc-isolde-bg)" />
        <ellipse
          cx="32"
          cy="32"
          rx="24"
          ry="10"
          transform="rotate(-26 32 32)"
          fill="none"
          stroke="#d7b3ff"
          stroke-width="1.6"
          stroke-opacity="0.72"
        />
        <ellipse
          cx="32"
          cy="32"
          rx="24"
          ry="10"
          transform="rotate(26 32 32)"
          fill="none"
          stroke="#a870eb"
          stroke-width="1.3"
          stroke-opacity="0.55"
        />
        <circle
          cx="32"
          cy="32"
          r="11"
          fill="url(#hc-isolde-orb)"
          stroke="#f6ebff"
          stroke-width="1.2"
        />
        <circle cx="48" cy="21" r="2.8" fill="#ebd9ff" />
        <circle cx="16" cy="43" r="2.2" fill="#c799ff" />
      </svg>
    );
  }
  if (id === 'solMaren') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id="hc-sol-bg" cx="50%" cy="42%" r="60%">
            <stop offset="0%" stop-color="#6b4f1d" />
            <stop offset="100%" stop-color="#19130a" />
          </radialGradient>
          <linearGradient id="hc-sol-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff4c4" />
            <stop offset="55%" stop-color="#f2c45a" />
            <stop offset="100%" stop-color="#a8721d" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill="url(#hc-sol-bg)" />
        <path
          d="M32 7L35 17L45 13L39 22L50 26L39 30L46 40L36 37L32 49L28 37L18 40L25 30L14 26L25 22L19 13L29 17Z"
          fill="#f2c45a"
          fill-opacity="0.32"
        />
        <path
          d="M32 13L46 19V33C46 43 39 50 32 54C25 50 18 43 18 33V19L32 13Z"
          fill="url(#hc-sol-gold)"
          stroke="#fff6d6"
          stroke-width="1.3"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="31" r="6" fill="#fff7db" />
      </svg>
    );
  }
  if (id === 'bastionTower') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id="hc-bastion-bg" cx="50%" cy="40%" r="62%">
            <stop offset="0%" stop-color="#3f4c5e" />
            <stop offset="100%" stop-color="#141923" />
          </radialGradient>
          <linearGradient id="hc-bastion-stone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e3d5bc" />
            <stop offset="65%" stop-color="#a8987c" />
            <stop offset="100%" stop-color="#6b604e" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill="url(#hc-bastion-bg)" />
        <path
          d="M14 50L18 22H24V15H30V22H34V15H40V22H46L50 50H14Z"
          fill="url(#hc-bastion-stone)"
          stroke="#f5ecd9"
          stroke-width="1.3"
          stroke-linejoin="round"
        />
        <rect x="20" y="25" width="24" height="4" rx="1" fill="#d8a245" />
        <path
          d="M27 50V38C27 35 37 35 37 38V50Z"
          fill="#232936"
          stroke="#d8a245"
          stroke-width="1.2"
        />
        <circle cx="24" cy="34" r="2.2" fill="#ffe7a6" />
        <circle cx="40" cy="34" r="2.2" fill="#ffe7a6" />
      </svg>
    );
  }
  return null;
}

function hasHeroCrest(id: string): boolean {
  return id === 'vessaKirin' || id === 'isoldeWren' || id === 'solMaren' || id === 'bastionTower';
}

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
  const crest = url === null && hasHeroCrest(id);
  const key =
    keyLabel === undefined || keyLabel === '' ? null : <span class="key">{keyLabel}</span>;
  // With neither a picture, crest, nor a sign there is nothing to frame: the key stands alone.
  if (url === null && !crest && sign === undefined) return key;
  return (
    <span
      class={url === null && !crest ? 'portrait bare' : 'portrait'}
      data-testid={`portrait-${id}`}
    >
      {url !== null ? (
        // The name is beside it on the card, so the picture itself says nothing aloud.
        <img src={url} alt="" width="192" height="192" draggable={false} />
      ) : crest ? (
        <HeroCrest id={id} />
      ) : null}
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
