/**
 * A match between bots with no graphics: for the tests, and for seeing how a
 * bot fares over a whole match.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import type {
  CommandType,
  MatchLength,
  MatchMode,
  MatchSetup,
  PlayerSetup,
  RejectReason,
  Simulation,
  StructureSetup,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { driveBots } from './drive.ts';
import type { Bot } from './raid-bot.ts';

const at = (type: string, tx: number, ty: number): StructureSetup => ({
  type,
  tile: { tx, ty },
  facing: 0,
  level: 1,
});

/**
 * A seat as a match gives it to a new Warden: tier I, the Starheart, the
 * Muster Field, the Sky Dock and the Paragon Sanctum, Orrin Vale at home and
 * enough in the stores to start building.
 */
export function startingSeat(team: number): PlayerSetup {
  return {
    team,
    tier: 1,
    resources: { skystone: 900, aether: 500, starshards: 0 },
    layout: [
      at('starheart', 20, 20),
      at('musterField', 14, 20),
      at('skyDock', 28, 20),
      at('paragonSanctum', 25, 13),
    ],
    squads: [],
    paragon: 'orrinVale',
  };
}

/** A match of new Wardens, one for each entry of `teams`. */
export function startingMatch(
  seed: number,
  mode: MatchMode,
  length: MatchLength,
  teams: readonly number[],
): MatchSetup {
  return { seed, mode, length, players: teams.map(startingSeat), openingRaids: [] };
}

/** What a match between bots came to. */
export interface BotMatchReport {
  readonly sim: Simulation;
  /** Every command the simulation refused. */
  readonly rejected: readonly {
    readonly tick: number;
    readonly player: number;
    readonly command: CommandType;
    readonly reason: RejectReason;
  }[];
  /** Every raid that began. */
  readonly raids: readonly {
    readonly tick: number;
    readonly attackers: readonly number[];
    readonly defender: number;
  }[];
}

/**
 * Plays a match with the given bots for `ticks` ticks, or until it ends.
 * `onTick` is called after every tick.
 */
export function playBotMatch(
  setup: MatchSetup,
  bots: readonly Bot[],
  ticks: number,
  data: GameData = GAME_DATA,
  onTick?: (sim: Simulation) => void,
): BotMatchReport {
  const sim = createSim(setup, data);
  const drive = driveBots(bots);
  const rejected: BotMatchReport['rejected'][number][] = [];
  const raids: BotMatchReport['raids'][number][] = [];
  while (sim.world.tick < ticks && sim.world.match.phase !== 'ended') {
    for (const event of sim.step(drive(sim))) {
      if (event.type === 'commandRejected') {
        rejected.push({
          tick: event.tick,
          player: event.player,
          command: event.command,
          reason: event.reason,
        });
      } else if (event.type === 'raidStarted') {
        raids.push({ tick: event.tick, attackers: event.attackers, defender: event.defender });
      }
    }
    onTick?.(sim);
  }
  return { sim, rejected, raids };
}
