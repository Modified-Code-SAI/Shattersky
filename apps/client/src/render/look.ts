/**
 * The look: every number that decides how the world is lit and coloured.
 *
 * Austin chose style B, stylised realism, and described it as soft, with no
 * harsh grain, "almost like a painting of nature". So the renderer lights
 * everything physically, surfaces are painted colours (see materials/paint.ts)
 * and the mood comes from here: a warm sun, a muted teal sky, soft air and a
 * gentle colour grade.
 * Changing the look of the whole game means changing this file, not shaders.
 *
 * Colours are written as ordinary sRGB hex values, the way a colour picker
 * shows them.
 */
import { Color, MathUtils, Vector3 } from 'three/webgpu';

/** The light at one moment of the match. The renderer blends between these. */
export interface LightKey {
  /** When this light applies, from 0 (the match begins) to 1 (it ends). */
  readonly at: number;
  /** How high the sun stands above the horizon, in degrees. */
  readonly sunElevation: number;
  /** Compass direction of the sun in degrees. 0 is east, 90 is north. */
  readonly sunAzimuth: number;
  readonly sunColour: number;
  /** Strength of direct sunlight. */
  readonly sunIntensity: number;
  /** Sky colour straight up. */
  readonly zenith: number;
  /** Sky colour at eye level. */
  readonly horizon: number;
  /** Colour of the depths below the islands. */
  readonly abyss: number;
  /** Colour distant things fade toward. */
  readonly haze: number;
  /** How quickly distance fades things. Larger is thicker air. */
  readonly hazeDensity: number;
  /** Lit side of the clouds. */
  readonly cloudLight: number;
  /** Shaded side of the clouds. */
  readonly cloudShade: number;
  /** Strength of light arriving from the sky as a whole. */
  readonly skyLight: number;
  /** Overall brightness of the picture. */
  readonly exposure: number;
  /** How strongly Aether lamps, crystals and windows glow. */
  readonly glow: number;
}

/** The final colour treatment of the picture. */
export interface Grade {
  /** 1 leaves contrast alone. Above 1 deepens darks and lifts lights. */
  readonly contrast: number;
  /** 1 leaves colour strength alone. */
  readonly saturation: number;
  /** A further lift for colours that are still muted, leaving strong ones alone. */
  readonly vibrance: number;
  /** A tint added to the dark parts of the picture. */
  readonly shadowTint: number;
  /** A tint multiplied into the bright parts. */
  readonly highlightTint: number;
  /** How much the corners of the picture darken. 0 is none. */
  readonly vignette: number;
  /** Strength of the glow around bright things. */
  readonly bloomStrength: number;
  /** How far that glow spreads, 0 to 1. */
  readonly bloomRadius: number;
  /** How dark the creases between surfaces get, 0 to 1. */
  readonly occlusion: number;
  /** How strongly the painterly brush shows, 0 to 1. See post/painterly.ts. */
  readonly brush: number;
}

export interface Look {
  readonly name: string;
  readonly keys: readonly LightKey[];
  readonly grade: Grade;
}

/**
 * Highmeadow: grass, pale stone and waterfalls. Morning for the Founding,
 * a long golden afternoon for Open war and a meteor-streaked dusk for Starfall.
 */
export const HIGHMEADOW: Look = {
  name: 'highmeadow',
  keys: [
    {
      at: 0,
      sunElevation: 34,
      sunAzimuth: 28,
      sunColour: 0xffe8c6,
      sunIntensity: 3.6,
      zenith: 0x3d7ea8,
      horizon: 0xb4d1d6,
      abyss: 0x5c96aa,
      haze: 0xbcd6da,
      hazeDensity: 0.0013,
      cloudLight: 0xfffaf0,
      cloudShade: 0x9bb6c4,
      skyLight: 0.92,
      exposure: 1.0,
      glow: 1.0,
    },
    {
      at: 0.1,
      sunElevation: 46,
      sunAzimuth: 40,
      sunColour: 0xffecd0,
      sunIntensity: 3.9,
      zenith: 0x3a7ba8,
      horizon: 0xb0cfd6,
      abyss: 0x5893aa,
      haze: 0xb9d4da,
      hazeDensity: 0.0011,
      cloudLight: 0xfffaf0,
      cloudShade: 0x9ab5c4,
      skyLight: 0.92,
      exposure: 1.0,
      glow: 1.0,
    },
    {
      at: 0.55,
      sunElevation: 30,
      sunAzimuth: 150,
      sunColour: 0xffe2bd,
      sunIntensity: 3.9,
      zenith: 0x4680a8,
      horizon: 0xcdd9d8,
      abyss: 0x7098aa,
      haze: 0xd2dbd8,
      hazeDensity: 0.0013,
      cloudLight: 0xfff4e2,
      cloudShade: 0x98aebc,
      skyLight: 0.9,
      exposure: 1.0,
      glow: 1.1,
    },
    {
      at: 0.8,
      sunElevation: 13,
      sunAzimuth: 172,
      sunColour: 0xffc27a,
      sunIntensity: 3.6,
      zenith: 0x3a5fae,
      horizon: 0xf2c9a0,
      abyss: 0x8a8fb8,
      haze: 0xf0c8a6,
      hazeDensity: 0.0017,
      cloudLight: 0xffd9ae,
      cloudShade: 0x8a7fa8,
      skyLight: 0.85,
      exposure: 1.05,
      glow: 1.4,
    },
    {
      at: 1,
      sunElevation: 3,
      sunAzimuth: 184,
      sunColour: 0xff8f52,
      sunIntensity: 2.4,
      zenith: 0x1d2a66,
      horizon: 0xe58a6a,
      abyss: 0x3c3f7a,
      haze: 0xc88a86,
      hazeDensity: 0.0019,
      cloudLight: 0xffa878,
      cloudShade: 0x4a4a86,
      skyLight: 0.6,
      exposure: 1.25,
      glow: 2.0,
    },
  ],
  grade: {
    contrast: 1.1,
    saturation: 1.08,
    vibrance: 0.16,
    shadowTint: 0x0a1820,
    highlightTint: 0xfffaf0,
    vignette: 0.22,
    bloomStrength: 0.42,
    bloomRadius: 0.62,
    occlusion: 0.85,
    brush: 0.8,
  },
};

/** One moment's light, worked out from the keys and ready for the shaders. */
export class LightState {
  /** Points from the scene toward the sun. */
  readonly sunDirection = new Vector3(0.5, 0.7, 0.5);
  readonly sunColour = new Color();
  sunIntensity = 1;
  readonly zenith = new Color();
  readonly horizon = new Color();
  readonly abyss = new Color();
  readonly haze = new Color();
  hazeDensity = 0.004;
  readonly cloudLight = new Color();
  readonly cloudShade = new Color();
  skyLight = 1;
  exposure = 1;
  glow = 1;
}

const _a = new Color();
const _b = new Color();

function blendColour(out: Color, from: number, to: number, amount: number): void {
  // Blending in linear light keeps the in-between colours clean.
  out.copy(_a.setHex(from)).lerp(_b.setHex(to), amount);
}

/**
 * Fills `out` with the light at `time`, from 0 to 1 through the match.
 * Between two keys everything blends smoothly.
 */
export function sampleLight(look: Look, time: number, out: LightState): LightState {
  const keys = look.keys;
  const first = keys[0];
  if (first === undefined) throw new Error(`The look "${look.name}" has no light keys.`);
  let from = first;
  let to = first;
  for (const key of keys) {
    to = key;
    if (key.at >= time) break;
    from = key;
  }
  const span = to.at - from.at;
  const raw = span <= 0 ? 0 : MathUtils.clamp((time - from.at) / span, 0, 1);
  const amount = raw * raw * (3 - 2 * raw);

  const elevation = MathUtils.degToRad(MathUtils.lerp(from.sunElevation, to.sunElevation, amount));
  const azimuth = MathUtils.degToRad(MathUtils.lerp(from.sunAzimuth, to.sunAzimuth, amount));
  // Simulation east is +X and north is +Z in three.js, with Y up.
  out.sunDirection
    .set(
      Math.cos(elevation) * Math.cos(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.sin(azimuth),
    )
    .normalize();

  blendColour(out.sunColour, from.sunColour, to.sunColour, amount);
  blendColour(out.zenith, from.zenith, to.zenith, amount);
  blendColour(out.horizon, from.horizon, to.horizon, amount);
  blendColour(out.abyss, from.abyss, to.abyss, amount);
  blendColour(out.haze, from.haze, to.haze, amount);
  blendColour(out.cloudLight, from.cloudLight, to.cloudLight, amount);
  blendColour(out.cloudShade, from.cloudShade, to.cloudShade, amount);
  out.sunIntensity = MathUtils.lerp(from.sunIntensity, to.sunIntensity, amount);
  out.hazeDensity = MathUtils.lerp(from.hazeDensity, to.hazeDensity, amount);
  out.skyLight = MathUtils.lerp(from.skyLight, to.skyLight, amount);
  out.exposure = MathUtils.lerp(from.exposure, to.exposure, amount);
  out.glow = MathUtils.lerp(from.glow, to.glow, amount);
  return out;
}
