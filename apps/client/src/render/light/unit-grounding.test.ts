import { describe, expect, it } from 'vitest';
import { contactShadowFalloff, unitShadowSpec } from './unit-grounding.ts';

describe('UnitGrounding contact shadows and Paragon auras', () => {
  it('enforces exact 1 at center, 0 at outer radius, and monotone decay', () => {
    expect(contactShadowFalloff(0)).toBe(1);
    expect(contactShadowFalloff(1)).toBe(0);
    expect(contactShadowFalloff(1.25)).toBe(0);

    let prev = contactShadowFalloff(0);
    for (let i = 1; i <= 20; i += 1) {
      const cur = contactShadowFalloff(i / 20);
      expect(cur).toBeLessThanOrEqual(prev);
      prev = cur;
    }
  });

  it('scales shadow footprints cleanly across swarm, siege, flying, and Paragon units', () => {
    const kindling = unitShadowSpec('kindling', 'squad', false);
    const skywhale = unitShadowSpec('skywhale', 'squad', true);
    const paragon = unitShadowSpec('orrinVale', 'paragon', false);
    const colossus = unitShadowSpec('colossus', 'squad', false);

    expect(paragon.radius).toBeGreaterThan(kindling.radius);
    expect(colossus.radius).toBeGreaterThan(paragon.radius);
    expect(skywhale.radius).toBeGreaterThan(colossus.radius);
    expect(skywhale.opacity).toBeLessThan(kindling.opacity);
  });
});
