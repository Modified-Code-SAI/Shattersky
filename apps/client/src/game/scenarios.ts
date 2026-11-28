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
 * - The free-for-all: the same match with three or four Wardens, where
 *   everyone raids everyone.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type InvocationStockView,
  type MatchSetup,
  type PlayerSetup,
  type SquadStockView,
  type StructureSetup,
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

// ---------------------------------------------------------------------------
// The free-for-all
// ---------------------------------------------------------------------------

/** How many Wardens a free-for-all can have. */
export type FreeForAllSeats = 3 | 4;

/** A stronghold as its mirror image: west for east, or north for south. */
function mirrored(
  layout: readonly StructureSetup[],
  axis: 'eastWest' | 'northSouth',
): StructureSetup[] {
  const size = GAME_DATA.rules.island.sizeTiles;
  return layout.map((piece) => {
    const footprint = GAME_DATA.structures.find((def) => def.id === piece.type)?.footprint;
    const w = footprint?.w ?? 1;
    const h = footprint?.h ?? 1;
    return axis === 'eastWest'
      ? { ...piece, tile: { tx: size - piece.tile.tx - w, ty: piece.tile.ty } }
      : { ...piece, tile: { tx: piece.tile.tx, ty: size - piece.tile.ty - h } };
  });
}

/** The first tick of open war in a quick match: the Founding truce is a minute. */
const OPEN_WAR_TICK = 1200;
/**
 * The rivals of a free-for-all raid in rounds, a little under four minutes
 * apart. A raid is two and a quarter minutes at the longest and the Aegis
 * shield after it a minute and a half, so by the next round every skyship has
 * rested and every shield is down. A quick match has the time for three rounds.
 */
const ROUND_TICKS = 4700;
const ROUNDS = 3;
/** The scout before an assault, in ticks. */
const SCOUT_TICKS = 300;
/** What a rival trains for each round. The squads that come home fly again. */
const ROUND_ARMIES: readonly (readonly string[])[] = [
  ['kindling'],
  ['kindling', 'glintshot'],
  ['kindling', 'kindling', 'glintshot'],
];
/** The four sides of the landing ring, as spots in thousandths of a tile, and the way along each. */
const LANDING_SIDES: readonly { x: number; y: number; alongX: number; alongY: number }[] = [
  { x: 22_000, y: 41_500, alongX: 1, alongY: 0 },
  { x: 41_500, y: 22_000, alongX: 0, alongY: 1 },
  { x: 22_000, y: 2_500, alongX: 1, alongY: 0 },
  { x: 2_500, y: 22_000, alongX: 0, alongY: 1 },
];

/** The stronghold a rival's raid goes to in a round. In one round no two rivals pick the same. */
export function rivalTarget(rival: number, round: number, seats: number): number {
  return (rival + 1 + (round % (seats - 1))) % seats;
}

/**
 * What the rivals of a free-for-all do, written down ahead of time: before
 * each round a rival trains a few squads, then its skyship goes to another
 * stronghold and lands them on one side, with its Paragon after them when it
 * has one. A move the game refuses, because the target is shielded or already
 * raided, or the squad did not come home, is simply not made.
 */
function freeForAllScript(seats: number): TimedCommand[] {
  const moves: { tick: number; player: number; command: Command }[] = [];
  for (let rival = 1; rival < seats; rival++) {
    for (let round = 0; round < ROUNDS; round++) {
      // The rivals set out a few seconds apart, the first soon after the truce.
      const start = OPEN_WAR_TICK + 100 + (rival - 1) * 60 + round * ROUND_TICKS;
      const army = ROUND_ARMIES[round] ?? [];
      const trainAt = round === 0 ? 10 : start - 800;
      for (const unitType of army) {
        moves.push({ tick: trainAt, player: rival, command: { type: 'trainSquad', unitType } });
      }
      moves.push({
        tick: start,
        player: rival,
        command: { type: 'startRaid', target: rivalTarget(rival, round, seats) },
      });
      const side = LANDING_SIDES[(rival + round) % LANDING_SIDES.length];
      if (side === undefined) continue;
      // Everything aboard lands: this round's squads and whoever came home from the last.
      const aboard = ROUND_ARMIES.slice(0, round + 1).flat();
      aboard.forEach((unitType, i) => {
        // Two tiles apart along the ring, either side of the middle.
        const step = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 2000;
        moves.push({
          tick: start + SCOUT_TICKS + 50 + i * 15,
          player: rival,
          command: {
            type: 'landSquad',
            unitType,
            at: {
              x: fixedFromMilli(side.x + side.alongX * step),
              y: fixedFromMilli(side.y + side.alongY * step),
            },
            firstTarget: null,
          },
        });
      });
      // The Paragon comes down last, in the middle of them.
      moves.push({
        tick: start + SCOUT_TICKS + 50 + aboard.length * 15 + 15,
        player: rival,
        command: {
          type: 'landParagon',
          at: { x: fixedFromMilli(side.x), y: fixedFromMilli(side.y) },
        },
      });
    }
  }
  moves.sort((a, b) => a.tick - b.tick || a.player - b.player);
  return moves.map((move, i) => ({
    tick: move.tick,
    command: { player: move.player, seq: i + 1, command: move.command },
  }));
}

/**
 * A quick free-for-all with the economy in it: the skirmish with three or
 * four Wardens, each for themselves. The player has seat 0. The rivals have
 * the skirmish rival's stronghold, the second and third as its mirror image,
 * and raid in rounds, by the script above, until the bots can play a match.
 */
export function freeForAllScenario(seed: number, seats: FreeForAllSeats): Scenario {
  const duel = createSkirmishSetup(seed);
  const [player, rival] = duel.players;
  if (player === undefined || rival === undefined) {
    throw new Error('The skirmish has no two Wardens to build a free-for-all from.');
  }
  const rivals: PlayerSetup[] = [
    { ...rival, team: 1 },
    { ...rival, team: 2, layout: mirrored(rival.layout, 'eastWest') },
    { ...rival, team: 3, layout: mirrored(rival.layout, 'northSouth') },
  ];
  return {
    kind: 'skirmish',
    setup: {
      ...duel,
      mode: 'freeForAll',
      players: [{ ...player, team: 0 }, ...rivals.slice(0, seats - 1)],
    },
    localPlayer: SKIRMISH_PLAYER,
    viewIsland: SKIRMISH_PLAYER,
    script: [],
    rivals: freeForAllScript(seats),
  };
}
