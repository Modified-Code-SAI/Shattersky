import { describe, expect, it } from 'vitest';
import { bossAuraSpec, contactShadowFalloff, unitShadowSpec } from './unit-grounding.ts';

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

  it('escalates Boss Titan runic floor halos across Phase I, Phase II, Phase III, and Weak-Point Exposed', () => {
    const p1 = bossAuraSpec('verdantWarden', 1, false);
    const p2 = bossAuraSpec('verdantWarden', 2, false);
    const p3 = bossAuraSpec('verdantWarden', 3, false);
    const exposed = bossAuraSpec('verdantWarden', 2, true);

    expect(p2.radius).toBeGreaterThan(p1.radius);
    expect(p3.radius).toBeGreaterThan(p2.radius);
    expect(exposed.radius).toBeGreaterThan(p3.radius);
    expect(exposed.alpha).toBeGreaterThan(p3.alpha);
    expect(exposed.hex).toBe(0xfff2b8);
    expect(p3.hex).toBe(0xff5c48);
  });
});
