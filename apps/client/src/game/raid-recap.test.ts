import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromInt } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { provingGroundScenario } from './scenarios.ts';
import { Session } from './session.ts';
import { RaidRecapTracker } from './raid-recap.ts';

const data = indexGameData(GAME_DATA);

describe('RaidRecapTracker', () => {
  it('tallies top attacker and defender standouts across a live raid', () => {
    const tracker = new RaidRecapTracker();
    const scenario = provingGroundScenario(1);
    const session = new Session(
      { ...scenario, autoplay: true },
      {
        beforeStep: (sim) => tracker.capture(sim.world, data),
        onEvent: (event) => tracker.record(event, session.sim.world, data),
      },
    );

    const raid = session.sim.world.raids[0];
    expect(raid).toBeDefined();
    expect(tracker.breakdownFor(raid!.id)).toBeNull();

    // Advance through the scripted proving ground assault so squads and towers fight.
    session.skip(800);

    const breakdown = tracker.breakdownFor(raid!.id);
    expect(breakdown).not.toBeNull();
    expect(breakdown!.attackers.length).toBeGreaterThan(0);
    expect(breakdown!.attackers[0]!.damage).toBeGreaterThan(0);
    expect(breakdown!.defenders.length).toBeGreaterThan(0);
    expect(breakdown!.defenders[0]!.damage).toBeGreaterThan(0);

    // Entries are sorted by damage descending and capped at 3 per side.
    expect(breakdown!.attackers.length).toBeLessThanOrEqual(3);
    expect(breakdown!.defenders.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < breakdown!.attackers.length; i++) {
      expect(breakdown!.attackers[i - 1]!.damage).toBeGreaterThanOrEqual(
        breakdown!.attackers[i]!.damage,
      );
    }
  });

  it('attributes Invocation structure damage and resets on clear()', () => {
    const tracker = new RaidRecapTracker();
    const scenario = provingGroundScenario(2);
    const session = new Session(
      { ...scenario, autoplay: false },
      {
        beforeStep: (sim) => tracker.capture(sim.world, data),
        onEvent: () => undefined,
      },
    );
    const raid = session.sim.world.raids[0]!;
    const targetStructure = session.sim.world.structures.find((s) => s.island === raid.island)!;

    tracker.capture(session.sim.world, data);
    tracker.record(
      {
        type: 'invocationCast',
        tick: 10,
        player: 0,
        invocation: 'tremor',
        island: raid.island,
        at: { x: fixedFromInt(0), y: fixedFromInt(0) },
        direction: null,
      },
      session.sim.world,
      data,
    );
    tracker.record(
      {
        type: 'structureDamaged',
        tick: 10,
        structure: targetStructure.id,
        island: raid.island,
        amount: 420,
        hp: 100,
        source: null,
      },
      session.sim.world,
      data,
    );
    tracker.record(
      {
        type: 'structureDestroyed',
        tick: 10,
        structure: targetStructure.id,
        structureType: targetStructure.type,
        owner: targetStructure.owner,
        island: raid.island,
        tile: targetStructure.tile,
        toppleDirection: null,
      },
      session.sim.world,
      data,
    );

    const breakdown = tracker.breakdownFor(raid.id);
    expect(breakdown?.attackers).toEqual([
      {
        id: 'tremor',
        name: data.invocation('tremor')?.name ?? 'tremor',
        damage: 420,
        destroyed: 1,
        slain: 0,
      },
    ]);

    tracker.clear();
    expect(tracker.breakdownFor(raid.id)).toBeNull();
  });
});
