import type {
  AscensionTierDef,
  GameData,
  InvocationDef,
  ParagonDef,
  StructureDef,
  UnitDef,
  WardenPowerDef,
} from './format.ts';

/**
 * Fast lookups over a data set, by identifier and by position in its list.
 * The position (`index`) is stable for one content version and is what the
 * simulation hashes and sorts by.
 */
export interface DataIndex {
  readonly data: GameData;
  unit(id: string): UnitDef | undefined;
  structure(id: string): StructureDef | undefined;
  paragon(id: string): ParagonDef | undefined;
  invocation(id: string): InvocationDef | undefined;
  wardenPower(id: string): WardenPowerDef | undefined;
  /** The Ascension tier definition for tier 1 to 5. */
  tier(tier: number): AscensionTierDef | undefined;
  /** The one structure of category `core`: the Starheart. */
  readonly core: StructureDef;
}

/** Builds the lookups for a data set. The data must already be valid. */
export function indexGameData(data: GameData): DataIndex {
  const units = byId(data.units);
  const structures = byId(data.structures);
  const paragons = byId(data.paragons);
  const invocations = byId(data.invocations);
  const wardenPowers = byId(data.wardenPowers);
  const core = data.structures.find((structure) => structure.category === 'core');
  if (core === undefined) throw new Error('Game data has no core structure');
  return {
    data,
    unit: (id) => units.get(id),
    structure: (id) => structures.get(id),
    paragon: (id) => paragons.get(id),
    invocation: (id) => invocations.get(id),
    wardenPower: (id) => wardenPowers.get(id),
    tier: (tier) => data.ascension[tier - 1],
    core,
  };
}

function byId<T extends { readonly id: string }>(list: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of list) map.set(item.id, item);
  return map;
}
