/**
 * Quality presets: how much the renderer does on a given machine.
 *
 * The four names match the table in the design's technical plan. Everything
 * that costs frame time reads its number from here, so a new effect gets a
 * line in this table and nowhere else decides how heavy it is.
 */

export type QualityName = 'ultra' | 'high' | 'medium' | 'low';

export const QUALITY_NAMES: readonly QualityName[] = ['ultra', 'high', 'medium', 'low'];

/** How edges are smoothed. `temporal` is the best and needs the most. */
export type AntiAliasing = 'temporal' | 'smaa' | 'fxaa' | 'none';

export interface QualitySettings {
  readonly name: QualityName;
  /** The most screen pixels drawn per CSS pixel. */
  readonly maxPixelRatio: number;
  /** The 3D scene is drawn at this share of the output size, then scaled up. */
  readonly renderScale: number;
  /** How many shadow maps the sun uses, near to far. 0 turns sun shadows off. */
  readonly shadowCascades: number;
  /** Width of each shadow map in pixels. */
  readonly shadowMapSize: number;
  /** Soft darkening where surfaces meet. */
  readonly ambientOcclusion: boolean;
  /** Share of the screen size the ambient occlusion is worked out at. */
  readonly ambientOcclusionScale: number;
  /** The glow around bright things. */
  readonly bloom: boolean;
  readonly antiAliasing: AntiAliasing;
  /** Size of one face of the sky's reflection map. */
  readonly environmentSize: number;
  /** Tufts of grass planted on each tile of meadow. 0 leaves the ground bare of blades. */
  readonly grassDensity: number;
  /** The camera distance, in tiles, by which the grass has thinned to a third. */
  readonly grassDistance: number;
  /** How many times the cloud sea's billows are refined for depth. 0 draws them flat. */
  readonly cloudDepthSteps: number;
  /** The most particles alive at once. */
  readonly maxParticles: number;
  /** The most pieces of rubble simulated at once. */
  readonly maxDebris: number;
  /**
   * How finely the neighbouring islands and islets in the distance are cut.
   * `none` leaves them out. See sky/backdrop-shape.ts.
   */
  readonly farView: 'full' | 'reduced' | 'none';
  /** Texture sharpness at grazing angles. */
  readonly anisotropy: number;
  /**
   * How far the painterly brush reaches, as a share of the picture's height.
   * 0 leaves the brush out. See post/painterly.ts.
   */
  readonly brush: number;
}

export const QUALITY: Readonly<Record<QualityName, QualitySettings>> = {
  ultra: {
    name: 'ultra',
    maxPixelRatio: 2,
    renderScale: 1,
    shadowCascades: 4,
    shadowMapSize: 2048,
    ambientOcclusion: true,
    ambientOcclusionScale: 1,
    bloom: true,
    antiAliasing: 'smaa',
    environmentSize: 256,
    grassDensity: 22,
    grassDistance: 130,
    cloudDepthSteps: 2,
    maxParticles: 24_000,
    maxDebris: 600,
    farView: 'full',
    anisotropy: 16,
    brush: 0.0038,
  },
  high: {
    name: 'high',
    maxPixelRatio: 1.5,
    renderScale: 1,
    shadowCascades: 3,
    shadowMapSize: 2048,
    ambientOcclusion: true,
    ambientOcclusionScale: 0.5,
    bloom: true,
    antiAliasing: 'smaa',
    environmentSize: 256,
    grassDensity: 15,
    grassDistance: 110,
    cloudDepthSteps: 1,
    maxParticles: 16_000,
    maxDebris: 400,
    farView: 'full',
    anisotropy: 8,
    brush: 0.0038,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1,
    renderScale: 1,
    shadowCascades: 2,
    shadowMapSize: 1536,
    ambientOcclusion: false,
    ambientOcclusionScale: 0.5,
    bloom: true,
    antiAliasing: 'fxaa',
    environmentSize: 128,
    grassDensity: 8,
    grassDistance: 90,
    cloudDepthSteps: 1,
    maxParticles: 8_000,
    maxDebris: 200,
    farView: 'reduced',
    anisotropy: 4,
    brush: 0.0034,
  },
  low: {
    name: 'low',
    maxPixelRatio: 1,
    renderScale: 0.75,
    shadowCascades: 1,
    shadowMapSize: 1024,
    ambientOcclusion: false,
    ambientOcclusionScale: 0.5,
    bloom: false,
    antiAliasing: 'fxaa',
    environmentSize: 64,
    grassDensity: 0,
    grassDistance: 60,
    cloudDepthSteps: 0,
    maxParticles: 3_000,
    maxDebris: 80,
    farView: 'reduced',
    anisotropy: 2,
    brush: 0,
  },
};

/**
 * What a machine with no graphics card draws when it is left to choose for
 * itself: the Low preset with still less. The canvas holds a quarter of the
 * page's pixels and is stretched to fit, the scene is worked out smaller
 * again, nothing casts a shadow, edges are left unsmoothed and the islands in
 * the distance are left out.
 *
 * Drawing on the processor is some twenty times slower than on the weakest
 * graphics card, and its cost goes by the number of pixels, hardly at all by
 * the number of triangles. Nobody plays the game that way. The build server
 * does: it has no graphics card, and its browser tests play whole raids. This
 * keeps them quick. A preset that was asked for by name is always drawn
 * exactly as the table above says, on any machine.
 */
export const SOFTWARE_QUALITY: QualitySettings = {
  ...QUALITY.low,
  maxPixelRatio: 0.35,
  renderScale: 0.5,
  shadowCascades: 0,
  antiAliasing: 'none',
  farView: 'none',
};

export function isQualityName(value: unknown): value is QualityName {
  return typeof value === 'string' && (QUALITY_NAMES as readonly string[]).includes(value);
}

/** What the renderer learned about the machine when it started. */
export interface MachineHints {
  /** True when drawing with WebGPU, false on the WebGL 2 fallback. */
  readonly webgpu: boolean;
  /** True when the graphics are worked out on the processor, with no graphics card. */
  readonly software: boolean;
  /** True when the graphics card names itself as one of the strong ones. See `isStrongCard`. */
  readonly strong: boolean;
}

/**
 * The names of graphics cards that can be trusted with the finest of
 * everything: NVIDIA's RTX cards (and the three families they come from),
 * AMD's larger RX 6000s and later, Intel's larger Arc cards, and Apple's Pro,
 * Max and Ultra chips. The list is short on purpose. A card it leaves out
 * loses nothing but a head start.
 */
const STRONG_CARD =
  /\bRTX\s?A?\d{4}|\b(ampere|lovelace|blackwell)\b|\bRX\s?[6-9][6-9]\d{2}|\bArc\S*\s\(?(A7|B5|B7)\d{2}|\bApple M\d+ (Pro|Max|Ultra)\b/i;

/**
 * Whether a graphics card, going by the name the browser gives for it, is
 * strong enough to start on the top preset.
 *
 * It matters because the models are chosen when the game starts, at the
 * detail the starting preset calls for, and catch up with a later preset
 * only when the next island is shown. A strong card that started on High
 * would climb to Ultra within seconds and then draw Ultra's picture with
 * High's lighter models until then.
 */
export function isStrongCard(name: string): boolean {
  return STRONG_CARD.test(name);
}

/**
 * The preset to start on before any frame has been timed. A strong graphics
 * card starts on Ultra and any other WebGPU machine on High. The WebGL 2
 * fallback starts on Medium, and a machine with no graphics card at all
 * starts on Low. From there the governor moves it by how fast frames come.
 */
export function startingQuality(hints: MachineHints): QualityName {
  if (hints.software) return 'low';
  if (!hints.webgpu) return 'medium';
  return hints.strong ? 'ultra' : 'high';
}

/**
 * The settings a preset stands for on this machine. `auto` says the stage is
 * choosing for itself, which is the only time a machine with no graphics card
 * gets less than the preset's own settings.
 */
export function settingsFor(
  name: QualityName,
  auto: boolean,
  hints: MachineHints,
): QualitySettings {
  return auto && hints.software && name === 'low' ? SOFTWARE_QUALITY : QUALITY[name];
}

/** Adaptive 3D render-scale bounds (`0.65..1.0`); HTML UI always stays at native DPI. */
export const ADAPTIVE_RENDER_SCALE_MIN = 0.65;
export const ADAPTIVE_RENDER_SCALE_MAX = 1.0;

/** Clamps a 3D render scale into the adaptive `[0.65, 1.0]` band. */
export function clampAdaptiveRenderScale(scale: number): number {
  if (!Number.isFinite(scale)) return ADAPTIVE_RENDER_SCALE_MAX;
  return Math.min(ADAPTIVE_RENDER_SCALE_MAX, Math.max(ADAPTIVE_RENDER_SCALE_MIN, scale));
}

/**
 * Watches frame times and says when the preset should move down or up.
 *
 * It is refresh-rate-aware: a 60 Hz display hitting steady 16.7 ms frames with
 * low CPU work time can step up, and a 30 Hz battery-capped display running
 * smoothly at ~33.3 ms with low CPU work time is not falsely downgraded.
 *
 * Alongside discrete quality preset switches, it smoothly modulates an
 * adaptive 3D render scale (`0.65..1.0`) so heavy combat bursts cushion frame
 * times immediately while HTML UI stays sharp at native DPI.
 *
 * It only acts on steady evidence: about three seconds of slow frames to step
 * down, and a long run of fast ones to step back up. After stepping down it
 * will not step up past where it struggled, so it cannot flip back and forth.
 */
export class QualityGovernor {
  /** Frames slower than this many milliseconds on average (at 60 Hz+) ask for less. */
  static readonly SLOW_MS = 22;
  /** Frames slower than this begin trimming adaptive 3D render scale before dropping presets. */
  static readonly SCALE_TRIM_MS = 18.8;
  /** Frames at or below this on average (with headroom in workMs) leave room for more. */
  static readonly FAST_MS = 17.5;
  /** CPU work per frame below this shows real headroom when vsync-capped at 60 Hz. */
  static readonly HEADROOM_WORK_MS = 8;
  static readonly MIN_RENDER_SCALE = ADAPTIVE_RENDER_SCALE_MIN;
  static readonly MAX_RENDER_SCALE = ADAPTIVE_RENDER_SCALE_MAX;

  #average = 16.67;
  #workAverage = 4;
  #slowFor = 0;
  #fastFor = 0;
  #ceiling = 0;
  #renderScale = ADAPTIVE_RENDER_SCALE_MAX;

  /** Current smoothed adaptive 3D render-scale factor in `[0.65, 1.0]`. */
  get renderScale(): number {
    return this.#renderScale;
  }

  /** Resets the adaptive 3D render-scale factor (clamped to `[0.65, 1.0]`). */
  resetRenderScale(scale = ADAPTIVE_RENDER_SCALE_MAX): void {
    this.#renderScale = clampAdaptiveRenderScale(scale);
  }

  /**
   * Call once per frame with the time since the last frame, the preset in use,
   * and optionally the stage's own CPU work time in milliseconds.
   * Returns the preset to switch to, or null to stay.
   */
  update(frameMs: number, current: QualityName, workMs?: number): QualityName | null {
    // A stall such as a hidden tab says nothing about the machine.
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return null;
    this.#average += (frameMs - this.#average) * 0.05;
    if (workMs !== undefined && Number.isFinite(workMs)) {
      this.#workAverage += (workMs - this.#workAverage) * 0.08;
    }
    const seconds = frameMs / 1000;
    // Detect a smooth 30 Hz vsync cap (~33.3 ms intervals with low CPU work) so battery mode
    // is not mistakenly treated as GPU overload — including while #average ramps from 16.67 ms.
    const cappedAt30Hz =
      workMs !== undefined &&
      this.#workAverage < QualityGovernor.HEADROOM_WORK_MS &&
      ((this.#average >= 30 && this.#average <= 36) || (frameMs >= 30 && frameMs <= 36));
    const isSlow = !cappedAt30Hz && this.#average > QualityGovernor.SLOW_MS;
    const hasHeadroom =
      workMs === undefined
        ? this.#average < 9
        : this.#workAverage < QualityGovernor.HEADROOM_WORK_MS;
    const isFast = this.#average <= QualityGovernor.FAST_MS && hasHeadroom;

    // Smoothly adjust 3D render scale within [0.65, 1.0] to absorb combat spikes cleanly.
    if (!cappedAt30Hz && this.#average > QualityGovernor.SCALE_TRIM_MS) {
      const pressure = Math.min(1, (this.#average - QualityGovernor.SCALE_TRIM_MS) / 10);
      const drop = seconds * (0.055 + pressure * 0.145);
      this.#renderScale = Math.max(ADAPTIVE_RENDER_SCALE_MIN, this.#renderScale - drop);
    } else if (isFast || cappedAt30Hz || (this.#average <= 16.0 && workMs === undefined)) {
      const recover = seconds * 0.05;
      this.#renderScale = Math.min(ADAPTIVE_RENDER_SCALE_MAX, this.#renderScale + recover);
    }

    this.#slowFor = isSlow ? this.#slowFor + seconds : 0;
    this.#fastFor = isFast ? this.#fastFor + seconds : 0;

    const index = QUALITY_NAMES.indexOf(current);
    if (this.#slowFor > 3 && index < QUALITY_NAMES.length - 1) {
      this.#slowFor = 0;
      this.#fastFor = 0;
      this.#ceiling = index + 1;
      this.#average = 16.67;
      this.#renderScale = clampAdaptiveRenderScale(Math.max(0.85, this.#renderScale + 0.15));
      return QUALITY_NAMES[index + 1] ?? null;
    }
    if (this.#fastFor > 20 && index > this.#ceiling) {
      this.#fastFor = 0;
      this.#average = 16.67;
      return QUALITY_NAMES[index - 1] ?? null;
    }
    return null;
  }
}
