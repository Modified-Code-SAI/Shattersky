/** What the match server's refusals mean, in plain words. */
import type { NetErrorReason } from '@shattersky/protocol';

/**
 * Why the server refused, in plain words. The server sends a short word. The
 * list is exhaustive on purpose: a new reason fails the type check until it
 * has its sentence.
 */
const REASONS: Record<NetErrorReason, string> = {
  badMessage: 'The match server did not understand this game. Reload the page and try again.',
  // Just after a change to the game, the page or the server is still the old one for a few minutes.
  wrongVersion:
    'A new version of the game is being published. Reload the page in a few minutes and try again.',
  // A wrong code, or two pages of different versions: the server keeps their matches apart.
  noSuchMatch:
    'There is no match with that code. Check the code. If it is right, both of you reload the page and make the match again.',
  matchFull: 'That match is full.',
  matchStarted: 'That match has already started.',
  badToken: 'The match server no longer knows your seat in that match.',
  notHost: 'Only the Warden who made the match can start it.',
  needsPlayers: 'Every seat needs a Warden before the match can start.',
  seatTaken: 'That seat is taken.',
  serverBusy: 'The match server is full right now. Try again in a minute.',
  matchOver: 'That match is over.',
};

/** A reason from the server as a sentence. */
export function reasonInWords(reason: NetErrorReason): string {
  // A server newer than this page may send a word this page has no sentence for.
  return (
    (REASONS as Record<string, string | undefined>)[reason] ?? `The match server said: ${reason}.`
  );
}
