/**
 * The replay of a raid, watched after the match: which raid of a match was
 * the best, and what the replay's panel shows while it plays.
 *
 * Plain data over the readable state. The playing itself is the game's: it
 * runs the match again from its start with the commands it was given, which
 * comes out the same on every machine.
 */
import type {
  RaidEndReason,
  RaidPhase,
  RaidView,
  ResourcesView,
  Sigil,
  WorldView,
} from '@shattersky/protocol';
import { secondsUntil } from './economy.ts';
import { capital } from './format.ts';
import { seatName, type SeatNames } from './names.ts';

/** A Warden as a line of text names them: by seat, as "you", or as "your partner". */
export interface SeatName {
  readonly seat: number;
  readonly local: boolean;
  /** True for a Warden on the team of the one who reads the line. */
  readonly partner: boolean;
}

/** Who flew a raid and whose stronghold it hit. */
export interface RaidSides {
  /** One Warden, or two partners. */
  readonly attackers: readonly SeatName[];
  readonly defender: SeatName;
}

/** The best raid of a finished match, as the scoreboard offers it. */
export interface BestRaidModel extends RaidSides {
  readonly raid: number;
  readonly sigils: number;
  readonly destroyed: number;
  readonly destructible: number;
}

/** What the panel of a replay shows. */
export interface ReplayModel extends RaidSides {
  readonly phase: RaidPhase;
  /** Seconds left of the scout or of the assault. Zero once the raid is over. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly sigils: readonly Sigil[];
  readonly endReason: RaidEndReason | null;
  readonly loot: ResourcesView;
  /** The watcher has stopped the replay. */
  readonly paused: boolean;
  /** How many times faster than the match it plays. */
  readonly speed: ReplaySpeed;
  /** Current tick for timeline scrubbing. */
  readonly currentTick?: number;
  /** Starting tick of the replay window. */
  readonly startTick?: number;
  /** Final tick of the recorded match. */
  readonly endTick?: number;
}

/** The speeds a replay can play at, in the order its button goes through them. */
export const REPLAY_SPEEDS = [1, 2, 4] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

/** The speed after this one. The last is followed by the first. */
export function nextReplaySpeed(speed: ReplaySpeed): ReplaySpeed {
  const at = REPLAY_SPEEDS.indexOf(speed);
  return REPLAY_SPEEDS[(at + 1) % REPLAY_SPEEDS.length] ?? 1;
}

function lootOf(raid: RaidView): number {
  return raid.loot.skystone + raid.loot.aether + raid.loot.starshards;
}

/**
 * The best raid of a match: the one that earned the most Sigils. Between two
 * that earned the same, the one that brought down more buildings, then the one
 * that took more loot, then the earlier one. Only a raid that is over counts.
 * Null when there is none.
 */
export function bestRaidOf(world: WorldView): RaidView | null {
  let best: RaidView | null = null;
  for (const raid of world.raids) {
    if (raid.phase !== 'ended') continue;
    if (best === null) {
      best = raid;
      continue;
    }
    const gained =
      raid.sigils.length - best.sigils.length ||
      raid.destroyed - best.destroyed ||
      lootOf(raid) - lootOf(best);
    if (gained > 0) best = raid;
  }
  return best;
}

function sidesOf(world: WorldView, raid: RaidView, local: number): RaidSides {
  const team = world.players[local]?.team;
  const named = (seat: number): SeatName => ({
    seat,
    local: seat === local,
    partner: seat !== local && team !== undefined && world.players[seat]?.team === team,
  });
  return { attackers: raid.attackers.map(named), defender: named(raid.defender) };
}

/** The best raid of a match as the scoreboard offers it to the seat that asks. */
export function bestRaidModelOf(world: WorldView, local: number): BestRaidModel | null {
  const raid = bestRaidOf(world);
  if (raid === null) return null;
  return {
    ...sidesOf(world, raid, local),
    raid: raid.id,
    sigils: raid.sigils.length,
    destroyed: raid.destroyed,
    destructible: raid.destructible,
  };
}

/** What the replay of a raid shows right now. Null before the raid has set out. */
export function replayOf(
  world: WorldView,
  raidId: number,
  local: number,
  playing: {
    readonly paused: boolean;
    readonly speed: ReplaySpeed;
    readonly startTick?: number;
    readonly endTick?: number;
  },
): ReplayModel | null {
  const raid = world.raids.find((entry) => entry.id === raidId);
  if (raid === undefined) return null;
  return {
    ...sidesOf(world, raid, local),
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    sigils: raid.sigils,
    endReason: raid.endReason,
    loot: raid.loot,
    paused: playing.paused,
    speed: playing.speed,
    currentTick: world.tick,
    startTick: playing.startTick ?? 0,
    endTick: playing.endTick ?? world.tick,
  };
}

function nameOf(who: SeatName, names: SeatNames): string {
  if (who.local) return 'you';
  return who.partner ? 'your partner' : seatName(who.seat, names);
}

/**
 * One raid in a sentence: "Warden 2 raided your stronghold". With `names`, the
 * other Wardens are called what they called themselves.
 */
export function raidInWords(sides: RaidSides, names: SeatNames = null): string {
  const attackers = sides.attackers.map((who) => nameOf(who, names)).join(' and ');
  const { defender } = sides;
  const target = defender.local
    ? 'your stronghold'
    : defender.partner
      ? "your partner's stronghold"
      : seatName(defender.seat, names);
  return `${capital(attackers)} raided ${target}`;
}

/** The best raid of a match in a sentence, with what makes it the best. */
export function bestRaidInWords(best: BestRaidModel, names: SeatNames = null): string {
  const did =
    best.sigils > 0
      ? `earned ${best.sigils} ${best.sigils === 1 ? 'Sigil' : 'Sigils'}`
      : `brought down ${best.destroyed} of ${best.destructible} buildings`;
  return `${raidInWords(best, names)} and ${did}.`;
}
