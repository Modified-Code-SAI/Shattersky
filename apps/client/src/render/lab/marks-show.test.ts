import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { isMarksShowName, marksShow } from './marks-show.ts';

const data = indexGameData(GAME_DATA);

describe('the marks show of the look lab', () => {
  it('knows its two shows by name', () => {
    expect(isMarksShowName('build')).toBe(true);
    expect(isMarksShowName('raid')).toBe(true);
    expect(isMarksShowName('powers')).toBe(false);
    expect(isMarksShowName(null)).toBe(false);
  });

  it('shows every mark of building, with one piece where it cannot stand', () => {
    const state = marksShow('build', data, 22, 22, 15);
    expect(state.showGrid).toBe(true);
    expect(state.ghosts.map((ghost) => ghost.structureType)).toEqual([
      'boltTurret',
      'galeHorn',
      'wall',
      'wall',
      'wall',
      'wall',
    ]);
    expect(state.ghosts.filter((ghost) => !ghost.valid)).toHaveLength(1);
    // Every piece in hand is a kind the game data knows.
    for (const ghost of state.ghosts) expect(data.structure(ghost.structureType)).toBeDefined();
    expect(state.highlights.map((mark) => mark.tone)).toEqual(['hover', 'selected']);
    expect(state.reaches[0]?.range).toBeGreaterThan(state.reaches[0]?.blind ?? 0);
    expect(state.cones).toHaveLength(1);
    expect(state.fronts).toHaveLength(1);
  });

  it('shows every mark of a raid, its landing rings on the landing ground', () => {
    const state = marksShow('raid', data, 22, 22, 15);
    expect(state.showGrid).toBe(false);
    expect(state.landings.map((mark) => mark.valid)).toEqual([true, false]);
    for (const mark of state.landings) {
      expect(Math.hypot(mark.x - 22, mark.z - 22)).toBeGreaterThan(15);
    }
    expect(state.arrow).not.toBeNull();
    expect(state.highlights[0]?.tone).toBe('target');
    expect(state.rings.map((mark) => mark.tone)).toEqual(['range', 'cast', 'blocked']);
  });
});
