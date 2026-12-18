/**
 * @shattersky/data: every unit, building and power as data, with validation.
 *
 * This package is interface 2 of the three shared interfaces. The format is in
 * `format.ts`, the content in `content/`, and the checks in `validate.ts`.
 */
export * from './format.ts';
export { GAME_DATA } from './content/index.ts';
export {
  BOSS_TITANS,
  bossTitanById,
  bossTitanForBiome,
  type BossPhaseAttackDef,
  type BossTelegraphKind,
  type BossTitanDef,
} from './content/bosses.ts';
export {
  EXPEDITION_RELICS,
  relicById,
  sumRelicModifiers,
  type ExpeditionRelicDef,
  type ExpeditionRelicModifiers,
} from './content/relics.ts';
export {
  SKY_FACTIONS,
  factionForBiome,
  type SkyFactionDef,
  type SkyFactionId,
} from './content/factions.ts';
export { indexGameData, type DataIndex } from './lookup.ts';
export { assertValidGameData, validateGameData, type DataIssue } from './validate.ts';
