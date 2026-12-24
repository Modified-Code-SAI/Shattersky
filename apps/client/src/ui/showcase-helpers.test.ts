import { describe, expect, it } from 'vitest';
import {
  applyOrbitDrag,
  pedestalAuraForRank,
  prestigeBadgeForRank,
  shouldUse3dShowcase,
  showcaseAriaLabel,
  showcaseClipFor,
} from './showcase-helpers.ts';

describe('showcase-helpers', () => {
  it('gates 3D mode off for software WebGL, low quality, or WebGL failure', () => {
    expect(shouldUse3dShowcase(false, 'auto', false)).toBe(true);
    expect(shouldUse3dShowcase(false, 'high', false)).toBe(true);
    expect(shouldUse3dShowcase(false, 'medium', false)).toBe(true);
    expect(shouldUse3dShowcase(false, 'low', false)).toBe(false);
    expect(shouldUse3dShowcase(true, 'high', false)).toBe(false);
    expect(shouldUse3dShowcase(false, 'high', true)).toBe(false);
  });

  it('maps power slots to GLB clips for Orrin Vale and rig cast clips for procedural Paragons', () => {
    expect(showcaseClipFor('orrinVale', null, true)).toEqual({
      clip: 'idle',
      atMs: 0,
      loop: true,
    });
    expect(showcaseClipFor('orrinVale', 0, true).clip).toBe('boulder_hurl');
    expect(showcaseClipFor('orrinVale', 1, true).clip).toBe('ground_slam');
    expect(showcaseClipFor('orrinVale', 2, true).clip).toBe('titanform');
    // Fallback procedural rig for Orrin when GLB is unavailable
    expect(showcaseClipFor('orrinVale', 2, false).clip).toBe('cast2');
    // Procedural Paragons
    expect(showcaseClipFor('vessaKirin', 0, false).clip).toBe('cast0');
    expect(showcaseClipFor('isoldeWren', 1, false).clip).toBe('cast1');
    expect(showcaseClipFor('solMaren', 2, false).clip).toBe('cast2');
  });

  it('wraps orbit drag yaw into [-PI, PI] and tolerates non-finite input', () => {
    const yaw = applyOrbitDrag(0, 100, 0.01);
    expect(yaw).toBeCloseTo(1, 5);

    const wrapped = applyOrbitDrag(Math.PI - 0.1, 50, 0.01);
    expect(wrapped).toBeLessThan(0);
    expect(wrapped).toBeGreaterThanOrEqual(-Math.PI);

    expect(applyOrbitDrag(Number.NaN, 10)).toBeCloseTo(0.11, 5);
    expect(applyOrbitDrag(0.5, Number.POSITIVE_INFINITY)).toBeCloseTo(0.5, 5);
  });

  it('returns prestige badges only at Rank 8 and Rank 10+', () => {
    expect(prestigeBadgeForRank(1)).toBeNull();
    expect(prestigeBadgeForRank(7)).toBeNull();
    expect(prestigeBadgeForRank(8)).toEqual({ tier: 1, label: 'Gilded' });
    expect(prestigeBadgeForRank(9)).toEqual({ tier: 1, label: 'Gilded' });
    expect(prestigeBadgeForRank(10)).toEqual({ tier: 2, label: 'Starforged' });
  });

  it('scales pedestal aura halo brilliance monotonically from Rank 1 to Rank 10', () => {
    const r1 = pedestalAuraForRank(1);
    const r5 = pedestalAuraForRank(5);
    const r8 = pedestalAuraForRank(8);
    const r10 = pedestalAuraForRank(10);
    expect(r1.tier).toBe(0);
    expect(r1.haloVisible).toBe(false);
    expect(r5.tier).toBe(1);
    expect(r5.haloVisible).toBe(true);
    expect(r8.tier).toBe(2);
    expect(r10.tier).toBe(3);
    expect(r10.haloSpinSpeed).toBeGreaterThan(r8.haloSpinSpeed);
    expect(r8.haloSpinSpeed).toBeGreaterThan(r5.haloSpinSpeed);
    expect(r10.rimIntensity).toBeGreaterThan(r1.rimIntensity);
    expect(r10.inlayOpacity).toBeGreaterThan(r1.inlayOpacity);
  });

  it('formats distinct accessible labels for 3D and portrait fallback modes', () => {
    const label3d = showcaseAriaLabel('Orrin Vale', 'the Mountain', 8, 'Highmeadow Iron', '3d');
    expect(label3d).toContain('Orrin Vale, the Mountain');
    expect(label3d).toContain('Rank 8');
    expect(label3d).toContain('Highmeadow Iron');
    expect(label3d).toContain('3D');

    const labelPortrait = showcaseAriaLabel(
      'Isolde Wren',
      'the Weightless',
      10,
      'Mythic Sovereign',
      'portrait',
    );
    expect(labelPortrait).toContain('Isolde Wren, the Weightless');
    expect(labelPortrait).toContain('Studio portrait');
  });
});
