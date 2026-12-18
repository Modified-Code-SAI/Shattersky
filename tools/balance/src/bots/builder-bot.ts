/**
 * The builder bot: a computer Warden growing its stronghold through a match.
 *
 * A match gives every Warden a Starheart, a Muster Field, a Sky Dock and a
 * Paragon Sanctum, and nothing else. This bot builds the rest, the way a
 * player does: with `placeStructure`, `moveStructure` and `upgradeStructure`,
 * paid from the seat's own stores, as fast as its Wisps allow.
 *
 * What it builds is one of the stronghold patterns the balance runs judge
 * (`buildStronghold`), so a bot's stronghold in a match is as good or as bad
 * as the same pattern is in the reports. It has one plan for each Ascension
 * tier, made when the bot is created so that no tick has to wait for one. At
 * a new tier it moves what stands to where the new plan wants it, which costs
 * nothing, and buys what is missing: collectors first, then the War Hall, the
 * defenses, the other buildings, traps and walls. When every building of the
 * tier stands it ascends, no sooner than a player who invests steadily would,
 * and with what is left over it raises its buildings' levels.
 *
 * - A **novice** builds a pattern that falls easily, a piece every three
 *   seconds, ascends late and never upgrades.
 * - A **veteran** builds a middling pattern at a steady pace and upgrades.
 * - A **master** builds a pattern that holds, quickly, and ascends early.
 *
 * It never trains, raids or defends: the raid bot and the defense bot do
 * that. It rolls no dice after it is created, and reads nothing but the
 * world, so the same seed in the same match builds the same stronghold.
 */
import {
  GAME_DATA,
  indexGameData,
  type DataIndex,
  type GameData,
  type ResourceAmounts,
  type StructureDef,
} from '@shattersky/data';
import {
  TICK_RATE,
  type Command,
  type PlayerView,
  type StructureSetup,
  type StructureView,
  type WorldView,
} from '@shattersky/protocol';
import {
  computeIslandSynergies,
  previewPlacementSynergies,
  type SynergyKind,
  type SynergyLink,
  type SynergyStructure,
} from '@shattersky/sim';
import { footprint, insideBuildArea, type Layout } from '../layouts/layout.ts';
import { buildStronghold, type PatternId } from '../layouts/patterns.ts';
import { personalityProfile, type BotPersonalityId } from './personalities.ts';
import type { Bot, Difficulty } from './raid-bot.ts';

export interface BuilderBotOptions {
  readonly seat: number;
  readonly difficulty: Difficulty;
  /** Chooses the pattern and which of its variations is built. */
  readonly seed: number;
  readonly data?: GameData;
  /** The pattern to build. Left out, the level and the seed choose one. */
  readonly pattern?: PatternId;
  /** Optional rival personality tuning wall/defense spending bias and pattern preference. */
  readonly personality?: BotPersonalityId;
}

/** A builder bot, which also tells the rest of its seat what it is saving for. */
export interface BuilderBot extends Bot {
  /**
   * What it wants left in the stores just now: the next tier's price, from
   * the moment that tier is due and every building of this one is bought.
   * Empty at any other time. Whoever spends for the same seat (on troops,
   * research, Invocations) should leave this much alone.
   */
  readonly saving: () => ResourceAmounts;
}

/**
 * The patterns each level builds, by how they fare from tier III up in the
 * balance reports: `keep` and `corner` fall, `bastions` and `sprawl` hold.
 */
export const BUILDER_PATTERNS: Readonly<Record<Difficulty, readonly PatternId[]>> = {
  novice: ['keep', 'corner'],
  veteran: ['outposts', 'twin'],
  master: ['bastions', 'sprawl'],
};

/** How many ticks pass between two looks at the stronghold. */
const PACE: Readonly<Record<Difficulty, number>> = {
  novice: 3 * TICK_RATE,
  veteran: TICK_RATE,
  master: TICK_RATE / 2,
};

/** How many pieces it buys in one look. */
const PIECES: Readonly<Record<Difficulty, number>> = { novice: 1, veteran: 2, master: 4 };

/** Moving costs nothing, so a whole stronghold is rearranged within seconds. */
const MOVES_A_LOOK = 12;

/**
 * When a player who invests steadily reaches each tier, in seconds of a
 * standard match, from the design. A bot ascends no sooner than its level's
 * share of this.
 */
const TYPICAL_ASCENT_S = [0, 150, 360, 600, 840];
const ASCENT_SHARE: Readonly<Record<Difficulty, number>> = {
  novice: 1.3,
  veteran: 1,
  master: 0.8,
};
/** The design has a quick match of 12 minutes where a standard one runs 20. */
const QUICK_SHARE = 0.6;

/** How often it asks again for a piece the game did not take before it gives the piece up. */
const TRIES = 3;

const SYNERGY_ANCHORS = new Set([
  'invocationForge',
  'researchSpire',
  'stoneVault',
  'aetherCistern',
  'garrisonHall',
  'paragonSanctum',
]);

/** What is bought first: 0 before 1, and so on. */
function rankOf(def: StructureDef, personality?: BotPersonalityId): number {
  if (def.produces !== undefined && def.category !== 'core') return 0;
  if (def.role === 'trainsSquads') return 1;
  if (personality !== undefined) {
    const profile = personalityProfile(personality);
    if (profile.wallDefenseBias > 1.2) {
      // Turtle Architect: prioritize Bastion Towers, defenses, and walls earlier.
      if (def.id === 'bastionTower') return 2;
      if (def.category === 'defense') return 3;
      if (def.id === 'wispLodge') return 4;
      if (SYNERGY_ANCHORS.has(def.id)) return 5;
      if (def.category === 'wall') return 6;
      if (def.category === 'trap') return 7;
      return 8;
    }
    if (profile.comboFocus) {
      // Combo Tactician: get Invocation Forge and Research Spire online early.
      if (def.id === 'wispLodge') return 2;
      if (def.id === 'invocationForge' || def.id === 'researchSpire') return 3;
      if (def.id === 'bastionTower') return 4;
      if (def.category === 'defense') return 5;
      if (SYNERGY_ANCHORS.has(def.id)) return 6;
      if (def.category === 'trap') return 8;
      if (def.category === 'wall') return 9;
      return 7;
    }
    if (profile.wallDefenseBias < 0.9) {
      // Aggro Rusher: favor economy/tech anchors over heavy walls.
      if (def.id === 'wispLodge') return 2;
      if (SYNERGY_ANCHORS.has(def.id)) return 3;
      if (def.id === 'bastionTower') return 4;
      if (def.category === 'defense') return 5;
      if (def.category === 'trap') return 7;
      if (def.category === 'wall') return 8;
      return 6;
    }
  }
  if (def.id === 'wispLodge') return 2;
  if (def.id === 'bastionTower') return 3;
  if (def.category === 'defense') return 4;
  if (SYNERGY_ANCHORS.has(def.id)) return 5;
  if (def.category === 'trap') return 7;
  if (def.category === 'wall') return 8;
  return 6;
}

/** Upgrade priority order: Architects upgrade defenses first once economy stands. */
function upgradeRankOf(def: StructureDef, personality?: BotPersonalityId): number {
  if (personality !== undefined && personalityProfile(personality).wallDefenseBias > 1.2) {
    if (def.id === 'bastionTower') return 0;
    if (def.category === 'defense') return 1;
    if (def.produces !== undefined && def.category !== 'core') return 2;
    if (def.role === 'trainsSquads') return 3;
    return 4 + rankOf(def, personality);
  }
  return rankOf(def, personality);
}

const SYNERGY_WEIGHT: Readonly<Record<SynergyKind, number>> = {
  forgeLink: 4,
  bastionRampart: 3,
  garrisonWatch: 4,
  heartwellAura: 3,
};

function scoreLinks(links: readonly SynergyLink[]): number {
  let total = 0;
  for (const link of links) total += SYNERGY_WEIGHT[link.kind];
  return total;
}

/**
 * Nudges synergy-relevant buildings (Bastion Towers, Forges/Spires, Quarries,
 * Aether Wells, Vaults, Cisterns) into legal nearby tiles that activate
 * Forge Link, Bastion Rampart, Heartwell Aura, and Garrison Watch without
 * overlapping any structure or leaving the build area.
 */
export function optimizePlanSynergies(layout: Layout, data: GameData, index: DataIndex): Layout {
  const size = data.rules.island.sizeTiles;
  const entries: StructureSetup[] = layout.map((entry) => ({
    ...entry,
    tile: { ...entry.tile },
  }));
  const taken = new Int32Array(size * size).fill(-1);
  const asSynergy: SynergyStructure[] = [];

  const footprintOfEntry = (entry: StructureSetup): { w: number; h: number } => {
    const def = index.structure(entry.type);
    return def === undefined ? { w: 1, h: 1 } : footprint(def, entry.facing);
  };

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const { w, h } = footprintOfEntry(entry);
    for (let y = entry.tile.ty; y < entry.tile.ty + h; y++) {
      for (let x = entry.tile.tx; x < entry.tile.tx + w; x++) {
        taken[y * size + x] = i;
      }
    }
    asSynergy.push({
      id: i + 1,
      type: entry.type,
      island: 0,
      tile: entry.tile,
      facing: entry.facing,
      state: 'active',
    });
  }

  const fitsAt = (idx: number, tx: number, ty: number, w: number, h: number): boolean => {
    if (!insideBuildArea(data, tx, ty, w, h)) return false;
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) {
        const holder = taken[y * size + x]!;
        if (holder !== -1 && holder !== idx) return false;
      }
    }
    return true;
  };

  const partnerIndices = (type: string): { anchors: number[]; maxGap: number } | null => {
    const match = (predicate: (entry: StructureSetup) => boolean): number[] => {
      const list: number[] = [];
      for (let i = 0; i < entries.length; i++) {
        if (predicate(entries[i]!)) list.push(i);
      }
      return list;
    };
    switch (type) {
      case 'quarry':
        return {
          anchors: match((e) => e.type === 'starheart' || e.type === 'stoneVault'),
          maxGap: 0,
        };
      case 'aetherWell':
        return {
          anchors: match((e) => e.type === 'starheart' || e.type === 'aetherCistern'),
          maxGap: 0,
        };
      case 'stoneVault':
        return { anchors: match((e) => e.type === 'quarry'), maxGap: 0 };
      case 'aetherCistern':
        return { anchors: match((e) => e.type === 'aetherWell'), maxGap: 0 };
      case 'invocationForge':
      case 'researchSpire':
        return {
          anchors: match((e) => index.structure(e.type)?.category === 'defense'),
          maxGap: 1,
        };
      case 'bastionTower':
        return {
          anchors: match(
            (e) =>
              e.type === 'wall' ||
              e.type === 'gate' ||
              e.type === 'warHall' ||
              e.type === 'garrisonHall' ||
              e.type === 'paragonSanctum' ||
              e.type === 'invocationForge' ||
              e.type === 'researchSpire',
          ),
          maxGap: 1,
        };
      default:
        return null;
    }
  };

  const order = [
    'bastionTower',
    'invocationForge',
    'researchSpire',
    'quarry',
    'aetherWell',
    'stoneVault',
    'aetherCistern',
  ];

  for (const targetType of order) {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      if (entry.type !== targetType) continue;
      const spec = partnerIndices(entry.type);
      if (spec === null || spec.anchors.length === 0) continue;
      const { w, h } = footprintOfEntry(entry);
      const origX = entry.tile.tx;
      const origY = entry.tile.ty;
      const currentScore = scoreLinks(
        previewPlacementSynergies(
          asSynergy,
          index,
          0,
          { type: entry.type, tile: entry.tile, facing: entry.facing },
          i + 1,
        ),
      );

      // Collect legal candidate tiles adjacent to (or within maxGap of) synergy partners.
      const seen = new Set<number>();
      let bestScore = currentScore;
      let bestDistSq = 0;
      let bestX = origX;
      let bestY = origY;

      for (const anchorIdx of spec.anchors) {
        if (anchorIdx === i) continue;
        const anchor = entries[anchorIdx]!;
        const af = footprintOfEntry(anchor);
        const minTx = Math.max(0, anchor.tile.tx - w - spec.maxGap);
        const maxTx = Math.min(size - w, anchor.tile.tx + af.w + spec.maxGap);
        const minTy = Math.max(0, anchor.tile.ty - h - spec.maxGap);
        const maxTy = Math.min(size - h, anchor.tile.ty + af.h + spec.maxGap);
        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            // Only test perimeter tiles around the anchor (not interiors).
            if (tx > minTx && tx < maxTx && ty > minTy && ty < maxTy && spec.maxGap === 0) {
              continue;
            }
            const key = ty * size + tx;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!fitsAt(i, tx, ty, w, h)) continue;
            const links = previewPlacementSynergies(
              asSynergy,
              index,
              0,
              { type: entry.type, tile: { tx, ty }, facing: entry.facing },
              i + 1,
            );
            const score = scoreLinks(links);
            if (score <= currentScore) continue;
            const dx = tx - origX;
            const dy = ty - origY;
            const distSq = dx * dx + dy * dy;
            if (
              score > bestScore ||
              (score === bestScore &&
                (distSq < bestDistSq ||
                  (distSq === bestDistSq && (ty < bestY || (ty === bestY && tx < bestX)))))
            ) {
              bestScore = score;
              bestDistSq = distSq;
              bestX = tx;
              bestY = ty;
            }
          }
        }
      }

      if (bestScore > currentScore && (bestX !== origX || bestY !== origY)) {
        for (let y = origY; y < origY + h; y++) {
          for (let x = origX; x < origX + w; x++) taken[y * size + x] = -1;
        }
        for (let y = bestY; y < bestY + h; y++) {
          for (let x = bestX; x < bestX + w; x++) taken[y * size + x] = i;
        }
        const moved: StructureSetup = { ...entry, tile: { tx: bestX, ty: bestY } };
        entries[i] = moved;
        asSynergy[i] = { ...asSynergy[i]!, tile: moved.tile };
      }
    }
  }
  return entries;
}

/** True for what counts toward a tier's structure limit: everything but walls and traps. */
function isBuilding(def: StructureDef): boolean {
  return def.category !== 'wall' && def.category !== 'trap';
}

function canPay(have: Budget, cost: ResourceAmounts): boolean {
  return (
    have.skystone >= (cost.skystone ?? 0) &&
    have.aether >= (cost.aether ?? 0) &&
    have.starshards >= (cost.starshards ?? 0)
  );
}

interface Budget {
  skystone: number;
  aether: number;
  starshards: number;
}

function spend(have: Budget, cost: ResourceAmounts): void {
  have.skystone -= cost.skystone ?? 0;
  have.aether -= cost.aether ?? 0;
  have.starshards -= cost.starshards ?? 0;
}

/**
 * A plan for every tier: the pattern asked for, or failing that one that
 * finds room. Null for a tier no pattern could be built at, which leaves the
 * stronghold as it stands at that tier. Skilled bots also optimize the plan
 * for adjacency synergies.
 */
function plansFor(
  data: GameData,
  index: DataIndex,
  patterns: readonly PatternId[],
  seed: number,
  optimize: boolean,
): (Layout | null)[] {
  const plans: (Layout | null)[] = [];
  for (const tierDef of data.ascension) {
    let plan: Layout | null = null;
    // A crowded pattern can fail to find room on one variation and not the next.
    for (const pattern of [...patterns, 'outposts', 'keep'] as const) {
      for (let turn = 0; turn < 4 && plan === null; turn++) {
        try {
          const built = buildStronghold({ pattern, tier: tierDef.tier, seed: seed + turn, data });
          plan = optimize ? optimizePlanSynergies(built, data, index) : built;
        } catch {
          plan = null;
        }
      }
      if (plan !== null) break;
    }
    plans.push(plan);
  }
  return plans;
}

/** Creates a bot that builds one seat's stronghold up through a match. */
export function createBuilderBot(options: BuilderBotOptions): BuilderBot {
  const data = options.data ?? GAME_DATA;
  const index: DataIndex = indexGameData(data);
  const { seat, difficulty, personality } = options;
  const size = data.rules.island.sizeTiles;
  const choices = BUILDER_PATTERNS[difficulty];
  const preferred =
    personality !== undefined && difficulty !== 'novice'
      ? personalityProfile(personality).preferredPatterns
      : choices;
  const first = options.pattern ?? preferred[(options.seed >>> 0) % preferred.length]!;
  // The other patterns stand in when the first finds no room.
  const orderedPatterns = [
    first,
    ...preferred.filter((id) => id !== first),
    ...choices.filter((id) => id !== first && !preferred.includes(id)),
  ];
  const plans = plansFor(data, index, orderedPatterns, options.seed, difficulty !== 'novice');
  const pace = PACE[difficulty];

  /** The tier the notes below belong to. They start afresh with every plan. */
  let notedTier = 0;
  /** What it is keeping for the next tier at the moment. */
  let saving: ResourceAmounts = {};
  /** Plan entries the game would not take, by their place in the plan. */
  const given = new Set<number>();
  const tries = new Map<number, number>();

  const tilesOf = (type: string, tx: number, ty: number, facing: StructureSetup['facing']) => {
    const def = index.structure(type);
    const { w, h } = def === undefined ? { w: 1, h: 1 } : footprint(def, facing);
    const tiles: number[] = [];
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) tiles.push(y * size + x);
    }
    return { tiles, w, h };
  };

  /** Counts one more try at a plan entry. True once it has had its share. */
  const triedOut = (at: number): boolean => {
    const count = (tries.get(at) ?? 0) + 1;
    tries.set(at, count);
    if (count > TRIES) given.add(at);
    return count > TRIES;
  };

  const earliestAscent = (world: WorldView, tier: number): number => {
    const standardMs = 21 * 60_000;
    const lengthShare =
      world.match.durationMs !== null
        ? Math.max(0.2, Math.min(1.5, world.match.durationMs / standardMs))
        : world.match.length === 'quick'
          ? QUICK_SHARE
          : 1;
    const share = ASCENT_SHARE[difficulty] * lengthShare;
    return Math.round((TYPICAL_ASCENT_S[tier] ?? 0) * share * TICK_RATE);
  };

  const act = (world: WorldView): Command[] => {
    const player: PlayerView | undefined = world.players[seat];
    if (player === undefined || world.match.phase === 'ended') return [];
    if (world.tick % pace !== 0) return [];
    // Nothing can be built or moved while the stronghold is raided.
    if (player.raidedBy !== null) return [];
    const plan = plans[player.tier - 1] ?? null;
    const tierDef = index.tier(player.tier);
    saving = {};
    if (plan === null || tierDef === undefined) return [];
    if (notedTier !== player.tier) {
      notedTier = player.tier;
      given.clear();
      tries.clear();
    }

    const paying =
      world.match.mode === 'duel' ||
      world.match.mode === 'freeForAll' ||
      world.match.mode === 'teams';
    const budget: Budget = { ...player.resources };
    let wispsFree = player.wisps - player.wispsBusy;
    const commands: Command[] = [];

    // What stands, and which tiles it takes.
    const mine: StructureView[] = world.structures.filter(
      (structure) => structure.owner === seat && structure.island === seat,
    );
    const taken = new Map<number, number>();
    const cover = (structure: StructureView): number[] =>
      tilesOf(structure.type, structure.tile.tx, structure.tile.ty, structure.facing).tiles;
    for (const structure of mine)
      for (const tile of cover(structure)) taken.set(tile, structure.id);
    const freeFor = (tiles: readonly number[], self: number | null): boolean =>
      tiles.every((tile) => {
        const holder = taken.get(tile);
        return holder === undefined || holder === self;
      });

    // Which plan entries are met by something that stands on them already.
    const wanted = new Map<string, number[]>();
    const planTiles = new Set<number>();
    plan.forEach((entry, at) => {
      const key = `${entry.type}:${entry.tile.tx}:${entry.tile.ty}`;
      const list = wanted.get(key);
      if (list === undefined) wanted.set(key, [at]);
      else list.push(at);
      for (const tile of tilesOf(entry.type, entry.tile.tx, entry.tile.ty, entry.facing).tiles) {
        planTiles.add(tile);
      }
    });
    const met = new Set<number>();
    const loose: StructureView[] = [];
    for (const structure of mine) {
      const key = `${structure.type}:${structure.tile.tx}:${structure.tile.ty}`;
      const at = wanted.get(key)?.find((entry) => !met.has(entry));
      if (at === undefined) {
        loose.push(structure);
        continue;
      }
      met.add(at);
      // Standing in the right place and facing the wrong way: turned where it stands.
      const entry = plan[at]!;
      if (structure.facing !== entry.facing && commands.length < MOVES_A_LOOK) {
        const turned = tilesOf(entry.type, entry.tile.tx, entry.tile.ty, entry.facing).tiles;
        if (freeFor(turned, structure.id) && !triedOut(at)) {
          commands.push({
            type: 'moveStructure',
            structure: structure.id,
            tile: entry.tile,
            facing: entry.facing,
          });
        }
      }
    }
    const open = new Map<string, number[]>();
    plan.forEach((entry, at) => {
      if (met.has(at) || given.has(at)) return;
      const list = open.get(entry.type);
      if (list === undefined) open.set(entry.type, [at]);
      else list.push(at);
    });

    // What stands in the wrong place goes to a place the plan has for its kind.
    const waiting: { structure: StructureView; at: number }[] = [];
    for (const structure of loose) {
      const at = open.get(structure.type)?.shift();
      if (at !== undefined) waiting.push({ structure, at });
    }
    let moved = 0;
    for (const { structure, at } of waiting) {
      if (commands.length >= MOVES_A_LOOK) break;
      const entry = plan[at]!;
      const target = tilesOf(entry.type, entry.tile.tx, entry.tile.ty, entry.facing).tiles;
      if (!freeFor(target, structure.id)) continue;
      if (triedOut(at)) continue;
      for (const tile of cover(structure)) taken.delete(tile);
      for (const tile of target) taken.set(tile, structure.id);
      commands.push({
        type: 'moveStructure',
        structure: structure.id,
        tile: entry.tile,
        facing: entry.facing,
      });
      moved += 1;
    }
    // Everything that waits is in something else's way: one of the things in
    // the way steps aside, onto ground the plan has no use for.
    if (waiting.length > 0 && moved === 0 && commands.length === 0) {
      const { structure, at } = waiting[0]!;
      const entry = plan[at]!;
      const target = tilesOf(entry.type, entry.tile.tx, entry.tile.ty, entry.facing).tiles;
      const blockerId = target
        .map((tile) => taken.get(tile))
        .find((id) => id !== undefined && id !== structure.id);
      const blocker = mine.find((other) => other.id === blockerId);
      const def = blocker === undefined ? undefined : index.structure(blocker.type);
      let parked = false;
      if (blocker !== undefined && def !== undefined) {
        const { w, h } = footprint(def, blocker.facing);
        for (let ty = 0; ty + h <= size && !parked; ty++) {
          for (let tx = 0; tx + w <= size && !parked; tx++) {
            if (!insideBuildArea(data, tx, ty, w, h)) continue;
            const spot = tilesOf(blocker.type, tx, ty, blocker.facing).tiles;
            if (spot.some((tile) => planTiles.has(tile)) || !freeFor(spot, blocker.id)) continue;
            commands.push({
              type: 'moveStructure',
              structure: blocker.id,
              tile: { tx, ty },
              facing: blocker.facing,
            });
            parked = true;
          }
        }
      }
      if (!parked) given.add(at);
    }
    // While things are still finding their places, nothing new is bought.
    if (commands.length > 0 || waiting.length > 0) return commands;

    // Traps that went off are armed again, as far as the stores allow.
    if (world.tick % (5 * TICK_RATE) === 0) {
      let rearmed = false;
      for (const structure of mine) {
        const def = index.structure(structure.type);
        if (structure.state !== 'destroyed' || def?.category !== 'trap') continue;
        const cost = def.trap?.rearmCost ?? {};
        if (paying && !canPay(budget, cost)) continue;
        if (paying) spend(budget, cost);
        rearmed = true;
      }
      if (rearmed) commands.push({ type: 'rearmTraps' });
    }

    // What is missing is bought, the most useful first.
    const counts = new Map<string, number>();
    let counted = 0;
    for (const structure of mine) {
      counts.set(structure.type, (counts.get(structure.type) ?? 0) + 1);
      const def = index.structure(structure.type);
      if (def !== undefined && isBuilding(def)) counted += 1;
    }
    const missing = [...open.values()]
      .flat()
      .map((at) => ({ at, entry: plan[at]!, def: index.structure(plan[at]!.type) }))
      .filter((item): item is { at: number; entry: StructureSetup; def: StructureDef } => {
        return item.def !== undefined;
      })
      .sort((a, b) => rankOf(a.def, personality) - rankOf(b.def, personality) || a.at - b.at);
    let bought = 0;
    let buildingsLeft = 0;
    for (const { at, entry, def } of missing) {
      const sameType = counts.get(def.id) ?? 0;
      const allowed =
        def.unlockTier <= player.tier &&
        sameType < (def.maxCount[player.tier - 1] ?? 0) &&
        (!isBuilding(def) || counted < tierDef.structureLimit);
      if (!allowed) continue;
      if (isBuilding(def)) buildingsLeft += 1;
      if (bought >= PIECES[difficulty]) continue;
      const level = def.levels[0];
      if (level === undefined) continue;
      // A building it cannot pay for yet is saved for: nothing cheaper jumps the queue.
      if (paying && !canPay(budget, level.cost)) {
        if (isBuilding(def)) bought = PIECES[difficulty];
        continue;
      }
      if (paying && level.buildMs > 0 && wispsFree < 1) continue;
      const target = tilesOf(entry.type, entry.tile.tx, entry.tile.ty, entry.facing).tiles;
      if (!freeFor(target, null)) {
        triedOut(at);
        continue;
      }
      if (triedOut(at)) continue;
      commands.push({
        type: 'placeStructure',
        structureType: def.id,
        tile: entry.tile,
        facing: entry.facing,
      });
      for (const tile of target) taken.set(tile, -1);
      counts.set(def.id, sameType + 1);
      if (isBuilding(def)) counted += 1;
      if (paying) {
        spend(budget, level.cost);
        if (level.buildMs > 0) wispsFree -= 1;
      }
      bought += 1;
    }
    if (bought > 0 || buildingsLeft > 0) return commands;

    // Every building of the tier stands: on to the next tier, when it is time.
    const next = index.tier(player.tier + 1);
    const heart = mine.find((structure) => index.structure(structure.type)?.category === 'core');
    const due = next !== undefined && world.tick >= earliestAscent(world, player.tier);
    // Starshards are no part of what it saves: nothing else costs any, and
    // they come by themselves.
    const reserve: ResourceAmounts =
      due && next !== undefined
        ? { skystone: next.ascendCost.skystone ?? 0, aether: next.ascendCost.aether ?? 0 }
        : {};
    saving = reserve;
    if (next !== undefined && heart !== undefined && due && heart.state === 'active') {
      const wisp = !paying || next.ascendMs === 0 || wispsFree > 0;
      if (wisp && (!paying || canPay(budget, next.ascendCost))) {
        commands.push({ type: 'upgradeStructure', structure: heart.id });
        return commands;
      }
    }

    // What is left over raises a building's level, one at a time, and never
    // the money the next tier costs once that tier is due.
    if (difficulty === 'novice') return commands;
    const working = mine.some(
      (structure) =>
        structure.state === 'upgrading' && index.structure(structure.type)?.category === 'defense',
    );
    const synergies = computeIslandSynergies(mine, index, seat);
    const synergyBonus = (id: number): number => synergies.byId.get(id)?.badges.length ?? 0;
    const candidates = mine
      .map((structure) => ({ structure, def: index.structure(structure.type) }))
      .filter(
        (item): item is { structure: StructureView; def: StructureDef } =>
          item.def !== undefined &&
          isBuilding(item.def) &&
          item.def.category !== 'core' &&
          item.structure.state === 'active' &&
          item.structure.level < player.tier &&
          item.def.levels[item.structure.level] !== undefined &&
          // One defense at a time: an upgrading defense does not shoot.
          !(working && item.def.category === 'defense'),
      )
      .sort(
        (a, b) =>
          upgradeRankOf(a.def, personality) - upgradeRankOf(b.def, personality) ||
          a.structure.level - b.structure.level ||
          synergyBonus(b.structure.id) - synergyBonus(a.structure.id) ||
          a.structure.id - b.structure.id,
      );
    const pick = candidates[0];
    if (pick !== undefined) {
      const level = pick.def.levels[pick.structure.level]!;
      const after: Budget = { ...budget };
      spend(after, level.cost);
      // Only what the upgrade costs has to leave the next tier's price alone:
      // a level paid in Skystone does not wait for Aether.
      const kept = (resource: 'skystone' | 'aether'): boolean =>
        (level.cost[resource] ?? 0) === 0 || after[resource] >= (reserve[resource] ?? 0);
      const affordable =
        !paying || (canPay(budget, level.cost) && kept('skystone') && kept('aether'));
      if (affordable && (!paying || level.buildMs === 0 || wispsFree > 0)) {
        commands.push({ type: 'upgradeStructure', structure: pick.structure.id });
      }
    }
    return commands;
  };

  return { seat, act, saving: () => saving };
}
