import { describe, expect, it } from 'vitest';
import { loudnessOf, peakOf } from './dsp.ts';
import { buildNote, INSTRUMENTS, nearestBase, type SampledVoice } from './instruments.ts';
import { buildSound, rateFor, SOUND_NAMES, SOUNDS, warmOrder } from './sounds.ts';

const RATE = 44100;

describe('the sound effects', () => {
  it.each(SOUND_NAMES)('%s can be built, is heard, and is not too loud', (name) => {
    const data = buildSound(name, RATE);
    expect(data.every((sample) => Number.isFinite(sample))).toBe(true);
    // Just under full at its loudest, so nothing crackles.
    expect(peakOf(data)).toBeLessThanOrEqual(0.93);
    expect(peakOf(data)).toBeGreaterThan(0.5);
    expect(loudnessOf(data)).toBeGreaterThan(0.03);
    // Short enough to belong to a moment of play, and it ends in silence, not with a click.
    expect(data.length / RATE).toBeLessThanOrEqual(4.1);
    expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.01);
    // It does not sit off-centre, which a speaker would feel as a thud at each end.
    const mean = data.reduce((sum, sample) => sum + sample, 0) / data.length;
    expect(Math.abs(mean)).toBeLessThan(0.02);
  });

  it('comes out the same every time it is built', () => {
    expect(buildSound('explosion', RATE)).toEqual(buildSound('explosion', RATE));
    expect(buildSound('coneShard', RATE)).toEqual(buildSound('coneShard', RATE));
  });

  it('gives every sound a level, a gap and a wander that make sense', () => {
    for (const name of SOUND_NAMES) {
      const def = SOUNDS[name];
      expect(def.level, name).toBeGreaterThan(0);
      expect(def.level, name).toBeLessThanOrEqual(1);
      expect(def.gap, name).toBeGreaterThan(0);
      expect(def.vary, name).toBeLessThan(0.2);
    }
  });

  it('builds every sound ahead of time: celebratory bells at full rate, mellow horns at half rate', () => {
    const order = warmOrder();
    expect([...order].sort()).toEqual([...SOUND_NAMES].sort());
    expect(order.indexOf('uiClick')).toBeLessThan(order.indexOf('ascended'));
    // Crisp celebratory bells and chimes stay at full sample rate for sparkle.
    for (const chime of [
      'complete',
      'ascended',
      'bossIntro',
      'sigil1',
      'sigil2',
      'sigil3',
      'victory',
    ] as const) {
      expect(rateFor(chime, 48000), chime).toBe(48000);
    }
    // Mellow low horns still build at half rate and preserve duration.
    expect(rateFor('hornScouted', 48000)).toBe(24000);
    expect(rateFor('hitStone', 48000)).toBe(48000);
    const full = buildSound('hornScouted', 48000).length / 48000;
    const half = buildSound('hornScouted', 24000).length / 24000;
    expect(half).toBeCloseTo(full, 2);
  });

  it('escalates sigil stingers cleanly from 1 to 2 to 3', () => {
    const s1 = buildSound('sigil1', 22050);
    const s2 = buildSound('sigil2', 22050);
    const s3 = buildSound('sigil3', 22050);
    expect(s1.length).toBeLessThan(s2.length);
    expect(s2.length).toBeLessThan(s3.length);
    expect(SOUNDS.sigil1.level).toBeLessThan(SOUNDS.sigil2.level);
    expect(SOUNDS.sigil2.level).toBeLessThan(SOUNDS.sigil3.level);
  });

  it('builds subtly distinct deterministic micro-variants for frequent combat hits and shots', () => {
    for (const name of ['hitUnit', 'hitStone', 'shotBolt', 'death'] as const) {
      const v0 = buildSound(name, 22050, 0);
      const v1 = buildSound(name, 22050, 1);
      const v2 = buildSound(name, 22050, 2);
      expect(v0).toEqual(buildSound(name, 22050, 0));
      expect(v0).not.toEqual(v1);
      expect(v1).not.toEqual(v2);
      expect(peakOf(v1)).toBeGreaterThan(0.5);
      expect(peakOf(v2)).toBeGreaterThan(0.5);
    }
  });

  it('keeps the interface quieter than the battle', () => {
    expect(SOUNDS.uiClick.level).toBeLessThan(SOUNDS.hitStone.level);
    expect(SOUNDS.hitStone.level).toBeLessThan(SOUNDS.explosion.level);
  });
});

describe('the instruments', () => {
  const voices = Object.keys(INSTRUMENTS) as SampledVoice[];

  it.each(voices)('%s can be built at every note it is kept at', (voice) => {
    for (const base of INSTRUMENTS[voice].bases) {
      const data = buildNote(voice, RATE, base);
      expect(data.every((sample) => Number.isFinite(sample))).toBe(true);
      expect(peakOf(data)).toBeLessThanOrEqual(0.91);
      expect(loudnessOf(data)).toBeGreaterThan(0.02);
      const mean = data.reduce((sum, sample) => sum + sample, 0) / data.length;
      expect(Math.abs(mean)).toBeLessThan(0.02);
    }
  });

  it('keeps at least 6 base notes for cello, brass, choir, and chime to avoid formant distortion', () => {
    expect(INSTRUMENTS.cello.bases.length).toBeGreaterThanOrEqual(6);
    expect(INSTRUMENTS.brass.bases.length).toBeGreaterThanOrEqual(6);
    expect(INSTRUMENTS.choir.bases.length).toBeGreaterThanOrEqual(6);
    expect(INSTRUMENTS.chime.bases.length).toBeGreaterThanOrEqual(6);
  });

  it('plays a note from the nearest one it has', () => {
    expect(nearestBase([33, 40, 47], 41)).toBe(40);
    expect(nearestBase([33, 40, 47], 20)).toBe(33);
    expect(nearestBase([0], 60)).toBe(0);
  });
});
