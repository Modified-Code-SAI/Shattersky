/**
 * What the raid controls and the build controls have in common.
 *
 * A tool turns the pointer and a few keys into commands. It is given what the
 * pointer touches in the world's own terms, so it never sees pixels, the
 * camera or three.js, and can be tested with a real simulation and no browser.
 */
import type { DataIndex } from '@shattersky/data';
import type { IslandView, RejectReason, WorldView } from '@shattersky/protocol';
import type { OverlayState } from '../overlay.ts';
import type { MatchSession } from '../session.ts';
import type { GroundPoint } from '../stage.ts';

/** Where the pointer is, in the world's terms. */
export interface PointerInfo {
  /** The spot on the ground under it. Null when it is over the sky or off the view. */
  readonly ground: GroundPoint | null;
  readonly shift: boolean;
}

/** What a tool needs from the game around it. */
export interface ToolHost {
  readonly session: MatchSession;
  readonly data: DataIndex;
  /** The island on screen. */
  readonly island: IslandView;
  /** Adds a line to the log the player reads. */
  say(line: string): void;
  /** Tells the interface that something it shows has changed. */
  changed(): void;
}

export interface Tool {
  /**
   * True when a left press here belongs to the tool. When false, the press
   * turns the camera instead.
   */
  wantsPress(info: PointerInfo): boolean;
  /** The pointer moved with no button down. */
  hover(info: PointerInfo): void;
  /** The left button went down, and `wantsPress` said yes. */
  press(info: PointerInfo): void;
  /** The pointer moved with the left button down. */
  drag(info: PointerInfo): void;
  /** The left button came up. `dragged` is false for a plain click. */
  release(info: PointerInfo, dragged: boolean): void;
  /** A left click on the world that the tool did not ask for. */
  click(info: PointerInfo): void;
  /** A right click. */
  secondary(info: PointerInfo): void;
  /** Backs out of whatever is in hand. Returns false when there was nothing to back out of. */
  cancel(): boolean;
  /** A press was cut short, for example by the window losing the pointer. Nothing is placed. */
  abandon(): void;
  /** The pointer left the view. */
  leave(): void;
  /** A key action, such as `slot3`. Returns true when the tool used it. */
  act(action: string): boolean;
  /** True while a piece is in hand or picked out, when piece keys such as "turn" listen. */
  readonly placing: boolean;
  /** The marks to draw on the world this frame. */
  overlay(): OverlayState;
}

/** What to tell the player when the simulation says no. */
const REJECTIONS: Record<RejectReason, string> = {
  notImplemented: 'That is not in this build yet.',
  malformed: 'That did not make sense to the game.',
  matchEnded: 'The match is over.',
  unknownPlayer: 'That Warden is not in this match.',
  unknownType: 'The game does not know that piece.',
  unknownTarget: 'That is not something to aim at.',
  notYours: 'That belongs to another Warden.',
  truce: 'Founding is a truce. Raids open when it ends.',
  alreadyRaiding: 'Your skyship is already out on a raid.',
  targetUnderRaid: 'Someone else is raiding that stronghold.',
  targetShielded: 'That stronghold is behind its Aegis shield.',
  targetInRuins: 'That stronghold is still rebuilding after its last raid.',
  notRaiding: 'The raid is over.',
  underRaid: 'You cannot build while your stronghold is under raid.',
  outsideLandingRing: 'Squads can only land on the sandy ring.',
  outsideBuildArea: 'That is outside the build area.',
  tileOccupied: 'Something is already standing there.',
  noSquadReady: 'No squad of that kind is left.',
  noInvocationReady: 'You have none of that Invocation prepared.',
  notEnoughResources: 'You cannot afford that yet.',
  noWispFree: 'Every one of your Wisps is busy building.',
  structureBusy: 'That is being built or upgraded, or it lies in ruins.',
  armyFull: 'Your army has no room for another squad.',
  jointRaidLimit: 'In a raid with your partner, each of you can land up to 70% of your army.',
  needsStructure:
    'That needs its building standing: a War Hall for squads, a Sky Dock for a raid, an Invocation Forge for Invocations, a Research Spire for research, a Garrison Hall for a garrison.',
  needsUpgrade: 'Your War Hall must be upgraded to train that troop.',
  nothingToRearm: 'None of your traps has gone off.',
  invocationsFull: 'Your Invocation Forge can hold no more Invocations.',
  garrisonFull: 'The Garrison Hall has no room for that squad.',
  siegeSlotTaken: 'Your siege slot is taken. You can have one siege unit at a time.',
  noSiegeUnit: 'No siege unit stands ready at home to take a squad aboard.',
  siegeFull: 'The siege unit has no room for that squad.',
  alreadyResearching: 'The Research Spire is busy. It researches one thing at a time.',
  onCooldown: 'That is not ready yet.',
  noWreckage: 'Hurl needs a fallen building near Isolde for her to lift.',
  limitReached: 'You have as many of those as your tier allows.',
  locked: 'Your Ascension tier does not unlock that yet.',
  allyDefenseLimit: 'You can deploy up to 35% of your army to defend your partner.',
  storageFull: "Your partner's storage for that resource is already full.",
  notPartner: 'That can only be used with a teammate.',
  notAiding: 'You have no Paragon or squads aiding your partner right now.',
  rallyUsed: 'You already fired your Rally Flare on this raid.',
  noRelicChoice: 'No Expedition Relic draft is available right now.',
  notFounding: 'Quick blueprint deploy is available only during Founding.',
};

export function rejectionText(reason: RejectReason): string {
  return REJECTIONS[reason];
}

/** The player's own seat in the world. */
export function localPlayerOf(host: ToolHost): WorldView['players'][number] | undefined {
  return host.session.sim.world.players[host.session.localPlayer];
}
