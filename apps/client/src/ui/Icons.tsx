/**
 * The interface's small pictures, drawn here in code so that there are no
 * image files to load or to license. All of them are our own simple shapes.
 * They take their colour from the text around them.
 */
import type { ComponentChildren } from 'preact';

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
