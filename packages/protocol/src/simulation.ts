/**
 * The simulation, as the rest of the game sees it.
 *
 * `@shattersky/sim` provides the one implementation. The client runs it in the
 * browser, the server runs the very same code, and the two compare checksums.
 * Code outside the simulation should depend on this interface, not on the
 * simulation's insides.
 */
import type { PlayerCommand, RejectReason } from './commands.ts';
import type { SimEvent } from './events.ts';
import type { ParagonTypeId, PlayerId, StructureTypeId, TeamId } from './ids.ts';
import type { Facing, TilePos } from './space.ts';
import type {
  BossTitanId,
  CampaignMutatorId,
  InvocationStockView,
  IslandTopologyId,
  MatchLength,
  MatchMode,
  ResearchLevelView,
  ResourcesView,
  SquadStockView,
  TargetPriority,
  WorldView,
} from './state.ts';

/**
 * Bumped whenever commands, state, events or network messages change in a way
 * that two different builds could not play together.
 */
export const PROTOCOL_VERSION = 3;

// ---------------------------------------------------------------------------
// Starting a match
// ---------------------------------------------------------------------------

/** One structure of a starting layout. */
export interface StructureSetup {
  readonly type: StructureTypeId;
  /** The tile under the south-west corner. */
  readonly tile: TilePos;
  readonly facing: Facing;
  /**
   * 1 to 5, and no higher than the seat's tier. A Starheart's level is always
   * its Warden's tier, whatever is given here.
   */
  readonly level: number;
  /**
   * For a defense that has `modes` in the game data: the id of the one it
   * starts in. Leave it out for its first mode, and for every other structure.
   */
  readonly mode?: string;
  /**
   * For an aiming defense: initial targeting priority. Defaults to `'nearest'`.
   */
  readonly targetPriority?: TargetPriority;
}

/** What one seat starts the match with. */
export interface PlayerSetup {
  readonly team: TeamId;
  /** Ascension tier, 1 to 5. */
  readonly tier: number;
  readonly resources: ResourcesView;
  /** The stronghold as it stands when the match starts: the Warden's blueprint. */
  readonly layout: readonly StructureSetup[];
  /** Squads that are already trained. */
  readonly squads: readonly SquadStockView[];
  /** Null when the Warden brings no Paragon. */
  readonly paragon: ParagonTypeId | null;
  /** Invocations that are already prepared. Leave it out for none. */
  readonly invocations?: readonly InvocationStockView[];
  /**
   * The Warden's own squads that already stand in their Garrison Hall. They
   * are on top of the army in `squads`. Leave it out for none.
   */
  readonly garrison?: readonly SquadStockView[];
  /**
   * The Warden's own squads that already ride in their siege units: no more
   * of them than `squads` has siege units that carry. They are on top of the
   * army in `squads`. Leave it out for none.
   */
  readonly carried?: readonly SquadStockView[];
  /**
   * What the Warden has already researched past level 1. No level may be above
   * the seat's tier. Leave it out for none.
   */
  readonly research?: readonly ResearchLevelView[];
}

/** A raid that is already in its assault when the match starts. */
export interface OpeningRaidSetup {
  readonly attacker: PlayerId;
  readonly defender: PlayerId;
}

/**
 * Everything needed to start a match. Two simulations given the same setup,
 * the same game data and the same commands stay identical for ever.
 */
export interface MatchSetup {
  /** Seeds every random choice of the match. A whole number from 0 to 4294967295. */
  readonly seed: number;
  readonly mode: MatchMode;
  readonly length: MatchLength;
  /**
   * Optional custom match time limit in milliseconds (multiple of 50 ms, 3–60 min).
   * When omitted, the match uses `rules.match[length]`.
   */
  readonly durationMs?: number;
  /**
   * Optional Renown goal to win immediately before the time limit runs out.
   * When omitted, timed matches use `renownTargetFor(mode, totalMs)`. Null disables early win.
   */
  readonly renownTarget?: number | null;
  /** Optional deterministic match mutators (defaults to empty). */
  readonly mutators?: readonly CampaignMutatorId[];
  /** One entry per seat, 1 to 4 of them. The position in the list is the seat. */
  readonly players: readonly PlayerSetup[];
  /**
   * Raids to start in their assault at tick 0, skipping the scout. For the
   * Proving ground and for tests. Empty in a normal match. Two partners who
   * name the same stronghold are on one raid together.
   */
  readonly openingRaids: readonly OpeningRaidSetup[];
  /** Optional island topology for Expedition/Campaign islands (defaults to `'plateau'`). */
  readonly islandTopology?: IslandTopologyId;
  /** Optional biome identifier governing active biome hazards. */
  readonly biomeId?: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  /** Optional multi-phase Biome Boss Titan defending the target island. */
  readonly bossId?: BossTitanId | null;
  /** Stage index (1..5) for Roguelite Sky-Expedition runs. */
  readonly expeditionStage?: number;
  /** Deterministic Sky-Expedition relics already active for this run. */
  readonly relicIds?: readonly string[];
  /** Enable Mid-Match Falling Starheart World Events & Bounty Streaks (defaults true in live PvP). */
  readonly enableWorldEvents?: boolean;
  /** Enable interactive biome environmental hazards. */
  readonly enableBiomeHazards?: boolean;
}

// ---------------------------------------------------------------------------
// Running a match
// ---------------------------------------------------------------------------

/**
 * A copy of the whole simulation at one moment, as plain data that is safe to
 * turn into JSON. A simulation restored from it carries on exactly as the
 * original would. Treat `state` as sealed: only the simulation reads it.
 */
export interface Snapshot {
  readonly protocolVersion: number;
  /** The `contentVersion` of the game data the simulation ran with. */
  readonly contentVersion: number;
  readonly tick: number;
  readonly state: unknown;
}

export interface Simulation {
  /**
   * The readable state. It is live: `step` updates these same objects, so read
   * what you need after each step and keep no references between steps.
   */
  readonly world: WorldView;

  /**
   * Runs one tick. `commands` are the commands confirmed for this tick, from
   * every seat. Their order in the list does not matter: the simulation runs
   * them by seat, then by `seq`. Returns what happened during the tick, in
   * order. The returned list is yours to keep.
   */
  step(commands: readonly PlayerCommand[]): readonly SimEvent[];

  /**
   * Says whether a command would be accepted if it ran next, without changing
   * anything. Null means it would. The interface uses this to show what is
   * allowed, such as where a structure may be placed.
   */
  check(command: PlayerCommand): RejectReason | null;

  /**
   * A whole number from 0 to 4294967295 that sums up the entire state. Two
   * simulations that agree on it agree on everything.
   */
  checksum(): number;

  snapshot(): Snapshot;
}
