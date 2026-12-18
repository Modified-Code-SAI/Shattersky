/**
 * Readable state: the second half of interface 1.
 *
 * These types describe everything the renderer, the interface, the audio, the
 * bots and the server may read from the simulation. They are read-only views.
 * Nothing outside the simulation may change the state. The only way in is a
 * command.
 *
 * Three promises hold for every view:
 *
 * - It is plain data, safe to turn into JSON. Nothing is ever `undefined`:
 *   a missing value is `null`.
 * - Every number is a whole number. Positions and distances are `Fixed`.
 * - Every list is in a fixed order (by seat, or by rising id), the same on
 *   every machine.
 *
 * The view is live: the simulation updates the same objects each tick. Read
 * what you need each tick and do not keep references between ticks. To blend
 * movement between ticks, copy the previous positions yourself.
 *
 * To add or change a field, follow "Changing an interface" in
 * docs/interfaces.md.
 */
import type { Fixed } from './fixed.ts';
import type {
  EntityId,
  InvocationTypeId,
  IslandId,
  ParagonTypeId,
  PlayerId,
  RaidId,
  StructureTypeId,
  TeamId,
  UnitTypeId,
} from './ids.ts';
import type { Angle, Facing, TilePos, Vec2, Vec3 } from './space.ts';

// ---------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------

/**
 * The rules a match is played under. Skirmish is not a mode of its own: it is
 * any of these with bots in some seats.
 */
export type MatchMode =
  'freeForAll' | 'duel' | 'teams' | 'campaign' | 'provingGround' | 'expedition';

/** A standard match lasts 21 minutes, a quick one 14. Custom limits run from 3 to 60 minutes. */
export type MatchLength = 'standard' | 'quick';

/** Preset match time limits offered in the menus, in whole minutes. */
export const MATCH_TIME_PRESETS = [5, 10, 14, 21, 30] as const;

/** Shortest and longest custom match time limits a player may pick, in minutes. */
export const MIN_MATCH_MINUTES = 3;
export const MAX_MATCH_MINUTES = 60;
export const DEFAULT_MATCH_MINUTES = 14;

/** Milliseconds in one whole minute. */
export const MS_PER_MINUTE = 60_000;

/** The three timed phases of a match, in milliseconds (each a multiple of 50 ms). */
export interface MatchTimings {
  readonly foundingMs: number;
  readonly openWarMs: number;
  readonly starfallMs: number;
}

/** Clamps a chosen time limit to a whole number of minutes in [MIN_MATCH_MINUTES, MAX_MATCH_MINUTES]. */
export function clampMatchMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_MATCH_MINUTES;
  return Math.min(MAX_MATCH_MINUTES, Math.max(MIN_MATCH_MINUTES, Math.round(minutes)));
}

/** Maps a time limit in minutes to the closest preset MatchLength label. */
export function matchLengthForMinutes(minutes: number): MatchLength {
  return clampMatchMinutes(minutes) >= 18 ? 'standard' : 'quick';
}

/**
 * Splits a match time limit into Founding truce, Open war and Starfall.
 * Keeps the exact 14-minute (quick) and 21-minute (standard) splits intact,
 * and scales shorter or longer custom durations proportionally with sensible bounds.
 */
export function matchTimingsFor(length: MatchLength, durationMs?: number | null): MatchTimings {
  const quick: MatchTimings = { foundingMs: 180_000, openWarMs: 510_000, starfallMs: 150_000 };
  const standard: MatchTimings = { foundingMs: 180_000, openWarMs: 840_000, starfallMs: 240_000 };
  if (durationMs === undefined || durationMs === null || !Number.isFinite(durationMs)) {
    return length === 'standard' ? standard : quick;
  }
  if (durationMs === quick.foundingMs + quick.openWarMs + quick.starfallMs) return quick;
  if (durationMs === standard.foundingMs + standard.openWarMs + standard.starfallMs) {
    return standard;
  }
  const total = Math.min(
    MAX_MATCH_MINUTES * MS_PER_MINUTE,
    Math.max(MIN_MATCH_MINUTES * MS_PER_MINUTE, Math.round(durationMs / 50) * 50),
  );
  const foundingMs = Math.min(
    180_000,
    Math.max(45_000, Math.round((total * 0.18) / 5_000) * 5_000),
  );
  const starfallMs = Math.min(
    240_000,
    Math.max(60_000, Math.round((total * 0.18) / 5_000) * 5_000),
  );
  return {
    foundingMs,
    openWarMs: Math.max(50, total - foundingMs - starfallMs),
    starfallMs,
  };
}

/**
 * The Renown a player (or team in 2v2) needs to win immediately before the
 * time limit runs out. Auto-scales with the match duration and team size.
 * Returns null for untimed modes.
 */
export function renownTargetFor(mode: MatchMode, durationMs: number): number | null {
  if (mode === 'provingGround' || mode === 'campaign' || mode === 'expedition') return null;
  const safeMs = Number.isFinite(durationMs) ? durationMs : DEFAULT_MATCH_MINUTES * MS_PER_MINUTE;
  const minutes = Math.max(MIN_MATCH_MINUTES, Math.round(safeMs / MS_PER_MINUTE));
  const solo = Math.max(8, Math.round(minutes * 1.15));
  return mode === 'teams' ? Math.round(solo * 1.5) : solo;
}

/** Founding is the truce, Open war allows raids, Starfall is the finale. */
export type MatchPhase = 'founding' | 'openWar' | 'starfall' | 'ended';

/** Why a match ended: someone reached the Renown goal early, or the time limit ran out. */
export type MatchEndReason = 'renownTarget' | 'timeUp';

export interface MatchView {
  readonly mode: MatchMode;
  readonly length: MatchLength;
  readonly phase: MatchPhase;
  /** The tick on which this phase ends. Null when the phase has no clock. */
  readonly phaseEndsTick: number | null;
  /** Custom match duration in milliseconds, or null when using the preset length from rules. */
  readonly durationMs: number | null;
  /** The tick on which the match time limit runs out. Null when the match has no clock. */
  readonly matchEndsTick: number | null;
  /** The Renown a player or team needs to win immediately before time runs out. Null for none. */
  readonly renownTarget: number | null;
  /** Why the match ended. Null while the match is still running. */
  readonly endReason: MatchEndReason | null;
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

/** An amount of each of the three resources. */
export interface ResourcesView {
  readonly skystone: number;
  readonly aether: number;
  readonly starshards: number;
}

/** Trained squads of one unit type, standing ready to land. */
export interface SquadStockView {
  readonly unitType: UnitTypeId;
  readonly count: number;
}

/**
 * One squad in the training queue. Squads are trained one after another, so
 * only the first one's clock runs, and only while a War Hall stands and works.
 */
export interface SquadTrainingView {
  readonly unitType: UnitTypeId;
  /** Ticks of training it still needs. */
  readonly ticksLeft: number;
}

/** Squads of one unit type that came home from a raid and are healing. */
export interface SquadHealingView {
  readonly unitType: UnitTypeId;
  readonly count: number;
  /** The tick on which they stand ready to land again. */
  readonly readyTick: number;
}

/** Prepared Invocations of one type, ready to cast. */
export interface InvocationStockView {
  readonly invocation: InvocationTypeId;
  readonly count: number;
}

/**
 * One Invocation in the Invocation Forge's queue. Invocations are prepared one
 * after another, so only the first one's clock runs, and only while an
 * Invocation Forge stands and works.
 */
export interface InvocationPreparingView {
  readonly invocation: InvocationTypeId;
  /** Ticks of preparing it still needs. */
  readonly ticksLeft: number;
}

/**
 * A unit type or an Invocation that a Warden has researched past level 1.
 * New squads of the unit type land at this level and cost what the level
 * costs, and the Invocation is cast at it.
 */
export interface ResearchLevelView {
  readonly subject: UnitTypeId | InvocationTypeId;
  /** 2 to 5. */
  readonly level: number;
}

/**
 * What the Research Spire is working on. Its clock runs only while a Research
 * Spire stands and works.
 */
export interface ResearchingView {
  readonly subject: UnitTypeId | InvocationTypeId;
  /** The level the subject has when the research is done. */
  readonly level: number;
  /** Ticks of research it still needs. */
  readonly ticksLeft: number;
}

/** Squads of one Warden and one unit type that stand in a Garrison Hall. */
export interface GarrisonStockView {
  /** The seat that sent them: the hall's owner, or the owner's partner. */
  readonly owner: PlayerId;
  readonly unitType: UnitTypeId;
  /** Squads inside the hall. Zero while they are out fighting. */
  readonly count: number;
}

/** Squads of one Warden and one unit type that ride in a Warden's siege units. */
export interface CarriedStockView {
  /** The seat that sent them: the siege unit's owner, or the owner's partner. */
  readonly owner: PlayerId;
  readonly unitType: UnitTypeId;
  /** Squads aboard at home. Zero while they are away on a raid. */
  readonly count: number;
}

/**
 * A Warden's Paragon. It stands at home from the first tick. While it falls
 * to a raid as a comet it is on no island: `unit` is null and so is
 * `revivesTick`, and the comet is in the world's `landings`.
 */
export interface ParagonView {
  readonly type: ParagonTypeId;
  /** The Paragon's unit while it is alive and on an island. Null otherwise. */
  readonly unit: EntityId | null;
  /** The tick on which a fallen Paragon revives. Null while it is alive. */
  readonly revivesTick: number | null;
  /** For each of the three powers, the first tick on which it can be used again. */
  readonly powerReadyTicks: readonly number[];
}

export interface PlayerView {
  readonly id: PlayerId;
  readonly team: TeamId;
  /** The match score. */
  readonly renown: number;
  /** Ascension tier, 1 to 5. */
  readonly tier: number;
  readonly resources: ResourcesView;
  /** How much of each resource the stronghold can hold. */
  readonly storage: ResourcesView;
  readonly armyCapacity: number;
  /**
   * Army capacity taken by your squads: the ones ready, in training, away on
   * a raid and healing. A squad sent on a raid keeps its place until the raid
   * ends, and then only the squads that come home keep theirs.
   */
  readonly armyUsed: number;
  /** Squads that stand ready to land. */
  readonly squads: readonly SquadStockView[];
  /** The training queue, first in line first. */
  readonly training: readonly SquadTrainingView[];
  /** Survivors of your raids, healing at home, in the order they will be ready. */
  readonly healing: readonly SquadHealingView[];
  /** Prepared Invocations, ready to cast on a raid. */
  readonly invocations: readonly InvocationStockView[];
  /** The Invocation Forge's queue, first in line first. */
  readonly preparing: readonly InvocationPreparingView[];
  /**
   * What this Warden has researched past level 1, in the order each was first
   * researched. Anything not listed is at level 1.
   */
  readonly research: readonly ResearchLevelView[];
  /** What the Research Spire is working on. Null when it is idle. */
  readonly researching: ResearchingView | null;
  /**
   * The squads in this Warden's Garrison Hall, their own and their partner's,
   * in the order each kind was first sent. They take the hall's capacity, not
   * army capacity. Raiders must not be shown this list: a scout cannot see
   * inside a Garrison Hall.
   */
  readonly garrison: readonly GarrisonStockView[];
  /**
   * The squads that ride in this Warden's siege units, their own and their
   * partner's, in the order each kind was first sent. They take no army
   * capacity. A siege unit takes one along when it lands on a raid. Rivals
   * must not be shown this list.
   */
  readonly carried: readonly CarriedStockView[];
  /** Null when the Warden brought no Paragon. */
  readonly paragon: ParagonView | null;
  /**
   * For each Warden power, in the order of the game data's `wardenPowers`
   * list, the first tick on which this Warden can use it again.
   */
  readonly wardenPowerReadyTicks: readonly number[];
  /**
   * Builder Wisps: how many the Warden has, and how many are busy. One is
   * busy for every structure being built or upgraded.
   */
  readonly wisps: number;
  readonly wispsBusy: number;
  /** The tick on which the Aegis shield drops. Null when there is no shield. */
  readonly shieldEndsTick: number | null;
  /** The first tick on which the skyship can launch again. */
  readonly skyshipReadyTick: number;
  /** The raid this player is attacking in. Null when not raiding. */
  readonly raid: RaidId | null;
  /** The raid on this player's own stronghold. Null when not under raid. */
  readonly raidedBy: RaidId | null;
  /** The Warden's current live tactical War Order, or null in modes without economy. */
  readonly warOrder: WarOrderView | null;
  /** Next tick on which this Warden may send resources to a partner. */
  readonly resourceAidReadyTick: number;
  /** The partner seat currently receiving one of this Warden's lent Wisps, or null. */
  readonly lentWispTo: PlayerId | null;
  /** Consecutive multi-sigil raids without conceding a Sigil (drives Bounty Streak Renown). */
  readonly bountyStreak?: number;
  /** True once the player used instant Founding quick-blueprint deploy. */
  readonly blueprintQuickDeployed?: boolean;
}

/** A live tactical War Order issued during a match to reward active play. */
export type WarOrderKind =
  | 'fortifyWalls'
  | 'trainSquads'
  | 'claimSkyDrop'
  | 'ascendTier'
  | 'firstBlood'
  | 'siegeBreaker'
  | 'sigilHunter'
  | 'ironBastion'
  | 'spellMaster'
  | 'starfallSurge';

/** Every War Order kind, in a fixed order. */
export const WAR_ORDER_KINDS: readonly WarOrderKind[] = [
  'fortifyWalls',
  'trainSquads',
  'claimSkyDrop',
  'ascendTier',
  'firstBlood',
  'siegeBreaker',
  'sigilHunter',
  'ironBastion',
  'spellMaster',
  'starfallSurge',
];

/** The Warden's active War Order: live progress toward an auto-claimed reward. */
export interface WarOrderView {
  /** Rising count of orders issued to this Warden (1, 2, 3...). */
  readonly serial: number;
  readonly kind: WarOrderKind;
  readonly progress: number;
  readonly target: number;
  readonly reward: ResourcesView;
}

// ---------------------------------------------------------------------------
// Islands and structures
// ---------------------------------------------------------------------------

/** Tactical island silhouette archetype. PvP matches use standardized `'plateau'`. */
export type IslandTopologyId = 'plateau' | 'twinBridge' | 'craterRim' | 'terracedOverlook';

export const ISLAND_TOPOLOGIES = [
  'plateau',
  'twinBridge',
  'craterRim',
  'terracedOverlook',
] as const satisfies readonly IslandTopologyId[];

/** A sheared section of island rim destroyed by heavy explosions or chain-topples. */
export interface RimCrumbleView {
  readonly id: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly radius: Fixed;
  readonly createdTick: number;
}

export interface IslandView {
  /** Equal to the owner's seat. */
  readonly id: IslandId;
  readonly owner: PlayerId;
  /** The island fits in a square of this many tiles. */
  readonly sizeTiles: number;
  readonly centre: Vec2;
  /** Structures may stand within this distance of the centre. */
  readonly buildRadius: Fixed;
  /** The rim. Between the build radius and the rim lies the landing ring. */
  readonly rimRadius: Fixed;
  /** Island topology (defaults to `'plateau'`). */
  readonly topology?: IslandTopologyId;
  /** Sheared cliff rim hazard gaps on this island. */
  readonly rimCrumbles?: readonly RimCrumbleView[];
}

/**
 * `building` and `upgrading` end on `stateEndsTick`. A `destroyed` structure
 * stays in the list as rubble until the Starheart rebuilds it, which is also
 * on `stateEndsTick`. Only an `active` structure works: a defense that is
 * being built or upgraded does not fire, and a collector does not produce. A
 * store keeps what it holds while it is upgraded.
 *
 * A trap that has gone off is `destroyed` too, with `stateEndsTick` null: the
 * Starheart does not rebuild it. It stays so until its Warden re-arms it.
 */
export type StructureState = 'building' | 'active' | 'upgrading' | 'destroyed';

/** How a single-target defense picks its next raider in range. */
export type TargetPriority = 'nearest' | 'strongest' | 'weakest';

/** Every defense targeting priority, in a fixed order. */
export const TARGET_PRIORITIES = [
  'nearest',
  'strongest',
  'weakest',
] as const satisfies readonly TargetPriority[];

export interface StructureView {
  readonly id: EntityId;
  readonly type: StructureTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  /** The tile under the south-west corner. */
  readonly tile: TilePos;
  readonly facing: Facing;
  /** 1 to 5. */
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: StructureState;
  /** The tick on which building, upgrading or rebuilding finishes. Null otherwise. */
  readonly stateEndsTick: number | null;
  /**
   * True while raiders must not be shown this structure: an unsprung trap or a
   * sleeping Ambush Coil. Its owner and the owner's partner always see it. A
   * trap stops being hidden the moment a raider sets it off, a moment before
   * it goes off, and is hidden again when it is re-armed.
   */
  readonly hidden: boolean;
  /** What its weapon is aimed at. Null when it has no target or no weapon. */
  readonly target: EntityId | null;
  /**
   * The way it fights, for a defense that has `modes` in the game data: the
   * id of one of them. Null for every other structure.
   */
  readonly mode: string | null;
  /**
   * How many attacks in a row a beam that grows on one raider has made on the
   * raider it is aimed at, such as the Sunlance's in its single mode. Each
   * makes the next one stronger, as its weapon's `focus` says. 0 when it is
   * aimed at nothing or at a raider it has not struck yet, and for every
   * other structure.
   */
  readonly focus: number;
  /**
   * Targeting priority for aiming defenses: nearest (default), strongest (highest HP),
   * or weakest (lowest HP). Omitted or `'nearest'` when default.
   */
  readonly targetPriority?: TargetPriority;
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * A raider attacks the island it stands on. A defender protects it: a squad
 * that came out of the Garrison Hall. An `allyDefender` is an emergency
 * reinforcement squad sent by a teammate during a raid (survivors return to
 * the sender's army healing queue). A phantom protects it too: a spectral
 * copy of a unit, which a Phantom Cage released and which fades in a while.
 */
export type UnitKind = 'raider' | 'defender' | 'allyDefender' | 'paragon' | 'phantom';

/**
 * `airborne` is a unit thrown or leaping through the air. `falling` is a unit
 * past the rim, on its way out of the fight. A unit that dies leaves the list
 * on the same tick, and a `unitDied` event says where and how. A Paragon in
 * the middle of using a power is `attacking`.
 */
export type UnitState = 'idle' | 'moving' | 'attacking' | 'stunned' | 'airborne' | 'falling';

export interface UnitView {
  readonly id: EntityId;
  readonly kind: UnitKind;
  /** A unit type, or a Paragon type when `kind` is `paragon`. */
  readonly type: UnitTypeId | ParagonTypeId;
  /** 1 to 5: what its Warden had researched when it landed or came out. */
  readonly level: number;
  readonly owner: PlayerId;
  /** The island it stands on, which for a raider is not its owner's. */
  readonly island: IslandId;
  /**
   * The squad it landed with, or came out of a siege unit with. Null for
   * Paragons and garrison defenders. The phantoms one trap released are a
   * squad too, and its id is that of the zone that the trap left: they fade
   * when the zone ends.
   */
  readonly squad: EntityId | null;
  readonly pos: Vec2;
  /**
   * How far its underside is above the ground. Zero for a unit on its feet,
   * and the height it flies at for a unit that flies. More than that while it
   * is thrown.
   */
  readonly height: Fixed;
  readonly facing: Angle;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: UnitState;
  /** The structure or unit it is walking to or attacking. Null when it has nothing to do. */
  readonly target: EntityId | null;
  /**
   * A Paragon is in its changed form, such as Orrin Vale's Titanform, until
   * this tick: bigger and stronger by the numbers in that power's `params`.
   * Zero for a unit in its usual form.
   */
  readonly formEndsTick: number;
  /** Tick until which Team Bond (+15% move and attack speed) applies. Zero when inactive. */
  readonly bondUntilTick: number;
}

/**
 * A squad on its way down as a comet. It leaves the list when it lands. A
 * Paragon sent on a raid comes down the same way, as a comet of its own.
 */
export interface LandingView {
  /** The squad's id. The units that land carry it in `squad`. A Paragon carries none. */
  readonly id: EntityId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  /** A unit type, or a Paragon type when the comet is a Paragon. */
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly at: Vec2;
  readonly launchTick: number;
  readonly landTick: number;
}

// ---------------------------------------------------------------------------
// Shots and zones
// ---------------------------------------------------------------------------

/**
 * A shot in flight. It travels from `from` to `to` between `launchTick` and
 * `landTick`. With an `apex` above zero it follows an arc that rises that much
 * above the straight line at its midpoint.
 *
 * A straight shot follows what it was fired at: while `target` is a unit that
 * is still in the fight, `to` moves with it every tick. An arcing shot flies
 * to a spot on the ground, has no `target`, and hits whatever is there when it
 * lands.
 */
export interface ProjectileView {
  readonly id: EntityId;
  /** Names the look and sound of the shot. Comes from the game data. */
  readonly visual: string;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly launchTick: number;
  readonly landTick: number;
  readonly apex: Fixed;
  /** The unit or structure it was fired at. Null for a shot at a spot on the ground. */
  readonly target: EntityId | null;
}

/**
 * A lasting area effect on the ground: a Mending Light, a Stasis field. A
 * Warden power that works on one structure for a while, such as Mend or Ward,
 * is a zone too: it sits on the middle of the structure and covers it.
 */
export interface ZoneView {
  readonly id: EntityId;
  /**
   * What made it: the id of an Invocation, a Warden power or a Paragon's
   * power such as Static Field, or the type of the trap that left it, such as
   * a Whirlwind Snare's vortex. A Phantom Cage's zone lasts as long as the
   * phantoms it released, which carry its id as their `squad`.
   */
  readonly ability: string;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly radius: Fixed;
  /** The way it points, for aimed zones such as Gust. Null otherwise. */
  readonly direction: Angle | null;
  readonly startTick: number;
  readonly endTick: number;
}

// ---------------------------------------------------------------------------
// Raids
// ---------------------------------------------------------------------------

export type RaidPhase = 'scout' | 'assault' | 'ended';

/** Breach: half destroyed. Heartfall: the Starheart destroyed. Ruin: everything destroyed. */
export type Sigil = 'breach' | 'heartfall' | 'ruin';

/** Every Sigil, in a fixed order. */
export const SIGILS: readonly Sigil[] = ['breach', 'heartfall', 'ruin'];

/** How a raid ended. */
export type RaidEndReason = 'timeUp' | 'ruin' | 'noRaiders' | 'retreat';

export interface RaidView {
  readonly id: RaidId;
  /** One seat, or two partners in a team match. */
  readonly attackers: readonly PlayerId[];
  readonly defender: PlayerId;
  /** The island being raided, which is the defender's. */
  readonly island: IslandId;
  readonly phase: RaidPhase;
  /** The tick on which this phase ends at the latest. Null once the raid has ended. */
  readonly phaseEndsTick: number | null;
  /** Sigils earned so far, in the order they were earned. */
  readonly sigils: readonly Sigil[];
  /**
   * How many of the raid's Sigils earn Renown, 1 to 3, fixed as the raid
   * begins: all three against a stronghold that is built up, fewer against
   * one that is barely built. The rule is `renown.builtUpPermille` in the
   * match rules. A Sigil past this many is still earned, and earns no Renown.
   */
  readonly renownSigils: number;
  /** Structures destroyed, out of `destructible`. Walls and traps do not count. */
  readonly destroyed: number;
  readonly destructible: number;
  /** Loot banked so far. */
  readonly loot: ResourcesView;
  /** Null until the raid ends. */
  readonly endReason: RaidEndReason | null;
  /** 0..1000 progress toward the next Team Combo Burst during a joint raid. */
  readonly teamBondCharge: number;
  /** True when both teammates' units are actively bonded on this raid. */
  readonly teamBondActive: boolean;
  /** Number of Team Combo Bursts triggered during this raid. */
  readonly teamComboCount: number;
  /** True once the attacker has spent their 1-charge mid-raid Rally Flare. */
  readonly rallyFlareUsed?: boolean;
  /** Active Rally Flare target coordinates, if active. */
  readonly rallyTarget?: Vec2 | null;
  /** Tick when the active Rally Flare override expires. */
  readonly rallyExpiresTick?: number | null;
}

// ---------------------------------------------------------------------------
// Sky-Drops & Relics
// ---------------------------------------------------------------------------

/** What a falling Sky-Drop relic rewards when claimed on your island. */
export type SkyDropKind = 'skystone' | 'aether' | 'starshards' | 'chrono';

/** Every Sky-Drop kind, in a fixed order. */
export const SKY_DROP_KINDS: readonly SkyDropKind[] = [
  'skystone',
  'aether',
  'starshards',
  'chrono',
];

/** A glowing sky relic that landed on an island and can be clicked to claim. */
export interface SkyDropView {
  readonly id: EntityId;
  readonly island: IslandId;
  readonly kind: SkyDropKind;
  /** Ground position in fixed-point tiles. */
  readonly x: Fixed;
  readonly y: Fixed;
  /** Reward amount: resource units, or seconds shaved off timers for 'chrono'. */
  readonly amount: number;
  readonly spawnedTick: number;
  /** Tick on which the relic fades away if unclaimed. */
  readonly expiresTick: number;
}

// ---------------------------------------------------------------------------
// Shattersky 2.0: Combos, Boss Titans, Biome Hazards, World Events & Expedition
// ---------------------------------------------------------------------------

/** Deterministic elemental cross-ability combo identifiers. */
export type ComboKind = 'singularity' | 'arcOverload' | 'firestormSweep';

export const COMBO_KINDS = [
  'singularity',
  'arcOverload',
  'firestormSweep',
] as const satisfies readonly ComboKind[];

/** The four multi-phase Biome Boss Titans. */
export type BossTitanId = 'verdantWarden' | 'solarWyrm' | 'glacialSovereign' | 'tempestLeviathan';

export const BOSS_TITAN_IDS = [
  'verdantWarden',
  'solarWyrm',
  'glacialSovereign',
  'tempestLeviathan',
] as const satisfies readonly BossTitanId[];

/** Active telegraphed boss strike on the ground (colorblind-safe geometric shape). */
export interface BossTelegraphView {
  readonly kind: 'hexSlam' | 'lineSweep' | 'ringNova' | 'meteorSalvo';
  readonly at: Vec2;
  readonly radius: Fixed;
  readonly direction: Angle | null;
  readonly startTick: number;
  readonly impactTick: number;
}

/** Live state of a multi-phase Biome Boss Titan defending an island. */
export interface BossTitanView {
  readonly id: EntityId;
  readonly bossId: BossTitanId;
  readonly island: IslandId;
  readonly pos: Vec2;
  readonly facing: Angle;
  readonly hp: number;
  readonly maxHp: number;
  /** 1 = 100-70% HP, 2 = 70-35% HP, 3 = <35% HP enraged climax. */
  readonly phase: 1 | 2 | 3;
  /** True during post-telegraph punish windows where attacks deal bonus weak-point damage. */
  readonly weakPointExposed: boolean;
  readonly weakPointEndsTick: number;
  readonly telegraph: BossTelegraphView | null;
  readonly defeated: boolean;
}

/** Deterministic interactive biome environmental hazards. */
export type BiomeHazardKind = 'tailwindGust' | 'magmaFissure' | 'frostSquall' | 'lightningConduit';

export const BIOME_HAZARD_KINDS = [
  'tailwindGust',
  'magmaFissure',
  'frostSquall',
  'lightningConduit',
] as const satisfies readonly BiomeHazardKind[];

export interface BiomeHazardView {
  readonly id: EntityId;
  readonly island: IslandId;
  readonly kind: BiomeHazardKind;
  readonly at: Vec2;
  readonly radius: Fixed;
  readonly direction: Angle | null;
  readonly activeUntilTick: number;
}

/** Mid-match escalating live-match World Events. */
export type WorldEventKind = 'starheartMeteor' | 'bountySurge';

export const WORLD_EVENT_KINDS = [
  'starheartMeteor',
  'bountySurge',
] as const satisfies readonly WorldEventKind[];

export interface WorldEventView {
  readonly id: EntityId;
  readonly kind: WorldEventKind;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly renownReward: number;
  readonly starshardsReward: number;
  readonly spawnedTick: number;
  readonly expiresTick: number;
  readonly claimedBy: PlayerId | null;
}

export type RelicRarity = 'common' | 'rare' | 'legendary';

/** Live Roguelite Sky-Expedition run state across Solo or 2-Player Co-op. */
export interface ExpeditionStateView {
  /** Current stage (1..5). Stage 5 is the Apex Biome Boss Fortress. */
  readonly stage: number;
  readonly maxStages: number;
  readonly activeRelics: readonly string[];
  /** Pending 3-card Relic draft choices offered after a stage clear (empty while raiding). */
  readonly pendingChoices: readonly string[];
  readonly stageCleared: boolean;
}

// ---------------------------------------------------------------------------
// Campaign mutators
// ---------------------------------------------------------------------------

/** Deterministic gameplay mutators for Campaign and custom challenge matches. */
export type CampaignMutatorId =
  | 'overchargedSpires'
  | 'reinforcedWalls'
  | 'rapidAether'
  | 'highWinds'
  | 'volatileTraps'
  | 'lowGravity'
  | 'bossEnrage';

/** Every Campaign mutator, in a fixed canonical order. */
export const CAMPAIGN_MUTATORS = [
  'overchargedSpires',
  'reinforcedWalls',
  'rapidAether',
  'highWinds',
  'volatileTraps',
  'lowGravity',
  'bossEnrage',
] as const satisfies readonly CampaignMutatorId[];

// ---------------------------------------------------------------------------
// The whole world
// ---------------------------------------------------------------------------

/** Everything there is to read, as of the end of the latest tick. */
export interface WorldView {
  /** How many ticks have run. Starts at 0. */
  readonly tick: number;
  readonly match: MatchView;
  /** Active deterministic match mutators (empty in standard matches). */
  readonly mutators?: readonly CampaignMutatorId[];
  /** By seat. */
  readonly players: readonly PlayerView[];
  /** By seat. */
  readonly islands: readonly IslandView[];
  /** By rising id. */
  readonly structures: readonly StructureView[];
  /** By rising id. */
  readonly units: readonly UnitView[];
  /** By rising id. */
  readonly landings: readonly LandingView[];
  /** By rising id. */
  readonly projectiles: readonly ProjectileView[];
  /** By rising id. */
  readonly zones: readonly ZoneView[];
  /** By rising id: glowing Sky-Drop relics currently resting on islands. */
  readonly skyDrops: readonly SkyDropView[];
  /** Every raid of the match in the order they started, finished ones included. */
  readonly raids: readonly RaidView[];
  /** Multi-phase Biome Boss Titans active on Campaign/Expedition islands. */
  readonly bosses?: readonly BossTitanView[];
  /** Active interactive biome hazards currently pulsing on islands. */
  readonly hazards?: readonly BiomeHazardView[];
  /** Active mid-match contested World Events (Starheart Meteors / Bounty Surges). */
  readonly worldEvents?: readonly WorldEventView[];
  /** Active Roguelite Sky-Expedition run state, or null outside Expedition mode. */
  readonly expedition?: ExpeditionStateView | null;
}
