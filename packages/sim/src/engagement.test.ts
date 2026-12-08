import { describe, expect, it } from 'vitest';
import { createSkirmishSetup } from './demo.ts';
import { FIRST_SKY_DROP_TICK, SKY_DROP_LIFETIME_TICKS } from './engagement.ts';
import { createSim } from './sim.ts';

describe('Sky-Drops and Live War Orders', () => {
  it('spawns deterministic Sky-Drops and lets a Warden claim them for instant bonuses', () => {
    const sim = createSim(createSkirmishSetup(42));
    expect(sim.world.skyDrops).toHaveLength(0);
    expect(sim.world.players[0]?.warOrder?.kind).toBe('trainSquads');

    // Step to the first Sky-Drop tick.
    let landedEvents = 0;
    for (let t = 0; t < FIRST_SKY_DROP_TICK; t += 1) {
      const ev = sim.step([]);
      landedEvents += ev.filter((e) => e.type === 'skyDropLanded').length;
    }
    expect(landedEvents).toBeGreaterThanOrEqual(2);
    const ownDrop = sim.world.skyDrops.find((d) => d.island === 0);
    expect(ownDrop).toBeDefined();

    // Cannot claim a rival's Sky-Drop.
    const rivalDrop = sim.world.skyDrops.find((d) => d.island === 1);
    expect(rivalDrop).toBeDefined();
    expect(
      sim.check({ player: 0, seq: 1, command: { type: 'claimSkyDrop', drop: rivalDrop!.id } }),
    ).toBe('notYours');

    // Claiming own Sky-Drop removes it, grants the bonus (clamped to storage cap), and emits skyDropClaimed.
    const before = { ...sim.world.players[0]!.resources };
    const storage = sim.world.players[0]!.storage;
    const events = sim.step([
      { player: 0, seq: 1, command: { type: 'claimSkyDrop', drop: ownDrop!.id } },
    ]);
    expect(events.some((e) => e.type === 'skyDropClaimed' && e.drop === ownDrop!.id)).toBe(true);
    expect(sim.world.skyDrops.some((d) => d.id === ownDrop!.id)).toBe(false);
    const after = sim.world.players[0]!.resources;
    if (ownDrop!.kind !== 'chrono') {
      const cap = Math.max(before[ownDrop!.kind], storage[ownDrop!.kind]);
      expect(after[ownDrop!.kind]).toBe(Math.min(cap, before[ownDrop!.kind] + ownDrop!.amount));
    }
  });

  it('expires unclaimed Sky-Drops after their lifetime', () => {
    const sim = createSim(createSkirmishSetup(7));
    for (let t = 0; t < FIRST_SKY_DROP_TICK; t += 1) sim.step([]);
    const firstId = sim.world.skyDrops[0]!.id;
    for (let t = 0; t < SKY_DROP_LIFETIME_TICKS; t += 1) sim.step([]);
    expect(sim.world.skyDrops.some((d) => d.id === firstId)).toBe(false);
  });

  it('tracks War Order progress, auto-grants rewards, and issues the next order', () => {
    const sim = createSim(createSkirmishSetup(11));
    // Place a War Hall and a Stone Vault so storage has plenty of headroom for the reward.
    sim.step([
      {
        player: 0,
        seq: 1,
        command: {
          type: 'placeStructure',
          structureType: 'warHall',
          tile: { tx: 20, ty: 13 },
          facing: 0,
        },
      },
      {
        player: 0,
        seq: 2,
        command: {
          type: 'placeStructure',
          structureType: 'stoneVault',
          tile: { tx: 16, ty: 13 },
          facing: 0,
        },
      },
    ]);
    for (let t = 0; t < 260; t += 1) sim.step([]);
    // Train 2 Kindling squads to finish the initial trainSquads War Order (target: 2).
    const beforeSkystone = sim.world.players[0]!.resources.skystone;
    sim.step([
      { player: 0, seq: 3, command: { type: 'trainSquad', unitType: 'kindling' } },
      { player: 0, seq: 4, command: { type: 'trainSquad', unitType: 'kindling' } },
    ]);
    let completed = false;
    for (let t = 0; t < 250; t += 1) {
      const ev = sim.step([]);
      if (ev.some((e) => e.type === 'warOrderCompleted' && e.player === 0 && e.serial === 1)) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(sim.world.players[0]!.warOrder?.serial).toBe(2);
    expect(sim.world.players[0]!.warOrder?.kind).not.toBe('trainSquads');
    expect(sim.world.players[0]!.resources.skystone).toBeGreaterThanOrEqual(beforeSkystone + 120);
  });
});
