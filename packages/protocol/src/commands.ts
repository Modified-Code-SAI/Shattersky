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
  Resource,
  StructureTypeId,
  UnitTypeId,
  WardenPowerId,
} from './ids.ts';
import type { Angle, Facing, TilePos, Vec2 } from './space.ts';
import { TARGET_PRIORITIES, type TargetPriority } from './state.ts';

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
// Queue, structure & army management
// ---------------------------------------------------------------------------

/**
 * Cancel an in-progress construction or upgrade on your own island, refunding
 * 75% of its cost (clamped to storage). Cancelling an unbuilt level-1 structure
 * removes it; cancelling an upgrade returns it to active at its current level.
 * Not while your stronghold is under raid.
 */
export interface CancelWorkCommand {
  readonly type: 'cancelWork';
  readonly structure: EntityId;
}

/**
 * Cancel a queued squad in the War Hall training queue with a 100% refund
 * (clamped to storage). Null cancels the last queued squad.
 */
export interface CancelTrainingCommand {
  readonly type: 'cancelTraining';
  /** 0-based index into `player.training`, or null to cancel the last queued squad. */
  readonly index: number | null;
}

/**
 * Cancel a queued Invocation in the Invocation Forge queue with a 100% refund
 * (clamped to storage). Null cancels the last queued Invocation.
 */
export interface CancelInvocationCommand {
  readonly type: 'cancelInvocation';
  /** 0-based index into `player.preparing`, or null to cancel the last queued Invocation. */
  readonly index: number | null;
}

/**
 * Cancel active research in the Research Spire, refunding 75% of its cost
 * (clamped to storage).
 */
export interface CancelResearchCommand {
  readonly type: 'cancelResearch';
}

/**
 * Dismiss one ready squad of `unitType` from your army to free army capacity
 * (or a siege slot). Not while you are away on a raid.
 */
export interface DismissSquadCommand {
  readonly type: 'dismissSquad';
  readonly unitType: UnitTypeId;
}

/**
 * Unload one squad of `unitType` from your Garrison Hall back into your army,
 * if army capacity allows and your stronghold is not under raid.
 */
export interface UnloadGarrisonCommand {
  readonly type: 'unloadGarrison';
  readonly unitType: UnitTypeId;
}

/**
 * Unload one carried squad of `unitType` from your Siege Tortoise back into
 * your army, if army capacity allows and you are not away on a raid.
 */
export interface UnloadSiegeCommand {
  readonly type: 'unloadSiege';
  readonly unitType: UnitTypeId;
}

/**
 * Set the targeting priority of one of your single-target defense structures.
 * Done at once, costs nothing and needs no Wisp. Not while under raid.
 */
export interface SetTargetPriorityCommand {
  readonly type: 'setTargetPriority';
  readonly structure: EntityId;
  readonly priority: TargetPriority;
}

// ---------------------------------------------------------------------------
// Bulk wall management & team cooperation
// ---------------------------------------------------------------------------

/** Maximum structures allowed in a single batch wall command. */
export const MAX_BULK_STRUCTURES = 200;

/**
 * Raise multiple walls or gates one level each, prioritizing lowest-level
 * first and upgrading as many as the player can afford in one atomic tick.
 */
export interface UpgradeStructuresCommand {
  readonly type: 'upgradeStructures';
  readonly structures: readonly EntityId[];
}

/** Take multiple walls or gates off your island in one atomic tick. */
export interface RemoveStructuresCommand {
  readonly type: 'removeStructures';
  readonly structures: readonly EntityId[];
}

/**
 * Send resources directly to a teammate (100% received, clamped to recipient
 * storage, 10 s cooldown).
 */
export interface SendResourcesCommand {
  readonly type: 'sendResources';
  readonly recipient: PlayerId;
  readonly resource: Resource;
  readonly amount: number;
}

/**
 * Lend one free Wisp to a teammate (`recipient !== null`) to boost their
 * active build/upgrade speed by +50% until finished, or recall it (`null`).
 */
export interface LendWispCommand {
  readonly type: 'lendWisp';
  readonly recipient: PlayerId | null;
}

/**
 * Launch your Paragon onto a partner's raided island to help defend it with
 * full manual control and powers.
 */
export interface AidParagonCommand {
  readonly type: 'aidParagon';
  readonly island: PlayerId;
  readonly at: Vec2;
}

/**
 * Drop one ready squad onto a partner's raided island as emergency
 * reinforcements (up to 35% of sender's tier army capacity per raid).
 */
export interface ReinforceAllyCommand {
  readonly type: 'reinforceAlly';
  readonly island: PlayerId;
  readonly unitType: UnitTypeId;
  readonly at: Vec2;
}

/**
 * Recall your aiding Paragon and any surviving emergency reinforcement squads
 * home from a partner's island.
 */
export interface RecallAidCommand {
  readonly type: 'recallAid';
}

// ---------------------------------------------------------------------------
// The full set
// ---------------------------------------------------------------------------

/** Everything a player can ask the simulation to do. */
/**
 * 1-charge mid-raid Rally Flare: redirects all living raiding squads on the
 * current raided island toward a chosen ground spot or structure for 8 seconds.
 */
export interface RallyFlareCommand {
  readonly type: 'rallyFlare';
  readonly at: Vec2;
  readonly target: EntityId | null;
}

/** Pick 1 of the 3 offered Roguelite Sky-Expedition relics between stages. */
export interface DraftRelicCommand {
  readonly type: 'draftRelic';
  readonly relicId: string;
}

/** One entry of an instant Founding blueprint quick-deploy command. */
export interface QuickBlueprintEntry {
  readonly structureType: StructureTypeId;
  readonly tile: TilePos;
  readonly facing: Facing;
}

/**
 * 1-click Founding quick-blueprint deploy: places up to 32 affordable blueprint
 * pieces in a single deterministic tick during the Founding phase.
 */
export interface QuickBlueprintCommand {
  readonly type: 'quickBlueprint';
  readonly structures: readonly QuickBlueprintEntry[];
}

/** Claim a contested mid-match World Event (e.g. Falling Starheart Meteor). */
export interface ClaimWorldEventCommand {
  readonly type: 'claimWorldEvent';
  readonly eventId: EntityId;
}

export type Command =
  | PlaceStructureCommand
  | MoveStructureCommand
  | RemoveStructureCommand
  | RemoveStructuresCommand
  | UpgradeStructureCommand
  | UpgradeStructuresCommand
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
  | ClaimSkyDropCommand
  | CancelWorkCommand
  | CancelTrainingCommand
  | CancelInvocationCommand
  | CancelResearchCommand
  | DismissSquadCommand
  | UnloadGarrisonCommand
  | UnloadSiegeCommand
  | SetTargetPriorityCommand
  | SendResourcesCommand
  | LendWispCommand
  | AidParagonCommand
  | ReinforceAllyCommand
  | RecallAidCommand
  | RallyFlareCommand
  | DraftRelicCommand
  | QuickBlueprintCommand
  | ClaimWorldEventCommand;

/** The name of a command, for example `landSquad`. */
export type CommandType = Command['type'];

/** Every command name, in a fixed order. */
export const COMMAND_TYPES = [
  'placeStructure',
  'moveStructure',
  'removeStructure',
  'removeStructures',
  'upgradeStructure',
  'upgradeStructures',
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
  'cancelWork',
  'cancelTraining',
  'cancelInvocation',
  'cancelResearch',
  'dismissSquad',
  'unloadGarrison',
  'unloadSiege',
  'setTargetPriority',
  'sendResources',
  'lendWisp',
  'aidParagon',
  'reinforceAlly',
  'recallAid',
  'rallyFlare',
  'draftRelic',
  'quickBlueprint',
  'claimWorldEvent',
] as const satisfies readonly CommandType[];

const VALID_RESOURCES = new Set<string>(['skystone', 'aether', 'starshards']);

function isWholeNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isVec2Val(v: unknown): boolean {
  return isObj(v) && isWholeNum(v.x) && isWholeNum(v.y);
}

function isTileVal(v: unknown): boolean {
  return isObj(v) && isWholeNum(v.tx) && isWholeNum(v.ty);
}

function isFacingVal(v: unknown): boolean {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

function isEntityIdList(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= MAX_BULK_STRUCTURES &&
    v.every((entry) => isWholeNum(entry))
  );
}

function isQuickBlueprintList(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= MAX_BULK_STRUCTURES &&
    v.every(
      (entry) =>
        isObj(entry) &&
        typeof entry.structureType === 'string' &&
        isTileVal(entry.tile) &&
        isFacingVal(entry.facing),
    )
  );
}

/**
 * Validates that an untrusted value has the shape and whole-number field types
 * of a known `Command`. Does not check game rules (which `Simulation.check` does).
 */
export function validateCommand(value: unknown): value is Command {
  if (!isObj(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'placeStructure':
      return (
        typeof value.structureType === 'string' &&
        isTileVal(value.tile) &&
        isFacingVal(value.facing)
      );
    case 'moveStructure':
      return isWholeNum(value.structure) && isTileVal(value.tile) && isFacingVal(value.facing);
    case 'removeStructure':
    case 'upgradeStructure':
    case 'cancelWork':
      return isWholeNum(value.structure);
    case 'removeStructures':
    case 'upgradeStructures':
      return isEntityIdList(value.structures);
    case 'setStructureMode':
      return isWholeNum(value.structure) && typeof value.mode === 'string';
    case 'setTargetPriority':
      return (
        isWholeNum(value.structure) &&
        typeof value.priority === 'string' &&
        (TARGET_PRIORITIES as readonly string[]).includes(value.priority)
      );
    case 'rearmTraps':
    case 'retreat':
    case 'cancelResearch':
    case 'recallAid':
      return true;
    case 'trainSquad':
    case 'dismissSquad':
    case 'unloadGarrison':
    case 'unloadSiege':
      return typeof value.unitType === 'string';
    case 'prepareInvocation':
      return typeof value.invocation === 'string';
    case 'startResearch':
      return typeof value.subject === 'string';
    case 'garrisonSquad':
    case 'loadSquad':
      return typeof value.unitType === 'string' && isWholeNum(value.host);
    case 'startRaid':
      return isWholeNum(value.target);
    case 'landSquad': {
      if (typeof value.unitType !== 'string' || !isVec2Val(value.at)) return false;
      const ft = value.firstTarget;
      if (ft === null) return true;
      if (!isObj(ft)) return false;
      if (ft.kind === 'structure') return isWholeNum(ft.structure);
      return ft.kind === 'point' && isVec2Val(ft.at);
    }
    case 'landParagon':
      return isVec2Val(value.at);
    case 'castInvocation':
      return (
        typeof value.invocation === 'string' &&
        isVec2Val(value.at) &&
        (value.direction === null || isWholeNum(value.direction))
      );
    case 'orderParagon': {
      const order = value.order;
      if (!isObj(order)) return false;
      if (order.kind === 'move') return isVec2Val(order.to);
      if (order.kind === 'attack') return isWholeNum(order.target);
      return false;
    }
    case 'useParagonPower':
      return (
        (value.slot === 0 || value.slot === 1 || value.slot === 2) &&
        (value.at === null || isVec2Val(value.at)) &&
        (value.target === null || isWholeNum(value.target))
      );
    case 'useWardenPower':
      return (
        typeof value.power === 'string' &&
        isWholeNum(value.island) &&
        (value.at === null || isVec2Val(value.at)) &&
        (value.structure === null || isWholeNum(value.structure))
      );
    case 'claimSkyDrop':
      return isWholeNum(value.drop);
    case 'cancelTraining':
    case 'cancelInvocation':
      return value.index === null || (isWholeNum(value.index) && value.index >= 0);
    case 'sendResources':
      return (
        isWholeNum(value.recipient) &&
        typeof value.resource === 'string' &&
        VALID_RESOURCES.has(value.resource) &&
        isWholeNum(value.amount) &&
        value.amount > 0
      );
    case 'lendWisp':
      return value.recipient === null || isWholeNum(value.recipient);
    case 'aidParagon':
      return isWholeNum(value.island) && isVec2Val(value.at);
    case 'reinforceAlly':
      return isWholeNum(value.island) && typeof value.unitType === 'string' && isVec2Val(value.at);
    case 'rallyFlare':
      return isVec2Val(value.at) && (value.target === null || isWholeNum(value.target));
    case 'draftRelic':
      return typeof value.relicId === 'string' && value.relicId.length > 0;
    case 'quickBlueprint':
      return isQuickBlueprintList(value.structures);
    case 'claimWorldEvent':
      return isWholeNum(value.eventId);
    default:
      return false;
  }
}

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
   * In a raid shared with a partner, each Warden may land squads worth 70%
   * of their army capacity, and this squad would take you past your share.
   */
  | 'jointRaidLimit'
  /**
   * Emergency reinforcements onto a partner's raided island are capped at 35%
   * of the sender's tier army capacity.
   */
  | 'allyDefenseLimit'
  /** Recipient's storage for that resource is already full. */
  | 'storageFull'
  /** The named seat is not your teammate. */
  | 'notPartner'
  /** You have no Paragon or reinforcement squads aiding a partner right now. */
  | 'notAiding'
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
  | 'locked'
  /** Your single Rally Flare charge for this raid has already been spent. */
  | 'rallyUsed'
  /** No Relic draft choice is currently open, or that relic is not among the 3 choices. */
  | 'noRelicChoice'
  /** Instant quick-blueprint deploy is available only during the Founding phase. */
  | 'notFounding';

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
  'allyDefenseLimit',
  'storageFull',
  'notPartner',
  'notAiding',
  'noWreckage',
  'needsUpgrade',
  'rallyUsed',
  'noRelicChoice',
  'notFounding',
] as const satisfies readonly RejectReason[];

// Compile-time guard: adding to Command or RejectReason without updating the fixed lists fails typecheck.
type MissingCommandType = Exclude<CommandType, (typeof COMMAND_TYPES)[number]>;
type MissingRejectReason = Exclude<RejectReason, (typeof REJECT_REASONS)[number]>;
const _assertNoMissingCommands: MissingCommandType extends never ? true : never = true;
const _assertNoMissingReasons: MissingRejectReason extends never ? true : never = true;
void _assertNoMissingCommands;
void _assertNoMissingReasons;
