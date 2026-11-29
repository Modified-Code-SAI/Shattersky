import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_MS, type StructureView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { WHOLE, workShown, workTicks } from './work.ts';

const data = indexGameData(GAME_DATA);
const turret = data.structure('boltTurret');
if (turret === undefined) throw new Error('The game data has no Bolt Turret.');

/** A Bolt Turret on island 1, with whatever is different about it. */
function structure(change: Partial<StructureView>): StructureView {
  return {
    id: 7,
    type: 'boltTurret',
    owner: 1,
    island: 1,
    tile: { x: 10, y: 10 },
    facing: 0,
    level: 1,
    hp: 100,
    maxHp: 100,
    state: 'active',
    stateEndsTick: null,
    hidden: false,
    target: null,
    mode: null,
    focus: 0,
    ...change,
  } as StructureView;
}

describe('the work shown on a building', () => {
  const reach = 3;
  const ticks = workTicks(turret, 1);

  it('is nothing for a building nobody is working on', () => {
    expect(workShown(structure({}), turret, 100, reach, 0)).toBeNull();
    expect(
      workShown(structure({ state: 'destroyed', stateEndsTick: 400 }), turret, 100, reach, 0),
    ).toBeNull();
  });

  it('takes the time the game data gives the level', () => {
    expect(ticks).toBe((turret.levels[0]?.buildMs ?? 0) / TICK_MS);
    // A level the building does not have is read as its last one.
    expect(workTicks(turret, 99)).toBe(workTicks(turret, turret.levels.length));
  });

  it('draws a building going up as high as it has been built', () => {
    const going = structure({ state: 'building', stateEndsTick: 1000 + ticks });
    const start = workShown(going, turret, 1000, reach, 0);
    const half = workShown(going, turret, 1000 + ticks / 2, reach, 0);
    const end = workShown(going, turret, 1000 + ticks, reach, 0);
    // Something shows from the first moment, so the plot is never empty.
    expect(start?.built).toBeGreaterThan(0);
    expect(start?.built).toBeLessThan(0.3);
    expect(half?.built).toBeCloseTo((start?.built ?? 0) / 2 + reach / 2, 5);
    expect(end?.built).toBeCloseTo(reach, 5);
    // The line of light sits on the top course.
    expect(half?.weave).toBe(half?.built);
  });

  it('never goes past the top, whatever the clock says', () => {
    const going = structure({ state: 'building', stateEndsTick: 500 });
    expect(workShown(going, turret, 9000, reach, 0)?.built).toBeCloseTo(reach, 5);
    // A work time longer than the data's own still starts at the first course.
    expect(workShown(going, turret, 500 - ticks * 4, reach, 0)?.built).toBeLessThan(0.3);
  });

  it('leaves an upgrading building whole and sweeps the line up it', () => {
    const upgrading = structure({ state: 'upgrading', stateEndsTick: 900, level: 2 });
    let last = -1;
    let wraps = 0;
    for (let step = 0; step < 200; step++) {
      const shown = workShown(upgrading, turret, 100, reach, step * 0.05);
      expect(shown?.built).toBe(WHOLE);
      const weave = shown?.weave ?? -1;
      expect(weave).toBeGreaterThanOrEqual(0);
      expect(weave).toBeLessThan(reach);
      if (weave < last) wraps += 1;
      last = weave;
    }
    // Ten seconds at 0.45 sweeps a second is four and a half sweeps, so the
    // line reached the top four or five times, depending on where it began.
    expect(wraps).toBeGreaterThanOrEqual(4);
    expect(wraps).toBeLessThanOrEqual(5);
  });

  it('starts the line at a different height on each building', () => {
    const one = workShown(
      structure({ id: 3, state: 'upgrading', stateEndsTick: 900 }),
      turret,
      0,
      reach,
      1,
    );
    const two = workShown(
      structure({ id: 4, state: 'upgrading', stateEndsTick: 900 }),
      turret,
      0,
      reach,
      1,
    );
    expect(one?.weave).not.toBeCloseTo(two?.weave ?? 0, 2);
  });
});
