/**
 * Blueprints: a stronghold layout the player has saved.
 *
 * For now a blueprint lives in the browser's local storage. Accounts move it
 * to the cloud later, in the same shape: a tier and a list of structures.
 */
import type { DataIndex } from '@shattersky/data';
import type {
  Command,
  Facing,
  RejectReason,
  StructureSetup,
  WorldView,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { builderScenario } from './scenarios.ts';
import type { KeyValueStore } from './settings.ts';

export interface Blueprint {
  /** The Ascension tier it was built at, 1 to 5. */
  readonly tier: number;
  readonly layout: readonly StructureSetup[];
}

export const ACCOUNT_STORAGE_KEY = 'shattersky.account.v1';
export const LEGACY_BLUEPRINT_KEY = 'shattersky.blueprint.v1';
const MAX_PIECES = 400;

export interface CitadelDefenseSummary {
  readonly rating: number;
  readonly grade: 'Outpost' | 'Fortified' | 'Bastion' | 'Citadel' | 'Sovereign Keep';
  readonly defenses: number;
  readonly traps: number;
  readonly walls: number;
}

/**
 * Computes a deterministic Citadel Defense Power rating from the stronghold's
 * standing categories, Ascension Tier, and active synergy count.
 */
export function citadelDefenseSummary(
  pieces: readonly { readonly category: string; readonly owned: number }[],
  tier: number,
  synergyCount = 0,
): CitadelDefenseSummary {
  let defenses = 0;
  let traps = 0;
  let walls = 0;
  let economy = 0;
  for (const p of pieces) {
    const n = Math.max(0, Math.floor(p.owned));
    if (p.category === 'defense') defenses += n;
    else if (p.category === 'trap') traps += n;
    else if (p.category === 'wall') walls += n;
    else if (p.category === 'resource' || p.category === 'army') economy += n;
  }
  const safeTier = Math.max(1, Math.min(5, Math.floor(tier)));
  const rating =
    250 +
    safeTier * 140 +
    defenses * 115 +
    traps * 55 +
    walls * 14 +
    economy * 22 +
    Math.max(0, synergyCount) * 85;
  const grade: CitadelDefenseSummary['grade'] =
    rating >= 2400
      ? 'Sovereign Keep'
      : rating >= 1700
        ? 'Citadel'
        : rating >= 1150
          ? 'Bastion'
          : rating >= 700
            ? 'Fortified'
            : 'Outpost';
  return { rating, grade, defenses, traps, walls };
}

/** The layout standing on an island right now. */
export function layoutOf(world: WorldView, island: number): StructureSetup[] {
  const layout: StructureSetup[] = [];
  for (const structure of world.structures) {
    if (structure.island !== island) continue;
    layout.push({
      type: structure.type,
      tile: { tx: structure.tile.tx, ty: structure.tile.ty },
      facing: structure.facing,
      level: structure.level,
      // A defense with modes keeps the one its Warden picked.
      ...(structure.mode === null ? {} : { mode: structure.mode }),
    });
  }
  return layout;
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * Turns whatever was saved into a blueprint the simulation will accept, or
 * null when nothing usable is left. Saved data is old data: a structure may
 * have been renamed or resized since, so nothing in it is trusted.
 */
export function sanitiseBlueprint(saved: unknown, data: DataIndex): Blueprint | null {
  if (typeof saved !== 'object' || saved === null) return null;
  const record = saved as Record<string, unknown>;
  const tier = isWhole(record.tier) && data.tier(record.tier) !== undefined ? record.tier : 1;
  if (!Array.isArray(record.layout)) return null;

  const layout: StructureSetup[] = [];
  for (const entry of record.layout.slice(0, MAX_PIECES) as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const piece = entry as Record<string, unknown>;
    const tile = piece.tile as Record<string, unknown> | null | undefined;
    if (typeof piece.type !== 'string' || typeof tile !== 'object' || tile === null) continue;
    if (!isWhole(tile.tx) || !isWhole(tile.ty)) continue;
    const def = data.structure(piece.type);
    if (def === undefined) continue;
    const facing = [0, 1, 2, 3].includes(piece.facing as number) ? (piece.facing as Facing) : 0;
    const level =
      isWhole(piece.level) && def.levels[piece.level - 1] !== undefined ? piece.level : 1;
    // A mode the defense no longer has would stop the match, so it is left out.
    const mode =
      typeof piece.mode === 'string' && def.modes?.some((entry) => entry.id === piece.mode) === true
        ? piece.mode
        : null;
    layout.push({
      type: def.id,
      tile: { tx: tile.tx, ty: tile.ty },
      facing,
      level,
      ...(mode === null ? {} : { mode }),
    });
  }

  const cores = layout.filter((piece) => data.structure(piece.type)?.category === 'core');
  if (cores.length !== 1) return null;
  const blueprint = { tier, layout };
  return isBuildable(blueprint) ? blueprint : null;
}

/** True when the simulation can start a match from this layout. */
export function isBuildable(blueprint: Blueprint): boolean {
  try {
    createSim(builderScenario(1, blueprint.tier, blueprint.layout).setup);
    return true;
  } catch {
    return false;
  }
}

export function loadBlueprint(store: KeyValueStore | null, data: DataIndex): Blueprint | null {
  if (store === null) return null;
  try {
    const accountText = store.getItem(ACCOUNT_STORAGE_KEY);
    if (accountText !== null) {
      const parsed = JSON.parse(accountText) as unknown;
      if (typeof parsed === 'object' && parsed !== null && 'blueprint' in parsed) {
        const record = parsed as Record<string, unknown>;
        return sanitiseBlueprint(record.blueprint, data);
      }
    }
    const legacyText = store.getItem(LEGACY_BLUEPRINT_KEY);
    return legacyText === null ? null : sanitiseBlueprint(JSON.parse(legacyText) as unknown, data);
  } catch {
    return null;
  }
}

/** Saves a blueprint. Returns false when the browser refused. */
export function saveBlueprint(store: KeyValueStore | null, blueprint: Blueprint): boolean {
  if (store === null) return false;
  try {
    let current: Record<string, unknown> = {};
    const existingText = store.getItem(ACCOUNT_STORAGE_KEY);
    if (existingText !== null) {
      const parsed = JSON.parse(existingText) as unknown;
      if (typeof parsed === 'object' && parsed !== null) {
        current = parsed as Record<string, unknown>;
      }
    }
    store.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify({ ...current, blueprint }));
    store.removeItem(LEGACY_BLUEPRINT_KEY);
    return true;
  } catch {
    return false;
  }
}

/** One step toward a blueprint: a piece that is not standing where the blueprint has it. */
export interface BlueprintStep {
  readonly piece: StructureSetup;
  /**
   * The command that puts it there. A piece is built, unless the Warden
   * already has all they may have of it: then one that stands somewhere the
   * blueprint does not have it is moved.
   */
  readonly command: Extract<Command, { type: 'placeStructure' | 'moveStructure' }>;
  /** Why the game would refuse that command right now. Null when it would take it. */
  readonly refusal: RejectReason | null;
}

/** How many missing pieces "Build next" looks through for one the game would take. */
const LOOK_AHEAD = 60;

/**
 * The next step toward a blueprint that the game would take right now: the
 * first piece not standing yet that can be built, or moved into place. In a
 * match that skips what the Warden cannot pay for or has not unlocked, so
 * "Build next" keeps building what it can.
 *
 * When the game would take none of them, the answer is the first piece not
 * standing, with the game's reason. Null when the blueprint is built.
 */
export function nextStep(
  blueprint: Blueprint,
  world: WorldView,
  island: number,
  check: (command: Command) => RejectReason | null,
): BlueprintStep | null {
  const standing = world.structures.filter((structure) => structure.island === island);
  const wanted = (type: string, tx: number, ty: number): boolean =>
    blueprint.layout.some(
      (piece) => piece.type === type && piece.tile.tx === tx && piece.tile.ty === ty,
    );
  // Structures that stand where the blueprint has none of their kind.
  const strays = standing.filter(
    (structure) => !wanted(structure.type, structure.tile.tx, structure.tile.ty),
  );

  let first: BlueprintStep | null = null;
  let looked = 0;
  for (const piece of blueprint.layout) {
    const built = standing.some(
      (structure) =>
        structure.type === piece.type &&
        structure.tile.tx === piece.tile.tx &&
        structure.tile.ty === piece.tile.ty,
    );
    if (built) continue;

    let step: BlueprintStep = {
      piece,
      command: {
        type: 'placeStructure',
        structureType: piece.type,
        tile: piece.tile,
        facing: piece.facing,
      },
      refusal: null,
    };
    step = { ...step, refusal: check(step.command) };
    if (step.refusal === 'limitReached') {
      const stray = strays.find((structure) => structure.type === piece.type);
      if (stray !== undefined) {
        const command = {
          type: 'moveStructure',
          structure: stray.id,
          tile: piece.tile,
          facing: piece.facing,
        } as const;
        step = { piece, command, refusal: check(command) };
      }
    }
    if (step.refusal === null) return step;
    first ??= step;
    looked += 1;
    if (looked >= LOOK_AHEAD) break;
  }
  return first;
}
