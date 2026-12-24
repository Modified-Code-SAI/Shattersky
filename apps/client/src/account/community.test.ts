import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import {
  SHOWCASE_LEADERBOARD,
  cleanStrongholdTitle,
  filterStrongholds,
  mergeLeaderboard,
  mergeStrongholds,
  queryStrongholds,
  sanitiseLeaderboardEntry,
  sanitiseStronghold,
  showcaseStrongholds,
  strongholdDefenseSummary,
  type LeaderboardEntry,
} from './community.ts';

const data = indexGameData(GAME_DATA);

describe('community strongholds & leaderboard', () => {
  it('provides four curated showcase strongholds covering every biome with active synergies', () => {
    const showcases = showcaseStrongholds(data);
    expect(showcases).toHaveLength(4);
    expect(new Set(showcases.map((s) => s.biome))).toEqual(
      new Set(['highmeadow', 'suncrest', 'frostspire', 'stormpeak']),
    );
    for (const fortress of showcases) {
      expect(fortress.layout.length).toBeGreaterThan(5);
      expect(fortress.synergyCount).toBeGreaterThan(0);
    }
  });

  it('sanitises untrusted strongholds and rejects malformed payloads', () => {
    const showcases = showcaseStrongholds(data);
    const valid = sanitiseStronghold(
      {
        id: 's1',
        ownerUid: 'u1',
        ownerName: '  Austin  ',
        title: '  Sky   Fortress  ',
        biome: 'frostspire',
        tier: 3,
        layout: showcases[0]?.layout,
        raids: 4,
        defenses: 2,
        updatedAt: 5000,
      },
      data,
    );
    expect(valid).not.toBeNull();
    expect(valid?.ownerName).toBe('Austin');
    expect(valid?.title).toBe('Sky Fortress');
    expect(valid?.biome).toBe('frostspire');
    expect(valid?.synergyCount).toBeGreaterThan(0);

    expect(sanitiseStronghold(null, data)).toBeNull();
    expect(sanitiseStronghold({ id: 'bad', tier: 99, layout: [] }, data)).toBeNull();

    // Spoofed remote synergyCount cannot exceed the deterministic layout synergy count.
    const spoofed = sanitiseStronghold(
      {
        id: 'spoof',
        ownerUid: 'u2',
        ownerName: 'Cheater',
        title: 'Fake Synergy Keep',
        biome: 'highmeadow',
        tier: 1,
        synergyCount: 99,
        layout: [{ type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 }],
      },
      data,
    );
    expect(spoofed?.synergyCount).toBe(0);
  });

  it('cleans stronghold titles and rejects empty or whitespace strings', () => {
    expect(cleanStrongholdTitle('   \n  ')).toBeNull();
    expect(cleanStrongholdTitle('A'.repeat(60))).toHaveLength(36);
    expect(cleanStrongholdTitle('Storm   Keep')).toBe('Storm Keep');
  });

  it('ranks leaderboard entries cleanly and keeps local entry highlighted', () => {
    const local: LeaderboardEntry = {
      uid: 'local-warden',
      name: 'Austin',
      campaignStars: 44,
      masteryRank: 22,
      wins: 15,
      renown: 110,
      citadelBiome: 'stormpeak',
      updatedAt: 9999,
      local: true,
    };
    const merged = mergeLeaderboard([], local, SHOWCASE_LEADERBOARD);
    expect(merged[0]?.name).toBe('Dax Obsidian');
    const localIdx = merged.findIndex((entry) => entry.local === true);
    expect(localIdx).toBe(2);
    expect(merged[localIdx]?.name).toBe('Austin');
  });

  it('sanitises leaderboard rows, computes defense ratings, and filters/sorts strongholds', () => {
    expect(sanitiseLeaderboardEntry({ uid: 'u1', name: 'Wren', campaignStars: 999 })).toMatchObject(
      {
        uid: 'u1',
        name: 'Wren',
        campaignStars: 60,
        masteryRank: 4,
        citadelBiome: 'highmeadow',
      },
    );
    expect(sanitiseLeaderboardEntry({ uid: 'u1', name: '   ' })).toBeNull();

    const showcases = showcaseStrongholds(data);
    const merged = mergeStrongholds([], null, showcases);
    expect(filterStrongholds(merged, 'all')).toHaveLength(4);
    expect(filterStrongholds(merged, 'stormpeak')).toHaveLength(1);

    const byDefense = queryStrongholds(merged, data, { biome: 'all', query: '', sort: 'defense' });
    expect(byDefense).toHaveLength(4);
    expect(strongholdDefenseSummary(byDefense[0]!, data).rating).toBeGreaterThanOrEqual(
      strongholdDefenseSummary(byDefense[3]!, data).rating,
    );

    const search = queryStrongholds(merged, data, {
      biome: 'all',
      query: 'obsidian',
      sort: 'featured',
    });
    expect(search).toHaveLength(1);
    expect(search[0]?.id).toBe('showcase-stormpeak-anvil');
  });
});
