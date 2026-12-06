import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromInt } from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import { BOSS_CALLOUTS, PARAGON_CALLOUTS, bossCallout, calloutFor } from './callouts.ts';

const DATA = indexGameData(GAME_DATA);

function hearerFor(island = 1) {
  const sim = createSim(createDemoSetup(1), GAME_DATA);
  return { world: sim.world, localPlayer: 0, island, data: DATA };
}

describe('battle callouts', () => {
  it('provides landing, power, fall, and rise callouts for Vessa, Isolde, and Sol', () => {
    for (const id of ['vessaKirin', 'isoldeWren', 'solMaren'] as const) {
      const def = DATA.paragon(id);
      expect(def).toBeDefined();
      const bank = PARAGON_CALLOUTS[id];
      expect(bank).toBeDefined();
      expect(bank?.lands.length).toBeGreaterThan(0);
      expect(bank?.falls.length).toBeGreaterThan(0);
      expect(bank?.rises.length).toBeGreaterThan(0);
      for (const power of def?.powers ?? []) {
        expect(bank?.powers[power.id]?.length, `${id}.${power.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('returns speaker-attributed callouts on landing and power cast on the viewed island', () => {
    const hearer = hearerFor(1);
    const landed = calloutFor(
      {
        type: 'squadLanded',
        tick: 1,
        squad: 1,
        island: 1,
        owner: 0,
        unitType: 'vessaKirin',
        at: { x: fixedFromInt(10), y: fixedFromInt(10) },
        units: [1],
      },
      hearer,
    );
    expect(landed?.speaker).toBe('vessaKirin');
    expect(landed?.text).toContain('Vessa Kirin:');

    const cast = calloutFor(
      {
        type: 'paragonPowerUsed',
        tick: 2,
        player: 0,
        slot: 0,
        island: 1,
        unit: 1,
        paragon: 'isoldeWren',
        power: 'skyfall',
        from: { x: fixedFromInt(18), y: fixedFromInt(18) },
        at: { x: fixedFromInt(20), y: fixedFromInt(20) },
      },
      hearer,
    );
    expect(cast?.speaker).toBe('isoldeWren');
    expect(cast?.text).toContain('Isolde Wren:');

    // Off-island events stay quiet.
    const offIsland = calloutFor(
      {
        type: 'paragonPowerUsed',
        tick: 3,
        player: 0,
        slot: 0,
        island: 2,
        unit: 1,
        paragon: 'solMaren',
        power: 'dawnbreak',
        from: { x: fixedFromInt(18), y: fixedFromInt(18) },
        at: { x: fixedFromInt(20), y: fixedFromInt(20) },
      },
      hearer,
    );
    expect(offIsland).toBeNull();
  });

  it('provides intro, breach, and defeated callouts for all 4 biome bosses', () => {
    expect(Object.keys(BOSS_CALLOUTS)).toHaveLength(4);
    for (const id of Object.keys(BOSS_CALLOUTS)) {
      expect(bossCallout(id, 'intro')?.speaker).toBe('bossCommander');
      expect(bossCallout(id, 'breach')?.text.length).toBeGreaterThan(10);
      expect(bossCallout(id, 'defeated')?.text.length).toBeGreaterThan(10);
    }
  });
});
