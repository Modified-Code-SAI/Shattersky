/**
 * The picture on a troop's or a Paragon's card: the figure itself (or bespoke
 * hero crest for Paragons without a rendered raster portrait), with the key
 * that picks it and the sign of what it does over two of its corners.
 */
import { useId } from 'preact/hooks';
import { RoleSignIcon } from './Icons.tsx';
import { portraitOf } from './portraits.ts';
import { SIGN_MEANINGS, type RoleSign } from './signs.ts';

/** Bespoke gilded vector portraits for the three additional Paragons. */
function HeroCrest({ id }: { id: string }) {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const fgId = `${uid}-fg`;
  if (id === 'vessaKirin') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stop-color="#22556b" />
            <stop offset="100%" stop-color="#0b1721" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#d7f9ff" />
            <stop offset="55%" stop-color="#58d5f5" />
            <stop offset="100%" stop-color="#2088b8" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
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
          fill={`url(#${fgId})`}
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
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#48296b" />
            <stop offset="100%" stop-color="#120c1e" />
          </radialGradient>
          <radialGradient id={fgId} cx="40%" cy="35%" r="60%">
            <stop offset="0%" stop-color="#f5e6ff" />
            <stop offset="55%" stop-color="#b47bf0" />
            <stop offset="100%" stop-color="#5d2c96" />
          </radialGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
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
        <circle cx="32" cy="32" r="11" fill={`url(#${fgId})`} stroke="#f6ebff" stroke-width="1.2" />
        <circle cx="48" cy="21" r="2.8" fill="#ebd9ff" />
        <circle cx="16" cy="43" r="2.2" fill="#c799ff" />
      </svg>
    );
  }
  if (id === 'solMaren') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stop-color="#6b4f1d" />
            <stop offset="100%" stop-color="#19130a" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff4c4" />
            <stop offset="55%" stop-color="#f2c45a" />
            <stop offset="100%" stop-color="#a8721d" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M32 7L35 17L45 13L39 22L50 26L39 30L46 40L36 37L32 49L28 37L18 40L25 30L14 26L25 22L19 13L29 17Z"
          fill="#f2c45a"
          fill-opacity="0.32"
        />
        <path
          d="M32 13L46 19V33C46 43 39 50 32 54C25 50 18 43 18 33V19L32 13Z"
          fill={`url(#${fgId})`}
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
          <radialGradient id={bgId} cx="50%" cy="40%" r="62%">
            <stop offset="0%" stop-color="#3f4c5e" />
            <stop offset="100%" stop-color="#141923" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e3d5bc" />
            <stop offset="65%" stop-color="#a8987c" />
            <stop offset="100%" stop-color="#6b604e" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M14 50L18 22H24V15H30V22H34V15H40V22H46L50 50H14Z"
          fill={`url(#${fgId})`}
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
  if (id === 'starstrike') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="46%" r="60%">
            <stop offset="0%" stop-color="#6e3116" />
            <stop offset="100%" stop-color="#190d0a" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff7d1" />
            <stop offset="52%" stop-color="#ffb84d" />
            <stop offset="100%" stop-color="#e25422" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <ellipse
          cx="32"
          cy="49"
          rx="18"
          ry="5.5"
          fill="none"
          stroke="#ff9f43"
          stroke-width="1.6"
          stroke-opacity="0.7"
        />
        <path d="M16 11L30 33L24 35L11 16Z" fill="#ffd27d" fill-opacity="0.45" />
        <path
          d="M32 10L37 26L52 29L38 35L41 50L31 39L19 46L25 33L14 23L27 25Z"
          fill={`url(#${fgId})`}
          stroke="#fff6d6"
          stroke-width="1.15"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (id === 'mendingLight') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#1a5c44" />
            <stop offset="100%" stop-color="#0b1b15" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#eafff3" />
            <stop offset="55%" stop-color="#66e5a3" />
            <stop offset="100%" stop-color="#229b63" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <circle
          cx="32"
          cy="32"
          r="21"
          fill="none"
          stroke="#7ef2b6"
          stroke-width="1.5"
          stroke-opacity="0.55"
        />
        <path
          d="M28 15H36V28H49V36H36V49H28V36H15V28H28Z"
          fill={`url(#${fgId})`}
          stroke="#f2fff7"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
        <circle cx="19" cy="18" r="2.2" fill="#f7de8b" />
        <circle cx="46" cy="19" r="1.9" fill="#c3ffe0" />
        <circle cx="45" cy="46" r="2.2" fill="#f7de8b" />
      </svg>
    );
  }
  if (id === 'battleHymn') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#6e2329" />
            <stop offset="100%" stop-color="#1b0b0e" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffeab3" />
            <stop offset="55%" stop-color="#f28c38" />
            <stop offset="100%" stop-color="#d43d3d" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M42 18C48 23 48 41 42 46M47 13C55 21 55 43 47 51"
          fill="none"
          stroke="#ffd482"
          stroke-width="2"
          stroke-linecap="round"
          stroke-opacity="0.72"
        />
        <path
          d="M14 27L38 16V48L14 37Z"
          fill={`url(#${fgId})`}
          stroke="#fff2cc"
          stroke-width="1.25"
          stroke-linejoin="round"
        />
        <rect x="11" y="25" width="5" height="14" rx="2" fill="#f5d07a" />
      </svg>
    );
  }
  if (id === 'stasis') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#1e4d70" />
            <stop offset="100%" stop-color="#0b1521" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ecfbff" />
            <stop offset="55%" stop-color="#76d8ff" />
            <stop offset="100%" stop-color="#287bb5" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <polygon
          points="32,10 50,21 50,43 32,54 14,43 14,21"
          fill="none"
          stroke="#8ce0ff"
          stroke-width="1.5"
          stroke-opacity="0.55"
        />
        <path
          d="M21 16H43L35 32L43 48H21L29 32Z"
          fill={`url(#${fgId})`}
          stroke="#eefbff"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="32" r="3" fill="#ffffff" />
      </svg>
    );
  }
  if (id === 'tremor') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="52%" r="60%">
            <stop offset="0%" stop-color="#61371a" />
            <stop offset="100%" stop-color="#18100c" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffe09e" />
            <stop offset="55%" stop-color="#e87c32" />
            <stop offset="100%" stop-color="#9e3e19" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M10 43L23 23L31 35L42 18L54 43Z"
          fill="#695c52"
          stroke="#c9b49a"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
        <path
          d="M32 14L27 29L35 33L28 52L41 32L33 27Z"
          fill={`url(#${fgId})`}
          stroke="#fff0c4"
          stroke-width="1.15"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (id === 'lightstep') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#1c5666" />
            <stop offset="100%" stop-color="#0b171f" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stop-color="#48c4c9" />
            <stop offset="60%" stop-color="#a8f5ff" />
            <stop offset="100%" stop-color="#ffffff" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M14 44C18 28 31 15 51 14C46 28 37 36 22 41L14 44Z"
          fill={`url(#${fgId})`}
          stroke="#e8fdff"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
        <path
          d="M17 50L25 42L33 50M33 48L41 40L49 48"
          fill="none"
          stroke="#98f0ff"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (id === 'veil') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#3e2466" />
            <stop offset="100%" stop-color="#100a1c" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#efe0ff" />
            <stop offset="55%" stop-color="#a772e8" />
            <stop offset="100%" stop-color="#4d2685" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M11 32C18 20 26 16 32 16C38 16 46 20 53 32C46 44 38 48 32 48C26 48 18 44 11 32Z"
          fill={`url(#${fgId})`}
          fill-opacity="0.38"
          stroke="#d7b3ff"
          stroke-width="1.6"
        />
        <path
          d="M37 21C29 22 24 27 24 33C24 39 29 43 37 43C31 41 29 37 29 33C29 28 31 24 37 21Z"
          fill={`url(#${fgId})`}
          stroke="#f6ebff"
          stroke-width="1.15"
        />
        <circle cx="40" cy="31" r="2.2" fill="#f3e6ff" />
      </svg>
    );
  }
  if (id === 'gust') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#224e5e" />
            <stop offset="100%" stop-color="#0b171d" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#76d8e8" />
            <stop offset="65%" stop-color="#d4faff" />
            <stop offset="100%" stop-color="#ffffff" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M12 24H39C44 24 47 21 47 17C47 14 44 12 41 12C38 12 36 14 36 17"
          fill="none"
          stroke={`url(#${fgId})`}
          stroke-width="3.2"
          stroke-linecap="round"
        />
        <path
          d="M10 34H46C51 34 54 31 54 27C54 24 51 22 48 22"
          fill="none"
          stroke={`url(#${fgId})`}
          stroke-width="3.2"
          stroke-linecap="round"
        />
        <path
          d="M16 44H38C42 44 45 47 45 50C45 52 43 54 40 54"
          fill="none"
          stroke={`url(#${fgId})`}
          stroke-width="2.8"
          stroke-linecap="round"
        />
      </svg>
    );
  }
  if (id === 'mend') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#1c5659" />
            <stop offset="100%" stop-color="#0a181c" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e3fff7" />
            <stop offset="55%" stop-color="#69e8d3" />
            <stop offset="100%" stop-color="#228c8c" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M17 44L22 25L32 15L42 25L47 44Z"
          fill="none"
          stroke="#7ff2de"
          stroke-width="2"
          stroke-linejoin="round"
        />
        <path
          d="M29 24H35V31H42V37H35V44H29V37H22V31H29Z"
          fill={`url(#${fgId})`}
          stroke="#f2fffc"
          stroke-width="1.15"
        />
      </svg>
    );
  }
  if (id === 'ward') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#224570" />
            <stop offset="100%" stop-color="#0b1424" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff4c4" />
            <stop offset="52%" stop-color="#76d2ff" />
            <stop offset="100%" stop-color="#2d72c9" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <path
          d="M32 10L49 17V32C49 43 41 51 32 55C23 51 15 43 15 32V17Z"
          fill={`url(#${fgId})`}
          fill-opacity="0.34"
          stroke="#f4cd78"
          stroke-width="2"
          stroke-linejoin="round"
        />
        <polygon
          points="32,19 42,25 42,37 32,43 22,37 22,25"
          fill={`url(#${fgId})`}
          stroke="#eefbff"
          stroke-width="1.2"
        />
      </svg>
    );
  }
  if (id === 'thunderclap') {
    return (
      <svg class="hero-crest" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="44%" r="60%">
            <stop offset="0%" stop-color="#4e3070" />
            <stop offset="100%" stop-color="#130b21" />
          </radialGradient>
          <linearGradient id={fgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff8cc" />
            <stop offset="55%" stop-color="#ffd15c" />
            <stop offset="100%" stop-color="#b47bf0" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="10" fill={`url(#${bgId})`} />
        <circle
          cx="32"
          cy="34"
          r="20"
          fill="none"
          stroke="#c99bff"
          stroke-width="1.5"
          stroke-dasharray="5 3"
          stroke-opacity="0.7"
        />
        <path
          d="M35 10L20 33H31L26 54L45 29H34Z"
          fill={`url(#${fgId})`}
          stroke="#fff9de"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  return null;
}

const HERO_CREST_IDS: ReadonlySet<string> = new Set([
  'vessaKirin',
  'isoldeWren',
  'solMaren',
  'bastionTower',
  'starstrike',
  'mendingLight',
  'battleHymn',
  'stasis',
  'tremor',
  'lightstep',
  'veil',
  'gust',
  'mend',
  'ward',
  'thunderclap',
]);

function hasHeroCrest(id: string): boolean {
  return HERO_CREST_IDS.has(id);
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
