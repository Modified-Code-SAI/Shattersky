/**
 * Pure logic helpers for the Interactive 3D Hero Showcase (`ParagonShowcase.tsx`).
 * Kept DOM-free so Vitest can verify fallback gating, clip mapping, orbit drag math,
 * prestige badge thresholds, and accessibility labels in Node.
 */
import type { ParagonId } from '../game/paragons.ts';
import type { QualityName } from '../game/stage.ts';
import type { PrestigeTier } from '../render/entities/rig.ts';

export type ShowcaseSlot = 0 | 1 | 2;

export interface ShowcasePoseSpec {
  readonly clip: string;
  readonly atMs: number;
  readonly loop: boolean;
}

export interface PrestigeBadge {
  readonly tier: Exclude<PrestigeTier, 0>;
  readonly label: string;
}

export interface PedestalAuraSpec {
  /** Escalating visual mastery tier: 0 = Initiate, 1 = Veteran (5+), 2 = Gilded (8+), 3 = Starforged (10). */
  readonly tier: 0 | 1 | 2 | 3;
  readonly haloVisible: boolean;
  readonly haloColor: string | null;
  readonly haloSpinSpeed: number;
  readonly rimIntensity: number;
  readonly inlayOpacity: number;
}

const ORRIN_GLB_CLIPS: Readonly<Record<ShowcaseSlot, ShowcasePoseSpec>> = {
  0: { clip: 'boulder_hurl', atMs: 900, loop: false },
  1: { clip: 'ground_slam', atMs: 700, loop: false },
  2: { clip: 'titanform', atMs: 950, loop: false },
};

const RIG_CAST_CLIPS: Readonly<Record<ShowcaseSlot, ShowcasePoseSpec>> = {
  0: { clip: 'cast0', atMs: 320, loop: false },
  1: { clip: 'cast1', atMs: 460, loop: false },
  2: { clip: 'cast2', atMs: 560, loop: false },
};

const DEFAULT_ORBIT_SENSITIVITY = 0.011;
const TWO_PI = Math.PI * 2;

/**
 * True when the Hero Showcase should boot a live 3D pedestal instead of the
 * automatic `.webp` studio portrait fallback. Software WebGL (e.g. SwiftShader),
 * `low` graphics quality, or any prior WebGL error cleanly select the `.webp` mode.
 */
export function shouldUse3dShowcase(
  software: boolean,
  quality: QualityName,
  webglFailed: boolean,
): boolean {
  if (software || webglFailed) return false;
  return quality !== 'low';
}

/**
 * Maps active Paragon + hovered/focused power slot (0..2, or null for idle)
 * to the exact animation clip name and preview timestamp.
 */
export function showcaseClipFor(
  paragon: ParagonId,
  slot: ShowcaseSlot | null,
  isGlb: boolean,
): ShowcasePoseSpec {
  if (slot === null) {
    return { clip: 'idle', atMs: 0, loop: true };
  }
  if (paragon === 'orrinVale' && isGlb) {
    return ORRIN_GLB_CLIPS[slot];
  }
  return RIG_CAST_CLIPS[slot];
}

/**
 * Applies horizontal pointer drag to turntable yaw and wraps cleanly into `[-PI, PI]`.
 */
export function applyOrbitDrag(
  currentYaw: number,
  deltaX: number,
  sensitivity: number = DEFAULT_ORBIT_SENSITIVITY,
): number {
  const safeYaw = Number.isFinite(currentYaw) ? currentYaw : 0;
  const safeDelta = Number.isFinite(deltaX) ? deltaX : 0;
  let next = (safeYaw + safeDelta * sensitivity) % TWO_PI;
  if (next > Math.PI) next -= TWO_PI;
  if (next < -Math.PI) next += TWO_PI;
  return next;
}

/**
 * Prestige mastery flourish label for Rank 8 (Gilded Crest) and Rank 10 (Starforged Aura).
 */
export function prestigeBadgeForRank(rank: number): PrestigeBadge | null {
  if (rank >= 10) return { tier: 2, label: 'Starforged' };
  if (rank >= 8) return { tier: 1, label: 'Gilded' };
  return null;
}

/**
 * Dynamic pedestal halo, plinth inlay glow, and rim-light brilliance scaling by Paragon Mastery Rank.
 */
export function pedestalAuraForRank(rank: number): PedestalAuraSpec {
  if (rank >= 10) {
    return {
      tier: 3,
      haloVisible: true,
      haloColor: '#e8b4ff',
      haloSpinSpeed: 0.85,
      rimIntensity: 2.9,
      inlayOpacity: 0.46,
    };
  }
  if (rank >= 8) {
    return {
      tier: 2,
      haloVisible: true,
      haloColor: '#f4cd78',
      haloSpinSpeed: 0.55,
      rimIntensity: 2.6,
      inlayOpacity: 0.36,
    };
  }
  if (rank >= 5) {
    return {
      tier: 1,
      haloVisible: true,
      haloColor: '#7dd3fc',
      haloSpinSpeed: 0.35,
      rimIntensity: 2.4,
      inlayOpacity: 0.28,
    };
  }
  return {
    tier: 0,
    haloVisible: false,
    haloColor: null,
    haloSpinSpeed: 0,
    rimIntensity: 2.3,
    inlayOpacity: 0.22,
  };
}

/**
 * Accessible label for the Hero Showcase stage across both 3D and `.webp` modes.
 */
export function showcaseAriaLabel(
  name: string,
  title: string,
  rank: number,
  skinName: string,
  mode: '3d' | 'portrait',
): string {
  const view = mode === '3d' ? 'Interactive 3D showcase' : 'Studio portrait showcase';
  return `${view}: ${name}, ${title}, Mastery Rank ${rank}, wearing ${skinName}`;
}
