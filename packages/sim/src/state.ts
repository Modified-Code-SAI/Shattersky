/**
 * The simulation state: one piece of plain data that holds the whole match.
 *
 * It has the same shape as `WorldView` from `@shattersky/protocol`, so the
 * rest of the game reads it directly, plus a few private fields the simulation
 * needs for itself. Because it is plain data, it can be checksummed, saved and
 * restored as it stands.
 *
 * Rules for anything added here:
 *
 * - Plain data only: numbers, strings, booleans, null, lists and objects.
 * - Every number is a whole number. A missing value is `null`, never `undefined`.
 * - Lists of things with ids stay in rising id order.
 */
import type {
  EntityId,
  IslandView,
  LandingView,
  MatchView,
  PlayerView,
  ProjectileView,
  RaidView,
  SquadTarget,
  StructureView,
  UnitView,
  ZoneView,
} from '@shattersky/protocol';
import type { RngState } from './rng.ts';

/** The same shape with every `readonly` removed, so the simulation can write to it. */
export type Mutable<T> = T extends number | string | boolean | null
  ? T
  : T extends readonly (infer Item)[]
    ? Mutable<Item>[]
    : { -readonly [Key in keyof T]: Mutable<T[Key]> };

export type SimMatch = Mutable<MatchView>;
export type SimPlayer = Mutable<PlayerView>;
export type SimIsland = Mutable<IslandView>;
export type SimStructure = Mutable<StructureView>;
export type SimZone = Mutable<ZoneView>;
export type SimRaid = Mutable<RaidView>;

export interface SimUnit extends Mutable<UnitView> {
  /** The player's order from landing: a structure to hit first or a spot to reach. */
  order: Mutable<SquadTarget> | null;
  /** The first tick on which it may start its next attack. */
  attackReadyTick: number;
  /** The tick on which the attack it has started lands. Null between attacks. */
  strikeTick: number | null;
}

export interface SimLanding extends Mutable<LandingView> {
  firstTarget: Mutable<SquadTarget> | null;
}

export interface SimProjectile extends Mutable<ProjectileView> {
  /** The unit or structure that fired. */
  source: EntityId;
  /** The structure it was fired at. */
  target: EntityId;
  damage: number;
}

export interface SimState {
  tick: number;
  match: SimMatch;
  players: SimPlayer[];
  islands: SimIsland[];
  structures: SimStructure[];
  units: SimUnit[];
  landings: SimLanding[];
  projectiles: SimProjectile[];
  zones: SimZone[];
  raids: SimRaid[];
  /** Private: the random number generator. */
  rng: RngState;
  /** Private: the id the next new entity gets. */
  nextEntityId: number;
  /** Private: the id the next raid gets. */
  nextRaidId: number;
}
