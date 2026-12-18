/**
 * Shattersky 2.0: Deterministic Tactical Island Topologies.
 *
 * PvP matches always run on the standardized `'plateau'` topology for 100%
 * blueprint compatibility. Expedition and Campaign islands may additionally
 * use `'twinBridge'`, `'craterRim'`, or `'terracedOverlook'`, introducing
 * chasms, bridge choke points, sunken pits, and elevated overlooking terraces
 * using pure integer tile arithmetic (zero floats, zero RNG).
 */
import type { IslandTopologyId, TilePos } from '@shattersky/protocol';

/** Range multiplier permille on flat ground (100%). */
export const FLAT_RANGE_BONUS_PERMILLE = 1000;

/** Range multiplier permille on an elevated citadel terrace (+15% range). */
export const ELEVATED_RANGE_BONUS_PERMILLE = 1150;

function inBounds(sizeTiles: number, tx: number, ty: number): boolean {
  return (
    Number.isSafeInteger(sizeTiles) &&
    sizeTiles > 0 &&
    Number.isSafeInteger(tx) &&
    Number.isSafeInteger(ty) &&
    tx >= 0 &&
    ty >= 0 &&
    tx < sizeTiles &&
    ty < sizeTiles
  );
}

/**
 * Returns true when tile `(tx, ty)` is walkable ground under `topology`.
 *
 * - `'plateau'`: flat standardized island; every in-bounds tile is walkable.
 * - `'twinBridge'`: central 4-tile east-west chasm bridged by two symmetric
 *   4-tile spans (west and east of centre).
 * - `'craterRim'`: unwalkable sunken central pit surrounded by a walkable
 *   crater rim, ringed by an outer fissure crossed by 4 cardinal choke bridges
 *   (north, south, east, west).
 * - `'terracedOverlook'`: southern flat approach separated from the elevated
 *   northern citadel terrace by a sheer scarp line pierced by two 4-tile ramps.
 */
export function isTileWalkableInTopology(
  topology: IslandTopologyId,
  sizeTiles: number,
  tx: number,
  ty: number,
): boolean {
  if (!inBounds(sizeTiles, tx, ty)) return false;

  const half = sizeTiles >> 1;

  switch (topology) {
    case 'plateau':
      return true;

    case 'twinBridge': {
      const inChasm = ty >= half - 2 && ty < half + 2;
      if (!inChasm) return true;
      const bridgeOffset = Math.max(4, Math.trunc(sizeTiles / 5));
      const onWestBridge = tx >= half - bridgeOffset - 2 && tx < half - bridgeOffset + 2;
      const onEastBridge = tx >= half + bridgeOffset - 2 && tx < half + bridgeOffset + 2;
      return onWestBridge || onEastBridge;
    }

    case 'craterRim': {
      // Measure from island centre in exact half-tile integer units.
      const dx2 = 2 * tx + 1 - sizeTiles;
      const dy2 = 2 * ty + 1 - sizeTiles;
      const distSq4 = dx2 * dx2 + dy2 * dy2;

      const pitR2 = Math.max(4, Math.trunc((sizeTiles * 10) / 44));
      if (distSq4 < pitR2 * pitR2) return false;

      const trenchIn2 = Math.max(pitR2 + 4, Math.trunc((sizeTiles * 24) / 44));
      const trenchOut2 = Math.max(trenchIn2 + 4, Math.trunc((sizeTiles * 30) / 44));
      if (distSq4 >= trenchIn2 * trenchIn2 && distSq4 < trenchOut2 * trenchOut2) {
        const chokeHalf2 = Math.max(2, Math.trunc((sizeTiles * 4) / 44));
        return Math.abs(dx2) <= chokeHalf2 || Math.abs(dy2) <= chokeHalf2;
      }
      return true;
    }

    case 'terracedOverlook': {
      const cliffY = half + 2;
      if (ty !== cliffY) return true;
      const rampOffset = Math.max(4, Math.trunc(sizeTiles / 7));
      const onWestRamp = tx >= half - rampOffset - 2 && tx < half - rampOffset + 2;
      const onEastRamp = tx >= half + rampOffset - 2 && tx < half + rampOffset + 2;
      return onWestRamp || onEastRamp;
    }
  }
}

/**
 * Returns the discrete elevation tier of tile `(tx, ty)`: `1` on the elevated
 * northern citadel terrace of `'terracedOverlook'`, and `0` everywhere else.
 */
export function elevationAtTile(
  topology: IslandTopologyId,
  sizeTiles: number,
  tx: number,
  ty: number,
): 0 | 1 {
  if (topology !== 'terracedOverlook') return 0;
  if (!isTileWalkableInTopology(topology, sizeTiles, tx, ty)) return 0;
  const cliffY = (sizeTiles >> 1) + 2;
  return ty > cliffY ? 1 : 0;
}

/**
 * Returns the permille weapon-range multiplier for a unit or defense standing
 * on tile `(tx, ty)`: `1150` (+15% range) on elevated terrace tiles and `1000`
 * on flat tiles.
 */
export function rangeBonusPermilleAt(
  topology: IslandTopologyId,
  sizeTiles: number,
  tx: number,
  ty: number,
): number {
  return elevationAtTile(topology, sizeTiles, tx, ty) === 1
    ? ELEVATED_RANGE_BONUS_PERMILLE
    : FLAT_RANGE_BONUS_PERMILLE;
}

/**
 * Returns true when every tile of a structure footprint lies on walkable ground
 * in `topology`.
 */
export function isFootprintWalkableInTopology(
  topology: IslandTopologyId,
  sizeTiles: number,
  tile: TilePos,
  size: { readonly w: number; readonly h: number },
): boolean {
  for (let dy = 0; dy < size.h; dy += 1) {
    for (let dx = 0; dx < size.w; dx += 1) {
      if (!isTileWalkableInTopology(topology, sizeTiles, tile.tx + dx, tile.ty + dy)) {
        return false;
      }
    }
  }
  return true;
}
