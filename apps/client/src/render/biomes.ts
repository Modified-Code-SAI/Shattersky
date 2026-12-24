/**
 * Sky-Island Biomes: four distinct atmospheric worlds (Highmeadow, Suncrest,
 * Frostspire, and Stormpeak), each with cohesive painterly terrain colours,
 * physical sky/sun lighting keys, and atmospheric weather cues.
 *
 * Pure data & lookups so tests and UI selectors can read biome metadata
 * without touching WebGPU/Three.js render internals.
 */
import { HIGHMEADOW, type Look } from './look.ts';

export const BIOME_IDS = ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'] as const;

export type BiomeId = (typeof BIOME_IDS)[number];

export type WeatherKind = 'clear' | 'dust' | 'snow' | 'embers';

export interface BiomeTerrainPalette {
  /** Sunlit ground top. */
  readonly grassDry: number;
  readonly grassMid: number;
  /** Deeper shadowed hollows. */
  readonly grassDeep: number;
  /** Outer landing ring tone. */
  readonly grassRing: number;
  /** Bare earth patches. */
  readonly earth: number;
  /** Sandy approaches around the landing rim. */
  readonly sand: number;
  /** Primary cliff & boulder stone. */
  readonly stone: number;
  /** Secondary cooler cliff vein stone. */
  readonly stoneCool: number;
  /** Crease & fissure shadow dirt. */
  readonly crease: number;
  /** RGB tint multiplier applied to shoulder trees & foliage. */
  readonly leafTint: readonly [number, number, number];
  /** Optional alpine snow-cap coverage on upward-facing foliage crowns (0..1). */
  readonly snowCap?: number;
  /** Optional molten caldera under-lighting on overhanging volcanic foliage (0..1). */
  readonly calderaGlow?: number;
  /** Optional Suncrest sandstone wind-ripple & golden mica glint intensity (0..1). */
  readonly desertSheen?: number;
  /** Optional glowing cliff ley-line crystal/magma vein hex colour. */
  readonly veinColour?: number;
}

export interface BiomeWeather {
  readonly kind: WeatherKind;
  /** Particles emitted per second at standard quality. */
  readonly rate: number;
  /** Periodic distant thunderhead flashes that briefly brighten sky/sun. */
  readonly stormFlash: boolean;
}

export interface BiomeProfile {
  readonly id: BiomeId;
  readonly name: string;
  readonly shortName: string;
  readonly subtitle: string;
  readonly accentHex: string;
  readonly terrain: BiomeTerrainPalette;
  readonly look: Look;
  readonly weather: BiomeWeather;
}

const SUNCREST_LOOK: Look = {
  name: 'suncrest',
  keys: [
    {
      at: 0,
      sunElevation: 42,
      sunAzimuth: 36,
      sunColour: 0xffdf9e,
      sunIntensity: 4.1,
      zenith: 0x3574a6,
      horizon: 0xd9a66c,
      abyss: 0x8a5b3c,
      haze: 0xe6be8a,
      hazeDensity: 0.00145,
      cloudLight: 0xfff0d4,
      cloudShade: 0xb98d68,
      skyLight: 0.96,
      exposure: 1.03,
      glow: 1.05,
    },
    {
      at: 0.55,
      sunElevation: 36,
      sunAzimuth: 144,
      sunColour: 0xffd185,
      sunIntensity: 4.2,
      zenith: 0x2d6699,
      horizon: 0xe49f5e,
      abyss: 0x915836,
      haze: 0xedb77c,
      hazeDensity: 0.0016,
      cloudLight: 0xffe4b8,
      cloudShade: 0xad7b57,
      skyLight: 0.94,
      exposure: 1.04,
      glow: 1.18,
    },
    {
      at: 1,
      sunElevation: 6,
      sunAzimuth: 182,
      sunColour: 0xff7b3d,
      sunIntensity: 2.8,
      zenith: 0x262458,
      horizon: 0xe87b48,
      abyss: 0x4d2d3d,
      haze: 0xd97d54,
      hazeDensity: 0.002,
      cloudLight: 0xff9f66,
      cloudShade: 0x623b57,
      skyLight: 0.65,
      exposure: 1.2,
      glow: 2.0,
    },
  ],
  grade: {
    contrast: 1.12,
    saturation: 1.1,
    vibrance: 0.18,
    shadowTint: 0x160e07,
    highlightTint: 0xfff5e0,
    vignette: 0.24,
    bloomStrength: 0.45,
    bloomRadius: 0.64,
    occlusion: 0.85,
    brush: 0.8,
  },
};

const FROSTSPIRE_LOOK: Look = {
  name: 'frostspire',
  keys: [
    {
      at: 0,
      sunElevation: 30,
      sunAzimuth: 32,
      sunColour: 0xeaf4ff,
      sunIntensity: 3.4,
      zenith: 0x2b5d8c,
      horizon: 0x9ec4d9,
      abyss: 0x3b6685,
      haze: 0xb9d9ea,
      hazeDensity: 0.0014,
      cloudLight: 0xf4fbff,
      cloudShade: 0x83a7c2,
      skyLight: 1.02,
      exposure: 0.98,
      glow: 1.2,
    },
    {
      at: 0.55,
      sunElevation: 24,
      sunAzimuth: 148,
      sunColour: 0xdfeeff,
      sunIntensity: 3.4,
      zenith: 0x244e7d,
      horizon: 0xa4cbe0,
      abyss: 0x335d7d,
      haze: 0xc2dfee,
      hazeDensity: 0.00155,
      cloudLight: 0xf0f8ff,
      cloudShade: 0x7b9db9,
      skyLight: 1.0,
      exposure: 0.99,
      glow: 1.35,
    },
    {
      at: 1,
      sunElevation: 5,
      sunAzimuth: 184,
      sunColour: 0x9ec7ff,
      sunIntensity: 2.2,
      zenith: 0x13264d,
      horizon: 0x5c8ab5,
      abyss: 0x1d345c,
      haze: 0x678fb5,
      hazeDensity: 0.00185,
      cloudLight: 0xb4d7f5,
      cloudShade: 0x334f7a,
      skyLight: 0.72,
      exposure: 1.18,
      glow: 2.1,
    },
  ],
  grade: {
    contrast: 1.08,
    saturation: 1.04,
    vibrance: 0.14,
    shadowTint: 0x07101c,
    highlightTint: 0xf5fbff,
    vignette: 0.22,
    bloomStrength: 0.48,
    bloomRadius: 0.65,
    occlusion: 0.85,
    brush: 0.78,
  },
};

const STORMPEAK_LOOK: Look = {
  name: 'stormpeak',
  keys: [
    {
      at: 0,
      sunElevation: 26,
      sunAzimuth: 40,
      sunColour: 0xffb37a,
      sunIntensity: 3.2,
      zenith: 0x26293d,
      horizon: 0x6b4b4c,
      abyss: 0x382124,
      haze: 0x7a5754,
      hazeDensity: 0.00175,
      cloudLight: 0xd19c86,
      cloudShade: 0x3b3545,
      skyLight: 0.82,
      exposure: 1.1,
      glow: 1.55,
    },
    {
      at: 0.55,
      sunElevation: 18,
      sunAzimuth: 152,
      sunColour: 0xff9a5c,
      sunIntensity: 3.1,
      zenith: 0x201e33,
      horizon: 0x7a4741,
      abyss: 0x3d1e1e,
      haze: 0x87534a,
      hazeDensity: 0.0019,
      cloudLight: 0xd98e6c,
      cloudShade: 0x362d3d,
      skyLight: 0.78,
      exposure: 1.14,
      glow: 1.75,
    },
    {
      at: 1,
      sunElevation: 4,
      sunAzimuth: 186,
      sunColour: 0xff6e3b,
      sunIntensity: 2.4,
      zenith: 0x151121,
      horizon: 0x8a392d,
      abyss: 0x2e1010,
      haze: 0x7d3a30,
      hazeDensity: 0.0021,
      cloudLight: 0xe67b4e,
      cloudShade: 0x2b1f2e,
      skyLight: 0.62,
      exposure: 1.26,
      glow: 2.3,
    },
  ],
  grade: {
    contrast: 1.15,
    saturation: 1.12,
    vibrance: 0.18,
    shadowTint: 0x14080a,
    highlightTint: 0xffe8d6,
    vignette: 0.28,
    bloomStrength: 0.54,
    bloomRadius: 0.68,
    occlusion: 0.88,
    brush: 0.82,
  },
};

export const BIOMES: Readonly<Record<BiomeId, BiomeProfile>> = {
  highmeadow: {
    id: 'highmeadow',
    name: 'Highmeadow',
    shortName: 'Highmeadow',
    subtitle: 'Emerald sky-meadows and sunlit limestone cliffs',
    accentHex: '#7fb84e',
    terrain: {
      grassDry: 0x767f2d,
      grassMid: 0x56652a,
      grassDeep: 0x354a25,
      grassRing: 0x858a44,
      earth: 0xab8862,
      sand: 0xb39c75,
      stone: 0xbba385,
      stoneCool: 0xb3a694,
      crease: 0x6f6654,
      leafTint: [1.0, 1.0, 1.0],
      veinColour: 0x4de6ff,
    },
    look: HIGHMEADOW,
    weather: { kind: 'clear', rate: 0, stormFlash: false },
  },
  suncrest: {
    id: 'suncrest',
    name: 'Suncrest Mesa',
    shortName: 'Suncrest',
    subtitle: 'Wind-carved amber sandstone plateaus and desert dust',
    accentHex: '#e39d42',
    terrain: {
      grassDry: 0xc29252,
      grassMid: 0xa6743d,
      grassDeep: 0x7d532c,
      grassRing: 0xd4ad6c,
      earth: 0xb56b43,
      sand: 0xd8b279,
      stone: 0xc27b52,
      stoneCool: 0xa46949,
      crease: 0x5c3726,
      leafTint: [1.32, 0.94, 0.56],
      desertSheen: 1.0,
      veinColour: 0xffb946,
    },
    look: SUNCREST_LOOK,
    weather: { kind: 'dust', rate: 16, stormFlash: false },
  },
  frostspire: {
    id: 'frostspire',
    name: 'Frostspire',
    shortName: 'Frostspire',
    subtitle: 'Glacial alpine snowfields beneath crisp aurora skies',
    accentHex: '#7ac7f0',
    terrain: {
      grassDry: 0xc5d6e3,
      grassMid: 0xa7bfd1,
      grassDeep: 0x7d9db5,
      grassRing: 0xd6e5f0,
      earth: 0x8799a8,
      sand: 0xb8ccd9,
      stone: 0x788ea3,
      stoneCool: 0x5d748c,
      crease: 0x3a4d61,
      leafTint: [0.76, 0.94, 1.02],
      snowCap: 1.0,
      veinColour: 0x7eeeff,
    },
    look: FROSTSPIRE_LOOK,
    weather: { kind: 'snow', rate: 28, stormFlash: false },
  },
  stormpeak: {
    id: 'stormpeak',
    name: 'Stormpeak',
    shortName: 'Stormpeak',
    subtitle: 'Obsidian volcanic crags lit by embers and thunderheads',
    accentHex: '#e86842',
    terrain: {
      grassDry: 0x59514e,
      grassMid: 0x453e3d,
      grassDeep: 0x2f292a,
      grassRing: 0x705d53,
      earth: 0x694235,
      sand: 0x785648,
      stone: 0x474348,
      stoneCool: 0x36343b,
      crease: 0x241617,
      leafTint: [0.62, 0.4, 0.32],
      calderaGlow: 1.0,
      veinColour: 0xff4e12,
    },
    look: STORMPEAK_LOOK,
    weather: { kind: 'embers', rate: 22, stormFlash: true },
  },
};

export const BIOME_LIST: readonly BiomeProfile[] = BIOME_IDS.map((id) => BIOMES[id]);

export function isBiomeId(value: unknown): value is BiomeId {
  return typeof value === 'string' && (BIOME_IDS as readonly string[]).includes(value);
}

export function biomeOf(id: string | null | undefined): BiomeProfile {
  if (isBiomeId(id)) return BIOMES[id];
  return BIOMES.highmeadow;
}
