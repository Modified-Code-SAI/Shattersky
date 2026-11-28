/**
 * Identifiers used across the interfaces.
 */
export type {
  AbilityId,
  AscensionTier,
  InvocationTypeId,
  ParagonTypeId,
  Resource,
  StructureTypeId,
  UnitTypeId,
  WardenPowerId,
} from '@shattersky/data';

/** A player's seat in the match: 0, 1, 2 or 3. Bots hold seats like anyone else. */
export type PlayerId = number;

/** A team. In a free-for-all every seat is its own team. */
export type TeamId = number;

/** An island. Each seat owns one island, and the island's id equals the seat. */
export type IslandId = number;

/**
 * Anything the simulation creates: a structure, a unit, a squad, a projectile
 * or a zone. Whole numbers from 1, handed out in order and never reused within
 * a match.
 */
export type EntityId = number;

/** A raid. Whole numbers from 1, in the order raids start. */
export type RaidId = number;

/** The most seats a match can have. */
export const MAX_PLAYERS = 4;
