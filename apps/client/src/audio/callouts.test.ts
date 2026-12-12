import { describe, expect, it } from 'vitest';
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromInt } from '@shattersky/protocol';
import { createDemoSetup, createSim } from '@shattersky/sim';
import {
  BOSS_CALLOUTS,
  PARAGON_CALLOUTS,
  bossCallout,
  calloutFor,
  heraldMotifFor,
  type CalloutSpeaker,
} from './callouts.ts';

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

  it('gives every Paragon and Boss Commander a multi-note formant-enriched herald motif', () => {
    for (const speaker of ['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const) {
      const motif = heraldMotifFor({ speaker, pitchHz: 440 });
      expect(motif.notes.length, speaker).toBeGreaterThanOrEqual(3);
      expect(motif.formants, speaker).toBeDefined();
      const [f1, f2] = motif.formants!;
      expect(f1).toBeGreaterThan(200);
      expect(f2).toBeGreaterThan(f1);
    }
    for (const bossId of Object.keys(BOSS_CALLOUTS)) {
      const motif = heraldMotifFor({ speaker: 'bossCommander', pitchHz: 146.83, bossId });
      expect(motif.notes.length, bossId).toBeGreaterThanOrEqual(4);
      expect(motif.formants, bossId).toBeDefined();
      const [f1, f2] = motif.formants!;
      expect(f1).toBeGreaterThan(200);
      expect(f2).toBeGreaterThan(f1);
    }
  });

  it('falls back cleanly when pitchHz is NaN or non-finite on unknown boss callouts', () => {
    for (const badPitch of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const motif = heraldMotifFor({ speaker: 'bossCommander', pitchHz: badPitch });
      expect(motif.notes.length).toBeGreaterThanOrEqual(3);
      for (const note of motif.notes) {
        expect(Number.isFinite(note.hz)).toBe(true);
        expect(note.hz).toBeGreaterThanOrEqual(40);
      }
      expect(motif.notes[0]!.hz).toBeCloseTo(146.83, 2);
    }
  });

  it('falls back cleanly for prototype keys and unknown speakers in heraldMotifFor', () => {
    const badSpeakers = [
      'constructor',
      '__proto__',
      'toString',
      'valueOf',
      'hasOwnProperty',
      'unknownId',
      '',
    ];
    for (const speaker of badSpeakers) {
      const motif = heraldMotifFor({ speaker: speaker as CalloutSpeaker, pitchHz: 220 });
      expect(motif.notes.length, speaker).toBeGreaterThanOrEqual(3);
      expect(Number.isFinite(motif.filterHz), speaker).toBe(true);
      for (const note of motif.notes) {
        expect(Number.isFinite(note.hz), speaker).toBe(true);
        expect(note.hz, speaker).toBeGreaterThanOrEqual(40);
      }
      expect(motif.notes[0]?.hz, speaker).toBeCloseTo(220, 2);

      const clampedHigh = heraldMotifFor({ speaker: speaker as CalloutSpeaker, pitchHz: 1e9 });
      expect(clampedHigh.notes[0]?.hz, `${speaker}-high`).toBeCloseTo(440, 2);

      const clampedLow = heraldMotifFor({ speaker: speaker as CalloutSpeaker, pitchHz: 10 });
      expect(clampedLow.notes[0]?.hz, `${speaker}-low`).toBeCloseTo(80, 2);
    }
  });

  it('returns null for prototype keys and invalid bossId or moment in bossCallout', () => {
    const badKeys = [
      'constructor',
      '__proto__',
      'toString',
      'valueOf',
      'hasOwnProperty',
      'unknownId',
      '',
    ];
    for (const badBoss of badKeys) {
      expect(bossCallout(badBoss, 'intro'), `boss:${badBoss}`).toBeNull();
      expect(bossCallout(badBoss, 'breach'), `boss:${badBoss}`).toBeNull();
      expect(bossCallout(badBoss, 'defeated'), `boss:${badBoss}`).toBeNull();
    }
    for (const badMoment of [...badKeys, 'commander']) {
      expect(bossCallout('highmeadowBoss', badMoment as 'intro'), `moment:${badMoment}`).toBeNull();
    }
  });
});
