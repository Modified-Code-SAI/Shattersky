/**
 * Small helpers for writing numbers the way the interface shows them.
 */

/** Minutes and seconds: 125 becomes `2:05`. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Eight capital hex digits, as checksums are written. */
export function hex(value: number): string {
  return value.toString(16).toUpperCase().padStart(8, '0');
}

const ROMAN_PARTS: readonly (readonly [number, string])[] = [
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** An Ascension tier or Endless stage in Roman numerals, as the design writes them. */
export function roman(tier: number): string {
  const n = Math.trunc(tier);
  if (!Number.isFinite(n) || n < 1 || n >= 400) return String(tier);
  let left = n;
  let out = '';
  for (const [value, glyph] of ROMAN_PARTS) {
    while (left >= value) {
      out += glyph;
      left -= value;
    }
  }
  return out;
}

/** Large amounts in short form: 12,400 becomes `12.4k`. */
export function amount(value: number): string {
  if (value < 10_000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 100_000 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}m`;
}

/** Formats a singular or plural count phrase. */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Uppercases the first character of a string. */
export function capital(text: string): string {
  return text === '' ? '' : text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** Health meter colour tone from a [0, 1] health ratio. */
export function hpTone(share: number): 'critical' | 'warn' | 'healthy' {
  return share <= 0.35 ? 'critical' : share < 0.75 ? 'warn' : 'healthy';
}

/** Returns the single blocking reason shared by every card, or null if mixed/unblocked. */
export function sharedReason(cards: readonly { readonly blocked: string | null }[]): string | null {
  if (cards.length === 0) return null;
  const first = cards[0]?.blocked ?? null;
  if (first === null) return null;
  return cards.every((card) => card.blocked === first) ? first : null;
}
