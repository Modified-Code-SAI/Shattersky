/**
 * Boss Titan Phase II/III Arena Climax Atmosphere & Vulnerable Clarity Lift.
 *
 * Pure deterministic light-state modulation — zero extra draw calls. As a live
 * Boss Titan enters Phase II (<70% HP) and Phase III (<35% HP), deepens the
 * zenith/horizon/haze mood toward the Titan's elemental signature while
 * lifting sun key contrast and emissive glow; during Staggered/Vulnerable
 * punish windows, briefly lifts crisp clarity so weak-point strikes pop.
 */
import type { BossTitanId, WorldView } from '@shattersky/protocol';
import { Color } from 'three/webgpu';
import type { LightState } from '../look.ts';

export interface BossAtmosphereTarget {
  /** Dramatic sky intensity: 0 (no boss / Phase I), 0.55 (Phase II), 1.0 (Phase III). */
  readonly drama: number;
  /** True while the Boss Titan is staggered/vulnerable for bonus weak-point damage. */
  readonly vulnerable: boolean;
  /** Elemental atmospheric storm tint hex for this Boss Titan. */
  readonly tintHex: number;
}

const BOSS_TINTS: Readonly<Record<BossTitanId, number>> = {
  verdantWarden: 0x244c38,
  solarWyrm: 0x6e2e16,
  glacialSovereign: 0x1b3b62,
  tempestLeviathan: 0x3b1f5c,
};

const _scratch = new Color();

/** Reads live Boss Titan phase & weak-point exposure on `islandId` into atmosphere targets. */
export function bossAtmosphereOf(
  world: WorldView | null,
  islandId: number | null,
): BossAtmosphereTarget {
  if (world === null || islandId === null) {
    return { drama: 0, vulnerable: false, tintHex: 0x244c38 };
  }
  const boss = world.bosses?.find((b) => b.island === islandId && !b.defeated && b.hp > 0);
  if (boss === undefined) {
    return { drama: 0, vulnerable: false, tintHex: 0x244c38 };
  }
  const drama = boss.phase >= 3 ? 1 : boss.phase === 2 ? 0.55 : 0;
  return {
    drama,
    vulnerable: boss.weakPointExposed,
    tintHex: BOSS_TINTS[boss.bossId] ?? 0x3b1f5c,
  };
}

/**
 * Applies smoothed Boss Titan Phase II/III dramatic sky shift and vulnerable
 * punish-window exposure lift directly onto `light`.
 */
export function applyBossAtmosphere(
  light: LightState,
  drama: number,
  vulnerable: number,
  time: number,
  reducedMotion: boolean,
  tint: Color,
): void {
  const d = Math.max(0, Math.min(1, drama));
  const v = Math.max(0, Math.min(1, vulnerable));
  if (d <= 0.002 && v <= 0.002) return;

  if (d > 0.002) {
    // Deepen zenith, horizon, and haze toward the Boss Titan's elemental storm tone
    // while keeping terrain silhouettes legible (capped well above pitch black).
    light.zenith.lerp(tint, d * 0.42);
    light.horizon.lerp(tint, d * 0.24);
    light.haze.lerp(tint, d * 0.22);
    light.cloudShade.lerp(tint, d * 0.34);

    // Heighten directional sun-key contrast and Aether/crystal emissive punch.
    const pulse = reducedMotion ? 0 : Math.sin(time * 2.8) * 0.05 * Math.max(0, d - 0.45);
    light.skyLight *= 1 - d * 0.16;
    light.sunIntensity *= 1 + d * 0.12 + pulse;
    light.glow += d * 0.38;
    light.hazeDensity *= 1 + d * 0.18;
    light.exposure *= 1 - d * 0.05 + pulse * 0.35;
  }

  if (v > 0.002) {
    // Crisp golden-white clarity highlight when the Boss Titan is staggered/exposed.
    _scratch.setHex(0xfff1cf);
    light.sunColour.lerp(_scratch, v * 0.22);
    light.exposure += v * 0.09;
    light.glow += v * 0.25;
  }
}
