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
 * - The team match: the same match two against two, with a partner.
 */
import { createDefenseBot } from '@shattersky/balance';
import { GAME_DATA } from '@shattersky/data';
import {
  MS_PER_MINUTE,
  fixedFromMilli,
  matchLengthForMinutes,
  matchTimingsFor,
  ticksFromMs,
  type CampaignMutatorId,
  type Command,
  type Facing,
  type InvocationStockView,
  type MatchSetup,
  type PlayerSetup,
  type ResearchLevelView,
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
import type { DataIndex } from '@shattersky/data';
import { buildCampaignLayout, type CampaignMission } from './campaign.ts';
import {
  campaignProgressionBonuses,
  talentRank,
  type CampaignDifficulty,
  type WardenChronicle,
} from './chronicle.ts';
import { buildStageSetup, type ExpeditionRun } from './expedition-run.ts';
import { paragonMasteryBonuses } from './mastery.ts';
import { DEFAULT_PARAGON, paragonsForMatch, type ParagonId } from './paragons.ts';
import type { SeatBot } from './session.ts';
import { actForBiome, storyMetaForMission } from './story.ts';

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
  /**
   * True for a match the match server runs, with other people in it. Left out
   * for a match on this machine.
   */
  readonly live?: boolean;
  /** Computer players, one for each seat that has one. Left out where a script plays the rivals. */
  readonly bots?: readonly SeatBot[];
}

/**
 * A match the match server runs: its setup, and the seat the server gave the
 * player. It is a match like the skirmish, so everything a skirmish shows
 * and allows goes for it too. Nothing in it is played by this machine.
 */
export function liveScenario(setup: MatchSetup, seat: number): Scenario {
  const isExpedition = setup.mode === 'expedition';
  const viewIsland = isExpedition
    ? Math.max(0, setup.players.length - 1)
    : seat >= 0 && seat < setup.players.length
      ? seat
      : 0;
  return {
    kind: isExpedition ? 'ownRaid' : 'skirmish',
    setup,
    localPlayer: seat,
    viewIsland,
    script: [],
    rivals: [],
    live: true,
  };
}

/** A Roguelite Sky-Expedition stage assault with Boss Titan, tactical topology, and active defender AI. */
export function expeditionScenario(
  run: ExpeditionRun,
  difficulty: 'novice' | 'veteran' | 'master' = 'veteran',
): Scenario {
  const setup = buildStageSetup(run);
  const defenderSeat = Math.max(1, setup.players.length - 1);
  return {
    kind: 'ownRaid',
    setup,
    localPlayer: 0,
    viewIsland: defenderSeat,
    script: [],
    rivals: [],
    bots: [createDefenseBot({ seat: defenderSeat, difficulty })],
  };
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
export function provingGroundScenario(seed: number, paragon?: ParagonId): Scenario {
  const base = createShowcaseSetup(seed);
  if (paragon === undefined || paragon === DEFAULT_PARAGON) {
    return {
      kind: 'provingGround',
      setup: base,
      localPlayer: 0,
      viewIsland: 1,
      script: createShowcaseScript(),
      rivals: [],
    };
  }
  const roster = paragonsForMatch(paragon, base.players.length);
  return {
    kind: 'provingGround',
    setup: {
      ...base,
      players: base.players.map((entry, idx) => ({
        ...entry,
        paragon: entry.paragon === null ? null : (roster[idx] ?? entry.paragon),
      })),
    },
    localPlayer: 0,
    viewIsland: 1,
    script: [],
    rivals: [],
  };
}

/** The same raiders the Proving ground has, for a raid on the player's own layout. */
function raider(paragon: ParagonId = DEFAULT_PARAGON): PlayerSetup {
  return {
    team: 0,
    // Tier III unlocks all three Paragon powers, and ultimate powers cost Starshards.
    tier: 3,
    resources: { skystone: 0, aether: 0, starshards: 10 },
    layout: EMPTY_LAYOUT,
    squads: RAID_ARMY,
    paragon,
    invocations: RAID_INVOCATIONS,
  };
}

/** A raid on a stronghold the player built. */
export function ownRaidScenario(
  seed: number,
  tier: number,
  layout: readonly StructureSetup[],
  paragon: ParagonId = DEFAULT_PARAGON,
): Scenario {
  return {
    kind: 'ownRaid',
    setup: {
      seed,
      mode: 'provingGround',
      length: 'standard',
      players: [
        raider(paragon),
        { team: 1, tier, resources: NOTHING, layout, squads: [], paragon: null },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    },
    localPlayer: 0,
    viewIsland: 1,
    script: [],
    rivals: [],
  };
}

export interface CampaignLaunchOptions {
  readonly difficulty?: CampaignDifficulty;
  readonly chronicle?: WardenChronicle;
  readonly paragonMasteryRank?: number;
}

/** A Sky-Conquest campaign island assault with real mutators, War-Forge upgrades, Sky-Relics, tactical topology, Boss Titans, active DefenseBot AI, and Heroic/Mythic scaling. */
export function campaignScenario(
  mission: CampaignMission,
  data: DataIndex,
  paragon: ParagonId = DEFAULT_PARAGON,
  options: CampaignLaunchOptions = {},
): Scenario {
  const difficulty = options.difficulty ?? 'standard';
  const chronicle = options.chronicle;
  const act = actForBiome(mission.biome);
  const defenderTier =
    difficulty === 'mythic'
      ? Math.min(5, mission.defenderTier + 1)
      : difficulty === 'heroic'
        ? Math.min(5, mission.defenderTier + (mission.defenderTier < 4 ? 1 : 0))
        : mission.defenderTier;
  const scaledMission: CampaignMission =
    defenderTier === mission.defenderTier ? mission : { ...mission, defenderTier };
  const topology = storyMetaForMission(mission.id).topology;
  const layout = buildCampaignLayout(scaledMission, data, topology);

  const aiDifficulty =
    difficulty === 'mythic'
      ? 'master'
      : difficulty === 'heroic'
        ? mission.defenderAi === 'master'
          ? 'master'
          : 'veteran'
        : mission.defenderAi;
  const defenderAether =
    aiDifficulty === null
      ? 0
      : Math.round(
          (300 + defenderTier * 180) *
            (difficulty === 'mythic' ? 1.4 : difficulty === 'heroic' ? 1.2 : 1),
        );
  const bots: SeatBot[] =
    aiDifficulty === null ? [] : [createDefenseBot({ seat: 1, difficulty: aiDifficulty })];

  // Mutators: preserve exact mission mutators on Standard; escalate on Heroic & Mythic.
  const mutators: CampaignMutatorId[] = [...mission.mutatorIds];
  if (difficulty === 'heroic' && !mutators.includes('overchargedSpires')) {
    mutators.push('overchargedSpires');
  }
  if (difficulty === 'mythic') {
    if (!mutators.includes('overchargedSpires')) mutators.push('overchargedSpires');
    if (!mutators.includes('bossEnrage')) mutators.push('bossEnrage');
  }

  // Apply Warden Chronicle War-Forge, Talent Tree, Sky-Relic, and Paragon Mastery bonuses within sim caps.
  const bonuses = chronicle !== undefined ? campaignProgressionBonuses(chronicle) : null;
  const masteryBonuses = paragonMasteryBonuses(options.paragonMasteryRank ?? 1);
  const bastionTierBonus = chronicle !== undefined ? talentRank(chronicle, 'art_bastion') : 0;
  // Ensure Act II–IV missions always grant enough attacker tier capacity for their full mission squad rosters.
  const minActTier = mission.index >= 11 ? 5 : mission.index >= 6 ? 4 : 3;
  const attackerTier = Math.min(
    5,
    Math.max(minActTier, defenderTier) + (bastionTierBonus > 0 ? 1 : 0),
  );
  const attackerTierCap = data.tier(attackerTier)?.armyCapacity ?? 120;

  const squads: { unitType: string; count: number }[] = mission.squads.map((s) => ({ ...s }));
  let armyUsed = squads.reduce(
    (sum, s) => sum + s.count * (data.unit(s.unitType)?.capacity ?? 0),
    0,
  );
  const totalBonusSquads = (bonuses?.bonusSquads ?? 0) + masteryBonuses.bonusSquads;
  if (totalBonusSquads > 0) {
    // Add bonus frontline squads from Comet Vanguard & Paragon Mastery Rank 7 without exceeding army capacity.
    const candidate = squads.find((s) => data.unit(s.unitType)?.slot !== 'siege') ?? squads[0];
    if (candidate !== undefined) {
      const cap = data.unit(candidate.unitType)?.capacity ?? 999;
      for (let i = 0; i < totalBonusSquads; i += 1) {
        if (armyUsed + cap <= attackerTierCap) {
          candidate.count += 1;
          armyUsed += cap;
        }
      }
    }
  }
  // Heart of the Citadel (art_bastion): +1 bonus Siege/Heavy reinforcement per rank on Boss Fortresses.
  if (mission.isBoss && bastionTierBonus > 0) {
    const colossusCap = data.unit('colossus')?.capacity ?? 999;
    const cragbackCap = data.unit('cragback')?.capacity ?? 999;
    for (let i = 0; i < bastionTierBonus; i += 1) {
      const canColossus =
        data.unit('colossus') !== undefined &&
        attackerTier >= 4 &&
        armyUsed + colossusCap <= attackerTierCap;
      const heavyId = canColossus ? 'colossus' : 'cragback';
      const heavyCap = canColossus ? colossusCap : cragbackCap;
      if (armyUsed + heavyCap > attackerTierCap) break;
      const existing = squads.find((s) => s.unitType === heavyId);
      if (existing !== undefined) {
        existing.count += 1;
      } else {
        squads.unshift({ unitType: heavyId, count: 1 });
      }
      armyUsed += heavyCap;
    }
  }

  const invocations: { invocation: string; count: number }[] = mission.invocations.map((inv) => ({
    ...inv,
  }));
  const addInvocation = (id: string, extra: number): void => {
    if (extra <= 0 || data.invocation(id) === undefined) return;
    const existing = invocations.find((entry) => entry.invocation === id);
    if (existing !== undefined) existing.count += extra;
    else invocations.push({ invocation: id, count: extra });
  };
  addInvocation('starstrike', (bonuses?.extraStarstrike ?? 0) + masteryBonuses.extraStarstrike);
  addInvocation('mendingLight', (bonuses?.extraMending ?? 0) + masteryBonuses.extraMending);

  const research: ResearchLevelView[] = [];
  if (bonuses !== null) {
    for (const [subject, rawRank] of Object.entries(bonuses.researchLevels)) {
      if (rawRank < 2) continue;
      const unit = data.unit(subject);
      const inv = data.invocation(subject);
      if (unit === undefined && inv === undefined) continue;
      const highest = unit?.levels.length ?? 1 + (inv?.upgrades?.length ?? 0);
      const clamped = Math.min(rawRank, highest, attackerTier);
      if (clamped >= 2) research.push({ subject, level: clamped });
    }
  }

  const bossTitanId = mission.isBoss || difficulty === 'mythic' ? act.bossTitanId : undefined;
  const seedOffset = difficulty === 'mythic' ? 2000 : difficulty === 'heroic' ? 1000 : 0;

  return {
    kind: 'ownRaid',
    setup: {
      seed: 4100 + seedOffset + mission.index * 97,
      mode: 'campaign',
      length: 'standard',
      biomeId: mission.biome,
      islandTopology: topology,
      enableBiomeHazards: mission.index >= 6 || difficulty !== 'standard',
      ...(bossTitanId !== undefined ? { bossId: bossTitanId } : {}),
      ...(bonuses !== null && bonuses.relicIds.length > 0 ? { relicIds: bonuses.relicIds } : {}),
      mutators,
      players: [
        {
          team: 0,
          tier: attackerTier,
          resources: {
            skystone: 0,
            aether: 0,
            starshards: 10 + (bonuses?.bonusStarshards ?? 0) + masteryBonuses.bonusStarshards,
          },
          layout: EMPTY_LAYOUT,
          squads,
          paragon,
          invocations,
          ...(research.length > 0 ? { research } : {}),
        },
        {
          team: 1,
          tier: defenderTier,
          resources: { skystone: 0, aether: defenderAether, starshards: 0 },
          layout,
          squads: [],
          paragon: mission.defenderParagon,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    },
    localPlayer: 0,
    viewIsland: 1,
    script: [],
    rivals: [],
    ...(bots.length > 0 ? { bots } : {}),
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

/** Applies an optional custom match time limit to a MatchSetup. */
function withDuration(setup: MatchSetup, durationMs?: number): MatchSetup {
  if (durationMs === undefined) return setup;
  return {
    ...setup,
    length: matchLengthForMinutes(durationMs / MS_PER_MINUTE),
    durationMs,
  };
}

/** Applies an optional Paragon roster across players when explicitly chosen. */
function withParagons(setup: MatchSetup, paragon?: ParagonId): MatchSetup {
  if (paragon === undefined) return setup;
  const roster = paragonsForMatch(paragon, setup.players.length);
  return {
    ...setup,
    players: setup.players.map((entry, idx) => ({
      ...entry,
      paragon: entry.paragon === null ? null : (roster[idx] ?? entry.paragon),
    })),
  };
}

/**
 * A quick duel with the economy in it. The player builds, trains and raids
 * from a Starheart, a Muster Field, a Sky Dock and a Paragon Sanctum. The
 * rival has the Proving ground's stronghold with the same three buildings
 * added, trains one squad and raids once, soon after the truce ends.
 */
export function skirmishScenario(seed: number, durationMs?: number, paragon?: ParagonId): Scenario {
  const setup = {
    ...withParagons(withDuration(createSkirmishSetup(seed), durationMs), paragon),
    enableWorldEvents: true,
    enableBiomeHazards: true,
  };
  const timings =
    durationMs === undefined
      ? GAME_DATA.rules.match[setup.length]
      : matchTimingsFor(setup.length, durationMs);
  const openWarTick = ticksFromMs(timings.foundingMs);
  const baseRivals = createSkirmishScript().filter(
    (entry) => entry.command.player === SKIRMISH_RIVAL,
  );
  const shift = openWarTick - OPEN_WAR_TICK;
  const rivals =
    shift === 0
      ? baseRivals
      : baseRivals.map((entry) => ({
          ...entry,
          tick: Math.max(10, entry.tick + (entry.tick >= OPEN_WAR_TICK ? shift : 0)),
        }));
  return {
    kind: 'skirmish',
    setup,
    localPlayer: SKIRMISH_PLAYER,
    viewIsland: SKIRMISH_PLAYER,
    script: [],
    rivals,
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
    const baseW = footprint?.w ?? 1;
    const baseH = footprint?.h ?? 1;
    const rotated = piece.facing === 1 || piece.facing === 3;
    const w = rotated ? baseH : baseW;
    const h = rotated ? baseW : baseH;
    const facing: Facing =
      axis === 'eastWest'
        ? piece.facing === 0
          ? 2
          : piece.facing === 2
            ? 0
            : piece.facing
        : piece.facing === 1
          ? 3
          : piece.facing === 3
            ? 1
            : piece.facing;
    return axis === 'eastWest'
      ? { ...piece, facing, tile: { tx: size - piece.tile.tx - w, ty: piece.tile.ty } }
      : { ...piece, facing, tile: { tx: piece.tile.tx, ty: size - piece.tile.ty - h } };
  });
}

/** The first tick of open war in a quick match, as the game data has the Founding truce. */
export const OPEN_WAR_TICK = ticksFromMs(GAME_DATA.rules.match.quick.foundingMs);

/** The tick on which a quick match ends: the truce, open war and Starfall. */
export const QUICK_MATCH_TICKS = ticksFromMs(
  GAME_DATA.rules.match.quick.foundingMs +
    GAME_DATA.rules.match.quick.openWarMs +
    GAME_DATA.rules.match.quick.starfallMs,
);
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

/** Who a scripted Warden raids in a round. Null for a round its skyship stays home. */
type TargetOf = (seat: number, round: number) => number | null;

/**
 * What the Wardens the game plays do, written down ahead of time: before each
 * round one trains a few squads, then its skyship goes to another stronghold
 * and lands them on one side, with its Paragon after them when it has one.
 * `seats` are those Wardens in the order they set out. A move the game
 * refuses, because the target is shielded or already raided, or the squad did
 * not come home, is simply not made.
 */
function roundsScript(
  seats: readonly number[],
  targetOf: TargetOf,
  openWarTick = OPEN_WAR_TICK,
): TimedCommand[] {
  const moves: { tick: number; player: number; command: Command }[] = [];
  seats.forEach((seat, place) => {
    for (let round = 0; round < ROUNDS; round++) {
      // They set out a few seconds apart, the first soon after the truce.
      const start = openWarTick + 100 + place * 60 + round * ROUND_TICKS;
      const army = ROUND_ARMIES[round] ?? [];
      const trainAt = round === 0 ? 10 : start - 800;
      for (const unitType of army) {
        moves.push({ tick: trainAt, player: seat, command: { type: 'trainSquad', unitType } });
      }
      const target = targetOf(seat, round);
      const side = LANDING_SIDES[(seat + round) % LANDING_SIDES.length];
      if (target === null || side === undefined) continue;
      moves.push({ tick: start, player: seat, command: { type: 'startRaid', target } });
      // Everything aboard lands: this round's squads and whoever came home from the last.
      const aboard = ROUND_ARMIES.slice(0, round + 1).flat();
      aboard.forEach((unitType, i) => {
        // Two tiles apart along the ring, either side of the middle.
        const step = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 2000;
        moves.push({
          tick: start + SCOUT_TICKS + 50 + i * 15,
          player: seat,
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
        player: seat,
        command: {
          type: 'landParagon',
          at: { x: fixedFromMilli(side.x), y: fixedFromMilli(side.y) },
        },
      });
    }
  });
  moves.sort((a, b) => a.tick - b.tick || a.player - b.player);
  return moves.map((move, i) => ({
    tick: move.tick,
    command: { player: move.player, seq: i + 1, command: move.command },
  }));
}

/** The rivals of a free-for-all, by seat. The player has seat 0. */
function rivalsOf(seats: number): number[] {
  return Array.from({ length: seats - 1 }, (_, i) => i + 1);
}

/**
 * A quick free-for-all with the economy in it: the skirmish with three or
 * four Wardens, each for themselves. The player has seat 0. The rivals have
 * the skirmish rival's stronghold, the second and third as its mirror image,
 * and raid in rounds, by the script above, until the bots can play a match.
 */
export function freeForAllScenario(
  seed: number,
  seats: FreeForAllSeats,
  durationMs?: number,
  paragon?: ParagonId,
): Scenario {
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
  const setup = withParagons(
    withDuration(
      {
        ...duel,
        mode: 'freeForAll',
        players: [{ ...player, team: 0 }, ...rivals.slice(0, seats - 1)],
        enableWorldEvents: true,
        enableBiomeHazards: true,
      },
      durationMs,
    ),
    paragon,
  );
  const openWarTick =
    durationMs === undefined
      ? OPEN_WAR_TICK
      : ticksFromMs(matchTimingsFor(setup.length, durationMs).foundingMs);
  return {
    kind: 'skirmish',
    setup,
    localPlayer: SKIRMISH_PLAYER,
    viewIsland: SKIRMISH_PLAYER,
    script: [],
    rivals: roundsScript(
      rivalsOf(seats),
      (rival, round) => rivalTarget(rival, round, seats),
      openWarTick,
    ),
  };
}

// ---------------------------------------------------------------------------
// The team match
// ---------------------------------------------------------------------------

/** The seats of a team match: the player and their partner against two rivals. */
export const TEAM_PARTNER = 1;
export const TEAM_RIVALS = [2, 3] as const;

/**
 * Who a Warden the game plays raids in a round of a team match.
 *
 * The partner goes to one rival and then the other, so that the player can
 * join a raid of their own team. The rivals take a stronghold each in the
 * first two rounds, the player's and the partner's by turns, and in the last
 * round they fly together: the second joins the first one's raid on the
 * partner.
 */
export function teamTarget(seat: number, round: number): number {
  const [first, second] = TEAM_RIVALS;
  if (seat === TEAM_PARTNER) return round % 2 === 0 ? first : second;
  if (round >= 2) return TEAM_PARTNER;
  const turn = seat === first ? round : round + 1;
  return turn % 2 === 0 ? SKIRMISH_PLAYER : TEAM_PARTNER;
}

/**
 * The Garrison Hall the partner starts a team match with, between its
 * Starheart and its War Hall. A Warden cannot build one before tier III, and
 * the partner follows a written plan and builds nothing. It has one all the
 * same, so that the player has a hall to send squads to.
 */
const PARTNER_HALL: StructureSetup = {
  type: 'garrisonHall',
  tile: { tx: 20, ty: 25 },
  facing: 0,
  level: 1,
};

/**
 * A quick team match with the economy in it: two against two. The player has
 * seat 0 and what the skirmish gives. The partner and the two rivals have the
 * skirmish rival's stronghold, two of them as its mirror image, and raid in
 * rounds, by the script above, until the bots can play a match. The partner
 * has a Garrison Hall besides.
 */
export function teamScenario(seed: number, durationMs?: number, paragon?: ParagonId): Scenario {
  const duel = createSkirmishSetup(seed);
  const [player, rival] = duel.players;
  if (player === undefined || rival === undefined) {
    throw new Error('The skirmish has no two Wardens to build a team match from.');
  }
  const setup = withParagons(
    withDuration(
      {
        ...duel,
        mode: 'teams',
        players: [
          { ...player, team: 0 },
          {
            ...rival,
            team: 0,
            layout: [...mirrored(rival.layout, 'northSouth'), PARTNER_HALL],
          },
          { ...rival, team: 1 },
          { ...rival, team: 1, layout: mirrored(rival.layout, 'eastWest') },
        ],
        enableWorldEvents: true,
        enableBiomeHazards: true,
      },
      durationMs,
    ),
    paragon,
  );
  const openWarTick =
    durationMs === undefined
      ? OPEN_WAR_TICK
      : ticksFromMs(matchTimingsFor(setup.length, durationMs).foundingMs);
  return {
    kind: 'skirmish',
    setup,
    localPlayer: SKIRMISH_PLAYER,
    viewIsland: SKIRMISH_PLAYER,
    script: [],
    rivals: roundsScript([TEAM_PARTNER, ...TEAM_RIVALS], teamTarget, openWarTick),
  };
}
