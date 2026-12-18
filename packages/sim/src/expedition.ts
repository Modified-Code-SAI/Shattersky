/**
 * Shattersky 2.0: Roguelite Sky-Expedition Ladder (Solo & 2-Player Co-op).
 *
 * Defines the 5 escalating Expedition stages cycling across all 4 sky biomes
 * and tactical island topologies, builds deterministic `MatchSetup` payloads
 * with Expedition relic squad/invocation bonuses applied, and handles
 * deterministic 3-card Relic offerings and `draftRelic` command validation.
 */
import { EXPEDITION_RELICS, GAME_DATA, relicById, sumRelicModifiers } from '@shattersky/data';
import type {
  BossTitanId,
  CampaignMutatorId,
  DraftRelicCommand,
  Facing,
  InvocationStockView,
  IslandTopologyId,
  MatchSetup,
  OpeningRaidSetup,
  ParagonTypeId,
  PlayerSetup,
  RejectReason,
  SquadStockView,
  StructureSetup,
  UnitTypeId,
} from '@shattersky/protocol';
import type { Ctx } from './context.ts';
import { nextInt } from './rng.ts';
import type { SimPlayer, SimState } from './state.ts';

export type ExpeditionBiomeId = 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';

export interface ExpeditionStageSpec {
  readonly stage: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  readonly subtitle: string;
  readonly biomeId: ExpeditionBiomeId;
  readonly islandTopology: IslandTopologyId;
  readonly bossId: BossTitanId;
  readonly attackerTier: number;
  readonly defenderTier: number;
  readonly mutators: readonly CampaignMutatorId[];
  readonly defenderParagon: ParagonTypeId | null;
  readonly baseSquads: readonly SquadStockView[];
  readonly baseInvocations: readonly InvocationStockView[];
  readonly defenderLayout: readonly StructureSetup[];
}

export interface ExpeditionStageSetupOptions {
  /** Match RNG seed (0..4294967295). */
  readonly seed: number;
  /** 1-based stage index (1..5; clamped if out of range). */
  readonly stage: number;
  /** True for 2-Player Co-op (seats 0 & 1 on team 0 + seat 2 defender); false/omitted for Solo. */
  readonly coop?: boolean;
  /** Deterministic relic IDs drafted in previous stages. */
  readonly relicIds?: readonly string[];
  /** Seat 0's Paragon (defaults to `'orrinVale'`). */
  readonly paragon?: ParagonTypeId | null;
  /** Co-op partner seat 1's Paragon (defaults to `'vessaKirin'`). */
  readonly partnerParagon?: ParagonTypeId | null;
  /** Toggle interactive biome hazards (defaults to `true`). */
  readonly enableBiomeHazards?: boolean;
}

function piece(
  type: string,
  tx: number,
  ty: number,
  level = 1,
  facing: Facing = 0,
): StructureSetup {
  return { type, tile: { tx, ty }, facing, level };
}

function wallLine(
  tx0: number,
  tx1: number,
  ty: number,
  level: number,
  gateXs: readonly number[] = [],
): StructureSetup[] {
  const row: StructureSetup[] = [];
  for (let tx = tx0; tx <= tx1; tx += 1) {
    row.push(piece(gateXs.includes(tx) ? 'gate' : 'wall', tx, ty, level));
  }
  return row;
}

/**
 * The 5 escalating Roguelite Sky-Expedition stages:
 * 1. Highmeadow (`twinBridge`, `verdantWarden`)
 * 2. Suncrest (`craterRim`, `solarWyrm`)
 * 3. Frostspire (`terracedOverlook`, `glacialSovereign`)
 * 4. Stormpeak (`twinBridge`, `tempestLeviathan`)
 * 5. Apex Boss Fortress (`terracedOverlook`, `tempestLeviathan`, Tier V + `overchargedSpires` & `bossEnrage`)
 */
export const EXPEDITION_STAGE_SPECS: readonly ExpeditionStageSpec[] = [
  {
    stage: 1,
    name: 'Emerald Twin-Span',
    subtitle: 'Highmeadow Hearthguard bridgehead guarded by Sylvaron',
    biomeId: 'highmeadow',
    islandTopology: 'twinBridge',
    bossId: 'verdantWarden',
    attackerTier: 2,
    defenderTier: 1,
    mutators: [],
    defenderParagon: null,
    baseSquads: [
      { unitType: 'kindling', count: 2 },
      { unitType: 'glintshot', count: 2 },
      { unitType: 'cragback', count: 1 },
    ],
    baseInvocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    defenderLayout: [
      piece('starheart', 20, 27, 1),
      piece('boltTurret', 14, 25, 1),
      piece('boltTurret', 28, 25, 1),
      piece('watchspire', 17, 30, 1),
      piece('watchspire', 25, 30, 1),
      piece('quarry', 14, 28, 1),
      piece('stoneVault', 27, 28, 1),
      piece('boltTurret', 21, 16, 1),
      piece('snapmine', 13, 19, 1),
      piece('snapmine', 29, 19, 1),
      ...wallLine(18, 25, 14, 1, [21, 22]),
    ],
  },
  {
    stage: 2,
    name: 'Crucible Crater',
    subtitle: 'Suncrest Foundry caldera ringed by Ignis-Vael',
    biomeId: 'suncrest',
    islandTopology: 'craterRim',
    bossId: 'solarWyrm',
    attackerTier: 3,
    defenderTier: 2,
    mutators: ['volatileTraps'],
    defenderParagon: null,
    baseSquads: [
      { unitType: 'kindling', count: 2 },
      { unitType: 'glintshot', count: 2 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'flarecaster', count: 2 },
    ],
    baseInvocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
      { invocation: 'battleHymn', count: 1 },
    ],
    defenderLayout: [
      piece('starheart', 20, 28, 2),
      piece('cometcaster', 13, 25, 2),
      piece('cometcaster', 28, 25, 2),
      piece('stormpiercer', 13, 19, 2),
      piece('stormpiercer', 29, 19, 2),
      piece('boltTurret', 16, 14, 2),
      piece('boltTurret', 26, 14, 2),
      piece('watchspire', 21, 13, 2),
      piece('aetherWell', 16, 29, 2),
      piece('stoneVault', 25, 29, 2),
      piece('launchPlate', 21, 11, 1),
      piece('launchPlate', 22, 11, 1),
    ],
  },
  {
    stage: 3,
    name: 'Astrolabe Overlook',
    subtitle: 'Frostspire Observatory high-ground citadel held by Borealis Rex',
    biomeId: 'frostspire',
    islandTopology: 'terracedOverlook',
    bossId: 'glacialSovereign',
    attackerTier: 4,
    defenderTier: 3,
    mutators: ['reinforcedWalls'],
    defenderParagon: 'isoldeWren',
    baseSquads: [
      { unitType: 'cragback', count: 2 },
      { unitType: 'tuskram', count: 2 },
      { unitType: 'vaulter', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    baseInvocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'mendingLight', count: 1 },
      { invocation: 'stasis', count: 1 },
    ],
    defenderLayout: [
      piece('starheart', 20, 28, 3),
      piece('bastionTower', 17, 26, 3),
      piece('bastionTower', 25, 26, 3),
      piece('prismTower', 14, 29, 3),
      piece('prismTower', 28, 29, 3),
      piece('galeHorn', 21, 25, 3, 3),
      piece('stormpiercer', 17, 32, 3),
      piece('stormpiercer', 25, 32, 3),
      piece('ambushCoil', 21, 33, 3),
      piece('cometcaster', 20, 17, 3),
      piece('quarry', 14, 18, 3),
      piece('aetherCistern', 27, 18, 3),
      piece('skyburstMine', 15, 22, 3),
      piece('skyburstMine', 28, 22, 3),
      ...wallLine(18, 25, 15, 3, [21, 22]),
    ],
  },
  {
    stage: 4,
    name: 'Thunderhead Chasm',
    subtitle: 'Stormpeak Corsair twin-spans patrolled by Valkyra-Thane',
    biomeId: 'stormpeak',
    islandTopology: 'twinBridge',
    bossId: 'tempestLeviathan',
    attackerTier: 4,
    defenderTier: 4,
    mutators: ['highWinds'],
    defenderParagon: 'vessaKirin',
    baseSquads: [
      { unitType: 'cragback', count: 2 },
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'skywhale', count: 1 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'mendwing', count: 1 },
    ],
    baseInvocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'gust', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    defenderLayout: [
      piece('starheart', 20, 28, 4),
      piece('sunlance', 15, 25, 4),
      piece('sunlance', 26, 25, 4),
      piece('aetherRepeater', 14, 29, 4),
      piece('aetherRepeater', 27, 29, 4),
      piece('repulsorPylon', 21, 25, 4),
      piece('stormpiercer', 18, 33, 4),
      piece('stormpiercer', 24, 33, 4),
      piece('bastionTower', 13, 17, 4),
      piece('bastionTower', 29, 17, 4),
      piece('cometcaster', 20, 15, 4),
      piece('galeHorn', 16, 16, 4, 3),
      piece('galeHorn', 26, 16, 4, 3),
      ...wallLine(15, 28, 13, 4, [21, 22]),
    ],
  },
  {
    stage: 5,
    name: 'Apex Boss Fortress',
    subtitle: 'Throne of the Shattered Sky — Tier V Enraged Citadel',
    biomeId: 'stormpeak',
    islandTopology: 'terracedOverlook',
    bossId: 'tempestLeviathan',
    attackerTier: 5,
    defenderTier: 5,
    mutators: ['overchargedSpires', 'bossEnrage'],
    defenderParagon: 'solMaren',
    baseSquads: [
      { unitType: 'colossus', count: 1 },
      { unitType: 'skywhale', count: 1 },
      { unitType: 'cragback', count: 2 },
      { unitType: 'phasewalker', count: 2 },
      { unitType: 'thunderManta', count: 2 },
      { unitType: 'flarecaster', count: 2 },
      { unitType: 'mendwing', count: 1 },
      { unitType: 'siegeTortoise', count: 1 },
    ],
    baseInvocations: [
      { invocation: 'starstrike', count: 2 },
      { invocation: 'gust', count: 2 },
      { invocation: 'battleHymn', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    defenderLayout: [
      piece('starheart', 20, 28, 5),
      piece('starOrrery', 15, 26, 5),
      piece('starOrrery', 26, 26, 5),
      piece('sunlance', 14, 30, 5),
      piece('sunlance', 27, 30, 5),
      piece('shardScatterer', 21, 25, 5),
      piece('repulsorPylon', 18, 33, 5),
      piece('repulsorPylon', 24, 33, 5),
      piece('stormpiercer', 21, 34, 5),
      piece('aetherRepeater', 14, 18, 5),
      piece('aetherRepeater', 27, 18, 5),
      piece('cometcaster', 20, 17, 5),
      piece('bastionTower', 17, 15, 5),
      piece('bastionTower', 25, 15, 5),
      piece('launchPlate', 15, 22, 1),
      piece('launchPlate', 28, 22, 1),
      piece('skyburstMine', 21, 21, 5),
      ...wallLine(15, 28, 13, 5, [21, 22]),
    ],
  },
];

/** Looks up the unit capacity of `unitType` in `GAME_DATA`. */
function unitCapacity(unitType: UnitTypeId): number {
  return GAME_DATA.units.find((entry) => entry.id === unitType)?.capacity ?? 5;
}

/**
 * Adds `bonusSquadCount` relic squads to an attacker deck while respecting the
 * stage tier's `armyCapacity` ceiling so `createSim` always validates cleanly.
 */
function applyBonusSquads(
  baseSquads: readonly SquadStockView[],
  attackerTier: number,
  bonusSquadCount: number,
): SquadStockView[] {
  const squads = baseSquads.map((stock) => ({ unitType: stock.unitType, count: stock.count }));
  if (bonusSquadCount <= 0) return squads;

  const tierCap = GAME_DATA.ascension[attackerTier - 1]?.armyCapacity ?? 35;
  let usedCap = 0;
  for (const stock of squads) {
    usedCap += stock.count * unitCapacity(stock.unitType);
  }

  // Prefer affordable versatile squads so bonus relics fit even in early tiers.
  const candidates: readonly UnitTypeId[] = ['glintshot', 'kindling', 'tuskram', 'flarecaster'];
  for (let added = 0; added < bonusSquadCount; added += 1) {
    let chosen: UnitTypeId | undefined;
    const preferred = candidates[added % candidates.length];
    if (preferred !== undefined && usedCap + unitCapacity(preferred) <= tierCap) {
      chosen = preferred;
    } else {
      chosen = candidates.find((id) => usedCap + unitCapacity(id) <= tierCap);
    }
    if (chosen === undefined) break;

    const existing = squads.find((entry) => entry.unitType === chosen);
    if (existing !== undefined) {
      existing.count += 1;
    } else {
      squads.push({ unitType: chosen, count: 1 });
    }
    usedCap += unitCapacity(chosen);
  }

  return squads;
}

/** Adds `bonusInvocationCharges` to every prepared Invocation in the deck. */
function applyBonusInvocations(
  baseInvocations: readonly InvocationStockView[],
  bonusInvocationCharges: number,
): InvocationStockView[] {
  if (bonusInvocationCharges <= 0) {
    return baseInvocations.map((entry) => ({ invocation: entry.invocation, count: entry.count }));
  }
  if (baseInvocations.length === 0) {
    return [{ invocation: 'starstrike', count: bonusInvocationCharges }];
  }
  return baseInvocations.map((entry) => ({
    invocation: entry.invocation,
    count: entry.count + bonusInvocationCharges,
  }));
}

/**
 * Builds a deterministic, `createSim`-valid `MatchSetup` for an Expedition
 * stage in either Solo (1 team-0 raider + 1 defender seat) or 2-Player Co-op
 * (2 team-0 raiders + 1 defender seat) mode, applying all squad & invocation
 * bonuses from `options.relicIds`.
 */
export function createExpeditionStageSetup(options: ExpeditionStageSetupOptions): MatchSetup {
  const clampedStage = Math.max(
    1,
    Math.min(EXPEDITION_STAGE_SPECS.length, Math.trunc(options.stage)),
  );
  const spec = EXPEDITION_STAGE_SPECS[clampedStage - 1]!;
  const relicIds = [...(options.relicIds ?? [])];
  const mods = sumRelicModifiers(relicIds);

  const squads = applyBonusSquads(spec.baseSquads, spec.attackerTier, mods.bonusSquadCount);
  const invocations = applyBonusInvocations(spec.baseInvocations, mods.bonusInvocationCharges);
  const attackerHome: readonly StructureSetup[] = [piece('starheart', 20, 28, spec.attackerTier)];

  const makeAttacker = (paragon: ParagonTypeId | null): PlayerSetup => ({
    team: 0,
    tier: spec.attackerTier,
    resources: { skystone: 0, aether: 0, starshards: 20 },
    layout: attackerHome,
    squads: squads.map((entry) => ({ ...entry })),
    invocations: invocations.map((entry) => ({ ...entry })),
    paragon,
  });

  const defender: PlayerSetup = {
    team: 1,
    tier: spec.defenderTier,
    resources: {
      skystone: options.coop === true ? 800 : 600,
      aether: options.coop === true ? 700 : 500,
      starshards: options.coop === true ? 25 : 20,
    },
    layout: spec.defenderLayout,
    squads: [],
    paragon: spec.defenderParagon,
  };

  const seat0Paragon = options.paragon === undefined ? 'orrinVale' : options.paragon;
  const seat1Paragon = options.partnerParagon === undefined ? 'vessaKirin' : options.partnerParagon;

  const players: PlayerSetup[] =
    options.coop === true
      ? [makeAttacker(seat0Paragon), makeAttacker(seat1Paragon), defender]
      : [makeAttacker(seat0Paragon), defender];

  const defenderSeat = players.length - 1;
  const openingRaids: OpeningRaidSetup[] =
    options.coop === true
      ? [
          { attacker: 0, defender: defenderSeat },
          { attacker: 1, defender: defenderSeat },
        ]
      : [{ attacker: 0, defender: defenderSeat }];

  return {
    seed: options.seed >>> 0,
    mode: 'expedition',
    length: 'quick',
    mutators: [...spec.mutators],
    players,
    openingRaids,
    islandTopology: spec.islandTopology,
    biomeId: spec.biomeId,
    bossId: spec.bossId,
    expeditionStage: spec.stage,
    relicIds,
    enableWorldEvents: false,
    enableBiomeHazards: options.enableBiomeHazards ?? true,
  };
}

/**
 * Picks up to 3 distinct deterministic relic IDs from `EXPEDITION_RELICS` not
 * already in `state.expedition.activeRelics` using `state.rng`, stores them in
 * `state.expedition.pendingChoices`, and returns the offered list.
 */
export function offerExpeditionRelics(state: SimState): readonly string[] {
  const expedition = state.expedition;
  if (expedition === null) return [];

  const active = new Set(expedition.activeRelics);
  const pool: string[] = [];
  for (const relic of EXPEDITION_RELICS) {
    if (!active.has(relic.id)) pool.push(relic.id);
  }

  const picks: string[] = [];
  const count = Math.min(3, pool.length);
  for (let i = 0; i < count; i += 1) {
    const pickIdx = nextInt(state.rng, pool.length);
    const chosen = pool[pickIdx];
    if (chosen !== undefined) picks.push(chosen);
    // Swap-pop keeps selection deterministic without mutating outside pool.
    const last = pool.pop();
    if (last !== undefined && pickIdx < pool.length) {
      pool[pickIdx] = last;
    }
  }

  expedition.pendingChoices = picks;
  return picks;
}

/** Validates whether `player` may draft `cmd.relicId` from the active Expedition offering. */
export function checkDraftRelic(
  ctx: Ctx,
  player: SimPlayer,
  cmd: DraftRelicCommand,
): RejectReason | null {
  if (typeof cmd.relicId !== 'string' || cmd.relicId.length === 0) return 'malformed';
  const expedition = ctx.state.expedition;
  if (expedition === null || expedition.pendingChoices.length === 0) return 'noRelicChoice';
  if (player.team !== 0) return 'notYours';
  if (!expedition.pendingChoices.includes(cmd.relicId)) return 'noRelicChoice';
  if (relicById(cmd.relicId) === undefined) return 'unknownType';
  return null;
}

/**
 * Applies a validated `draftRelic` command: appends the drafted relic to
 * `activeRelics`, clears `pendingChoices`, and emits `relicDrafted`.
 */
export function applyDraftRelic(ctx: Ctx, player: SimPlayer, cmd: DraftRelicCommand): void {
  const expedition = ctx.state.expedition;
  if (expedition === null) return;
  if (!expedition.pendingChoices.includes(cmd.relicId)) return;

  if (!expedition.activeRelics.includes(cmd.relicId)) {
    expedition.activeRelics.push(cmd.relicId);
  }
  expedition.pendingChoices = [];

  ctx.events.push({
    tick: ctx.state.tick,
    type: 'relicDrafted',
    player: player.id,
    relicId: cmd.relicId,
    stage: expedition.stage,
  });
}
