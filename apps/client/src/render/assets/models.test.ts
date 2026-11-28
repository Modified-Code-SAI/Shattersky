import { describe, expect, it } from 'vitest';
import { QUALITY_NAMES } from '../quality.ts';
import { DETAIL, sameDetail } from './models.ts';

describe('which presets need models of their own', () => {
  it('needs no new models for the same preset', () => {
    for (const name of QUALITY_NAMES) expect(sameDetail(name, name)).toBe(true);
  });

  it('needs new models between presets that draw any model at another detail', () => {
    for (const one of QUALITY_NAMES) {
      for (const other of QUALITY_NAMES) {
        const differ = JSON.stringify(DETAIL[one]) !== JSON.stringify(DETAIL[other]);
        expect(sameDetail(one, other)).toBe(!differ);
      }
    }
    expect(sameDetail('high', 'ultra')).toBe(false);
  });
});
