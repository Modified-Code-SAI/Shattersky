/**
 * A show for the look lab: the controls' marks laid on the meadow before the
 * gate, as the game draws them while the player builds or aims.
 * `?marks=build` and `?marks=raid` turn it on.
 *
 * - Build: the grid; a Bolt Turret in hand with the reach of its bolts; a Gale
 *   Horn in hand with its front and the wedge of its wind; a line of wall being
 *   painted, its last piece where it cannot stand; a building picked out under
 *   the pointer and one chosen.
 * - Raid: a squad's landing ring on the landing ground and the arrow to its
 *   first target, picked out; a ring where nothing can land; the reach of a
 *   power, the area it would hit, and one that cannot be used there.
 *
 * Nothing here is in the simulation. It is the same plain object the controls
 * hand the stage, so the lab draws the marks exactly as a match does.
 */
import type { DataIndex } from '@shattersky/data';
import type { Facing } from '@shattersky/protocol';
import type { GhostMark, OverlayState } from '../../game/overlay.ts';

export type MarksShowName = 'build' | 'raid';

export function isMarksShowName(name: string | null): name is MarksShowName {
  return name === 'build' || name === 'raid';
}

/**
 * The marks of one show. `centreX` and `centreZ` are the island's middle, and
 * `buildRadius` how far from it buildings may stand, all in tiles.
 */
export function marksShow(
  name: MarksShowName,
  data: DataIndex,
  centreX: number,
  centreZ: number,
  buildRadius: number,
): OverlayState {
  // Whole tiles on the meadow before the gate, measured from the island's middle.
  const tx = (dx: number): number => Math.floor(centreX) + dx;
  const ty = (dz: number): number => Math.floor(centreZ) + dz;
  const ghost = (type: string, x: number, z: number, facing: Facing, valid: boolean): GhostMark => {
    const def = data.structure(type);
    const w = def?.footprint.w ?? 1;
    const h = def?.footprint.h ?? 1;
    const turned = facing === 1 || facing === 3;
    return {
      structureType: type,
      tile: { tx: tx(x), ty: ty(z) },
      facing,
      size: turned ? { w: h, h: w } : { w, h },
      height: (def?.heightMilli ?? 1000) / 1000,
      valid,
    };
  };
  const reachOf = (type: string): number => (data.structure(type)?.weapon?.rangeMilli ?? 0) / 1000;

  if (name === 'build') {
    const turret = ghost('boltTurret', -6, 9, 0, true);
    const horn = ghost('galeHorn', 3, 9, 0, true);
    const walls = [-2, -1, 0, 1].map((x, i) => ghost('wall', x, 14, 0, i < 3));
    return {
      landings: [],
      arrow: null,
      highlights: [
        { structure: 1, tile: { tx: tx(-9), ty: ty(14) }, size: { w: 2, h: 2 }, tone: 'hover' },
        { structure: 2, tile: { tx: tx(5), ty: ty(14) }, size: { w: 2, h: 2 }, tone: 'selected' },
      ],
      ghosts: [turret, horn, ...walls],
      fronts: [{ x: tx(5), z: ty(10), facing: 0, tone: 'good' }],
      cones: [{ x: tx(4), z: ty(10), facing: 0, length: 6, width: 4, tone: 'good' }],
      reaches: [
        {
          x: tx(-5),
          z: ty(10),
          w: 2,
          h: 2,
          range: Math.max(2, reachOf('boltTurret')),
          blind: 1.2,
          tone: 'good',
        },
      ],
      rings: [],
      showGrid: true,
    };
  }

  // On the landing ground, in front of the gate, and a little to one side.
  const out = buildRadius + 1.2;
  const landX = centreX + out * Math.cos(1.2);
  const landZ = centreZ + out * Math.sin(1.2);
  return {
    landings: [
      { x: landX, z: landZ, valid: true },
      { x: centreX + out * Math.cos(1.9), z: centreZ + out * Math.sin(1.9), valid: false },
    ],
    arrow: { fromX: landX, fromZ: landZ, toX: tx(2) + 1, toZ: ty(9) + 1 },
    highlights: [
      { structure: 3, tile: { tx: tx(2), ty: ty(8) }, size: { w: 2, h: 2 }, tone: 'target' },
    ],
    ghosts: [],
    fronts: [],
    cones: [],
    reaches: [],
    rings: [
      { x: tx(-5), z: ty(11), radius: 7, tone: 'range' },
      { x: tx(-5), z: ty(11), radius: 2.5, tone: 'cast' },
      { x: tx(-11), z: ty(5), radius: 2, tone: 'blocked' },
    ],
    showGrid: false,
  };
}
