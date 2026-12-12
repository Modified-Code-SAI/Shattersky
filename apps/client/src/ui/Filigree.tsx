/**
 * Ornate obsidian-and-brass inline SVG filigree and engraved crest dividers (F21).
 *
 * Every decorative SVG carries `aria-hidden="true"`, `focusable="false"`,
 * `pointer-events: none`, Preact kebab-case SVG attributes, and unique `useId()`
 * gradient identifiers so multiple panels/modals never collide in the DOM.
 */
import { useId } from 'preact/hooks';

export type FiligreeVariant = 'panel' | 'modal' | 'ceremony' | 'showcase';

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

/** Four gilded scrollwork corner brackets framing a panel, modal, or ceremony card. */
export function CornerFiligree({ variant = 'panel' }: { variant?: FiligreeVariant }) {
  const uid = useId();
  const gradId = `filigree-gold-${uid}`;
  return (
    <span class={`filigree-corners filigree-${variant}`} aria-hidden="true">
      {CORNERS.map((pos) => (
        <svg
          key={pos}
          class={`filigree-corner filigree-${pos}`}
          viewBox="0 0 36 36"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id={`${gradId}-${pos}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#fff0be" stop-opacity="0.92" />
              <stop offset="52%" stop-color="#d8a245" stop-opacity="0.78" />
              <stop offset="100%" stop-color="#8b6220" stop-opacity="0.32" />
            </linearGradient>
          </defs>
          <path
            d="M2 28V7.5C2 4.5 4.5 2 7.5 2H28"
            fill="none"
            stroke={`url(#${gradId}-${pos})`}
            stroke-width="1.45"
            stroke-linecap="round"
          />
          <path
            d="M5.5 21V9.5C5.5 7.3 7.3 5.5 9.5 5.5H21"
            fill="none"
            stroke={`url(#${gradId}-${pos})`}
            stroke-width="0.9"
            stroke-opacity="0.65"
            stroke-linecap="round"
          />
          <path d="M6.5 6.5L10.5 6.5L6.5 10.5Z" fill="#f4cd78" fill-opacity="0.85" />
          <circle cx="15" cy="5.5" r="1.15" fill="#f4cd78" fill-opacity="0.7" />
          <circle cx="5.5" cy="15" r="1.15" fill="#f4cd78" fill-opacity="0.7" />
        </svg>
      ))}
    </span>
  );
}

/** Engraved gilded brass divider emblem for headers, ceremonies, and victory seals. */
export function BrassCrest({ className }: { className?: string }) {
  const uid = useId();
  const gradId = `brass-crest-${uid}`;
  const cls = className === undefined ? 'brass-crest' : `brass-crest ${className}`;
  return (
    <div class={cls} aria-hidden="true">
      <svg viewBox="0 0 220 18" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#cf9b3e" stop-opacity="0" />
            <stop offset="30%" stop-color="#d8a245" stop-opacity="0.7" />
            <stop offset="50%" stop-color="#fff0be" stop-opacity="0.96" />
            <stop offset="70%" stop-color="#d8a245" stop-opacity="0.7" />
            <stop offset="100%" stop-color="#cf9b3e" stop-opacity="0" />
          </linearGradient>
        </defs>
        <line
          x1="8"
          y1="9"
          x2="94"
          y2="9"
          stroke={`url(#${gradId})`}
          stroke-width="1.1"
          stroke-linecap="round"
        />
        <line
          x1="126"
          y1="9"
          x2="212"
          y2="9"
          stroke={`url(#${gradId})`}
          stroke-width="1.1"
          stroke-linecap="round"
        />
        <path
          d="M110 2L117 9L110 16L103 9Z"
          fill="#f4cd78"
          fill-opacity="0.9"
          stroke="#fff4d2"
          stroke-width="0.8"
        />
        <path
          d="M97 9L101 6.5L101 11.5Z M123 9L119 6.5L119 11.5Z"
          fill="#d8a245"
          fill-opacity="0.85"
        />
      </svg>
    </div>
  );
}
