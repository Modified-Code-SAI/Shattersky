import { TICK_MS } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { provingGroundScenario } from './scenarios.ts';
import { MAX_CATCH_UP_TICKS, Session } from './session.ts';

function session(): Session {
  const scenario = provingGroundScenario(1);
  return new Session(
    { setup: scenario.setup, localPlayer: scenario.localPlayer, script: [], autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
}

describe('Session', () => {
  it('runs a tick for every twentieth of a second, and keeps what is left over', () => {
    const match = session();
    expect(match.advance(TICK_MS)).toBe(0);
    expect(match.sim.world.tick).toBe(1);
    expect(match.advance(TICK_MS * 2.5)).toBe(0.5);
    expect(match.sim.world.tick).toBe(3);
    // The half a tick left over counts towards the next one.
    expect(match.advance(TICK_MS / 2)).toBe(0);
    expect(match.sim.world.tick).toBe(4);
  });

  // The build server draws a frame every second or two. The match once ran
  // five ticks a frame at most, a quarter of its speed or less, and a raid
  // that brings its first building down in eleven seconds took a minute.
  it('keeps real time when a frame took seconds to draw', () => {
    const match = session();
    match.advance(2000);
    expect(match.sim.world.tick).toBe(40);
    match.advance(1000);
    match.advance(1000);
    expect(match.sim.world.tick).toBe(80);
  });

  it('does not play a long pause back in one burst', () => {
    const match = session();
    match.advance(60_000);
    expect(match.sim.world.tick).toBe(MAX_CATCH_UP_TICKS);
    // Nothing of the pause is saved up for later.
    match.advance(TICK_MS);
    expect(match.sim.world.tick).toBe(MAX_CATCH_UP_TICKS + 1);
  });

  it('stands still while paused, and does not make up the time after', () => {
    const match = session();
    match.paused = true;
    match.advance(3000);
    expect(match.sim.world.tick).toBe(0);
    match.paused = false;
    match.advance(TICK_MS);
    expect(match.sim.world.tick).toBe(1);
  });
});
