/**
 * Modes: the ways a defense can fight, and the stores it burns as it fights.
 *
 * A defense that has modes in the game data fights in one of them at a time.
 * A new one starts in its first. Its Warden switches it at home with
 * `setStructureMode`, at once and for nothing, and it stays in that mode
 * through raids, rebuilding and moving until they switch it again.
 *
 * A defense with a shot cost pays it from its Warden's stores as each attack
 * starts, in a match with an economy, and holds its fire while they run dry.
 */
import type { AttackDef, StructureDef, StructureModeDef } from '@shattersky/data';
import type { RejectReason, SetStructureModeCommand } from '@shattersky/protocol';
import { canPay, isWhole, pay } from './checks.ts';
import { findById, hasEconomy, type Ctx } from './context.ts';
import type { SimPlayer, SimStructure } from './state.ts';

/** The mode a new structure starts in: its first one, or null when it has none. */
export function firstMode(def: StructureDef): string | null {
  return def.modes?.[0]?.id ?? null;
}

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
 * The weapon a structure fights with in the mode it is in: the structure's
 * own in its first mode, and the mode's own in every other. Undefined for a
 * structure with no weapon.
 */
export function weaponOf(
  def: StructureDef,
  modeOrStructure: string | null | { readonly mode: string | null } = null,
): AttackDef | undefined {
  const mode =
    typeof modeOrStructure === 'object' && modeOrStructure !== null
      ? modeOrStructure.mode
      : modeOrStructure;
  return modeOf(def, mode)?.weapon ?? def.weapon;
}

/**
 * Pays for the attack a defense is about to start. True when it may go ahead:
 * it has no shot cost, the match has no economy, or its Warden's stores held
 * enough and now hold that much less. False, with nothing taken, when they
 * hold too little.
 */
export function payForShot(ctx: Ctx, structure: SimStructure, def: StructureDef): boolean {
  const cost = def.shotCost;
  if (cost === undefined || !hasEconomy(ctx.state)) return true;
  const player = ctx.state.players[structure.owner];
  if (player === undefined || !canPay(player, cost)) return false;
  pay(player, cost);
  return true;
}

export function checkSetMode(
  ctx: Ctx,
  player: SimPlayer,
  command: SetStructureModeCommand,
): RejectReason | null {
  if (!isWhole(command.structure) || typeof command.mode !== 'string') return 'malformed';
  const structure = findById(ctx.state.structures, command.structure);
  if (structure === undefined) return 'unknownTarget';
  if (structure.owner !== player.id) return 'notYours';
  if (player.raidedBy !== null) return 'underRaid';
  // Only a mode the structure has, and nothing for one that has none.
  const modes = ctx.index.structure(structure.type)?.modes ?? [];
  if (!modes.some((mode) => mode.id === command.mode)) return 'unknownType';
  return null;
}

/** Switches the defense. Switching it to the mode it is in already does nothing. */
export function applySetMode(ctx: Ctx, command: SetStructureModeCommand): void {
  const { state, index, events } = ctx;
  const structure = findById(state.structures, command.structure);
  if (structure === undefined) return;
  // The id is taken from the game data, not from the command.
  const mode = index.structure(structure.type)?.modes?.find((entry) => entry.id === command.mode);
  if (mode === undefined || structure.mode === mode.id) return;
  structure.mode = mode.id;
  events.push({
    tick: state.tick,
    type: 'structureModeSet',
    structure: structure.id,
    structureType: structure.type,
    owner: structure.owner,
    island: structure.island,
    mode: mode.id,
  });
}
