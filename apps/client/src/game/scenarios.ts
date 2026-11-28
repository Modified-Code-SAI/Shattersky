/**
 * The matches a player can start on their own machine, with no server.
 *
 * - The Proving ground raid: seat 0 raids a sample stronghold, with seven
 *   squads, the Paragon Orrin Vale and two Invocations.
 * - The builder: one seat, one island, and all the time in the world.
 * - A raid on your own blueprint: the same raiders, with your layout as the
 *   target.
 * - The skirmish: a quick duel for Renown against one rival, with the whole
 *   economy in it. You start with a Starheart, a Muster Field, a Sky Dock,
 *   a Paragon Sanctum and the means to build.
 */
import type {
  InvocationStockView,
  MatchSetup,
  PlayerSetup,
  SquadStockView,
  StructureSetup,
} from '@shattersky/protocol';
import {
  createShowcaseScript,
  createShowcaseSetup,
  createSkirmishScript,
  createSkirmishSetup,
  type TimedCommand,
} from '@shattersky/sim';

export type ScenarioKind = 'provingGround' | 'ownRaid' | 'builder' | 'skirmish';

export interface Scenario {
  readonly kind: ScenarioKind;
  readonly setup: MatchSetup;
  /** The seat the person at the keyboard plays. */
  readonly localPlayer: number;
  /** The island on screen when it starts. */
  readonly viewIsland: number;
  /** Commands that play by themselves until the player takes over. Empty for none. */
  readonly script: readonly TimedCommand[];
  /**
   * What the other seats do, whatever the player does. Until the bots can play
   * a whole match, a rival's moves are written down ahead of time.
   */
  readonly rivals: readonly TimedCommand[];
}

/** The army a Proving ground raider brings. */
const RAID_ARMY: readonly SquadStockView[] = [
  { unitType: 'kindling', count: 3 },
  { unitType: 'glintshot', count: 2 },
  { unitType: 'cragback', count: 2 },
];

/** The Invocations a Proving ground raider has prepared. */
const RAID_INVOCATIONS: readonly InvocationStockView[] = [
  { invocation: 'starstrike', count: 1 },
  { invocation: 'mendingLight', count: 1 },
];

/** A lone Starheart in the middle: the least a stronghold can be. */
export const EMPTY_LAYOUT: readonly StructureSetup[] = [
  { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
];

const NOTHING = { skystone: 0, aether: 0, starshards: 0 } as const;

/**
 * The simulation's showcase raid, script and all: squads, a Paragon and its
 * powers, and Invocations against a sample stronghold with a Paragon of its own.
 */
export function provingGroundScenario(seed: number): Scenario {
  return {
    kind: 'provingGround',
    setup: createShowcaseSetup(seed),
    localPlayer: 0,
    viewIsland: 1,
    script: createShowcaseScript(),
    rivals: [],
  };
}

/** The same raiders the Proving ground has, for a raid on the player's own layout. */
function raider(): PlayerSetup {
  return {
    team: 0,
    // Tier III unlocks all three of Orrin Vale's powers, and Titanform costs Starshards.
    tier: 3,
    resources: { skystone: 0, aether: 0, starshards: 10 },
    layout: EMPTY_LAYOUT,
    squads: RAID_ARMY,
    paragon: 'orrinVale',
    invocations: RAID_INVOCATIONS,
  };
}

/** A raid on a stronghold the player built. */
export function ownRaidScenario(
  seed: number,
  tier: number,
  layout: readonly StructureSetup[],
): Scenario {
  return {
    kind: 'ownRaid',
    setup: {
      seed,
      mode: 'provingGround',
      length: 'standard',
      players: [raider(), { team: 1, tier, resources: NOTHING, layout, squads: [], paragon: null }],
      openingRaids: [{ attacker: 0, defender: 1 }],
    },
    localPlayer: 0,
    viewIsland: 1,
    script: [],
    rivals: [],
  };
}

/** One island to build on, with nobody raiding. */
export function builderScenario(
  seed: number,
  tier: number,
  layout: readonly StructureSetup[],
): Scenario {
  return {
    kind: 'builder',
    setup: {
      seed,
      mode: 'provingGround',
      length: 'standard',
      players: [{ team: 0, tier, resources: NOTHING, layout, squads: [], paragon: null }],
      openingRaids: [],
    },
    localPlayer: 0,
    viewIsland: 0,
    script: [],
    rivals: [],
  };
}

/** The seat the player has in a skirmish, and the seat of the rival. */
export const SKIRMISH_PLAYER = 0;
export const SKIRMISH_RIVAL = 1;

/**
 * A quick duel with the economy in it. The player builds, trains and raids
 * from a Starheart, a Muster Field, a Sky Dock and a Paragon Sanctum. The
 * rival has the Proving ground's stronghold with the same three buildings
 * added, trains one squad and raids once, soon after the truce ends.
 */
export function skirmishScenario(seed: number): Scenario {
  return {
    kind: 'skirmish',
    setup: createSkirmishSetup(seed),
    localPlayer: SKIRMISH_PLAYER,
    viewIsland: SKIRMISH_PLAYER,
    script: [],
    rivals: createSkirmishScript().filter((entry) => entry.command.player === SKIRMISH_RIVAL),
  };
}
