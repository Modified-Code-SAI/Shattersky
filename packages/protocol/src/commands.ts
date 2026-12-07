/**
 * Commands: the first half of interface 1.
 *
 * A command is one thing a player (or a bot) asks the simulation to do. It is
 * the only way anything outside the simulation can change the game. Commands
 * are small plain objects, safe to send as JSON, and a replay is nothing more
 * than the list of commands with the tick each one ran on.
 *
 * The simulation checks every command when it runs. A command that is not
 * allowed changes nothing and produces a `commandRejected` event.
 *
 * To add or change a command, follow "Changing an interface" in
 * docs/interfaces.md.
 */
import type {
  EntityId,
  InvocationTypeId,
  PlayerId,
  StructureTypeId,
  UnitTypeId,
  WardenPowerId,
} from './ids.ts';
import type { Angle, Facing, TilePos, Vec2 } from './space.ts';

// ---------------------------------------------------------------------------
// Building the stronghold
// ---------------------------------------------------------------------------

/**
 * Place a new structure on your own island. Walls are placed one tile at a
 * time. In a match it is paid for at once, and a structure with a build time
 * takes one free Wisp until it is finished. In the Proving ground and the
 * campaign it is free and stands at once.
 */
export interface PlaceStructureCommand {
  readonly type: 'placeStructure';
  readonly structureType: StructureTypeId;
  /** The tile under the structure's south-west corner. */
  readonly tile: TilePos;
  readonly facing: Facing;
}

/** Move one of your structures to another spot. */
export interface MoveStructureCommand {
  readonly type: 'moveStructure';
  readonly structure: EntityId;
  readonly tile: TilePos;
  readonly facing: Facing;
}

/**
 * Take one of your structures off your island for good. The Starheart cannot
 * be removed.
 */
export interface RemoveStructureCommand {
  readonly type: 'removeStructure';
  readonly structure: EntityId;
}

/**
 * Raise a structure one level, up to your Ascension tier. On the Starheart
 * this is Ascension, at the cost and time of the next tier. It takes one free
 * Wisp, and the structure does not work until it is done.
 */
export interface UpgradeStructureCommand {
  readonly type: 'upgradeStructure';
  readonly structure: EntityId;
}

/**
 * Switch a defense between its modes, for example the Aether Repeater's long
 * reach on the ground and its shorter one that takes in the air too. `mode` is
 * the id of one of the structure's `modes` in the game data, and anything else
 * is `unknownType`. It is done at once, costs nothing and needs no Wisp, and
 * it can be done to a structure that is being built or lies in ruins. Not
 * while your stronghold is under raid.
 */
export interface SetStructureModeCommand {
  readonly type: 'setStructureMode';
  readonly structure: EntityId;
  readonly mode: string;
}

/**
 * Re-arm every sprung trap you can afford, in the order they were built. It is
 * done at once and needs no Wisp. Not while your stronghold is under raid.
 */
export interface RearmTrapsCommand {
  readonly type: 'rearmTraps';
}

// ---------------------------------------------------------------------------
// Raising the army
// ---------------------------------------------------------------------------

/**
 * Train one squad at the War Hall. It is paid for at once and joins the
 * training queue, where squads are trained one after another.
 */
export interface TrainSquadCommand {
  readonly type: 'trainSquad';
  readonly unitType: UnitTypeId;
}

/**
 * Prepare one Invocation at the Invocation Forge. It is paid for at once and
 * joins the Forge's queue, where Invocations are prepared one after another.
 * The Forge's level says how many you may carry, counting the ones in the queue.
 */
export interface PrepareInvocationCommand {
  readonly type: 'prepareInvocation';
  readonly invocation: InvocationTypeId;
}

/**
 * Start researching the next level of a unit type or an Invocation at the
 * Research Spire. It is paid for at once. One thing is researched at a time,
 * and a level can go no higher than your Ascension tier.
 */
export interface StartResearchCommand {
  readonly type: 'startResearch';
  readonly subject: UnitTypeId | InvocationTypeId;
}

/**
 * Send one ready squad to a Garrison Hall: your own, or your partner's. It
 * leaves your army for good and stands in the hall, where it takes the hall's
 * capacity instead of yours. Not while that stronghold is under raid.
 */
export interface GarrisonSquadCommand {
  readonly type: 'garrisonSquad';
  readonly unitType: UnitTypeId;
  /** The seat whose Garrison Hall receives the squad. */
  readonly host: PlayerId;
}

/**
 * Send one ready squad to ride in a siege unit: your own, or your partner's.
 * It leaves your army for good. The siege unit takes it along on its next
 * raid and lets it out where it dies. Not while that Warden is away on a raid.
 */
export interface LoadSquadCommand {
  readonly type: 'loadSquad';
  readonly unitType: UnitTypeId;
  /** The seat whose siege unit takes the squad aboard. */
  readonly host: PlayerId;
}

// ---------------------------------------------------------------------------
// Raiding
// ---------------------------------------------------------------------------

/**
 * Launch the skyship at a rival. Scouting starts at once, the target's layout
 * locks, and the assault follows. In a team match, naming the rival your
 * partner is already raiding joins that raid.
 */
export interface StartRaidCommand {
  readonly type: 'startRaid';
  readonly target: PlayerId;
}

/** What a squad should hit first: a structure, or a spot to walk to. */
export type SquadTarget =
  | { readonly kind: 'structure'; readonly structure: EntityId }
  | { readonly kind: 'point'; readonly at: Vec2 };

/**
 * Land one ready squad in the landing ring of the island you are raiding. It
 * falls as a comet and arrives a moment later.
 */
export interface LandSquadCommand {
  readonly type: 'landSquad';
  readonly unitType: UnitTypeId;
  /** Where the squad lands. Must be inside the landing ring. */
  readonly at: Vec2;
  /** The squad's first target. Null lets the squad choose for itself. */
  readonly firstTarget: SquadTarget | null;
}

/**
 * Land your Paragon in the landing ring of the island you are raiding. It
 * leaves your own stronghold at once and comes down as a comet, like a squad.
 * When the raid ends it is home again.
 */
export interface LandParagonCommand {
  readonly type: 'landParagon';
  readonly at: Vec2;
}

/** Cast one prepared Invocation anywhere on the island you are raiding. */
export interface CastInvocationCommand {
  readonly type: 'castInvocation';
  readonly invocation: InvocationTypeId;
  readonly at: Vec2;
  /** The aim, for Invocations with a direction such as Gust. Null otherwise. */
  readonly direction: Angle | null;
}

/**
 * An order for your Paragon: walk somewhere, or attack something. The target
 * of an attack is an enemy unit, or on a raid one of the structures there.
 * With no order a Paragon fights on its own: at home it goes for raiders that
 * come near, and on a raid for the nearest structure.
 */
export type ParagonOrder =
  | { readonly kind: 'move'; readonly to: Vec2 }
  | { readonly kind: 'attack'; readonly target: EntityId };

/** Steer your Paragon, at home or on a raid. */
export interface OrderParagonCommand {
  readonly type: 'orderParagon';
  readonly order: ParagonOrder;
}

/** Use one of your Paragon's three powers. */
export interface UseParagonPowerCommand {
  readonly type: 'useParagonPower';
  /** 0 is the first power, 1 the second, 2 the ultimate. */
  readonly slot: 0 | 1 | 2;
  /**
   * The spot aimed at. Null for powers that need no aim. A spot beyond the
   * power's range is brought back to the edge of it.
   */
  readonly at: Vec2 | null;
  /** The thing aimed at. Null for powers that need no target. */
  readonly target: EntityId | null;
}

/**
 * Sound the retreat: end your raid now and bring the survivors home. In a raid
 * shared with a partner, you leave it alone, with all your skyship brought,
 * and the raid goes on for your partner.
 */
export interface RetreatCommand {
  readonly type: 'retreat';
}

// ---------------------------------------------------------------------------
// Defending
// ---------------------------------------------------------------------------

/** Use a Warden power on your own stronghold, or on your partner's. */
export interface UseWardenPowerCommand {
  readonly type: 'useWardenPower';
  readonly power: WardenPowerId;
  /** The seat whose stronghold it is used on. */
  readonly island: PlayerId;
  /** The spot aimed at. Null for powers aimed at a structure. */
  readonly at: Vec2 | null;
  /** The structure aimed at. Null for powers aimed at a spot. */
  readonly structure: EntityId | null;
}

/** Claim a glowing Sky-Drop relic that landed on your own island. */
export interface ClaimSkyDropCommand {
  readonly type: 'claimSkyDrop';
  readonly drop: EntityId;
}

// ---------------------------------------------------------------------------
// The full set
// ---------------------------------------------------------------------------

/** Everything a player can ask the simulation to do. */
export type Command =
  | PlaceStructureCommand
  | MoveStructureCommand
  | RemoveStructureCommand
  | UpgradeStructureCommand
  | SetStructureModeCommand
  | RearmTrapsCommand
  | TrainSquadCommand
  | PrepareInvocationCommand
  | StartResearchCommand
  | GarrisonSquadCommand
  | LoadSquadCommand
  | StartRaidCommand
  | LandSquadCommand
  | LandParagonCommand
  | CastInvocationCommand
  | OrderParagonCommand
  | UseParagonPowerCommand
  | RetreatCommand
  | UseWardenPowerCommand
  | ClaimSkyDropCommand;

/** The name of a command, for example `landSquad`. */
export type CommandType = Command['type'];

/** Every command name, in a fixed order. */
export const COMMAND_TYPES = [
  'placeStructure',
  'moveStructure',
  'removeStructure',
  'upgradeStructure',
  'setStructureMode',
  'rearmTraps',
  'trainSquad',
  'prepareInvocation',
  'startResearch',
  'garrisonSquad',
  'loadSquad',
  'startRaid',
  'landSquad',
  'landParagon',
  'castInvocation',
  'orderParagon',
  'useParagonPower',
  'retreat',
  'useWardenPower',
  'claimSkyDrop',
] as const satisfies readonly CommandType[];

/** A command together with who sent it. */
export interface PlayerCommand {
  /** The seat that sent it. The server fills this in; a client cannot choose it. */
  readonly player: PlayerId;
  /**
   * The sender's own running count, starting at 1. A `commandRejected` event
   * carries it back so the sender knows which request failed.
   */
  readonly seq: number;
  readonly command: Command;
}

/** Why the simulation refused a command. */
export type RejectReason =
  /** The simulation does not carry out this command yet. */
  | 'notImplemented'
  /** The command is not well formed, for example a position that is not a whole number. */
  | 'malformed'
  /** The match is over. */
  | 'matchEnded'
  /** The seat, type or target named in the command does not exist. */
  | 'unknownPlayer'
  | 'unknownType'
  | 'unknownTarget'
  /** The thing named belongs to someone else. */
  | 'notYours'
  /** Founding is a truce: nobody can raid yet. */
  | 'truce'
  /** You are already on a raid. */
  | 'alreadyRaiding'
  /** Someone outside your team is already raiding that stronghold. */
  | 'targetUnderRaid'
  /** That stronghold is behind its Aegis shield. */
  | 'targetShielded'
  /** That stronghold is still rebuilding after its last raid. */
  | 'targetInRuins'
  /** You are not raiding, or the raid is not in its assault. */
  | 'notRaiding'
  /** Building and moving are locked while your stronghold is raided. */
  | 'underRaid'
  | 'outsideLandingRing'
  | 'outsideBuildArea'
  | 'tileOccupied'
  | 'noSquadReady'
  /** You have none of that Invocation prepared. */
  | 'noInvocationReady'
  | 'notEnoughResources'
  /** Every one of your Wisps is busy building. */
  | 'noWispFree'
  /** The structure is being built or upgraded, or lies in ruins. */
  | 'structureBusy'
  /** Your army has no room for another squad. */
  | 'armyFull'
  /**
   * In a raid shared with a partner, each Warden may land squads worth half
   * their army capacity, and this squad would take you past your half.
   */
  | 'jointRaidLimit'
  /**
   * A building this needs is not standing and working: a War Hall to train a
   * squad, an Invocation Forge to prepare an Invocation, a Research Spire to
   * research, a Garrison Hall to take in a squad. The `commandRejected` event
   * names the command, which says which building.
   */
  | 'needsStructure'
  /**
   * The building this needs stands and works, but at too low a level: a War
   * Hall trains only the troops of its level's tier and below, so a troop of
   * tier III needs a War Hall of level 3 or more. Upgrade it.
   */
  | 'needsUpgrade'
  /** None of your traps has gone off, so there is nothing to re-arm. */
  | 'nothingToRearm'
  /** You carry as many Invocations as your Invocation Forge allows, counting those being prepared. */
  | 'invocationsFull'
  /** The Garrison Hall has no room for that squad. A siege unit never fits in one. */
  | 'garrisonFull'
  /** You have as many siege units as you may: ready, in training, away and healing. */
  | 'siegeSlotTaken'
  /** That Warden has no siege unit standing ready at home to take a squad aboard. */
  | 'noSiegeUnit'
  /**
   * The siege unit has no room for that squad: it carries one already, or the
   * squad is too large for it, or is a siege unit itself.
   */
  | 'siegeFull'
  /** The Research Spire is busy: one thing is researched at a time. */
  | 'alreadyResearching'
  /**
   * It cannot be done just now: a power or the skyship is recharging, or your
   * Paragon has fallen, is in the air, is stunned or is busy with another power.
   */
  | 'onCooldown'
  /** Isolde Wren's Hurl: no fallen building lies near enough to her to lift. */
  | 'noWreckage'
  | 'limitReached'
  /**
   * Your Ascension tier does not unlock it yet, or it is the Starheart, which
   * stays. `limitReached` is for a count or a level that can go no higher.
   */
  | 'locked';

/** Every reason, in a fixed order. */
export const REJECT_REASONS = [
  'notImplemented',
  'malformed',
  'matchEnded',
  'unknownPlayer',
  'unknownType',
  'unknownTarget',
  'notYours',
  'truce',
  'alreadyRaiding',
  'targetUnderRaid',
  'targetShielded',
  'targetInRuins',
  'notRaiding',
  'underRaid',
  'outsideLandingRing',
  'outsideBuildArea',
  'tileOccupied',
  'noSquadReady',
  'noInvocationReady',
  'notEnoughResources',
  'noWispFree',
  'structureBusy',
  'armyFull',
  'needsStructure',
  'nothingToRearm',
  'invocationsFull',
  'garrisonFull',
  'siegeSlotTaken',
  'noSiegeUnit',
  'siegeFull',
  'alreadyResearching',
  'onCooldown',
  'limitReached',
  'locked',
  'jointRaidLimit',
  'noWreckage',
  'needsUpgrade',
] as const satisfies readonly RejectReason[];

// Compile-time guard: adding to Command or RejectReason without updating the fixed lists fails typecheck.
type MissingCommandType = Exclude<CommandType, (typeof COMMAND_TYPES)[number]>;
type MissingRejectReason = Exclude<RejectReason, (typeof REJECT_REASONS)[number]>;
const _assertNoMissingCommands: MissingCommandType extends never ? true : never = true;
const _assertNoMissingReasons: MissingRejectReason extends never ? true : never = true;
void _assertNoMissingCommands;
void _assertNoMissingReasons;
