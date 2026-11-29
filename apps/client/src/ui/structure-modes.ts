/**
 * The modes of the selected defense, as the panel shows them: a button for
 * each way it can fight, with what its weapon does that way, the one it is
 * in lit. And, for a defense that burns its Warden's stores, a word while
 * they hold too little for a shot.
 */
import type { DataIndex, StructureDef, StructureModeDef } from '@shattersky/data';
import type { PlayerView, StructureView, WorldView } from '@shattersky/protocol';
import { modeOf } from '../game/modes.ts';
import { rejectionText } from '../game/tools/tool.ts';
import { hasEconomy, resourcesInWords, type Check } from './economy.ts';
import { weaponLine } from './weapons.ts';

/** One way a defense can fight. */
export interface ModeChoiceModel {
  readonly id: string;
  readonly name: string;
  /** What its weapon does this way, at the defense's level. */
  readonly line: string;
  /** True for the mode it is in. */
  readonly current: boolean;
}

export interface ModesModel {
  readonly choices: readonly ModeChoiceModel[];
  /** Why it cannot be switched now, as a sentence. Null when it can. */
  readonly blocked: string | null;
}

/**
 * The modes of a defense on its card in the drawer: "Switch it at home
 * between its modes: Long reach, or Sky and ground."
 */
export function modesNote(modes: readonly StructureModeDef[]): string {
  const names = modes.map((mode) => mode.name);
  const last = names.pop() ?? '';
  return `Switch it at home between its modes: ${names.join(', ')}, or ${last}.`;
}

/** Said when the stronghold is raided, the one time modes cannot be switched. */
export const MODES_UNDER_RAID = 'Its mode is switched at home, once the raid on you is over.';

/** The modes of a defense the player owns. Null for a structure with none. */
export function modesOf(
  def: StructureDef,
  structure: StructureView,
  check: Check,
): ModesModel | null {
  const modes = def.modes;
  if (modes === undefined) return null;
  const current = modeOf(def, structure.mode)?.id ?? null;
  const choices = modes.map((mode) => ({
    id: mode.id,
    name: mode.name,
    line: weaponLine(def, structure.level, mode.id) ?? '',
    current: mode.id === current,
  }));
  // Asked of a mode it is not in: switching to its own mode does nothing.
  const other = modes.find((mode) => mode.id !== current);
  const reason =
    other === undefined
      ? null
      : check({ type: 'setStructureMode', structure: structure.id, mode: other.id });
  const blocked =
    reason === null ? null : reason === 'underRaid' ? MODES_UNDER_RAID : rejectionText(reason);
  return { choices, blocked };
}

/**
 * For a defense that burns its Warden's stores at every shot: a sentence
 * while they hold too little for one, when it holds its fire. Null while
 * they hold enough, and in a match where nothing is paid for.
 */
export function holdsFireOf(
  world: WorldView,
  def: StructureDef,
  player: PlayerView,
): string | null {
  const cost = def.shotCost;
  if (cost === undefined || !hasEconomy(world)) return null;
  const short = (['skystone', 'aether', 'starshards'] as const).some(
    (resource) => player.resources[resource] < (cost[resource] ?? 0),
  );
  if (!short) return null;
  return `It holds its fire: each shot takes ${resourcesInWords(cost)}, and your stores hold less.`;
}

/**
 * The player's defenses that hold their fire for want of stores, by name,
 * for the defense panel: "Aether Repeater". Empty when none does.
 */
export function holdingFire(world: WorldView, data: DataIndex, player: PlayerView): string[] {
  const names: string[] = [];
  for (const structure of world.structures) {
    if (structure.owner !== player.id || structure.state === 'destroyed') continue;
    const def = data.structure(structure.type);
    if (def === undefined || holdsFireOf(world, def, player) === null) continue;
    if (!names.includes(def.name)) names.push(def.name);
  }
  return names;
}
