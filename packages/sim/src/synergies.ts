/**
 * Tactical stronghold layout synergies: pure, deterministic fixed-point rules
 * that reward thoughtful fortress craftsmanship without civic busywork.
 *
 * All adjacency checks operate on integer tile footprints (no floating point):
 * - Direct touch (`edgeGap === 0`): two structures share a border along X or Y.
 * - Close link (`edgeGap <= 1`): structures touch or sit separated by at most 1 tile.
 *
 * Four synergies exist:
 * 1. Forge Link (`forgeLink`): Invocation Forge or Research Spire within 1 tile
 *    of a defense turret speeds its reload by 15% (`reloadPermille = 850`).
 * 2. Bastion Rampart (`bastionRampart`): Walls & Gates touching a Bastion Tower
 *    (or a Gate flanked by 2+ Walls) take 20% less damage (`damageTakenPermille = 800`),
 *    and a Bastion Tower anchored by 2+ Walls/Gates takes 12% less damage (`880`).
 * 3. Heartwell Aura (`heartwellAura`): A Quarry touching the Starheart or a Stone Vault,
 *    or an Aether Well touching the Starheart or an Aether Cistern, yields +15% output
 *    (`yieldPermille = 1150`).
 * 4. Garrison Watch (`garrisonWatch`): A Bastion Tower within 1 tile of a War Hall,
 *    Garrison Hall, or Paragon Sanctum reloads 10% faster (`reloadPermille = 900`).
 */
import type { DataIndex } from '@shattersky/data';
import type { EntityId, Facing, StructureView } from '@shattersky/protocol';
import { footprintOf } from './geometry.ts';

export type SynergyKind = 'forgeLink' | 'bastionRampart' | 'heartwellAura' | 'garrisonWatch';

export interface SynergyBadge {
  readonly kind: SynergyKind;
  readonly name: string;
  readonly effect: string;
}

export interface StructureSynergy {
  /** Multiplier on weapon reload ticks (1000 = normal, 850 = 15% faster). */
  readonly reloadPermille: number;
  /** Multiplier on incoming raid damage (1000 = normal, 800 = 20% less damage). */
  readonly damageTakenPermille: number;
  /** Multiplier on collector production (1000 = normal, 1150 = +15% output). */
  readonly yieldPermille: number;
  /** Human-readable active bonuses for HUD inspection. */
  readonly badges: readonly SynergyBadge[];
}

export interface SynergyLink {
  readonly kind: SynergyKind;
  readonly label: string;
  readonly fromId: EntityId;
  readonly toId: EntityId;
  /** World tile centres of the two linked structures. */
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
}

export interface IslandSynergies {
  readonly byId: ReadonlyMap<EntityId, StructureSynergy>;
  readonly links: readonly SynergyLink[];
}

export type SynergyStructure = Pick<
  StructureView,
  'id' | 'type' | 'island' | 'tile' | 'facing' | 'state'
>;

export const NEUTRAL_SYNERGY: StructureSynergy = {
  reloadPermille: 1000,
  damageTakenPermille: 1000,
  yieldPermille: 1000,
  badges: [],
};

interface Box {
  readonly id: EntityId;
  readonly type: string;
  readonly category: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly cx: number;
  readonly cz: number;
}

/**
 * Chebyshev gap between two integer tile footprints.
 * - `0` when their edges touch along X or Y (excluding diagonal-only corner touch).
 * - `1` when separated by a single tile (or touching diagonally at a corner).
 */
function edgeGap(a: Box, b: Box): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  // Corner-only contact has dx === 0 && dy === 0 only if one side overlaps;
  // check for diagonal corner contact where two ranges touch at a single vertex.
  const xOverlap = a.x0 < b.x1 && b.x0 < a.x1;
  const yOverlap = a.y0 < b.y1 && b.y0 < a.y1;
  if (dx === 0 && dy === 0 && !xOverlap && !yOverlap) return 1;
  return Math.max(dx, dy);
}

const FORGE_SOURCES = new Set(['invocationForge', 'researchSpire']);
const GARRISON_SOURCES = new Set(['warHall', 'garrisonHall', 'paragonSanctum']);

function boxOf(entry: SynergyStructure, index: DataIndex): Box | null {
  if (entry.state === 'destroyed' || entry.state === 'building') return null;
  const def = index.structure(entry.type);
  if (def === undefined) return null;
  const size = footprintOf(def, entry.facing);
  const x0 = entry.tile.tx;
  const y0 = entry.tile.ty;
  const x1 = x0 + size.w;
  const y1 = y0 + size.h;
  return {
    id: entry.id,
    type: entry.type,
    category: def.category,
    x0,
    y0,
    x1,
    y1,
    cx: (x0 + x1) / 2,
    cz: (y0 + y1) / 2,
  };
}

/**
 * Computes all active tactical layout synergies on `islandId`.
 * Pure & deterministic — identical results in sim, replays, bots, and UI preview.
 */
export function computeIslandSynergies(
  structures: readonly SynergyStructure[],
  index: DataIndex,
  islandId: number,
): IslandSynergies {
  const boxes: Box[] = [];
  for (const s of structures) {
    if (s.island !== islandId) continue;
    const box = boxOf(s, index);
    if (box !== null) boxes.push(box);
  }
  if (boxes.length < 2) {
    return { byId: new Map(), links: [] };
  }

  const reload = new Map<EntityId, number>();
  const armor = new Map<EntityId, number>();
  const output = new Map<EntityId, number>();
  const badges = new Map<EntityId, SynergyBadge[]>();
  const seenBadge = new Set<string>();
  const links: SynergyLink[] = [];
  const seenLink = new Set<string>();

  const addBadge = (id: EntityId, badge: SynergyBadge): void => {
    const key = `${id}:${badge.kind}`;
    if (seenBadge.has(key)) return;
    seenBadge.add(key);
    const list = badges.get(id);
    if (list === undefined) badges.set(id, [badge]);
    else list.push(badge);
  };

  const addLink = (kind: SynergyKind, label: string, from: Box, to: Box): void => {
    const lo = from.id < to.id ? from.id : to.id;
    const hi = from.id < to.id ? to.id : from.id;
    const key = `${kind}:${lo}:${hi}`;
    if (seenLink.has(key)) return;
    seenLink.add(key);
    links.push({
      kind,
      label,
      fromId: from.id,
      toId: to.id,
      fromX: from.cx,
      fromZ: from.cz,
      toX: to.cx,
      toZ: to.cz,
    });
  };

  const applyReload = (id: EntityId, factorPermille: number): void => {
    const prev = reload.get(id) ?? 1000;
    const next = Math.max(750, Math.trunc((prev * factorPermille) / 1000));
    reload.set(id, next);
  };

  const applyArmor = (id: EntityId, factorPermille: number): void => {
    const prev = armor.get(id) ?? 1000;
    const next = Math.min(prev, factorPermille);
    armor.set(id, next);
  };

  const applyOutput = (id: EntityId, factorPermille: number): void => {
    const prev = output.get(id) ?? 1000;
    const next = Math.max(prev, factorPermille);
    output.set(id, next);
  };

  // Pre-group key anchor structures in one linear pass so full Tier V scans stay cheap.
  const forges: Box[] = [];
  const garrisons: Box[] = [];
  const bastions: Box[] = [];
  const walls: Box[] = [];
  const gates: Box[] = [];
  const wallOrGates: Box[] = [];
  const starhearts: Box[] = [];
  const vaults: Box[] = [];
  const cisterns: Box[] = [];
  for (const b of boxes) {
    if (FORGE_SOURCES.has(b.type)) forges.push(b);
    if (GARRISON_SOURCES.has(b.type)) garrisons.push(b);
    switch (b.type) {
      case 'bastionTower':
        bastions.push(b);
        break;
      case 'wall':
        walls.push(b);
        wallOrGates.push(b);
        break;
      case 'gate':
        gates.push(b);
        wallOrGates.push(b);
        break;
      case 'starheart':
        starhearts.push(b);
        break;
      case 'stoneVault':
        vaults.push(b);
        break;
      case 'aetherCistern':
        cisterns.push(b);
        break;
    }
  }

  // 1. Forge Link: Invocation Forge / Research Spire within 1 tile of any defense turret.
  if (forges.length > 0) {
    for (const defense of boxes) {
      if (defense.category !== 'defense') continue;
      for (const forge of forges) {
        if (edgeGap(defense, forge) <= 1) {
          applyReload(defense.id, 850);
          addBadge(defense.id, {
            kind: 'forgeLink',
            name: 'Forge Link',
            effect: '+15% fire rate',
          });
          addLink('forgeLink', 'Forge Link (+15% fire rate)', forge, defense);
          break;
        }
      }
    }
  }

  // 2. Bastion Rampart:
  //    a) Walls & Gates directly touching a Bastion Tower take 20% less damage,
  //       and a Bastion Tower anchored by 2+ walls/gates takes 12% less damage.
  for (const bastion of bastions) {
    const touching: Box[] = [];
    for (const seg of wallOrGates) {
      if (edgeGap(bastion, seg) === 0) {
        touching.push(seg);
        applyArmor(seg.id, 800);
        addBadge(seg.id, {
          kind: 'bastionRampart',
          name: 'Bastion Rampart',
          effect: '-20% damage taken',
        });
        addLink('bastionRampart', 'Bastion Rampart (-20% dmg)', bastion, seg);
      }
    }
    if (touching.length >= 2) {
      applyArmor(bastion.id, 880);
      addBadge(bastion.id, {
        kind: 'bastionRampart',
        name: 'Anchored Bastion',
        effect: '-12% damage taken',
      });
    }
  }

  //    b) Gate flanked directly by 2+ Walls forms a Reinforced Chokepoint (-20% damage taken).
  for (const gate of gates) {
    const flankWalls: Box[] = [];
    for (const wall of walls) {
      if (edgeGap(gate, wall) === 0) flankWalls.push(wall);
    }
    if (flankWalls.length >= 2) {
      applyArmor(gate.id, 800);
      addBadge(gate.id, {
        kind: 'bastionRampart',
        name: 'Reinforced Gatehouse',
        effect: '-20% damage taken',
      });
      for (const wall of flankWalls.slice(0, 2)) {
        addLink('bastionRampart', 'Gatehouse (-20% dmg)', gate, wall);
      }
    }
  }

  // 3. Heartwell Aura: Quarry touching Starheart/Stone Vault, or Aether Well touching Starheart/Cistern.
  for (const collector of boxes) {
    if (collector.type === 'quarry') {
      const anchor =
        starhearts.find((s) => edgeGap(collector, s) === 0) ??
        vaults.find((s) => edgeGap(collector, s) === 0);
      if (anchor !== undefined) {
        applyOutput(collector.id, 1150);
        addBadge(collector.id, {
          kind: 'heartwellAura',
          name: 'Heartwell Aura',
          effect: '+15% Skystone output',
        });
        addLink('heartwellAura', 'Heartwell Aura (+15% output)', anchor, collector);
      }
    } else if (collector.type === 'aetherWell') {
      const anchor =
        starhearts.find((s) => edgeGap(collector, s) === 0) ??
        cisterns.find((s) => edgeGap(collector, s) === 0);
      if (anchor !== undefined) {
        applyOutput(collector.id, 1150);
        addBadge(collector.id, {
          kind: 'heartwellAura',
          name: 'Heartwell Aura',
          effect: '+15% Aether output',
        });
        addLink('heartwellAura', 'Heartwell Aura (+15% output)', anchor, collector);
      }
    }
  }

  // 4. Garrison Watch: Bastion Tower within 1 tile of War Hall / Garrison Hall / Paragon Sanctum.
  if (garrisons.length > 0 && bastions.length > 0) {
    for (const bastion of bastions) {
      const anchor = garrisons.find((g) => edgeGap(bastion, g) <= 1);
      if (anchor !== undefined) {
        applyReload(bastion.id, 900);
        addBadge(bastion.id, {
          kind: 'garrisonWatch',
          name: 'Garrison Watch',
          effect: '+10% fire rate',
        });
        addLink('garrisonWatch', 'Garrison Watch (+10% fire rate)', anchor, bastion);
      }
    }
  }

  const byId = new Map<EntityId, StructureSynergy>();
  for (const b of boxes) {
    const list = badges.get(b.id);
    if (list === undefined || list.length === 0) continue;
    byId.set(b.id, {
      reloadPermille: reload.get(b.id) ?? 1000,
      damageTakenPermille: armor.get(b.id) ?? 1000,
      yieldPermille: output.get(b.id) ?? 1000,
      badges: list,
    });
  }

  return { byId, links };
}

/**
 * Previews which synergy links a candidate structure placement would activate
 * before the player clicks to drop it. Uses a synthetic negative ID (`-1`).
 */
export function previewPlacementSynergies(
  structures: readonly SynergyStructure[],
  index: DataIndex,
  islandId: number,
  candidate: {
    readonly type: string;
    readonly tile: { readonly tx: number; readonly ty: number };
    readonly facing: Facing;
  },
  ignoreId?: EntityId,
): readonly SynergyLink[] {
  const ghostId = -1;
  const list: SynergyStructure[] = structures.filter((s) => s.id !== ignoreId);
  list.push({
    id: ghostId,
    type: candidate.type,
    island: islandId,
    tile: candidate.tile,
    facing: candidate.facing,
    state: 'active',
  });
  const computed = computeIslandSynergies(list, index, islandId);
  return computed.links.filter((link) => link.fromId === ghostId || link.toId === ghostId);
}
