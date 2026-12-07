/**
 * What a building throws out as it comes down: which blocks, stones, beams
 * and roof tiles break loose, where, when and how fast.
 *
 * Nothing here draws or moves anything. It only decides. The pieces are then
 * tumbled by the physics in `debris-world.ts` and drawn by `debris.ts`. None
 * of it touches the game: the rubble is for the eye alone.
 */

/** The kinds of piece: masonry block, stone, timber beam, roof tile, and glowing crystal shard. */
export const PIECE_KINDS = ['block', 'stone', 'beam', 'tile', 'crystal'] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

/** Structures rich in sky-crystals that shatter into luminous crystal shards on collapse. */
export const CRYSTAL_STRUCTURES: ReadonlySet<string> = new Set([
  'starheart',
  'prismTower',
  'shardReliquary',
  'starOrrery',
  'researchSpire',
]);

/** One piece of rubble as it breaks loose. Distances are in tiles and times in seconds. */
export interface Piece {
  readonly kind: PieceKind;
  /** How long after the building begins to fall it breaks loose. */
  readonly after: number;
  /** Where its middle is when it does. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How wide, tall and deep it is. */
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  /** How fast it flies off. */
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** How fast it spins about each axis, in radians a second. */
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
  /** The way it is turned to begin with, about the vertical axis. */
  readonly yaw: number;
}

/** A building coming down. */
export interface Fall {
  /** The middle of its footprint on the ground. */
  readonly x: number;
  readonly z: number;
  /** Its size in tiles. */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /**
   * The way a tall building topples, as an angle on the ground from east
   * toward north, in radians. Null for one that crumples where it stands.
   */
  readonly topple: number | null;
  /** True for a piece of wall, which throws a few stones and no more. */
  readonly wall: boolean;
  /** Optional structure type id so crystal spires shed luminous crystal shards. */
  readonly structureType?: string;
}

/** How long a building takes to come down, which the pieces keep time with. */
export const FALL_SECONDS = 0.9;

/** How many pieces a building of a given size throws out, before any budget. */
export function piecesFor(fall: Fall): number {
  if (fall.wall) return 3;
  const wanted = Math.round(5 + fall.width * fall.depth * 1.4 + fall.height * 1.2);
  return Math.min(30, Math.max(8, wanted));
}

/** The size of one piece of a kind. `grown` is larger for the rubble of a large building. */
function sizeOf(kind: PieceKind, random: () => number, grown: number): [number, number, number] {
  switch (kind) {
    case 'block':
      return [
        (0.26 + random() * 0.2) * grown,
        (0.18 + random() * 0.14) * grown,
        (0.2 + random() * 0.16) * grown,
      ];
    case 'stone': {
      const size = (0.14 + random() * 0.14) * grown;
      return [size * (0.8 + random() * 0.5), size * (0.7 + random() * 0.4), size];
    }
    case 'beam':
      return [0.1 + random() * 0.04, 0.09 + random() * 0.04, (0.5 + random() * 0.45) * grown];
    case 'tile':
      return [0.2 + random() * 0.12, 0.045, 0.22 + random() * 0.12];
    case 'crystal': {
      const width = (0.14 + random() * 0.12) * grown;
      return [width, (0.34 + random() * 0.26) * grown, width];
    }
  }
}

function kindOf(fall: Fall, random: () => number): PieceKind {
  const pick = random();
  if (fall.wall) return pick < 0.6 ? 'stone' : 'block';
  if (fall.structureType !== undefined && CRYSTAL_STRUCTURES.has(fall.structureType)) {
    if (pick < 0.45) return 'crystal';
    if (pick < 0.72) return 'block';
    if (pick < 0.9) return 'stone';
    return 'tile';
  }
  if (pick < 0.4) return 'block';
  if (pick < 0.65) return 'stone';
  if (pick < 0.85) return 'beam';
  return 'tile';
}

/**
 * Decides every piece a falling building throws out. `most` is how many the
 * budget still has room for. The same building and the same `random` give the
 * same pieces.
 */
export function planFall(fall: Fall, random: () => number, most: number): Piece[] {
  const count = Math.min(piecesFor(fall), Math.max(0, Math.floor(most)));
  const pieces: Piece[] = [];
  const grown = Math.min(1.25, Math.max(0.85, 0.8 + Math.max(fall.width, fall.depth) * 0.08));
  const wayX = fall.topple === null ? 0 : Math.cos(fall.topple);
  const wayZ = fall.topple === null ? 0 : Math.sin(fall.topple);

  for (let i = 0; i < count; i++) {
    const kind = kindOf(fall, random);
    const [sx, sy, sz] = sizeOf(kind, random, grown);
    const angle = random() * Math.PI * 2;
    const out = Math.sqrt(random());
    // A toppled building leaves a quarter of its rubble at its stump. The
    // rest breaks loose along its length as it strikes the ground.
    const lying = fall.topple !== null && random() > 0.25;

    let x = fall.x + Math.cos(angle) * out * fall.width * 0.42;
    let z = fall.z + Math.sin(angle) * out * fall.depth * 0.42;
    let y = 0.25 + random() * Math.max(0.2, fall.height * 0.8);
    let after = random() * 0.5;
    let speed = 1.2 + random() * 2.6;
    let vx = Math.cos(angle) * speed;
    let vz = Math.sin(angle) * speed;
    let vy = 1.5 + random() * 3.5;

    if (lying) {
      const along = (0.15 + random() * 0.85) * fall.height;
      const across = (random() - 0.5) * Math.min(fall.width, fall.depth) * 0.8;
      x = fall.x + wayX * along - wayZ * across;
      z = fall.z + wayZ * along + wayX * across;
      y = 0.3 + random() * 0.6;
      after = FALL_SECONDS * (0.8 + random() * 0.22);
      // The top of the building is moving fastest when it lands, and throws furthest.
      speed = (1 + random() * 3) * (along / Math.max(0.5, fall.height));
      const scatter = (random() - 0.5) * 3;
      vx = wayX * speed - wayZ * scatter;
      vz = wayZ * speed + wayX * scatter;
      vy = 1.5 + random() * 3;
    } else if (fall.wall) {
      y = 0.2 + random() * 0.7;
      after = random() * 0.15;
      vx *= 0.7;
      vz *= 0.7;
      vy = 1 + random() * 2.2;
    }

    pieces.push({
      kind,
      after,
      x,
      y,
      z,
      sx,
      sy,
      sz,
      vx,
      vy,
      vz,
      wx: (random() - 0.5) * 12,
      wy: (random() - 0.5) * 8,
      wz: (random() - 0.5) * 12,
      yaw: random() * Math.PI * 2,
    });
  }
  return pieces;
}
