/**
 * What floats in the distance: the neighbouring islands, and the small islets
 * of rock that drift between them and yours.
 *
 * Nothing here draws anything. It only decides where each one goes and how
 * big it is. `backdrop-shape.ts` gives them their shapes and `backdrop.ts`
 * draws them. None of it is in the game: nobody can land on a far island or
 * stand on an islet. They are there so that your island is one of several in
 * a wide sky.
 */
import { seededRandom } from '../noise.ts';

/** The island the far view is laid out around. */
export interface Home {
  readonly centreX: number;
  readonly centreZ: number;
  readonly rimRadius: number;
  /** Chooses the layout. The same seed always gives the same far view. */
  readonly seed: number;
}

/** One thing floating in the distance. Distances are in tiles. */
export interface Floating {
  readonly kind: 'island' | 'islet';
  /** The middle of its top. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How far it reaches from its middle. */
  readonly radius: number;
  /** How far it rises and sinks as it floats, and where in that it begins (0 to a full turn). */
  readonly bob: number;
  readonly phase: number;
  /** Chooses its own shape. */
  readonly seed: number;
}

/** A match has at most four Wardens, so at most three neighbours. */
export const NEIGHBOURS = 3;
/** Nothing floats nearer to your island's rim than this. */
export const CLEAR_OF_RIM = 12;
/**
 * A neighbour is an island like yours: level ground out to a rim, and wooded
 * shoulders beyond it. This is how far the shoulders are counted as reaching.
 */
export const NEIGHBOUR_SHOULDER = 8;
/** A neighbour's middle is this far from yours, at the nearest and the furthest. */
const NEIGHBOUR_NEAREST = 112;
const NEIGHBOUR_FURTHEST = 168;
/** Islets drift in a band that reaches this far past your rim. */
const ISLET_BAND = 72;
const ISLETS_NEAR_HOME = 12;
const ISLETS_KEPT_NEAR = 4;
const ISLETS_BY_NEIGHBOUR = 2;
/** Every islet's top is at least this far below your ground, so none ever hides it. */
const ISLET_BELOW = 3;
/** Things keep this much air between them, as a share of their sizes, and in tiles. */
const AIR_SHARE = 1.3;
const AIR = 2;

/** Lays out the far view round an island. */
export function planBackdrop(home: Home): Floating[] {
  const random = seededRandom(home.seed * 31 + 7);
  const placed: Floating[] = [];
  const between = (low: number, high: number): number => low + random() * (high - low);
  const ownSeed = (): number => Math.floor(random() * 1_000_000) + 1;
  const clear = (x: number, z: number, radius: number): boolean => {
    const fromHome = Math.hypot(x - home.centreX, z - home.centreZ);
    if (fromHome - radius < home.rimRadius + CLEAR_OF_RIM) return false;
    return placed.every((other) => {
      const apart = Math.hypot(x - other.x, z - other.z);
      return apart >= (radius + other.radius) * AIR_SHARE + AIR;
    });
  };

  // The neighbours: spread round the compass, each a little off its even place.
  const neighbours: Floating[] = [];
  const first = random() * Math.PI * 2;
  for (let i = 0; i < NEIGHBOURS; i++) {
    const bearing = first + (i / NEIGHBOURS) * Math.PI * 2 + between(-0.32, 0.32);
    const away = between(NEIGHBOUR_NEAREST, NEIGHBOUR_FURTHEST);
    const neighbour: Floating = {
      kind: 'island',
      x: home.centreX + Math.cos(bearing) * away,
      // Some ride higher than yours and some lower.
      y: between(-17, 4),
      z: home.centreZ + Math.sin(bearing) * away,
      // About the size of yours.
      radius: home.rimRadius * between(0.84, 1.1) + NEIGHBOUR_SHOULDER,
      // Something that large hardly stirs.
      bob: between(0.15, 0.3),
      phase: random() * Math.PI * 2,
      seed: ownSeed(),
    };
    neighbours.push(neighbour);
    placed.push(neighbour);
  }

  const islet = (x: number, y: number, z: number, radius: number): Floating => ({
    kind: 'islet',
    x,
    y,
    z,
    radius,
    bob: between(0.25, 0.6),
    phase: random() * Math.PI * 2,
    seed: ownSeed(),
  });

  // Round your own island: small ones near, larger ones further out. The
  // first few are kept near, so that there is always something in the middle
  // distance.
  for (let made = 0, tries = 0; made < ISLETS_NEAR_HOME && tries < 400; tries++) {
    const bearing = random() * Math.PI * 2;
    const out = made < ISLETS_KEPT_NEAR ? random() * 0.3 : 0.3 + random() * 0.7;
    const radius = between(2, 3.4) + out * between(0.4, 3.4);
    const away = home.rimRadius + CLEAR_OF_RIM + radius + out * ISLET_BAND;
    const x = home.centreX + Math.cos(bearing) * away;
    const z = home.centreZ + Math.sin(bearing) * away;
    const y = -ISLET_BELOW - random() * (8 + out * 16);
    if (!clear(x, z, radius)) continue;
    placed.push(islet(x, y, z, radius));
    made += 1;
  }

  // And a couple in attendance on each neighbour.
  for (const neighbour of neighbours) {
    for (let made = 0, tries = 0; made < ISLETS_BY_NEIGHBOUR && tries < 80; tries++) {
      const bearing = random() * Math.PI * 2;
      const radius = between(3.5, 8);
      const away = neighbour.radius + radius + between(6, 26);
      const x = neighbour.x + Math.cos(bearing) * away;
      const z = neighbour.z + Math.sin(bearing) * away;
      const y = Math.min(-ISLET_BELOW, neighbour.y - between(1, 12));
      if (!clear(x, z, radius)) continue;
      placed.push(islet(x, y, z, radius));
      made += 1;
    }
  }
  return placed;
}
