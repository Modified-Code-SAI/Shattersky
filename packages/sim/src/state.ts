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
import type { TargetLayers } from '@shattersky/data';
import type {
  Angle,
  BiomeHazardView,
  BossTitanView,
  CampaignMutatorId,
  CarriedStockView,
  EntityId,
  ExpeditionStateView,
  Fixed,
  GarrisonStockView,
  IslandId,
  IslandTopologyId,
  IslandView,
  LandingView,
  MatchView,
  PlayerId,
  PlayerView,
  ProjectileView,
  RaidView,
  ResourcesView,
  RimCrumbleView,
  SkyDropView,
  SquadStockView,
  SquadTarget,
  StructureView,
  TargetPriority,
  UnitView,
  WarOrderView,
  WorldEventView,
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
export type SimResources = Mutable<ResourcesView>;
export type SimSkyDrop = Mutable<SkyDropView>;
export type SimWarOrder = Mutable<WarOrderView>;

/** A player's squads of one unit type: the ones ready to land, and what is known only here. */
export interface SimSquadStock extends Mutable<SquadStockView> {
  /** Squads of this type that left on the raid the player is in. */
  away: number;
  /** Squads of this type deployed as emergency reinforcements on a partner's raided island. */
  allyAway: number;
  /**
   * Survivors of earlier raids that did not make up a whole squad. They wait
   * at home, take no army capacity, and join the survivors of the next raid.
   */
  spare: number;
}

/** Squads of one kind in a Garrison Hall, and what is known only here. */
export interface SimGarrisonStock extends Mutable<GarrisonStockView> {
  /** Squads of this kind that are out of the hall, fighting the raid on the island. */
  out: number;
  /**
   * Survivors of earlier raids that did not make up a whole squad. They wait
   * in the hall, take none of its capacity, and join the survivors of the
   * next raid.
   */
  spare: number;
}

/** Squads of one kind that ride in a Warden's siege units, and what is known only here. */
export interface SimCarriedStock extends Mutable<CarriedStockView> {
  /**
   * Survivors of earlier raids that did not make up a whole squad. They wait
   * at home, take no siege unit's room, and join the survivors of the next
   * raid.
   */
  spare: number;
}

export interface SimPlayer extends Omit<Mutable<PlayerView>, 'squads' | 'garrison' | 'carried'> {
  squads: SimSquadStock[];
  garrison: SimGarrisonStock[];
  carried: SimCarriedStock[];
  /**
   * What the collectors have made that is not a whole unit of a resource yet.
   * Counted in 1200ths of a unit, since a collector's rate is per minute and
   * a minute has 1200 ticks.
   */
  produced: SimResources;
  /**
   * Deterministic permille accumulator for Wisp Lodge build/upgrade speed boosts.
   * Every 1000 accumulated shaves 1 extra tick off active work on this island.
   */
  wispBonus: number;
  bountyStreak: number;
  blueprintQuickDeployed: boolean;
}

export type SimRimCrumble = Mutable<RimCrumbleView>;
export type SimBossTitan = Mutable<BossTitanView> & {
  nextAttackTick: number;
};
export type SimBiomeHazard = Mutable<BiomeHazardView>;
export type SimWorldEvent = Mutable<WorldEventView>;
export type SimExpeditionState = Mutable<ExpeditionStateView>;

export interface SimIsland extends Omit<Mutable<IslandView>, 'topology' | 'rimCrumbles'> {
  topology: IslandTopologyId;
  rimCrumbles: SimRimCrumble[];
  /**
   * Goes up by one whenever something that routes depend on changes on this
   * island: a structure placed, moved, destroyed or rebuilt, or one that has
   * lost or regained a quarter of its hit points. Routes worked out for one
   * revision stay right until the next. See `nav.ts`.
   */
  navRevision: number;
}

export interface SimStructure extends Omit<Mutable<StructureView>, 'targetPriority'> {
  /** Targeting priority for aiming defenses (always set, defaults to `'nearest'`). */
  targetPriority: TargetPriority;
  /** The first tick on which its weapon may start its next attack. */
  attackReadyTick: number;
  /** The tick on which the attack it has started lets fly. Null between attacks. */
  strikeTick: number | null;
  /** Nothing harms it before this tick: a Ward is on it. Zero when there is none. */
  wardedUntilTick: number;
  /** Tick when the current Ward was applied (drives 250ms = 5-tick Perfect-Ward parry). */
  wardStartTick: number;
  /** True once the current Ward triggered its Perfect-Ward reflect. */
  wardParried: boolean;
  /**
   * What a Wisp is doing to it, and the tick on which that is done. The work
   * goes on while the structure lies in ruins, so these say what `state` and
   * `stateEndsTick` cannot say then. Both null when no Wisp is at work on it.
   */
  work: 'building' | 'upgrading' | null;
  workEndsTick: number | null;
  /**
   * The tick on which a trap that a raider has set off goes off. Null for a
   * trap that waits, for one that has gone off, and for everything else.
   */
  fuseTick: number | null;
}

/**
 * What a unit has been told to do first. A squad gets its order as it lands.
 * A Paragon gets one whenever its Warden gives one, and only a Paragon can be
 * told to attack a unit.
 */
export type SimOrder = Mutable<SquadTarget> | { kind: 'unit'; unit: EntityId };

/** A Paragon's power that has been started and has yet to take effect. */
export interface SimCast {
  /** Which of its three powers: 0, 1 or 2. */
  slot: number;
  /** Where it is aimed. Null for a power with no aim. */
  at: { x: Fixed; y: Fixed } | null;
  /** The tick on which it takes effect. */
  tick: number;
  /**
   * What a Tempest Run has struck so far, in the order it struck them: it
   * strikes each only once. Empty for every other power.
   */
  struck: EntityId[];
}

export interface SimUnit extends Mutable<UnitView> {
  /** The player's order: a structure or a unit to attack first, or a spot to reach. */
  order: SimOrder | null;
  /**
   * The structure it has set out to destroy. `target` is what it is dealing
   * with right now, which may be a wall that stands in the way.
   */
  goal: EntityId | null;
  /**
   * The enemy unit it is fighting: one that attacked it, or for a unit that
   * guards the island, a raider that came near. Null when there is none.
   */
  foe: EntityId | null;
  /** The first tick on which it may start its next attack. */
  attackReadyTick: number;
  /**
   * How far it has run on its own feet since its last blow, for a unit whose
   * blows grow with its charge. A stun or a throw ends the run. Zero for
   * every other unit.
   */
  run: Fixed;
  /** The tick on which the attack it has started lands. Null between attacks. */
  strikeTick: number | null;
  /** What the attack it has started will hit. Null between attacks. */
  strikeTarget: EntityId | null;
  /** How far it moves each tick while thrown through the air. */
  vel: { x: Fixed; y: Fixed };
  /** How fast it is rising, per tick, while thrown. Negative on the way down. */
  climb: Fixed;
  /** It can do nothing before this tick. */
  stunnedUntilTick: number;
  /** The tick on which a unit that went over the rim is gone. Null otherwise. */
  goneTick: number | null;
  /** The power a Paragon is in the middle of using. Null otherwise. */
  cast: SimCast | null;
}

export interface SimLanding extends Mutable<LandingView> {
  firstTarget: Mutable<SquadTarget> | null;
  /**
   * The Paragon inside the comet, kept whole so that it lands as the same unit
   * that left home. Null for a squad.
   */
  passenger: SimUnit | null;
  /** True when this squad is an emergency reinforcement defending a partner's island. */
  allyDefense?: boolean;
}

export interface SimZone extends Mutable<ZoneView> {
  /** The rule that runs the zone, from the ability's `behaviour` in the game data. */
  behaviour: string;
  /** The structure it works on, for a Mend or a Ward. Null for a zone on the ground. */
  structure: EntityId | null;
  /**
   * Its strength: hit points healed each second, hit points repaired in all,
   * or for a Static Field how many thousandths as long the defenses in it
   * take to reload.
   */
  amount: number;
}

/** A damage multiplier against one structure category, copied from the attack that fired. */
export interface SimBonus {
  category: string;
  permille: number;
}

export interface SimProjectile extends Mutable<ProjectileView> {
  /** The unit or structure that fired. */
  source: EntityId;
  /** True when the island's defenders fired it, so it hurts raiders. False the other way. */
  fromDefender: boolean;
  /** Damage before any bonus against a structure category. */
  damage: number;
  bonus: SimBonus[];
  /** Everything within this distance of the impact is hit. Zero hits one thing. */
  splash: Fixed;
  /** Which units its blast can harm: those on the ground, those that fly, or both. */
  hits: TargetLayers;
  /** Push given to units that are hit. See `knockback` in the game data. */
  knockback: number;
}

/** A tall structure on its way down. What it lands on is crushed. */
export interface SimTopple {
  id: EntityId;
  island: IslandId;
  /** The structure that is falling. */
  structure: EntityId;
  owner: PlayerId;
  /** The middle of the structure's footprint. */
  from: { x: Fixed; y: Fixed };
  direction: Angle;
  /** The ground it covers starts this far from `from` and ends at `reach`. */
  clear: Fixed;
  reach: Fixed;
  /** Half the width of the ground it covers. */
  halfWidth: Fixed;
  landTick: number;
  damage: number;
}

/** A squad that a siege unit took along on a raid. */
export interface SimHold {
  /** The squad id the siege unit landed with. Its one unit carries it in `squad`. */
  carrier: EntityId;
  /** The siege unit's Warden. */
  host: PlayerId;
  /** The Warden who sent the squad aboard, and its unit type. */
  owner: PlayerId;
  unitType: string;
  /** The units that came out when the siege unit died. Null while the squad is aboard. */
  units: EntityId[] | null;
}

export interface SimRaid extends Omit<
  Mutable<RaidView>,
  'rallyFlareUsed' | 'rallyTarget' | 'rallyExpiresTick'
> {
  /** What the raid takes if every store falls. Fixed when the raid begins. */
  lootOnOffer: SimResources;
  /** Storage that stood when the raid began, by resource, and how much of it has fallen. */
  storeCapacity: SimResources;
  storeFallen: SimResources;
  /**
   * True when the target's team led the match in Renown as the raid began, and
   * was ahead of the raiders' team. Such a raid can earn the leader bonus.
   */
  againstLeader: boolean;
  /** The squads that siege units brought along, in the order the siege units landed. */
  holds: SimHold[];
  /** Seat that last cast an Invocation on this raid (for cross-teammate Invocation combos). */
  lastInvocationBy: PlayerId | null;
  /** Tick of the last Invocation cast on this raid. */
  lastInvocationTick: number;
  /** True once the 1-charge mid-raid Rally Flare has been used. */
  rallyFlareUsed: boolean;
  rallyTarget: { x: Fixed; y: Fixed } | null;
  rallyExpiresTick: number | null;
}

export interface SimState {
  tick: number;
  match: SimMatch;
  /** Active deterministic match mutators (empty in standard matches). */
  mutators: CampaignMutatorId[];
  players: SimPlayer[];
  islands: SimIsland[];
  structures: SimStructure[];
  units: SimUnit[];
  landings: SimLanding[];
  projectiles: SimProjectile[];
  zones: SimZone[];
  skyDrops: SimSkyDrop[];
  raids: SimRaid[];
  /** Shattersky 2.0: active multi-phase Biome Boss Titans. */
  bosses: SimBossTitan[];
  /** Shattersky 2.0: active interactive biome hazard zones. */
  hazards: SimBiomeHazard[];
  /** Shattersky 2.0: active mid-match contested World Events. */
  worldEvents: SimWorldEvent[];
  /** Shattersky 2.0: Roguelite Sky-Expedition run state, or null. */
  expedition: SimExpeditionState | null;
  /** Private: biome id governing active biome hazards. */
  biomeId: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  /** Private: feature flags enabled from MatchSetup. */
  enableWorldEvents: boolean;
  enableBiomeHazards: boolean;
  nextHazardTick: number;
  nextWorldEventTick: number;
  /** Private: structures on their way down, by rising id. */
  topples: SimTopple[];
  /** Private: the next tick on which Sky-Drops spawn on each island. */
  nextSkyDropTick: number;
  /** Private: the random number generator. */
  rng: RngState;
  /** Private: the id the next new entity gets. */
  nextEntityId: number;
  /** Private: the id the next raid gets. */
  nextRaidId: number;
}
