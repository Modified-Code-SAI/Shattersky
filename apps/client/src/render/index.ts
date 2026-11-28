/**
 * The renderer's front door. The rest of the client imports from here only.
 */
export { createStage, Stage } from './stage.ts';
export type { GroundPoint, Picked, StageOptions, StageStats } from './stage.ts';
export type { BackendName } from './gpu.ts';
export type { ModelSummary } from './assets/models.ts';
export { QUALITY_NAMES, isQualityName } from './quality.ts';
export type { QualityName } from './quality.ts';
