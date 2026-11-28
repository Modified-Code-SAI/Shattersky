import { describe, expect, it } from 'vitest';
import { SIZE_BUDGETS, checkSize, megabytes } from './size.ts';

const MB = 1024 * 1024;

describe('the size budgets', () => {
  it('passes a small build and adds it up by folder', () => {
    const report = checkSize([
      { path: 'index.html', bytes: 700 },
      { path: 'assets/index.js', bytes: 900_000 },
      { path: 'models/units/kindling.glb', bytes: 2 * MB },
      { path: 'models/terrain/island.glb', bytes: 5 * MB },
    ]);
    expect(report.issues).toEqual([]);
    expect(report.totalBytes).toBe(700 + 900_000 + 7 * MB);
    expect(report.largest[0]?.path).toBe('models/terrain/island.glb');
    expect(report.byFolder.map((folder) => folder.path)).toEqual([
      'models/',
      'assets/',
      '(top level)',
    ]);
  });

  it('fails a build over the whole-game budget', () => {
    const files = Array.from({ length: 9 }, (_, i) => ({
      path: `models/m${i}.glb`,
      bytes: 50 * MB,
    }));
    const report = checkSize(files);
    expect(report.totalBytes).toBeGreaterThan(SIZE_BUDGETS.wholeGameBytes);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]).toMatch(/450\.0 MB.*400\.0 MB/);
  });

  it('fails any one file that GitHub would refuse', () => {
    const report = checkSize([{ path: 'audio/music.ogg', bytes: 101 * MB }]);
    expect(report.issues).toEqual([
      'audio/music.ogg is 101.0 MB. GitHub refuses files over 100.0 MB.',
    ]);
  });

  it('writes sizes in megabytes', () => {
    expect(megabytes(918_727)).toBe('0.88 MB');
    expect(megabytes(60 * MB)).toBe('60.0 MB');
  });
});
