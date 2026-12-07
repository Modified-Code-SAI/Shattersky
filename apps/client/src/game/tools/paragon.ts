/**
 * Steering the player's own Paragon on the island on screen: on a raid, or at
 * home while the stronghold is raided.
 *
 * The raid tool and the build tool both use these, so a Paragon is ordered and
 * its powers are aimed the same way wherever it stands. Nothing here keeps
 * anything in hand: that is each tool's own business.
 */
import type { AbilityDef } from '@shattersky/data';
import type { Command, ParagonOrder, RejectReason, UnitView, Vec2 } from '@shattersky/protocol';
import {
  clampToIsland,
  distance,
  fromVec2,
  shapeOf,
  structureAt,
  toVec2,
  unitAt,
} from '../ground.ts';
import type { RingMark } from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import { localPlayerOf, type ToolHost } from './tool.ts';

/** One of a Paragon's three powers, by its place. */
export type PowerSlot = 0 | 1 | 2;

/** How close to a building or a unit the pointer must be to mean it, in tiles. */
export const TARGET_REACH = 0.5;

/** The player's Paragon by name. */
export function paragonNameOf(host: ToolHost): string {
  const type = localPlayerOf(host)?.paragon?.type;
  const def = type === undefined ? undefined : host.data.paragon(type);
  return def?.name ?? 'Your Paragon';
}

/** The player's Paragon, while it is alive on the island on screen. Null otherwise. */
export function paragonUnitOf(host: ToolHost): UnitView | null {
  const world = host.session.sim.world;
  const id = localPlayerOf(host)?.paragon?.unit ?? null;
  if (id === null) return null;
  const unit = world.units.find((entry) => entry.id === id);
  return unit?.island === host.island.id ? unit : null;
}

/** One of the powers of the player's Paragon. Undefined when there is no such power. */
export function paragonPowerOf(host: ToolHost, slot: PowerSlot): AbilityDef | undefined {
  const paragon = localPlayerOf(host)?.paragon;
  if (paragon == null) return undefined;
  return host.data.paragon(paragon.type)?.powers[slot];
}

/**
 * Checks whether a targeted Paragon power can be armed right now by probing it
 * at the Paragon's feet. Returns null when ready to aim, or the refusal reason.
 */
export function checkParagonPowerReady(
  host: ToolHost,
  slot: PowerSlot,
  at: Vec2,
): RejectReason | null {
  const reason = host.session.check({
    type: 'useParagonPower',
    slot,
    at,
    target: null,
  });
  if (reason === null || reason === 'unknownTarget') return null;
  return reason;
}

/**
 * Where a power aimed at `spot` will strike: no further from the Paragon than
 * the power reaches. The simulation brings a far click back the same way.
 */
export function withinPowerRange(
  host: ToolHost,
  def: AbilityDef | undefined,
  spot: GroundPoint,
): GroundPoint {
  const unit = paragonUnitOf(host);
  if (def?.rangeMilli === undefined || unit === null) return spot;
  const from = fromVec2(unit.pos);
  const range = def.rangeMilli / 1000;
  const away = distance(from, spot);
  if (away <= range) return spot;
  return {
    x: from.x + ((spot.x - from.x) / away) * range,
    z: from.z + ((spot.z - from.z) / away) * range,
  };
}

/**
 * The rings that show a power in hand: how far it reaches from the Paragon,
 * and where a click at `spot` will really strike.
 */
export function powerRings(host: ToolHost, slot: PowerSlot, spot: GroundPoint): RingMark[] {
  const def = paragonPowerOf(host, slot);
  const rings: RingMark[] = [];
  const unit = paragonUnitOf(host);
  if (unit !== null && def?.rangeMilli !== undefined) {
    const from = fromVec2(unit.pos);
    rings.push({ x: from.x, z: from.z, radius: def.rangeMilli / 1000, tone: 'range' });
  }
  const strike = withinPowerRange(host, def, spot);
  rings.push({ x: strike.x, z: strike.z, radius: (def?.radiusMilli ?? 1000) / 1000, tone: 'cast' });
  return rings;
}

/**
 * The order a right click at a point gives the Paragon: attack the unit or the
 * building of another team that is there, or else walk to the spot. Null while
 * the Paragon is not on the island on screen.
 */
export function paragonOrderAt(host: ToolHost, ground: GroundPoint): Command | null {
  if (paragonUnitOf(host) === null) return null;
  const { session, data, island } = host;
  const world = session.sim.world;
  const team = world.players[session.localPlayer]?.team;
  const isRival = (owner: number): boolean => world.players[owner]?.team !== team;

  let order: ParagonOrder | null = null;
  const unit = unitAt(world, data, island.id, ground, TARGET_REACH);
  if (unit !== null && isRival(unit.owner)) order = { kind: 'attack', target: unit.id };
  if (order === null) {
    const structure = structureAt(world, data, island.id, ground, {
      viewer: session.localPlayer,
      standingOnly: true,
      reach: 0,
    });
    if (structure !== null && isRival(structure.owner)) {
      order = { kind: 'attack', target: structure.id };
    }
  }
  order ??= { kind: 'move', to: toVec2(clampToIsland(shapeOf(island), ground)) };
  return { type: 'orderParagon', order };
}

/**
 * The command that uses a power aimed at a point: at the building or the unit
 * there for a power that wants one, and else at the spot, brought back within
 * the power's reach. Null when there is no such power.
 */
export function paragonPowerCommand(
  host: ToolHost,
  slot: PowerSlot,
  at: GroundPoint,
): Command | null {
  const def = paragonPowerOf(host, slot);
  if (def === undefined) return null;
  const { session, data, island } = host;
  let target: number | null = null;
  if (def.targeting === 'structure') {
    target =
      structureAt(session.sim.world, data, island.id, at, {
        viewer: session.localPlayer,
        standingOnly: true,
        reach: TARGET_REACH,
      })?.id ?? null;
  } else if (def.targeting === 'unit') {
    target = unitAt(session.sim.world, data, island.id, at, TARGET_REACH)?.id ?? null;
  }
  const aimed = def.targeting === 'point' || def.targeting === 'direction';
  return {
    type: 'useParagonPower',
    slot,
    at: aimed ? toVec2(withinPowerRange(host, def, at)) : null,
    target,
  };
}
