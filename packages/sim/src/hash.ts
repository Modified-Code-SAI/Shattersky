/**
 * The state checksum.
 *
 * `hashState` walks a piece of plain data and boils it down to one whole
 * number from 0 to 4294967295. Two machines whose simulations agree get the
 * same number. If they ever drift apart, the numbers differ and the game can
 * tell at once.
 *
 * The walk is strict on purpose. It refuses anything that could differ between
 * machines or get lost when saved: fractions, `undefined`, and anything that
 * is not plain data.
 */

function mix(hash: number, value: number): number {
  let k = Math.imul(value, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  let h = hash ^ k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function finish(hash: number, count: number): number {
  let h = hash ^ count;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const TAG_NULL = 1;
const TAG_FALSE = 2;
const TAG_TRUE = 3;
const TAG_NUMBER = 4;
const TAG_STRING = 5;
const TAG_LIST = 6;
const TAG_OBJECT = 7;

interface Walk {
  hash: number;
  count: number;
}

function feed(walk: Walk, value: number): void {
  walk.hash = mix(walk.hash, value);
  walk.count += 1;
}

function feedString(walk: Walk, text: string): void {
  feed(walk, text.length);
  for (let i = 0; i < text.length; i++) feed(walk, text.charCodeAt(i));
}

function formatTrail(trail: readonly (string | number)[]): string {
  let path = 'state';
  for (const step of trail) {
    path += typeof step === 'number' ? `[${step}]` : `.${step}`;
  }
  return path;
}

function visit(walk: Walk, value: unknown, trail: (string | number)[]): void {
  if (value === null) {
    feed(walk, TAG_NULL);
  } else if (typeof value === 'boolean') {
    feed(walk, value ? TAG_TRUE : TAG_FALSE);
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(
        `State holds ${value} at ${formatTrail(trail)}. Every number must be a whole number.`,
      );
    }
    feed(walk, TAG_NUMBER);
    // The low 32 bits, then whatever is above them.
    feed(walk, value >>> 0);
    feed(walk, Math.floor(value / 4294967296) | 0);
  } else if (typeof value === 'string') {
    feed(walk, TAG_STRING);
    feedString(walk, value);
  } else if (Array.isArray(value)) {
    feed(walk, TAG_LIST);
    feed(walk, value.length);
    for (let i = 0; i < value.length; i++) {
      trail.push(i);
      visit(walk, value[i], trail);
      trail.pop();
    }
  } else if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // Sorted, so the order fields were added in can never matter.
    const keys = Object.keys(record).sort();
    feed(walk, TAG_OBJECT);
    feed(walk, keys.length);
    for (const key of keys) {
      feedString(walk, key);
      trail.push(key);
      visit(walk, record[key], trail);
      trail.pop();
    }
  } else {
    throw new TypeError(`State holds a value of type ${typeof value} at ${formatTrail(trail)}.`);
  }
}

/** Boils plain data down to one whole number from 0 to 4294967295. */
export function hashState(value: unknown): number {
  const walk: Walk = { hash: 0x5ca77e25 | 0, count: 0 };
  visit(walk, value, []);
  return finish(walk.hash, walk.count);
}
