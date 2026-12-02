/**
 * The Proving ground: one small raid that shows the simulation working.
 *
 * Seat 0 attacks seat 1's stronghold, and the assault is open from the first
 * tick. The client's placeholder scene, the headless runner and the
 * determinism test all start from this.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type ParagonOrder,
  type PlayerCommand,
  type PlayerSetup,
  type StructureSetup,
  type Vec2,
} from '@shattersky/protocol';
import { createSim } from './sim.ts';

function at(type: string, tx: number, ty: number): StructureSetup {
  return { type, tile: { tx, ty }, facing: 0, level: 1 };
}

/** A small stronghold: the Starheart, five buildings and a short wall with a gate in it. */
const DEFENDER_LAYOUT: readonly StructureSetup[] = [
  at('starheart', 20, 20),
  at('boltTurret', 16, 25),
  at('watchspire', 26, 17),
  at('quarry', 25, 24),
  at('stoneVault', 14, 17),
  at('warHall', 20, 13),
  at('wall', 17, 28),
  at('wall', 18, 28),
  at('wall', 19, 28),
  at('gate', 20, 28),
  at('wall', 21, 28),
  at('wall', 22, 28),
];

/** The raider: seven squads on the skyship, and a Starheart at home. */
const RAIDER: PlayerSetup = {
  team: 0,
  tier: 2,
  resources: { skystone: 0, aether: 0, starshards: 0 },
  layout: [at('starheart', 20, 20)],
  squads: [
    { unitType: 'kindling', count: 3 },
    { unitType: 'glintshot', count: 2 },
    { unitType: 'cragback', count: 2 },
  ],
  paragon: null,
};

const DEFENDER: PlayerSetup = {
  team: 1,
  tier: 1,
  resources: { skystone: 400, aether: 300, starshards: 10 },
  layout: DEFENDER_LAYOUT,
  squads: [],
  paragon: null,
};

/** The Proving ground match. The same seed always gives the same raid. */
export function createDemoSetup(seed: number): MatchSetup {
  return {
    seed,
    mode: 'provingGround',
    length: 'standard',
    players: [RAIDER, DEFENDER],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/**
 * The showcase match: the Proving ground with everything it leaves out. Each
 * side brings Orrin Vale. The raider has two Invocations ready and the
 * Starshards for Titanform, and the defender has the Aether for all three
 * Warden powers.
 */
export function createShowcaseSetup(seed: number): MatchSetup {
  return {
    ...createDemoSetup(seed),
    players: [
      {
        ...RAIDER,
        tier: 3,
        resources: { skystone: 0, aether: 0, starshards: 10 },
        paragon: 'orrinVale',
        invocations: [
          { invocation: 'starstrike', count: 1 },
          { invocation: 'mendingLight', count: 1 },
        ],
      },
      { ...DEFENDER, tier: 2, paragon: 'orrinVale' },
    ],
  };
}

/** A command with the tick it runs on. A list of these is a replay. */
export interface TimedCommand {
  readonly tick: number;
  readonly command: PlayerCommand;
}

/**
 * A raid played by script: seat 0 lands all seven squads around the island
 * over twelve seconds. Positions are in thousandths of a tile.
 */
export function createDemoScript(): readonly TimedCommand[] {
  const landings: readonly (readonly [number, string, number, number, number | null])[] = [
    // tick, unit, x, y, first target (a structure id, or none)
    [1, 'kindling', 22_000, 41_500, null],
    [20, 'cragback', 4_000, 30_000, 3],
    [50, 'glintshot', 38_000, 10_000, 4],
    [90, 'kindling', 41_000, 26_000, null],
    [140, 'glintshot', 10_000, 7_000, null],
    [190, 'cragback', 22_000, 2_500, 2],
    [240, 'kindling', 6_000, 12_000, null],
  ];
  return landings.map(([tick, unitType, x, y, structure], i) => ({
    tick,
    command: {
      player: 0,
      seq: i + 1,
      command: {
        type: 'landSquad',
        unitType,
        at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
        firstTarget: structure === null ? null : { kind: 'structure', structure },
      },
    },
  }));
}

/** A point, given in thousandths of a tile. */
function spot(x: number, y: number): Vec2 {
  return { x: fixedFromMilli(x), y: fixedFromMilli(y) };
}

/**
 * The ids the showcase script aims at. Seat 0's Starheart is 1, the
 * defender's structures follow in the order of its layout, and then come the
 * two Paragons.
 */
const SHOWCASE = {
  starheart: 2,
  boltTurret: 3,
  watchspire: 4,
  raiderParagon: 14,
  defenderParagon: 15,
} as const;

/**
 * The showcase raid, played by script from both seats. The raider lands the
 * same seven squads, sends Orrin Vale down after the first, and uses his
 * three powers and both Invocations. The defender answers with Ward, Mend and
 * Thunderclap, and sends its own Orrin Vale at the raider's.
 */
export function createShowcaseScript(): readonly TimedCommand[] {
  const power = (slot: 0 | 1 | 2, at: Vec2 | null = null): Command => ({
    type: 'useParagonPower',
    slot,
    at,
    target: null,
  });
  const cast = (invocation: string, at: Vec2): Command => ({
    type: 'castInvocation',
    invocation,
    at,
    direction: null,
  });
  const order = (to: ParagonOrder): Command => ({ type: 'orderParagon', order: to });
  const warden = (id: string, at: Vec2 | null, structure: number | null): Command => ({
    type: 'useWardenPower',
    power: id,
    island: 1,
    at,
    structure,
  });
  const moves: readonly (readonly [number, number, Command])[] = [
    // tick, seat, command
    [30, 0, { type: 'landParagon', at: spot(20_500, 41_000) }],
    [100, 0, power(0, spot(20_500, 28_500))],
    [150, 0, cast('starstrike', spot(24_000, 18_500))],
    [170, 0, order({ kind: 'attack', target: SHOWCASE.boltTurret })],
    [205, 1, warden('ward', null, SHOWCASE.boltTurret)],
    [230, 1, warden('thunderclap', spot(18_000, 27_000), null)],
    [270, 1, warden('mend', null, SHOWCASE.boltTurret)],
    [280, 0, cast('mendingLight', spot(18_000, 27_000))],
    [300, 1, order({ kind: 'attack', target: SHOWCASE.raiderParagon })],
    [330, 0, power(2)],
    [360, 0, order({ kind: 'move', to: spot(22_000, 30_000) })],
    [380, 0, power(1)],
    [400, 1, power(1)],
    [420, 0, order({ kind: 'attack', target: SHOWCASE.starheart })],
    [440, 1, power(0, spot(23_800, 24_300))],
  ];
  const squads = createDemoScript();
  const orders = moves.map(([tick, player, command], i) => ({
    tick,
    command: { player, seq: squads.length + i + 1, command },
  }));
  return [...squads, ...orders].sort((a, b) => a.tick - b.tick);
}

/**
 * What every Warden has from the start of a match beside the Starheart, by
 * Austin's decision: the three buildings nobody can play without. A Muster
 * Field west of the Starheart, so that they have room for an army, a Sky Dock
 * east of it, so that they can raid, and a Paragon Sanctum north-east of it,
 * where a Paragon lives.
 */
const SKIRMISH_START: readonly StructureSetup[] = [
  at('musterField', 14, 20),
  at('skyDock', 28, 20),
  at('paragonSanctum', 25, 13),
];

/**
 * The skirmish: a quick duel played for Renown, with the whole economy in it.
 * Seat 0 starts with a Starheart, a Muster Field, a Sky Dock, a Paragon
 * Sanctum and the means to build, and seat 1 with the Proving ground's
 * stronghold and the same three buildings. Each Warden has Orrin Vale, who
 * stands guard at home until he is sent on a raid. Nobody is raiding: the
 * Founding truce comes first.
 */
export function createSkirmishSetup(seed: number): MatchSetup {
  return {
    seed,
    mode: 'duel',
    length: 'quick',
    players: [
      {
        team: 0,
        tier: 1,
        resources: { skystone: 900, aether: 500, starshards: 0 },
        layout: [at('starheart', 20, 20), ...SKIRMISH_START],
        squads: [],
        paragon: 'orrinVale',
      },
      { ...DEFENDER, layout: [...DEFENDER_LAYOUT, ...SKIRMISH_START], paragon: 'orrinVale' },
    ],
    openingRaids: [],
  };
}

/**
 * The ids the skirmish script aims at. Seat 0's structures are 1 to 4 with
 * the Starheart first, and seat 1's are 5 to 19 in the order of its layout.
 * The two Paragons are 20 and 21, and what seat 0 builds comes after them,
 * the War Hall first.
 */
const SKIRMISH = { home: 1, boltTurret: 6, watchspire: 7, warHall: 22 } as const;

/** The tick on which the skirmish's Founding truce ends, as the game data has it. */
const TRUCE = ticksFromMs(GAME_DATA.rules.match.quick.foundingMs);

/**
 * The skirmish, played by script from both seats. Seat 0 builds a War Hall
 * and ascends to tier II at once, then builds a Quarry, a Bolt Turret and a
 * Stone Vault, upgrades the War Hall so that it trains a Cragback, trains an
 * army and raids seat 1 as soon as the truce is over. It lands the whole army
 * on the south side, the Cragback first, Orrin Vale behind it and everyone at
 * the Bolt Turret, so that the raid is won and some of the army comes home.
 * Seat 1 trains one squad and raids back with it and its own Orrin Vale.
 * They are still on seat 0's island when seat 0's Orrin Vale comes home from
 * his raid, and they fall to him.
 */
export function createSkirmishScript(): readonly TimedCommand[] {
  const place = (structureType: string, tx: number, ty: number): Command => ({
    type: 'placeStructure',
    structureType,
    tile: { tx, ty },
    facing: 0,
  });
  const train = (unitType: string): Command => ({ type: 'trainSquad', unitType });
  const land = (unitType: string, x: number, y: number, structure: number | null): Command => ({
    type: 'landSquad',
    unitType,
    at: spot(x, y),
    firstTarget: structure === null ? null : { kind: 'structure', structure },
  });
  const moves: readonly (readonly [number, number, Command])[] = [
    // tick, seat, command
    [1, 0, place('warHall', 20, 13)],
    [1, 0, { type: 'upgradeStructure', structure: SKIRMISH.home }],
    [2, 0, place('wall', 18, 28)],
    [2, 0, place('wall', 19, 28)],
    [2, 0, place('gate', 20, 28)],
    [10, 1, train('kindling')],
    // The War Hall is done on tick 241, and its Wisp builds the Quarry.
    [250, 0, place('quarry', 25, 24)],
    [250, 0, train('kindling')],
    [250, 0, train('kindling')],
    [250, 0, train('glintshot')],
    // The Quarry is done on tick 410.
    [420, 0, place('boltTurret', 16, 25)],
    [420, 0, train('kindling')],
    // Tier II is reached on tick 601, and with it a third Wisp and the
    // Cragback. A War Hall trains only the troops of its level's tier and
    // below, so it is upgraded once its queue is done.
    [610, 0, place('stoneVault', 14, 17)],
    [670, 0, { type: 'upgradeStructure', structure: SKIRMISH.warHall }],
    // The War Hall reaches level 2 on tick 1030.
    [1031, 0, train('cragback')],
    // The truce ends on tick TRUCE: 3600, three minutes in.
    [TRUCE + 1, 0, { type: 'startRaid', target: 1 }],
    [TRUCE + 100, 1, { type: 'startRaid', target: 0 }],
    // The scout takes 300 ticks.
    [TRUCE + 305, 0, land('cragback', 16_000, 41_000, SKIRMISH.boltTurret)],
    [TRUCE + 320, 0, land('kindling', 18_000, 41_500, SKIRMISH.boltTurret)],
    [TRUCE + 330, 0, { type: 'landParagon', at: spot(17_000, 41_500) }],
    [TRUCE + 360, 0, land('glintshot', 14_000, 41_000, SKIRMISH.boltTurret)],
    [TRUCE + 400, 0, land('kindling', 20_000, 41_500, SKIRMISH.boltTurret)],
    [TRUCE + 440, 0, land('kindling', 12_000, 40_000, SKIRMISH.watchspire)],
    [TRUCE + 450, 1, land('kindling', 22_000, 41_500, null)],
    [TRUCE + 480, 1, { type: 'landParagon', at: spot(20_500, 41_500) }],
  ];
  return moves.map(([tick, player, command], i) => ({
    tick,
    command: { player, seq: i + 1, command },
  }));
}

/** The commands of a script that run on one tick. */
export function commandsForTick(script: readonly TimedCommand[], tick: number): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  for (const entry of script) {
    if (entry.tick === tick) commands.push(entry.command);
  }
  return commands;
}

/**
 * The reference run: the scripted raid with this seed, run for this many
 * ticks, must end on this checksum on every machine and in every browser.
 * The determinism test checks it on the build server, and the client checks
 * it again on each player's own machine when it starts.
 *
 * The number changes only when the rules or the game data change on purpose.
 */
export const DEMO_REFERENCE = {
  seed: 20261128,
  ticks: 1000,
  checksum: 3367041375,
} as const;

/** Runs the reference raid and returns its final checksum. */
export function runDemoReference(): number {
  const sim = createSim(createDemoSetup(DEMO_REFERENCE.seed));
  const script = createDemoScript();
  for (let tick = 1; tick <= DEMO_REFERENCE.ticks; tick++) {
    sim.step(commandsForTick(script, tick));
  }
  return sim.checksum();
}
