/**
 * The marks the controls draw on the world: where a squad will land, what it
 * will go for, where a building will stand.
 *
 * The controls describe them afresh every frame as one plain object, and
 * something else draws that object: the stage, in the game's own look (see
 * render/marks/marks.ts).
 */
import type {
  EntityId,
  Facing,
  StructureTypeId,
  TeamPingKind,
  TilePos,
} from '@shattersky/protocol';

/** A ring on the ground where a squad or a Paragon will come down. */
export interface LandingMark {
  readonly x: number;
  readonly z: number;
  /** False when nothing can land there. */
  readonly valid: boolean;
}

/** An arrow along the ground, from a landing spot to its first target. */
export interface ArrowMark {
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
}

/** Why a structure is picked out. */
export type HighlightTone = 'hover' | 'selected' | 'target' | 'guide';

export interface HighlightMark {
  readonly structure: EntityId;
  /** The ground it covers, so a simple drawing needs no lookup. */
  readonly tile: TilePos;
  readonly size: { readonly w: number; readonly h: number };
  readonly tone: HighlightTone;
}

/** A structure that is not there yet: a piece in hand, or one tile of wall being painted. */
export interface GhostMark {
  readonly structureType: StructureTypeId;
  readonly tile: TilePos;
  readonly facing: Facing;
  readonly size: { readonly w: number; readonly h: number };
  /** How tall the real thing is, in tiles. */
  readonly height: number;
  /** False when it cannot stand there. */
  readonly valid: boolean;
}

/**
 * An arrow on the ground at the front of a structure whose front matters: the
 * way a Launch Plate throws, the side a Garrison Hall's door is on, or the way
 * a Gale Horn blows.
 */
export interface FrontMark {
  /** The middle of the side the structure faces, in tiles. */
  readonly x: number;
  readonly z: number;
  /** The way out from that side. */
  readonly facing: Facing;
  /** A piece in hand that fits, one that does not, or a structure that stands. */
  readonly tone: 'good' | 'bad' | 'selected';
}

/**
 * A wedge on the ground: all that a weapon which never turns can reach, such
 * as a Gale Horn's wind. It starts as a point and widens to its far end.
 */
export interface ConeMark {
  /** The point it starts from, in tiles: the middle of the structure. */
  readonly x: number;
  readonly z: number;
  /** The way it goes. */
  readonly facing: Facing;
  /** How far it goes from that point, and how wide it is at its far end, in tiles. */
  readonly length: number;
  readonly width: number;
  /** A piece in hand that fits, one that does not, or a structure that stands. */
  readonly tone: 'good' | 'bad' | 'selected';
}

/**
 * The reach of a defense whose weapon turns to its target: a line around the
 * structure, as far from its edge as the weapon reaches. A weapon with a
 * blind spot has a second, fainter line where the blind spot ends.
 */
export interface ReachMark {
  /** The middle of the structure, and its size as it stands, in tiles. */
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  /** How far from the structure's edge the weapon reaches. */
  readonly range: number;
  /** Nothing closer to its edge than this is hit. Zero for no blind spot. */
  readonly blind: number;
  /** A piece in hand that fits, one that does not, or a structure that stands. */
  readonly tone: 'good' | 'bad' | 'selected';
}

/** A circle on the ground: the reach of a power, or a live tutorial beacon. */
export interface RingMark {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly tone: 'cast' | 'range' | 'blocked' | 'guide';
}

/** A glowing tactical tether on the ground connecting two synergistic structures. */
export interface SynergyLinkMark {
  readonly kind: 'forgeLink' | 'bastionRampart' | 'heartwellAura' | 'garrisonWatch';
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
  /** True when previewing a piece in hand before dropping it. */
  readonly preview?: boolean;
}

/** A pulsing 3D tactical ping beacon dropped by a teammate on the island. */
export interface PingMark {
  readonly x: number;
  readonly z: number;
  readonly kind: TeamPingKind;
  /** Milliseconds remaining before fade-out (0..6000). */
  readonly remainingMs: number;
}

/** A drag-to-select wall rectangle on the tile grid. */
export interface SelectionBoxMark {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface OverlayState {
  readonly landings: readonly LandingMark[];
  readonly arrow: ArrowMark | null;
  readonly highlights: readonly HighlightMark[];
  readonly ghosts: readonly GhostMark[];
  readonly fronts: readonly FrontMark[];
  readonly cones: readonly ConeMark[];
  readonly reaches: readonly ReachMark[];
  readonly rings: readonly RingMark[];
  /** Active or previewed stronghold adjacency synergy beams on the ground. */
  readonly synergyLinks?: readonly SynergyLinkMark[];
  /** Live 3D tactical team pings on the viewed island. */
  readonly pings?: readonly PingMark[];
  /** Active drag-selection rectangle for multi-wall selection. */
  readonly selectionBox?: SelectionBoxMark | null;
  /** True while building, when the tile grid should stand out. */
  readonly showGrid: boolean;
}

export const NO_OVERLAY: OverlayState = {
  landings: [],
  arrow: null,
  highlights: [],
  ghosts: [],
  fronts: [],
  cones: [],
  reaches: [],
  rings: [],
  synergyLinks: [],
  pings: [],
  selectionBox: null,
  showGrid: false,
};

/** Something that can draw an `OverlayState`. */
export interface OverlayView {
  show(state: OverlayState, seconds: number): void;
}
