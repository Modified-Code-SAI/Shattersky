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

  it('adds Vessa Kirin, who dashes and leaps as each wind-up ends, and lays her field where she stands', () => {
    const { world, island, round } = show();
    const made = createPowerShow(world, island.id, indexGameData(GAME_DATA));
    const vessa = (tick: number) =>
      made.view(world, tick).units.find((unit) => unit.type === 'vessaKirin');
    const dashes = round().flatMap(({ at, event }) =>
      event.type === 'paragonDashed' ? [{ at, event }] : [],
    );
    // 250 ms of wind-up is 5 steps for the dash, and 500 ms is 10 for the run,
    // which leaps every 5 steps and ten times.
    const leaps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(
      (leap) => POWER_MOMENTS.tempestRun + 10 + 5 * leap,
    );
    expect(dashes.map(({ at }) => at)).toEqual([POWER_MOMENTS.lightningDash + 5, ...leaps]);
    expect(dashes.map(({ event }) => event.power)).toEqual([
      'lightningDash',
      ...leaps.map(() => 'tempestRun'),
    ]);
    // Each one sets off from where the last one ended, and she stands where it ended.
    for (let i = 1; i < dashes.length; i++) {
      expect(dashes[i]?.event.from).toEqual(dashes[i - 1]?.event.to);
    }
    for (const { at, event } of dashes) expect(vessa(at)?.pos).toEqual(event.to);
    expect(vessa(POWER_MOMENTS.lightningDash - 1)?.state).toBe('idle');
    expect(vessa(POWER_MOMENTS.lightningDash + 1)?.state).toBe('attacking');
    expect(vessa(POWER_MOMENTS.tempestRun + 30)?.state).toBe('attacking');
    expect(vessa((leaps[leaps.length - 1] ?? 0) + 1)?.state).toBe('idle');

    // 500 ms of wind-up, and 6 seconds on the ground.
    const field = (tick: number) =>
      made.view(world, tick).zones.find((zone) => zone.ability === 'staticField');
    const lies = span((tick) => field(tick) !== undefined);
    expect(lies.from).toBe(POWER_MOMENTS.staticField + 10);
    expect(lies.to - lies.from).toBe(120);
    expect(field(lies.from)?.at).toEqual(vessa(lies.from)?.pos);
  });

  it('adds Isolde Wren, whose well, wreckage and boulder come as each wind-up ends', () => {
    const { world, island, added, round } = show();
    const made = createPowerShow(world, island.id, indexGameData(GAME_DATA));
    const isolde = (tick: number) =>
      made.view(world, tick).units.find((unit) => unit.type === 'isoldeWren');
    expect(isolde(0)?.state).toBe('idle');
    expect(isolde(POWER_MOMENTS.gravityWell + 1)?.state).toBe('attacking');
    expect(isolde(POWER_MOMENTS.wreckageHurl + 1)?.state).toBe('attacking');
    expect(isolde(POWER_MOMENTS.skyfall + 1)?.state).toBe('attacking');
    // 500 ms of wind-up, and 4 seconds on the ground.
    const well = span((tick) => added(tick).zones.some((zone) => zone.ability === 'gravityWell'));
    expect(well.from).toBe(POWER_MOMENTS.gravityWell + 10);
    expect(well.to - well.from).toBe(80);
    expect(isolde(well.from)?.state).toBe('idle');

    // 1000 ms of wind-up before each throw, and a fall of 1500 ms for the boulder.
    const landings = round().flatMap(({ at, event }) =>
      event.type === 'projectileLanded' ? [{ at, event }] : [],
    );
    for (const [visual, windup] of [
      ['wreckageHurl', 20],
      ['skyfall', 20],
    ] as const) {
      const flies = span((tick) => added(tick).shots.some((shot) => shot.visual === visual));
      expect(flies.from).toBe(POWER_MOMENTS[visual] + windup);
      const shot = added(flies.from).shots.find((one) => one.visual === visual);
      expect(shot?.landTick).toBe(flies.to);
      const landed = landings.find(({ event }) => event.visual === visual);
      expect(landed?.at).toBe(flies.to);
      expect(landed?.event.at.x).toBe(shot?.to.x);
      expect(landed?.event.at.y).toBe(shot?.to.y);
    }
    const boulder = span((tick) => added(tick).shots.some((shot) => shot.visual === 'skyfall'));
    expect(boulder.to - boulder.from).toBe(30);
    // The wreckage is lifted from where it lay, not from her hands.
    const thrown = added(POWER_MOMENTS.wreckageHurl + 20).shots.find(
      (one) => one.visual === 'wreckageHurl',
    );
    expect(thrown?.from).not.toMatchObject({ x: isolde(0)?.pos.x, y: isolde(0)?.pos.y });
    expect(thrown?.apex).toBeGreaterThan(0);
    // Orrin Vale is still the last of them.
    expect(added(0).paragon?.type).toBe('orrinVale');
  });

  it('adds Sol Maren, whose dawn lies round her and whose wall stops a bolt where it meets it', () => {
    const { world, island, added, round } = show();
    const made = createPowerShow(world, island.id, indexGameData(GAME_DATA));
    const sol = (tick: number) =>
      made.view(world, tick).units.find((unit) => unit.type === 'solMaren');
    expect(sol(0)?.state).toBe('idle');
    for (const power of ['dawnbreak', 'hardlightWall', 'radiance'] as const) {
      expect(sol(POWER_MOMENTS[power] + 1)?.state).toBe('attacking');
    }
    // 750 ms of wind-up and 4 seconds round her; 500 ms and 6 seconds for the wall.
    const lies = (ability: string) =>
      span((tick) => added(tick).zones.some((zone) => zone.ability === ability));
    const dawn = lies('dawnbreak');
    expect(dawn.from).toBe(POWER_MOMENTS.dawnbreak + 15);
    expect(dawn.to - dawn.from).toBe(80);
    const [around] = added(dawn.from).zones.filter((zone) => zone.ability === 'dawnbreak');
    expect(around?.at).toEqual(sol(0)?.pos);
    const wall = lies('hardlightWall');
    expect(wall.from).toBe(POWER_MOMENTS.hardlightWall + 10);
    expect(wall.to - wall.from).toBe(120);

    // The bolt flies at the wall while it stands, and stops on its ring.
    const all = round();
    const [stopped] = all.filter(({ event }) => event.type === 'shotBlocked');
    if (stopped?.event.type !== 'shotBlocked') throw new Error('No bolt was stopped.');
    const bolt = stopped.event.projectile;
    const flies = span((tick) => added(tick).shots.some((shot) => shot.id === bolt));
    expect(flies.from).toBeGreaterThan(wall.from);
    expect(stopped.at).toBe(flies.to);
    expect(stopped.at).toBeLessThan(wall.to);
    const landed = all.find(
      ({ event }) => event.type === 'projectileLanded' && event.projectile === bolt,
    );
    expect(landed?.at).toBe(stopped.at);
    const [ring] = added(wall.from).zones.filter((zone) => zone.ability === 'hardlightWall');
    const far = Math.hypot(
      (stopped.event.at.x - ring!.at.x) / 65536,
      (stopped.event.at.y - ring!.at.y) / 65536,
    );
    expect(far).toBeCloseTo(ring!.radius / 65536, 3);
    expect(stopped.event.zone).toBe(ring!.id);

    // The Radiance heals her when its wind-up ends.
    const mended = all.find(({ event }) => event.type === 'unitMended');
    expect(mended?.at).toBe(POWER_MOMENTS.radiance + 10);
    expect(added(0).paragon?.type).toBe('orrinVale');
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
