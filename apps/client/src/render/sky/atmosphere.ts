/**
 * The air: the sun's direction and colour, the colours of the sky, and the
 * haze that fades distant things. One copy of these numbers lives on the
 * graphics card and every shader that needs the sky reads the same ones, so
 * the dome, the fog, the clouds, the water and the reflections always agree.
 */
import { clamp, dot, float, max, mix, normalize, pow, smoothstep, uniform } from 'three/tsl';
import { Color, Vector3, type Node } from 'three/webgpu';
import type { LightState } from '../look.ts';

export type Vec3Node = Node<'vec3'>;
export type FloatNode = Node<'float'>;

/** The air is at its thinnest from this height up, in tiles. */
const THIN_AIR_ABOVE = 8;
/** And at its thickest from this depth down. */
const THICK_AIR_BELOW = -60;

/**
 * The shader's smoothstep, for a number known in advance: 0 at `from`, 1 at
 * `to`, easing in and out between them. `from` may be the larger of the two.
 */
export function smoothStep(from: number, to: number, x: number): number {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}

export class Atmosphere {
  /** Points from the scene toward the sun. */
  readonly sunDirection = uniform(new Vector3(0.5, 0.7, 0.5));
  readonly sunColour = uniform(new Color(1, 1, 1));
  readonly sunIntensity = uniform(4);
  readonly zenith = uniform(new Color(0.1, 0.3, 0.8));
  readonly horizon = uniform(new Color(0.6, 0.8, 1));
  readonly abyss = uniform(new Color(0.2, 0.4, 0.8));
  readonly haze = uniform(new Color(0.6, 0.8, 1));
  readonly hazeDensity = uniform(0.004);
  readonly cloudLight = uniform(new Color(1, 1, 1));
  readonly cloudShade = uniform(new Color(0.5, 0.6, 0.8));
  readonly skyLight = uniform(1);
  readonly glow = uniform(1);
  /** Seconds since the stage started, for wind, drift and ripples. */
  readonly time = uniform(0);
  /** The way the wind blows over the ground, as (x, z), and its strength. */
  readonly wind = uniform(new Vector3(0.8, 0.6, 1));
  /**
   * Comfort fog/darkness relief (`0..1`, default `0`). Higher values thin distant
   * atmospheric haze and gently lift dusk/storm sky darkness for readability.
   */
  readonly fogRelief = uniform(0);

  /** Clamps and applies the comfort fog/darkness relief level (`0..1`). */
  setFogRelief(level: number): void {
    this.fogRelief.value = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  }

  /** Copies one moment's light onto the graphics card. */
  apply(light: LightState): void {
    this.sunDirection.value.copy(light.sunDirection);
    this.sunColour.value.copy(light.sunColour);
    this.sunIntensity.value = light.sunIntensity;
    this.zenith.value.copy(light.zenith);
    this.horizon.value.copy(light.horizon);
    this.abyss.value.copy(light.abyss);
    this.haze.value.copy(light.haze);
    this.hazeDensity.value = light.hazeDensity;
    this.cloudLight.value.copy(light.cloudLight);
    this.cloudShade.value.copy(light.cloudShade);
    this.skyLight.value = light.skyLight;
    this.glow.value = light.glow;
  }

  /** Direct sunlight as a colour with its strength folded in. */
  get sunLight(): Vec3Node {
    return this.sunColour.rgb.mul(this.sunIntensity);
  }

  /**
   * The colour of the sky in one direction.
   *
   * Overhead it is the deep zenith colour, paling to the horizon colour at eye
   * level. Below eye level it sinks into the abyss colour: an island in the
   * sky has sky under it too. Around the sun the air glows.
   */
  sky(direction: Vec3Node, options: { sunDisc: boolean }): Vec3Node {
    const d = normalize(direction);
    const height = d.y;
    const relief = clamp(this.fogRelief, 0, 1);
    const effectiveSkyLight = mix(this.skyLight, max(this.skyLight, float(0.96)), relief.mul(0.6));
    // 1 at eye level, falling quickly to 0 overhead.
    const towardHorizon = pow(max(clamp(height, 0, 1).oneMinus(), 1e-5), 3.2);
    const upper = mix(this.zenith.rgb, this.horizon.rgb, towardHorizon);
    const lower = mix(this.horizon.rgb, this.abyss.rgb, smoothstep(0, 0.5, height.negate()));
    const base = mix(lower, upper, smoothstep(-0.02, 0.02, height)).mul(effectiveSkyLight);

    const facingSun = max(dot(d, this.sunDirection), 1e-5);
    // A wide soft glow and a tighter bright one around the sun.
    const halo = pow(max(facingSun, 1e-5), 6)
      .mul(0.06)
      .add(pow(max(facingSun, 1e-5), 90).mul(0.28));
    let colour = base.add(this.sunLight.mul(halo).mul(0.3));
    if (options.sunDisc) {
      // The sun itself: a small disc far brighter than white, so it blooms.
      const disc = smoothstep(0.99984, 0.99994, dot(d, this.sunDirection));
      colour = colour.add(this.sunLight.mul(disc).mul(14));
    }
    return colour;
  }

  /**
   * How much of the haze has gathered over a distance, from 0 (clear) to 1.
   * Low air is thicker than high air, so the depths below the island fade
   * first and tall things stay crisp.
   */
  hazeAmount(distance: FloatNode, worldHeight: FloatNode | number): FloatNode {
    // A height known in advance is worked out here, not on the graphics card.
    // Firefox refuses a WebGPU shader that asks for the smoothstep of three
    // plain numbers, and then does not draw the thing at all.
    const lowAir =
      typeof worldHeight === 'number'
        ? float(smoothStep(THIN_AIR_ABOVE, THICK_AIR_BELOW, worldHeight))
        : smoothstep(THIN_AIR_ABOVE, THICK_AIR_BELOW, worldHeight);
    const thickness = float(1).add(lowAir.mul(1.6));
    const relief = clamp(this.fogRelief, 0, 1);
    const density = this.hazeDensity.mul(float(1).sub(relief.mul(0.78)));
    return distance.mul(density).mul(thickness).negate().exp().oneMinus();
  }

  /** The colour haze takes in one direction: the sky behind it, a little whitened. */
  hazeColour(direction: Vec3Node): Vec3Node {
    const relief = clamp(this.fogRelief, 0, 1);
    const effectiveSkyLight = mix(this.skyLight, max(this.skyLight, float(0.96)), relief.mul(0.6));
    return mix(this.sky(direction, { sunDisc: false }), this.haze.rgb.mul(effectiveSkyLight), 0.55);
  }
}

/**
 * Eases dim sun/sky lighting in-place for comfort Fog/Darkness Relief (`0..1`),
 * lifting low dusk or Stormpeak lighting without blowing out sunlit daytime scenes.
 */
export function relieveLight(light: LightState, fogRelief: number): void {
  const relief = Number.isFinite(fogRelief) ? Math.min(1, Math.max(0, fogRelief)) : 0;
  if (relief <= 0) return;
  const skyTarget = Math.max(light.skyLight, 0.96);
  const sunTarget = Math.max(light.sunIntensity, 3.4);
  const darkness = Math.max(0, 1 - light.skyLight);
  light.skyLight += (skyTarget - light.skyLight) * relief * 0.6;
  light.sunIntensity += (sunTarget - light.sunIntensity) * relief * 0.45;
  light.exposure += darkness * relief * 0.1;
}
