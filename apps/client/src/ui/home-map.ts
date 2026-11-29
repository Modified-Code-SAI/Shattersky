/**
 * A small live map of the player's own stronghold, for the call home: while
 * the player raids elsewhere and their stronghold is raided, it shows where
 * the raiders are, the buildings they have knocked down and the player's own
 * troops that fight them. The design asks for "a small live view of your
 * stronghold while you are away".
 *
 * It is drawn from above, turned the way the camera looks at home, so that a
 * spot on the map is where the player finds it when they go home. Only the
 * player's own island is drawn, which they can see anyway.
 */
import type { DataIndex } from '@shattersky/data';
import { fixedToFloat, type PlayerView, type WorldView } from '@shattersky/protocol';
import { footprintOf } from '../game/ground.ts';

/** How a building on the map is doing. */
export type HomePieceLook = 'whole' | 'hurt' | 'fallen';

/** A building, or a stretch of wall, on the map. In tiles, from the island's corner. */
export interface HomePiece {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly look: HomePieceLook;
  readonly wall: boolean;
}

/** A unit on the map: where it stands, in tiles. */
export interface HomeDot {
  readonly x: number;
  readonly y: number;
}

export interface HomeMapModel {
  /** The island fits in a square of this many tiles. */
  readonly size: number;
  readonly centreX: number;
  readonly centreY: number;
  /** Where buildings may stand, and the rim, as distances from the centre in tiles. */
  readonly buildRadius: number;
  readonly rimRadius: number;
  /**
   * How far to turn the map, in degrees, so that up on the map is up the
   * screen when the player goes home.
   */
  readonly turn: number;
  readonly pieces: readonly HomePiece[];
  /** The raiders on the island. */
  readonly raiders: readonly HomeDot[];
  /** The troops that guard it: the garrison, the Paragon and any phantoms. */
  readonly guards: readonly HomeDot[];
}

/** A building with less than this share of its hit points left is drawn as hurt. */
const HURT = 0.5;

/**
 * The map of the player's stronghold. `yaw` is the camera's yaw over it, in
 * radians, as the player left it. Null when the player has no island.
 */
export function homeMapOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  yaw: number,
): HomeMapModel | null {
  const island = world.islands.find((entry) => entry.owner === player.id);
  if (island === undefined) return null;
  const pieces: HomePiece[] = [];
  for (const structure of world.structures) {
    if (structure.island !== island.id) continue;
    const def = data.structure(structure.type);
    // A trap is too small to make out on so small a map.
    if (def === undefined || def.category === 'trap') continue;
    const size = footprintOf(def, structure.facing);
    const look: HomePieceLook =
      structure.state === 'destroyed'
        ? 'fallen'
        : structure.hp < structure.maxHp * HURT
          ? 'hurt'
          : 'whole';
    pieces.push({
      x: structure.tile.tx,
      y: structure.tile.ty,
      w: size.w,
      h: size.h,
      look,
      wall: def.category === 'wall',
    });
  }
  const raiders: HomeDot[] = [];
  const guards: HomeDot[] = [];
  for (const unit of world.units) {
    if (unit.island !== island.id) continue;
    const dot = { x: fixedToFloat(unit.pos.x), y: fixedToFloat(unit.pos.y) };
    // A raiding Paragon is a raider too. A partner's squad from the hall guards with the player's.
    const friend = world.players[unit.owner]?.team === player.team;
    if (unit.kind === 'raider' || !friend) raiders.push(dot);
    else guards.push(dot);
  }
  return {
    size: island.sizeTiles,
    centreX: fixedToFloat(island.centre.x),
    centreY: fixedToFloat(island.centre.y),
    buildRadius: fixedToFloat(island.buildRadius),
    rimRadius: fixedToFloat(island.rimRadius),
    // A camera at yaw 0 looks north, which is up the map before it is turned.
    turn: Math.round(((yaw * 180) / Math.PI) * 10) / 10,
    pieces,
    raiders,
    guards,
  };
}
