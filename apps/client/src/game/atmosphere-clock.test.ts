import type { WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { shellStateOf, stepDayTime, targetDayTime } from './atmosphere-clock.ts';

function fakeWorld(
  phase: WorldView['match']['phase'],
  tick: number,
  matchEndsTick: number | null = 12000,
): WorldView {
  return {
    tick,
    match: { phase, matchEndsTick },
  } as unknown as WorldView;
}

describe('atmosphere clock', () => {
  it('assigns distinct cinematic lighting per mode and advances morning -> afternoon -> Starfall dusk', () => {
    const founding = targetDayTime(fakeWorld('founding', 400), 'build', 'skirmish');
    const openWar = targetDayTime(fakeWorld('openWar', 6000), 'build', 'skirmish');
    const starfall = targetDayTime(fakeWorld('starfall', 10800), 'raid', 'skirmish');

    expect(founding).toBeGreaterThanOrEqual(0.05);
    expect(founding).toBeLessThan(0.28);
    expect(openWar).toBeGreaterThan(founding);
    expect(openWar).toBeLessThan(0.8);
    expect(starfall).toBeGreaterThanOrEqual(0.8);
    expect(starfall).toBeLessThanOrEqual(1);

    expect(targetDayTime(fakeWorld('openWar', 0), 'menu', 'provingGround')).toBeCloseTo(0.38, 2);
    expect(targetDayTime(fakeWorld('openWar', 0), 'build', 'builder')).toBeCloseTo(0.2, 2);
    expect(targetDayTime(fakeWorld('openWar', 0), 'raid', 'provingGround')).toBeCloseTo(0.64, 2);
  });

  it('maps Home Citadel sky-light moods smoothly from dawn through noon and dusk to starfall', () => {
    const w = fakeWorld('openWar', 0);
    const dawn = targetDayTime(w, 'build', 'builder', 'dawn');
    const noon = targetDayTime(w, 'build', 'builder', 'noon');
    const dusk = targetDayTime(w, 'build', 'builder', 'dusk');
    const starfall = targetDayTime(w, 'build', 'builder', 'starfall');
    expect(dawn).toBeLessThan(noon);
    expect(noon).toBeLessThan(dusk);
    expect(dusk).toBeLessThan(starfall);
    expect(starfall).toBeGreaterThan(0.9);
  });

  it('eases smoothly toward the target time without overshooting', () => {
    const start = 0.2;
    const goal = 0.85;
    const mid = stepDayTime(start, goal, 0.25);
    expect(mid).toBeGreaterThan(start);
    expect(mid).toBeLessThan(goal);
    expect(stepDayTime(mid, goal, 10)).toBe(goal);
  });

  it('reports coarse shell states accurately for title, playing, paused, and gameover', () => {
    const live = fakeWorld('openWar', 100);
    const over = fakeWorld('ended', 12000);
    expect(shellStateOf('menu', null, live, false)).toBe('title');
    expect(shellStateOf('build', null, live, false)).toBe('playing');
    expect(shellStateOf('raid', 'pause', live, false)).toBe('paused');
    expect(shellStateOf('raid', null, live, true)).toBe('gameover');
    expect(shellStateOf('build', null, over, false)).toBe('gameover');
  });
});
