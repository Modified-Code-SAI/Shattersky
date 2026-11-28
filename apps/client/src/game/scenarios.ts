/**
 * The matches a player can start on their own machine, with no server.
 *
 * - The Proving ground raid: seat 0 raids a sample stronghold.
 * - The builder: one seat, one island, and all the time in the world.
 * - A raid on your own blueprint: the Proving ground with your layout as the
 *   target.
 */
import type { MatchSetup, PlayerSetup, SquadStockView, StructureSetup } from '@shattersky/protocol';
import { createDemoScript, createDemoSetup, type TimedCommand } from '@shattersky/sim';

export type ScenarioKind = 'provingGround' | 'ownRaid' | 'builder';

export interface Scenario {
  readonly kind: ScenarioKind;
  readonly setup: MatchSetup;
  /** The seat the person at the keyboard plays. */
  readonly localPlayer: number;
  /** The island on screen when it starts. */
  readonly viewIsland: number;
  /** Commands that play by themselves until the player takes over. Empty for none. */
  readonly script: readonly TimedCommand[];
}

/** The army a Proving ground raider brings. */
const RAID_ARMY: readonly SquadStockView[] = [
  { unitType: 'kindling', count: 3 },
  { unitType: 'glintshot', count: 2 },
  { unitType: 'cragback', count: 2 },
];

/** A lone Starheart in the middle: the least a stronghold can be. */
export const EMPTY_LAYOUT: readonly StructureSetup[] = [
  { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
];

const NOTHING = { skystone: 0, aether: 0, starshards: 0 } as const;

/** The sample raid from the foundations build, script and all. */
export function provingGroundScenario(seed: number): Scenario {
  return {
    kind: 'provingGround',
    setup: createDemoSetup(seed),
    localPlayer: 0,
    viewIsland: 1,
    script: createDemoScript(),
  };
}

function raider(): PlayerSetup {
  return {
    team: 0,
    tier: 2,
    resources: NOTHING,
    layout: EMPTY_LAYOUT,
    squads: RAID_ARMY,
    paragon: null,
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
  };
}
