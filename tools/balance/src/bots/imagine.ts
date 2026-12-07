/**
 * Imagining a raid: playing a plan out on a copy of the stronghold, to see
 * how it would go.
 *
 * The copy is built only from what a raider can see, and it rolls its own
 * dice. So a bot that plans this way knows nothing a careful player could not
 * work out: it does not see hidden traps, and the real raid will not unfold
 * exactly as the imagined one did.
 *
 * Both sides of the imagined raid use their powers. The raider's Paragon and
 * Invocations are played by the same tactics the real raid uses, and the
 * defender is taken to be a watchful one: it mends, wards and stuns, and its
 * Paragon fights if it was seen at home.
 */
import { indexGameData, type GameData } from '@shattersky/data';
import type {
  InvocationStockView,
  MatchSetup,
  PlayerCommand,
  ResourcesView,
  SquadStockView,
} from '@shattersky/protocol';
import { seedRng, type TimedCommand } from '@shattersky/sim';
import { runRaid, stepRaid, type RaidReport, type RaidRun } from '../raid.ts';
import type { PlannedParagon, RaidPlan } from './plan.ts';
import { toVec, type Scouted } from './scout.ts';
import { createDefenseTactics, createRaidTactics } from './tactics.ts';

const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

/** The highest tier, so that any army a raider could have fits. */
const ANY_TIER = 5;

/** The Aether an imagined defender has for its Warden powers: plenty. */
const WATCHFUL: ResourcesView = { skystone: 0, aether: 2000, starshards: 0 };

/** What a raider brings besides its squads. */
export interface RaidKit {
  /** The raider's Ascension tier, which decides the powers it may use. */
  readonly tier: number;
  /** The Paragon that comes on the raid. Null when there is none, or it stays at home. */
  readonly paragon: string | null;
  readonly invocations: readonly InvocationStockView[];
  /** What the raider holds, for powers that cost something. */
  readonly resources: ResourcesView;
  readonly research?: readonly { readonly subject: string; readonly level: number }[];
  readonly carried?: readonly SquadStockView[];
}

/** Squads only: no Paragon, no Invocations. */
export const SQUADS_ONLY: RaidKit = {
  tier: ANY_TIER,
  paragon: null,
  invocations: [],
  resources: NOTHING,
};

/**
 * The tier of the Warden being raided, as a raider can tell it. A Starheart's
 * level is always its Warden's tier, so the copy must be given that tier or
 * its Starheart would be stronger than the real one. Once the Starheart has
 * fallen, the highest level still standing is the lowest tier it could be.
 */
function tierOf(scouted: Scouted): number {
  if (scouted.core !== undefined) return scouted.core.level;
  let tier = 1;
  for (const structure of scouted.structures) tier = Math.max(tier, structure.level);
  return tier;
}

/** A two-seat match in which seat 0 raids a copy of the scouted stronghold. */
export function imaginedSetup(
  scouted: Scouted,
  army: readonly SquadStockView[],
  seed: number,
  kit: RaidKit = SQUADS_ONLY,
): MatchSetup {
  const squads = army.filter((stock) => stock.count > 0).map((stock) => ({ ...stock }));
  const hasCarrier = squads.some((stock) => stock.unitType === 'siegeTortoise');
  return {
    seed,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: kit.tier,
        resources: kit.resources,
        layout: [],
        squads,
        paragon: kit.paragon,
        invocations: kit.invocations
          .filter((stock) => stock.count > 0)
          .map((stock) => ({ ...stock })),
        ...(kit.research !== undefined && kit.research.length > 0
          ? {
              research: kit.research
                .filter((entry) => entry.level <= kit.tier)
                .map((e) => ({ ...e })),
            }
          : {}),
        ...(hasCarrier && kit.carried !== undefined && kit.carried.length > 0
          ? { carried: kit.carried.filter((stock) => stock.count > 0).map((s) => ({ ...s })) }
          : {}),
      },
      {
        team: 1,
        tier: tierOf(scouted),
        resources: WATCHFUL,
        layout: scouted.structures.map((structure) => ({
          type: structure.type,
          tile: { tx: structure.x0, ty: structure.y0 },
          facing: structure.facing,
          level: structure.level,
          ...(structure.mode === null ? {} : { mode: structure.mode }),
        })),
        squads: [],
        paragon: scouted.guard,
      },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/** A plan as the commands seat 0 sends in the imagined match. */
export function imaginedScript(scouted: Scouted, plan: RaidPlan): TimedCommand[] {
  // The copy's structures are numbered from 1, in the order they were seen.
  const copyOf = new Map<number, number>();
  scouted.structures.forEach((structure, i) => copyOf.set(structure.id, i + 1));
  return plan.map((landing, i) => {
    const target = landing.firstTarget === null ? undefined : copyOf.get(landing.firstTarget);
    return {
      tick: 1 + landing.afterTicks,
      command: {
        player: 0,
        seq: i + 1,
        command: {
          type: 'landSquad',
          unitType: landing.unitType,
          at: toVec(landing.at),
          firstTarget: target === undefined ? null : { kind: 'structure', structure: target },
        },
      },
    };
  });
}

/** Everything an imagined raid is played from. */
export interface Imagined {
  readonly scouted: Scouted;
  readonly army: readonly SquadStockView[];
  readonly kit: RaidKit;
  readonly plan: RaidPlan;
  /** Null keeps the Paragon at home. */
  readonly paragon: PlannedParagon | null;
  /** False imagines a defender who is not watching: no Warden powers, no Paragon powers. */
  readonly watched: boolean;
  readonly data: GameData;
  readonly seed: number;
}

/** Plays a plan out in the bot's head and reports how it went. */
export function imagine(imagined: Imagined): RaidReport {
  return runRaid(imaginedRun(imagined));
}

/**
 * The same, a few ticks at a time: it stops after every `ticksAStep` ticks of
 * the imagined raid, so a bot in a live match can think a little on every tick
 * instead of holding the match up for a whole raid.
 */
export function imagineInSteps(
  imagined: Imagined,
  ticksAStep: number,
): Generator<void, RaidReport, void> {
  return stepRaid(imaginedRun(imagined), ticksAStep);
}

/** The imagined raid, ready for the raid runner. */
function imaginedRun(imagined: Imagined): RaidRun {
  const { scouted, army, kit, plan, data, seed } = imagined;
  const paragon = kit.paragon === null ? null : imagined.paragon;
  const index = indexGameData(data);
  const raider = createRaidTactics({ seat: 0, index, skilled: true, rng: seedRng(seed) });
  const defender = imagined.watched
    ? createDefenseTactics({ seat: 1, index, skilled: true })
    : undefined;
  let opened: number | null = null;
  // Numbered after the squads' own commands.
  let seq = plan.length;
  return {
    setup: imaginedSetup(scouted, army, seed, kit),
    script: imaginedScript(scouted, plan),
    data,
    drive: (sim) => {
      const world = sim.world;
      if (world.raids[0]?.phase !== 'assault') return [];
      opened ??= world.tick;
      const commands: PlayerCommand[] = [];
      for (const command of raider.act(world, 1, world.tick - opened, paragon)) {
        seq += 1;
        commands.push({ player: 0, seq, command });
      }
      for (const command of defender?.act(world) ?? []) {
        seq += 1;
        commands.push({ player: 1, seq, command });
      }
      return commands;
    },
  };
}

/**
 * One number for how well a raid went, for comparing plans: Sigils first,
 * then destruction, then troops brought home, then speed.
 */
export function worthOf(report: RaidReport): number {
  const home = report.unitsLanded === 0 ? 0 : report.unitsLost.retreated / report.unitsLanded;
  return (
    report.sigils.length * 10_000 +
    report.destructionPermille +
    Math.round(home * 200) -
    Math.round(report.seconds / 4)
  );
}
