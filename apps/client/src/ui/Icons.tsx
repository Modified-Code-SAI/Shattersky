/**
 * The interface's small pictures, drawn here in code so that there are no
 * image files to load or to license. All of them are our own simple shapes.
 * They take their colour from the text around them.
 */
import type { ComponentChildren } from 'preact';
import type { RoleSign } from './signs.ts';

function Icon({ children, label }: { children: ComponentChildren; label?: string }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      fill="currentColor"
      role={label === undefined ? 'presentation' : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? 'true' : undefined}
    >
      {children}
    </svg>
  );
}

/** A cut block of stone. */
export function SkystoneIcon() {
  return (
    <Icon>
      <path d="M3 6.2 6.4 2.5h4.4L13.5 6l-1.2 6.2-4.1 1.5-4-1.8z" />
      <path d="M6.4 2.5 8 7l5.5-1M8 7l.2 6.7M8 7 3 6.2" fill="none" stroke="var(--icon-cut)" />
    </Icon>
  );
}

/** A drop of liquid light. */
export function AetherIcon() {
  return (
    <Icon>
      <path d="M8 1.5c2.6 3.3 4.2 5.4 4.2 7.6a4.2 4.2 0 0 1-8.4 0C3.8 6.9 5.4 4.8 8 1.5z" />
      <path d="M6.2 9.3a1.9 1.9 0 0 0 1.5 2.2" fill="none" stroke="var(--icon-cut)" />
    </Icon>
  );
}

/** A splinter of the fallen star. */
export function StarshardIcon() {
  return (
    <Icon>
      <path d="M8 .8 9.7 6.3 15.2 8 9.7 9.7 8 15.2 6.3 9.7.8 8 6.3 6.3z" />
    </Icon>
  );
}

/** A pennant: Renown, the match score. */
export function RenownIcon() {
  return (
    <Icon>
      <path d="M3 1.5h1.4v13H3z" />
      <path d="M5.2 2.2h8.3l-2.3 3 2.3 3H5.2z" />
    </Icon>
  );
}

/** A shield: the army. */
export function ArmyIcon() {
  return (
    <Icon>
      <path d="M8 1 13 3v4.6c0 3.1-2 5.4-5 6.9-3-1.5-5-3.8-5-6.9V3z" />
    </Icon>
  );
}

/** A small flame with a spark beside it: a builder Wisp. */
export function WispIcon() {
  return (
    <Icon>
      <path d="M7.5 1.2c2.8 2.6 4.3 4.8 4.3 7.2a4.3 4.3 0 0 1-8.6 0c0-1.5.7-2.8 1.9-4 .2 1 .7 1.8 1.4 2.2-.3-1.9 0-3.7 1-5.4z" />
      <path d="M13.3 1.6l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z" />
    </Icon>
  );
}

/** One of the three marks a raid can earn. */
export function SigilIcon({ earned }: { earned: boolean }) {
  return (
    <svg
      class={earned ? 'sigil earned' : 'sigil'}
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      aria-hidden="true"
    >
      <path d="M8 .8 15.2 8 8 15.2.8 8z" fill="currentColor" />
      <path d="M8 4.3 11.7 8 8 11.7 4.3 8z" fill="var(--icon-cut)" />
    </svg>
  );
}

/**
 * A seat's emblem. Each seat has a colour and a shape of its own, so the two
 * never have to be told apart by colour alone.
 */
export function SeatEmblem({ seat }: { seat: number }) {
  const shapes = [
    <path d="M8 1.5 14.5 8 8 14.5 1.5 8z" />,
    <path d="M8 2 14.5 13.5h-13z" />,
    <circle cx="8" cy="8" r="6" />,
    <path d="M2.5 2.5h11v11h-11z" />,
  ];
  return (
    <svg
      class={`emblem seat-${seat % 4}`}
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden="true"
    >
      {shapes[seat % 4]}
    </svg>
  );
}

/** A line drawn in the colour of the text around it. */
const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

/** What a troop does, as a shape. See `signOf` in signs.ts. */
const ROLE_SHAPES: Record<RoleSign, ComponentChildren> = {
  // Three heads close together.
  swarm: (
    <>
      <circle cx="8" cy="4.4" r="2.5" />
      <circle cx="4.1" cy="11" r="2.5" />
      <circle cx="11.9" cy="11" r="2.5" />
    </>
  ),
  // A sword.
  blade: (
    <>
      <path d="M14.6 1.4 13.9 5.2 7.5 11.1 4.9 8.5 10.8 2.1z" />
      <path d="M3 7.1 8.9 13" {...LINE} stroke-width="1.7" />
      <path d="M4.6 11.4 2.3 13.7" {...LINE} stroke-width="2.2" />
    </>
  ),
  // An arrow in flight.
  shot: (
    <>
      <path d="M14.8 1.2 14.2 7 9 1.8z" />
      <path d="M11.4 4.6 3.2 12.8" {...LINE} stroke-width="1.7" />
      <path
        d="M5.4 13.6 2.4 13.6 2.4 10.6M7.6 11.4 4.6 11.4 4.6 8.4"
        {...LINE}
        stroke-width="1.3"
      />
    </>
  ),
  // A shield.
  bulwark: (
    <>
      <path d="M8 1 13.6 3v4.6c0 3.2-2.2 5.7-5.6 7.2C4.6 13.3 2.4 10.8 2.4 7.6V3z" />
      <path d="M8 3.4v9.4M4.6 6.8h6.8" fill="none" stroke="var(--icon-cut)" stroke-width="1.2" />
    </>
  ),
  // A wall split from the top.
  breaker: (
    <>
      <path d="M1.2 4.6h4.6l1.5 3.6 1.5-2.2 1 2.4 1.2-3.8h3.8v9.8H1.2z" />
      <path
        d="M1.2 9.6h13.6M5 9.6v4.8M11 9.6v4.8M8 8.6v1"
        fill="none"
        stroke="var(--icon-cut)"
        stroke-width="1.1"
      />
    </>
  ),
  // An arc over a wall.
  leaper: (
    <>
      <path d="M6.3 9.4h3.4v5.2H6.3z" />
      <path d="M1.8 12.6C2.2 5.4 9.6 2.6 12.6 8.4" {...LINE} stroke-width="1.7" />
      <path d="M15.2 6.6 14.4 11.4 10.2 9z" />
    </>
  ),
  // A dotted path straight through a wall.
  phaser: (
    <>
      <path d="M6.3 1.8h3.4v12.4H6.3z" />
      <path d="M.9 8h4M11 8h1.4" {...LINE} stroke-width="1.7" stroke-dasharray="1.6 2" />
      <path d="M7.2 8h1.6" fill="none" stroke="var(--icon-cut)" stroke-width="1.7" />
      <path d="M15.6 8 12 5.4v5.2z" />
    </>
  ),
  // Two heads in an open box.
  carrier: (
    <>
      <path d="M2.2 4.6v8.6h11.6V4.6" {...LINE} stroke-width="1.8" />
      <circle cx="5.9" cy="8.9" r="1.8" />
      <circle cx="10.1" cy="8.9" r="1.8" />
    </>
  ),
  // Two wings.
  flyer: (
    <path d="M8 8.6C6.4 5 3.6 3.4.6 4.2c2.4.7 3.6 2.2 4.4 4.6.7 2 1.7 3.2 3 3.6 1.3-.4 2.3-1.6 3-3.6.8-2.4 2-3.9 4.4-4.6C12.4 3.4 9.6 5 8 8.6z" />
  ),
  // A cross.
  mender: <path d="M6.2 1.8h3.6v4.4h4.4v3.6H9.8v4.4H6.2V9.8H1.8V6.2h4.4z" />,
  // A tied sack.
  looter: (
    <>
      <path d="M5.2 1.4h5.6L9.7 4.4c2.9 1.1 4.5 3.4 4.5 6 0 2.7-2.3 4.2-6.2 4.2s-6.2-1.5-6.2-4.2c0-2.6 1.6-4.9 4.5-6z" />
      <path d="M5.7 4.6h4.6" fill="none" stroke="var(--icon-cut)" stroke-width="1.2" />
      <path d="M8 7.2 10 9.6 8 12 6 9.6z" fill="var(--icon-cut)" />
    </>
  ),
  // A burst with eight points.
  burst: (
    <path d="M8 .6 9.5 4.4 13.2 2.8 11.6 6.5 15.4 8 11.6 9.5 13.2 13.2 9.5 11.6 8 15.4 6.5 11.6 2.8 13.2 4.4 9.5.6 8 4.4 6.5 2.8 2.8 6.5 4.4z" />
  ),
  // One figure towering over another.
  giant: (
    <>
      <circle cx="6.2" cy="3.4" r="2.5" />
      <path d="M1.2 14.6V10c0-2 1.6-3.4 3.4-3.4h3.2c1.8 0 3.4 1.4 3.4 3.4v4.6z" />
      <circle cx="13.6" cy="10.4" r="1.2" />
      <path d="M12.2 14.6v-1.4c0-.8.6-1.3 1.4-1.3s1.4.5 1.4 1.3v1.4z" />
    </>
  ),
};

/** The sign of what a troop does. */
export function RoleSignIcon({ sign }: { sign: RoleSign }) {
  return <Icon>{ROLE_SHAPES[sign]}</Icon>;
}
