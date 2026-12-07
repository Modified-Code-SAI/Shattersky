/**
 * Everything the account asks of the online service, in one place: who is
 * signed in, and one saved document for each Warden.
 *
 * The real service is Firebase (`firebase.ts`). It is only loaded when a
 * player signs in, so the game starts and plays with no network at all. The
 * tests use a stand-in that keeps the documents in memory.
 */

/** Who is signed in. */
export interface CloudUser {
  /** The id the service gave this player. It never changes, and it names their saved document. */
  readonly uid: string;
  /** The name their sign-in carries, such as the one on their Google account. Null for a guest. */
  readonly name: string | null;
  /** True for a guest: an account with no sign-in behind it, which lives in one browser. */
  readonly guest: boolean;
}

/** Why the service did not do what it was asked. */
export type CloudFailure =
  /** The player closed the sign-in window. */
  | 'cancelled'
  /** The browser would not open the sign-in window. */
  | 'blocked'
  /** The network or the service could not be reached. */
  | 'unreachable'
  /** The service answered, and said no. */
  | 'refused';

export class CloudError extends Error {
  readonly failure: CloudFailure;

  constructor(failure: CloudFailure, message: string) {
    super(message);
    this.name = 'CloudError';
    this.failure = failure;
  }
}

/** What went wrong, for anything that was thrown. An unknown error counts as unreachable. */
export function failureOf(error: unknown): CloudFailure {
  return error instanceof CloudError ? error.failure : 'unreachable';
}

export interface Cloud {
  /**
   * Tells the listener who is signed in: once as soon as the service knows,
   * and again whenever it changes. Returns a function that stops it.
   */
  watch(listener: (user: CloudUser | null) => void): () => void;
  /**
   * Opens the Google sign-in window. A guest who signs in keeps their guest
   * account and its saved document, unless that Google account already has
   * one of its own: then they are signed in to that.
   */
  signInWithGoogle(): Promise<CloudUser>;
  /** Signs in as a guest, for a player who goes online without an account. */
  signInAsGuest(): Promise<CloudUser>;
  signOut(): Promise<void>;
  /** A Warden's saved document as it was written, or null when they have none. */
  load(uid: string): Promise<unknown>;
  /** Writes a Warden's saved document, whole. */
  save(uid: string, document: Record<string, unknown>): Promise<void>;
  /** Deletes a Warden's saved document (`wardens/{uid}`). */
  deleteSave?(uid: string): Promise<void>;
  /**
   * Reads a Warden's live multiplayer standings (`standings/{uid}`), written by
   * the match server, or null when they have none yet.
   */
  loadStandings?(uid: string): Promise<unknown>;
  /** Reads recent published community strongholds (bounded query). */
  listStrongholds?(): Promise<readonly { readonly id: string; readonly data: unknown }[]>;
  /** Publishes or updates a Warden's shared stronghold document (`strongholds/{uid}`). */
  publishStronghold?(id: string, document: Record<string, unknown>): Promise<void>;
  /** Unpublishes / deletes a Warden's shared stronghold document (`strongholds/{uid}`). */
  deleteStronghold?(id: string): Promise<void>;
  /** Reads top global leaderboard rows (bounded query). */
  listLeaderboard?(): Promise<readonly { readonly id: string; readonly data: unknown }[]>;
  /** Writes the signed-in Warden's public leaderboard summary (`leaderboard/{uid}`). */
  saveLeaderboard?(uid: string, document: Record<string, unknown>): Promise<void>;
  /**
   * Proof of who is signed in, for the match server to check. It is good for
   * about an hour. Null when nobody is signed in.
   */
  idToken(): Promise<string | null>;
}
