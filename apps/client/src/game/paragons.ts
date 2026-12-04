/**
 * The four playable Paragon heroes of Shattersky and seat assignment helpers
 * so every local match puts the player's chosen champion in command while
 * assigning distinct rival and partner Paragons to other seats.
 */

export const PARAGON_IDS = ['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const;

export type ParagonId = (typeof PARAGON_IDS)[number];

export const DEFAULT_PARAGON: ParagonId = 'orrinVale';

/** Accent theme metadata used by the UI selector, hero crests, and Codex. */
export interface ParagonTheme {
  readonly id: ParagonId;
  readonly shortName: string;
  readonly accent: string;
  readonly accentGlow: string;
  readonly roleTag: string;
}

export const PARAGON_THEMES: Readonly<Record<ParagonId, ParagonTheme>> = {
  orrinVale: {
    id: 'orrinVale',
    shortName: 'Orrin',
    accent: '#d89b44',
    accentGlow: 'rgba(216, 155, 68, 0.34)',
    roleTag: 'Titan Bruiser',
  },
  vessaKirin: {
    id: 'vessaKirin',
    shortName: 'Vessa',
    accent: '#49c8e8',
    accentGlow: 'rgba(73, 200, 232, 0.34)',
    roleTag: 'Storm Speedster',
  },
  isoldeWren: {
    id: 'isoldeWren',
    shortName: 'Isolde',
    accent: '#b47bf0',
    accentGlow: 'rgba(180, 123, 240, 0.34)',
    roleTag: 'Gravity Mage',
  },
  solMaren: {
    id: 'solMaren',
    shortName: 'Sol',
    accent: '#f2ca63',
    accentGlow: 'rgba(242, 202, 99, 0.36)',
    roleTag: 'Light Guardian',
  },
};

export function isParagonId(value: unknown): value is ParagonId {
  return typeof value === 'string' && (PARAGON_IDS as readonly string[]).includes(value);
}

/**
 * Picks a Paragon for every seat in a match. Seat 0 receives `chosen`, and
 * remaining seats cycle through the other Paragons so rivals and partners
 * showcase distinct heroes and abilities.
 */
export function paragonsForMatch(chosen: ParagonId, seats: number): ParagonId[] {
  if (seats <= 0) return [];
  const others = PARAGON_IDS.filter((id) => id !== chosen);
  const result: ParagonId[] = [chosen];
  for (let i = 1; i < seats; i++) {
    const rival = others[(i - 1) % others.length];
    result.push(rival ?? DEFAULT_PARAGON);
  }
  return result;
}
