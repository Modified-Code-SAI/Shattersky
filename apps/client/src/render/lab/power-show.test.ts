import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { SimEvent } from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { createPowerShow, POWER_MOMENTS, POWER_ROUND } from './power-show.ts';

function show() {
  const world = createSim(createDemoSetup(1)).world;
  const island = world.islands[1];
  if (island === undefined) throw new Error('The demo has no second island.');
  const made = createPowerShow(world, island.id, indexGameData(GAME_DATA));
  /** Everything the show makes happen in one round, with the step it happens on. */
  const round = (): { at: number; event: SimEvent }[] => {
    const all: { at: number; event: SimEvent }[] = [];
    for (let tick = 0; tick < POWER_ROUND; tick++) {
      for (const event of made.events(tick)) all.push({ at: tick, event });
    }
    return all;
  };
  const added = (tick: number) => {
    const shown = made.view(world, tick);
    return {
      paragon: shown.units[shown.units.length - 1],
      shots: shown.projectiles.slice(world.projectiles.length),
      zones: shown.zones.slice(world.zones.length),
    };
  };
  return { world, island, round, added };
}

/** The step on which something is first true, and the step on which it stops being so. */
function span(holds: (tick: number) => boolean): { from: number; to: number } {
  let from = -1;
  let to = -1;
  for (let tick = 0; tick < POWER_ROUND; tick++) {
    if (holds(tick) && from < 0) from = tick;
    if (!holds(tick) && from >= 0 && to < 0) to = tick;
  }
  return { from, to: to < 0 ? POWER_ROUND : to };
}

describe('the show of powers in the look lab', () => {
  it('uses every power in the game once a round, on its own step', () => {
    const used = show()
      .round()
      .flatMap(({ at, event }) => {
        if (event.type === 'paragonPowerUsed') return [{ at, id: event.power }];
        if (event.type === 'invocationCast') return [{ at, id: event.invocation }];
        if (event.type === 'wardenPowerUsed') return [{ at, id: event.power }];
        return [];
      });
    const all = [
      ...GAME_DATA.paragons.flatMap((paragon) => paragon.powers.map((power) => power.id)),
      ...GAME_DATA.invocations.map((invocation) => invocation.id),
      ...GAME_DATA.wardenPowers.map((power) => power.id),
    ];
    expect(used.map((each) => each.id).sort()).toEqual([...all].sort());
    for (const each of used) {
      expect(each.at).toBe(POWER_MOMENTS[each.id as keyof typeof POWER_MOMENTS]);
    }
  });

  it('says the same on every round', () => {
    const { round } = show();
    const first = round();
    const { world, island } = show();
    const again = createPowerShow(world, island.id, indexGameData(GAME_DATA));
    for (const { at, event } of first) {
      const later = again.events(at + POWER_ROUND * 3);
      expect(later.map((each) => each.type)).toContain(event.type);
    }
  });

  it('adds Orrin Vale, who holds still while he winds a power up', () => {
    const { added } = show();
    const paragon = added(0).paragon;
    expect(paragon?.kind).toBe('paragon');
    expect(paragon?.type).toBe('orrinVale');
    expect(added(POWER_MOMENTS.groundSlam - 1).paragon?.state).toBe('idle');
    expect(added(POWER_MOMENTS.groundSlam + 1).paragon?.state).toBe('attacking');
  });

  it('throws the boulder when the wind-up ends and lands it where it was aimed', () => {
    const { added, round } = show();
    const flies = span((tick) => added(tick).shots.some((shot) => shot.visual === 'boulderHurl'));
    // 1250 ms of wind-up is 25 steps.
    expect(flies.from).toBe(POWER_MOMENTS.boulderHurl + 25);
    const landed = round().find(
      ({ event }) => event.type === 'projectileLanded' && event.visual === 'boulderHurl',
    );
    expect(landed?.at).toBe(flies.to);
    const shot = added(flies.from).shots[0];
    expect(shot?.landTick).toBe(flies.to);
    if (landed?.event.type !== 'projectileLanded') throw new Error('The boulder never landed.');
    expect(landed.event.at.x).toBe(shot?.to.x);
    expect(landed.event.at.y).toBe(shot?.to.y);
  });

  it('lets the star fall for as long as the game data says', () => {
    const { added, round } = show();
    const falls = span((tick) => added(tick).shots.some((shot) => shot.visual === 'starstrike'));
    expect(falls.from).toBe(POWER_MOMENTS.starstrike);
    // 1000 ms of fall is 20 steps.
    expect(falls.to - falls.from).toBe(20);
    const landed = round().find(
      ({ event }) => event.type === 'projectileLanded' && event.visual === 'starstrike',
    );
    expect(landed?.at).toBe(falls.to);
  });

  it('keeps each lasting power on the ground for as long as it lasts', () => {
    const { added } = show();
    const lasts = (ability: string): number => {
      const there = span((tick) => added(tick).zones.some((zone) => zone.ability === ability));
      expect(there.from).toBe(POWER_MOMENTS[ability as keyof typeof POWER_MOMENTS]);
      return there.to - there.from;
    };
    // 8, 5 and 4 seconds, at 20 steps a second.
    expect(lasts('mendingLight')).toBe(160);
    expect(lasts('mend')).toBe(100);
    expect(lasts('ward')).toBe(80);
  });

  it('uses Mend and Ward on two different buildings that are neither wall nor Starheart', () => {
    const { round, world } = show();
    const data = indexGameData(GAME_DATA);
    const targets = round().flatMap(({ event }) =>
      event.type === 'wardenPowerUsed' && event.structure !== null ? [event.structure] : [],
    );
    expect(targets).toHaveLength(2);
    expect(new Set(targets).size).toBe(2);
    for (const id of targets) {
      const structure = world.structures.find((each) => each.id === id);
      const category = structure === undefined ? null : data.structure(structure.type)?.category;
      expect(category).not.toBeUndefined();
      expect(category).not.toBe('wall');
      expect(category).not.toBe('core');
    }
  });

  it('holds Titanform from the end of its wind-up to the end of the round', () => {
    const { added } = show();
    const grown = (tick: number): boolean => (added(tick).paragon?.formEndsTick ?? 0) > tick;
    const holds = span(grown);
    // 1000 ms of wind-up is 20 steps.
    expect(holds.from).toBe(POWER_MOMENTS.titanform + 20);
    expect(holds.to).toBe(POWER_ROUND);
    // And again on the next round, not for ever.
    expect(grown(POWER_ROUND + 5)).toBe(false);
  });
});
