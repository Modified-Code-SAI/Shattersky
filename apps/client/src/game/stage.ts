/**
 * The stage: everything the game client asks of the renderer, in one place.
 *
 * The client moves the camera, feeds the stage the simulation's state and
 * events, and asks it where the pointer touches the ground. It never reaches
 * into the renderer's insides.
 *
 * The renderer builds the stage, in `render/index.ts`. This file passes it on
 * under the names the client uses, so `game/` and `ui/` have one place to
 * import from.
 */
import { QUALITY_NAMES as PRESETS, type QualityName as Preset } from '../render/index.ts';

export { BIOMES, BIOME_IDS, BIOME_LIST, biomeOf, createStage, isBiomeId } from '../render/index.ts';
export type {
  BackendName,
  BiomeId,
  BiomeProfile,
  DeviceState,
  GroundPoint,
  Picked,
  Stage,
  StageOptions,
  StageStats,
} from '../render/index.ts';

/** A quality preset, or `auto` to let the stage follow the machine's speed. */
export type QualityName = Preset | 'auto';

export const QUALITY_NAMES: readonly QualityName[] = ['auto', ...PRESETS];
