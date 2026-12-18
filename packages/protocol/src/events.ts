/**
 * Events: interface 3 of the three shared interfaces.
 *
 * An event says that something happened during a tick: a squad landed, a blow
 * struck, a tower collapsed, a Sigil was earned. The renderer and the audio
 * react to events with effects, sounds and camera shake. The interface uses
 * them for alerts and the raid log.
 *
 * Events are the simulation's output only. They never feed back into it, and
 * they are not part of the state or its checksum. They are still the same on
 * every machine, in the same order.
 *
 * Every event carries what a listener needs without looking anything up, since
 * the thing it is about may already be gone: a type, an owner, an island and a
 * position.
 *
 * To add or change an event, follow "Changing an interface" in
 * docs/interfaces.md.
 */
import type { CommandType, RejectReason } from './commands.ts';
import type { Fixed } from './fixed.ts';
import type {
  AbilityId,
  EntityId,
  InvocationTypeId,
  IslandId,
  ParagonTypeId,
  PlayerId,
  RaidId,
  Resource,
  StructureTypeId,
  UnitTypeId,
  WardenPowerId,
} from './ids.ts';
import type { Angle, Facing, TilePos, Vec2, Vec3 } from './space.ts';
import type {
  BiomeHazardKind,
  BossTitanId,
  ComboKind,
  MatchPhase,
  RaidEndReason,
  ResourcesView,
  Sigil,
  SkyDropKind,
  WarOrderKind,
  WorldEventKind,
} from './state.ts';

interface EventBase {
  /** The tick during which it happened. */
  readonly tick: number;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/** A command was refused. Only the sender needs to hear of it. */
export interface CommandRejectedEvent extends EventBase {
  readonly type: 'commandRejected';
  readonly player: PlayerId;
  /** The `seq` of the refused command. */
  readonly seq: number;
  readonly command: CommandType;
  readonly reason: RejectReason;
}

// ---------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------

/** The match moved to its next phase: Open war began, Starfall began, the match ended. */
export interface MatchPhaseChangedEvent extends EventBase {
  readonly type: 'matchPhaseChanged';
  readonly phase: MatchPhase;
}

/** Why a seat's Renown changed. */
export type RenownReason = 'sigil' | 'cleanDefense' | 'leaderBonus' | 'bountyStreak' | 'worldEvent';

export interface RenownChangedEvent extends EventBase {
  readonly type: 'renownChanged';
  readonly player: PlayerId;
  readonly change: number;
  readonly renown: number;
  readonly reason: RenownReason;
}

// ---------------------------------------------------------------------------
// The stronghold
// ---------------------------------------------------------------------------

/**
 * A structure was placed. In a match it may still be under construction: see
 * its `state`, and `structureCompleted` follows when it is finished.
 */
export interface StructurePlacedEvent extends EventBase {
  readonly type: 'structurePlaced';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly tile: TilePos;
  readonly facing: Facing;
}

export interface StructureMovedEvent extends EventBase {
  readonly type: 'structureMoved';
  readonly structure: EntityId;
  readonly island: IslandId;
  readonly from: TilePos;
  readonly tile: TilePos;
  readonly facing: Facing;
}

/**
 * A Warden switched a defense to another of its modes, such as the Aether
 * Repeater to its reach that takes in the air. It fights that way from now on.
 */
export interface StructureModeSetEvent extends EventBase {
  readonly type: 'structureModeSet';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  /** The id of the mode it is in now. */
  readonly mode: string;
}

/**
 * A Warden took a structure off their island. It is gone from the list, with
 * no collapse and no rubble.
 */
export interface StructureRemovedEvent extends EventBase {
  readonly type: 'structureRemoved';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly tile: TilePos;
}

/**
 * A Wisp set to work raising a structure one level. `level` is the level it
 * will have on `endsTick`. For a Starheart this is the start of Ascension.
 */
export interface StructureUpgradeStartedEvent extends EventBase {
  readonly type: 'structureUpgradeStarted';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
  readonly level: number;
  readonly endsTick: number;
}

/**
 * A Wisp finished building or upgrading a structure. `level` is the level it
 * has now. For a Starheart this comes together with `ascended`.
 */
export interface StructureCompletedEvent extends EventBase {
  readonly type: 'structureCompleted';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
  readonly level: number;
}

/** A Warden's Starheart reached a new Ascension tier. */
export interface AscendedEvent extends EventBase {
  readonly type: 'ascended';
  readonly player: PlayerId;
  readonly tier: number;
}

/** A structure took damage. `hp` is what it has left. */
export interface StructureDamagedEvent extends EventBase {
  readonly type: 'structureDamaged';
  readonly structure: EntityId;
  readonly island: IslandId;
  readonly amount: number;
  readonly hp: number;
  /** The unit, structure or ability behind the damage. Null when there is none. */
  readonly source: EntityId | null;
}

/**
 * A structure was destroyed: the collapse. For a structure that topples,
 * `toppleDirection` is the way it falls. Null for one that crumbles in place.
 */
export interface StructureDestroyedEvent extends EventBase {
  readonly type: 'structureDestroyed';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly tile: TilePos;
  readonly toppleDirection: Angle | null;
}

/**
 * The Starheart knitted a destroyed structure back together, some time after
 * the raid that broke it. The Starheart itself comes back first.
 */
export interface StructureRebuiltEvent extends EventBase {
  readonly type: 'structureRebuilt';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
}

/**
 * A hidden trap went off, at the middle of its tile. A raider set it off a
 * moment earlier, and from that moment the trap could be seen.
 */
export interface TrapSprungEvent extends EventBase {
  readonly type: 'trapSprung';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
  readonly at: Vec2;
}

/** A Warden re-armed traps that had gone off. They are hidden again. */
export interface TrapsRearmedEvent extends EventBase {
  readonly type: 'trapsRearmed';
  readonly player: PlayerId;
  readonly island: IslandId;
  /** The traps that were re-armed, in rising id order. */
  readonly structures: readonly EntityId[];
  /** What it cost in all. */
  readonly cost: ResourcesView;
}

// ---------------------------------------------------------------------------
// Raids
// ---------------------------------------------------------------------------

/** A raid began with its scout: the horn the defender hears. */
export interface RaidStartedEvent extends EventBase {
  readonly type: 'raidStarted';
  readonly raid: RaidId;
  readonly attackers: readonly PlayerId[];
  readonly defender: PlayerId;
  readonly island: IslandId;
}

/** The scout ended and squads may land. */
export interface RaidAssaultStartedEvent extends EventBase {
  readonly type: 'raidAssaultStarted';
  readonly raid: RaidId;
  readonly island: IslandId;
}

export interface SigilEarnedEvent extends EventBase {
  readonly type: 'sigilEarned';
  readonly raid: RaidId;
  readonly island: IslandId;
  readonly sigil: Sigil;
}

/** A store fell and gave up its share. */
export interface LootTakenEvent extends EventBase {
  readonly type: 'lootTaken';
  readonly raid: RaidId;
  readonly island: IslandId;
  readonly structure: EntityId;
  readonly resource: Resource;
  readonly amount: number;
}

/**
 * A partner joined a raid their team had under way. `attackers` are everyone
 * on it now, the newcomer among them.
 */
export interface RaidJoinedEvent extends EventBase {
  readonly type: 'raidJoined';
  readonly raid: RaidId;
  readonly player: PlayerId;
  readonly attackers: readonly PlayerId[];
  readonly island: IslandId;
}

/**
 * A Warden sounded the retreat from a raid shared with a partner and left it
 * alone. What their skyship brought went home with them, and the raid goes on
 * for the `attackers` still on it.
 */
export interface RaidLeftEvent extends EventBase {
  readonly type: 'raidLeft';
  readonly raid: RaidId;
  readonly player: PlayerId;
  readonly attackers: readonly PlayerId[];
  readonly island: IslandId;
}

export interface RaidEndedEvent extends EventBase {
  readonly type: 'raidEnded';
  readonly raid: RaidId;
  readonly attackers: readonly PlayerId[];
  readonly defender: PlayerId;
  readonly island: IslandId;
  readonly reason: RaidEndReason;
  readonly sigils: readonly Sigil[];
  readonly loot: ResourcesView;
}

/** A stronghold gained its Aegis shield. */
export interface ShieldRaisedEvent extends EventBase {
  readonly type: 'shieldRaised';
  readonly player: PlayerId;
  readonly endsTick: number;
}

// ---------------------------------------------------------------------------
// The army at home
// ---------------------------------------------------------------------------

/** A squad finished training and stands ready to land. */
export interface SquadTrainedEvent extends EventBase {
  readonly type: 'squadTrained';
  readonly player: PlayerId;
  readonly unitType: UnitTypeId;
}

/** An Invocation finished at the Invocation Forge and is ready to cast. */
export interface InvocationPreparedEvent extends EventBase {
  readonly type: 'invocationPrepared';
  readonly player: PlayerId;
  readonly invocation: InvocationTypeId;
}

/** The Research Spire finished: a unit type or an Invocation is at a new level. */
export interface ResearchCompletedEvent extends EventBase {
  readonly type: 'researchCompleted';
  readonly player: PlayerId;
  readonly subject: UnitTypeId | InvocationTypeId;
  readonly level: number;
}

/** A squad left its Warden's army for a Garrison Hall: their own, or their partner's. */
export interface SquadGarrisonedEvent extends EventBase {
  readonly type: 'squadGarrisoned';
  readonly player: PlayerId;
  /** The seat whose Garrison Hall took the squad in. */
  readonly host: PlayerId;
  readonly unitType: UnitTypeId;
}

/** A squad left its Warden's army to ride in a siege unit: their own, or their partner's. */
export interface SquadLoadedEvent extends EventBase {
  readonly type: 'squadLoaded';
  readonly player: PlayerId;
  /** The seat whose siege unit took the squad aboard. */
  readonly host: PlayerId;
  readonly unitType: UnitTypeId;
}

/**
 * Survivors of a raid flew home: so many squads of one unit type, which heal
 * and stand ready again on `readyTick`. One event for each unit type that
 * came home, as the raid ends.
 */
export interface SquadsReturnedEvent extends EventBase {
  readonly type: 'squadsReturned';
  readonly player: PlayerId;
  readonly raid: RaidId;
  readonly unitType: UnitTypeId;
  readonly count: number;
  readonly readyTick: number;
}

// ---------------------------------------------------------------------------
// Squads and units
// ---------------------------------------------------------------------------

/**
 * A squad left the skyship as a comet. It lands at `at` on `landTick`. A
 * Paragon sent on a raid is a comet of its own, with its Paragon type as the
 * `unitType`.
 */
export interface SquadLaunchedEvent extends EventBase {
  readonly type: 'squadLaunched';
  readonly squad: EntityId;
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly landTick: number;
}

/** The comet hit the ground and its units stand up: the landing. */
export interface SquadLandedEvent extends EventBase {
  readonly type: 'squadLanded';
  readonly squad: EntityId;
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly units: readonly EntityId[];
}

/**
 * The squads in a Garrison Hall came out to fight: a raider came close, or the
 * hall fell with them inside. `at` is the spot outside its door that they
 * gather round.
 */
export interface GarrisonSalliedEvent extends EventBase {
  readonly type: 'garrisonSallied';
  readonly structure: EntityId;
  /** The hall's owner. */
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  /** Every unit that came out, in rising id order. */
  readonly units: readonly EntityId[];
}

/**
 * A siege unit died on the island, and the squad it carried came out where it
 * stood. The siege unit's own `unitDied` comes in the same tick. The squad
 * fights on as raiders of the Warden who sent it.
 */
export interface SquadReleasedEvent extends EventBase {
  readonly type: 'squadReleased';
  /** The siege unit, and its unit type. */
  readonly carrier: EntityId;
  readonly carrierType: UnitTypeId;
  /** The squad's id. The units that came out carry it in `squad`. */
  readonly squad: EntityId;
  readonly unitType: UnitTypeId;
  /** The seat that sent the squad. */
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  /** Every unit that came out, in rising id order. */
  readonly units: readonly EntityId[];
}

/**
 * A unit began an attack: the start of its swing or shot. A unit that heals
 * gives it too when it starts to mend, and then `target` is the ally it tends.
 */
export interface UnitAttackedEvent extends EventBase {
  readonly type: 'unitAttacked';
  readonly unit: EntityId;
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly target: EntityId;
}

/**
 * A unit that heals gave hit points back to its allies: the moment its mend
 * takes effect, a wind-up after its `unitAttacked`. There is none when nobody
 * near was wounded any more.
 */
export interface UnitMendedEvent extends EventBase {
  readonly type: 'unitMended';
  /** The unit that heals. */
  readonly unit: EntityId;
  readonly unitType: UnitTypeId;
  readonly island: IslandId;
  /** The ally it tends, and where that ally is: the middle of the mend. */
  readonly target: EntityId;
  readonly at: Vec2;
  /** Every unit that got hit points back, in rising id order. */
  readonly units: readonly EntityId[];
}

/** A unit took damage: the hit. `hp` is what it has left. */
export interface UnitDamagedEvent extends EventBase {
  readonly type: 'unitDamaged';
  readonly unit: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly amount: number;
  readonly hp: number;
  readonly source: EntityId | null;
}

/** A unit was thrown by a blast, a shockwave or a Launch Plate. */
export interface UnitKnockedBackEvent extends EventBase {
  readonly type: 'unitKnockedBack';
  readonly unit: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
  /** The way it was thrown. */
  readonly direction: Angle;
  /** How fast, in tiles a second. */
  readonly speed: Fixed;
}

/**
 * A unit went past walls without breaking them. A `leap` is an arc through the
 * air: the unit is `airborne` from this tick and comes down on `landTick`. A
 * `blink` is over at once: the unit is at `to` already, and `landTick` is this
 * tick.
 */
export interface UnitCrossedWallEvent extends EventBase {
  readonly type: 'unitCrossedWall';
  readonly unit: EntityId;
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly island: IslandId;
  readonly way: 'leap' | 'blink';
  /** Where it set off. */
  readonly from: Vec2;
  /** Where it comes down, on open ground beyond the walls. */
  readonly to: Vec2;
  readonly landTick: number;
}

/** How a unit left the fight. */
export type UnitDeathCause = 'slain' | 'fell' | 'crushed' | 'retreated' | 'faded';

/**
 * A unit left the fight. `fell` means it went over the rim, `crushed` that a
 * toppling structure landed on it, `retreated` that it left alive when the
 * raid ended: a raider flew home, and a defender went back into its Garrison
 * Hall. `faded` is a phantom whose time was up, or whose raid ended.
 */
export interface UnitDiedEvent extends EventBase {
  readonly type: 'unitDied';
  readonly unit: EntityId;
  readonly unitType: UnitTypeId | ParagonTypeId;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly cause: UnitDeathCause;
}

/** A unit or a defense let fly a shot. It reaches `to` on `landTick`. */
export interface ProjectileFiredEvent extends EventBase {
  readonly type: 'projectileFired';
  readonly projectile: EntityId;
  readonly visual: string;
  readonly island: IslandId;
  /** The unit or structure that fired. 0 when neither did, as with a Starstrike. */
  readonly source: EntityId;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly landTick: number;
}

/** A shot arrived. */
export interface ProjectileLandedEvent extends EventBase {
  readonly type: 'projectileLanded';
  readonly projectile: EntityId;
  readonly visual: string;
  readonly island: IslandId;
  readonly at: Vec3;
}

/**
 * A Hardlight Wall stopped a shot of its foes on the way. The shot is over:
 * its `projectileLanded`, at the same spot, comes just before, and it does no
 * harm. An instant shot that would cross the wall is stopped the same way, on
 * the tick it is fired.
 */
export interface ShotBlockedEvent extends EventBase {
  readonly type: 'shotBlocked';
  readonly projectile: EntityId;
  readonly visual: string;
  readonly island: IslandId;
  /** The zone of the wall that stopped it. */
  readonly zone: EntityId;
  /** Where it met the wall, at the height it had reached. */
  readonly at: Vec3;
}

/**
 * A wind bent a shot in flight: a Gale Horn's blow or a Gust's beat. The shot
 * flies on from where it is, and drifts along the wind for the rest of its
 * flight: its `to` in the state moves to where it now comes down, and its
 * `from` moves so that where it is now stays where it is. It no longer
 * follows the unit or structure it was fired at, and strikes whatever is
 * where it comes down.
 */
export interface ShotBentEvent extends EventBase {
  readonly type: 'shotBent';
  readonly projectile: EntityId;
  readonly visual: string;
  readonly island: IslandId;
  /** Where it was when the wind took it, at its height. */
  readonly at: Vec3;
  /** Where it now comes down. */
  readonly to: Vec3;
  /** The way the wind blows. */
  readonly direction: Angle;
}

/**
 * A breath or a wave fanned out and struck everything in its way: an attack
 * whose `delivery` is a cone. It is over on this tick. What it did follows
 * as `unitDamaged`, `unitKnockedBack` and `structureDamaged`.
 */
export interface ConeStruckEvent extends EventBase {
  readonly type: 'coneStruck';
  /** The name from the attack's `delivery`, for its look and sound. */
  readonly visual: string;
  readonly island: IslandId;
  /** The unit or structure it came from. */
  readonly source: EntityId;
  /** Where it starts: the place its source's shots leave from. */
  readonly from: Vec3;
  /** The way it goes, along the ground. */
  readonly direction: Angle;
  /** How far it reaches from `from`, along the ground. */
  readonly length: Fixed;
  /** How wide it is at its far end. At `from` it is a point. */
  readonly width: Fixed;
}

/**
 * A structure's weapon began an attack that has a wind-up: a defense takes
 * aim, a Gale Horn draws breath, a Repulsor Pylon's ring starts to drop. The
 * attack lands on `strikeTick`: a shot leaves, or a cone or a pulse strikes.
 * Nothing follows if the structure falls before then, or if a weapon that
 * aims has lost its target by then. A weapon with no wind-up gives no such
 * event: its shot or its strike is the first that is heard of it.
 */
export interface StructureWindupEvent extends EventBase {
  readonly type: 'structureWindup';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
  /**
   * The raider that set it off: the one it aims at, or for a weapon that does
   * not aim, the nearest one in its reach.
   */
  readonly target: EntityId;
  /** The tick on which the attack lands. */
  readonly strikeTick: number;
}

/**
 * A shockwave went out all round a structure and struck everything it
 * reached: a weapon whose `delivery` is a pulse. It is over on this tick. What
 * it did follows as `unitDamaged` and `unitKnockedBack`. It comes even when
 * nobody was left in its reach.
 */
export interface PulseStruckEvent extends EventBase {
  readonly type: 'pulseStruck';
  /** The name from the weapon's `delivery`, for its look and sound. */
  readonly visual: string;
  readonly island: IslandId;
  /** The structure it came from. */
  readonly source: EntityId;
  /** The middle of the structure, on the ground. */
  readonly at: Vec2;
  /** How far it reaches from `at`, along the ground. */
  readonly radius: Fixed;
}

/**
 * Lightning struck a raider and leapt on to others near it, or a beam struck
 * one and split to others: a weapon whose `delivery` is a chain. It is over on
 * this tick. What it did follows as `unitDamaged`, one for each raider it
 * struck.
 */
export interface ChainStruckEvent extends EventBase {
  readonly type: 'chainStruck';
  /** The name from the weapon's `delivery`, for its look and sound. */
  readonly visual: string;
  readonly island: IslandId;
  /** The structure it came from. */
  readonly source: EntityId;
  /**
   * Everyone it struck, in the order it reached them: the raider the weapon
   * was aimed at first, then each one it leapt to. Never empty. Each link is
   * one stroke to draw, from `from` to `at`. `at` is the middle of that
   * raider's body as it was struck. `from` is where the stroke starts: for the
   * first link the place the structure's shots leave from, and for every
   * other the `at` of the raider it leapt from, which is the link before, or
   * the first link for a beam that forks.
   */
  readonly links: readonly {
    readonly unit: EntityId;
    readonly from: Vec3;
    readonly at: Vec3;
  }[];
}

/**
 * A defense that lay in wait showed itself: an Ambush Coil starts to rise.
 * Raiders can see it, aim at it and harm it from this tick, and it takes up
 * room on the ground. Its `hidden` is false until the raid is over.
 */
export interface StructureWokeEvent extends EventBase {
  readonly type: 'structureWoke';
  readonly structure: EntityId;
  readonly structureType: StructureTypeId;
  readonly island: IslandId;
  /** The tick on which it has risen: its weapon can begin an attack from then on. */
  readonly readyTick: number;
}

// ---------------------------------------------------------------------------
// Powers
// ---------------------------------------------------------------------------

/** A Warden cast an Invocation on the island they are raiding. */
export interface InvocationCastEvent extends EventBase {
  readonly type: 'invocationCast';
  readonly player: PlayerId;
  readonly invocation: InvocationTypeId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly direction: Angle | null;
}

/**
 * A Paragon began to use a power: the start of the cast. The effect follows
 * after the power's `windupMs`, unless the Paragon is thrown or stunned first.
 */
export interface ParagonPowerUsedEvent extends EventBase {
  readonly type: 'paragonPowerUsed';
  readonly player: PlayerId;
  readonly paragon: ParagonTypeId;
  readonly unit: EntityId;
  readonly power: AbilityId;
  readonly slot: 0 | 1 | 2;
  readonly island: IslandId;
  /** Where the Paragon stood. */
  readonly from: Vec2;
  /** Where it aimed. Null for powers with no aim. */
  readonly at: Vec2 | null;
}

/**
 * A Paragon streaked from one spot to another in an instant, and struck what
 * it met: Vessa Kirin's Lightning Dash, or one leap of her Tempest Run. It
 * stands at `to` from this tick on.
 */
export interface ParagonDashedEvent extends EventBase {
  readonly type: 'paragonDashed';
  readonly player: PlayerId;
  readonly paragon: ParagonTypeId;
  readonly unit: EntityId;
  /** The power that carried it. */
  readonly power: AbilityId;
  readonly island: IslandId;
  readonly from: Vec2;
  readonly to: Vec2;
  /**
   * The units and structures it struck, in rising id order. Empty when it
   * struck nothing. Each struck one has its own `unitDamaged` or
   * `structureDamaged` as well.
   */
  readonly struck: readonly EntityId[];
}

/** A Warden used a power on a stronghold. It takes effect at once. */
export interface WardenPowerUsedEvent extends EventBase {
  readonly type: 'wardenPowerUsed';
  readonly player: PlayerId;
  readonly power: WardenPowerId;
  readonly island: IslandId;
  readonly at: Vec2 | null;
  readonly structure: EntityId | null;
}

/** A fallen Paragon came back at its Sanctum. */
export interface ParagonRevivedEvent extends EventBase {
  readonly type: 'paragonRevived';
  readonly player: PlayerId;
  readonly paragon: ParagonTypeId;
  readonly unit: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
}

// ---------------------------------------------------------------------------
// Sky-Drops & War Orders
// ---------------------------------------------------------------------------

/** A glowing Sky-Drop relic crashed onto an island. */
export interface SkyDropLandedEvent extends EventBase {
  readonly type: 'skyDropLanded';
  readonly drop: EntityId;
  readonly island: IslandId;
  readonly kind: SkyDropKind;
  readonly at: Vec2;
  readonly amount: number;
}

/** A Warden shattered and claimed a Sky-Drop relic on their island. */
export interface SkyDropClaimedEvent extends EventBase {
  readonly type: 'skyDropClaimed';
  readonly drop: EntityId;
  readonly player: PlayerId;
  readonly island: IslandId;
  readonly kind: SkyDropKind;
  readonly at: Vec2;
  readonly amount: number;
}

/** A Warden completed their active tactical War Order and claimed its reward. */
export interface WarOrderCompletedEvent extends EventBase {
  readonly type: 'warOrderCompleted';
  readonly player: PlayerId;
  readonly serial: number;
  readonly kind: WarOrderKind;
  readonly reward: ResourcesView;
}

/** A Warden upgraded one or more walls or gates in a single batch. */
export interface StructuresUpgradedEvent extends EventBase {
  readonly type: 'structuresUpgraded';
  readonly player: PlayerId;
  readonly island: IslandId;
  /** The walls/gates that were upgraded, in the order they were raised. */
  readonly structures: readonly EntityId[];
  /** Total resources spent on the batch. */
  readonly cost: ResourcesView;
}

/** A Warden sent resources directly to a teammate. */
export interface ResourcesSentEvent extends EventBase {
  readonly type: 'resourcesSent';
  readonly from: PlayerId;
  readonly to: PlayerId;
  readonly resource: Resource;
  /** Amount requested/sent by the sender. */
  readonly amount: number;
  /** Amount actually transferred after clamping to the recipient's storage. */
  readonly received: number;
}

/** A Warden lent a free Wisp to a teammate (`to !== null`) or recalled it (`to === null`). */
export interface WispLentEvent extends EventBase {
  readonly type: 'wispLent';
  readonly from: PlayerId;
  readonly to: PlayerId | null;
}

/** A Warden launched emergency reinforcement squads to defend a partner's raided stronghold. */
export interface AllyReinforcedEvent extends EventBase {
  readonly type: 'allyReinforced';
  readonly player: PlayerId;
  readonly island: IslandId;
  readonly unitType: UnitTypeId;
  readonly squad: EntityId;
  readonly at: Vec2;
  readonly landTick: number;
}

/** A Warden recalled their aiding Paragon and surviving reinforcement squads home from a partner's island. */
export interface AidRecalledEvent extends EventBase {
  readonly type: 'aidRecalled';
  readonly player: PlayerId;
  readonly island: IslandId;
}

/** Coordinated teammates triggered a Team Combo Burst during a joint raid. */
export interface TeamBondBurstEvent extends EventBase {
  readonly type: 'teamBondBurst';
  readonly raid: RaidId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly healedUnits: readonly EntityId[];
  readonly comboCount: number;
}

// ---------------------------------------------------------------------------
// Shattersky 2.0: Combos, Parries, Bosses, Hazards, Rim Crumbles & Expedition
// ---------------------------------------------------------------------------

/** Two synergistic abilities reacted into an elemental combo explosion. */
export interface ComboTriggeredEvent extends EventBase {
  readonly type: 'comboTriggered';
  readonly kind: ComboKind;
  readonly owner: PlayerId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly radius: Fixed;
  readonly affected: readonly EntityId[];
}

/** A defender timed Ward within the 250ms Perfect-Ward parry window. */
export interface PerfectWardEvent extends EventBase {
  readonly type: 'perfectWard';
  readonly defender: PlayerId;
  readonly island: IslandId;
  readonly structure: EntityId;
  readonly at: Vec2;
  readonly refundedAether: number;
  readonly knockedBack: readonly EntityId[];
}

/** An attacker fired their 1-charge mid-raid Rally Flare to redirect squads. */
export interface RallyFlareUsedEvent extends EventBase {
  readonly type: 'rallyFlareUsed';
  readonly player: PlayerId;
  readonly raid: RaidId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly target: EntityId | null;
}

/** A Biome Boss Titan shifted phases (70%/35% HP) or exposed its weak point. */
export interface BossPhaseShiftEvent extends EventBase {
  readonly type: 'bossPhaseShift';
  readonly boss: EntityId;
  readonly bossId: BossTitanId;
  readonly island: IslandId;
  readonly phase: 1 | 2 | 3;
  readonly weakPointExposed: boolean;
  readonly at: Vec2;
}

/** A heavy blast or topple sheared a chunk off the island's outer cliff rim. */
export interface RimCrumbleEvent extends EventBase {
  readonly type: 'rimCrumble';
  readonly crumble: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly radius: Fixed;
}

/** A toppling tall structure knocked down an adjacent tall structure in a domino chain. */
export interface ChainToppleEvent extends EventBase {
  readonly type: 'chainTopple';
  readonly fromStructure: EntityId;
  readonly toStructure: EntityId;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly direction: Angle;
}

/** An interactive biome environmental hazard pulsed across an island zone. */
export interface BiomeHazardPulseEvent extends EventBase {
  readonly type: 'biomeHazardPulse';
  readonly hazard: EntityId;
  readonly kind: BiomeHazardKind;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly radius: Fixed;
  readonly direction: Angle | null;
}

/** A mid-match contested World Event spawned or was claimed by a Warden. */
export interface WorldEventTriggeredEvent extends EventBase {
  readonly type: 'worldEventTriggered';
  readonly eventId: EntityId;
  readonly kind: WorldEventKind;
  readonly island: IslandId;
  readonly at: Vec2;
  readonly claimedBy: PlayerId | null;
  readonly renownReward: number;
}

/** A Warden drafted a Roguelite Sky-Expedition relic between stages. */
export interface RelicDraftedEvent extends EventBase {
  readonly type: 'relicDrafted';
  readonly player: PlayerId;
  readonly relicId: string;
  readonly stage: number;
}

// ---------------------------------------------------------------------------
// The full set
// ---------------------------------------------------------------------------

/** Everything the simulation can report. */
export type SimEvent =
  | CommandRejectedEvent
  | MatchPhaseChangedEvent
  | RenownChangedEvent
  | StructurePlacedEvent
  | StructureMovedEvent
  | StructureModeSetEvent
  | StructureRemovedEvent
  | StructureUpgradeStartedEvent
  | StructureCompletedEvent
  | StructuresUpgradedEvent
  | AscendedEvent
  | StructureDamagedEvent
  | StructureDestroyedEvent
  | StructureRebuiltEvent
  | TrapSprungEvent
  | TrapsRearmedEvent
  | RaidStartedEvent
  | RaidAssaultStartedEvent
  | SigilEarnedEvent
  | LootTakenEvent
  | RaidEndedEvent
  | RaidJoinedEvent
  | RaidLeftEvent
  | ShieldRaisedEvent
  | SquadTrainedEvent
  | InvocationPreparedEvent
  | ResearchCompletedEvent
  | SquadGarrisonedEvent
  | SquadLoadedEvent
  | SquadsReturnedEvent
  | SquadLaunchedEvent
  | SquadLandedEvent
  | GarrisonSalliedEvent
  | SquadReleasedEvent
  | UnitAttackedEvent
  | UnitDamagedEvent
  | UnitKnockedBackEvent
  | UnitCrossedWallEvent
  | UnitMendedEvent
  | UnitDiedEvent
  | ProjectileFiredEvent
  | ProjectileLandedEvent
  | ShotBlockedEvent
  | ShotBentEvent
  | ConeStruckEvent
  | StructureWindupEvent
  | PulseStruckEvent
  | ChainStruckEvent
  | StructureWokeEvent
  | InvocationCastEvent
  | ParagonPowerUsedEvent
  | ParagonDashedEvent
  | WardenPowerUsedEvent
  | ParagonRevivedEvent
  | SkyDropLandedEvent
  | SkyDropClaimedEvent
  | WarOrderCompletedEvent
  | ResourcesSentEvent
  | WispLentEvent
  | AllyReinforcedEvent
  | AidRecalledEvent
  | TeamBondBurstEvent
  | ComboTriggeredEvent
  | PerfectWardEvent
  | RallyFlareUsedEvent
  | BossPhaseShiftEvent
  | RimCrumbleEvent
  | ChainToppleEvent
  | BiomeHazardPulseEvent
  | WorldEventTriggeredEvent
  | RelicDraftedEvent;

/** The name of an event, for example `squadLanded`. */
export type SimEventType = SimEvent['type'];

/** The event with a given name. */
export type SimEventOf<T extends SimEventType> = Extract<SimEvent, { readonly type: T }>;

/** Every event name, in a fixed order. */
export const EVENT_TYPES = [
  'commandRejected',
  'matchPhaseChanged',
  'renownChanged',
  'structurePlaced',
  'structureMoved',
  'structureRemoved',
  'structureUpgradeStarted',
  'structureCompleted',
  'structuresUpgraded',
  'ascended',
  'structureDamaged',
  'structureDestroyed',
  'structureRebuilt',
  'trapSprung',
  'trapsRearmed',
  'raidStarted',
  'raidAssaultStarted',
  'sigilEarned',
  'lootTaken',
  'raidEnded',
  'shieldRaised',
  'squadTrained',
  'invocationPrepared',
  'researchCompleted',
  'squadGarrisoned',
  'squadLoaded',
  'squadsReturned',
  'squadLaunched',
  'squadLanded',
  'garrisonSallied',
  'squadReleased',
  'unitAttacked',
  'unitMended',
  'unitDamaged',
  'unitKnockedBack',
  'unitCrossedWall',
  'unitDied',
  'projectileFired',
  'projectileLanded',
  'coneStruck',
  'structureWindup',
  'pulseStruck',
  'chainStruck',
  'structureWoke',
  'invocationCast',
  'paragonPowerUsed',
  'paragonDashed',
  'wardenPowerUsed',
  'paragonRevived',
  'raidJoined',
  'raidLeft',
  'structureModeSet',
  'shotBlocked',
  'shotBent',
  'skyDropLanded',
  'skyDropClaimed',
  'warOrderCompleted',
  'resourcesSent',
  'wispLent',
  'allyReinforced',
  'aidRecalled',
  'teamBondBurst',
  'comboTriggered',
  'perfectWard',
  'rallyFlareUsed',
  'bossPhaseShift',
  'rimCrumble',
  'chainTopple',
  'biomeHazardPulse',
  'worldEventTriggered',
  'relicDrafted',
] as const satisfies readonly SimEventType[];

// Compile-time guard: adding to SimEvent without updating EVENT_TYPES fails typecheck.
type MissingEventType = Exclude<SimEventType, (typeof EVENT_TYPES)[number]>;
const _assertNoMissingEvents: MissingEventType extends never ? true : never = true;
void _assertNoMissingEvents;
