/**
 * The renderer's front door. The rest of the client imports from here only.
 */
export { createStage, Stage } from './stage.ts';
export type { DeviceState, GroundPoint, Picked, StageOptions, StageStats } from './stage.ts';
export type { BackendName } from './gpu.ts';
export type { ModelSummary } from './assets/models.ts';
export { QUALITY_NAMES, isQualityName } from './quality.ts';
export type { QualityName } from './quality.ts';
export { SHARPNESS_NAMES, STANDARD_SHARPNESS, isSharpnessName } from './post/sharpness.ts';
export type { SharpnessName } from './post/sharpness.ts';
export { BIOMES, BIOME_IDS, BIOME_LIST, biomeOf, isBiomeId } from './biomes.ts';
export type { BiomeId, BiomeProfile } from './biomes.ts';
