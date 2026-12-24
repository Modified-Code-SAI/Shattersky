/**
 * Pure helpers for driving the sky's time-of-day lighting curve from match
 * progress and computing the coarse game-shell state attribute.
 */
import type { WorldView } from '@shattersky/protocol';
import type { Panel, Screen } from '../ui/model.ts';
import type { Scenario } from './scenarios.ts';

export type ShellState = 'title' | 'playing' | 'paused' | 'gameover';

export type CitadelSkyMood = 'dawn' | 'noon' | 'dusk' | 'starfall';

export const CITADEL_SKY_MOODS: readonly {
  readonly id: CitadelSkyMood;
  readonly label: string;
  readonly dayTime: number;
}[] = [
  { id: 'dawn', label: 'Dawn', dayTime: 0.04 },
  { id: 'noon', label: 'Noon', dayTime: 0.2 },
  { id: 'dusk', label: 'Dusk', dayTime: 0.79 },
  { id: 'starfall', label: 'Starfall', dayTime: 0.97 },
];

const MOOD_TIME: Readonly<Record<CitadelSkyMood, number>> = {
  dawn: 0.04,
  noon: 0.2,
  dusk: 0.79,
  starfall: 0.97,
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * clamp01(t);
}

/**
 * Target sun/sky position (`0..1`) along Highmeadow's lighting keys:
 * morning for Founding, golden afternoon for Open War, meteor dusk for Starfall.
 */
export function targetDayTime(
  world: WorldView,
  screen: Screen,
  scenarioKind: Scenario['kind'],
  citadelMood: CitadelSkyMood = 'noon',
): number {
  if (screen === 'menu') return 0.38;
  if (scenarioKind === 'builder') return MOOD_TIME[citadelMood] ?? 0.2;
  if (scenarioKind === 'provingGround' || scenarioKind === 'ownRaid') return 0.64;

  const { phase, matchEndsTick } = world.match;
  if (phase === 'ended') return 0.94;
  if (matchEndsTick === null || matchEndsTick <= 0) {
    return phase === 'starfall' ? 0.88 : phase === 'openWar' ? 0.52 : 0.16;
  }

  const progress = clamp01(world.tick / matchEndsTick);
  if (phase === 'founding') {
    // Founding spans roughly the first fifth of a match: crisp morning sunlight.
    return lerp(0.06, 0.26, progress / 0.22);
  }
  if (phase === 'openWar') {
    // Open War climbs through warm golden afternoon toward late amber sun.
    return lerp(0.28, 0.78, (progress - 0.18) / 0.64);
  }
  // Starfall: dramatic amber-violet twilight as the match races to its finale.
  return lerp(0.8, 0.98, (progress - 0.8) / 0.2);
}

/** Smoothly eases `current` toward `target` over `seconds`. */
export function stepDayTime(current: number, target: number, seconds: number): number {
  if (seconds <= 0) return current;
  const alpha = 1 - Math.exp(-1.35 * seconds);
  const next = current + (target - current) * alpha;
  return Math.abs(target - next) < 0.0005 ? target : next;
}

/** Coarse top-level shell state exposed on `document.body.dataset.state`. */
export function shellStateOf(
  screen: Screen,
  panel: Panel | null,
  world: WorldView,
  raidEnded: boolean,
): ShellState {
  if (screen === 'menu') return 'title';
  if (world.match.phase === 'ended' || raidEnded) return 'gameover';
  if (panel !== null) return 'paused';
  return 'playing';
}
