import { createDemoScript, createDemoSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { drawIsland, runRaid } from './index.ts';

describe('the headless raid runner', () => {
  it('runs the Proving ground raid to its end and reports on it', () => {
    const report = runRaid({ setup: createDemoSetup(1), script: createDemoScript() });
    expect(report).toMatchObject({
      ended: true,
      endReason: 'ruin',
      sigils: ['breach', 'heartfall', 'ruin'],
      destroyed: 6,
      destructible: 6,
      destructionPermille: 1000,
      loot: { skystone: 80, aether: 60, starshards: 1 },
      squadsLanded: { kindling: 3, glintshot: 2, cragback: 2 },
      unitsLanded: 25,
      rejected: [],
    });
    expect(report.seconds).toBe(report.ticks / 20);
    expect(report.structuresDestroyed).toHaveLength(6);
    expect(report.sigilTicks.ruin).toBe(report.ticks);
    // Everyone who landed is accounted for.
    const { slain, fell, crushed, retreated } = report.unitsLost;
    expect(slain + fell + crushed + retreated).toBe(25);
    expect(report.story.at(-1)?.text).toBe('raid ended (ruin) with 3 Sigils');
  });

  it('gives the same report for the same seed, and another for another', () => {
    const run = (seed: number) =>
      runRaid({ setup: createDemoSetup(seed), script: createDemoScript() });
    expect(run(7)).toEqual(run(7));
    expect(run(8).checksum).not.toBe(run(7).checksum);
  });

  it('stops a raid that will not end, and says so', () => {
    const report = runRaid({ setup: createDemoSetup(1), script: [], maxTicks: 100 });
    expect(report).toMatchObject({ ticks: 100, ended: false, endReason: null, unitsLanded: 0 });
  });

  it('lists the commands that were refused', () => {
    const [first] = createDemoScript();
    const twice = [first!, { ...first!, tick: 2 }, { ...first!, tick: 3 }, { ...first!, tick: 4 }];
    const report = runRaid({ setup: createDemoSetup(1), script: twice, maxTicks: 10 });
    // Three Kindling squads were ready, so the fourth landing is refused.
    expect(report.rejected).toEqual([{ tick: 4, command: 'landSquad', reason: 'noSquadReady' }]);
  });

  it('draws the island as text, one character a tile', () => {
    const lines: string[] = [];
    runRaid({
      setup: createDemoSetup(1),
      script: createDemoScript(),
      maxTicks: 200,
      onTick: (sim) => {
        if (sim.world.tick === 200) lines.push(...drawIsland(sim.world, 1).split('\n'));
      },
    });
    expect(lines).toHaveLength(44);
    const map = lines.join('\n');
    // The Starheart, the wall with its gate, and raiders on the ground.
    expect(map).toContain('SSSS');
    expect(map).toContain('###=##');
    expect(map).toMatch(/[kgc]/);
  });
});
