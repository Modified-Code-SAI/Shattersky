import { describe, expect, it } from 'vitest';
import { checkLicences, covers, isAsset, parseLicenceLog } from './licences.ts';

const LOG = `
# Licence log

## Assets

| Asset | Files | Made with or taken from | Author | Licence | Link | Added |
| ----- | ----- | ----------------------- | ------ | ------- | ---- | ----- |
| Structures | \`apps/client/public/models/structures/\` | Our own Blender scripts | The art thread | Original work | None | 27 November 2026 |
| Rigs and clips | Inside \`apps/client/public/models/units/\` | Our own Blender scripts | The art thread | Original work | None | 27 November 2026 |
| Old character bodies | \`apps/client/public/models/units/\` | Generated with another tool | Generated | **Not cleared for public release.** Its licence is unread. | https://example.com | 27 November 2026 |
| Theme music | \`apps/client/public/audio/theme_*.ogg\` and \`apps/client/src/ui/click.wav\` | Written as notes, free instruments | Us | CC0 | None | 1 December 2026 |

## Code we depend on

| Library  | Used for             | Licence |
| -------- | -------------------- | ------- |
| three.js | Drawing the 3D world | MIT     |
`;

describe('reading the licence log', () => {
  const rows = parseLicenceLog(LOG);

  it('reads every row of the asset tables and leaves other tables alone', () => {
    expect(rows.map((row) => row.asset)).toEqual([
      'Structures',
      'Rigs and clips',
      'Old character bodies',
      'Theme music',
    ]);
  });

  it('takes the paths from the backticks in the Files column', () => {
    expect(rows[1]?.paths).toEqual(['apps/client/public/models/units/']);
    expect(rows[3]?.paths).toEqual([
      'apps/client/public/audio/theme_*.ogg',
      'apps/client/src/ui/click.wav',
    ]);
  });

  it('knows which rows are not cleared for release', () => {
    expect(rows.map((row) => row.notCleared)).toEqual([false, false, true, false]);
    expect(rows.every((row) => row.undecided === null)).toBe(true);
  });
});

describe('tools whose licence sets conditions', () => {
  const row = (licence: string): string =>
    [
      '| Asset | Files | Made with or taken from | Author | Licence | Link | Added |',
      '| - | - | - | - | - | - | - |',
      `| Character bodies | \`apps/client/public/models/units/\` | Generated with Tencent Hunyuan3D-2 | Generated | ${licence} | None | Today |`,
    ].join('\n');
  const files = ['apps/client/public/models/units/kindling.glb'];

  it("asks for the owner's decision when a row names one", () => {
    const rows = parseLicenceLog(row('Tencent Hunyuan 3D 2.0 Community License Agreement'));
    expect(rows[0]?.undecided).toBe('Hunyuan 3D');
    const issues = checkLicences(rows, files);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe('undecided');
    expect(issues[0]?.message).toContain("Owner's decision");
  });

  it('lets the assets through once the decision is recorded', () => {
    const rows = parseLicenceLog(
      row(
        "Tencent Hunyuan 3D 2.0 Community License Agreement, with conditions. Owner's decision, 27 November 2026: include in the public play link.",
      ),
    );
    expect(rows[0]?.undecided).toBeNull();
    expect(checkLicences(rows, files)).toEqual([]);
  });

  it('still blocks a row marked not cleared, decision or no decision', () => {
    const rows = parseLicenceLog(
      row("**Not cleared for public release.** Owner's decision: remake these another way."),
    );
    expect(checkLicences(rows, files).map((issue) => issue.kind)).toEqual(['notCleared']);
  });
});

describe('matching files to rows', () => {
  it('covers a file, everything in a folder, and patterns', () => {
    expect(covers('a/b/', 'a/b/c.glb')).toBe(true);
    expect(covers('a/b', 'a/b/c/d.glb')).toBe(true);
    expect(covers('a/b', 'a/bc.glb')).toBe(false);
    expect(covers('a/b.glb', 'a/b.glb')).toBe(true);
    expect(covers('a/theme_*.ogg', 'a/theme_calm.ogg')).toBe(true);
    expect(covers('a/theme_*.ogg', 'a/theme_calm.mp3')).toBe(false);
    expect(covers('a/*.ogg', 'a/x+y.ogg')).toBe(true);
  });

  it('knows what counts as an asset', () => {
    expect(isAsset('apps/client/public/favicon.svg')).toBe(true);
    expect(isAsset('apps/client/public/models/units/kindling.glb')).toBe(true);
    expect(isAsset('apps/client/public/models/manifest.json')).toBe(false);
    expect(isAsset('apps/client/src/ui/click.wav')).toBe(true);
    expect(isAsset('apps/client/src/ui/Hud.tsx')).toBe(false);
    expect(isAsset('packages/sim/src/sim.ts')).toBe(false);
  });
});

describe('checking assets against the log', () => {
  const rows = parseLicenceLog(LOG);

  it('passes when every asset has a cleared row', () => {
    const files = [
      'apps/client/public/models/manifest.json',
      'apps/client/public/models/structures/starheart.glb',
      'apps/client/public/audio/theme_calm.ogg',
      'apps/client/src/ui/click.wav',
      'apps/client/src/main.tsx',
    ];
    expect(checkLicences(rows, files)).toEqual([]);
  });

  it('reports an asset with no row', () => {
    const issues = checkLicences(rows, ['apps/client/public/audio/hit.ogg']);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe('unlisted');
    expect(issues[0]?.message).toContain('apps/client/public/audio/hit.ogg');
  });

  it('blocks an asset when any row that covers it is not cleared', () => {
    const issues = checkLicences(rows, [
      'apps/client/public/models/units/kindling.glb',
      'apps/client/public/models/units/kindling_lod1.glb',
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe('notCleared');
    expect(issues[0]?.message).toMatch(/^2 files in apps\/client\/public\/models\/units\//);
  });

  it('reports a row that leaves out its source, licence or files', () => {
    const thin = parseLicenceLog(
      [
        '| Asset | Files | Made with or taken from | Author | Licence | Link | Added |',
        '| - | - | - | - | - | - | - |',
        '| A sound | the hit sound | | Us | | None | Today |',
      ].join('\n'),
    );
    const issues = checkLicences(thin, []);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe('incomplete');
    expect(issues[0]?.message).toMatch(/which files.*made with.*licence/);
  });
});
