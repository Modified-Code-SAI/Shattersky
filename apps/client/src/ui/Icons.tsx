/**
 * Unified bespoke SVG icon library (`currentColor`, zero OS emojis).
 *
 * Includes 16×16 resource/role/seat glyphs plus a 24×24 stroke-consistent
 * Sunlit Sky-Atlas UI icon set (`stroke-width: 1.75`, `round` caps/joins).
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

function UiIcon({
  children,
  className,
  label,
}: {
  children: ComponentChildren;
  className?: string;
  label?: string;
}) {
  return (
    <svg
      class={className === undefined ? 'ui-svg' : `ui-svg ${className}`}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      role={label === undefined ? 'presentation' : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? 'true' : undefined}
      focusable="false"
    >
      {children}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 24×24 Sunlit Sky-Atlas UI Icons (Zero-Emoji Law)
// ---------------------------------------------------------------------------

/** Optically centroid-shifted play triangle (+1.2px right). */
export function PlayIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M7.2 4.8L19.2 12L7.2 19.2Z" fill="currentColor" stroke="none" />
    </UiIcon>
  );
}

export function MapIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M3 6.5L9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </UiIcon>
  );
}

export function MultiplayerIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4.5 19.5L14 10M10.5 6.5L19.5 4.5L17.5 13.5L10.5 6.5Z" />
      <path d="M19.5 19.5L14.2 14.2M9.8 9.8L4.5 4.5L10.5 6.5" />
      <path d="M3.5 16.5L7.5 20.5M20.5 16.5L16.5 20.5" />
    </UiIcon>
  );
}

export function CitadelIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4 20h16M5.5 20V10h13v10" />
      <path d="M4.5 10V5.5h3V8h3V5.5h3V8h3V5.5h3V10" />
      <path d="M10 20v-4.5a2 2 0 0 1 4 0V20" />
    </UiIcon>
  );
}

export function ArmoryIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M12 3l7 3v5.5c0 4.4-3 7.6-7 9.5-4-1.9-7-5.1-7-9.5V6l7-3Z" />
      <path d="M12 7v8M8.5 11h7" />
    </UiIcon>
  );
}

export function VaultIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <rect x="3.5" y="7" width="17" height="12" rx="2" />
      <path d="M3.5 12h17M10 12v2.5h4V12M6.5 7V5.5A1.5 1.5 0 0 1 8 4h8a1.5 1.5 0 0 1 1.5 1.5V7" />
    </UiIcon>
  );
}

export function CodexIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
      <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
    </UiIcon>
  );
}

export function SettingsIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
    </UiIcon>
  );
}

export function ProfileIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="8.2" r="3.7" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </UiIcon>
  );
}

export function HelpIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.2a2.6 2.6 0 1 1 3.9 2.3c-.9.5-1.4 1.1-1.4 2.1" />
      <circle cx="12" cy="17.2" r="0.7" fill="currentColor" stroke="none" />
    </UiIcon>
  );
}

export function PowerBoltIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M13 2.5L5.5 13h6l-1 8.5L18.5 11h-6l.5-8.5Z" fill="currentColor" stroke="none" />
    </UiIcon>
  );
}

export function CrownSunIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4 17l2-9 6 4 6-4 2 9H4Z" fill="currentColor" stroke="none" />
      <circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none" />
    </UiIcon>
  );
}

export function DustSparkIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path
        d="M12 2.5l2.4 6.6L21 11.5l-6.6 2.4L12 20.5l-2.4-6.6L3 11.5l6.6-2.4L12 2.5Z"
        fill="currentColor"
        stroke="none"
      />
    </UiIcon>
  );
}

export function KeyIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="8" cy="12" r="4" />
      <path d="M12 12h9M17.5 12v3M20.5 12v2.2" />
    </UiIcon>
  );
}

export function StarBadgeIcon({
  filled = true,
  className,
}: {
  filled?: boolean;
  className?: string;
}) {
  return (
    <UiIcon className={className}>
      <path
        d="M12 3.2l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6-4.3-4.2 6-.9L12 3.2Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </UiIcon>
  );
}

export function TrophyIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4.5a2 2 0 0 0 0 4H7M17 6h2.5a2 2 0 0 1 0 4H17M12 14v5M8.5 19h7" />
    </UiIcon>
  );
}

export function CheckIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </UiIcon>
  );
}

export function LockIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <rect x="5" y="11" width="14" height="9.5" rx="2" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </UiIcon>
  );
}

export function UpgradeIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5M6 19h12" />
    </UiIcon>
  );
}

export function RotateIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4" />
      <path d="M20 4.5v5h-5" />
    </UiIcon>
  );
}

export function RemoveIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M5 7h14M9 7V4.5h6V7M7.5 7l.8 12.5h7.4L16.5 7" />
    </UiIcon>
  );
}

export function RearmIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4" />
      <circle cx="12" cy="12" r="4.5" />
    </UiIcon>
  );
}

export function CancelIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </UiIcon>
  );
}

export function TargetIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </UiIcon>
  );
}

export function FollowCamIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <rect x="3.5" y="7" width="12.5" height="10" rx="2" />
      <path d="M16 10l4.5-2.5v9L16 14" />
    </UiIcon>
  );
}

export function CoachIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5l3.5 4.5-3.5 4.5L8.5 12 12 7.5Z" />
    </UiIcon>
  );
}

export function AudioWaveIcon({
  muted = false,
  className,
}: {
  muted?: boolean;
  className?: string;
}) {
  return (
    <UiIcon className={className}>
      <path d="M4 9.2h3.5L12 5.2v13.6l-4.5-4H4V9.2Z" fill="currentColor" stroke="none" />
      {muted ? (
        <path d="M15.5 9l5 6M20.5 9l-5 6" />
      ) : (
        <>
          <path d="M15.6 9.2a4 4 0 0 1 0 5.6" />
          <path d="M18.3 6.8a7.4 7.4 0 0 1 0 10.4" />
        </>
      )}
    </UiIcon>
  );
}

export function MenuLinesIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </UiIcon>
  );
}

export function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M9 6l6 6-6 6" />
    </UiIcon>
  );
}

export function ClockIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </UiIcon>
  );
}

export function WarningIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M12 3.5L21 19.5H3L12 3.5Z" />
      <path d="M12 9.5v4.5M12 16.8v.4" />
    </UiIcon>
  );
}

export function ModeSwitchIcon({ className }: { className?: string }) {
  return (
    <UiIcon className={className}>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </UiIcon>
  );
}

// ---------------------------------------------------------------------------
// 16×16 Resource, Sigil, Seat & Troop Role Icons
// ---------------------------------------------------------------------------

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

const SEAT_SHAPES: readonly ComponentChildren[] = [
  <path d="M8 1.5 14.5 8 8 14.5 1.5 8z" />,
  <path d="M8 2 14.5 13.5h-13z" />,
  <circle cx="8" cy="8" r="6" />,
  <path d="M2.5 2.5h11v11h-11z" />,
];

/**
 * A seat's emblem. Each seat has a colour and a shape of its own, so the two
 * never have to be told apart by colour alone.
 */
export function SeatEmblem({ seat }: { seat: number }) {
  return (
    <svg
      class={`emblem seat-${seat % 4}`}
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden="true"
    >
      {SEAT_SHAPES[seat % 4]}
    </svg>
  );
}

const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

const ROLE_SHAPES: Record<RoleSign, ComponentChildren> = {
  swarm: (
    <>
      <circle cx="8" cy="4.4" r="2.5" />
      <circle cx="4.1" cy="11" r="2.5" />
      <circle cx="11.9" cy="11" r="2.5" />
    </>
  ),
  blade: (
    <>
      <path d="M14.6 1.4 13.9 5.2 7.5 11.1 4.9 8.5 10.8 2.1z" />
      <path d="M3 7.1 8.9 13" {...LINE} stroke-width="1.7" />
      <path d="M4.6 11.4 2.3 13.7" {...LINE} stroke-width="2.2" />
    </>
  ),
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
  blast: (
    <path d="M8 1.1 9.1 5.2 12.9 3.1 10.8 6.9 14.9 8 10.8 9.1 12.9 12.9 9.1 10.8 8 14.9 6.9 10.8 3.1 12.9 5.2 9.1 1.1 8 5.2 6.9 3.1 3.1 6.9 5.2z" />
  ),
  bulwark: (
    <>
      <path d="M8 1 13.6 3v4.6c0 3.2-2.2 5.7-5.6 7.2C4.6 13.3 2.4 10.8 2.4 7.6V3z" />
      <path d="M8 3.4v9.4M4.6 6.8h6.8" fill="none" stroke="var(--icon-cut)" stroke-width="1.2" />
    </>
  ),
  giant: <path d="M.8 14.2 5.9 3 8.5 7.8 10.3 5.2 15.2 14.2z" />,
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
  leaper: (
    <>
      <path d="M6.3 9.4h3.4v5.2H6.3z" />
      <path d="M1.8 12.6C2.2 5.4 9.6 2.6 12.6 8.4" {...LINE} stroke-width="1.7" />
      <path d="M15.2 6.6 14.4 11.4 10.2 9z" />
    </>
  ),
  phaser: (
    <>
      <path d="M6.3 1.8h3.4v12.4H6.3z" />
      <path d="M.9 8h4M11 8h1.4" {...LINE} stroke-width="1.7" stroke-dasharray="1.6 2" />
      <path d="M7.2 8h1.6" fill="none" stroke="var(--icon-cut)" stroke-width="1.7" />
      <path d="M15.6 8 12 5.4v5.2z" />
    </>
  ),
  looter: (
    <>
      <path d="M5.6 1.5 8 2.7l2.4-1.2-1 3.1H6.6z" />
      <path d="M5.3 5.6C2.6 7.6 1.7 10.3 2.5 12.5c.6 1.6 2.1 2.2 5.5 2.2s4.9-.6 5.5-2.2c.8-2.2-.1-4.9-2.8-6.9z" />
    </>
  ),
  carrier: (
    <>
      <path d="M2.2 4.6v8.6h11.6V4.6" {...LINE} stroke-width="1.8" />
      <circle cx="5.9" cy="8.9" r="1.8" />
      <circle cx="10.1" cy="8.9" r="1.8" />
    </>
  ),
  flyer: (
    <path d="M8 8.6C6.4 5 3.6 3.4.6 4.2c2.4.7 3.6 2.2 4.4 4.6.7 2 1.7 3.2 3 3.6 1.3-.4 2.3-1.6 3-3.6.8-2.4 2-3.9 4.4-4.6C12.4 3.4 9.6 5 8 8.6z" />
  ),
  mender: <path d="M6.2 1.8h3.6v4.4h4.4v3.6H9.8v4.4H6.2V9.8H1.8V6.2h4.4z" />,
  breath: (
    <>
      <path d="M1.4 8 14.6 2.2v11.6z" />
      <path
        d="M7 8h5.6M8.4 6l4.2-1.5M8.4 10l4.2 1.5"
        fill="none"
        stroke="var(--icon-cut)"
        stroke-width="1.1"
      />
    </>
  ),
};

export function RoleSignIcon({ sign }: { sign: RoleSign }) {
  return <Icon>{ROLE_SHAPES[sign]}</Icon>;
}
