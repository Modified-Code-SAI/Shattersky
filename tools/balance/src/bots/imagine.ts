/**
 * Imagining a raid: playing a plan out on a copy of the stronghold, to see
 * how it would go.
 *
 * The copy is built only from what a raider can see, and it rolls its own
 * dice. So a bot that plans this way knows nothing a careful player could not
 * work out: it does not see hidden traps, and the real raid will not unfold
 * exactly as the imagined one did.
 */
import type { GameData } from '@shattersky/data';
import type { MatchSetup, ResourcesView, SquadStockView } from '@shattersky/protocol';
import type { TimedCommand } from '@shattersky/sim';
import { runRaid, type RaidReport } from '../raid.ts';
import type { RaidPlan } from './plan.ts';
import { toVec, type Scouted } from './scout.ts';

const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

/** The highest tier, so that any army a raider could have fits. */
const ANY_TIER = 5;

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
  loot: ResourcesView = NOTHING,
): MatchSetup {
  return {
    seed,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: ANY_TIER,
        resources: NOTHING,
        layout: [],
        squads: army.filter((stock) => stock.count > 0).map((stock) => ({ ...stock })),
        paragon: null,
      },
      {
        team: 1,
        tier: tierOf(scouted),
        resources: loot,
        layout: scouted.structures.map((structure) => ({
          type: structure.type,
          tile: { tx: structure.x0, ty: structure.y0 },
          facing: structure.facing,
          level: structure.level,
        })),
        squads: [],
        paragon: null,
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

/** Plays a plan out in the bot's head and reports how it went. */
export function imagine(
  scouted: Scouted,
  army: readonly SquadStockView[],
  plan: RaidPlan,
  data: GameData,
  seed: number,
): RaidReport {
  return runRaid({
    setup: imaginedSetup(scouted, army, seed),
    script: imaginedScript(scouted, plan),
    data,
  });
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
