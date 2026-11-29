import { DATA_FORMAT_VERSION, type GameData } from '../format.ts';
import { INVOCATIONS, PARAGONS, WARDEN_POWERS } from './abilities.ts';
import { ASCENSION, RULES } from './rules.ts';
import { STRUCTURES } from './structures.ts';
import { UNITS } from './units.ts';

/**
 * The game's content. Today it holds thirteen units, the Starheart, walls, a
 * gate, twelve defenses, thirteen economy and army buildings, six traps, two
 * Paragons, eight Invocations and the three Warden powers. The balance thread
 * grows it to the full 1.0 list.
 */
export const GAME_DATA: GameData = {
  formatVersion: DATA_FORMAT_VERSION,
  contentVersion: 37,
  rules: RULES,
  ascension: ASCENSION,
  units: UNITS,
  structures: STRUCTURES,
  paragons: PARAGONS,
  invocations: INVOCATIONS,
  wardenPowers: WARDEN_POWERS,
};
