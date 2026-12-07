/**
 * Lightweight client-side profanity and name moderation filter for public
 * Warden names and Community Stronghold titles.
 *
 * Keeps public galleries and leaderboards friendly without rejecting ordinary
 * creative names.
 */

const BLOCKED_WORDS: readonly string[] = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'kike',
  'chink',
  'spic',
  'whore',
  'slut',
  'nazi',
  'hitler',
  'rape',
];

const LEET_MAP: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

function normaliseForCheck(raw: string): string {
  const lowered = raw.toLowerCase();
  let out = '';
  for (const ch of lowered) {
    out += LEET_MAP[ch] ?? ch;
  }
  return out.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ');
}

/** Returns true when `text` contains a blocked slur or severe profanity. */
export function containsProfanity(text: string): boolean {
  const clean = normaliseForCheck(text);
  const compact = clean.replace(/\s+/g, '');
  for (const word of BLOCKED_WORDS) {
    if (clean.split(' ').includes(word)) return true;
    if (word.length >= 5 && compact.includes(word)) return true;
  }
  return false;
}

/** Replaces blocked words with stars while preserving safe text, or returns null when empty. */
export function moderatePublicText(text: string): string {
  if (!containsProfanity(text)) return text;
  let result = text;
  for (const word of BLOCKED_WORDS) {
    const pattern = new RegExp(word, 'gi');
    result = result.replace(pattern, '*'.repeat(word.length));
  }
  return result;
}
