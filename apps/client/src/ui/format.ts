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

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

/** An Ascension tier in Roman numerals, as the design writes them. */
export function roman(tier: number): string {
  return ROMAN[tier - 1] ?? String(tier);
}

/** Large amounts in short form: 12,400 becomes `12.4k`. */
export function amount(value: number): string {
  if (value < 10_000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 100_000 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}m`;
}
