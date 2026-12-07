/**
 * Repeatable noise for building shapes on the processor: island rock, where
 * grass grows, where a rock sits. The same seed always gives the same shape,
 * so every player sees the same island.
 *
 * This is drawing code, not simulation code, so ordinary fractions are fine
 * here. Nothing in this file feeds back into the game.
 */

/** A small, fast random number generator. Returns a function that yields 0 to 1. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes three whole numbers into one well-scrambled whole number. */
function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function smooth(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const INV_HALF_UINT32 = 1 / 2147483648;

/** Smooth noise in three dimensions. Returns -1 to 1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const zf = smooth(z - zi);
  const c000 = hash3(xi, yi, zi, seed) * INV_HALF_UINT32 - 1;
  const c100 = hash3(xi + 1, yi, zi, seed) * INV_HALF_UINT32 - 1;
  const c010 = hash3(xi, yi + 1, zi, seed) * INV_HALF_UINT32 - 1;
  const c110 = hash3(xi + 1, yi + 1, zi, seed) * INV_HALF_UINT32 - 1;
  const c001 = hash3(xi, yi, zi + 1, seed) * INV_HALF_UINT32 - 1;
  const c101 = hash3(xi + 1, yi, zi + 1, seed) * INV_HALF_UINT32 - 1;
  const c011 = hash3(xi, yi + 1, zi + 1, seed) * INV_HALF_UINT32 - 1;
  const c111 = hash3(xi + 1, yi + 1, zi + 1, seed) * INV_HALF_UINT32 - 1;
  const x00 = mix(c000, c100, xf);
  const x10 = mix(c010, c110, xf);
  const x01 = mix(c001, c101, xf);
  const x11 = mix(c011, c111, xf);
  return mix(mix(x00, x10, yf), mix(x01, x11, yf), zf);
}

/** Smooth noise in two dimensions. Returns -1 to 1. */
export function noise2(x: number, y: number, seed = 0): number {
  return noise3(x, y, 0.5, seed);
}

/** Several layers of noise added together, each finer and fainter. Returns about -1 to 1. */
export function fbm3(x: number, y: number, z: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(x * frequency, y * frequency, z * frequency, seed + i * 131) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / total;
}

/** Layered noise with sharp creases, good for rock ridges. Returns 0 to 1. */
export function ridged3(x: number, y: number, z: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3(x * frequency, y * frequency, z * frequency, seed + i * 71));
    sum += n * n * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.11;
  }
  return sum / total;
}

/**
 * Cell noise: the distance to the nearest of a scatter of points, and a
 * random value that names that point's cell. Used for boulders and cracks.
 */
export function cells3(
  x: number,
  y: number,
  z: number,
  seed = 0,
): { distance: number; second: number; id: number } {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let nearest = Infinity;
  let second = Infinity;
  let id = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = xi + dx;
        const cy = yi + dy;
        const cz = zi + dz;
        const h = hash3(cx, cy, cz, seed);
        const px = cx + (h & 1023) / 1023;
        const py = cy + ((h >>> 10) & 1023) / 1023;
        const pz = cz + ((h >>> 20) & 1023) / 1023;
        const d = Math.hypot(px - x, py - y, pz - z);
        if (d < nearest) {
          second = nearest;
          nearest = d;
          id = h / 4294967296;
        } else if (d < second) {
          second = d;
        }
      }
    }
  }
  return { distance: nearest, second, id };
}

/** Clamps `value` to the range from `low` to `high`. */
export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** 0 below `low`, 1 above `high`, and a smooth ramp between. */
export function smoothstep(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}
