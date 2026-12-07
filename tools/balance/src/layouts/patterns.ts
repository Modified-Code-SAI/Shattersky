/**
 * Stronghold patterns: six different answers to "how will they attack me?".
 *
 * Each pattern is a way of laying out the same set of buildings. The balance
 * runs raid all of them, so that no single way of building wins too often,
 * and a computer Warden picks one to build its own stronghold from.
 *
 * A pattern is built from a seed. The same pattern, tier and seed always give
 * the same stronghold. Different seeds turn it, mirror it and move its pieces
 * about a little, the way two players with the same idea build differently.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import { ANGLE_TURN, FIXED_ONE, type Angle, type StructureSetup } from '@shattersky/protocol';
import { fx, nextInt, seedRng, type RngState } from '@shattersky/sim';
import { aimFixedWeapons } from './aim.ts';
import { assertLegalLayout, mirrorLayout, turnLayout, type Layout } from './layout.ts';
import { boxAround, createPlot, type Plot } from './plot.ts';
import { layTraps } from './traps.ts';

export const PATTERN_IDS = ['keep', 'bastions', 'sprawl', 'outposts', 'corner', 'twin'] as const;

/** The name of a stronghold pattern. */
export type PatternId = (typeof PATTERN_IDS)[number];

/** What each pattern is, in a sentence, for reports and for the interface. */
export const PATTERN_NOTES: Readonly<Record<PatternId, string>> = {
  keep: 'Defenses packed tight against the Starheart, all inside one wall.',
  bastions: 'The Starheart walled in the middle, each defense in a small fort of its own.',
  sprawl: 'Buildings spread wide to cost raiders time, defenses in a loose ring.',
  outposts: 'Defenses pushed out to shoot at the landing ring, everything else behind them.',
  corner: 'The whole stronghold packed against one edge of the island.',
  twin: 'Two clusters far apart: the Starheart in one, the stores in the other.',
};

/** What to build. */
export interface StrongholdOrder {
  readonly pattern: PatternId;
  /** The Ascension tier of the Warden who builds it. */
  readonly tier: number;
  readonly seed: number;
  /**
   * How many of each defense to build. Leave it out for all the tier allows.
   * The balance runs use it to compare defenses at equal cost.
   */
  readonly defenses?: Readonly<Record<string, number>>;
  /**
   * False leaves the traps out. The buildings and walls are the same either
   * way, which is how the balance runs measure what the traps are worth.
   */
  readonly traps?: boolean;
  readonly data?: GameData;
}

/** The buildings a pattern has to find room for, besides the Starheart and walls. */
interface Kit {
  readonly defenses: readonly string[];
  /**
   * The buildings whose defenders come out to fight: the Paragon Sanctum and
   * the Garrison Hall. They stand close to the Starheart, so that the Paragon
   * and the garrison meet raiders where it matters most.
   */
  readonly guards: readonly string[];
  readonly others: readonly string[];
}

/** The tile a point lies on, `radiusMilli` thousandths of a tile from (cx, cy) at an angle. */
function spot(cx: number, cy: number, radiusMilli: number, angle: Angle): { x: number; y: number } {
  const turn = ((Math.trunc(angle) % ANGLE_TURN) + ANGLE_TURN) % ANGLE_TURN;
  return {
    x: cx + Math.round((radiusMilli * fx.cos(turn)) / (FIXED_ONE * 1000)),
    y: cy + Math.round((radiusMilli * fx.sin(turn)) / (FIXED_ONE * 1000)),
  };
}

/**
 * Builds a list of structures at even steps round a circle, or round the part
 * of one that `sweep` covers. Returns what was built.
 */
function around(
  plot: Plot,
  types: readonly string[],
  cx: number,
  cy: number,
  radiusMilli: number,
  start: Angle,
  gap: number,
  sweep: number = ANGLE_TURN,
): StructureSetup[] {
  const built: StructureSetup[] = [];
  const steps = sweep === ANGLE_TURN ? types.length : Math.max(1, types.length - 1);
  types.forEach((type, i) => {
    const at = spot(cx, cy, radiusMilli, start + Math.trunc((sweep * i) / steps));
    // On a crowded island the buildings stand closer together than the pattern would like.
    for (let room = gap; room >= 0; room--) {
      if (plot.placeNear(type, at.x, at.y, room) === null) continue;
      built.push(plot.entries.at(-1)!);
      break;
    }
  });
  return built;
}

/** Walls in a group of structures, or failing that only the first of them. */
function wallIn(plot: Plot, group: readonly StructureSetup[], gates: number): void {
  if (group.length === 0) return;
  if (plot.wallRing(boxAround(group.map((entry) => plot.boxOf(entry))), 0, gates)) return;
  plot.wallRing(plot.boxOf(group[0]!), 0, gates);
}

/**
 * Builds the guard buildings as near as they will go to the first structure
 * built, which is the Starheart, just outside whatever walls it in.
 */
function nearCore(plot: Plot, guards: readonly string[]): void {
  const core = plot.entries[0];
  if (core === undefined) return;
  const box = plot.boxOf(core);
  const cx = Math.floor((box.x0 + box.x1) / 2);
  const cy = Math.floor((box.y0 + box.y1) / 2);
  for (const type of guards) {
    if (plot.placeNear(type, cx, cy, 1) === null) plot.placeNear(type, cx, cy, 0);
  }
}

type Pattern = (plot: Plot, kit: Kit, rng: RngState) => void;

const PATTERNS: Readonly<Record<PatternId, Pattern>> = {
  keep(plot, kit, rng) {
    const middle = plot.size / 2;
    const start = nextInt(rng, ANGLE_TURN);
    plot.place('starheart', middle - 2, middle - 2);
    // Hard against the Starheart's sides, so that one ring of walls holds them all.
    const core = [plot.entries[0]!, ...around(plot, kit.defenses, middle, middle, 3000, start, 0)];
    wallIn(plot, core, 2);
    nearCore(plot, kit.guards);
    around(plot, kit.others, middle, middle, 11_000, start + ANGLE_TURN / 8, 1);
  },

  bastions(plot, kit, rng) {
    const middle = plot.size / 2;
    const start = nextInt(rng, ANGLE_TURN);
    plot.place('starheart', middle - 2, middle - 2);
    plot.wallRing(plot.boxOf(plot.entries[0]!), 0, 1);
    const forts = around(plot, kit.defenses, middle, middle, 8500, start, 2);
    // Bastion Towers first (for Bastion Rampart), then the tallest towers.
    const byPriority = [...forts].sort(
      (a, b) =>
        (b.type === 'bastionTower' ? 1 : 0) - (a.type === 'bastionTower' ? 1 : 0) ||
        (plot.index.structure(b.type)?.heightMilli ?? 0) -
          (plot.index.structure(a.type)?.heightMilli ?? 0),
    );
    for (const fort of byPriority) plot.wallRing(plot.boxOf(fort), 0, 0);
    nearCore(plot, kit.guards);
    around(plot, kit.others, middle, middle, 12_500, start + ANGLE_TURN / 8, 1);
  },

  sprawl(plot, kit, rng) {
    const middle = plot.size / 2;
    const start = nextInt(rng, ANGLE_TURN);
    plot.place('starheart', middle - 2, middle - 2);
    plot.wallRing(plot.boxOf(plot.entries[0]!), 1, 2);
    around(plot, kit.defenses, middle, middle, 7000, start, 2);
    nearCore(plot, kit.guards);
    around(plot, kit.others, middle, middle, 12_500, start + ANGLE_TURN / 8, 2);
  },

  outposts(plot, kit, rng) {
    const middle = plot.size / 2;
    const start = nextInt(rng, ANGLE_TURN);
    plot.place('starheart', middle - 2, middle - 2);
    plot.wallRing(plot.boxOf(plot.entries[0]!), 0, 1);
    around(plot, kit.defenses, middle, middle, 12_500, start, 1);
    nearCore(plot, kit.guards);
    around(plot, kit.others, middle, middle, 7500, start + ANGLE_TURN / 8, 1);
  },

  corner(plot, kit, rng) {
    const middle = plot.size / 2;
    // Hard against the north edge of the build area. Turning the layout
    // afterwards puts it against any edge.
    const cy = middle + 10;
    plot.placeNear('starheart', middle, cy, 0);
    const jitter = nextInt(rng, ANGLE_TURN / 16);
    // Defenses in an arc on the open side, facing the middle of the island.
    const core = [
      plot.entries[0]!,
      ...around(
        plot,
        kit.defenses,
        middle,
        cy,
        5200,
        ANGLE_TURN / 2 + ANGLE_TURN / 16 + jitter,
        0,
        (ANGLE_TURN * 3) / 8,
      ),
    ];
    wallIn(plot, core, 1);
    nearCore(plot, kit.guards);
    around(
      plot,
      kit.others,
      middle,
      cy,
      10_500,
      ANGLE_TURN / 2 + ANGLE_TURN / 12 + jitter,
      1,
      ANGLE_TURN / 3,
    );
  },

  twin(plot, kit, rng) {
    const middle = plot.size / 2;
    const start = nextInt(rng, ANGLE_TURN);
    const west = middle - 8;
    const east = middle + 8;
    plot.placeNear('starheart', west, middle, 0);
    // Every other defense guards the Starheart. The rest guard the stores.
    const home = kit.defenses.filter((_, i) => i % 2 === 0);
    const away = kit.defenses.filter((_, i) => i % 2 === 1);
    const core = [plot.entries[0]!, ...around(plot, home, west, middle, 4600, start, 0)];
    wallIn(plot, core, 1);
    nearCore(plot, kit.guards);
    around(plot, kit.others, east, middle, 3600, start, 1);
    around(plot, away, east, middle, 6800, start + ANGLE_TURN / 8, 1);
  },
};

/** Mixed into a stronghold's seed for the generator that lays its traps. */
const TRAP_SEED = 0x7a95;

/** Shuffles a list in place with the seeded generator. */
function shuffle<T>(list: T[], rng: RngState): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = nextInt(rng, i + 1);
    const held = list[i]!;
    list[i] = list[j]!;
    list[j] = held;
  }
  return list;
}

/**
 * What a Warden of this tier builds besides the Starheart and walls: as many
 * of everything as the tier allows. When that is more than the tier's
 * structure limit, the defenses stay and the other buildings are thinned out,
 * one at a time from whichever type there is most of.
 *
 * One thing it leaves out: a defense that shoots only at the air, at a tier
 * where nothing flies yet. The Stormpiercer can be built a tier before the
 * first flyer, and a Warden whose rivals are at that tier too has no use for it.
 */
export function kitFor(
  data: GameData,
  tier: number,
  defenses?: Readonly<Record<string, number>>,
): Kit {
  const kit = { defenses: [] as string[], guards: [] as string[], others: [] as string[] };
  const somethingFlies = data.units.some((unit) => unit.layer === 'air' && unit.unlockTier <= tier);
  for (const def of data.structures) {
    if (def.unlockTier > tier) continue;
    if (def.category === 'core' || def.category === 'wall' || def.category === 'trap') continue;
    const allowed = def.maxCount[tier - 1] ?? 0;
    if (def.category === 'defense') {
      if (def.weapon?.hits === 'air' && !somethingFlies) continue;
      const count = Math.min(allowed, defenses === undefined ? allowed : (defenses[def.id] ?? 0));
      for (let i = 0; i < count; i++) kit.defenses.push(def.id);
    } else if (def.role === 'homesParagon' || def.role === 'holdsGarrison') {
      for (let i = 0; i < allowed; i++) kit.guards.push(def.id);
    } else {
      for (let i = 0; i < allowed; i++) kit.others.push(def.id);
    }
  }
  // The Starheart takes one place of the limit.
  const limit = (data.ascension.find((entry) => entry.tier === tier)?.structureLimit ?? 1) - 1;
  const size = (): number => kit.defenses.length + kit.guards.length + kit.others.length;
  for (const list of [kit.others, kit.guards, kit.defenses]) {
    while (size() > limit && list.length > 0) {
      const counts = new Map<string, number>();
      for (const type of list) counts.set(type, (counts.get(type) ?? 0) + 1);
      let most = list[0]!;
      for (const [type, count] of counts) {
        if (count >= (counts.get(most) ?? 0)) most = type;
      }
      list.splice(list.lastIndexOf(most), 1);
    }
  }
  return kit;
}

/** The widest gap a pattern leaves between two buildings, in tiles. */
const WIDEST_GAP = 2;

/** A plot on which every gap asked for is `squeeze` tiles tighter. */
function squeezed(plot: Plot, squeeze: number): Plot {
  if (squeeze === 0) return plot;
  return {
    ...plot,
    placeNear: (type, cx, cy, gap = 0) => plot.placeNear(type, cx, cy, Math.max(0, gap - squeeze)),
  };
}

/**
 * Builds a stronghold: every building the tier allows, laid out in a pattern.
 * The result is always legal for the tier.
 *
 * A pattern that spreads its buildings out can leave no gap wide enough for
 * the last of them, once a tier allows many. Then the stronghold is built
 * again from the start with every gap a tile tighter, until all of it has a
 * place. A stronghold that had room the first time is not changed by this.
 */
export function buildStronghold(order: StrongholdOrder): Layout {
  const data = order.data ?? GAME_DATA;
  const kit = kitFor(data, order.tier, order.defenses);
  const wanted = kit.defenses.length + kit.guards.length + kit.others.length;
  for (let squeeze = 0; squeeze <= WIDEST_GAP; squeeze++) {
    const rng = seedRng(order.seed >>> 0);
    const plot = createPlot(data, order.tier);
    // The widest buildings go first, while there is still a gap their size.
    const side = (type: string): number => plot.index.structure(type)?.footprint.w ?? 0;
    const shuffled: Kit = {
      defenses: shuffle([...kit.defenses], rng),
      guards: kit.guards,
      others: shuffle([...kit.others], rng).sort((a, b) => side(b) - side(a)),
    };
    PATTERNS[order.pattern](squeezed(plot, squeeze), shuffled, rng);
    const built = plot.entries.filter((entry) => {
      const category = plot.index.structure(entry.type)?.category;
      return category !== 'wall' && category !== 'core' && category !== 'trap';
    }).length;
    if (built !== wanted) continue;
    // A weapon that does not turn is aimed once everything stands.
    aimFixedWeapons(plot);
    // Traps take their chances from a generator of their own, so that laying
    // them moves no building.
    if (order.traps !== false) layTraps(plot, seedRng((order.seed ^ TRAP_SEED) >>> 0));

    let layout = turnLayout(plot.layout(), nextInt(rng, 4), data);
    if (nextInt(rng, 2) === 1) layout = mirrorLayout(layout, data);
    assertLegalLayout(layout, order.tier, data, `The ${order.pattern} stronghold`);
    return layout;
  }
  throw new Error(`The ${order.pattern} stronghold found no room for some of its buildings`);
}
