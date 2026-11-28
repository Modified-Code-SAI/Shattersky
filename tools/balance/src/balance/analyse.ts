/**
 * Reading a balance run: who wins too often.
 *
 * The design's rule is that no unit, defense or layout pattern may win more
 * than 55% across the field. "Winning" is measured head to head:
 *
 * - Two things of the same kind are put in the same situation: the same
 *   opposition, the same budget, the same seed.
 * - The one whose raid goes better for its side wins the comparison. A raid
 *   is judged by its Sigils first and its destruction second. An equal result
 *   is half a win each.
 * - A thing's win rate is its share of all its comparisons.
 *
 * So 50% means "no better and no worse than the alternatives", and the rates
 * of one kind always average 50%.
 *
 * For units the comparison is between armies of equal capacity, and each
 * comparison counts for a unit by how much more of that unit one army holds
 * than the other. That way a unit is judged by what adding more of it does.
 *
 * Not every army is worth bringing, and a live game's win rates only ever
 * hold the armies players choose. So each army has a standing: how often it
 * beats the other armies of its tier. A comparison counts by the standing of
 * the armies in it. An army that loses to nearly everything, such as one made
 * of nothing but tanks, counts for about a tenth of what an army that players
 * would bring again and again does.
 */
import { PARAGON_SIDES, type ParagonSides } from './field.ts';
import type { RaidRecord } from './run.ts';

/** The design's limit: nothing may win more often than this. */
export const WIN_RATE_LIMIT = 0.55;

/** How often one thing came out ahead. */
export interface WinRate {
  readonly id: string;
  /** From 0 to 1. Not a number when there was nothing to compare. */
  readonly rate: number;
  /** How much comparing it rests on: every comparison, counted by its weight. */
  readonly comparisons: number;
  /**
   * How far the rate could be off by chance alone, as a 19-in-20 margin. It
   * is worked out from how much the rate differs from one variation of the
   * strongholds to the next. A rate of 0.58 with a margin of 0.05 is not yet
   * a sure finding. With one variation there is nothing to go by, and the
   * margin is the widest it can be.
   */
  readonly margin: number;
}

/** One side of a comparison: what it is made of and how well it did. */
interface Entry {
  /** How much of each thing it holds. Any scale, as long as it is the same within a group. */
  readonly features: Readonly<Record<string, number>>;
  /** Higher is better for the side being judged. */
  readonly score: number;
  /** How much its comparisons count. */
  readonly weight: number;
}

/** Sides that were all put in the same situation. */
interface Group {
  /** The variation it came from. Rates are compared across variations to judge chance. */
  readonly seed: number;
  readonly entries: readonly Entry[];
}

/** How well a raid went for the raider, as one number. */
export function raiderScore(record: RaidRecord): number {
  return record.sigils * 10_000 + record.destructionPermille;
}

/**
 * The 19-in-20 width of a mean of a few values, in standard errors. A mean of
 * four needs a much wider margin than a mean of forty.
 */
const WIDTH_BY_SPARE_VALUES = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23];

function widthFor(values: number): number {
  const spare = values - 1;
  if (spare < 1) return Infinity;
  return WIDTH_BY_SPARE_VALUES[spare - 1] ?? (spare <= 30 ? 2.1 : 1.96);
}

/** What one thing won and what was at stake for it, within one variation. */
interface Cell {
  won: number;
  weighed: number;
}

/**
 * Compares every pair within each group. For each thing, a pair counts by how
 * much more of it one side holds, and is won by that side when it did better.
 */
function headToHead(groups: Iterable<Group>): WinRate[] {
  /** By thing, then by seed. */
  const tally = new Map<string, Map<number, Cell>>();
  for (const group of groups) {
    const entries = group.entries;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i]!;
        const b = entries[j]!;
        const counts = a.weight * b.weight;
        if (counts <= 0) continue;
        const ids = new Set([...Object.keys(a.features), ...Object.keys(b.features)]);
        for (const id of [...ids].sort()) {
          const more = (a.features[id] ?? 0) - (b.features[id] ?? 0);
          if (more === 0) continue;
          const weight = Math.abs(more) * counts;
          const ahead = more > 0 ? a.score - b.score : b.score - a.score;
          let bySeed = tally.get(id);
          if (bySeed === undefined) {
            bySeed = new Map<number, Cell>();
            tally.set(id, bySeed);
          }
          let cell = bySeed.get(group.seed);
          if (cell === undefined) {
            cell = { won: 0, weighed: 0 };
            bySeed.set(group.seed, cell);
          }
          cell.weighed += weight;
          cell.won += weight * (ahead > 0 ? 1 : ahead === 0 ? 0.5 : 0);
        }
      }
    }
  }
  return [...tally.keys()].sort().map((id) => {
    const cells = [...tally.get(id)!.values()].filter((cell) => cell.weighed > 0);
    const comparisons = cells.reduce((sum, cell) => sum + cell.weighed, 0);
    const rate = cells.reduce((sum, cell) => sum + cell.won, 0) / comparisons;
    // The spread of the rate from one variation to the next.
    const rates = cells.map((cell) => cell.won / cell.weighed);
    const mean = rates.reduce((sum, value) => sum + value, 0) / rates.length;
    const spread =
      rates.length < 2
        ? 0
        : Math.sqrt(
            rates.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) /
              (rates.length - 1),
          );
    const margin =
      rates.length < 2
        ? 1
        : Math.min(1, (widthFor(rates.length) * spread) / Math.sqrt(rates.length));
    return { id, rate, comparisons, margin };
  });
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group === undefined) groups.set(k, [item]);
    else group.push(item);
  }
  return groups;
}

function standingKey(tier: number, army: string): string {
  return `${tier}|${army}`;
}

/**
 * Each army's standing: how often it does better than another army of its
 * tier against the same full stronghold. From 0 to 1, and 0.5 on average.
 * The keys are made by `standingKey`.
 */
function armyStandings(records: readonly RaidRecord[]): Map<string, number> {
  const full = records.filter((record) => record.mix === 'full');
  const won = new Map<string, number>();
  const played = new Map<string, number>();
  for (const group of groupBy(full, (r) => `${r.tier}|${r.pattern}|${r.seed}`).values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const ahead = raiderScore(a) - raiderScore(b);
        const ka = standingKey(a.tier, a.army);
        const kb = standingKey(b.tier, b.army);
        played.set(ka, (played.get(ka) ?? 0) + 1);
        played.set(kb, (played.get(kb) ?? 0) + 1);
        won.set(ka, (won.get(ka) ?? 0) + (ahead > 0 ? 1 : ahead === 0 ? 0.5 : 0));
        won.set(kb, (won.get(kb) ?? 0) + (ahead < 0 ? 1 : ahead === 0 ? 0.5 : 0));
      }
    }
  }
  const standings = new Map<string, number>();
  for (const [key, count] of played) standings.set(key, (won.get(key) ?? 0) / count);
  return standings;
}

/**
 * How much a raid counts in a comparison: more, the better its army's
 * standing. Even the worst army counts for a little, so that a unit nobody
 * can win with still shows up as weak. An army that was never set against
 * another counts as an ordinary one.
 */
function weightOf(standings: ReadonlyMap<string, number>, record: RaidRecord): number {
  return 0.1 + (standings.get(standingKey(record.tier, record.army)) ?? 0.5);
}

/**
 * Unit win rates: within the same stronghold, armies with more of a unit
 * against armies with less of it.
 */
export function unitWinRates(records: readonly RaidRecord[]): WinRate[] {
  const standings = armyStandings(records);
  const full = records.filter((record) => record.mix === 'full');
  const groups = groupBy(full, (r) => `${r.tier}|${r.pattern}|${r.seed}`);
  return headToHead(
    [...groups.values()].map((group) => ({
      seed: group[0]!.seed,
      entries: group.map((record) => ({
        // Shares are thousandths of the army. As a fraction, a comparison
        // between an army of one unit and an army of another counts as one.
        features: Object.fromEntries(
          Object.entries(record.shares).map(([id, share]) => [id, share / 1000]),
        ),
        score: raiderScore(record),
        weight: weightOf(standings, record),
      })),
    })),
  );
}

/**
 * Defense win rates: strongholds built with one defense against the same
 * strongholds built with the same Skystone's worth of another, raided by the
 * same army.
 */
export function defenseWinRates(records: readonly RaidRecord[]): WinRate[] {
  const standings = armyStandings(records);
  const duels = records.filter((record) => record.mix !== 'full');
  const groups = groupBy(duels, (r) => `${r.tier}|${r.pattern}|${r.seed}|${r.army}|${r.mixCost}`);
  return headToHead(
    [...groups.values()].map((group) => ({
      seed: group[0]!.seed,
      entries: group.map((record) => ({
        features: Object.fromEntries(Object.keys(record.defenses).map((id) => [id, 1])),
        score: -raiderScore(record),
        // Both sides of a pair faced the same army, so the pair counts for that army once.
        weight: Math.sqrt(weightOf(standings, record)),
      })),
    })),
  );
}

/** Pattern win rates: the same buildings laid out differently, raided by the same army. */
export function patternWinRates(records: readonly RaidRecord[]): WinRate[] {
  const standings = armyStandings(records);
  const full = records.filter((record) => record.mix === 'full');
  const groups = groupBy(full, (r) => `${r.tier}|${r.seed}|${r.army}`);
  return headToHead(
    [...groups.values()].map((group) => ({
      seed: group[0]!.seed,
      entries: group.map((record) => ({
        features: { [record.pattern]: 1 },
        score: -raiderScore(record),
        weight: Math.sqrt(weightOf(standings, record)),
      })),
    })),
  );
}

/** How a set of raids went, in a few numbers. */
export interface RaidSummary {
  readonly raids: number;
  readonly meanSigils: number;
  /** The share of raids that earned 0, 1, 2 and 3 Sigils. */
  readonly sigilShares: readonly [number, number, number, number];
  readonly meanDestruction: number;
  readonly meanSeconds: number;
  /** The share of landed units that did not come home. */
  readonly lostShare: number;
}

export function summarise(records: readonly RaidRecord[]): RaidSummary {
  const raids = records.length;
  const shares: [number, number, number, number] = [0, 0, 0, 0];
  let sigils = 0;
  let destruction = 0;
  let seconds = 0;
  let landed = 0;
  let lost = 0;
  for (const record of records) {
    sigils += record.sigils;
    shares[Math.max(0, Math.min(3, record.sigils))]! += 1;
    destruction += record.destructionPermille / 1000;
    seconds += record.seconds;
    landed += record.unitsLanded;
    lost += record.unitsLost;
  }
  const per = Math.max(1, raids);
  return {
    raids,
    meanSigils: sigils / per,
    sigilShares: [shares[0] / per, shares[1] / per, shares[2] / per, shares[3] / per],
    meanDestruction: destruction / per,
    meanSeconds: seconds / per,
    lostShare: landed === 0 ? 0 : lost / landed,
  };
}

/** A finding: something that wins too often, or too seldom. */
export interface Finding {
  readonly kind: 'unit' | 'defense' | 'pattern';
  readonly id: string;
  readonly rate: number;
  readonly margin: number;
  /**
   * `strong` is over the limit, which the design does not allow. `weak` is as
   * far under 50% as the limit is over it: not against the rule, but a thing
   * nobody would choose.
   */
  readonly verdict: 'strong' | 'weak';
  /** False when chance alone could have put it on the wrong side of the line. */
  readonly sure: boolean;
}

/** Everything a balance run found. */
export interface BalanceReport {
  readonly raids: number;
  /** Commands refused across the run. Must be zero. */
  readonly rejected: number;
  /** How raids on full strongholds went, by tier. */
  readonly byTier: readonly { readonly tier: number; readonly summary: RaidSummary }[];
  /** How each army did against full strongholds, by tier. */
  readonly byArmy: readonly {
    readonly tier: number;
    readonly army: string;
    /** How often it does better than another army of its tier. From 0 to 1. */
    readonly standing: number;
    readonly summary: RaidSummary;
  }[];
  /** How each pattern held, by tier. */
  readonly byPattern: readonly {
    readonly tier: number;
    readonly pattern: string;
    readonly summary: RaidSummary;
  }[];
  readonly units: readonly WinRate[];
  readonly defenses: readonly WinRate[];
  readonly patterns: readonly WinRate[];
  /**
   * The same readings taken apart by whose Paragon was in the raid, for the
   * raids that had powers in play. Empty when none did. The rule is judged on
   * the whole field: these show what each unit is the answer to.
   */
  readonly byParagons: readonly {
    readonly paragons: ParagonSides;
    /** How raids on full strongholds went, by tier. */
    readonly byTier: readonly { readonly tier: number; readonly summary: RaidSummary }[];
    readonly units: readonly WinRate[];
  }[];
  /** Structure damage done for each point of army capacity brought, by unit type. */
  readonly damagePerCapacity: Readonly<Record<string, number>>;
  /** Damage done to raiders for each Skystone the defense cost, by defense type. */
  readonly damagePerSkystone: Readonly<Record<string, number>>;
  /**
   * How many times a raid saw each power used, on average, by the power's id:
   * Paragon powers of both sides, Invocations and Warden powers. It counts
   * only the raids that had powers in play, and is empty when none did.
   */
  readonly powersPerRaid: Readonly<Record<string, number>>;
  readonly findings: readonly Finding[];
}

function findingsIn(kind: Finding['kind'], rates: readonly WinRate[]): Finding[] {
  const findings: Finding[] = [];
  for (const { id, rate, margin } of rates) {
    if (Number.isNaN(rate)) continue;
    if (rate > WIN_RATE_LIMIT) {
      const sure = rate - margin > WIN_RATE_LIMIT;
      findings.push({ kind, id, rate, margin, verdict: 'strong', sure });
    } else if (rate < 1 - WIN_RATE_LIMIT) {
      const sure = rate + margin < 1 - WIN_RATE_LIMIT;
      findings.push({ kind, id, rate, margin, verdict: 'weak', sure });
    }
  }
  return findings;
}

/**
 * True when a run breaks the design's rule for certain, or a bot sent a
 * command that was refused.
 */
export function breaksTheRule(report: BalanceReport): boolean {
  return (
    report.rejected > 0 ||
    report.findings.some((finding) => finding.verdict === 'strong' && finding.sure)
  );
}

/** Reads a balance run. `costs` gives the Skystone cost of one of each defense. */
export function analyse(
  records: readonly RaidRecord[],
  costs: Readonly<Record<string, number>> = {},
): BalanceReport {
  const full = records.filter((record) => record.mix === 'full');
  const tiers = [...new Set(full.map((record) => record.tier))].sort((a, b) => a - b);
  const standings = armyStandings(records);

  const byTier = tiers.map((tier) => ({
    tier,
    summary: summarise(full.filter((record) => record.tier === tier)),
  }));
  const byArmy: BalanceReport['byArmy'][number][] = [];
  const byPattern: BalanceReport['byPattern'][number][] = [];
  for (const tier of tiers) {
    const atTier = full.filter((record) => record.tier === tier);
    for (const [army, group] of groupBy(atTier, (record) => record.army)) {
      byArmy.push({
        tier,
        army,
        standing: standings.get(standingKey(tier, army)) ?? 0.5,
        summary: summarise(group),
      });
    }
    for (const [pattern, group] of groupBy(atTier, (record) => record.pattern)) {
      byPattern.push({ tier, pattern, summary: summarise(group) });
    }
  }

  const damage: Record<string, number> = {};
  const capacity: Record<string, number> = {};
  const hurt: Record<string, number> = {};
  const spent: Record<string, number> = {};
  for (const record of records) {
    for (const [id, share] of Object.entries(record.shares)) {
      capacity[id] = (capacity[id] ?? 0) + (record.armyCapacity * share) / 1000;
      damage[id] = (damage[id] ?? 0) + (record.damageByUnit[id] ?? 0);
    }
    for (const [id, count] of Object.entries(record.defenses)) {
      spent[id] = (spent[id] ?? 0) + count * (costs[id] ?? 0);
      hurt[id] = (hurt[id] ?? 0) + (record.damageByDefense[id] ?? 0);
    }
  }
  const per = (top: Record<string, number>, bottom: Record<string, number>) =>
    Object.fromEntries(
      Object.keys(top)
        .sort()
        .filter((id) => (bottom[id] ?? 0) > 0)
        .map((id) => [id, top[id]! / bottom[id]!]),
    );

  const withPowers = records.filter((record) => record.powers);
  const uses: Record<string, number> = {};
  for (const record of withPowers) {
    for (const [id, count] of Object.entries(record.powersUsed)) {
      uses[id] = (uses[id] ?? 0) + count;
    }
  }
  const powersPerRaid = Object.fromEntries(
    Object.keys(uses)
      .sort()
      .map((id) => [id, uses[id]! / withPowers.length]),
  );

  const byParagons: BalanceReport['byParagons'][number][] = [];
  for (const paragons of PARAGON_SIDES) {
    const played = withPowers.filter((record) => record.paragons === paragons);
    if (played.length === 0) continue;
    const playedFull = played.filter((record) => record.mix === 'full');
    byParagons.push({
      paragons,
      byTier: tiers
        .map((tier) => ({
          tier,
          summary: summarise(playedFull.filter((record) => record.tier === tier)),
        }))
        .filter((entry) => entry.summary.raids > 0),
      units: unitWinRates(played),
    });
  }

  const units = unitWinRates(records);
  const defenses = defenseWinRates(records);
  const patterns = patternWinRates(records);
  return {
    raids: records.length,
    rejected: records.reduce((sum, record) => sum + record.rejected, 0),
    byTier,
    byArmy,
    byPattern,
    units,
    defenses,
    patterns,
    byParagons,
    damagePerCapacity: per(damage, capacity),
    damagePerSkystone: per(hurt, spent),
    powersPerRaid,
    findings: [
      ...findingsIn('unit', units),
      ...findingsIn('defense', defenses),
      ...findingsIn('pattern', patterns),
    ],
  };
}
