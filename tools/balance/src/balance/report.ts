/**
 * A balance run written out as text, for reading in a terminal or pasting
 * into a pull request.
 */
import { WIN_RATE_LIMIT, type BalanceReport, type RaidSummary, type WinRate } from './analyse.ts';
import type { ParagonSides } from './field.ts';

/** Whose Paragon is in a raid, in words. */
export const PARAGON_SIDES_NAMES: Readonly<Record<ParagonSides, string>> = {
  both: 'both sides',
  raider: 'the raider only',
  home: 'the stronghold only',
  neither: 'neither side',
};

function percent(share: number): string {
  return Number.isNaN(share) ? '  -' : `${Math.round(share * 100)}%`.padStart(4);
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const widths = head.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join('  ')
      .trimEnd();
  return [line(head), ...rows.map(line)];
}

const SUMMARY_HEAD = [
  'Raids',
  'Sigils',
  'none',
  'one',
  'two',
  'three',
  'Destroyed',
  'Loot',
  'Length',
  'Troops lost',
];

function summaryCells(summary: RaidSummary): string[] {
  return [
    String(summary.raids),
    summary.meanSigils.toFixed(2),
    percent(summary.sigilShares[0]),
    percent(summary.sigilShares[1]),
    percent(summary.sigilShares[2]),
    percent(summary.sigilShares[3]),
    percent(summary.meanDestruction),
    percent(summary.meanLoot),
    `${Math.round(summary.meanSeconds)} s`,
    percent(summary.lostShare),
  ];
}

function verdictOf(rate: WinRate): string {
  if (Number.isNaN(rate.rate)) return 'nothing to compare';
  if (rate.rate > WIN_RATE_LIMIT) {
    return rate.rate - rate.margin > WIN_RATE_LIMIT ? 'TOO STRONG' : 'over the limit, not surely';
  }
  if (rate.rate < 1 - WIN_RATE_LIMIT) {
    return rate.rate + rate.margin < 1 - WIN_RATE_LIMIT ? 'weak' : 'weak, not surely';
  }
  return 'ok';
}

function rateRows(rates: readonly WinRate[], extra: Readonly<Record<string, number>>): string[][] {
  return rates.map((rate) => {
    const more = extra[rate.id];
    return [
      rate.id,
      percent(rate.rate),
      Number.isNaN(rate.rate) ? '' : `+/- ${Math.round(rate.margin * 100)}`,
      more === undefined ? '' : more.toFixed(more < 10 ? 2 : 0),
      verdictOf(rate),
    ];
  });
}

/** The whole report as lines of text. */
export function writeReport(report: BalanceReport, title: string): string {
  const limit = Math.round(WIN_RATE_LIMIT * 100);
  const lines: string[] = [title, ''];

  lines.push('HOW RAIDS GO');
  lines.push('Full strongholds, attacker and defender at the same Ascension tier.');
  lines.push('The better half: the armies that stand above the others, as players would bring.');
  lines.push(
    ...table(
      ['Tier', 'Armies', ...SUMMARY_HEAD],
      report.byTier.flatMap((entry) => [
        [String(entry.tier), 'every army', ...summaryCells(entry.summary)],
        [String(entry.tier), 'the better half', ...summaryCells(entry.betterHalf)],
      ]),
    ),
  );

  lines.push('', 'ARMIES');
  lines.push('Standing: how often the army does better than another army of its tier.');
  lines.push(
    ...table(
      ['Tier', 'Army', 'Standing', ...SUMMARY_HEAD],
      report.byArmy.map((entry) => [
        String(entry.tier),
        entry.army,
        percent(entry.standing),
        ...summaryCells(entry.summary),
      ]),
    ),
  );

  lines.push('', 'UNITS');
  lines.push('Win rate: armies with more of the unit against armies with less, same stronghold.');
  lines.push(
    'A few: in armies that are mostly one unit, the rest made of this unit or of another.',
  );
  lines.push('More loot: how often the army with more of the unit takes more of the loot.');
  const margined = (rate: WinRate | undefined): [string, string] =>
    rate === undefined || Number.isNaN(rate.rate)
      ? ['', '']
      : [percent(rate.rate), `+/- ${Math.round(rate.margin * 100)}`];
  lines.push(
    ...table(
      ['Unit', 'Wins', '', 'A few', '', 'More loot', '', 'Damage per capacity point', 'Verdict'],
      report.units.map((rate) => {
        const [id, wins, margin, damage, verdict] = rateRows([rate], report.damagePerCapacity)[0]!;
        const few = report.unitFew.find((other) => other.id === rate.id);
        const loot = report.unitLoot.find((other) => other.id === rate.id);
        const losesInNumbers = rate.rate < 1 - WIN_RATE_LIMIT;
        // A looter that wins few raids and takes more loot is doing its job.
        const looter =
          report.looters.includes(rate.id) &&
          loot !== undefined &&
          loot.rate > WIN_RATE_LIMIT &&
          rate.rate <= WIN_RATE_LIMIT;
        // So is a unit that loses as half an army and helps as a few squads of one.
        const helper = losesInNumbers && few !== undefined && few.rate >= 1 - WIN_RATE_LIMIT;
        return [
          id!,
          wins!,
          margin!,
          ...margined(few),
          ...margined(loot),
          damage!,
          looter ? 'looter' : helper ? 'ok, a few at a time' : verdict!,
        ];
      }),
    ),
  );
  if (report.looters.length > 0) {
    lines.push(
      `Looters (${report.looters.join(', ')}) make for the stores, so they are judged apart:`,
      'the other units are compared among the armies that hold no looter.',
    );
  }

  lines.push('', 'DEFENSES');
  lines.push('Win rate: a stronghold with one defense against the same Skystone of another.');
  if (report.defenses.length === 0) {
    lines.push('No two defenses can be bought for the same Skystone at these tiers.');
  } else {
    lines.push(
      ...table(
        ['Defense', 'Wins', '', 'Damage per Skystone', 'Verdict'],
        rateRows(report.defenses, report.damagePerSkystone),
      ),
    );
  }

  lines.push('', 'LAYOUT PATTERNS');
  lines.push('Win rate: the same buildings in one pattern against another, same army.');
  lines.push(...table(['Pattern', 'Wins', '', '', 'Verdict'], rateRows(report.patterns, {})));
  lines.push('');
  lines.push(
    ...table(
      ['Tier', 'Pattern', ...SUMMARY_HEAD],
      report.byPattern.map((entry) => [
        String(entry.tier),
        entry.pattern,
        ...summaryCells(entry.summary),
      ]),
    ),
  );

  const powers = Object.entries(report.powersPerRaid);
  if (powers.length > 0) {
    lines.push('', 'POWERS');
    lines.push('How many times a raid sees each power used, on either side.');
    lines.push(
      ...table(
        ['Power', 'Uses a raid'],
        powers.map(([id, uses]) => [id, uses.toFixed(2)]),
      ),
    );
  }

  // One row alone would only repeat HOW RAIDS GO and UNITS.
  if (report.byParagons.length > 1) {
    lines.push('', 'PARAGONS');
    lines.push('A Paragon that is away raiding is not at home. How raids go by who has one in it.');
    lines.push(
      ...table(
        ['Paragon with', 'Tier', ...SUMMARY_HEAD],
        report.byParagons.flatMap((entry) =>
          entry.byTier.map((at) => [
            PARAGON_SIDES_NAMES[entry.paragons],
            String(at.tier),
            ...summaryCells(at.summary),
          ]),
        ),
      ),
    );
    lines.push('');
    lines.push('Unit win rates in each. The limit is for the whole field: these show what');
    lines.push('each unit is the answer to.');
    lines.push(
      ...table(
        ['Unit', ...report.byParagons.map((entry) => PARAGON_SIDES_NAMES[entry.paragons])],
        report.units.map((unit) => [
          unit.id,
          ...report.byParagons.map((entry) => {
            const rate = entry.units.find((other) => other.id === unit.id);
            return rate === undefined || Number.isNaN(rate.rate)
              ? '  -'
              : `${percent(rate.rate)} +/- ${Math.round(rate.margin * 100)}`;
          }),
        ]),
      ),
    );
  }

  lines.push('', 'FINDINGS');
  if (report.rejected > 0) {
    lines.push(`  ${report.rejected} commands were refused. A bot has a mistake in it.`);
  }
  if (report.findings.length === 0) {
    lines.push(`  Nothing wins more than ${limit}% or less than ${100 - limit}%.`);
  }
  for (const finding of report.findings) {
    const rate = Math.round(finding.rate * 100);
    const margin = Math.round(finding.margin * 100);
    const what = `The ${finding.kind} ${finding.id}`;
    const unsure = finding.sure ? '' : ' Chance could explain it: play more variations to be sure.';
    lines.push(
      finding.verdict === 'strong'
        ? `  ${what} wins ${rate}% (+/- ${margin}). The limit is ${limit}%.${unsure}`
        : `  ${what} wins only ${rate}% (+/- ${margin}). It is seldom worth choosing.${unsure}`,
    );
  }
  return lines.join('\n');
}
