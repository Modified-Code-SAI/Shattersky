/**
 * The modes of a defense that its Warden switches between at home, such as
 * the Aether Repeater's long reach on the ground and its shorter one that
 * takes in the air too. The state holds the id of the mode a defense is in
 * (`StructureView.mode`), and the game data what each mode fights with.
 */
import type { AttackDef, StructureDef, StructureModeDef } from '@shattersky/data';

/**
 * The mode a defense is in, from its `mode` in the state: the one named, or
 * its first. Null for a structure with no modes.
 */
export function modeOf(def: StructureDef, mode: string | null): StructureModeDef | null {
  const modes = def.modes;
  if (modes === undefined) return null;
  return modes.find((entry) => entry.id === mode) ?? modes[0] ?? null;
}

/**
 * The weapon a defense fights with in a mode: the mode's own, or the
 * structure's. The first mode has none of its own and fights with the
 * structure's, as does a defense with no modes.
 */
export function weaponOf(def: StructureDef, mode: string | null = null): AttackDef | undefined {
  return modeOf(def, mode)?.weapon ?? def.weapon;
}
