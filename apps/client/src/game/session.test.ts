import { TICK_MS } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { OPEN_WAR_TICK, provingGroundScenario, skirmishScenario } from './scenarios.ts';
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

  // A browser test that counts ticks holds the clock. On a busy build server
  // seconds pass between two of its steps, and they must not reach the match.
  it('passes no time while the clock is held, but still takes a command with one tick', () => {
    const match = session();
    expect(match.settle()).toBe(0);
    expect(match.settle()).toBe(0);
    expect(match.sim.world.tick).toBe(0);

    match.send({ type: 'retreat' });
    match.settle();
    expect(match.sim.world.tick).toBe(1);
    // The command was taken with that tick, so the next frame adds none.
    match.settle();
    expect(match.sim.world.tick).toBe(1);

    // Time passes when the test says so, and only then.
    match.skip(40);
    expect(match.sim.world.tick).toBe(41);
    // Nothing is owed from before the clock was held.
    match.advance(TICK_MS / 2);
    match.settle();
    expect(match.advance(TICK_MS / 2)).toBe(0.5);
  });

  it('takes no command while paused, held clock or not', () => {
    const match = session();
    match.paused = true;
    match.send({ type: 'retreat' });
    match.settle();
    expect(match.sim.world.tick).toBe(0);
    match.paused = false;
    match.settle();
    expect(match.sim.world.tick).toBe(1);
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

  // A replay rests on this: the setup and the record are the whole match.
  it('keeps every command it took, and a match played again from them comes out the same', () => {
    const scenario = skirmishScenario(7);
    const listener = { beforeStep: () => undefined, onEvent: () => undefined };
    const played = new Session({ ...scenario, autoplay: false }, listener);
    played.send({
      type: 'placeStructure',
      structureType: 'quarry',
      tile: { tx: 26, ty: 25 },
      facing: 0,
    });
    played.skip(200);
    played.send({ type: 'trainSquad', unitType: 'kindling' });
    // Far enough for the rival's raid to be fought on the player's island.
    played.skip(OPEN_WAR_TICK + 600);

    const mine = played.record.filter((entry) => entry.command.player === scenario.localPlayer);
    expect(mine.map((entry) => [entry.tick, entry.command.command.type])).toEqual([
      [1, 'placeStructure'],
      [201, 'trainSquad'],
    ]);
    // The rival's commands are in it too, in the order they went in.
    expect(played.record.length).toBeGreaterThan(mine.length);
    expect(played.record.map((entry) => entry.tick)).toEqual(
      [...played.record].map((entry) => entry.tick).sort((a, b) => a - b),
    );

    const again = new Session(
      { ...scenario, script: [], rivals: played.record, autoplay: false },
      listener,
    );
    again.skip(played.sim.world.tick);
    expect(again.sim.world.raids.length).toBeGreaterThan(0);
    expect(again.sim.checksum()).toBe(played.sim.checksum());
  });
});
