import { describe, expect, it } from 'vitest';
import { containsProfanity, moderatePublicText } from './profanity.ts';
import {
  advanceQuestsFromMatch,
  appendHistory,
  emptyQuests,
  mergeHistory,
  mergeQuests,
  questViews,
  sanitiseHistory,
  sanitiseQuests,
} from './quests.ts';
import {
  deleteSavedReplay,
  exportReplayJson,
  importReplayJson,
  loadSavedReplays,
  saveReplay,
  type SavedReplay,
} from './replay-store.ts';
import type { KeyValueStore } from './settings.ts';
import { formatInt, setLocale, t } from '../ui/i18n.ts';
import type { MatchOverModel } from '../ui/match-over.ts';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('profanity moderation', () => {
  it('allows normal creative Warden names and moderates blocked slurs', () => {
    expect(containsProfanity('Warden Aurelia')).toBe(false);
    expect(containsProfanity('Starheart Knight')).toBe(false);
    expect(containsProfanity('bad fuck name')).toBe(true);
    expect(moderatePublicText('bad fuck name')).toBe('bad **** name');
    expect(moderatePublicText('Clean Title')).toBe('Clean Title');
  });
});

describe('quests and match history', () => {
  const sampleOver: MatchOverModel = {
    outcome: 'won',
    endReason: 'renownTarget',
    renownTarget: 12,
    teams: false,
    standings: [
      {
        seat: 0,
        local: true,
        partner: false,
        place: 1,
        renown: 12,
        teamRenown: 12,
        teamRows: 1,
        raids: 2,
        sigils: 4,
        destroyed: 18,
        cleanDefenses: 1,
        loot: 205,
      },
    ],
    awards: [],
    bestRaid: null,
  };

  it('advances quests, grants bonus XP on completion, and merges cleanly', () => {
    const first = advanceQuestsFromMatch(emptyQuests(), sampleOver);
    expect(first.next.sigil_hunter).toBe(4);
    expect(first.next.sky_victor).toBe(1);
    const second = advanceQuestsFromMatch(first.next, sampleOver);
    expect(second.next.sigil_hunter).toBe(6);
    expect(second.bonusXp).toBeGreaterThan(0);
    expect(second.newlyCompleted).toContain('Sigil Hunter');
    const views = questViews(second.next);
    expect(views.find((q) => q.id === 'sigil_hunter')?.done).toBe(true);
    expect(mergeQuests(first.next, sanitiseQuests({ sigil_hunter: 99 })).sigil_hunter).toBe(6);
  });

  it('appends, sanitises, and merges match history without duplicates', () => {
    const h1 = appendHistory([], sampleOver, 'Skirmish', 'orrinVale', 1_700_000_000_000);
    const h2 = appendHistory(h1, sampleOver, 'Duel', 'vessaKirin', 1_700_000_100_000);
    expect(sanitiseHistory(h2)).toHaveLength(2);
    expect(mergeHistory(h1, h2)).toHaveLength(2);
  });
});

describe('persistent replay library', () => {
  it('saves, loads, exports, imports, and deletes replays', () => {
    const store = memoryStore();
    const replay: SavedReplay = {
      id: 'rep-1',
      savedAt: 1_700_000_000_000,
      title: 'Highmeadow Victory',
      mode: 'Skirmish',
      outcome: 'won',
      durationTicks: 1200,
      setup: { seed: 1, mode: 'skirmish', players: [] } as unknown as SavedReplay['setup'],
      commands: [],
    };
    saveReplay(store, replay);
    expect(loadSavedReplays(store)).toHaveLength(1);
    const json = exportReplayJson(replay);
    const imported = importReplayJson(json);
    expect(imported?.id).toBe('rep-1');
    expect(deleteSavedReplay(store, 'rep-1')).toHaveLength(0);
  });
});

describe('i18n helper', () => {
  it('interpolates templates and formats whole numbers', () => {
    setLocale('en');
    expect(t('greeting', 'Hello {name}', { name: 'Warden' })).toBe('Hello Warden');
    expect(formatInt(12500)).toContain('12');
  });
});
