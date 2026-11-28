/**
 * The Proving ground: one small raid that shows the simulation working.
 *
 * Seat 0 attacks seat 1's stronghold, and the assault is open from the first
 * tick. The client's placeholder scene, the headless runner and the
 * determinism test all start from this.
 */
import {
  fixedFromMilli,
  type MatchSetup,
  type PlayerCommand,
  type StructureSetup,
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

/** The Proving ground match. The same seed always gives the same raid. */
export function createDemoSetup(seed: number): MatchSetup {
  return {
    seed,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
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
      },
      {
        team: 1,
        tier: 1,
        resources: { skystone: 400, aether: 300, starshards: 10 },
        layout: DEFENDER_LAYOUT,
        squads: [],
        paragon: null,
      },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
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
  ticks: 800,
  checksum: 2864753408,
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
