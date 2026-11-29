import type { SimEvent } from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { createDefenseShow } from './defense-show.ts';

/** One round of the show, in steps. */
const ROUND = 200;

function show() {
  const world = createSim(createDemoSetup(1)).world;
  const island = world.islands[1];
  if (island === undefined) throw new Error('The demo has no second island.');
  const shown = createDefenseShow(world, island.id, Math.PI / 2);
  if (shown === null) throw new Error('The show did not find the island.');
  const repeater = shown.view(world, 0).structures.find((one) => one.type === 'aetherRepeater');
  if (repeater === undefined) throw new Error('The show has no Aether Repeater.');
  const events: SimEvent[] = [];
  for (let tick = 0; tick < ROUND; tick++) events.push(...shown.events(tick));
  const at = (tick: number) => shown.view(world, tick);
  const mine = (tick: number) => at(tick).structures.find((one) => one.id === repeater.id);
  return { world, repeater, events, at, mine };
}

describe('the Aether Repeater in the lab', () => {
  it('fires a bolt every 0.4 seconds, and each one lands', () => {
    const { events } = show();
    const fired = events.filter(
      (event) => event.type === 'projectileFired' && event.visual === 'repeaterBolt',
    );
    const landed = events.filter(
      (event) => event.type === 'projectileLanded' && event.visual === 'repeaterBolt',
    );
    expect(fired.length).toBeGreaterThanOrEqual(16);
    expect(landed).toHaveLength(fired.length);
    const ticks = fired.map((event) => event.tick);
    expect(ticks[1]! - ticks[0]!).toBe(8);
  });

  it('is switched to each of its modes before it fires in it, and is in that mode in the world', () => {
    const { events, mine } = show();
    const switches = events.filter(
      (event) => event.type === 'structureModeSet' && event.structureType === 'aetherRepeater',
    );
    expect(switches.map((event) => event.type === 'structureModeSet' && event.mode)).toEqual([
      'longReach',
      'skyAndGround',
    ]);
    const firstShot = events.find(
      (event) => event.type === 'projectileFired' && event.visual === 'repeaterBolt',
    );
    expect(switches[0]!.tick).toBeLessThan(firstShot!.tick);
    expect(mine(firstShot!.tick)?.mode).toBe('longReach');
    expect(mine(switches[1]!.tick + 1)?.mode).toBe('skyAndGround');
  });

  it('has its raider in its sights before the first bolt, so its head has turned', () => {
    const { events, mine, at } = show();
    const firstShot = events.find(
      (event) => event.type === 'projectileFired' && event.visual === 'repeaterBolt',
    );
    const target = mine(firstShot!.tick - 4)?.target ?? null;
    expect(target).not.toBeNull();
    expect(at(firstShot!.tick).units.some((unit) => unit.id === target)).toBe(true);
  });

  it('draws each bolt in the air between its firing and its landing', () => {
    const { events, at } = show();
    const shot = events.find(
      (event) => event.type === 'projectileFired' && event.visual === 'repeaterBolt',
    );
    if (shot?.type !== 'projectileFired') throw new Error('No shot was fired.');
    const flying = (tick: number) =>
      at(tick).projectiles.some(
        (one) => one.id === shot.projectile && one.visual === 'repeaterBolt',
      );
    expect(flying(shot.tick - 1)).toBe(false);
    expect(flying(shot.tick)).toBe(true);
    expect(flying(shot.landTick)).toBe(false);
  });
});

describe('the Sunlance in the lab', () => {
  function lance() {
    const world = createSim(createDemoSetup(1)).world;
    const island = world.islands[1];
    if (island === undefined) throw new Error('The demo has no second island.');
    const shown = createDefenseShow(world, island.id, Math.PI / 2);
    if (shown === null) throw new Error('The show did not find the island.');
    const id = shown.view(world, 0).structures.find((one) => one.type === 'sunlance')?.id;
    const events: SimEvent[] = [];
    for (let tick = 0; tick < ROUND; tick++) events.push(...shown.events(tick));
    const mine = (tick: number) => shown.view(world, tick).structures.find((one) => one.id === id);
    return { events, mine };
  }

  it('strikes with its single beam at once, and its focus counts each strike in a row', () => {
    const { events, mine } = lance();
    const beams = events.filter(
      (event) => event.type === 'projectileFired' && event.visual === 'sunlanceBeam',
    );
    expect(beams.length).toBeGreaterThanOrEqual(7);
    beams.forEach((beam, i) => {
      if (beam.type !== 'projectileFired') return;
      expect(beam.landTick).toBe(beam.tick);
      expect(mine(beam.tick)?.mode).toBe('single');
      expect(mine(beam.tick)?.focus).toBe(i + 1);
    });
  });

  it('splits its beam at the raider into four more once switched, with no focus', () => {
    const { events, mine } = lance();
    const splits = events.filter(
      (event) => event.type === 'chainStruck' && event.visual === 'sunlanceSplit',
    );
    expect(splits.length).toBeGreaterThanOrEqual(3);
    for (const split of splits) {
      if (split.type !== 'chainStruck') continue;
      expect(split.links).toHaveLength(5);
      expect(mine(split.tick)?.mode).toBe('split');
      expect(mine(split.tick)?.focus).toBe(0);
    }
    const modes = events
      .filter((event) => event.type === 'structureModeSet' && event.structureType === 'sunlance')
      .map((event) => (event.type === 'structureModeSet' ? event.mode : ''));
    expect(modes).toEqual(['single', 'split']);
  });
});
