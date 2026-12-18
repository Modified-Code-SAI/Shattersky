import { describe, expect, it } from 'vitest';
import {
  ELEVATED_RANGE_BONUS_PERMILLE,
  FLAT_RANGE_BONUS_PERMILLE,
  elevationAtTile,
  isFootprintWalkableInTopology,
  isTileWalkableInTopology,
  rangeBonusPermilleAt,
} from './topologies.ts';

describe('Tactical Island Topologies', () => {
  const SIZE = 44;

  it('plateau treats all in-bounds tiles as flat walkable ground and rejects out-of-bounds', () => {
    expect(isTileWalkableInTopology('plateau', SIZE, 0, 0)).toBe(true);
    expect(isTileWalkableInTopology('plateau', SIZE, 22, 22)).toBe(true);
    expect(isTileWalkableInTopology('plateau', SIZE, 43, 43)).toBe(true);
    expect(isTileWalkableInTopology('plateau', SIZE, -1, 22)).toBe(false);
    expect(isTileWalkableInTopology('plateau', SIZE, 22, 44)).toBe(false);
    expect(isTileWalkableInTopology('plateau', SIZE, 10.5, 10)).toBe(false);

    expect(elevationAtTile('plateau', SIZE, 22, 30)).toBe(0);
    expect(rangeBonusPermilleAt('plateau', SIZE, 22, 30)).toBe(FLAT_RANGE_BONUS_PERMILLE);
  });

  it('twinBridge carves a central chasm spanned by exactly two 4-tile bridges', () => {
    // Central chasm runs across ty = 20..23; centre and outer flanks are unwalkable.
    for (const ty of [20, 21, 22, 23]) {
      expect(isTileWalkableInTopology('twinBridge', SIZE, 22, ty)).toBe(false);
      expect(isTileWalkableInTopology('twinBridge', SIZE, 5, ty)).toBe(false);
      expect(isTileWalkableInTopology('twinBridge', SIZE, 38, ty)).toBe(false);

      // Count contiguous walkable spans across this chasm row.
      const walkableXs: number[] = [];
      for (let tx = 0; tx < SIZE; tx += 1) {
        if (isTileWalkableInTopology('twinBridge', SIZE, tx, ty)) walkableXs.push(tx);
      }
      // Exactly two 4-tile bridges = 8 walkable tiles across the chasm.
      expect(walkableXs).toEqual([12, 13, 14, 15, 28, 29, 30, 31]);
    }

    // North and south halves are walkable and flat.
    expect(isTileWalkableInTopology('twinBridge', SIZE, 22, 10)).toBe(true);
    expect(isTileWalkableInTopology('twinBridge', SIZE, 22, 30)).toBe(true);
    expect(elevationAtTile('twinBridge', SIZE, 22, 30)).toBe(0);
    expect(rangeBonusPermilleAt('twinBridge', SIZE, 22, 30)).toBe(1000);
  });

  it('craterRim carves a sunken central pit and outer trench with 4 cardinal choke approaches', () => {
    // Sunken central pit around (22, 22) is unwalkable.
    expect(isTileWalkableInTopology('craterRim', SIZE, 21, 21)).toBe(false);
    expect(isTileWalkableInTopology('craterRim', SIZE, 22, 22)).toBe(false);
    expect(isTileWalkableInTopology('craterRim', SIZE, 22, 24)).toBe(false);

    // Inner crater rim ring around the pit is walkable.
    expect(isTileWalkableInTopology('craterRim', SIZE, 21, 30)).toBe(true);
    expect(isTileWalkableInTopology('craterRim', SIZE, 21, 13)).toBe(true);
    expect(isTileWalkableInTopology('craterRim', SIZE, 13, 21)).toBe(true);
    expect(isTileWalkableInTopology('craterRim', SIZE, 30, 21)).toBe(true);

    // Diagonal outer trench (r ~ 13.4 tiles from centre) is unwalkable.
    expect(isTileWalkableInTopology('craterRim', SIZE, 31, 31)).toBe(false);
    expect(isTileWalkableInTopology('craterRim', SIZE, 12, 31)).toBe(false);
    expect(isTileWalkableInTopology('craterRim', SIZE, 31, 12)).toBe(false);
    expect(isTileWalkableInTopology('craterRim', SIZE, 12, 12)).toBe(false);

    // All 4 cardinal choke approaches across the trench (r ~ 13.5) are walkable.
    expect(isTileWalkableInTopology('craterRim', SIZE, 21, 35)).toBe(true); // North
    expect(isTileWalkableInTopology('craterRim', SIZE, 21, 8)).toBe(true); // South
    expect(isTileWalkableInTopology('craterRim', SIZE, 35, 21)).toBe(true); // East
    expect(isTileWalkableInTopology('craterRim', SIZE, 8, 21)).toBe(true); // West

    // Outer landing ring remains walkable and flat.
    expect(isTileWalkableInTopology('craterRim', SIZE, 22, 41)).toBe(true);
    expect(elevationAtTile('craterRim', SIZE, 21, 30)).toBe(0);
    expect(rangeBonusPermilleAt('craterRim', SIZE, 21, 30)).toBe(1000);
  });

  it('terracedOverlook creates a scarp with twin ramps and an elevated north citadel terrace (+15% range)', () => {
    // Southern lower ground is walkable and flat (elevation 0, 1000 permille).
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 22, 12)).toBe(true);
    expect(elevationAtTile('terracedOverlook', SIZE, 22, 12)).toBe(0);
    expect(rangeBonusPermilleAt('terracedOverlook', SIZE, 22, 12)).toBe(FLAT_RANGE_BONUS_PERMILLE);

    // Scarp wall at ty = 24 blocks direct ascent except on the two 4-tile ramps.
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 22, 24)).toBe(false);
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 10, 24)).toBe(false);
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 15, 24)).toBe(true); // West ramp
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 27, 24)).toBe(true); // East ramp
    expect(elevationAtTile('terracedOverlook', SIZE, 22, 24)).toBe(0);

    // Elevated north citadel terrace (ty >= 25) grants elevation 1 and 1150 (+15%) range bonus.
    expect(isTileWalkableInTopology('terracedOverlook', SIZE, 22, 28)).toBe(true);
    expect(elevationAtTile('terracedOverlook', SIZE, 22, 28)).toBe(1);
    expect(rangeBonusPermilleAt('terracedOverlook', SIZE, 22, 28)).toBe(
      ELEVATED_RANGE_BONUS_PERMILLE,
    );
    expect(rangeBonusPermilleAt('terracedOverlook', SIZE, 22, 28)).toBe(1150);
  });

  it('checks multi-tile footprints cleanly against topology walkability', () => {
    // 4x4 Starheart at (20, 20) overlaps the twinBridge chasm and craterRim pit.
    expect(isFootprintWalkableInTopology('plateau', SIZE, { tx: 20, ty: 20 }, { w: 4, h: 4 })).toBe(
      true,
    );
    expect(
      isFootprintWalkableInTopology('twinBridge', SIZE, { tx: 20, ty: 20 }, { w: 4, h: 4 }),
    ).toBe(false);
    expect(
      isFootprintWalkableInTopology('craterRim', SIZE, { tx: 20, ty: 20 }, { w: 4, h: 4 }),
    ).toBe(false);
    // 4x4 Starheart at (20, 28) is walkable across every topology.
    for (const topo of ['plateau', 'twinBridge', 'craterRim', 'terracedOverlook'] as const) {
      expect(isFootprintWalkableInTopology(topo, SIZE, { tx: 20, ty: 28 }, { w: 4, h: 4 })).toBe(
        true,
      );
    }
  });
});
